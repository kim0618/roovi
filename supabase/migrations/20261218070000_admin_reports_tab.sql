-- 관리자 웹 신고 탭 (12/18): 처리한 신고 목록, 탭에 붙일 처리 전 신고 수(같은 사진은 하나로)
create function public.admin_open_reports() returns int
language sql stable security definer set search_path = ''
as $$ select case when private.is_admin() then (select count(distinct r.image_id)::int from public.reports r where r.status = 'open') end $$;

create function public.admin_done_reports(p_limit int) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  return coalesce((
    select json_agg(x order by x.resolved_at desc) from (
      select r.id, r.image_id, r.reason, r.action, r.resolved_at, r.created_at,
        (select p.name from public.profiles p where p.id = r.author_id) as author,
        (select p.name from public.profiles p where p.id = r.reporter_id) as reporter
      from public.reports r where r.status = 'resolved'
      order by r.resolved_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) x
  ), '[]'::json);
end $$;

revoke execute on function public.admin_open_reports(), public.admin_done_reports(int) from public, anon;
grant execute on function public.admin_open_reports(), public.admin_done_reports(int) to authenticated;
