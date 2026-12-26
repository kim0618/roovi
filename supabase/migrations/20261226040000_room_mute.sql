-- 룸마다 알림 끄기 (12/26 이용자 의견 "룸마다 알림을 따로 끌 수 있으면").
-- - 끄면 그 룸의 폰 알림(푸시)만 안 보낸다. 앱 안 알림 목록에는 그대로 쌓인다(카톡 채팅방 알림 끄기처럼)
-- - 내가 껐다는 건 다른 멤버가 몰라야 해서 room_members(같은 룸이 읽음)가 아니라 따로 둔다(private, 함수로만)
-- - 룸에서 나가거나 내보내지면 멤버 행이 지워지며 같이 지워진다(다시 들어오면 다시 켜진 상태)
create table private.room_mutes (
  room_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id),
  foreign key (room_id, user_id) references public.room_members (room_id, user_id) on delete cascade
);
revoke all on private.room_mutes from public, anon, authenticated;

create function public.set_room_muted(p_room uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = u) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if coalesce(p_on, false) then
    insert into private.room_mutes (room_id, user_id) values (p_room, u) on conflict do nothing;
  else
    delete from private.room_mutes where room_id = p_room and user_id = u;
  end if;
end $$;

-- 내가 알림을 끈 룸들
create function public.get_muted_rooms() returns uuid[]
language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(x.room_id), '{}') from private.room_mutes x where x.user_id = auth.uid() $$;

revoke all on function public.set_room_muted(uuid, boolean), public.get_muted_rooms() from public, anon;
grant execute on function public.set_room_muted(uuid, boolean), public.get_muted_rooms() to authenticated;

-- 폰 알림 꺼내기: 알림을 끈 룸 것은 꺼내기만 하고(보냄 표시) 보내지 않는다. 나머지는 12/24 text_post.sql 그대로
create or replace function public.push_pending() returns table (
  id uuid, user_id uuid, endpoint text, p256dh text, auth text, kind text, room_id uuid, room_name text,
  post_id uuid, actor_name text, record_date date, emoji text, comment text, has_photo boolean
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
     order by c.created_at desc limit 1),
    coalesce((select x.has_photo from public.posts x where x.id = m.post_id), true)
  from marked m
  join private.push_subs s on s.user_id = m.user_id
  join public.rooms r on r.id = m.room_id
  left join public.profiles a on a.id = m.actor_id
  left join private.notify_prefs pr on pr.user_id = m.user_id
  where m.created_at > t - interval '30 minutes'
    and not exists (select 1 from private.room_mutes mu where mu.room_id = m.room_id and mu.user_id = m.user_id)
    and case
      when m.kind in ('new_post', 'joined') then coalesce(pr.new_post, true)
      when m.kind in ('reaction', 'comment') then coalesce(pr.reaction, true)
      else coalesce(pr.expiring, true)
    end
  order by m.created_at;
end $$;
