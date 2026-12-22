-- 웹 푸시 알림(12/18 사용자 "웹에서 폰 알림 되냐 → 추가해야겠네").
-- 알림은 지금처럼 트리거·정기 작업이 public.notifications에 쌓고, Worker가 1분마다 아직 안 보낸 것을 꺼내
-- 그 사람의 기기(브라우저 구독)로 보낸다. 구독 정보는 private에 두어 API로는 읽을 수 없다.

-- 1. 보냈는지 표시. 이 마이그레이션 전에 쌓인 알림은 보낸 것으로 친다(한꺼번에 몰려가지 않게)
alter table public.notifications add column pushed_at timestamptz;
update public.notifications set pushed_at = created_at where pushed_at is null;
create index notifications_unpushed_idx on public.notifications (created_at) where pushed_at is null;

-- 2. 기기 구독. 주소는 알려진 푸시 서비스만(Worker가 아무 주소로나 요청을 보내지 않게)
create table private.push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (
    char_length(endpoint) <= 1000
    and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default private.now()
);
create index push_subs_user_idx on private.push_subs (user_id, created_at);

-- 3. 알림 종류별 켜고 끄기(설정 화면의 스위치 3개). 행이 없으면 모두 켬
create table private.notify_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  new_post boolean not null default true,   -- 새 사진(룸에 새 사람이 들어온 것도 여기)
  reaction boolean not null default true,   -- 반응·댓글
  expiring boolean not null default true    -- 사라지기 하루 전
);

-- 이 기기에서 알림 받기. 같은 기기를 다른 계정이 쓰면 마지막 계정으로 옮긴다. 한 사람 기기는 최근 10개까지
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  insert into private.push_subs (user_id, endpoint, p256dh, auth)
  values (u, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = u, p256dh = excluded.p256dh, auth = excluded.auth, created_at = private.now();
  delete from private.push_subs s
  where s.user_id = u
    and s.id not in (select x.id from private.push_subs x where x.user_id = u order by x.created_at desc limit 10);
end $$;

-- 이 기기에서 알림 끄기(내 것만)
create function public.push_unsubscribe(p_endpoint text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  delete from private.push_subs where user_id = u and endpoint = p_endpoint;
end $$;

create function public.get_notify_prefs() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare u uuid := private.require_user(); p private.notify_prefs;
begin
  select * into p from private.notify_prefs where user_id = u;
  return json_build_object('new_post', coalesce(p.new_post, true), 'reaction', coalesce(p.reaction, true), 'expiring', coalesce(p.expiring, true));
end $$;

create function public.set_notify_prefs(p_new_post boolean, p_reaction boolean, p_expiring boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  insert into private.notify_prefs (user_id, new_post, reaction, expiring)
  values (u, coalesce(p_new_post, true), coalesce(p_reaction, true), coalesce(p_expiring, true))
  on conflict (user_id) do update set new_post = excluded.new_post, reaction = excluded.reaction, expiring = excluded.expiring;
end $$;

-- Worker 전용: 아직 안 보낸 알림을 꺼내 보낸 것으로 표시하고, 받을 기기마다 한 줄씩 돌려준다.
-- 30분 넘게 묵은 것(Worker가 멈춰 있던 동안 쌓인 것)은 표시만 하고 보내지 않는다. 꺼진 종류도 마찬가지
create function public.push_pending() returns table (
  id uuid, user_id uuid, endpoint text, p256dh text, auth text, kind text, room_id uuid, room_name text,
  post_id uuid, actor_name text, record_date date, emoji text, comment text
)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare t timestamptz := private.now();
begin
  return query
  with picked as (
    select n.id from public.notifications n
    where n.pushed_at is null
    order by n.created_at
    limit 500
    for update skip locked
  ), marked as (
    update public.notifications n set pushed_at = t
    from picked p where n.id = p.id
    returning n.id, n.user_id, n.kind, n.room_id, n.post_id, n.actor_id, n.record_date, n.created_at
  )
  select m.id, m.user_id, s.endpoint, s.p256dh, s.auth, m.kind, m.room_id, r.name, m.post_id, a.name, m.record_date,
    (select x.emoji from public.reactions x where m.kind = 'reaction' and x.post_id = m.post_id and x.user_id = m.actor_id
     order by x.created_at desc limit 1),
    (select c.body from public.comments c where m.kind = 'comment' and c.post_id = m.post_id and c.author_id = m.actor_id
     order by c.created_at desc limit 1)
  from marked m
  join private.push_subs s on s.user_id = m.user_id
  join public.rooms r on r.id = m.room_id
  left join public.profiles a on a.id = m.actor_id
  left join private.notify_prefs pr on pr.user_id = m.user_id
  where m.created_at > t - interval '30 minutes'
    and case
      when m.kind in ('new_post', 'joined') then coalesce(pr.new_post, true)
      when m.kind in ('reaction', 'comment') then coalesce(pr.reaction, true)
      else coalesce(pr.expiring, true)
    end
  order by m.created_at;
end $$;

-- Worker 전용: 푸시 서비스가 "없는 구독"(404·410)이라고 한 기기를 지운다
create function public.push_drop(p_endpoints text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.push_subs where endpoint = any (p_endpoints);
end $$;

revoke execute on function public.push_subscribe(text, text, text), public.push_unsubscribe(text),
  public.get_notify_prefs(), public.set_notify_prefs(boolean, boolean, boolean),
  public.push_pending(), public.push_drop(text[]) from public, anon, authenticated;
grant execute on function public.push_subscribe(text, text, text), public.push_unsubscribe(text),
  public.get_notify_prefs(), public.set_notify_prefs(boolean, boolean, boolean) to authenticated;
grant execute on function public.push_pending(), public.push_drop(text[]) to service_role;
