#!/usr/bin/env bash
# 관리자 웹 (12/22부터 이 PC에서만, 배포하지 않음). 인터넷에 주소가 없으니 이 PC 밖에서는 열 수 없다.
#   bash scripts/admin.sh            만들고 http://127.0.0.1:8096 에서 열기(운영 DB·운영 Worker)
#   ADMIN_LOCAL=1 bash scripts/admin.sh --dry   로컬 시험용 빌드만(보안 머리글에 로컬 Worker 8787 허용, http://localhost:… 로 열면 로컬 Worker를 부름)
# 운영 Worker는 비밀 값 ADMIN_ORIGIN=http://127.0.0.1:8096 인 주소에서 온 요청만 관리자 요청으로 받는다(사용량·신고 사진)
# 로그인 아이디·비밀번호는 admin-web/.env.local (저장소에 안 올라감)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=dist-admin
PORT=8096
SB=https://bxuwwamxxynsngdpsgdp.supabase.co
WORKER=https://roovis-api.pages.dev
[ -n "${ADMIN_LOCAL:-}" ] && WORKER="$WORKER http://localhost:8787"

rm -rf "$OUT" && mkdir -p "$OUT/vendor"
cp admin-web/index.html admin-web/app.js admin-web/style.css "$OUT/"
cp node_modules/@supabase/supabase-js/dist/umd/supabase.js "$OUT/vendor/"
printf 'User-agent: *\nDisallow: /\n' > "$OUT/robots.txt"
cat > "$OUT/_headers" <<H
/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src $SB $WORKER; form-action 'none'; base-uri 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Cache-Control: no-store
H

# 비밀 값이 섞여 들어가지 않았는지
if grep -rEl 'sb_secret_[A-Za-z0-9]|postgres(ql)?://' "$OUT" --exclude=supabase.js; then echo "비밀 값처럼 보이는 글이 있어 멈춤"; exit 1; fi

[ "${1:-}" = "--dry" ] && { echo "dist-admin 준비됨"; exit 0; }
echo "관리자 웹: http://127.0.0.1:$PORT  (끄려면 Ctrl+C)"
exec node scripts/admin-serve.mjs "$OUT" "$PORT"
