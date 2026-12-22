-- 관리자 전용 웹 (12/17): 운영자 계정은 앱 프로필 없이 관리자 웹에서만 쓴다.
-- 관리자 여부는 그대로 private.admins 한 곳에서 정한다.

-- 운영자인지(관리자 웹 로그인 직후·Worker 관리자 경로). 프로필이 없어도 된다
create function public.admin_check() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_admin() $$;

-- 정지된 사람 목록(정지 풀기용)
create function public.admin_suspended() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  return coalesce((
    select json_agg(json_build_object('id', p.id, 'name', p.name, 'suspended_at', p.suspended_at) order by p.suspended_at desc)
    from public.profiles p where p.suspended_at is not null
  ), '[]'::json);
end $$;

-- 최근 관리자 기록(자동 조치 포함). 대상이 사람이면 이름을 붙인다
create function public.admin_recent_log(p_limit int) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  return coalesce((
    select json_agg(x order by x.id desc) from (
      select l.id, l.action, l.target, l.created_at,
        (select p.name from public.profiles p where p.id::text = l.target) as target_name
      from private.admin_log l order by l.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) x
  ), '[]'::json);
end $$;

revoke execute on function public.admin_check(), public.admin_suspended(), public.admin_recent_log(int) from public, anon;
grant execute on function public.admin_check(), public.admin_suspended(), public.admin_recent_log(int) to authenticated;
