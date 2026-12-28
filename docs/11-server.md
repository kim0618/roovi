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
- (12/17 끝) 하루치 ZIP·STORY 저장, 안드로이드 앱, 최대 행 수 1000은 아래 "Cloudflare 배포" 끝 절들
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
- Cloudflare 예산 알림 $1(계정 메일)은 사용자가 12/17 걸었다
- **12/17 한 번에 받는 행 수 제한(1000) 고침**: 진짜 서버에서 게시물 1100개를 넣고 확인하니 한 번에 받기는 1000개로 잘림 → 앱(`src/data/remote/index.ts` `allRows`)이 게시물·STORY 대표 사진 기록을 1000개씩 끝까지 나눠 받고(정렬 고정, 받는 사이 새 행이 끼어 겹치면 id로 한 번만) 1100개 다 받음. 시험 `DB_TOOLS=~/tools/roovi-db node scripts/e2e/remote-paging.mjs`(남은 가짜 사진 기록 1100개는 다음 정리 크론이 치움). 반응·댓글은 게시물에 딸려 와 이 제한을 안 받는다
- **12/17 배포 웹 저장 확인과 고친 것 2개**: 마감된 날이 있어야 해서 개발 DB에서 "한강 산책" 룸·멤버·사진 3장을 하루 앞(12/16)으로 옮겨 시험
  - 처음엔 저장이 전부 막힘: 화면의 `<img>`가 허용 머리글 없이 받아 둔 사진을 저장용 fetch(mode: cors)가 브라우저 캐시에서 그대로 꺼내 써서 CORS 실패 → Worker가 모든 응답에 `Vary: Origin`
  - 같은 날 STORY를 탭·보기에서 두 번 저장하면 `story_saves` 중복으로 409가 브라우저 오류 기록에 남음 → 중복 무시 upsert
  - 고친 뒤 `scripts/e2e/remote-save.cjs` PC: 사진 한 장·STORY 이미지(1080×1920)·STORY 보기·하루치 ZIP 하나(사진 3장), 휴대폰: 같은 것 + 하루치는 한 장씩 3장, 둘 다 오류 0. STORY 이미지 글꼴(roovi 글씨·손글씨)도 눈으로 확인
  - 룸이 생기기 전 날짜에도 `story_saves`가 들어간다(본인 저장 표시일 뿐이라 둠)
- **12/17 안드로이드 앱 진짜 서버 확인**: 디버그 빌드(x86_64)를 에뮬레이터에 깔고 Metro를 `EXPO_PUBLIC_WORKER_URL=https://roovis-api.pages.dev npx expo start --port 8097`로 띄움(8081은 다른 프로그램이 써서 앱 설정 `debug_http_host=10.0.2.2:8097`)
  - 개발용 목록에서 시험 계정 B 로그인 → 홈에 진짜 룸·사진
  - 앱을 강제 종료하고 다시 열어도 로그인 유지(expo-secure-store)
  - 위치 정보가 든 3024×4032 사진을 갤러리에서 골라 올리기 성공. R2 파일은 1080×1440·131KB, EXIF 0개(GPS 없음)
  - Metro 경고: `Response.blob`이 RN Blob을 써서 느릴 수 있다(expo-blob 권장). 지금 크기(130KB 안팎)에선 문제없어 둠
  - 운영(릴리스) 빌드는 아직: 시험 계정 로그인이 없어 소셜 로그인 뒤
- **12/17 처음 가입한 사람(아무것도 없을 때) 진짜 서버 확인**: 일회용 계정을 만들어 웹(8095)에서 약관 → 프로필 → 빈 룸 목록("아직 룸이 없어요" + 룸 만들기, 가운데 +는 흐리고 누르면 "먼저 룸을 만들어 주세요") → 빈 STORY·알림·나 → 첫 룸 만들기 → 초대 화면 → 빈 룸("오늘의 첫 장") → 새로 고침해도 그대로, 오류 0, 끝나고 계정 삭제 204. 시험은 scratchpad `fresh.cjs` 방식(관리자 API로 계정 만들고 세션을 localStorage에 넣음)
  - 고친 것 1: 처음 가입한 사람의 나 화면에 "관리자 화면 (운영자만)" 줄이 보였음 → 운영자(`get_me.is_admin`)에게만 "관리자 화면"(가짜 데이터에선 늘 보임). A 보임·B 안 보임 확인
  - 고친 것 2: 로그인 안 했거나 로그인만 하고 가입(약관·이름) 전인 사람이 `/rooms`·`/room/…` 주소로 바로 오면 가입한 사람처럼 빈 룸 목록이 떴음 → 진짜 서버일 때 로그인 정보를 다 읽은 뒤 가입 전이면 첫 화면으로(`src/app/_layout.tsx` `useSignInGuard`, 열어 두는 주소: 첫 화면·login·invite·onboarding·약관 전문·dev). 가입 직후 바로 가입한 사람으로 보게 해서 룸 목록으로 잘 넘어감. 이때 룸 화면이 넘어가기 전 읽음 표시를 보내 401이 나던 것도 로그인 정보 없으면 안 보내게
  - 아직 못 본 것: 초대 링크로 처음 오는 사람(초대 → 로그인 → 약관 → 프로필 → 룸)은 소셜 로그인이 붙어야 진짜로 볼 수 있다

## 관리자 전용 웹 (12/17)

- 앱에서 관리자 화면을 빼고 따로 만든 정적 웹(`admin-web/`: index.html·app.js·style.css, supabase-js는 배포 때 node_modules에서 복사). 사용자 결정: 앱과 분리, 운영자 이메일·비밀번호 로그인, 기능 보강, 앱과 같은 모양(Cloudflare Access는 안 씀)
- **주소는 공개 저장소에 적지 않는다**: Pages 프로젝트 이름·주소·운영자 이메일·첫 비밀번호는 `admin-web/.env.local`(저장소 제외)에만. Worker는 그 주소를 비밀 값 `ADMIN_ORIGIN`으로 받아 허용 주소에 더한다(로컬은 `.dev.vars`에 `http://localhost:8096`)
- 운영자 계정: Supabase 로그인 계정(이메일·비밀번호)을 관리자 API로 만들고 `private.admins`에 넣음. 앱 프로필이 없어 앱은 못 쓰고 가입자 수에도 안 잡힌다. 시험 계정 A도 아직 운영자(시험 스크립트용)
- 운영자 확인: 로그인 뒤 `admin_check()`가 true가 아니면 바로 로그아웃. Worker `/admin/usage`도 `get_me` 대신 `admin_check`(프로필 없는 운영자 때문)
- 화면: 오늘(가입자·오늘 올린 사람·활성 룸), 무료 한도(R2), 제한 스위치 2개, 신고(사진은 "사진 보기"를 눌러야 열리고 열 때마다 기록, 문제없음·사진 삭제·작성자 이용 정지), 정지된 사람(정지 풀기), 기록 최근 30개, 비밀번호 바꾸기·로그아웃
- DB 추가(`20261217020000_admin_web.sql`): `admin_check`, `admin_suspended`, `admin_recent_log`. 로컬 DB 시험 **240개 통과**
- ~~배포: `scripts/deploy-admin.sh`~~ → 12/22부터 배포하지 않고 이 PC에서만(아래 "관리자 웹 이 PC에서만"). 예전 설명: `scripts/deploy-admin.sh`(`--dry`는 dist-admin만, `ADMIN_LOCAL=1 … --dry`는 로컬 Worker 허용판, 배포 거부). 머리글: CSP(스크립트는 자기 파일만, 연결은 Supabase·roovis-api만), noindex(X-Robots-Tag·robots.txt), no-store, frame-ancestors none
- 시험 `scripts/e2e/remote-admin-web.cjs <JPEG> [관리자 주소] [Worker 주소]`: 일회용 Y가 올리고 B가 신고 → 틀린 비밀번호·일반 계정 거부, 여섯 구역, 사진 보기, 정지(서버 막힘·앱 첫 화면 안내), 정지 풀기, 사진 삭제, 스위치, 새로 고침 유지·기록, 로그아웃, 오류 0 → Y 삭제·룸 삭제. 로컬·배포본 **둘 다 25개 통과**
- 같이 고친 앱: 정지된 계정은 첫 화면에 "이용이 제한된 계정이에요. 로그아웃"(전에는 설명 없이 빈 화면), 없는 주소(옛 `/admin` 등)는 Expo 기본 영어 화면 대신 첫 화면으로, 개발용 화면 스위치가 진짜 서버 관리자 스위치를 건드리던 것 끊음
- 정지는 그 사람이 만든 초대 링크를 없애고 방장 룸을 넘기므로, 정지를 풀어도 링크·방장은 돌아오지 않는다(확인창에 적어 둠)
- **12/17 회원 목록·상세 추가**(사용자 요청): 위 메뉴 "현황 / 회원"(주소 `#/`, `#/members`, `#/m/<id>`)
  - 회원 목록: 이름 찾기, 최근 가입순·받은 신고 많은 순, 50명씩 더 보기. 줄마다 가입일·마지막으로 올린 때·룸 수·받은 신고 수·정지
  - 회원 상세: 가입일, 로그인 방식, 가린 이메일(앞 두 글자 + ***), 최근 7일 날짜별 올린 장수, 참여 룸(이름·인원·방장·참여일), 받은 신고·한 신고(사유·처리), 이 사람에 대한 관리자 조치, 이용 정지·정지 풀기. **사진·한 줄 글·댓글 내용은 없다**(신고된 사진만 보는 원칙). 상세를 열 때마다 기록(`view_member`, 12/18 뺌)
  - DB `20261217030000_admin_members.sql`: `admin_members(검색, 정렬, 건너뛸 수)`, `admin_member(사람)`, `private.mask_email`. 로컬 시험 스텁 auth.users에 `raw_app_meta_data` 추가. 로컬 DB 시험 **250개 통과**
  - 운영자 아이디: 계정 이메일을 `roovi@roovi.test`로 바꾸고, 로그인 칸은 "아이디"(`@`가 없으면 `@roovi.test`를 붙임). 비밀번호는 사용자가 직접 바꿈(`.env.local`의 비밀번호 줄은 낡음)
  - 시험 `remote-admin-web.cjs`는 운영자 로그인을 시험 계정 A(`dev-a`)로 한다(사용자 비밀번호에 기대지 않게). 회원 찾기·상세·상세에서 정지/풀기·정렬 추가, 로컬·배포본 **33개 통과**
- 개인정보처리방침 초안에 "운영자가 보는 정보"(회원 상세 범위, 열람 기록)를 적을 것
- 남은 것: Supabase 이메일 가입이 열려 있다(공개 키로 누구나 이메일 계정을 만들 수 있음). 소셜 로그인 붙일 때 일반 가입은 카카오·Google만 되게 막을 것

## 관리자 통계·회원 활동 (12/18)

- 사용자 결정: 성별·나이대처럼 **따로 묻는 정보는 받지 않고**, 이미 생기는 활동만으로 분석한다
- 게시물·댓글·반응·스토리 기록은 7일 뒤 지워지므로 긴 흐름(재방문 등)을 보려고 `private.activity_days`(사람·날짜마다 올림·댓글·반응·룸 열기·스토리 저장 **횟수만**)를 둔다. 트리거로 셈(사진은 reserved→posted 때 한 번, 여러 룸이어도 1). 180일 뒤 `run_maintenance`가 지움, 탈퇴하면 같이 지워짐. 사용자는 못 읽음. 12/18부터 셈(그 전 기록 없음)
- 회원 목록: 칸 = 가입·마지막 활동(올림·댓글·반응·룸 열기 중 늦은 것, "N시간 전")·14일 중 활동한 날·7일 올린 장수·룸(방장 수)·받은 신고. 정렬에 "최근 활동" 추가
- 회원 상세: 마지막 접속(`auth.users.last_sign_in_at`)·마지막 활동·프로필 사진 유무, 최근 14일(올린 날 루비, 보기·반응만 한 날 회색), 최근 7일 횟수(올린 사진·댓글·반응·받은 반응·스토리 저장·30일 중 활동한 날·차단당함·차단함). `week` 대신 `days`(14일)
- 통계 탭(`#/stats`, `admin_stats()`): 가입자·오늘/7일/30일 활동, 날짜별 활동한 사람·올린 사진·가입(14일), 올린 시각(한국 시간, 7일), 요일별 올린 사진(4주), 다시 오는 비율(지난주→이번 주, 가입 다음 날, 가입 1주 뒤), 기능을 쓴 사람(올림·반응·댓글·스토리 저장·보기만 함), 룸 크기별(룸 수·사진 올라온 룸·사진·올린 사람 비율), 한 사람이 들어간 룸 수, 한 줄 붙인 비율·1명당 장수·프로필 사진·반응 이모지. **사람 수·횟수만, 이름·내용 없음**. 그래프는 CSS 막대(외부 라이브러리 없음)
- 통계의 가입일은 `terms_agreed_at`(시험 시계와 맞음, 운영에선 `created_at`과 같음)
- DB `20261218000000_admin_stats.sql`(개발 DB 적용함), 로컬 스텁 auth.users에 `last_sign_in_at` 추가. 로컬 DB 시험 **266개 통과**, e2e `remote-admin-web.cjs` 로컬 **37개 통과**(14일 칸·7일 횟수·최근 활동순·통계 탭·통계에 이름 없음 추가)
- 방침 초안에 "날짜별 이용 횟수"(수집·180일 보관·운영자 화면 범위) 추가
- 같은 날 화면 다시 보기(사용자 "하나씩 봐봐"): ① 활동 횟수를 오늘부터 세서 통계 "7일 활동 0"과 회원 목록 "7일 7장"이 어긋남 → `20261218010000_activity_backfill.sql`로 아직 남은 최근 7일치를 채움 ② 재방문을 끝나지 않은 날까지 0으로 셈 → `20261218020000_admin_stats_retention.sql`(`private.retention`, 다음 날·7일째가 끝난 사람만, "1주 뒤"는 "첫 주(2~7일째)"로) ③ 현황: 카드를 오늘 활동한 사람·오늘 올린 사진·오늘 가입(어제·전체와 비교)으로, 신고·정지된 사람은 왼쪽, 제한·최근 조치는 오른쪽, 최근 조치에서 회원 상세 열람 기록은 뺌(DB에는 남음) ④ 회원 목록 가입은 날짜만, 상세 14일 칸은 0이면 비움·참여 룸은 오른쪽 위 ⑤ 통계 카드는 가입자·7일/30일 활동·7일 올린 사진(1명당), "아직 없음", 셈 시작일은 재방문 제목 옆. 시험 순서 결함(두 룸 게시물 중 아무거나 고름) 고침. DB **267개**, e2e **37개** 통과
- **신고 상세 화면**(사용자: "신고 들어가면 상세가 떠야, 화면이 작아 이미지로 판단 못 함"): 현황의 처리할 신고는 같은 사진끼리 한 줄(신고 N건·정지됨 표시), 누르면 `#/r/<id>`. 왼쪽 큰 사진(들어가면 바로 뜸·받을 때마다 서버 기록, 사진 누르면 화면 가득, 사용자 결정 12/18), 오른쪽 신고 전부·사진(한 줄 글·올린 때·룸과 인원·지금 보이는지)·올린 사람(받은 신고·삭제된 사진 수)·신고한 사람(한 신고·그중 문제없음 수), 제목 옆 문제없음·사진 삭제·이용 정지, 처리하면 다음 신고로. DB `20261218030000_admin_report.sql`(`admin_report`, `admin_overview`에 image_id)
- **신고된 사람의 최근 사진**(사용자: "사진 하나로 정지되면 억울할 수 있으니 그 사람 룸을 다 봐야"): 범위를 **그 사람이 올린, 지금 보이는 사진만**으로 좁힘(같은 룸 다른 사람 사진은 안 봄), 처리 전 신고가 있을 때만 들어가면 바로 불러옴, (열람 기록은 12/18 뺌). DB `20261218040000_admin_author_photos.sql`(`admin_author_photos`, `admin_author_image`), Worker `/admin/report-image`에 `image`를 주면 작성자 사진. 방침 초안(약관 신고 조항·안전성 조치)에 범위를 적음. **Worker 배포 필요**
- 시험: DB **279개**, e2e **41개**(신고 줄 → 상세·큰 사진·작성자 최근 사진·상세에서 정지·사진 삭제). e2e 신고 사유는 실행마다 다르게(멈춘 실행이 남긴 신고와 안 섞이게), 신고자는 시험 계정 C(하루 20건 한도). 개발 DB의 비(B) 옛 사진 일부는 파일 없는 가짜 기록이라 썸네일이 "못 불러옴"
- **샘플 데이터**(사용자 요청 "데이터 샘플로 채워봐"): `DB_TOOLS=~/tools/roovi-db node scripts/dev/seed-sample.mjs` → 샘플 계정 15명(`sample-01~15@roovi.test`, 비밀번호는 저장 안 함), 룸 5개(1·2·4·5·8명), assets/intro 사진 29장 진짜 업로드, 반응·댓글·룸 열기·스토리 저장, 신고 3건. 지난 14일 가입일·날짜별 활동 횟수·올린 시각은 DB에 직접 씀(지나간 일이라). 지우기 `node scripts/dev/clear-sample.mjs`(비밀번호를 새로 정해 로그인 → Worker로 진짜 탈퇴, 사진 파일도 정리). 12/18 개발 DB에 채워 둠
- 마지막 활동이 날짜별 활동 횟수도 보게(`20261218050000_last_active_days.sql`, 그날 새벽 4시로 침). 전에는 7일 지난 사람이 "14일 중 1일"인데 "마지막 활동 없음"으로 어긋났음
- **열람 기록 뺌**(12/18 사용자 결정 "신고 열면 어차피 다 보이는데 굳이?"): 신고 사진·신고된 사람 사진·회원 상세 열람 기록을 남기지 않고 쌓인 것도 지움(`20261218060000_drop_view_logs.sql`). 처리 전 신고일 때만 사진을 내주는 제한은 그대로, 정지·신고 처리·스위치 등 조치 기록은 그대로. 방침 초안 문구도 "시스템으로 제한 + 조치 기록"으로
- **현황·신고 탭 나눔**(12/18 사용자 "현황은 현황만, 신고 탭 따로"): 위 메뉴 현황 / 신고(처리할 건수 배지, 같은 사진은 하나로) / 회원 / 통계. 현황 = 처리할 신고 카드(누르면 신고 탭)·오늘 숫자 4개·제한 스위치(휴대폰에서 위)·최근 조치. 신고 탭(`#/reports`) = 처리할 신고·처리한 신고(10개씩, 처리 결과)·정지된 사람. 신고 상세는 신고 탭 소속(← 신고, 다 처리하면 신고 탭으로). DB `20261218070000_admin_reports_tab.sql`(`admin_open_reports`, `admin_done_reports`). DB **282개**, e2e **43개**
- **회원 목록 쪽 나누기**(12/18 사용자 "쭉 내리지 말고 깔끔하게"): 15명씩, 아래에 "1–15 / 18명"과 쪽 번호(‹ ›, 처음·끝·현재 앞뒤 2쪽, 사이는 …), 찾기·정렬 바꾸면 1쪽으로, 줄 높이 줄임. DB `20261218080000_admin_members_page.sql`(`admin_members`에 `p_limit` 추가, 1~100, 기본 50). DB **283개**, e2e **45개**(2쪽 이동 확인)
- 같은 날 목록 영역 고정(사용자 "영역을 잡고 스크롤되게"): 회원 표는 화면 높이에 맞춘 영역 안에서만 스크롤(PC `100dvh-250px`, 휴대폰 `100dvh-345px`), 머리줄 고정, 쪽 번호는 항상 화면 안
- 같은 날 윈도우 크롬으로 전 화면 다시 보기(PC 1440·휴대폰 390): ① 찾기 결과가 한 쪽이면 쪽 번호 자리에 "false" 글자가 뜨던 것 고침 ② 결과가 적으면 빈 영역이 남던 최소 높이 뺌 ③ 신고 상세 신고 목록에서 첫 신고한 사람만 링크이던 것 → 모두 회원 상세로(`20261218090000_admin_report_reporters.sql`, others에 reporter_id) ④ 휴대폰 사진 저장량 "(R2 무료)" 줄바꿈 ⑤ 샘플 데이터 룸 참여일이 모두 오늘이던 것 → seed-sample.mjs가 룸 만든 때·들어간 때를 가입일 뒤로(개발 DB도 고침). DB **283개**, e2e **45개**
- **화면 높이 고정**(12/18 사용자 "페이지마다 쭉 늘어나면 안 돼, 반응형으로 영역을 정하고 스크롤"): PC(821px 이상)는 페이지가 창 높이를 넘지 않음. 위 막대·숫자 카드·제목은 고정, 두 칸 화면은 칸마다 따로 스크롤, 칸의 마지막 긴 목록(최근 조치·처리한 신고)은 그 목록 안에서 스크롤(위쪽 목록은 화면 40%까지), 신고 상세는 왼쪽 사진이 칸 높이 그대로·오른쪽만 스크롤, 회원 표는 남은 높이까지. "더 보기" 단추는 없앰(최근 조치 30개·처리한 신고 100개를 영역 안에서). 휴대폰은 페이지 스크롤 그대로, 긴 목록만 화면 60% 높이 안에서. 윈도우 크롬 1440×900·1280×720에서 전 화면 페이지 넘침 0 확인
- **베타 동안 관리자 사진 보기**(12/18 사용자 결정 "베타테스트 때는 사진 다 관리자가 볼 수 있게"): 위 메뉴에 **룸** 탭(`#/rooms`, 최근 사진 올라온 순·방장·인원·지금 사진 수), 룸 화면(`#/room/<id>`, 왼쪽 큰 사진·오른쪽 지금 보이는 사진 전부(올린 사람·시각·한 줄 글·댓글·반응 수, 신고됨 표시)·멤버). 회원 상세 참여 룸에서도 들어감. 현황 스위치 "관리자 사진 보기(베타)"(기본 켬)를 끄면 둘러보기가 모두 막혀 신고된 사진만 보던 원래대로. DB `20261218100000_admin_browse.sql`(`settings.admin_browse`, `private.require_browse`, `admin_rooms`, `admin_room`, `admin_image`, `admin_member` 룸에 id), Worker `POST /admin/image`(**배포 필요**). 댓글 내용은 안 보여 줌(수만). 같은 날 사용자 "누가 올린 사진인지도 보여야" → 썸네일마다 올린 사람 이름, 위에 올린 사람별 거르기(전체 N / 이름 N, 고르면 큰 화면도 그 사람 첫 사진). 로컬 관리 화면에서 12/16~17 배포 서버로 올린 사진이 "파일 없음"이던 건 로컬 Worker가 연습용 R2(.wrangler/state)를 써서였음 → **로컬 `wrangler dev`도 실제 R2를 씀**(`wrangler.toml` R2 바인딩 `remote = true`, 사용자 결정 "이제 R2에서만 받아와야지"). 연습용 저장소에만 있던 샘플 사진 중 DB가 쓰는(posted) 29장은 실제 R2로 옮김. 이제 로컬 시험·샘플 업로드도 실제 버킷에 들어가고 지우기·정기 정리도 실제 버킷 기준. 연습용으로 돌릴 땐 `wrangler dev --local`. 문구는 "사진 파일이 없어요".
- **잘림 검사**(12/18 사용자 "안 잘리게 깔끔하게 모든 화면 검사"): 윈도우 크롬으로 창 크기 11개(360~2560, 배율 1~2) × 관리 화면 15개를 자동 검사(화면 밖 잘림·가로 넘침·칸 안 숨겨짐·말줄임). 잡힌 것은 썸네일이 사진 위쪽만 보이게 잘리던 것 → 썸네일도 사진 통째로(`object-fit: contain`, 검은 바탕). 칸 안에서 스크롤되는 곳은 아래에 더 있으면 끝을 흐리게(`.more` 마스크, 스크롤·크기 바뀔 때 다시 계산) + 스크롤 막대를 보이는 색으로. 검사 스크립트는 윈도우 쪽 `claude-chrome/pw/clip.cjs`(저장소 밖). 이어서 큰 화면 사진의 틀을 사진 비율에 맞춤(양옆 검은 여백 없이 사진 자체 모서리를 둥글게, `container-type: size` + `100cqw/100cqh`, `framed()`), 누르면 화면 가득은 그대로. 썸네일도 칸이 사진 비율을 따라가게(높이 132px, 정사각형 칸·검은 띠 없앰, 선택 테두리가 스크롤 칸에 잘리지 않게 안쪽 여백 4px). 위 막대 왼쪽은 "관리" 글자 빼고 roovi 글씨만, 누르면 현황. 사진 아래 여백 20→36px(12/18 "그대로라니까": 실제 최대화 창 캡처로는 화면 안에 들어오지만 아래 끝에 붙어 잘려 보여서) **전제: 베타 가입 동의 문구에 운영자 열람을 알릴 것, 정식 출시 때 끔**(10-legal-draft 제7조 2항). 휴대폰 위 막대는 탭 5개가 한 줄에 들어가게 "관리" 글자를 숨김. DB **296개**, e2e **51개**
- **관리자 웹 배포본은 아직 옛 화면**(12/17 UI 개편·아이디 자동 저장·통계 모두 로컬 dist-admin만)

## 정리 크론 1000개 넘게 (12/17)

- 가짜 사진 기록 1100개: 15:05 크론이 1000개(`run_maintenance`가 한 번에 1000개까지) R2 삭제·purged, 나머지는 16:05에 넘김. 설계대로

## 웹 푸시 알림 (12/18)

사용자: "웹에서 폰 알림 되냐 → 추가해야겠네". 앱 안 알림(알림 탭)은 원래 있었고, 폰으로 오는 알림을 웹에 붙였다. 앱(네이티브) 푸시는 아직 없음.

- **흐름**: 트리거·정기 작업이 `public.notifications`에 쌓음(전과 같음) → Worker 크론 **매분**(`* * * * *`)이 `push_pending()`으로 아직 안 보낸 알림을 꺼내 `pushed_at` 표시 → 같은 기기·룸·종류는 하나로 묶어(사진 9장이면 "사진 9장을 올렸어요") 기기로 보냄 → 404·410이면 `push_drop`으로 구독 삭제. 지연은 최대 1분
- **DB**(`20261218110000_web_push.sql`): `notifications.pushed_at`(이전 알림은 보낸 것으로 처리), `private.push_subs`(기기 구독, 알려진 푸시 서비스 주소만, 한 사람 10개, 같은 기기를 다른 계정이 쓰면 옮김, 탈퇴 시 같이 삭제), `private.notify_prefs`(설정 화면 스위치 3개: 새 사진·들어옴 / 반응·댓글 / 사라지기 하루 전). RPC `push_subscribe`·`push_unsubscribe`·`get_notify_prefs`·`set_notify_prefs`(사용자), `push_pending`·`push_drop`(Worker). 30분 넘게 묵은 알림은 안 보냄
- **Worker**: `worker/src/webpush.ts`(라이브러리 없이 WebCrypto로 RFC 8291 aes128gcm 암호화 + RFC 8292 VAPID 서명), `worker/src/push.ts`(꺼내기·묶기·문구). 문구는 앱 알림 탭 말투, 제목은 룸 이름. 기록에는 숫자만. VAPID 공개 키는 `wrangler.toml` vars와 `.env`의 `EXPO_PUBLIC_VAPID_PUBLIC_KEY`, **비밀 키는 `worker/.dev.vars`의 `VAPID_PRIVATE_KEY`에만**(운영 배포 때 같은 값을 `wrangler secret put VAPID_PRIVATE_KEY`). 없으면 푸시를 안 보냄
- **웹**: `public/sw.js`(받아서 띄우기, 누르면 그 화면, 오프라인 캐시 없음), `public/manifest.json`·아이콘 192/512·상태 표시줄용 흰 rv(`badge-96.png`), `_layout`에서 manifest 연결. `src/lib/push.web.ts`(상태: 켜짐/꺼짐/차단/아이폰은 홈 화면 추가 필요/카톡 안 브라우저/미지원). 알림 설정 맨 위 "폰 알림" 스위치, 켤 수 없을 때만 이유 한 줄. 종류별 스위치 3개는 이제 서버에 저장(전에는 화면에만). 로그아웃하면 이 기기 구독을 서버에서 지움, 로그인 상태로 열면 구독을 다시 맞춤
- **확인**: RFC 8291 부록 A 값과 암호문이 정확히 같음 + VAPID 서명 검증(`node scripts/dev/webpush-vector.mjs`, 4개). DB 시험 [푸시] 21개(전체 317개). 개발 DB 적용. **윈도우 크롬에서 실제 수신**: A로 로그인해 폰 알림 켬(구글 푸시 서비스 구독) → B가 A의 시험 룸에 들어옴 → 크론 → 크롬에 "푸시 시험 / 비님이 들어왔어요" 알림, 끄면 구독 지워짐. 시험 룸·남은 구독은 지움
- **안드로이드 에뮬레이터 크롬(124)에서도 실제 수신(12/18)**: 폰 알림 켬 → 사이트 권한 창 + 안드로이드 "Chrome 알림 허용" 창 두 번 허용 → 구독(fcm) → B 들어옴 → 크론 → 알림창에 "푸시 시험 / 비님이 들어왔어요"(작은 아이콘 rv), 누르면 그 룸(/room/…)이 열림. 끄면 구독 지워짐
- **로그인 유지(로그아웃할 때까지) 확인(12/18)**
  - 윈도우 크롬: 로그인 → 다시 열기 → 액세스 토큰 만료 뒤 자동 갱신 → 오프라인으로 열기("연결이 끊겼어요"+다시 시도, 로그인 유지) → 다시 연결 → 로그아웃 뒤 열면 첫 화면, 6개 통과
  - 에뮬레이터 크롬: 크롬 강제 종료 뒤 다시 열어도 /rooms
  - 안드로이드 앱(디버그 빌드 + Metro 8097): 강제 종료 뒤 다시 열기, 와이파이·데이터 끄고 열기(로그인 유지, 연결 끊김 화면), 켜고 다시 시도, 로그아웃 뒤 다시 열면 첫 화면. 오프라인 시험 땐 Metro를 `adb reverse tcp:8097 tcp:8097` + 앱 설정 `debug_http_host=localhost:8097`로(10.0.2.2는 와이파이를 끄면 끊김)
  - 고친 것 1: 저장된 로그인이 있는데 켤 때 서버에 못 닿으면 로그인 안 한 사람으로 보던 것 → 로그인한 채로 두고 다시 닿으면 바로잡음(`initAuth`)
  - 고친 것 2: 오프라인에서 "다시 시도"로 돌아오면 ALERTS 숫자가 0으로 남던 것 → 서버에서 새로 받은 뒤 안 읽은 숫자가 바뀌었으면 배지만 다시 그림(`remote.onLoaded`)
- **실제 사용자 5명 시험(12/18)**: 새 계정 5개(지수·민호·서연·태윤·하린)로 윈도우 크롬에서 처음부터 끝까지. 지수는 최소화한 진짜 크롬 창(폰 알림), 나머지는 휴대폰 크기. 소셜 로그인 버튼 자리만 세션을 넣어 대신하고 나머지는 전부 화면으로. 49개 통과·실패 0
  - 흐름: 지수 가입 → 빈 룸 목록 → 룸 만들기 → 초대 링크 → 폰 알림 켜기 / 민호·서연·태윤 초대 링크 → 로그인 → 약관 → 이름 → 들어가기 / 올리기 / 반응·댓글·두 번 눌러 좋아요 / 크론 → 지수 크롬에 알림 4개(들어옴·사진 4장·반응·댓글, 묶여서) + ALERTS 10 / 멤버 태윤이 하린 초대 → 하린은 들어오기 전 사진 안 보임(기본) · 뒤 사진은 보임 → 하린 신고(가려짐) / 서연이 태윤 차단(피드에서 빠짐) / 민호 10장 뒤 11장째 막힘 / 태윤 룸 나가기 / 하린 계정 삭제 / 지수 멤버 3명 / 다시 열면 바로 룸 목록 / 로그아웃 뒤 첫 화면
  - 고친 것 1: 열어 둔 화면은 친구가 새로 올려도 그대로였음(화면을 새로 열 때만 받음) → 앱이 다시 앞으로 나오면(웹은 탭이 다시 보이면) 20초 넘게 지났을 때 새로 받음(`api.ts` AppState)
  - 고친 것 2: 룸이 하나뿐인 사람이 가운데 +로 올리면 그 룸이 안 골라져 "보낼 룸을 골라 주세요"였음 → 하나뿐이면 골라진 채로(`upload.tsx`)
  - 고친 것 3: 계정 삭제 뒤 전체 로그아웃 요청이 403 → 이 기기 로그인만 지움(scope local). 서버는 이 요청에도 403을 주지만 로그인 정보는 지워져 첫 화면으로 감
  - 시험 스크립트는 저장소 밖(윈도우 `Downloads\claude-chrome\pw\real5.cjs`, 계정 만들기·지우기 scratchpad `mk5.mjs`·`clean5.mjs`), 시험 계정은 끝나고 진짜 탈퇴 흐름으로 지움
- **안 되는 곳**: 아이폰 사파리 탭(홈 화면에 추가해야 함, iOS 16.4+), 카톡 안 브라우저. 아이폰 실기기에서는 아직 못 봄

## 아직 안 한 것

- 카카오·Google 로그인(맨 마지막), 앱 푸시(FCM·APNs, 개발자 계정 필요). 웹 푸시는 12/18 붙임(위)
- 프로필 사진(12/21)·룸 대표 사진(12/22)은 붙임(아래)
- ~~Worker 요청 속도 제한~~(12/22, 아래 "요청 속도 제한"). 남은 것: 도메인을 산 뒤 Cloudflare 영역 규칙(막힌 요청이 Worker 요청 수에 안 잡히게), Turnstile
- 관리자 화면의 Workers 요청 수·DB 용량은 대시보드에서 본다(무료 API 없음, 화면에는 0)

## 소셜 로그인 (12/21, 웹)

- 앱: 첫 화면·초대 로그인의 카카오·Google 버튼 → `signInWithOAuth`(PKCE) → 그 회사 로그인 → `/auth/callback?next=…`(`src/app/auth/callback.tsx`)가 가입한 사람은 next로, 처음 온 사람은 약관 → 이름 → next, 취소·실패는 첫 화면. 앱(네이티브)은 앱 출시 때(구글은 네이티브 로그인 권장, Android SHA-1·iOS Bundle ID 클라이언트 따로)
- 이메일은 받지 않는다: 카카오 이메일 동의는 비즈 앱(사업자 정보 심사)만 가능 → 카카오 동의항목은 닉네임·프로필 사진 선택 동의만, Supabase Kakao 설정에서 "Allow users without an email" 켬
- 사용자가 할 것(계정·비밀 값이라 사용자 직접): 카카오 개발자 앱 등록, Google Auth Platform 등록, Supabase Providers(Kakao·Google)와 URL Configuration(Site URL https://roovis.pages.dev, Redirect URLs https://roovis.pages.dev/** · http://localhost:8095/**). 콜백 주소는 https://<프로젝트>.supabase.co/auth/v1/callback
- 확인(12/21, 등록 전): 두 버튼 모두 Supabase authorize로 넘어감(provider·redirect_to·code_challenge 확인), 등록 전이라 "provider is not enabled" 400, 취소(`?error=`)로 돌아오면 첫 화면

- 12/21 카카오 등록 뒤 시험: 카카오 로그인이 KOE205로 막힘. Supabase(GoTrue kakao.go)가 `account_email`을 항상 요청하는데, 이 동의항목은 비즈 앱에서만 쓸 수 있음. 비즈 앱 전환·Google만으로 베타·자체 가입 중 사용자 결정 대기. 계정은 안 생김

## 카카오톡 공유 (12/21, 웹)

- 초대 화면 아래 버튼: 웹이고 `EXPO_PUBLIC_KAKAO_JS_KEY`가 있으면 노란 "카카오톡으로 보내기"와 그 아래 글자 버튼 "링크 복사". 키가 없거나 앱이면 예전 "초대 링크 보내기" 하나
- 구현: `src/lib/kakaoShare.web.ts`(카카오 JS SDK 2.8.5를 integrity 붙여 불러와 `Kakao.Share.sendDefault`, feed 카드 + 버튼 "들어가기"), 앱 쪽은 `kakaoShare.ts` 빈 판. 카드 그림 `public/kakao-invite.png`(800x400, 원본 HTML은 `C:\Users\jinsung\Downloads\claude-chrome\pw\kcard\card.html`)
- 초대 링크 주소는 지금 연 주소(`src/lib/site.ts`의 `siteUrl()`)로 만든다. 예전에는 roovi.pages.dev(남의 서비스)를 가리키고 있었음
- 카카오 콘솔(앱 1703568): JavaScript 키의 JavaScript SDK 도메인 = https://roovis.pages.dev, http://localhost:8095. 앱 > 제품 링크 관리 > 웹 도메인 = https://roovis.pages.dev(기본). localhost는 "시스템에 예약된 URL 호스트"라 등록이 안 됨. 그래서 로컬에서 보낸 카드의 링크·그림은 안 맞고, 진짜 카드는 배포 뒤 확인. 도메인을 사면 두 칸에 새 도메인 추가
- 비즈 앱·카카오 로그인과 상관없음, 하루 3만 건 무료
- 확인(12/21, 로컬): 시험 계정 A의 초대 화면에서 버튼이 뜨고 SDK 초기화 true, 누르면 카카오 공유 창(sharer.kakao.com, 시험 브라우저라 카카오 로그인 화면)이 열림. 실제 전송은 안 함, 콘솔 오류 없음

## Google 로그인 (12/21)

- Google Cloud 프로젝트 `roovi-518402`, Google Auth Platform: 앱 이름 roovi, 외부, 개발자 연락처 jptcalc@naver.com, 홈 https://roovis.pages.dev, 방침·약관 https://roovis.pages.dev/settings/legal, 승인된 도메인 roovis.pages.dev, 로고 없음(로고를 넣으면 인증 필요), 게시 상태 프로덕션(기본 범위만이라 심사 없음)
- 클라이언트 "roovi web"(웹): JS 원본 https://roovis.pages.dev · http://localhost:8095, 리디렉션 https://bxuwwamxxynsngdpsgdp.supabase.co/auth/v1/callback. 시크릿은 다시 볼 수 없음(새로 만들 땐 "Add secret", 최대 2개). Supabase Google provider에 사용자가 직접 넣음
- 확인(12/21, 사용자 크롬): localhost 첫 화면 "Google로 계속하기" → 구글 계정 선택·동의 → `/onboarding/terms?next=/rooms`(가입 안 한 사람 흐름) 오류 없음. 이때 사용자 구글 계정의 auth 사용자가 개발 DB에 생김(프로필 없음, 약관부터 이어서 가입 가능)
- Supabase 로그인 화면을 거치면 구글 화면에 `bxuwwamxxynsngdpsgdp.supabase.co`가 보였음 → 아래 "ID 토큰 로그인"으로 바꿔 해결(구글 화면에 "roovi(으)로 이동")

## ID 토큰 로그인으로 변경 (12/21, 웹, 구글·카카오)

- 사용자 결정: Supabase 로그인 화면(signInWithOAuth)을 거치지 않는다. 브라우저가 그 회사의 ID 토큰을 받아 `supabase.auth.signInWithIdToken`으로 내민다(`src/data/remote/oidc.ts`). Worker·시크릿 불필요
  - 구글: `response_type=id_token`, scope `openid email profile`, 토큰이 주소 # 뒤로 옴
  - 카카오: OpenID Connect, scope `openid,profile_nickname,profile_image`, 코드를 브라우저에서 kauth.kakao.com/oauth/token으로 바꿈(CORS 허용 확인, PKCE). 이메일을 요청하지 않아 비즈 앱 불필요(KOE205 해결), Supabase Kakao "Allow users without an email" 켜져 있어야 함
  - state(위조 확인)·nonce(원문은 sessionStorage, 회사에는 SHA-256 hex)·PKCE. 돌아오면 주소의 토큰·코드를 바로 지움. 개발 모드 두 번 실행에도 한 번만 처리
  - `client.ts`: `detectSessionInUrl: false`(주소의 code·error를 Supabase가 가로채지 않게)
- 공개 값(.env): `EXPO_PUBLIC_GOOGLE_CLIENT_ID`, `EXPO_PUBLIC_KAKAO_REST_KEY`. 비어 있으면 버튼을 누를 때 "준비 중" 안내
- 콘솔: 돌아올 주소 `https://roovis.pages.dev/auth/callback`, `http://localhost:8095/auth/callback`을 구글 클라이언트 "roovi web"과 카카오 REST API 키에 추가(예전 supabase 콜백도 남아 있음, 지워도 됨). 카카오: 카카오 로그인 클라이언트 시크릿 활성화 끔(브라우저에서 코드를 바꾸려고), 카카오 로그인 > 일반 > OpenID Connect 켬. Supabase Google·Kakao provider는 켜 둔 채(토큰의 aud 확인에 Client ID를 씀)
- 구글은 새 리디렉션 주소 반영에 몇 분 걸림(처음엔 redirect_uri_mismatch)
- 확인(12/21, 사용자 크롬, localhost): 구글 선택·동의 화면에 "roovi(으)로 이동", 돌아와 `/onboarding/terms?next=/rooms`. 카카오 동의 화면 "roovi · Jay Kim"(openid·닉네임·프로필 사진), 돌아와 같은 약관 화면, KOE 오류 없음. 서버: 구글은 앞서 만든 같은 계정에 다시 로그인, 카카오는 이메일 없는 새 계정. 두 계정 모두 약관 전(프로필 없음)
- 남은 것: 배포 웹(roovis.pages.dev)에서 같은 시험, 약관 동의 → 이름 → 룸까지 끝까지 가입 시험
- 12/21 이어서: 이름 칸에 카카오 닉네임·구글 이름을 미리 넣음(`suggestedName`, 12자까지, 고칠 수 있음). roovi에 프로필 사진 기능이 없어 카카오 scope에서 `profile_image` 뺌(카카오 콘솔의 프로필 사진 동의항목은 남아 있음, 요청하지 않으니 동의 화면에 안 나옴). 방침 수집 항목을 실제 받는 값으로 고침(카카오: 닉네임, Google: 이름·이메일·프로필 사진 주소)
- 배포 CSP(`scripts/deploy-web.sh`): script-src에 `https://t1.kakaocdn.net`(카카오 공유 SDK, 무결성 확인), connect-src에 `https://kauth.kakao.com`(카카오 토큰 교환)·`https://kapi.kakao.com` 추가. 빼면 운영에서 카카오 로그인·공유가 막힘
- 확인(12/21, 운영 https://roovis.pages.dev, 사용자 크롬): 구글 가입 약관 → 이름(미리 채워짐) → `/rooms`, 로그아웃 → 카카오 가입 같은 흐름 → 룸 "테스트 룸" 만들기 → 초대 화면 "카카오톡으로 보내기" → sharer.kakao.com/picker/link 창 열림(보내지 않고 닫음), 오류·안내 없음. 카드 미리보기는 자동화 창 밖이라 못 봄 → 사용자가 휴대폰에서 "나와의 채팅"으로 보내 확인. `/kakao-invite.png` 운영 200
- 사용자 계정 두 개(구글·카카오)가 운영(=개발) DB에 가입됨, 카카오 계정에 "테스트 룸"

## 도메인 (12/21 결정)

- 사용자 결정: 지금 주소(roovis.pages.dev)로 베타를 시작하고, 정식 공개·앱 출시 전에 도메인을 사서 옮긴다. 글로벌 기준 후보: roovi.me(추천, 이름 일치), roovis.app. 이미 남이 쓰는 것: roovi.com(실제 서비스 "Quality time in a box")·roovi.app·roovi.io·roovi.net·roovis.com
- 옮길 때 할 일: roovis.pages.dev → 새 주소 자동 넘김(초대 링크 유지), 넘길 때 로그인 정보 넘겨주기(주소마다 로그인 저장이 따로라 그대로면 다시 로그인), 알림·홈 화면 아이콘은 넘어가지 않으니 새 주소 첫 방문 때 "알림 다시 켜기" 안내 한 번, 카카오(JS SDK 도메인·웹 도메인·리다이렉트 URI)·구글(JS 원본·리디렉션·홈·방침·승인된 도메인)에 새 주소 추가, `src/lib/site.ts` WEB_URL·약관 주소, CSP
- 12/21 추가 결정: 도메인을 사기 전까지는 웹(roovis.pages.dev)으로만 출시한다. 앱(스토어)은 도메인을 사서 옮긴 뒤. 그래서 웹에서 필요한 것(폰 알림을 위한 Worker 배포, 홈 화면 추가, 앱 안 브라우저 넘기기)이 출시 조건
- 해외 출시 전 미국(USPTO)·유럽(EUIPO) 상표 확인(roovi.com과 이름 겹침)

## 재가입 제한·보관 기간 (12/21, 약관 값 확정)

- 사용자 확정: 일반 탈퇴 뒤 재가입 30일, 이용 정지 중 탈퇴 1년, 신고·운영자 기록 1년, DB 백업 주 1회 이 PC에 7일(사진 파일은 백업 안 함, 처음엔 매일 암호화로 정했다가 같은 날 변경). 약관·방침(`src/lib/legal.ts`, 10-legal-draft) 빈칸 채움, 남은 빈칸은 시행일뿐. 서버 지역 서울(ap-northeast-2), 접속 기록 최대 7일
- DB `20261221000000_rejoin_block.sql`(개발 DB 적용함): `private.signup_blocks`(로그인 회사 + 그 회사 사용자 번호의 SHA-256, 기한). `delete_account`가 탈퇴할 때 넣고, `complete_signup`이 기한 안이면 `rejoin_blocked`. 로그인 계정 번호(auth.users)는 탈퇴하면 지워지고 다시 오면 새로 생겨서 예전 `account_tombstones`만으로는 못 막았음. `run_maintenance`: 기한 지난 제한, 1년 지난 끝난 신고·운영자 기록·탈퇴 기록 삭제. 앱 안내 "탈퇴한 계정은 30일(이용 정지 중 탈퇴는 1년)이 지나야 다시 가입할 수 있어요."
- 시험: 로컬 스텁에 `auth.identities` 추가, [재가입] 9개 + [보관] 1개, 전체 327개 통과. 실제 DB에서 구글·카카오 계정 해시가 나오는 것 확인
- 콘솔 정리(12/21): 카카오 동의항목 프로필 사진 "사용 안 함", 카카오·구글에서 예전 supabase 콜백 주소 삭제, 구글 승인된 도메인에서 supabase.co 삭제

## 앱 안 브라우저·홈 화면 추가 (12/21, 웹)

- 앱 안 브라우저(`src/lib/inApp.web.ts`, `src/ui/InAppGate.tsx`): 초대 링크는 대부분 카톡에서 눌러 카톡 안 브라우저로 열리는데, 거기서는 구글 로그인이 막히고(구글이 앱 안 브라우저 거부) 홈 화면 추가·알림도 안 됨 → 열리자마자 기본 브라우저로 넘기고 "브라우저에서 열어 주세요" 화면으로 덮음. 카톡 `kakaotalk://web/openExternal?url=`, 라인 `openExternalBrowser=1`, 그 밖의 안드로이드 앱 `intent://`(크롬, 없으면 같은 주소), 아이폰 인스타 등은 넘길 방법이 없어 "오른쪽 위 메뉴에서 Safari로 열기" 안내 + 링크 복사
- 홈 화면 추가(`src/lib/install.web.ts`, `src/ui/InstallGuide.tsx`): 크롬 계열은 브라우저 설치 신호(beforeinstallprompt)를 잡아 두었다가 "추가하기" 버튼으로 띄움, 아이폰은 "공유 → 홈 화면에 추가" 2단계 안내, 그 밖의 안드로이드는 메뉴 안내. 룸 목록에서 처음 한 번(1.5초 뒤, 다시 안 띄움 `roovi-install-asked`), ME 탭 계정 묶음에 "홈 화면에 추가" 줄. 이미 홈 화면에서 열었거나 PC면 안 보임
- 확인(12/21, 로컬, 휴대폰 흉내): 카톡 아이폰·인스타 아이폰 안내 화면, 아이폰 사파리 안내 창(두 번째 방문엔 안 뜸)·ME 줄, 갤럭시 설치 신호 흉내 → "추가하기" → 설치 창 호출·"홈 화면에 추가했어요". 카톡에서 실제로 사파리·기본 브라우저가 열리는지는 배포 뒤 휴대폰으로 확인해야 함

## 웹 앱 시험 (12/21, 로컬, 에뮬레이터·윈도우 크롬)

- 5명 시험(`pw/real5.cjs`, 윈도우 크롬): 55개 모두 통과(초대 화면 카카오톡 버튼·링크 복사 포함). 처음 돌릴 때 찾은 것 3가지 고침
  - PC 크롬도 설치 신호를 받아 홈 화면 추가 안내가 떠서 "룸 만들기"를 가림 → 안내는 휴대폰(아이폰·안드로이드)에서만(`installWay`가 PC면 'none')
  - 브라우저가 클립보드를 막아도(창이 뒤에 있을 때 등) "링크를 복사했어요"가 뜸 → 실패하면 "복사하지 못했어요. 다시 눌러 주세요"(`invite.tsx` `copyWeb`)
  - 시험 쪽: 최소화 창은 클립보드가 막혀 앱이 넘긴 값을 기록해 확인, 개발 서버가 느릴 때 페이지 열기 대기 60초
- 안드로이드 에뮬레이터 크롬: 룸 목록에서 홈 화면 추가 안내 → "추가하기" → 크롬 설치 창(rv 아이콘) → 홈 화면 아이콘 → 주소창 없이 열림·로그인 유지·안내와 ME 줄 안 보임. 홈 화면에서 연 앱에서 폰 알림 켜기(서버에 구독 저장), 앨범에서 고르기(안드로이드 사진 선택기) → 한 줄 → 룸 피드에 올라옴
  - 폰 알림 스위치가 구독되는 1~4초 동안 그대로라 눌렸는지 모름 → 누르자마자 움직이고 실패하면 되돌아감(`settings/notifications.tsx`)
- 계정 삭제 뒤 콘솔의 `403 POST /auth/v1/logout?scope=local`은 supabase-js가 로컬 로그아웃에도 서버를 부르기 때문(라이브러리가 403을 무시하고 이 기기 로그인만 지움), 사용자 영향 없음

## 운영 배포·운영 시험 (12/21)

- 사용자 지시로 앱 웹과 Worker를 운영에 배포(관리자 웹은 아직). Worker는 먼저 `wrangler secret put VAPID_PRIVATE_KEY`(worker/.dev.vars 값을 출력 없이 넘김)
- **무료 요금제는 계정 전체 크론이 5개**라 크론 2개("5 * * * *" + "* * * * *")가 막힘(code 10072, 다른 프로젝트가 이미 사용) → 매분 하나로 합치고 정리는 UTC 매시 5분에만(`worker/src/index.ts` scheduled, `wrangler.toml`). 크론을 바꾼 첫 배포 뒤 매분 실행이 실제로 돌기까지 8분쯤 걸림(그 사이 쌓인 알림은 시작하자마자 한꺼번에 나감)
- 운영 시험: 5명 시험을 운영 주소로(`RV_BASE=https://roovis.pages.dev`, 크론은 직접 안 부르고 기다림) 54개 모두 통과, 폰 알림 실제 수신(댓글·들어옴·사진 묶음), `wrangler tail`에 `push { sent, failed: 0, gone: 0 }`. 앱 안 브라우저 흉내(`pw/inapp-prod.cjs`): 카톡 아이폰·안드로이드는 안내 화면 + `kakaotalk://web/openExternal`, 인스타 아이폰은 안내 화면, 사파리는 없음. 안드로이드 크롬 흉내에선 누르지 않은 자동 이동을 막아(`user gesture is required`) "브라우저로 열기" 버튼이 필요, 실제 카톡에서는 휴대폰으로 확인할 것

## 프로필 사진 (12/21)

- 프로필 수정에서 얼굴(카메라 표시)을 누르면 촬영·앨범에서 고르기·사진 지우기(사진 있을 때만, 올리기 메뉴를 `openAvatarSheet`로 재사용, 하루 장수와 무관). 고른 사진은 미리 보여 주고 "저장"할 때 올림
- 기기: 가운데 정사각형으로 잘라 512px JPEG, 150KB 아래까지 화질 낮춤(`prepareAvatar`, 다시 저장하면 위치 정보도 빠짐)
- Worker: `POST /avatar`(150KB·JPEG·위치 정보 검사 → R2 `avatars/<사용자>/<무작위 32자>.jpg` → `set_avatar` → 예전 파일 바로 삭제), `DELETE /avatar`, 보기 `GET /a/<사용자>`(게시물과 같은 서명 주소, 서명 대상은 `a:<사용자>`, 주소의 `v`는 사진 판이라 바뀌면 새로 받음, 볼 때마다 `can_view_avatar`). 계정 삭제 때 `avatar_key`로 경로를 받아 두고 파일도 지움
- DB(`20261221010000_avatar.sql`): `set_avatar`(경로 형식 `avatars/<본인>/…` 검사, 정지 계정 거부, 이전 경로 반환)·`can_view_avatar`(나 또는 지금 같은 룸, 정지된 사람 사진은 안 보임)·`avatar_key`, 셋 다 Worker(service_role)만. 앱은 `photo_key`를 직접 못 바꿈. DB 시험 13개 추가(340개 통과)
- 앱: `Avatar`가 사진이 있으면 사진, 못 불러오면 색 + 첫 글자. 처음 가입 화면은 이름만(사진은 나중에 프로필 수정에서)
- 사용량 막대(`storage_bytes`)에는 프로필 사진이 안 들어감(한 장 40KB 안팎이라 무시)
- 확인(12/21, 로컬 Worker): 윈도우 크롬 창(최소화로 띄워 캡처 직접 확인)과 안드로이드 에뮬레이터 크롬. 에뮬레이터에서 촬영(카메라 권한 → 찍기 → 미리 보기 → 저장)·앨범에서 바꾸기·룸 멤버 줄과 사진 카드 얼굴까지 확인. 크롬: 앨범에서 고르기 → 미리 보기 → 저장 → 나 화면·같은 룸 B의 룸 목록에 사진, 받은 파일 JPEG 37KB, 사진 지우기, 콘솔 오류 없음. 방침에 "프로필 사진(올린 경우)"·바꾸면 이전 사진 바로 삭제 추가
- 12/21 사용자 지시로 운영 배포(Worker·앱 웹). 운영 확인(`pw/avatar-prod.cjs`, 5명 시험 뒤 같은 룸 지수·서연): 앨범 → 저장 → 나 화면, 같은 룸 서연 화면에 지수 사진, 지우기, 콘솔 오류 없음
- 같은 날 운영 5명 시험에서 "댓글 보임" 1건 실패: 댓글은 저장됐는데 보낸 뒤 전체를 다시 받느라 느린 연결에서 2초 넘게 안 보임 → 보낸 댓글 행을 바로 붙이고 지금 읽은 것으로 침(`addComment`), 로컬에서 보낸 뒤 0.28초에 보임

## DB 백업 (12/21, 주 1회 이 PC, 사용자가 시킬 때)

- 사용자 결정: GitHub Actions·R2 매일 백업 대신 일주일에 한 번 이 PC에(GitHub 로그인·Worker 비밀 값 없이). 한때 만든 R2 버킷 roovi-backup·Worker 받는 곳·워크플로는 모두 지움
- `scripts/backup/local.sh`: pg_dump(custom, public·private·auth·supabase_migrations, 소유자·권한 빼고) → `pg_restore --list`로 손상 검사 → `~/roovi-backup/roovi-YYYYMMDD-HHMM.dump`(폴더 700, 파일 600) → 성공하면 7일 넘은 백업 삭제, 기록 `~/roovi-backup/backup.log`. 접속 주소는 `supabase/.env.db.local`
- PostgreSQL 17 클라이언트: 관리자 권한 없이 apt.postgresql.org의 postgresql-client-17·libpq5 deb를 `~/tools/pg17`에 풀어 씀(서버가 17.12라 우분투 기본 판으로는 못 뜸)
- 실행: 사용자가 월요일에 "백업해"라고 하면 Claude가 `bash scripts/backup/local.sh`를 돌리고 결과(파일 크기·항목 수)를 알린다(12/21 사용자 결정, 자동 스케줄러는 만들었다가 지움). 12/21 첫 백업 성공(340KB, 항목 540개, profiles 20·auth.users 21·identities 21행 확인)
- ~~복구: `pg_restore --clean --if-exists …`~~ **쓰면 안 됨**(12/22 되살리기 시험: 표를 지우고 다시 만들면서 권한이 빠져, 로그인 안 한 사람도 내부 함수를 부를 수 있게 되는 등 사용자 권한 154개가 운영과 달라짐)
- **복구 순서(12/22 시험으로 확인)**: ① 새 Supabase 프로젝트(또는 비운 DB)에 `DB_TOOLS=~/tools/roovi-db node scripts/db/apply-remote.mjs`로 마이그레이션(표·함수·권한은 저장소가 기준) ② `delete from private.settings; delete from private.clock;`(마이그레이션이 넣는 기본 한 줄, 안 비우면 운영 설정이 기본값으로 남음) ③ `PGOPTIONS='-c session_replication_role=replica' pg_restore --data-only --no-owner -n auth -n public -n private -d <DB 주소> <백업 파일>`(트리거 끄고 데이터만, 슈퍼유저 불필요) ④ 정리 작업 한 번(`select * from public.run_maintenance()`, service_role). 사진 파일(R2)은 백업 안 함: R2가 살아 있으면 그대로 이어지고, 잃었으면 그 7일치 사진만 안 보임
- 되살리기 시험 `DB_TOOLS=~/tools/roovi-db node scripts/backup/restore-test.mjs [백업 파일]`: 운영은 읽기만, 이 PC 임시 Postgres에 위 순서로 되살려 운영과 비교. 12/22 결과 9개 통과(행 수 20개 표 모두 같음, 운영 설정 그대로, 사용자 권한 270개 같음, 로그인 사용자로 내 정보·내 룸·올리기 상태, 정리 작업 동작). 서버 전용 역할 권한 58개 차이는 시험용 Supabase 흉내의 기본 권한 차이(같은 마이그레이션을 Supabase에 입히면 운영과 같음)
- 12/22(월) 이번 주 백업: `roovi-20261222-1324.dump` 358,984바이트, 항목 553개

## 한 줄 수정 (12/21)

- 사용자: "올린거 수정하는것도 없는데? 자기꺼 수정 가능해야지". 사진 자체는 못 바꾼다(반응·댓글이 그 사진에 달림, 바꾸려면 지우고 다시 올리기). 한 줄(80자)만
- DB `public.edit_post(p_post, p_message)` (`20261221020000_edit_post.sql`, 공용 DB 적용): 내 사진·안 지운 것·7일 안·아직 그 룸 멤버일 때만, 앞뒤 빈칸 정리, 비우기 가능. 이 룸 게시물만 고침(여러 룸에 올렸으면 룸마다, 삭제와 같은 단위). 신고 증거는 `images.message`(올릴 때 원문)에 그대로 남음
- 시험 `scripts/db/test.mjs` "[한 줄 고치기]" 12개, 전체 352개 통과
- 앱: 사진 화면 ⋯ 메뉴(내 사진) "수정" → 한 줄 자리가 입력 칸 + 취소·저장. 저장하면 다시 받지 않고 바로 반영(280ms). 윈도우 크롬 시험 `pw/edit-check.cjs`(올리기 한 줄 타자 → 수정 → 새로 고침 유지 → 시험 사진 삭제) 통과
- 주의: 첫 시험이 방금 올린 사진 대신 B의 12/16 사진을 열어 한 줄을 바꿨음 → DB에서 원래 값('')으로 되돌림. 시험은 한 줄이 맞을 때만 고치게 고침
- 12/22 운영 배포(한 줄 칸 연필·쓰는 줄·오른쪽 정렬 포함). 운영 시험 `pw/edit-prod.cjs`: 새 계정 → 룸 만들기 → 올리기(오른쪽 정렬·맞춤법 줄 꺼짐) → 수정 254ms 반영 → 새로 고침 유지, 콘솔 오류 0. 시험 계정은 Worker DELETE /account로 삭제(204)

## 룸 대표 사진·크게 보기 (12/22)

사용자: "룸 대표사진도 정할수있어야하는거 아냐?", 웹 베타 기획 표(01-plan "룸 생성(이름·대표 이미지)") 대조 결과 빠진 2개 중 하나. 나머지 하나는 12/15에 미뤘던 사진 크게 보기.

- DB `20261222000000_room_cover.sql`(공용 DB 적용): `set_room_cover(p_user, p_room, p_key)`(Worker 전용, 경로 `covers/<룸>/<32 hex>.jpg`, 방장만·정지 거부, 이전 경로 돌려줌), `can_view_cover(p_room, p_viewer)`(지금 멤버만), 룸이 지워지면 트리거가 경로를 `private.r2_trash`에 넣고 Worker 정기 정리가 `r2_trash_keys` → R2 삭제 → `r2_trash_done`. 앱은 cover_key 직접 못 바꿈. 시험 "[룸 표지]" 12개, 전체 364개 통과
- Worker: `GET /c/<룸>`(서명 `c:<룸>`, 볼 때마다 can_view_cover), `POST /cover?room=`(JPEG·400KB·위치 정보 거부, 이전 파일 바로 삭제), `DELETE /cover?room=`, `/sign`이 `rooms:[{id,v}]` → `covers`. 정기 정리에 정리 목록 지우기 추가
- 앱: 정사각형 1080·400KB 이하로 줄여 올림(`prepareCover`). 룸 설정 맨 위 둥근 사각형(방장은 카메라 표시, 누르면 촬영·앨범·지우기, 고르면 바로 올림), 초대 카드(대표 사진이 앞, 최근 사진은 뒤 부채, 방장은 카드 눌러 바꾸기), 올리기 보낼 룸 동그라미, 홈의 사진 없는 룸 카드 왼쪽 작은 사진. 사진이 있는 홈 카드는 지금처럼 최근 사진
- 초대받은 사람(아직 멤버 아님)의 초대 화면·카톡 공유 미리보기는 그대로 색 + 글자(멤버만 보기 원칙)
- 크게 보기 `src/ui/PhotoViewer.tsx`: 사진 화면에서 한 번 톡(두 번 톡은 그대로 좋아요). 검은 화면·자르지 않음, 두 손가락 확대(최대 4배)·두 번 톡 2.5배 ↔ 원래·확대 중 끌어 옮기기·원래 크기에서 아래로 끌면 닫힘·PC 휠·X·뒤로 키. 제스처 라이브러리 없이 PanResponder
- 방침(`legal.ts`·10-legal-draft): 룸 대표 사진(올린 경우), 바꾸면 이전 것 바로·룸 삭제 뒤 1시간 안에 삭제, 고칠 수 있는 것에 한 줄 메시지·룸 대표 사진
- 로컬 시험 `pw/cover-check.cjs` 15개 통과(초대 카드 2.7초 반영, 룸 설정 바꾸기, 홈 빈 카드, 보낼 룸, 크게 보기 두 번 톡 2.5배·휠·두 손가락 2.4배·X·뒤로 키, 콘솔 오류 0), 시험 룸은 DB에서 지우고 정리 목록 들어감 확인. 12/22 Worker·앱 웹 운영 배포, 운영 같은 시험 16개 통과(초대 카드 1.0초, 룸 삭제 포함), 시험 계정은 Worker DELETE /account로 삭제

## 관리자 웹 이 PC에서만 (12/22)

- 사용자 결정(12/21 "관리자화면은 내 로컬에서만 관리하는게 안전하지않을까?", 12/22 "2 이거 먼저"): 인터넷에 올라가 있던 관리자 웹(옛 12/17 화면)을 Cloudflare Pages 프로젝트째 삭제(삭제 뒤 주소 530, 프로젝트 목록에 roovis·roovis-api만)
- 여는 법: `bash scripts/admin.sh` → http://127.0.0.1:8096 (끄기 Ctrl+C). 매번 admin-web/에서 새로 만들어 띄우므로 항상 최신 화면. `scripts/admin-serve.mjs`가 127.0.0.1에만 열어 이 PC 밖에서는 못 들어옴, 보안 머리글은 예전 배포본과 같음(HSTS만 뺌, http라서)
- 운영 Worker 비밀 값 `ADMIN_ORIGIN=http://127.0.0.1:8096`(이 주소에서 온 요청만 관리자 요청: 사용량·신고 사진·룸 사진). localhost로 열면 앱 코드가 로컬 Worker(8787)를 부르므로 개발 시험용은 localhost, 운영 관리는 127.0.0.1
- 로그인 아이디·비밀번호는 `admin-web/.env.local`(저장소 밖, ADMIN_PROJECT 줄은 지움, ADMIN_URL은 로컬 주소로)
- 확인: 윈도우 크롬에서 로그인 → 현황(`GET /admin/usage` 200)·룸 사진(`POST /admin/image` 200), 콘솔 오류 0(탭 아이콘 404는 빈 응답으로 고침)
- 남은 위험: 관리자 계정 자체는 Supabase 로그인이라, 아이디·비밀번호가 새면 Supabase API로 관리자 RPC를 부를 수는 있다(화면이 없을 뿐). 정식 출시 전 2단계 인증

## 요청 속도 제한 (12/22)

- 사용자: "그럼 그냥 지금 넣는게 나을거같은데". 내용 도배는 DB가 이미 막음(댓글·반응 10분당, 사진 하루 10장, 초대·신고·룸 개수). 빈틈은 Worker로 오는 요청 속도라 Workers Rate Limiting 바인딩(무료 요금제에서 배포·동작 확인)
- `worker/wrangler.toml` `[[ratelimits]]` RL_VIEW(사진·프로필·룸 표지 보기 GET /img·/a·/c, 1분 600, namespace 2201)·RL_API(그 밖 전부, 1분 120, namespace 2202). 열쇠는 접속 주소(`CF-Connecting-IP`, 프록시가 요청을 그대로 넘겨 원래 주소가 옴). 넘으면 429 `too_many_requests` → 앱 "요청이 너무 많아요. 잠시 뒤 다시 해 주세요."
- 한계: Cloudflare 위치마다 따로·대략(문서: 나중에 맞춰져 잠깐 넘칠 수 있음, 운영 시험에서 약 360번 뒤 막힘). 막힌 요청도 Worker 요청 수(무료 하루 10만)에는 잡힘 → DB·R2 작업만 아낌. 무료 한도 자체 보호는 도메인 뒤 영역 규칙. 같은 와이파이 여러 명이 한 주소라 넉넉히 잡음
- 확인: 로컬 120번 뒤 429·그동안 사진 보기는 따로(404), 운영 435번 중 74번 429·1분 뒤 풀림, 운영 앱 시험(cover-check) 16개 그대로 통과
- 12/22 사진 기기 보관(Cache-Control) 5분 → 1시간으로 코드 변경(`photoResponse`), **운영 미배포**(다음 Worker 배포 때 같이). 나가기·삭제는 앱이 목록에서 빼서 남은 사본이 다시 안 보이고, 사진 주소가 1시간마다 바뀌어 그 이상은 효과 없음

## 의견 보내기 (12/22)

- 이용자: ME → "의견 보내기"(`src/app/settings/feedback.tsx`) → `send_feedback(p_body)`. 1~1000자, 하루 5개(`too_many_feedback`), 정지된 사람도 보낼 수 있음(이의 제기 길, 그래서 `require_user` 대신 직접 확인). 보내기만 하고 본인도 다시 못 봄(표는 앱 권한 없음).
- 운영자: 관리자 웹 "의견" 탭(`#/feedback`). 탭 옆에 안 읽은 수(`admin_new_feedback`), 열면 목록(`admin_feedback`)을 보여 준 뒤 모두 읽음(`admin_feedback_seen`), 이번에 처음 본 것만 "새 의견" 표시. 이름을 누르면 회원 상세.
- 보관: `public.feedback`, 탈퇴하면 같이 삭제(profiles cascade), 그 밖엔 정리 작업이 1년 뒤 삭제. 방침 1번·3번에 추가.
- 마이그레이션 `20261222010000_feedback.sql`(공용 DB 적용), DB 시험 `[의견]` 15개(전체 379개 통과). 개발 서버 확인: 앱 5개·관리자 웹 5개 통과(민지 계정 시험 의견 1건 남김).

## STORY 사진은 올린 사람이 고름 (12/22)

- 전: 보는 사람이 STORY 화면에서 남의 대표 사진을 바꿈(`story_picks`, 내 STORY에만) → 멤버마다 STORY가 달랐고 찾기 어려웠다.
- 후: 내 사진 ⋯ 메뉴 "오늘의 STORY로"(지난날이면 "이날의 STORY로") → `set_story_post(p_post)`가 `posts.story_pick`을 켠다. 그날·그 룸에 내 사진 1장(같은 룸·같은 기록일의 내 다른 사진은 꺼짐, 부분 유일 인덱스 `posts_story_pick_one`이 한 번 더 막음). 같이 올린 다른 룸은 따로. 모든 멤버에게 같게 보임. 사라지기 전까지 다시 고를 수 있음. 안 고르면 자동(❤️ 가장 많은 것, 같으면 늦게 올린 것), 고른 사진을 지우면 자동으로 돌아감.
- 앱: 그날 그 룸에 내 사진이 2장 이상일 때만 메뉴가 나오고, 지금 STORY에 들어가는 내 사진에는 시각 옆에 "STORY" 표시. STORY 화면의 "대표 사진 바꾸기"는 뺌.
- 마이그레이션 `20261222020000_story_own_pick.sql`(공용 DB 적용), 예전 `story_picks` 내용은 비움. **표·권한은 운영 앱(전 판)이 아직 읽으므로 남겨 둠 → 새 앱 배포 뒤 다음 마이그레이션에서 `story_picks` 표와 정리 작업·leave_room의 해당 줄을 지운다.**
- DB 시험 `[STORY 고르기]` 11개(전체 390개 통과). 개발 서버: 민지 12/19 사진 2장으로 고르기·표시 이동·STORY 화면 반영 확인.

## 반응: 하트는 따로, 이모지는 한 사람이 하나 (12/22)

- 사용자 "이모티콘이 계속 늘어나면 안될거같은데": 한 사람이 이모지 6개를 다 누를 수 있어 카드 반응 줄이 늘어났다. 처음엔 하트까지 하나로 묶었다가(`20261222030000_one_reaction.sql`) 사용자 "하트랑 이모티콘은 다른건데?"로 고침(`20261222040000_heart_separate.sql`).
- 지금: 하트(좋아요)는 따로 누르고 뺀다. 이모지(😂 😮 😢 👍 🎉)만 한 사람이 사진 하나에 하나, 다른 것을 누르면 바꿔 끼움(DB 트리거 `reactions_one` → `private.replace_reaction()`, 부분 유일 인덱스 `reactions_one_emoji_per_person`). 한 사람은 많아야 하트 + 이모지 하나. 알림은 전처럼 하나.
- 카드 반응 줄: 하트 + 내가 고른 이모지(많아야 하나) + 고르기 + 댓글.
- 둘 다 공용 DB 적용. 030000이 여러 개 남긴 1건(KJS)을 하나로 줄이며 하트를 지웠으므로 KJS 하트는 손으로 되살림. DB 시험 `[반응]` 7개(전체 397개 통과). 개발 서버: 민지 ❤️ → 😂 더함 → 🎉로 바꿈 → 하트 빼도 🎉 그대로, 6개 통과.

## 전체 다시 시험 (12/22)

- 5명 시험 `pw/real5.cjs` 55개, 화면 21개 × 320/390/1440 `pw/walkall.cjs`, 관리 동작 `pw/acts.cjs` 16개(이름·룸 이름·조건 초대·초대 끊기·방장 넘기기·내보내기·차단 풀기·실패 안내), 알림 설정 유지 `pw/notif.cjs` 통과
- 로그아웃: 화면 상태를 먼저 비우고 서버 signOut (거꾸로면 남은 요청이 401)
- 웹 전역 `unhandledrejection`: ApiError·RemoteError면 메시지를 안내 한 줄로 (`src/app/_layout.tsx`)
- RN-web Switch는 checkbox라 상태는 `input.checked`로 읽는다(aria-checked 없음)

## 편의 손질 (12/22, 미배포)

사용자 입장에서 전 화면을 둘러보고(pw/ux.cjs·ux2.cjs, 캡처 pw/ux) 고친 것. 확인 pw/ux3.cjs·ux4.cjs(캡처 pw/ux3), 5명 시험 55개 다시 통과.

- 초대 링크: 이 기기에서 만든 같은 조건의 살아 있는 링크(남은 시간 절반 이상)를 다시 씀(들어올 때마다 새 링크가 쌓이던 것). 목록은 내가 만든 링크만, 방장은 전부
- 룸 화면: 7일 띠가 위에 붙어 있고(멤버 줄만 스크롤로 사라짐), 스크롤하면 보고 있는 날이 띠에 표시. 날짜 머리는 더 이상 붙지 않음
- 알림: 같은 룸·같은 기록일 새 사진 알림은 한 줄로 묶음("지아님 외 1명이 asd에 사진 2장을 올렸어요", 누르면 그날로). 탭 배지는 알림 탭을 마지막으로 연 뒤 온 것만(localStorage `roovi.alertsSeen`)
- 안내 띠: 아래 버튼(Screen footer)이 있으면 그 위로 (`registerToastLift`)
- 확인 창: `confirmAsk(질문, 설명?, 실행, 버튼)` 모두 굵은 질문 한 줄 + 흐린 설명
- 룸 설정 멤버 ⋯: 버튼 아래(공간 없으면 위)에 뜨는 메뉴
- 올리기 "바꾸기"·사진 ⋯ 메뉴도 버튼 근처에 뜸 (`openUploadSheet` anchor에 버튼 위치, Screen `overlay`)
- STORY 탭: 그날 카드가 하나면 가로 꽉 찬 16:10 카드. 날짜 표기 `formatExpiry` = "12/23 새벽 4시"
- 7일 안내 그림: 실제 오늘 기준
- 저장되는 STORY 이미지·파일 이름에는 "나" 대신 실제 이름(앱 화면은 "나")
- 로그인 안 된 채 룸·사진 주소로 오면 `/?next=` 로 들고 가서 로그인 뒤 그 화면으로. 로그인 없이 가입 화면 주소는 첫 화면으로
- 360 미만 폭: 띠의 "곧 사라짐"은 모래시계 아이콘

## 여러 명·시간 흐름 시험 (12/22)

크롬 3명(지수·민호·서연) + 안드로이드 에뮬레이터 1명(태윤), 룸 "주말 모임". 끝난 뒤 시험 계정 5개는 앱과 같은 탈퇴 길(Worker DELETE /account)로 지움, 룸도 함께 지워짐.

- 통과: 에뮬레이터 사진 고르기로 올린 세로 회전·GPS 사진이 1080×1440 바른 방향, EXIF·GPS·기종 정보 빠짐 / 3명 동시 올리기(느린 3G 5.2초, "올리는 중…" 보임) / 동시 하트·이모지·댓글 DB와 화면 일치 / 새 사진 알림 20초 안 도착, 누르면 그 사진으로 / 6일 당기기 → 정리 작업 → "곧 사라져요" 알림·푸시·룸·STORY·홈 표시 / 7일 당기기 → 사진·댓글 지워짐, images purged, R2 원본 없음 확인
- 찾은 것(안 고침, 사용자에게 보고): A 올리기 화면에서 키보드가 올리기 버튼을 가림(안드로이드 크롬) / B 빈 룸 첫 사진 올린 뒤 3~5초 빈 화면 / C 이모지 빠르게 연타 → 409 오류 안내·최종 상태 틀림(`toggleReaction`이 오래된 로컬 상태로 넣기/빼기 결정) / D 폰이 꺼져 있던 동안 보낸 새 사진 알림 3개가 안 옴 / E 댓글 묶음 알림이 첫 사람 이름과 다른 사람 댓글을 같이 보여 줌 / F 사진 없는 날이 "사진 없음" 줄로 여럿 이어짐 / 작게: 알림 스위치 첫 탭이 안 먹은 적 1번, 알림 누를 때마다 새 탭

## 떠오르는 화면 점검·A~F 고침 (12/23, 12/23 운영 배포 `3908ba4`: 앱 웹 + Worker)

떠오르는 화면 30곳(메뉴·확인 창·아래 창·크게 보기·입력)을 폰·PC 폭으로 열어 캡처를 직접 보고 고침.
- 흰 포커스 테두리: 손·마우스로 누를 땐 안 그림, Tab·방향키 때만(`_layout.tsx` focus-ring). 올리기·사진 메뉴를 열 때 누른 칸 포커스도 뗌
- 올리기 메뉴: 룸 "오늘의 첫 장" 칸은 칸 오른쪽 옆, 룸 안에선 룸 이름 줄 뺌. 프로필·룸 대표 사진 메뉴는 그 사진 바로 아래 가운데(`openAvatarSheet(..., at)`)
- 알림 목록: 모든 줄 "문장 / [룸 이름 ·] 시각"(시각이 "18시간 / 전"으로 갈라지던 것), 묶음 사진이 비면 다른 사진
- C 반응 연타: `remote.toggleReaction`이 누른 순간 화면을 바꾸고 사진마다 한 줄로 "마지막으로 원한 상태"만 서버에 맞춤(끄기 먼저, 23505는 이미 있음). 맞추는 중엔 다시 받기 안 함. 시험: 😂 6번 + 😂😮😢👍 연달아 → 오류 0, DB ❤️·👍(마지막) 일치
- B 첫 사진 뒤 빈 룸: Worker `/upload`가 돌려주는 게시물 번호로 그 행만 받아 붙임(사진은 기기 미리보기 먼저). posts.image_id 칸은 앱이 못 읽음(42501) 주의. 느린 연결 시험: 룸 돌아온 뒤 사진까지 1.9초 → 0.05초
- A 자판이 아래 버튼 가림: viewport에 `interactive-widget=resizes-content`(안드로이드 크롬, 에뮬레이터에서 버튼이 자판 위로 확인) + 그 설정을 모르는 브라우저는 visualViewport로 가린 높이만큼 아래 칸을 올림(`kit.tsx useWebKeyboardInset`, 아이폰은 사용자 폰으로 확인 필요)
- E 댓글 묶음 푸시: 앞 이름 = 따온 댓글 쓴 사람(Worker `push.ts`, Worker 배포 필요)
- F 빈 날: 사진 없는 지난날이 이어지면 "12/19 (토) ~ 어제 / 사진 없음" 한 줄. 사진 없는 날엔 "곧 사라져요"·띠의 "곧 사라짐" 안 붙임. 맨 아래까지 내리면 보이는 가장 옛날 날을 띠에 표시
- D 꺼진 폰 알림: 재현 안 됨(강제 종료 → 꺼진 동안 발송 → 다시 켜고 약 1분 뒤 도착, 앱·Worker 공개키 일치). 12/22 사라진 건 부하로 에뮬레이터가 먹통이 됐다 죽은 사이로 봄
- 댓글 지우기: 화면에서 먼저 빼고 서버에 보냄(전엔 0.6초 넘게 남아 있었음)
- 긴 글자 점검(12/23, 가짜 데이터 서버 8097에서 이름 12자·룸 이름 20자·댓글 200자·한 줄 80자, 360·390 폭): 룸 설정 룸 이름이 화면 밖으로 밀려 연필·저장이 잘림 → 두 줄까지 넘어감(입력칸 multiline, 줄바꿈 글자 제거), 방장 아니면 [저장] 안 보임, 고치던 이름은 룸 번호와 함께 보관 / 룸 목록 카드·사진 화면 머리의 시각이 두 줄로 꺾임 → 시각 칸 flexShrink 0 / 올리기 한 줄 칸이 한 줄이라 앞이 밀림 → 다섯 줄까지 자라고 40자 넘으면 글씨 24→20. 로그인 전·초대 오류·약관·프로필 화면, 개발용 버튼 배포본 숨김 확인
- 날짜 옮김 뒤 사진 늦게 참(12/23): 그날로 옮기는 순간 그날 사진을 미리 받음(`Image.prefetch`), 받는 동안 사진 칸이 어둡게 숨쉬듯 깜빡임(`kit.tsx Photo`의 Pulse). 느린 연결로 확인
- 알림 누르면 새 탭(12/23, 에뮬레이터 재현): 크롬이 켜져 있으면 원래도 있던 탭을 썼고, **폰이 메모리 정리로 크롬을 꺼 둔 뒤 누르면 서비스워커가 볼 창이 없어 `openWindow` → 새 탭**(웹으로는 못 막음, 홈 화면에 추가한 앱이면 앱 창으로 열림). 고친 것: `public/sw.js`가 열린 창이 있으면 포커스 → 앱에 `{type:'roovi-open', path}` 메시지 → 앱(`_layout.tsx`)이 `router.push`로 앱 안에서 이동하고 답함, 1.5초 안에 답이 없으면 예전처럼 `navigate`. 매니페스트 `launch_handler: navigate-existing`. 시험: 탭 수 그대로, 페이지 새로 안 불러옴(표시값 유지), 응답 0.02~0.6초
- 주의: 에뮬레이터에서 새 서비스워커가 `installed`(대기)에 멈춰 예전 것이 계속 돈 적 있음(skipWaiting 있는데도). 크롬을 다시 띄우니 바뀜. 배포 뒤 폰에서 예전 동작이면 크롬을 완전히 껐다 켤 것

## 알림 묻는 카드·차단 안내 (12/23, 미배포)

실기기(갤럭시 S22, 무선 디버깅) 확인 중 폰 설정에서 크롬 알림 자체가 꺼져 있으면(USER_FIXED) 사이트 권한이 늘 denied, 크롬이 다시 묻지도 못함을 봄. 전엔 ME → 알림 설정에서만 물어서 새로 온 사람은 대부분 알림 없이 씀.
- `src/ui/PushAsk.tsx`: 룸 목록 맨 위 한 줄 카드. 브라우저가 아직 안 물은 사람(`neverAsked`, permission default)만 "새 사진이 올라오면 알려 드릴까요? [켜기] [나중에]"(누른 순간 허용 창). 허용해 놓고 설정에서 끈 사람은 안 조름. 차단이면 "알림이 꺼져 있어요" + 푸는 길, 아이폰 사파리는 [방법 보기] → 홈 화면 추가 안내. [나중에] 7일, 창 그냥 닫음 3일, 차단 카드 닫기 30일(localStorage `roovi-push-ask`). 홈 화면 추가 창이 뜨는 첫 방문엔 안 보임
- `src/lib/pushHelp.ts`: 켤 수 없는 이유 문구 공용(알림 설정 화면도 이걸 씀). 안드로이드 차단은 사이트 권한 + 폰 설정 → 애플리케이션 → 브라우저 앱 → 알림 둘 다
- 시험: 실제 폰(차단) 카드 모양, PC 크롬 카드 → [나중에] 숨김·새로고침에도 숨김 → [켜기] 구독 생성·"알림을 켰어요", 콘솔 오류 0
- 주의: 시험 정리 때 최근 15분 구독 2개를 지웠는데 하나는 시험 계정, 하나는 그 사이 앱을 연 다른 기기(누구인지 못 봄). 그 기기는 roovi를 다시 열면 `syncPush`로 저절로 다시 저장됨
- 실기기 알림 끝까지(12/23 갤럭시): 폰 설정 크롬 알림을 adb로 켬(`pm clear-permission-flags ... user-set user-fixed` + `pm grant ... POST_NOTIFICATIONS`) → 사이트 권한 default로 돌아옴 → 카드 [켜기] → 크롬 "알림을 받으시겠습니까? [허용]"(몇 초 뒤 저절로 사라짐) → 구독 → 가짜 알림 약 2분 뒤 도착 → 눌러서 같은 탭 앱 안 이동(새 탭·새로고침 없음). 폰 설정에서 거부가 고정된 상태에선 크롬이 아무 창 없이 바로 denied
- 홈 화면에 추가(12/23 이 폰에 설치, WebAPK `org.chromium.webapk.aa6bdebfd2b10a132_v2`): 알림 켤 때 안드로이드 시스템 창 "roovi에서 알림을 보내도록 허용하시겠습니까?", 알림 왼쪽 로고가 크롬 → roovi(rv)로 바뀜. 크롬 탭에서 받으면 왼쪽은 크롬 로고(웹이 못 바꿈)
- 알림 오른쪽 큰 아이콘이 글자("L"/"R")로 나오던 것: 푸시로 깨어난 크롬이 인터넷을 못 써서(삼성 백그라운드 데이터 제한으로 보임) 아이콘을 못 받음. 앱 화면에서 띄운 알림은 정상. 서비스 워커가 직접 받게 했더니 받다가 멈춰 알림이 아예 안 뜸 → **아이콘 128px·상태 표시줄 아이콘을 `sw.js` 안에 data: 주소로 넣음**(네트워크 없이). 같은 푸시로 비교: 새 sw는 rv 아이콘, 예전 sw는 "R". **sw.js에서 아이콘을 네트워크로 받게 되돌리지 말 것**
- 알림 누르기와 홈 화면 앱(12/23 배포 뒤 폰 확인): 설치한 roovi와 크롬의 roovi 탭이 함께 있으면 서비스 워커가 뒤에 숨은 크롬 탭을 골라 그 탭만 /post로 바뀌고 눈앞엔 변화 없음(roovi 앱이 안 뜸). 고침: 화면이 뜰 때 `roovi-mode`(standalone 여부) 메시지 → sw가 Cache `roovi-sw`의 `/__mode/<client id>`에 저장(sw가 다시 떠도 남게) → 누르면 앱 창 > 보이는 창 > 최근 창 순으로 골라 focus, 못 가져오면 openWindow. 마지막 누르기 기록은 같은 캐시 `/__trace`(점검용). 시험 중 주의: 폰 알림창에서 위치로 누르면 순서가 바뀌어 다른 앱 알림을 누를 수 있음 → uiautomator에서 roovis.pages.dev 줄을 찾아 누를 것
- 배포 뒤 확인(12/23, `2270021`): 홈 화면 앱 창을 골라(기록 "창 앱:hidden,탭:visible → focus 앱 → 앱 안 이동 83ms") roovi 앱이 앞으로 나오며 사진 화면. 알림 양쪽 아이콘 rv, 번역 창 없음
- 크롬이 꺼진 뒤(am kill) 푸시: 발송 15:22:49, 크롬은 FCM으로 15:22:50에 깨어났지만 6분 넘게 알림 없음. 로그상 크롬이 `BackgroundTaskJobService`로 처리를 미룸(삼성이 그 작업을 안 돌림) → **Worker `webpush.ts` Urgency normal → high**(roovi 푸시는 늘 보이는 알림이라 FCM 높은 우선순위가 맞음). 12/23 Worker 배포·`84fa929` 뒤 다시: 크롬 끈 상태에서 10초 만에 도착, 눌러서 roovi 앱(WebAPK)으로 그 사진 화면, 크롬 탭 안 생김. 12/22 "꺼진 폰 알림 안 옴"(D)도 이것일 가능성
- 페이지 언어: Expo 기본 틀이 `<html lang="en">`이라 크롬이 "영어 페이지 번역할까요?"를 띄움(설치한 앱에서도) → deploy-web.sh가 ko로 바꾸고, 개발 서버는 `_layout.tsx`에서
- 실기기 시험 도구: 폰 무선 디버깅 페어링(포트는 열린 포트 훑어 찾음), 크롬 디버그 `adb forward tcp:9223 localabstract:chrome_devtools_remote`, roovi 탭에만 식 실행 `~/.cache/roovi-dev/phone.mjs`. 실기기 자판 확인: 룸 만들기 버튼·댓글 칸 모두 자판 위

## 갤럭시 실기 시험 고침 (12/23 오후, 12/24 운영 배포 `b9128fe`)

올리기·반응·댓글·STORY 저장을 실제 폰(개발 탭 + 설치한 운영 앱)에서 돌리며 고친 것.
- 올리기가 안 되던 것: 안드로이드 사진 고르기가 준 `blob:` 주소가 잠시 뒤 못 읽게 됨("Failed to load the image ... revoked"). `startUpload.ts keepPicked`가 고른 순간 사진을 메모리로 복사해 새 주소를 씀. 시험: 고르고 75초 뒤 자판 띄운 채 한 번 눌러 올라감(DB 확인). 자판 때문에 누름이 씹힌다고 보고 넣었던 pointerdown 처리는 원인이 아니어서 뺌(운영 앱에서 자판 띄운 채 댓글 한 번에 들어감)
- 사진 위에서 스크롤이 안 되던 것: `_layout.tsx` 전역 CSS가 모든 요소(`*`)에 `overscroll-behavior-y:none`을 걸어 둥근 모서리용 `overflow:hidden` 카드가 스와이프를 붙잡음(룸 목록·룸 피드에서 사진 위로 밀면 안 움직임, 운영도 같음). html·body에만 걸게 바꿈. 시험: 사진 위 스와이프 스크롤 됨, 맨 위에서 아래로 당겨도 페이지 새로 안 불림
- STORY 저장 그림 겹침: 7명 이상(3줄)이면 아랫줄 폴라로이드가 윗줄 이름 칸을 덮음. 화면(StoryCanvas)은 윗줄이 위(zIndex)라 달랐음 → `save.tsx`도 아랫줄부터 그려 윗줄이 위로. PC 크롬으로 저장본 확인
- 올리기 화면 크기: 브라우저(360×620)에서 폴라로이드가 화면을 거의 채워 보낼 룸이 버튼 밑에 잘림 → 폴라로이드 폭을 처음 화면 높이에 맞춤(`(높이-345)/1.25`, 최대 340·폭 86%, 자판이 떠도 안 줄게 처음 값 고정), 룸 동그라미 62→50·칸 64→56. 360×620·712에서 사진·한 줄·룸 이름·버튼이 한 화면에
- 글꼴 받기 실패: 탭이 열리던 순간 네트워크가 끊기면 아이콘·roovi 글씨 글꼴이 error로 남아 새로 고침 전까지 아이콘이 네모(운영 앱에서 봄). `_layout.tsx`가 error 글꼴이 있으면 `expo-generated-fonts`의 @font-face 규칙을 새로 끼워 다시 받음(처음 1분 3초마다, online, 화면 다시 보일 때). 시험: 글꼴 요청을 막았다 풀자 error → loaded
- 댓글 칸 위 크롬 열쇠·카드·위치 줄: 한 줄 칸(input)에만 뜸 → 댓글 칸을 여러 줄 칸(보이는 건 한 줄, 줄바꿈 글자 제거)으로. 웹 여러 줄 칸은 엔터를 보내기로 안 쳐서 `onKeyPress`로 직접 보냄(한글 조합 중 엔터 제외). 폰 확인: 줄 안 뜸, 자판 엔터로 보내지고 자판 그대로
- 카톡 초대 카드 그림 잘림(사용자 휴대폰): 카톡이 2:1(800x400) 그림을 가운데만 정사각형 가깝게 잘라 roovi 글씨가 "ovi"로 보임. 카카오 문서엔 피드 그림 비율 규칙이 없음 → 정사각형 `public/kakao-invite-sq.png`(800x800, 사진 셋 위·글씨 아래 가운데, 원본 `C:\Users\jinsung\Downloads\claude-chrome\pw\kcard\card-sq.py`) + `imageWidth/imageHeight 800`. 카톡이 같은 주소 그림을 기억하므로 새 파일 이름, 옛 `kakao-invite.png`는 이미 보낸 카드용으로 남김. localhost는 카카오 도메인 등록이 안 돼 배포 뒤 확인 → 12/24 사용자가 "나와의 채팅"으로 받은 카드에서 사진 셋·roovi 글씨·문구 모두 보임 확인. 시험 중 주의: 사용자 카톡에 비밀번호 잠금이 있어 다른 앱에서 부를 때마다 잠금 화면(캡처도 검게 나옴), 비밀번호는 사용자가 넣음
- 확인만 한 것: 반응(하트·🎉 DB), 댓글, STORY 저장(다운로드 폴더 jpg). 시험 뒤 정리: 대학 동기 12/23 시험 글 지움(댓글·반응은 글과 함께 숨음), 폰 roovitest 앨범·STORY jpg 지움 사진 고르기 창 여러 장 선택은 착각: 12/24 두 장 눌러 보니 두 번째를 누르면 첫 번째가 풀리는 한 장 고르기(아래 숫자 1, 손글씨 글꼴이라 "/"처럼 보임). 코드도 `multiple` 없이 염

## story_picks 표 지움 (12/24)

예전 "보는 사람이 STORY 대표 사진을 바꿈" 표. 12/22 올린 사람이 고르는 방식(`posts.story_pick`, `set_story_post`)으로 바뀌고 새 앱이 12/23 운영에 올라가 아무도 안 씀(행 0개).
- 마이그레이션 `20261224000000_drop_story_picks.sql`: 이 표를 쓰던 `private.depart`(룸 나가기)·`public.run_maintenance`(매일 정리)에서 그 줄만 빼고 다시 만든 뒤 `drop table`. 함수 본문은 운영 DB의 지금 정의를 그대로 가져와 한 줄만 뺌
- 시험 코드에서도 뺌(`scripts/db/test.mjs` 표 목록·옛 대표 사진 시험, `scripts/e2e/remote-flow.mjs`, `scripts/backup/restore-test.mjs`). 로컬 DB 시험 392개 통과 뒤 공용 DB에 적용, 표 없음·이 표를 부르는 함수 0개 확인

## 알림이 두 번 오던 것 (12/24)
- 증상: 민지 계정에 새 사진 알림이 폰 크롬과 홈 화면 앱에서 한 번씩, 두 번 왔다.
- 원인: 12/23 폰 시험 때 개발 서버(localhost:8095)를 폰 크롬에서 열었는데, 개발 서버도 운영과 같은 DB를 쓴다. 이 주소는 알림이 이미 허용돼 있어서 탭을 열 때 `syncPush`가 구독을 저절로 저장했고, 민지 계정에 기기가 하나 더 생겼다(운영 홈 화면 앱 `c1W3…`, 개발 주소 `etbs…`). 운영 Worker가 둘 다에 보냈고, 개발 주소 것은 크롬 이름으로 떴다.
- 실제 사용자 영향 없음: 같은 주소의 크롬 탭과 홈 화면 앱은 구독 하나를 같이 쓴다.
- 고침: `src/lib/push.web.ts`에서 개발 주소(localhost·127.·10.·192.168.)는 열 때 저절로 저장하지 않는다. 설정에서 직접 켤 때만 저장. DB에서 `etbs…` 줄을 지워 지금 구독은 운영 앱 1개.

## 관리자 웹 로그인 칸 자동 채우기 (12/24)
- `bash scripts/admin.sh`로 띄우면 로그인 화면에 아이디·비밀번호가 채워져 있다. 로그인 버튼만 누르면 된다.
- `scripts/admin-serve.mjs`가 `/autofill.js`를 부를 때마다 `admin-web/.env.local`의 `ADMIN_EMAIL`·`ADMIN_PASSWORD`를 읽어 준다. dist-admin에는 쓰지 않는다. 관리자 웹에서 비밀번호를 바꾸면 이 파일도 고쳐야 채워진다.
- 같은 주소(127.0.0.1:8096)에서 부른 요청(`Sec-Fetch-Site: same-origin`)에만 값을 주고, 다른 사이트나 머리글 없는 요청에는 빈 내용을 준다. `Cross-Origin-Resource-Policy: same-origin`도 붙여, 다른 사이트가 `<script>`로 끌어가지 못하게 했다.
- 확인: 윈도우 크롬에서 두 칸이 채워지고 로그인 버튼 한 번에 현황 화면까지 들어감. curl로 다른 사이트 머리글을 붙이면 0바이트.

## 크롬 전체 훑기 (12/24, 폴라로이드 묶은 뒤)
- 방법: 민지 계정으로 개발 서버를 360×760 폰 크기로 열어 32곳 캡처(탭 4개·룸·사진 상세·STORY·설정 7곳·신고·초대·메뉴·반응 창·올리기·로그아웃 화면). 가로 넘침·콘솔 오류도 기록. 스크립트는 윈도우 쪽 `claude-chrome/pw/sweep.cjs`.
- 시험 계정 세션은 관리 키로 일회용 로그인 링크를 만들어 받음(비밀번호를 바꾸지 않아 폰 로그인 유지, 스크립트는 세션 작업 폴더 `mksess.mjs`, 값은 파일로만).
- 개발 서버에서 사진이 비어 보인 것은 개발 Worker가 사진 한 장에 0.4~0.9초씩 걸려서였다. 운영에서 같은 화면은 다 뜸(보기만 함).
- 고침 1: 앱을 연 직후 아래 +를 누르면 룸이 있는데도 "먼저 룸을 만들어 주세요"(운영에서도 재현). 룸 목록을 받기 전이라 비어 있던 것. 계정 자료를 한 번 다 받기 전에는 이 판단을 건너뜀(`firstLoadDone`, `uploadLockReason`). 개발 서버에서 연 직후 눌러 선택 메뉴·올리기 화면 룸 3개 확인.
- 고침 2: 사라지기 알림 문구가 받은 때 기준 "내일 새벽 4시에 사라져요"로 고정이라, 다음 날에도 그대로 남았다. 볼 때 기준으로: 지났으면 "사라졌어요", 자정이 지났으면 "오늘 새벽 4시에". 개발 서버 알림 화면에서 12/17 "사라졌어요", 12/18 "내일" 확인.

## 글만 올리기 (12/24, DB 공용 적용·Worker·앱 미배포)
- 사용자 "이미지를 안 올리고 텍스트만 올리는 것도 있어야 할 것 같은데?" → + 메뉴 "글만 쓰기". 사진과 같은 규칙: 7일 뒤 사라짐, 반응·댓글, 하루 10개 한도에 같이 셈, STORY에 그 사람 장으로 들어감, 80자.
- DB(`20261224010000_text_post.sql`): 글은 `images` 줄 하나(r2_key 비움)로 두고 `posts.has_photo=false`. 그래서 한도·만료·삭제·신고·차단·STORY 고르기가 사진과 같은 길을 탄다. `create_text_post(룸들, 글)`은 reserve_upload와 같은 검사(정지·룸 수·회원)에 빈 글 `message_required`·81자 `message_too_long`. 사진 파일이 없으니 정리 때 'purge'로 바뀌는 순간 바로 'purged'(트리거 `images_text_purged`), `edit_post`는 글 카드를 비우면 거부, `push_pending`에 `has_photo`를 실어 줌.
- 관리자(`20261224020000_text_post_admin.sql`): 사진 경로를 주는 `admin_image`·`admin_report_image`·`admin_author_image`가 글 카드면 빈 문자열(없으면 그대로 not_found). Worker `photoResponse`는 빈 경로면 204. 관리자 웹은 204면 크림색 글 카드로 그림(룸 보기·신고 상세·신고된 사람 최근 사진).
- Worker 푸시: "OO님이 룸에 글을 남겼어요", 섞이면 "사진·글 N개를 올렸어요", 반응은 "내 글에". 앱 안 알림 목록도 같은 문구, 글 알림은 오른쪽 썸네일 없음.
- 앱: `Post.textOnly`(사진 주소 빈 값, 글은 message). 사진 주소 서명은 글 카드에서 건너뜀. 신고 사유 "선정적인 사진" → "선정적인 내용". 글 카드에는 "이 사진 저장"·크게 보기 없음, 하루치 ZIP은 사진만(그날 글만 있으면 버튼 숨김).
- 시험: DB 409개 통과(글 15개 + 관리자 글 카드 2개 + 푸시 has_photo). 개발 서버 크롬(민지·서준 두 계정): 글쓰기 → 대학 동기에 올림 → 룸 카드·사진 상세·카드 안 수정·STORY 보기·STORY 저장 그림(1080×1920 받아서 봄)·STORY 탭(날짜를 하루 당겨서)·ME·ROOMS 표지·서준 알림. 로컬 Worker에 관리자 요청으로 글 카드 204·사진 200. 관리자 웹 룸 보기 화면 확인(운영 Worker 배포 전이라 그 요청만 204로 바꿔 끼움). 시험 글은 `delete_post`로 지움(바로 purged 확인).
- 시험 중 고친 것: 알림 목록·빈 룸 카드에서 빈 문자열이 `&&`로 글자 노드가 되어 오류 창(`Unexpected text node`) → `!!`로. 사진 상세에서 글 카드를 감싼 칸에 높이가 없어 글이 위로 붙어 잘림 → 칸 채움. 글 수정이 아래 한 줄 칸이라 잘려 보임 → 카드 안에서 바로 고침. STORY 장·STORY 탭 한 장 카드 글씨가 작음 → 키움.
- 다시 확인(12/24 "제대로 되는 거야?"): 80자 꽉 찬 글로 올리기·룸 카드·ROOMS 표지·ME·수정·STORY 탭(하루 당김)·서준 신고 화면. 고친 것: 올리기·수정 칸이 늘어나지 않아 긴 글의 마지막 두 줄만 보임 → 같은 글씨의 보이지 않는 글로 높이를 재는 `TextShotInput`(kit)을 올리기·수정이 같이 씀. ROOMS 표지 긴 글이 "곧 사라짐"과 겹침 → 표지는 두 줄·0.85배. 시험 글은 지움.

### 글 카드 종이 (12/24)
- `posts.paper smallint not null default 0 check 0~5`, authenticated에 칸 단위 select 허용.
- `create_text_post(p_rooms, p_message, p_paper smallint default 0)`: 옛 두 인자 함수를 지우고 다시 만듦. 번호 없이 부르는 옛 앱은 크림(0). 0~5 밖이면 `bad_paper`.
- 앱: 원격 posts select에 paper, `createTextPost(roomIds, message, paper)`.
- 시험: 번호 없이 0, 6 거부, 3 저장(scripts/db/test.mjs [글]).
- 관리자 웹(12/24, 20261224040000_admin_text_paper): `admin_report`의 photo, `admin_author_photos`, `admin_room`의 posts에 `paper`(같은 한 장은 첫 게시물 것). 형식은 그대로 json이라 옛 관리자 웹도 그대로 동작.

### 글만 올리기 운영 배포·에뮬레이터 심층 시험 (12/24)
- 운영 배포: 앱 웹(4번, 아래 고침 포함)·Worker(`7616f2c0`). DB는 앞서 적용. 관리자 웹은 이 PC `dist-admin` 다시 만듦.
- 방법: 에뮬레이터(DueGuard_Test) 크롬에 서준, PC 크롬에 민지로 운영 주소. 에뮬레이터는 홈 화면 추가 → 앱 창에서 알림 켜기(구독 저장 확인). 화면 누르기는 uiautomator 글자로 찾아 누르고, 화면 읽기 목록에 안 잡히는 웹 요소는 CDP로 위치만 재서 adb 실제 터치(세션 작업 폴더 `ua.py`·`cdp.py`, WebView 위치를 uiautomator로 읽어 자판이 떠도 맞게).
- 확인: 민지 글 → 1분 안에 서준 폰 알림 "대학 동기 / 민지님이 글을 남겼어요" → 누르면 그 글 상세. 두 번 톡 좋아요, 자판 위 댓글, + → 글만 쓰기(자판 바로 뜸, 자판 뜬 채 밀어서 보낼 룸, 룸 누르면 자판 내려감) → 올리기 → 룸 맨 위. 민지 알림 목록에 "서준님이 대학 동기에 글을 남겼어요"·댓글·"내 글에 ❤️". STORY 보기 두 장, STORY 저장이 에뮬레이터 내려받기에 1080×1920으로(그림 확인). ME 오늘 칸. 신고(불쾌하거나 선정적인 내용) → 신고한 사람 화면·STORY에서 가려짐 → 관리자 웹 신고 상세·룸 보기가 운영 Worker 204로 글 카드. 카드 안 고치기·저장, 삭제.
- 시험 중 고친 것(모두 운영 반영): ① 룸 카드 "새 사진 N"이 글에도 → 안 본 것이 글뿐이면 "새 글", 섞이면 "새 글·사진"(`newLabel`). ② STORY 사람별 글 장에 사진용 아래 그늘이 종이를 덮음 → 글 장은 그늘 없음. ③ 고치기 시작하면 커서가 글 맨 앞(이어 쓰면 앞에 붙음) → 열릴 때 글 끝으로. ④ 고치는 동안 자판이 아래 취소·저장을 가리고 댓글 칸이 보임 → 위 막대 오른쪽에 "저장", 댓글 칸 숨김(사진 한 줄 고치기도 같음). ⑤ 글 카드 삭제 확인이 "사진을 삭제할까요?" → "글을 삭제할까요?", STORY로 바꿀 때 "이 글이 STORY에 들어가요". ⑥ 관리자 신고 상세가 글 카드에도 "사진·한 줄 글·사진 삭제" → 글 카드면 "글·글 삭제".
- 정리: 시험 글 2개 삭제(신고가 걸린 채 지운 글은 증거로 남는 게 맞고, 신고 기록을 지운 뒤 `maybe_purge_image`로 purged), 신고 1건·서준 에뮬레이터 알림 구독·내려받은 파일 지움, 에뮬레이터 끔. 민지 계정 알림은 사용자 폰(12/23 구독)으로 갔을 수 있음.
- 남은 것: 실제 갤럭시에서 한글 자판으로 쓰기(에뮬레이터 입력은 영문만), 아이폰.

- 12/24 카톡 초대 카드: 그림을 정적 파일 `public/kakao-invite-blur.png` 한 장으로(흐린 폴라로이드 셋, 만들기 `scripts/dev/kakao-cards.py`). 서버(Worker) 변경 없음. 설명 "멤버 N명 · 사진은 7일 뒤 사라지는 비공개 룸", 버튼 "초대 받기". 카드 모양은 localhost가 카카오 도메인에 없어 운영 배포 뒤 휴대폰 "나와의 채팅"으로 확인

## 관리자 현황·통계에서 시험 계정 빼기 (12/28)

- 사용자: "가입 같은 거에 테스트 계정은 안 잡히게". 마이그레이션 `20261228010000_admin_stats_no_test.sql`.
- 시험 계정 = 이메일이 `@roovi.test`인 계정(T 계정 5명, 운영자 roovi@roovi.test). `private.is_test(uuid)`. JS Board `board_stats`와 같은 기준.
- `admin_stats`: 가입자·활동·날짜별·재방문(`private.retention_real`)·기능 사용·룸 크기별·한 사람 룸 수·시각·요일·한 줄 비율·이모지·프로필 사진 모두 시험 계정 뺌. 룸 크기는 실제 사람 수로 세고, 실제 사람이 없는 룸은 뺌. `admin_overview`: 가입자 수·오늘 올린 사람·살아 있는 룸도 뺌.
- 회원 목록·신고·룸 보기에는 시험 계정이 그대로 나옴(시험할 때 찾아야 함). 관리자 웹 현황 "오늘 가입"·통계 "가입자" 칸에 "시험 계정 빼고" 표시.
- DB 시험(`scripts/db/test.mjs`)의 계정은 이메일이 없어 시험 계정으로 안 잡힘(기존 통계 시험 그대로 유효).
- 12/28 적용 전 되돌리기 모드로 운영 DB에서 확인: 가입자 10 → 5, 7일 활동 7 → 3, 룸 크기 "혼자" 3개(T 계정 룸) 빠짐, 날짜별 가입 12/21 2·12/24 2·12/28 1.
- 12/28 관리자 웹 의견 탭 스크롤 안 되던 것(사용자): PC 화면은 페이지를 고정하고 영역 안에서만 스크롤하는데, 의견 목록(화면에 바로 놓인 `.list`)은 빠져 있어 아래가 잘렸음 → `admin-web/style.css`에 `main#app > .list` 영역 스크롤. 크롬 1280×760에서 11건 끝까지 내려감 확인

## 댓글 하트 (12/28)

- 사용자: "댓글에도 하트, 하트만". 마이그레이션 `20261228020000_comment_like.sql`.
- 표 `comment_likes`(댓글·사람 기본 키, 사진 id는 넣을 때 트리거가 댓글에서 채움). 읽기는 사진 반응과 같은 규칙(볼 수 있는 사진 + 내가 차단한 사람 빼고), 넣기는 그 댓글이 내게 보일 때만, 지우기는 내 것만. 누르기 한도는 사진 반응 칸(reactions)을 같이 씀.
- 알림 종류 `comment_like`, `notifications.comment_id` 칸 추가. 댓글 쓴 사람에게(자기 댓글 빼고), 같은 사람이 같은 댓글을 껐다 켜도 한 번(부분 유일 색인). 폰 알림은 "반응·댓글" 설정을 따르고 `push_pending`이 하트 단 댓글 내용을 comment 칸으로 줌.
- Worker `push.ts`: "OO님이 내 댓글을 좋아해요: 댓글"(여러 개면 "OO님 외 N명이 내 댓글을 좋아해요"). **Worker를 먼저 배포하고 DB를 입힌다**(옛 Worker는 모르는 종류를 "사진이 사라져요" 문구로 보냄).
- 앱: 사진을 받을 때 `comments(..., comment_likes(user_id))`, 켜고 끄기는 반응처럼 화면 먼저 바꾸고 댓글마다 한 줄로 서버에 맞춤(`toggleCommentLike`). 알림 탭 문구는 noteOf.
- 12/28 운영 DB에서 되돌리기 모드로 확인: T민지 → T서준 댓글 하트·알림 1건(껐다 켜도 1건), 남의 하트 못 지움, 룸 밖 T씨는 거부, 폰 알림 꺼내기 결과 "comment_like · T서준 · 날씨 좋다 나도 갈래".
- 받는 도중 누른 반응·하트(같은 날 사용자 "하트 누르고 뒤로 가면 바로 반영이 안 됨"): 서버에서 받는 중에 누르면 늦게 온 옛 상태가 방금 누른 것을 덮었음 → 누른 횟수(tapSeq)를 받기 시작 때와 비교해, 달라졌으면 받은 것 위에 원하는 상태를 다시 얹고 다음 읽기 때 새로 받음(remote/index.ts sync·load). 재현 시험(룸 → 상세 → 하트 → 바로 뒤로, 느린 연결 2.5초)은 고치기 전후 모두 정상이라 증상 원인인지는 미확정
- 사람 스토리 댓글 칸(같은 날): 서버 변경 없음, 기존 `addComment`. 쓰는 동안 진행 멈춤, 웹은 자판 높이(`useWebKeyboardInset`, kit.tsx에서 내보냄)만큼 칸을 올림.
