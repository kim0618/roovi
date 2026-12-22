-- 회원 목록 쪽 나누기 (12/18): 한 번에 가져올 수(p_limit, 기본 50, 최대 100)를 받는다
drop function public.admin_members(text, text, int);

create function public.admin_members(p_query text, p_sort text, p_offset int, p_limit int default 50) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); q text := nullif(btrim(coalesce(p_query, '')), '');
  today date := private.record_date(private.now());
begin
  return json_build_object(
    'total', (select count(*) from public.profiles p where q is null or p.name ilike '%' || q || '%'),
    'rows', coalesce((
      select json_agg(x) from (
        select p.id, p.name, p.created_at, p.suspended_at, u.last_sign_in_at, l.last_active_at,
          (select count(distinct a2.day) from private.activity_days a2 where a2.user_id = p.id and a2.day > today - 14) as days_14,
          (select count(*) from public.images i where i.owner_id = p.id and i.bytes is not null and i.record_date > today - 7) as uploads_7d,
          (select count(*) from public.room_members m where m.user_id = p.id) as rooms,
          (select count(*) from public.rooms r where r.owner_id = p.id) as owns,
          (select count(*) from public.reports r where r.author_id = p.id) as reports
        from public.profiles p
        left join auth.users u on u.id = p.id
        cross join lateral (select private.last_active(p.id) as last_active_at) l
        where q is null or p.name ilike '%' || q || '%'
        order by
          case when p_sort = 'reports' then (select count(*) from public.reports r where r.author_id = p.id) end desc nulls last,
          case when p_sort = 'active' then l.last_active_at end desc nulls last,
          p.created_at desc, p.id
        limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
      ) x
    ), '[]'::json)
  );
end $$;

revoke execute on function public.admin_members(text, text, int, int) from public, anon;
grant execute on function public.admin_members(text, text, int, int) to authenticated;
