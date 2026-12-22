-- 관리자 통계 (12/18). 사용자에게 따로 묻지 않고, 이미 생기는 활동으로만 분석한다.
-- 게시물·댓글·반응·스토리 기록은 7일 뒤 지워지므로, 재방문 같은 긴 흐름을 보려고
-- 사람·날짜마다 활동 "횟수"만 따로 센다(사진·글·댓글 내용, 룸 이름은 넣지 않는다). 180일 뒤 지운다.

create table private.activity_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  uploads int not null default 0,
  comments int not null default 0,
  reactions int not null default 0,
  opens int not null default 0,
  saves int not null default 0,
  primary key (user_id, day)
);
create index activity_days_day_idx on private.activity_days (day);

create function private.bump(p_user uuid, p_kind text) returns void
language sql security definer set search_path = ''
as $$
  insert into private.activity_days as a (user_id, day, uploads, comments, reactions, opens, saves)
  values (p_user, private.record_date(private.now()),
    (p_kind = 'upload')::int, (p_kind = 'comment')::int, (p_kind = 'reaction')::int,
    (p_kind = 'open')::int, (p_kind = 'save')::int)
  on conflict (user_id, day) do update set
    uploads = a.uploads + excluded.uploads, comments = a.comments + excluded.comments,
    reactions = a.reactions + excluded.reactions, opens = a.opens + excluded.opens,
    saves = a.saves + excluded.saves
$$;

create function private.track_activity() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'images' then
    if new.owner_id is not null then perform private.bump(new.owner_id, 'upload'); end if;
  elsif tg_table_name = 'comments' then perform private.bump(new.author_id, 'comment');
  elsif tg_table_name = 'reactions' then perform private.bump(new.user_id, 'reaction');
  elsif tg_table_name = 'room_reads' then perform private.bump(new.user_id, 'open');
  elsif tg_table_name = 'story_saves' then perform private.bump(new.user_id, 'save');
  end if;
  return null;
end $$;

-- 사진 한 장을 여러 룸에 올려도 한 번(파일이 reserved → posted 될 때)
create trigger images_track after update of status on public.images
  for each row when (old.status = 'reserved' and new.status = 'posted') execute function private.track_activity();
create trigger comments_track after insert on public.comments for each row execute function private.track_activity();
create trigger reactions_track after insert on public.reactions for each row execute function private.track_activity();
create trigger room_reads_track after insert or update on public.room_reads for each row execute function private.track_activity();
create trigger story_saves_track after insert on public.story_saves for each row execute function private.track_activity();

revoke execute on function private.bump(uuid, text), private.track_activity() from public, anon, authenticated;

-- 마지막 활동: 올림·댓글·반응·룸 열기 중 가장 늦은 것
create function private.last_active(p uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$ select greatest(
  (select max(o.created_at) from public.posts o where o.author_id = p),
  (select max(c.created_at) from public.comments c where c.author_id = p),
  (select max(r.created_at) from public.reactions r where r.user_id = p),
  (select max(s.seen_at) from public.room_reads s where s.user_id = p)) $$;
revoke execute on function private.last_active(uuid) from public, anon, authenticated;

-- 회원 목록: 정렬 recent(최근 가입) / active(최근 활동) / reports(받은 신고)
create or replace function public.admin_members(p_query text, p_sort text, p_offset int) returns json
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
        limit 50 offset greatest(coalesce(p_offset, 0), 0)
      ) x
    ), '[]'::json)
  );
end $$;

-- 회원 상세: 기존 항목 + 마지막 접속·활동, 7일 활동 횟수, 최근 14일 날짜별 활동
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
      from private.admin_log l where l.target = p.id::text and l.action <> 'view_member'
    ), '[]'::json)
  ) into out
  from public.profiles p left join auth.users u on u.id = p.id
  where p.id = p_user;
  if out is null then raise exception 'not_found'; end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'view_member', p_user::text);
  return out;
end $$;

-- 통계: 사람 수와 횟수만 (누가 무엇을 올렸는지는 없다)
create function public.admin_stats() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); today date := private.record_date(private.now()); t timestamptz := private.now();
  since date := (select min(d.day) from private.activity_days d);
  active7 bigint;
begin
  select count(distinct d.user_id) into active7 from private.activity_days d where d.day > today - 7;
  return json_build_object(
    'since', since,
    'members', (select count(*) from public.profiles),
    'active_1', (select count(*) from private.activity_days d where d.day = today),
    'active_7', active7,
    'active_30', (select count(distinct d.user_id) from private.activity_days d where d.day > today - 30),

    -- 최근 14일 날짜별
    'daily', (
      select json_agg(json_build_object('date', g.d,
        'active', (select count(*) from private.activity_days d where d.day = g.d),
        'uploads', (select coalesce(sum(d.uploads), 0) from private.activity_days d where d.day = g.d),
        'comments', (select coalesce(sum(d.comments), 0) from private.activity_days d where d.day = g.d),
        'reactions', (select coalesce(sum(d.reactions), 0) from private.activity_days d where d.day = g.d),
        'signups', (select count(*) from public.profiles p where private.record_date(coalesce(p.terms_agreed_at, p.created_at)) = g.d)
      ) order by g.d)
      from (select today - i as d from generate_series(0, 13) i) g
    ),

    -- 재방문: 지난주에 쓴 사람 중 이번 주에도 쓴 사람, 가입 다음 날·1주 뒤에 다시 온 사람
    'retention', json_build_object(
      'last_week', (select count(distinct d.user_id) from private.activity_days d where d.day between today - 13 and today - 7),
      'both_weeks', (select count(distinct d.user_id) from private.activity_days d where d.day between today - 13 and today - 7
        and exists (select 1 from private.activity_days e where e.user_id = d.user_id and e.day > today - 7)),
      'd1_base', (select count(*) from public.profiles p where private.record_date(coalesce(p.terms_agreed_at, p.created_at)) between since and today - 1),
      'd1', (select count(*) from public.profiles p where private.record_date(coalesce(p.terms_agreed_at, p.created_at)) between since and today - 1
        and exists (select 1 from private.activity_days e where e.user_id = p.id and e.day = private.record_date(coalesce(p.terms_agreed_at, p.created_at)) + 1)),
      'w1_base', (select count(*) from public.profiles p where private.record_date(coalesce(p.terms_agreed_at, p.created_at)) between since and today - 7),
      'w1', (select count(*) from public.profiles p where private.record_date(coalesce(p.terms_agreed_at, p.created_at)) between since and today - 7
        and exists (select 1 from private.activity_days e where e.user_id = p.id
          and e.day between private.record_date(coalesce(p.terms_agreed_at, p.created_at)) + 7 and private.record_date(coalesce(p.terms_agreed_at, p.created_at)) + 13))
    ),

    -- 최근 7일, 활동한 사람 중 각 기능을 쓴 사람
    'features', (
      select json_build_object(
        'uploaded', count(*) filter (where s.uploads > 0),
        'commented', count(*) filter (where s.comments > 0),
        'reacted', count(*) filter (where s.reactions > 0),
        'saved', count(*) filter (where s.saves > 0),
        'viewers', count(*) filter (where s.uploads = 0 and s.comments = 0 and s.reactions = 0),
        'uploads', coalesce(sum(s.uploads), 0)
      )
      from (select d.user_id, sum(d.uploads) uploads, sum(d.comments) comments, sum(d.reactions) reactions, sum(d.saves) saves
        from private.activity_days d where d.day > today - 7 group by d.user_id) s
    ),

    -- 룸 크기별: 룸 수, 7일 안에 사진이 올라온 룸, 7일 사진 수, 올린 사람 비율
    'rooms', coalesce((
      select json_agg(json_build_object('label', z.label, 'rooms', z.rooms, 'live', z.live, 'photos', z.photos, 'poster_share', z.poster_share) order by z.ord)
      from (
        select case when rs.n <= 1 then '혼자' when rs.n = 2 then '2명' when rs.n <= 5 then '3~5명'
            when rs.n <= 10 then '6~10명' else '11명 이상' end as label,
          min(rs.n) as ord, count(*) as rooms, count(*) filter (where rs.photos > 0) as live,
          sum(rs.photos) as photos, round(avg(rs.posters::numeric / greatest(rs.n, 1)), 2) as poster_share
        from (
          select r.id,
            (select count(*) from public.room_members m where m.room_id = r.id) as n,
            (select count(distinct x.image_id) from public.posts x where x.room_id = r.id and x.deleted_at is null and x.record_date > today - 7) as photos,
            (select count(distinct x.author_id) from public.posts x where x.room_id = r.id and x.deleted_at is null and x.record_date > today - 7) as posters
          from public.rooms r
        ) rs
        group by 1
      ) z
    ), '[]'::json),

    -- 한 사람이 들어간 룸 수
    'rooms_per_user', (
      select json_build_object('0', count(*) filter (where k.n = 0), '1', count(*) filter (where k.n = 1),
        '2', count(*) filter (where k.n = 2), '3+', count(*) filter (where k.n >= 3))
      from (select (select count(*) from public.room_members m where m.user_id = p.id) n from public.profiles p) k
    ),

    -- 올린 시각(한국 시간 0~23시), 최근 7일
    'hours', (
      select json_agg(coalesce(c.n, 0) order by h.h)
      from generate_series(0, 23) h(h)
      left join (select extract(hour from i.created_at at time zone 'Asia/Seoul')::int hh, count(*) n
        from public.images i where i.bytes is not null and i.created_at > t - interval '7 days' group by 1) c on c.hh = h.h
    ),

    -- 요일(1=월 … 7=일), 최근 4주 올린 장수
    'weekdays', (
      select json_agg(coalesce(c.n, 0) order by w.w)
      from generate_series(1, 7) w(w)
      left join (select extract(isodow from d.day)::int dw, sum(d.uploads) n
        from private.activity_days d where d.day > today - 28 group by 1) c on c.dw = w.w
    ),

    -- 사진에 한 줄을 붙인 비율, 반응 이모지, 프로필 사진 설정
    'message_share', (select json_build_object('with', count(*) filter (where i.message <> ''), 'all', count(*))
      from public.images i where i.bytes is not null and i.record_date > today - 7),
    'emoji', coalesce((select json_object_agg(e.emoji, e.n) from (
      select r.emoji, count(*) n from public.reactions r where r.created_at > t - interval '7 days' group by 1) e), '{}'::json),
    'profile_photo', (select count(*) from public.profiles p where p.photo_key is not null)
  );
end $$;

revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

create or replace function public.run_maintenance() returns table (r2_key text)
language plpgsql security definer set search_path = ''
as $$
declare t timestamptz := private.now(); today date := private.record_date(private.now());
begin
  -- 만료 하루 전 저장 안내 (그 사진을 볼 수 있는 사람에게, 사람·룸·날짜마다 한 번)
  insert into public.notifications (user_id, kind, room_id, record_date, created_at)
  select distinct m.user_id, 'expiring', x.room_id, x.record_date, t
  from public.posts x join public.room_members m on m.room_id = x.room_id and x.created_at >= m.visible_from
  where x.deleted_at is null and x.expires_at > t and x.expires_at <= t + interval '1 day'
  on conflict do nothing;

  -- 보관 상한이 지난 신고는 자동 종료 (관리자 목록에 영원히 남지 않게)
  update public.reports set status = 'resolved', resolved_at = t, action = 'expired'
  where status = 'open' and created_at <= t - make_interval(days => (select s.report_hold_days from private.settings s));

  -- 만료된 게시물 (처리 중인 신고가 걸린 건 보관 상한까지 증거로 남긴다)
  delete from public.posts x
  where x.expires_at <= t and not private.held_by_report(x.image_id);

  -- 예약만 하고 24시간 안에 이어지지 않은 파일
  update public.images set status = 'purge', purge_after = t
  where status = 'reserved' and created_at <= t - interval '24 hours';

  -- 어느 룸에도 살아 있지 않은 파일
  update public.images i set status = 'purge', purge_after = t
  where i.status = 'posted'
    and not exists (select 1 from public.posts x where x.image_id = i.id and x.deleted_at is null and x.expires_at > t)
    and not private.held_by_report(i.id);

  -- 다 지운 파일 행 정리: 게시물이 없고, 하루 장수를 세는 기록일이 지난 것만
  delete from public.images i
  where i.status = 'purged' and i.record_date < today
    and not exists (select 1 from public.posts x where x.image_id = i.id);

  -- 오래된 부수 기록
  delete from public.notifications where created_at < t - interval '8 days';
  delete from public.invites where coalesce(revoked_at, expires_at) < t - interval '1 day';
  delete from public.story_picks where record_date < today - 8;
  delete from public.story_saves where record_date < today - 8;
  delete from private.action_log where at < t - interval '1 day';
  delete from private.activity_days where day < today - 180;

  return query select i.r2_key from public.images i where i.status = 'purge' order by i.purge_after limit 1000;
end $$;
