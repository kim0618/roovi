-- 베타 동안 관리자가 룸 사진을 모두 볼 수 있게(12/18 사용자 결정 "베타테스트 때는 사진 다 관리자가 볼 수 있게").
-- 설정 admin_browse(기본 켬)를 끄면 둘러보기 RPC가 모두 막히고 신고된 사진만 볼 수 있던 원래대로 돌아간다.
-- 베타 약관·방침에 "베타 동안 운영자가 서비스 점검을 위해 사진을 볼 수 있다"를 알리고 동의받는 것이 전제(docs/10-legal-draft.md).

alter table private.settings add column admin_browse boolean not null default true;

create or replace function public.admin_set_switch(p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  if p_name = 'upload_blocked' then
    update private.settings set upload_blocked = p_on, updated_at = now() where id;
  elsif p_name = 'signup_limited' then
    update private.settings set signup_limited = p_on, updated_at = now() where id;
  elsif p_name = 'admin_browse' then
    update private.settings set admin_browse = p_on, updated_at = now() where id;
  else
    raise exception 'bad_switch';
  end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'switch:' || p_name || '=' || p_on, null);
end $$;

-- 관리자 + 둘러보기 켜짐
create function private.require_browse() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  if not (select s.admin_browse from private.settings s) then raise exception 'browse_off'; end if;
  return a;
end $$;
revoke execute on function private.require_browse() from public, anon, authenticated;

-- 지금 룸에 보이는 게시물(지우지 않았고 7일 안, 사진 파일 있음)
create function private.live_post(p public.posts) returns boolean
language sql stable set search_path = ''
as $$ select p.deleted_at is null and p.expires_at > private.now()
  and exists (select 1 from public.images i where i.id = p.image_id and i.status = 'posted') $$;
revoke execute on function private.live_post(public.posts) from public, anon, authenticated;

-- 룸 목록: 최근에 사진이 올라온 순
create function public.admin_rooms() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_browse(); out json;
begin
  select coalesce(json_agg(x order by x.last_post desc nulls last, x.created_at desc), '[]'::json) into out from (
    select r.id, r.name, r.created_at,
      (select p.name from public.profiles p where p.id = r.owner_id) owner,
      (select count(*) from public.room_members m where m.room_id = r.id) members,
      (select count(*) from public.posts p where p.room_id = r.id and private.live_post(p)) photos,
      (select max(p.created_at) from public.posts p where p.room_id = r.id and private.live_post(p)) last_post
    from public.rooms r
  ) x;
  return out;
end $$;

-- 룸 하나: 멤버와 지금 보이는 사진 전부
create function public.admin_room(p_room uuid) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_browse(); out json;
begin
  select json_build_object(
    'id', r.id, 'name', r.name, 'created_at', r.created_at,
    'owner', (select json_build_object('id', p.id, 'name', p.name) from public.profiles p where p.id = r.owner_id),
    'members', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'joined_at', m.joined_at, 'owner', p.id = r.owner_id) order by m.joined_at)
      from public.room_members m join public.profiles p on p.id = m.user_id where m.room_id = r.id), '[]'::json),
    'posts', coalesce((select json_agg(json_build_object(
        'image', x.image_id, 'created_at', x.created_at, 'message', x.message,
        'author', (select json_build_object('id', p.id, 'name', p.name) from public.profiles p where p.id = x.author_id),
        'comments', (select count(*) from public.comments c where c.post_id = x.id),
        'reactions', (select count(*) from public.reactions z where z.post_id = x.id),
        'reported', exists (select 1 from public.reports z where z.image_id = x.image_id)
      ) order by x.created_at desc)
      from public.posts x where x.room_id = r.id and private.live_post(x)), '[]'::json)
  ) into out
  from public.rooms r where r.id = p_room;
  if out is null then raise exception 'not_found'; end if;
  return out;
end $$;

-- 사진 파일 키: 어느 룸에든 지금 보이는 사진만
create function public.admin_image(p_image uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_browse(); k text;
begin
  select i.r2_key into k from public.images i
  where i.id = p_image and i.status = 'posted'
    and exists (select 1 from public.posts x where x.image_id = i.id and private.live_post(x));
  if k is null then raise exception 'not_found'; end if;
  return k;
end $$;

revoke execute on function public.admin_rooms() from public, anon;
revoke execute on function public.admin_room(uuid) from public, anon;
revoke execute on function public.admin_image(uuid) from public, anon;
grant execute on function public.admin_rooms() to authenticated;
grant execute on function public.admin_room(uuid) to authenticated;
grant execute on function public.admin_image(uuid) to authenticated;

-- 회원 상세: 참여 룸에 id(룸 화면 링크)
create or replace function public.admin_member(p_user uuid) returns json
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); today date := private.record_date(private.now()); t timestamptz := private.now(); out json;
begin
  select json_build_object(
    'id', p.id, 'name', p.name, 'created_at', p.created_at, 'suspended_at', p.suspended_at,
    'email', private.mask_email(u.email),
    'provider', u.raw_app_meta_data ->> 'provider',
    'last_sign_in_at', u.last_sign_in_at,
    'last_active_at', private.last_active(p.id),
    'avatar', p.photo_key is not null,
    'activity', json_build_object(
      'uploads', (select count(*) from public.images i where i.owner_id = p.id and i.bytes is not null and i.record_date > today - 7),
      'comments', (select count(*) from public.comments c where c.author_id = p.id and c.created_at > t - interval '7 days'),
      'reactions', (select count(*) from public.reactions r where r.user_id = p.id and r.created_at > t - interval '7 days'),
      'reactions_got', (select count(*) from public.reactions r join public.posts o on o.id = r.post_id
        where o.author_id = p.id and r.user_id <> p.id and r.created_at > t - interval '7 days'),
      'saves', (select count(*) from public.story_saves s where s.user_id = p.id and s.record_date > today - 7),
      'days_30', (select count(*) from private.activity_days d where d.user_id = p.id and d.day > today - 30),
      'blocked_by', (select count(*) from public.blocks b where b.blocked_id = p.id),
      'blocking', (select count(*) from public.blocks b where b.blocker_id = p.id)
    ),
    'days', (
      select json_agg(json_build_object('date', g.d, 'uploads', coalesce(d.uploads, 0), 'comments', coalesce(d.comments, 0),
        'reactions', coalesce(d.reactions, 0), 'opens', coalesce(d.opens, 0)) order by g.d)
      from (select today - i as d from generate_series(0, 13) i) g
      left join private.activity_days d on d.user_id = p.id and d.day = g.d
    ),
    'rooms', coalesce((
      select json_agg(json_build_object(
        'id', r.id, 'name', r.name, 'owner', r.owner_id = p.id, 'joined_at', m.joined_at,
        'members', (select count(*) from public.room_members z where z.room_id = r.id)
      ) order by m.joined_at desc)
      from public.room_members m join public.rooms r on r.id = m.room_id where m.user_id = p.id
    ), '[]'::json),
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
      from private.admin_log l where l.target = p.id::text
    ), '[]'::json)
  ) into out
  from public.profiles p left join auth.users u on u.id = p.id
  where p.id = p_user;
  if out is null then raise exception 'not_found'; end if;
  return out;
end $$;
