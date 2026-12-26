-- 댓글 고치기 (12/26 이용자 의견 "댓글 수정 기능 만들어 주세요").
-- - 쓴 사람만 고친다(사진 주인은 지울 수는 있어도 남의 댓글을 고칠 수는 없다)
-- - 그 사진이 아직 나에게 보일 때만(룸을 나갔거나, 지워졌거나, 사라졌으면 못 고침). 정지된 사람은 require_user가 막는다
-- - 글 규칙은 쓸 때와 같다(앞뒤 공백 지우고 1~200자). 도배 막기: 쓰기와 같은 10분 한도를 따로 센다
-- - 고친 시각(edited_at)을 남겨 화면에 "수정됨"을 보인다. 알림은 새로 만들지 않는다
-- edited_at은 표 전체 읽기 권한(grant select on comments)에 들어 있어 따로 열지 않는다. 직접 고치기(update) 권한은 주지 않는다

alter table public.comments add column edited_at timestamptz;

create function public.edit_comment(p_comment uuid, p_body text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); b text := btrim(coalesce(p_body, '')); c public.comments;
begin
  if b = '' then raise exception 'empty'; end if;
  if char_length(b) > 200 then raise exception 'too_long'; end if;
  select * into c from public.comments x where x.id = p_comment for update;
  -- 없는 댓글·남의 댓글·이제 못 보는 사진의 댓글은 모두 같은 거부(있는지 알려 주지 않는다)
  if c.id is null or c.author_id <> u then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.posts x
    where x.id = c.post_id and private.post_visible_for(u, x.id, x.room_id, x.author_id, x.created_at, x.expires_at, x.deleted_at)
  ) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if b = c.body then return; end if;
  perform private.take_slot(u, 'comment_edits', (select s.comments_per_10min from private.settings s), interval '10 minutes');
  update public.comments set body = b, edited_at = private.now() where id = c.id;
end $$;

revoke all on function public.edit_comment(uuid, text) from public, anon;
grant execute on function public.edit_comment(uuid, text) to authenticated;
