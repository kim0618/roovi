-- 재방문 비율은 기간이 다 끝난 사람만 센다 (12/18)
-- d1: 가입 다음 날에 다시 옴(다음 날이 끝난 사람), w1: 가입 뒤 2~7일째에 다시 옴(7일째가 끝난 사람)
create or replace function private.retention(today date, since date) returns json
language sql stable security definer set search_path = ''
as $$
  with p as (
    select p.id, private.record_date(coalesce(p.terms_agreed_at, p.created_at)) sd from public.profiles p
  )
  select json_build_object(
    'last_week', (select count(distinct d.user_id) from private.activity_days d where d.day between today - 13 and today - 7),
    'both_weeks', (select count(distinct d.user_id) from private.activity_days d where d.day between today - 13 and today - 7
      and exists (select 1 from private.activity_days e where e.user_id = d.user_id and e.day > today - 7)),
    'd1_base', (select count(*) from p where p.sd between since and today - 2),
    'd1', (select count(*) from p where p.sd between since and today - 2
      and exists (select 1 from private.activity_days e where e.user_id = p.id and e.day = p.sd + 1)),
    'w1_base', (select count(*) from p where p.sd between since and today - 7),
    'w1', (select count(*) from p where p.sd between since and today - 7
      and exists (select 1 from private.activity_days e where e.user_id = p.id and e.day between p.sd + 1 and p.sd + 6)))
$$;
revoke execute on function private.retention(date, date) from public, anon, authenticated;

create or replace function public.admin_stats() returns json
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

    -- 재방문 (private.retention)
    'retention', private.retention(today, since),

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
