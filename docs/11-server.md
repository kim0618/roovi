# 서버 코드 (Phase 0 A단계, 2026-12-16)

계정 없이 써 둔 서버 코드. **확인은 진짜 Supabase·Cloudflare 계정에서 한다**(가짜 서버 환경은 만들지 않음, 02-decisions 12/16).
DB 설계와 보안 시험은 [09-db.md](09-db.md), 원칙은 [04-security.md](04-security.md).

## 구성

| 곳 | 파일 | 하는 일 |
|---|---|---|
| 앱 | `src/data/api.ts` | 화면이 부르는 유일한 입구. `.env`에 서버 주소가 있으면 진짜 서버, 없으면 가짜 데이터(`mock.ts`). 두 경우 같은 모양의 데이터 묶음을 놓고 같은 계산을 한다 |
| 앱 | `src/data/remote/` | 진짜 서버 판: Supabase에서 한 번에 읽어 묶음 채우기(`sync`), 쓰기(RPC·표), 오류 문구, 사진 주소 서명 받기, 올리기, 초대 원문 보관 |
| 앱 | `src/data/remote/photo.ts` | 올리기 전 다시 저장(위치 정보 제거, 긴 쪽 1440px부터 300KB 아래까지) |
| 앱 | `src/data/remote/authStorage.ts` | 로그인 정보: 앱은 기기 보안 저장소(2KB씩 나눠 저장), 웹은 브라우저 저장소 |
| Worker | `worker/src/index.ts` | 올리기 2단계, 사진 보기, 주소 서명, 계정 삭제, 관리자 사진 열람·사용량, 정기 정리(크론) |
| Worker | `worker/src/image.ts` | 파일 검사: 앞부분으로 JPEG·WebP 판별, EXIF GPS 항목·XMP GPS 값이 있으면 거부 |
| Worker | `worker/src/sign.ts` | 사진 주소 서명(HMAC: 사진·보는 사람·기한) |
| DB | `supabase/migrations/20261217000000_worker.sql` | Worker 보조 함수 3개: 예약 주인 확인, 저장량 합계, 자동 차단 스위치 |
| 스크립트 | `scripts/dev-users.mjs` | 개발용 프로젝트에 시험 계정 A·B·C 만들기 |

## 흐름

**읽기**: 화면이 읽을 때 `sync()`가 1.5초 안에 읽은 게 없으면 룸·게시물(반응·댓글 포함)·프로필·알림·차단·STORY 표시·방문 기록·올리기 상태를 한 번에 받는다. 보기 권한은 RLS가 이미 거른다. 7일 × 룸 10개 × 하루 10장 규모라 한 번에 받아도 된다(베타). 커지면 화면별 조회로 나눈다.

**사진 보기**: `<img>`는 로그인 토큰을 못 실으므로, 앱이 게시물 ID 묶음을 Worker `/sign`에 보내 서명된 주소를 받는다(24시간, 한 시간 단위로 맞춰 같은 주소 → 기기 캐시). 볼 때마다 Worker가 서명을 확인하고 **`can_view_image`로 권한을 다시 본다**(나간 사람·삭제·만료·차단·신고는 바로 막힘). 응답은 `nosniff`, `private, max-age=300`. 웹 주소는 `ALLOWED_ORIGINS`만 CORS 허용(STORY·ZIP 저장이 사진을 내려받기 때문).

**올리기**: 앱이 사진을 다시 저장 → `reserve_upload`(DB가 하루 10장·룸 권한) → Worker `/upload?image=`: 토큰 검증 → `upload_reservation`으로 예약 주인 확인 → 300KB(본문을 상한까지만 읽음) → 형식 → 위치 정보 → 저장량 90%면 업로드 중지 스위치 → R2 저장 → `complete_upload`. 확정이 실패하면 R2 파일도 지운다.

**정기 정리(매시간 5분, UTC)**: `run_maintenance` → 지울 파일 R2 삭제(1000개씩) → `mark_purged` → 저장량 60% 기록, 80% 새 가입·초대 제한, 90% 업로드 중지. 자동으로 켜기만 하고 끄는 건 관리자 화면에서.

**계정 삭제**: Worker `/account`가 `delete_account`(DB 정리·묘비) → 관리 API로 로그인 계정 삭제.

**로그인**: 지금은 개발 전용 시험 계정(`EXPO_PUBLIC_DEV_LOGINS`, 개발 빌드에서만 읽음). 카카오·Google은 기능이 다 된 뒤 마지막(03-phase0 A-1). 화면의 "로그인함"은 가입(이름·동의)까지 마친 상태다. 이미 가입한 사람은 로그인 뒤 동의·프로필 화면을 건너뛴다.

**초대 링크**: 원문은 만들 때 한 번만 받으므로 만든 기기에 저장해 둔다(웹은 localStorage). 다른 기기에서 만든 링크는 주소를 가리고 복사 버튼 없이 폐기만 된다.

## 확인한 것 (계정 없이)

- 앱: 타입 검사·린트 통과, 서버 설정이 없을 때(가짜 데이터) 웹 시험 전부 그대로 통과(walk2 23, flows 17, logincheck 14, save 11, pull 7, 반응형 문제 없음, 콘솔 오류 0)
- Worker: 타입 검사, 단위 시험 16개(형식 판별, 진짜 사진에 GPS를 끼워 넣은 EXIF(II·MM)·XMP·WebP EXIF 거부, 회전 정보만 있는 EXIF 통과, 깨진 구조는 거부 쪽, 서명 위조·기한 늘리기·다른 사람 거부), `wrangler deploy --dry-run` 번들 50KB
- DB: 새 함수 시험 13개 추가해 **231개 통과**(남의 예약에 경로 안 줌, 10분·새벽 4시 지난 예약, 저장량 합계, 자동 차단 한 번만 기록, 사용자는 실행 불가)

## 진짜 서버 연결 (12/17)

- Supabase 개발용 프로젝트 `roovi-dev`(조직 roovi, 무료, 서울 ap-northeast-2, 주소 `https://bxuwwamxxynsngdpsgdp.supabase.co`). 윈도우 크롬 자동화로 만들었다(사용자 GitHub 로그인)
- 비밀 값 위치(전부 저장소 제외): 서비스 키·사진 서명 키 `worker/.dev.vars`, DB 접속 주소(비밀번호 포함, Session pooler) `supabase/.env.db.local`. 공개 값은 `.env`(앱)와 `worker/wrangler.toml` `[vars]`
- 마이그레이션: `DB_TOOLS=~/tools/roovi-db node scripts/db/apply-remote.mjs`(안 입힌 것만, 기록은 Supabase CLI와 같은 `supabase_migrations.schema_migrations`). 2개 입힘
- 시험 계정 A·B·C: `scripts/dev-users.mjs`로 만들어 `.env`의 `EXPO_PUBLIC_DEV_LOGINS`에. 앱 `/dev` 화면 "시험 계정 (진짜 서버)"
- Worker 로컬: `cd worker && npx --yes wrangler@4 dev --port 8787 --ip 127.0.0.1`. 정기 정리 수동 실행은 `curl -X POST "http://127.0.0.1:8787/cdn-cgi/local/explorer/api/local/scheduled?worker=<wrangler.toml name>" -d '{"cron":"5 * * * *"}'`
- 앱은 `.env`가 있으면 진짜 서버로 돈다. 가짜 데이터로 돌리려면 `.env`를 잠시 다른 이름으로(웹 시험 walk2 등은 가짜 데이터 기준)

### 진짜 서버에서 확인한 것 (12/17)

- 익명(공개 키만)으로: `private` 스키마 406(노출 스키마는 public·graphql_public뿐), posts·profiles 표 401, get_me·run_maintenance 함수 401, GraphQL 꺼져 있음
- 두 사람 흐름 `node scripts/e2e/remote-flow.mjs <정상 JPEG> <GPS JPEG>` **18개 통과**: get_me 모양, create_room(id 문자열), create_invite(setof → 배열), 초대 참여, get_upload_state(객체), Worker 올리기(토큰은 JWKS로 검증, JWT 비밀 없이), GPS 사진 422 `has_location`, 같은 룸 사람만 게시물 보임, 서명 주소로 사진 받기, 남은 서명받아도 404, 주소의 보는 사람 바꿔치기 거부, STORY 대표 사진 upsert(처음·갱신), 토큰 없음 401, 허용 안 된 Origin 403, 관리자 아님 403, 룸 지우기
- 앱 화면(웹): 시험 계정 A로 룸 목록·룸 피드에 진짜 사진이 뜸(콘솔 오류 0). 올리기 화면에서 3024×4032·1.2MB 사진을 올리면 앱이 다시 저장해 **129KB**로 들어감
- 정기 정리: 지운 룸의 사진이 한 번 실행에 posted → purge → R2 삭제 → purged
- 관리자·자동 차단·계정 삭제 `DB_TOOLS=~/tools/roovi-db node scripts/e2e/remote-admin.mjs <정상 JPEG>` **27개 통과**(Worker 두 개: 8787 보통, 8788은 `--inspector-port 9230 --var R2_LIMIT_BYTES:200000`): 사진 받기 CORS 머리글(하루치 ZIP·STORY 저장용 fetch), 신고 → admin_overview·신고 사진 열람(기록 남음)·남은 403 → 내리기 뒤 작성자도 안 보이고 기존 서명 주소 404, 관리자 사용량, 90% 넘으면 Worker 503·DB 스위치 켜짐·앱 막힘 표시·자리 잡기 거부, 정기 정리가 80% 넘어 가입·초대 제한 켬(자동 조치 기록), 관리자가 스위치 끔, 일회용 계정 삭제 → 로그인 계정 404·프로필·게시물 없음·묘비, 남은 토큰으로 다시 가입 거부(`account_deleted`). 시험 계정 A는 개발 DB에서 관리자(`private.admins`)
- 앱 관리자 화면(웹, 계정 A): 가입자·활성·신고·스위치가 진짜 값으로 뜸, 콘솔 오류 0
- **진짜 서버에서만 난 결함 1건(고침)**: Supabase는 API로 들어온 요청에서 WHERE 없는 UPDATE·DELETE를 막는다(safeupdate, 함수 안도). `admin_set_switch`가 한 줄 설정 표를 WHERE 없이 고쳐 "UPDATE requires a WHERE clause"로 실패 → `20261217010000_safeupdate.sql`로 `where id` 추가, 진짜 DB에 입힘. 로컬 DB에는 그 확장이 없어 `scripts/db/test.mjs`에 함수 본문 글 검사를 넣음(고치기 전 상태로 잡는 것 확인, **232개 통과**)
- 로컬 Worker 정기 정리 수동 실행은 그 Worker 주소의 `/cdn-cgi/local/scheduled`(이름으로 부르는 explorer 경로는 같은 이름의 다른 Worker로 갈 수 있다)

### 아직 진짜 서버에서 안 본 것

- DB 보안 시험 231개는 로컬 Postgres(Supabase 흉내)에서만 돈다. 진짜 DB에 그대로 돌리면 시험 데이터가 섞이므로, 필요하면 시험 전용 프로젝트를 따로 만들어 돌린다
- 하루치 ZIP·STORY 저장을 앱 화면에서 눌러 보기(서버 쪽 CORS는 확인), 안드로이드 앱에서 진짜 서버(다시 빌드 필요, expo-secure-store)
- PostgREST 최대 행 수(Supabase 기본 1000): 앱은 게시물을 한 번에 3000개까지 받게 써 뒀는데 서버가 1000에서 말없이 자를 수 있다. 베타 규모(룸 10·10명·하루 10장이면 7일 최대 7000)에 닿기 전에 나눠 받기나 설정 확인
- Auth 설정(사이트 주소·메일 템플릿·가입 허용 방식)은 소셜 로그인 붙일 때

## Cloudflare 배포 (12/17 완료)

- 주소(계정 이름 tjd6189가 안 붙게 전부 pages.dev): 웹 **https://roovis.pages.dev**(Pages 프로젝트 roovis), 서버 **https://roovis-api.pages.dev**(Pages 프로젝트 roovis-api, `api-proxy/`). `roovi.pages.dev`는 남(러시아 대여 앱 "Roovi")이 쓰고 있어 roovis로 함(사용자 결정)
- 서버 구조: roovis-api는 받은 요청을 서비스 연결로 `roovi-worker`에 그대로 넘기기만 한다(`api-proxy/functions/[[path]].js`). Worker는 `workers_dev = false`·`preview_urls = false`로 바깥 주소를 껐다. 정리 크론(매시 5분)은 Worker가 그대로 돈다. 사진 주소는 Worker가 요청 주소로 만들므로 roovis-api 주소가 된다
- 사진 저장소 R2 `roovi-photos`(APAC). 사용자가 대시보드에서 R2를 켬(무료 범위, 결제 수단 등록은 사용자가 직접)
- wrangler는 사용자 계정에 OAuth 로그인돼 있다. Worker 비밀 값 `SUPABASE_SECRET_KEY`·`IMG_SIGN_KEY`는 `wrangler secret bulk`로 넣음(서명 키는 로컬과 다른 운영용 새 값, 어디에도 적어 두지 않음. 바꾸면 이미 나간 사진 주소만 무효)
- 배포 명령
  - Worker: `cd worker && npx --yes wrangler@4 deploy`. `ALLOWED_ORIGINS`는 `http://localhost:8095,https://roovis.pages.dev`
  - 서버 창구: `cd api-proxy && npx --yes wrangler@4 pages deploy --branch main --commit-dirty=true`
  - 웹: `WORKER_URL=https://roovis-api.pages.dev scripts/deploy-web.sh`. 시험 계정을 빼고 빌드(`dist-web/`), 배포본에 시험 계정·실제 비밀 키·DB 주소·로컬 Worker 주소가 있으면 멈추고, `_headers`로 HSTS·CSP·nosniff·no-referrer·frame-ancestors none. 배포 뒤 글꼴이 진짜 글꼴로 나오는지 검사. `--dry`는 빌드·검사만
- **함정 1: Pages는 `node_modules`라는 폴더를 올리지 않는다.** Expo 웹 빌드가 글꼴(Fraunces·나눔손글씨·Ionicons)을 `assets/node_modules/`에 둬서 처음 배포 때 글꼴 주소로 index.html이 나가고 앱에서 NetworkError 5건 → 스크립트가 `assets/vendor/`로 옮기고 앱 안 경로도 바꾼다
- **함정 2: 지금 wrangler는 `pages project create`·`pages deploy`를 Workers로 넘기려 한다.** 12/17 앱 루트에서 `pages project create`를 불렀더니 자동 설정이 `.env` 그대로 웹을 빌드해 `roovi.tjd6189.workers.dev`에 올리고 `package.json`·`wrangler.jsonc`를 바꿨다(되돌림, 시험 계정·비밀 키는 안 들어간 것 확인, 그 Worker는 지움). 새 Pages 프로젝트는 빈 폴더에서 `--force`로 한 번만 만들고, 배포는 배포본 폴더 안에서 부른다
- 새 버전을 올린 뒤 가장자리 캐시가 옛 첫 화면을 몇십 초 더 줄 수 있다
- 배포 전 확인(12/17): 배포본을 `_headers`를 적용해 로컬에서 띄우고 화면 시험 → 처음엔 **올리기가 CSP에 막힘**(앱이 줄인 사진을 `blob:` 주소로 fetch) → connect-src에 blob: 추가. **`/dev` 개발용 화면이 운영 빌드에서도 열림** → `dev.tsx`·`dev-story.tsx`가 운영 빌드에서는 첫 화면으로 돌려보냄
- 배포 뒤 확인(12/17): `WORKER_URL=https://roovis-api.pages.dev node scripts/e2e/remote-flow.mjs …` **18개 통과**(Worker 바깥 주소 끄기 전). 끈 뒤 옛 주소 둘 다 404, roovis-api 경유 401(토큰 없음)·화면 시험(B로 올리기 200·사진 4장·오류 0). 시험 계정 A는 12/17 하루 10장을 시험으로 다 써서(지운 룸 사진도 센다, 설계대로) 그날 remote-flow는 다시 못 돈다
- 배포된 Worker의 매시 정리 크론 확인(12/17): 11:30 시험에서 지운 룸의 사진이 12:05에 purge → R2 삭제 → purged(DB `images.purge_after`로 확인, 로컬 wrangler dev는 크론이 스스로 돌지 않으므로 배포본이 돌린 것). `wrangler tail --format json`을 grep으로 거르는 방식은 한 시간 동안 아무것도 못 잡았다(여러 줄 JSON), 확인은 DB로
- 12/17 이전 로컬 Worker로 올린 시험 게시물 3개는 실제 R2에 파일이 없어 개발 DB에서 지움(deleted_by admin)
- 운영 빌드에는 시험 계정 로그인이 없고 소셜 로그인은 아직이라, 배포된 웹에서는 로그인 전 화면까지만 쓸 수 있다
- 아직: Cloudflare 예산 알림(R2 화면 "Add Budget Alert", 사용자)

## 아직 안 한 것

- 카카오·Google 로그인(맨 마지막), 앱 푸시(FCM·APNs), 웹 푸시
- 프로필 사진·룸 대표 사진 바꾸기(Worker로 파일을 받은 뒤 RPC)
- Worker 요청 속도 제한(Cloudflare 무료 규칙 1개를 업로드 경로에), Turnstile
- 관리자 화면의 Workers 요청 수·DB 용량은 대시보드에서 본다(무료 API 없음, 화면에는 0)
- 하루치 ZIP·STORY 저장이 진짜 사진 주소(CORS)로 되는지는 계정 뒤 확인
