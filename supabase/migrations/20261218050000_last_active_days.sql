-- 마지막 활동: 7일 뒤 지워지는 기록뿐 아니라 날짜별 활동 횟수(180일)도 본다 (12/18)
-- 횟수 기록은 날짜만 있으므로 그날 시작(새벽 4시)으로 친다
create or replace function private.last_active(p uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$ select greatest(
  (select max(o.created_at) from public.posts o where o.author_id = p),
  (select max(c.created_at) from public.comments c where c.author_id = p),
  (select max(r.created_at) from public.reactions r where r.user_id = p),
  (select max(s.seen_at) from public.room_reads s where s.user_id = p),
  (select private.day_start(max(d.day)) from private.activity_days d where d.user_id = p)) $$;
