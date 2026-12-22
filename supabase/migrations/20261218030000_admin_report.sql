-- 신고 상세 화면 (12/18). 현황에서 신고 줄을 누르면 열린다.
-- 판단에 필요한 것: 같은 사진에 들어온 신고 전부, 올린 사람·신고한 사람의 이력, 룸 크기, 사진의 한 줄 글.
-- 사진 파일은 여기서 주지 않는다(Worker /admin/report-image, 열 때마다 기록).

create or replace function public.admin_overview() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); t timestamptz := private.now();
begin
  return json_build_object(
    'users', (select count(*) from public.profiles),
    'active_today', (select count(distinct x.author_id) from public.posts x where x.record_date = private.record_date(t)),
    'active_rooms', (select count(distinct x.room_id) from public.posts x where x.expires_at > t),
    'settings', (select row_to_json(s) from private.settings s),
    'reports', coalesce((
      select json_agg(json_build_object(
        'id', r.id, 'post_id', r.post_id, 'image_id', r.image_id, 'reason', r.reason, 'created_at', r.created_at,
        'reporter_id', r.reporter_id, 'author_id', r.author_id,
        'reporter', (select p.name from public.profiles p where p.id = r.reporter_id),
        'author', (select p.name from public.profiles p where p.id = r.author_id),
        'author_suspended', (select p.suspended_at is not null from public.profiles p where p.id = r.author_id)
      ) order by r.created_at)
      from public.reports r where r.status = 'open'
    ), '[]'::json)
  );
end $$;

create function public.admin_report(p_report uuid) returns json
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
        'reporter', (select p.name from public.profiles p where p.id = z.reporter_id)) order by z.created_at)
      from public.reports z where z.image_id = r.image_id and z.id <> r.id), '[]'::json),
    -- 다음에 볼 신고(오래된 순, 같은 사진은 한 번에 처리되므로 다른 사진만)
    'next', (select z.id from public.reports z where z.status = 'open' and z.image_id <> r.image_id order by z.created_at limit 1)
  ) into out;
  return out;
end $$;

revoke execute on function public.admin_report(uuid) from public, anon;
grant execute on function public.admin_report(uuid) to authenticated;
