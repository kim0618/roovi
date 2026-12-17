-- 진짜 Supabase는 API로 들어온 요청에서 WHERE 없는 UPDATE·DELETE를 막는다(safeupdate, 함수 안도 마찬가지).
-- 한 줄짜리 설정 표를 WHERE 없이 고치던 관리자 스위치가 12/17 진짜 서버 시험에서 "UPDATE requires a WHERE clause"로 실패해 고친다.
-- (로컬 시험 DB에는 safeupdate가 없어 scripts/db/test.mjs가 마이그레이션 글을 따로 검사한다)
create or replace function public.admin_set_switch(p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  if p_name = 'upload_blocked' then
    update private.settings set upload_blocked = p_on, updated_at = now() where id;
  elsif p_name = 'signup_limited' then
    update private.settings set signup_limited = p_on, updated_at = now() where id;
  else
    raise exception 'bad_switch';
  end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'switch:' || p_name || '=' || p_on, null);
end $$;
