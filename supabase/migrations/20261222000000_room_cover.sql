-- 룸 대표 사진 (12/22, 01-plan "룸 생성(이름·대표 이미지)")
-- 프로필 사진과 같은 방식: 파일은 Worker가 받아 R2 covers/<룸>/<무작위>.jpg, 경로만 rooms.cover_key.
-- 바꾸기는 방장만, 보기는 지금 그 룸 멤버만(볼 때마다 Worker가 can_view_cover로 확인).
-- 바꾸면 예전 파일은 Worker가 바로 지운다. 룸이 지워지면(방장 삭제·탈퇴로 혼자 룸 삭제) 경로를 private.r2_trash에 넣고 정기 정리가 지운다.

create function public.set_room_cover(p_user uuid, p_room uuid, p_key text) returns text
language plpgsql security definer set search_path = ''
as $$
declare old text; owner uuid;
begin
  if p_key is not null and p_key !~ ('^covers/' || p_room::text || '/[0-9a-f]{32}\.jpg$') then
    raise exception 'bad_key';
  end if;
  if not private.is_active(p_user) then raise exception 'suspended'; end if;
  select r.cover_key, r.owner_id into old, owner from public.rooms r where r.id = p_room for update;
  if not found then raise exception 'not_found'; end if;
  if owner <> p_user then raise exception 'not_owner'; end if;
  update public.rooms set cover_key = p_key where id = p_room;
  return old;
end $$;

-- 볼 수 있으면 경로: 지금 그 룸 멤버이고 정지되지 않은 사람
create function public.can_view_cover(p_room uuid, p_viewer uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select r.cover_key from public.rooms r
  where r.id = p_room and r.cover_key is not null and private.is_active(p_viewer)
    and exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = p_viewer)
$$;

-- 룸이 지워질 때 남는 파일 경로
create table private.r2_trash (
  r2_key text primary key,
  created_at timestamptz not null default now()
);

create function private.trash_room_cover() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.cover_key is not null then
    insert into private.r2_trash (r2_key) values (old.cover_key) on conflict do nothing;
  end if;
  return old;
end $$;
create trigger rooms_trash_cover after delete on public.rooms for each row execute function private.trash_room_cover();

-- 정기 정리(Worker): 지울 경로를 받고 → R2에서 지운 뒤 → 끝났다고 알린다
create function public.r2_trash_keys() returns setof text
language sql stable security definer set search_path = ''
as $$ select t.r2_key from private.r2_trash t order by t.created_at limit 1000 $$;

create function public.r2_trash_done(p_keys text[]) returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  delete from private.r2_trash where r2_key = any (p_keys);
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.set_room_cover(uuid, uuid, text), public.can_view_cover(uuid, uuid),
  public.r2_trash_keys(), public.r2_trash_done(text[]) from public, anon, authenticated;
grant execute on function public.set_room_cover(uuid, uuid, text), public.can_view_cover(uuid, uuid),
  public.r2_trash_keys(), public.r2_trash_done(text[]) to service_role;
revoke all on private.r2_trash from public, anon, authenticated;
revoke execute on function private.trash_room_cover() from public, anon, authenticated;

-- 앱이 cover_key를 직접 못 바꾸게(rooms는 select만 주지만 확인 겸)
revoke update (cover_key) on public.rooms from authenticated;
