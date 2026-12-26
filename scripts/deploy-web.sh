#!/bin/bash
# 웹 베타를 Cloudflare Pages(프로젝트 roovis)에 올린다. 주소 https://roovis.pages.dev 사용자가 배포를 시킬 때만 실행한다.
# 사용: WORKER_URL=https://roovis-api.pages.dev scripts/deploy-web.sh [--dry]
#   --dry: 빌드와 검사까지만(올리지 않음)
# .env의 Supabase 주소·공개 키를 쓰고, Worker 주소는 배포된 주소로 바꾸고, 개발용 시험 계정은 비운다.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${WORKER_URL:?WORKER_URL(배포된 Worker 주소)이 필요합니다}"
SB_URL=$(grep '^EXPO_PUBLIC_SUPABASE_URL=' .env | cut -d= -f2-)
OUT=dist-web
rm -rf "$OUT"
EXPO_PUBLIC_WORKER_URL="$WORKER_URL" EXPO_PUBLIC_DEV_LOGINS= npx expo export -p web --output-dir "$OUT" >/dev/null

# Pages는 node_modules라는 이름의 폴더를 올리지 않는다(12/17: 글꼴 3개가 빠져 그 주소로 index.html이 나감).
# Expo가 글꼴·아이콘을 assets/node_modules/에 두므로 폴더 이름과 앱 안의 경로를 assets/vendor/로 바꾼다
if [ -d "$OUT/assets/node_modules" ]; then
  mv "$OUT/assets/node_modules" "$OUT/assets/vendor"
  grep -rlF '/assets/node_modules/' "$OUT" | xargs -r sed -i 's#/assets/node_modules/#/assets/vendor/#g'
fi
if find "$OUT" -path '*node_modules*' | grep -q . || grep -rqF 'assets/node_modules/' "$OUT"; then
  echo 'node_modules 경로가 남아 있습니다(Pages가 안 올림). 멈춥니다.' >&2
  exit 1
fi

# 배포본 검사: 시험 계정·비밀 값·로컬 주소가 들어가면 멈춘다
if grep -rqE 'roovi\.test|sb_secret_[A-Za-z0-9]|postgres(ql)?://|localhost:87[0-9][0-9]' "$OUT"; then
  echo '배포본에 들어가면 안 되는 값이 있습니다. 멈춥니다.' >&2
  exit 1
fi
grep -rq "$WORKER_URL" "$OUT" || { echo 'Worker 주소가 배포본에 없습니다' >&2; exit 1; }
# Expo 기본 틀은 <html lang="en"> → 크롬이 영어로 알고 번역 창을 띄운다(12/23). 한국어로 바꾼다
sed -i 's/<html lang="en">/<html lang="ko">/' "$OUT/index.html"
grep -q '<html lang="ko">' "$OUT/index.html" || { echo 'index.html 언어를 ko로 못 바꿨습니다' >&2; exit 1; }
# 12/26 아이폰: 홈 바 높이(safe-area-inset)를 받으려면 viewport-fit=cover가 처음 읽는 HTML에 있어야 한다(앱이 뜬 뒤 끼우면 사파리가 안 볼 수 있음)
sed -i 's/<meta name="viewport" content="\([^"]*\)"/<meta name="viewport" content="\1, viewport-fit=cover"/' "$OUT/index.html"
grep -q 'viewport-fit=cover' "$OUT/index.html" || { echo 'index.html에 viewport-fit=cover를 못 넣었습니다' >&2; exit 1; }
# 웹 푸시(12/18): 서비스 워커·manifest가 있고 VAPID 공개 키가 들어갔는지
VAPID=$(grep '^EXPO_PUBLIC_VAPID_PUBLIC_KEY=' .env | cut -d= -f2-)
[ -f "$OUT/sw.js" ] && [ -f "$OUT/manifest.json" ] || { echo 'sw.js·manifest.json이 배포본에 없습니다' >&2; exit 1; }
[ -n "$VAPID" ] && grep -rqF "$VAPID" "$OUT" || { echo 'VAPID 공개 키가 배포본에 없습니다(알림이 안 켜짐)' >&2; exit 1; }

# 보안 머리글(04-security 5절): https·HSTS, 우리 주소·Supabase·Worker만 허용
# react-native-web은 스타일을 <style>로 넣어 style-src에 'unsafe-inline'이 필요하다. 스크립트는 우리 파일 + 카카오 공유 SDK(무결성 확인)만
# 12/21: 카카오 로그인 토큰 교환(kauth.kakao.com)·카카오 SDK API(kapi.kakao.com)를 연결 허용
cat > "$OUT/_headers" <<EOF
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: default-src 'self'; script-src 'self' https://t1.kakaocdn.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: $WORKER_URL; font-src 'self' data:; connect-src 'self' blob: data: $SB_URL $WORKER_URL https://kauth.kakao.com https://kapi.kakao.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: geolocation=(), microphone=(), camera=(self)
/_expo/*
  Cache-Control: public, max-age=31536000, immutable
/sw.js
  Cache-Control: no-cache
EOF

if [ "${1:-}" = "--dry" ]; then echo "빌드·검사 끝: $OUT"; exit 0; fi
# 배포본 폴더 안에서 부른다(앱 루트에서 부르면 wrangler가 자동 설정으로 직접 빌드해 올릴 수 있다, 12/17)
(cd "$OUT" && npx --yes wrangler@4 pages deploy . --project-name roovis --branch main --commit-dirty=true)

# 배포 뒤 확인: 모든 글꼴이 글꼴로 나오는지(없는 파일은 index.html로 대신 나와 200이 되므로 종류로 본다)
sleep 5
bad=0
for f in $(cd "$OUT" && find . -name '*.ttf' | sed 's#^\.##'); do
  t=$(curl -s -o /dev/null -w '%{content_type}' "https://roovis.pages.dev$f")
  case "$t" in text/html*) echo "글꼴이 안 나옴: $f" >&2; bad=1;; esac
done
[ "$bad" = 0 ] && echo '배포 확인: 글꼴 모두 나옴'
exit $bad
