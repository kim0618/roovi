#!/bin/bash
# DB 백업 (12/21 사용자 결정: 일주일에 한 번, 이 PC에). 월요일에 사용자가 "백업해" 하면 Claude가 돌린다(11-server.md "DB 백업").
# pg_dump → 손상 검사(pg_restore --list) → ~/roovi-backup에 저장 → 성공하면 7일 넘은 백업 삭제(방침: 서버 백업 7일).
# 사진 파일은 백업하지 않는다(DB가 지우기를 정하고, 7일이면 어차피 사라짐). 접속 주소는 supabase/.env.db.local(저장소에 안 올라감)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PG=${PG:-$HOME/tools/pg17}
OUT=${BACKUP_DIR:-$HOME/roovi-backup}
export LD_LIBRARY_PATH="$PG/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
BIN="$PG/usr/lib/postgresql/17/bin"
URL=$(grep '^SUPABASE_DB_URL=' "$ROOT/supabase/.env.db.local" | cut -d= -f2-)
[ -n "$URL" ] || { echo "SUPABASE_DB_URL 없음" >&2; exit 1; }
umask 077
mkdir -p "$OUT"
name="roovi-$(TZ=Asia/Seoul date +%Y%m%d-%H%M).dump"
tmp="$OUT/.$name.part"
trap 'rm -f "$tmp"' EXIT
log() { echo "$(TZ=Asia/Seoul date '+%F %T') $*" | tee -a "$OUT/backup.log"; }
# 우리 데이터(public·private), 로그인 계정(auth), 마이그레이션 기록. 권한·소유자는 Supabase가 정하므로 빼고 뜬다
if ! "$BIN/pg_dump" "$URL" --format=custom --no-owner --no-privileges \
    -n public -n private -n auth -n supabase_migrations -f "$tmp" 2> "$OUT/.err"; then
  log "실패: pg_dump $(head -c 300 "$OUT/.err" | tr '\n' ' ')"; exit 1
fi
items=$("$BIN/pg_restore" --list "$tmp" | grep -vc '^;')
mv "$tmp" "$OUT/$name"
rm -f "$OUT/.err"
log "성공: $name $(stat -c %s "$OUT/$name")바이트, 항목 ${items}개"
# 7일 넘은 백업 지우기(방금 만든 것은 남는다)
find "$OUT" -maxdepth 1 -name 'roovi-*.dump' -mmin +$((7 * 24 * 60)) -print -delete | sed 's#.*/#삭제: #' | while read -r l; do log "$l"; done
