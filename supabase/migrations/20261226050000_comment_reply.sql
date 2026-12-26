-- 대댓글(답글) (12/26 사용자 결정, 이용자 의견 "대댓글 필요").
-- - 한 단계만(인스타처럼): 답글에 다시 답글을 달면 같은 원댓글 아래에 붙인다(parent_id를 원댓글로 바꿔 넣음)
-- - 원댓글이 지워지면 그 아래 답글도 같이 지워진다
-- - 알림: 사진 주인(지금처럼) + 원댓글을 쓴 사람(나 자신·사진 주인이면 빼고). 종류는 'comment' 그대로라
--   폰 알림 문구("OO님이 댓글을 남겼어요: …")·앱 알림 문구를 바꾸지 않아도 된다(Worker 배포 없음)
-- - 옛 앱은 parent_id 없이 넣으므로 그대로 원댓글이 된다

alter table public.comments add column parent_id uuid references public.comments (id) on delete cascade;
create index comments_parent_idx on public.comments (parent_id) where parent_id is not null;
grant insert (parent_id) on public.comments to authenticated;

-- 넣기 전에: 원댓글은 같은 사진의 댓글이어야 하고, 답글을 가리키면 그 원댓글로 바꾼다
create function private.check_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare par public.comments;
begin
  if new.parent_id is null then return new; end if;
  select * into par from public.comments x where x.id = new.parent_id;
  if par.id is null or par.post_id <> new.post_id then raise exception 'bad_parent'; end if;
  if par.parent_id is not null then new.parent_id := par.parent_id; end if;
  return new;
end $$;
revoke execute on function private.check_reply() from public, anon, authenticated;
-- 이름 순으로 돈다: comments_limit(도배 한도) 다음
create trigger comments_reply before insert on public.comments for each row execute function private.check_reply();

-- 알림: 원댓글 쓴 사람에게도
create or replace function private.notify_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare p record; pa uuid;
begin
  select x.author_id, x.room_id, x.record_date into p from public.posts x where x.id = new.post_id;
  if p.author_id <> new.author_id
     and exists (select 1 from public.room_members m where m.room_id = p.room_id and m.user_id = p.author_id) then
    insert into public.notifications (user_id, kind, room_id, post_id, actor_id, record_date, created_at)
    values (p.author_id, 'comment', p.room_id, new.post_id, new.author_id, p.record_date, new.created_at);
  end if;
  if new.parent_id is not null then
    select c.author_id into pa from public.comments c where c.id = new.parent_id;
    if pa is not null and pa <> new.author_id and pa <> p.author_id
       and exists (select 1 from public.room_members m where m.room_id = p.room_id and m.user_id = pa) then
      insert into public.notifications (user_id, kind, room_id, post_id, actor_id, record_date, created_at)
      values (pa, 'comment', p.room_id, new.post_id, new.author_id, p.record_date, new.created_at);
    end if;
  end if;
  return null;
end $$;
