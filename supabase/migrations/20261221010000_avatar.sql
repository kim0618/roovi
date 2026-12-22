-- 프로필 사진 (12/21)
-- 파일은 Worker가 받아 R2 avatars/<사용자>/<무작위>.jpg 에 두고, 경로만 profiles.photo_key에 적는다.
-- 사진 보기는 게시물 사진과 같은 서명 주소 방식: 볼 때마다 Worker가 can_view_avatar로 다시 확인한다.
-- 예전 사진 파일은 Worker가 바꾸는 즉시 지운다(게시물 사진과 달리 하루 장수·신고 보관과 무관).

-- 바꾸기·지우기(p_key null): 이전 경로를 돌려준다. 정지된 계정은 못 바꾼다.
create function public.set_avatar(p_user uuid, p_key text) returns text
language plpgsql security definer set search_path = ''
as $$
declare old text;
begin
  if p_key is not null and p_key !~ ('^avatars/' || p_user::text || '/[0-9a-f]{32}\.jpg$') then
    raise exception 'bad_key';
  end if;
  select p.photo_key into old from public.profiles p where p.id = p_user for update;
  if not found then raise exception 'not_found'; end if;
  if not private.is_active(p_user) then raise exception 'suspended'; end if;
  update public.profiles set photo_key = p_key where id = p_user;
  return old;
end $$;

-- 볼 수 있으면 경로: 나 자신, 또는 지금 같은 룸에 있는 사람(보는 사람이 정지되지 않았을 때)
create function public.can_view_avatar(p_user uuid, p_viewer uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select p.photo_key from public.profiles p
  where p.id = p_user and p.photo_key is not null and p.suspended_at is null
    and (p_user = p_viewer or (
      private.is_active(p_viewer)
      and exists (
        select 1 from public.room_members a join public.room_members b on b.room_id = a.room_id
        where a.user_id = p_viewer and b.user_id = p_user
      )))
$$;

-- 계정 삭제 전에 Worker가 파일 경로를 받아 둔다
create function public.avatar_key(p_user uuid) returns text
language sql stable security definer set search_path = ''
as $$ select p.photo_key from public.profiles p where p.id = p_user $$;

revoke execute on function public.set_avatar(uuid, text), public.can_view_avatar(uuid, uuid), public.avatar_key(uuid)
  from public, anon, authenticated;
grant execute on function public.set_avatar(uuid, text), public.can_view_avatar(uuid, uuid), public.avatar_key(uuid)
  to service_role;

-- 앱이 직접 photo_key를 바꾸지 못하게(이미 update 권한은 name만이지만 확인 겸 명시)
revoke update (photo_key) on public.profiles from authenticated;
