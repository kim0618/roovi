-- 관리자 현황·통계에서 시험 계정 빼기 (12/28 사용자: "가입 같은 거에 테스트 계정은 안 잡히게")
-- 시험 계정 = 이메일이 @roovi.test 인 계정(T민지·T서준·T에이·T비·T씨, 운영자 roovi@roovi.test). JS Board board_stats와 같은 기준.
-- 숫자(가입자·활동·기능·룸 크기·시각·요일·이모지 등)에서만 뺀다. 회원 목록·신고·룸 보기에는 그대로 나온다(시험할 때 찾아야 하므로).
-- 룸 크기별 통계: 룸 인원은 실제 사람만 세고, 실제 사람이 없는 룸(시험 계정끼리 룸)은 뺀다.

create or replace function private.is_test(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from auth.users u where u.id = p_user and u.email like '%@roovi.test') $$;
revoke execute on function private.is_test(uuid) from public, anon, authenticated;

create or replace function private.retention_real(today date, since date) returns json
language sql stable security definer set search_path = ''
as $$
  with p as (
    select p.id, private.record_date(coalesce(p.terms_agreed_at, p.created_at)) sd from public.profiles p where not private.is_test(p.id)
  )
  select json_build_object(
    'last_week', (select count(distinct d.user_id) from private.activity_days d where not private.is_test(d.user_id) and d.day between today - 13 and today - 7),
    'both_weeks', (select count(distinct d.user_id) from private.activity_days d where not private.is_test(d.user_id) and d.day between today - 13 and today - 7
      and exists (select 1 from private.activity_days e where e.user_id = d.user_id and e.day > today - 7)),
    'd1_base', (select count(*) from p where p.sd between since and today - 2),
    'd1', (select count(*) from p where p.sd between since and today - 2
      and exists (select 1 from private.activity_days e where e.user_id = p.id and e.day = p.sd + 1)),
    'w1_base', (select count(*) from p where p.sd between since and today - 7),
    'w1', (select count(*) from p where p.sd between since and today - 7
      and exists (select 1 from private.activity_days e where e.user_id = p.id and e.day between p.sd + 1 and p.sd + 6)))
$$;
revoke execute on function private.retention_real(date, date) from public, anon, authenticated;

create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); today date := private.record_date(private.now()); t timestamptz := private.now();
  since date := (select min(d.day) from private.activity_days d where not private.is_test(d.user_id));
  active7 bigint;
begin
  select count(distinct d.user_id) into active7 from private.activity_days d where d.day > today - 7 and not private.is_test(d.user_id);
  return json_build_object(
    'since', since,
    'members', (select count(*) from public.profiles p where not private.is_test(p.id)),
    'active_1', (select count(*) from private.activity_days d where d.day = today and not private.is_test(d.user_id)),
    'active_7', active7,
    'active_30', (select count(distinct d.user_id) from private.activity_days d where d.day > today - 30 and not private.is_test(d.user_id)),

    -- 최근 14일 날짜별
    'daily', (
      select json_agg(json_build_object('date', g.d,
        'active', (select count(*) from private.activity_days d where d.day = g.d and not private.is_test(d.user_id)),
        'uploads', (select coalesce(sum(d.uploads), 0) from private.activity_days d where d.day = g.d and not private.is_test(d.user_id)),
        'comments', (select coalesce(sum(d.comments), 0) from private.activity_days d where d.day = g.d and not private.is_test(d.user_id)),
        'reactions', (select coalesce(sum(d.reactions), 0) from private.activity_days d where d.day = g.d and not private.is_test(d.user_id)),
        'signups', (select count(*) from public.profiles p where private.record_date(coalesce(p.terms_agreed_at, p.created_at)) = g.d and not private.is_test(p.id))
      ) order by g.d)
      from (select today - i as d from generate_series(0, 13) i) g
    ),

    -- 재방문 (private.retention)
    'retention', private.retention_real(today, since),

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
        from private.activity_days d where d.day > today - 7 and not private.is_test(d.user_id) group by d.user_id) s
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
            (select count(*) from public.room_members m where m.room_id = r.id and not private.is_test(m.user_id)) as n,
            (select count(distinct x.image_id) from public.posts x where x.room_id = r.id and x.deleted_at is null and x.record_date > today - 7 and not private.is_test(x.author_id)) as photos,
            (select count(distinct x.author_id) from public.posts x where x.room_id = r.id and x.deleted_at is null and x.record_date > today - 7 and not private.is_test(x.author_id)) as posters
          from public.rooms r
        ) rs
        where rs.n > 0
        group by 1
      ) z
    ), '[]'::json),

    -- 한 사람이 들어간 룸 수
    'rooms_per_user', (
      select json_build_object('0', count(*) filter (where k.n = 0), '1', count(*) filter (where k.n = 1),
        '2', count(*) filter (where k.n = 2), '3+', count(*) filter (where k.n >= 3))
      from (select (select count(*) from public.room_members m where m.user_id = p.id) n from public.profiles p where not private.is_test(p.id)) k
    ),

    -- 올린 시각(한국 시간 0~23시), 최근 7일
    'hours', (
      select json_agg(coalesce(c.n, 0) order by h.h)
      from generate_series(0, 23) h(h)
      left join (select extract(hour from i.created_at at time zone 'Asia/Seoul')::int hh, count(*) n
        from public.images i where i.bytes is not null and i.created_at > t - interval '7 days' and not private.is_test(i.owner_id) group by 1) c on c.hh = h.h
    ),

    -- 요일(1=월 … 7=일), 최근 4주 올린 장수
    'weekdays', (
      select json_agg(coalesce(c.n, 0) order by w.w)
      from generate_series(1, 7) w(w)
      left join (select extract(isodow from d.day)::int dw, sum(d.uploads) n
        from private.activity_days d where d.day > today - 28 and not private.is_test(d.user_id) group by 1) c on c.dw = w.w
    ),

    -- 사진에 한 줄을 붙인 비율, 반응 이모지, 프로필 사진 설정
    'message_share', (select json_build_object('with', count(*) filter (where i.message <> ''), 'all', count(*))
      from public.images i where i.bytes is not null and i.record_date > today - 7 and not private.is_test(i.owner_id)),
    'emoji', coalesce((select json_object_agg(e.emoji, e.n) from (
      select r.emoji, count(*) n from public.reactions r where r.created_at > t - interval '7 days' and not private.is_test(r.user_id) group by 1) e), '{}'::json),
    'profile_photo', (select count(*) from public.profiles p where p.photo_key is not null and not private.is_test(p.id))
  );
end $$;

create or replace function public.admin_overview() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); t timestamptz := private.now();
begin
  return json_build_object(
    'users', (select count(*) from public.profiles p where not private.is_test(p.id)),
    'active_today', (select count(distinct x.author_id) from public.posts x where x.record_date = private.record_date(t) and not private.is_test(x.author_id)),
    'active_rooms', (select count(distinct x.room_id) from public.posts x where x.expires_at > t and not private.is_test(x.author_id)),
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
