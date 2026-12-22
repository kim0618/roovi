-- 열람 기록 빼기 (12/18 사용자 결정)
-- 신고 사진·신고된 사람 사진·회원 상세를 볼 때마다 남기던 기록은 뺀다.
-- 처리 전 신고가 있을 때만 사진을 내주는 제한은 그대로이므로 기록이 보태는 것이 없고, 운영자는 한 명이다.
-- 정지·정지 풀기·신고 처리·스위치 같은 조치 기록은 그대로 남긴다.

create or replace function public.admin_report_image(p_report uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); k text;
begin
  select i.r2_key into k from public.reports r join public.images i on i.id = r.image_id
  where r.id = p_report and i.status in ('posted', 'purge');
  if k is null then raise exception 'not_found'; end if;
  return k;
end $$;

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
        'name', r.name, 'owner', r.owner_id = p.id, 'joined_at', m.joined_at,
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

create or replace function public.admin_author_photos(p_report uuid) returns json
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); au uuid; out json;
begin
  select r.author_id into au from public.reports r where r.id = p_report and r.status = 'open';
  if au is null then raise exception 'not_found'; end if;
  select coalesce(json_agg(json_build_object(
      'image', i.id, 'posted_at', i.created_at, 'message', i.message,
      'rooms', (select string_agg(distinct m.name, ', ') from public.posts x join public.rooms m on m.id = x.room_id
        where x.image_id = i.id and x.deleted_at is null),
      'reported', exists (select 1 from public.reports z where z.image_id = i.id)
    ) order by i.created_at desc), '[]'::json) into out
  from public.images i
  where i.owner_id = au and i.status = 'posted'
    and exists (select 1 from public.posts x where x.image_id = i.id and x.deleted_at is null and x.expires_at > private.now());
  return out;
end $$;

create or replace function public.admin_author_image(p_report uuid, p_image uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); k text;
begin
  select i.r2_key into k from public.reports r join public.images i on i.owner_id = r.author_id
  where r.id = p_report and r.status = 'open' and i.id = p_image and i.status = 'posted';
  if k is null then raise exception 'not_found'; end if;
  return k;
end $$;

-- 이미 쌓인 열람 기록 지우기
delete from private.admin_log where action in ('view_member', 'view_reported_image', 'view_author_photos', 'view_author_photo');
