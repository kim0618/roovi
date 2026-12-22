-- 내가 올린 사진의 한 줄 고치기 (12/21 사용자: "자기꺼 수정 가능해야지")
-- - 사진 자체는 못 바꾼다(반응·댓글이 그 사진에 달린 것이라). 바꾸려면 지우고 다시 올리기
-- - 이 룸의 게시물만 고친다(여러 룸에 올렸으면 룸마다 따로, 삭제와 같은 단위)
-- - 신고 증거는 images.message(올릴 때 원문)에 그대로 남는다. 관리자 신고 화면은 그 값을 본다
create function public.edit_post(p_post uuid, p_message text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); m text := btrim(coalesce(p_message, ''));
begin
  if char_length(m) > 80 then raise exception 'message_too_long'; end if;
  update public.posts x set message = m
  where x.id = p_post and x.author_id = u and x.deleted_at is null and x.expires_at > private.now()
    and exists (select 1 from public.room_members r where r.room_id = x.room_id and r.user_id = u);
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
end $$;

revoke all on function public.edit_post(uuid, text) from public, anon;
grant execute on function public.edit_post(uuid, text) to authenticated;
