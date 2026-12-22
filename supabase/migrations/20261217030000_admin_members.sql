-- 관리자 웹 회원 목록·상세 (12/17). 운영자도 사진·글·댓글 내용은 못 본다(신고된 사진만, 기존 원칙).
-- 상세를 열 때마다 관리자 기록을 남긴다.

-- 이메일 가리기: 앞 두 글자 + *** + @도메인
create function private.mask_email(e text) returns text
language sql immutable set search_path = ''
as $$ select case when e is null or position('@' in e) = 0 then null
  else left(split_part(e, '@', 1), 2) || '***@' || split_part(e, '@', 2) end $$;

-- 회원 목록: 이름 검색, 정렬(recent 최근 가입순 / reports 받은 신고 많은 순), 50개씩
create function public.admin_members(p_query text, p_sort text, p_offset int) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  return json_build_object(
    'total', (select count(*) from public.profiles p where q is null or p.name ilike '%' || q || '%'),
    'rows', coalesce((
      select json_agg(x) from (
        select p.id, p.name, p.created_at, p.suspended_at,
          (select max(o.created_at) from public.posts o where o.author_id = p.id) as last_post_at,
          (select count(*) from public.room_members m where m.user_id = p.id) as rooms,
          (select count(*) from public.reports r where r.author_id = p.id) as reports
        from public.profiles p
        where q is null or p.name ilike '%' || q || '%'
        order by
          case when p_sort = 'reports' then (select count(*) from public.reports r where r.author_id = p.id) end desc nulls last,
          p.created_at desc, p.id
        limit 50 offset greatest(coalesce(p_offset, 0), 0)
      ) x
    ), '[]'::json)
  );
end $$;

-- 회원 상세: 기본 정보, 참여 룸(이름·인원·방장), 최근 7일 날짜별 올린 장수, 받은·한 신고, 이 사람에 대한 관리자 기록
create function public.admin_member(p_user uuid) returns json
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); today date := private.record_date(private.now()); out json;
begin
  select json_build_object(
    'id', p.id, 'name', p.name, 'created_at', p.created_at, 'suspended_at', p.suspended_at,
    'email', private.mask_email(u.email),
    'provider', u.raw_app_meta_data ->> 'provider',
    'rooms', coalesce((
      select json_agg(json_build_object(
        'name', r.name, 'owner', r.owner_id = p.id, 'joined_at', m.joined_at,
        'members', (select count(*) from public.room_members z where z.room_id = r.id)
      ) order by m.joined_at desc)
      from public.room_members m join public.rooms r on r.id = m.room_id where m.user_id = p.id
    ), '[]'::json),
    'week', (
      select json_agg(json_build_object('date', d::date, 'count',
        (select count(distinct o.image_id) from public.posts o where o.author_id = p.id and o.record_date = d::date)) order by d)
      from generate_series(today - 6, today, interval '1 day') d
    ),
    'reports_received', coalesce((
      select json_agg(json_build_object('reason', r.reason, 'status', r.status, 'action', r.action, 'created_at', r.created_at,
        'other', (select x.name from public.profiles x where x.id = r.reporter_id)) order by r.created_at desc)
      from public.reports r where r.author_id = p.id
    ), '[]'::json),
    'reports_made', coalesce((
      select json_agg(json_build_object('reason', r.reason, 'status', r.status, 'action', r.action, 'created_at', r.created_at,
        'other', (select x.name from public.profiles x where x.id = r.author_id)) order by r.created_at desc)
      from public.reports r where r.reporter_id = p.id
    ), '[]'::json),
    'log', coalesce((
      select json_agg(json_build_object('action', l.action, 'created_at', l.created_at) order by l.id desc)
      from private.admin_log l where l.target = p.id::text and l.action <> 'view_member'
    ), '[]'::json)
  ) into out
  from public.profiles p left join auth.users u on u.id = p.id
  where p.id = p_user;
  if out is null then raise exception 'not_found'; end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'view_member', p_user::text);
  return out;
end $$;

revoke execute on function private.mask_email(text) from public, anon, authenticated;
revoke execute on function public.admin_members(text, text, int), public.admin_member(uuid) from public, anon;
grant execute on function public.admin_members(text, text, int), public.admin_member(uuid) to authenticated;
