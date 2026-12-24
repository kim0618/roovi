-- 관리자 웹 글 카드도 사용자가 고른 종이 색으로(12/24). 신고·작성자 사진·룸 보기 함수에 종이 번호(posts.paper, 0~5)를 더한다.
-- 같은 한 장을 여러 룸에 올려도 종이는 같으므로 첫 게시물 것을 쓴다. 돌려주는 형식(json)은 그대로라 옛 관리자 웹도 깨지지 않는다

create or replace function public.admin_report(p_report uuid) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); r public.reports; out json;
begin
  select * into r from public.reports x where x.id = p_report;
  if r.id is null then raise exception 'not_found'; end if;
  select json_build_object(
    'id', r.id, 'reason', r.reason, 'created_at', r.created_at, 'status', r.status, 'action', r.action, 'resolved_at', r.resolved_at,
    'photo', (select json_build_object(
        'posted_at', i.created_at, 'message', i.message, 'rooms', coalesce(array_length(i.room_ids, 1), 0),
        'paper', coalesce((select x.paper from public.posts x where x.image_id = i.id order by x.created_at limit 1), 0),
        'viewable', i.status in ('posted', 'purge'),
        'live', exists (select 1 from public.posts x where x.image_id = i.id and x.deleted_at is null and x.expires_at > private.now()))
      from public.images i where i.id = r.image_id),
    'room', (select json_build_object('name', m.name,
        'members', (select count(*) from public.room_members z where z.room_id = m.id))
      from public.rooms m where m.id = r.room_id),
    'author', (select json_build_object('id', p.id, 'name', p.name, 'created_at', p.created_at, 'suspended', p.suspended_at is not null,
        'reports', (select count(*) from public.reports z where z.author_id = p.id),
        'removed', (select count(distinct z.image_id) from public.reports z where z.author_id = p.id and z.action = 'remove'))
      from public.profiles p where p.id = r.author_id),
    'reporter', (select json_build_object('id', p.id, 'name', p.name,
        'made', (select count(*) from public.reports z where z.reporter_id = p.id),
        'kept', (select count(*) from public.reports z where z.reporter_id = p.id and z.action = 'keep'))
      from public.profiles p where p.id = r.reporter_id),
    'others', coalesce((select json_agg(json_build_object('reason', z.reason, 'created_at', z.created_at,
        'reporter', (select p.name from public.profiles p where p.id = z.reporter_id),
        'reporter_id', (select p.id from public.profiles p where p.id = z.reporter_id)) order by z.created_at)
      from public.reports z where z.image_id = r.image_id and z.id <> r.id), '[]'::json),
    -- 다음에 볼 신고(오래된 순, 같은 사진은 한 번에 처리되므로 다른 사진만)
    'next', (select z.id from public.reports z where z.status = 'open' and z.image_id <> r.image_id order by z.created_at limit 1)
  ) into out;
  return out;
end $$;

create or replace function public.admin_author_photos(p_report uuid) returns json
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); au uuid; out json;
begin
  select r.author_id into au from public.reports r where r.id = p_report and r.status = 'open';
  if au is null then raise exception 'not_found'; end if;
  select coalesce(json_agg(json_build_object(
      'image', i.id, 'posted_at', i.created_at, 'message', i.message, 'paper', coalesce((select x.paper from public.posts x where x.image_id = i.id order by x.created_at limit 1), 0),
      'rooms', (select string_agg(distinct m.name, ', ') from public.posts x join public.rooms m on m.id = x.room_id
        where x.image_id = i.id and x.deleted_at is null),
      'reported', exists (select 1 from public.reports z where z.image_id = i.id)
    ) order by i.created_at desc), '[]'::json) into out
  from public.images i
  where i.owner_id = au and i.status = 'posted'
    and exists (select 1 from public.posts x where x.image_id = i.id and x.deleted_at is null and x.expires_at > private.now());
  return out;
end $$;

create or replace function public.admin_room(p_room uuid) returns json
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
        'image', x.image_id, 'created_at', x.created_at, 'message', x.message, 'paper', x.paper,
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
