#!/bin/bash
# 웹 베타를 Cloudflare(Workers 정적 사이트 roovi, web/wrangler.jsonc)에 올린다. 주소 https://roovi.tjd6189.workers.dev 사용자가 배포를 시킬 때만 실행한다.
# 사용: WORKER_URL=https://roovi-worker.<계정>.workers.dev scripts/deploy-web.sh [--dry]
#   --dry: 빌드와 검사까지만(올리지 않음)
# .env의 Supabase 주소·공개 키를 쓰고, Worker 주소는 배포된 주소로 바꾸고, 개발용 시험 계정은 비운다.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${WORKER_URL:?WORKER_URL(배포된 Worker 주소)이 필요합니다}"
SB_URL=$(grep '^EXPO_PUBLIC_SUPABASE_URL=' .env | cut -d= -f2-)
OUT=dist-web
rm -rf "$OUT"
EXPO_PUBLIC_WORKER_URL="$WORKER_URL" EXPO_PUBLIC_DEV_LOGINS= npx expo export -p web --output-dir "$OUT" >/dev/null

# 배포본 검사: 시험 계정·비밀 값·로컬 주소가 들어가면 멈춘다
if grep -rqE 'roovi\.test|sb_secret_[A-Za-z0-9]|postgres(ql)?://|localhost:87[0-9][0-9]' "$OUT"; then
  echo '배포본에 들어가면 안 되는 값이 있습니다. 멈춥니다.' >&2
  exit 1
fi
grep -rq "$WORKER_URL" "$OUT" || { echo 'Worker 주소가 배포본에 없습니다' >&2; exit 1; }

# 보안 머리글(04-security 5절): https·HSTS, 우리 주소·Supabase·Worker만 허용
# react-native-web은 스타일을 <style>로 넣어 style-src에 'unsafe-inline'이 필요하다. 스크립트는 우리 파일만
cat > "$OUT/_headers" <<EOF
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: $WORKER_URL; font-src 'self' data:; connect-src 'self' blob: data: $SB_URL $WORKER_URL; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: geolocation=(), microphone=(), camera=(self)
/_expo/*
  Cache-Control: public, max-age=31536000, immutable
EOF

if [ "${1:-}" = "--dry" ]; then echo "빌드·검사 끝: $OUT"; exit 0; fi
npx --yes wrangler@4 deploy -c web/wrangler.jsonc
