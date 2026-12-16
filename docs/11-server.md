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

## 계정을 만든 뒤 할 일 (순서)

1. Supabase 개발용 프로젝트(서울 지역): 마이그레이션 2개 입히기, API 노출 스키마에 `private`가 없는지 확인
2. `.env`(앱): `.env.example` 복사해 URL·공개 키·Worker 주소. **서비스 키는 `worker/.dev.vars`에만**(대화에 붙이지 않음)
3. `SUPABASE_URL=… SUPABASE_SECRET_KEY=… node scripts/dev-users.mjs` → 나온 줄을 `.env`에
4. Worker 로컬: `cd worker && npm i && npx wrangler dev`(R2는 로컬 흉내 저장소). `/dev` 화면 "시험 계정" A·B로 두 사람 시나리오(03-phase0 A-1)
5. 같은 보안 시험을 실제 Supabase에서 다시(09-db "알고 있는 한계")
6. 진짜 서버에서 먼저 볼 것: PostgREST가 함수 결과를 주는 모양(`complete_upload`처럼 여러 값을 돌려주는 함수), STORY 대표 사진 바꾸기(upsert와 열 권한), 새 비밀 키(`sb_secret_`) 헤더 방식, 토큰 검증(JWKS 또는 예전 JWT 비밀), 사진 다시 저장 뒤 실제 크기·화질

## 아직 안 한 것

- 카카오·Google 로그인(맨 마지막), 앱 푸시(FCM·APNs), 웹 푸시
- 프로필 사진·룸 대표 사진 바꾸기(Worker로 파일을 받은 뒤 RPC)
- Worker 요청 속도 제한(Cloudflare 무료 규칙 1개를 업로드 경로에), Turnstile
- 관리자 화면의 Workers 요청 수·DB 용량은 대시보드에서 본다(무료 API 없음, 화면에는 0)
- 하루치 ZIP·STORY 저장이 진짜 사진 주소(CORS)로 되는지는 계정 뒤 확인
