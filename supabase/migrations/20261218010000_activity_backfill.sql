-- 활동 횟수 표를 만들기 전 기록(아직 안 지워진 최근 7일치)을 한 번 채운다 (12/18)
-- 이미 센 날은 더하지 않고 큰 값으로 맞춘다(두 번 돌려도 같음)
insert into private.activity_days as a (user_id, day, uploads, comments, reactions, opens, saves)
select user_id, day, sum(u)::int, sum(c)::int, sum(r)::int, sum(o)::int, sum(s)::int
from (
  select i.owner_id as user_id, i.record_date as day, 1 as u, 0 as c, 0 as r, 0 as o, 0 as s from public.images i
    where i.owner_id is not null and i.bytes is not null
  union all select x.author_id, private.record_date(x.created_at), 0, 1, 0, 0, 0 from public.comments x
  union all select x.user_id, private.record_date(x.created_at), 0, 0, 1, 0, 0 from public.reactions x
  union all select x.user_id, private.record_date(x.seen_at), 0, 0, 0, 1, 0 from public.room_reads x
  union all select x.user_id, private.record_date(x.created_at), 0, 0, 0, 0, 1 from public.story_saves x
) z
where exists (select 1 from public.profiles p where p.id = z.user_id)
group by user_id, day
on conflict (user_id, day) do update set
  uploads = greatest(a.uploads, excluded.uploads), comments = greatest(a.comments, excluded.comments),
  reactions = greatest(a.reactions, excluded.reactions), opens = greatest(a.opens, excluded.opens),
  saves = greatest(a.saves, excluded.saves);
