-- 댓글 하트 (12/28 사용자 결정 "댓글에도 하트, 하트만").
-- - 댓글 하나에 한 사람이 하트 하나(누르면 켜고 다시 누르면 끈다). 이모지는 없다
-- - 볼 수 있는 사람: 그 사진을 볼 수 있는 사람(사진 반응과 같은 규칙), 내가 차단한 사람의 하트는 안 보인다
-- - 누르기 횟수 한도는 사진 반응과 같은 칸(reactions)을 같이 쓴다
-- - 알림: 댓글 쓴 사람에게(나 자신이면 빼고) 종류 'comment_like'. 같은 사람이 같은 댓글에 껐다 켜도 알림은 한 번
--   폰 알림 문구는 Worker(push.ts)에 이 종류를 먼저 넣고 배포한 뒤 이 마이그레이션을 입힌다
--   (옛 Worker는 모르는 종류를 "사진이 사라져요" 문구로 보낸다)

create table public.comment_likes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- 볼 수 있는지 사진 기준으로 거르려고 둔다(넣을 때 트리거가 댓글에서 채운다)
  post_id uuid not null references public.posts (id) on delete cascade,
  created_at timestamptz not null default private.now(),
  primary key (comment_id, user_id)
);
create index comment_likes_post_idx on public.comment_likes (post_id);
create index comment_likes_user_idx on public.comment_likes (user_id, created_at);

alter table public.comment_likes enable row level security;
create policy comment_likes_read on public.comment_likes for select to authenticated
  using (post_id in (select private.visible_post_ids()) and user_id not in (select private.my_blocked_ids()));
-- 댓글이 내게 보여야(사진을 볼 수 있고 차단한 사람 댓글이 아니어야) 누를 수 있다: comments 읽기 규칙을 그대로 탄다
create policy comment_likes_add on public.comment_likes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.comments c where c.id = comment_id));
create policy comment_likes_remove on public.comment_likes for delete to authenticated using (user_id = (select auth.uid()));
grant select, delete on public.comment_likes to authenticated;
grant insert (comment_id) on public.comment_likes to authenticated;

-- 넣기 전에: 사진 칸 채우기 + 횟수 한도
create function private.fill_comment_like() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select c.post_id into new.post_id from public.comments c where c.id = new.comment_id;
  if new.post_id is null then raise exception 'bad_comment'; end if;
  perform private.take_slot(new.user_id, 'reactions', (select s.reactions_per_10min from private.settings s), interval '10 minutes');
  return new;
end $$;
revoke execute on function private.fill_comment_like() from public, anon, authenticated;
create trigger comment_likes_fill before insert on public.comment_likes for each row execute function private.fill_comment_like();

-- 알림
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('new_post', 'reaction', 'comment', 'expiring', 'joined', 'comment_like'));
alter table public.notifications add column comment_id uuid references public.comments (id) on delete cascade;
create unique index notifications_comment_like_once on public.notifications (user_id, comment_id, actor_id) where kind = 'comment_like';

create function private.notify_comment_like() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare c record;
begin
  select x.author_id, p.room_id, p.record_date into c
  from public.comments x join public.posts p on p.id = x.post_id where x.id = new.comment_id;
  if c.author_id <> new.user_id
     and exists (select 1 from public.room_members m where m.room_id = c.room_id and m.user_id = c.author_id) then
    insert into public.notifications (user_id, kind, room_id, post_id, actor_id, record_date, created_at, comment_id)
    values (c.author_id, 'comment_like', c.room_id, new.post_id, new.user_id, c.record_date, new.created_at, new.comment_id)
    on conflict do nothing;
  end if;
  return null;
end $$;
revoke execute on function private.notify_comment_like() from public, anon, authenticated;
create trigger comment_likes_notify after insert on public.comment_likes for each row execute function private.notify_comment_like();

-- 폰 알림 꺼내기: 댓글 하트는 그 댓글 내용을 같이 준다(comment 칸), 알림 설정은 "반응·댓글"을 따른다.
-- 나머지는 12/26 room_mute.sql 그대로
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
    returning n.id, n.user_id, n.kind, n.room_id, n.post_id, n.actor_id, n.record_date, n.created_at, n.comment_id
  )
  select m.id, m.user_id, s.endpoint, s.p256dh, s.auth, m.kind, m.room_id, r.name, m.post_id, a.name, m.record_date,
    (select x.emoji from public.reactions x where m.kind = 'reaction' and x.post_id = m.post_id and x.user_id = m.actor_id
     order by x.created_at desc limit 1),
    case when m.kind = 'comment_like' then (select c.body from public.comments c where c.id = m.comment_id)
    else (select c.body from public.comments c where m.kind = 'comment' and c.post_id = m.post_id and c.author_id = m.actor_id
     order by c.created_at desc limit 1) end,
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
      when m.kind in ('reaction', 'comment', 'comment_like') then coalesce(pr.reaction, true)
      else coalesce(pr.expiring, true)
    end
  order by m.created_at;
end $$;
