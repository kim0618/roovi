-- 글 정렬 고르기 (12/26 이용자 의견 "포토카드에 글씨 쓰면 정렬 정할 수 있게", "사진 밑에 글 적으면 가운데 정렬이 안 돼").
-- text_align: 0 왼쪽 1 가운데 2 오른쪽. null = 이 기능 전에 올린 것(앱이 예전 모양대로: 글 카드 가운데, 사진 밑 한 줄 왼쪽).
-- 사진은 올릴 때 images에 같이 적어 두고 complete_upload가 게시물로 옮긴다(message와 같은 길).
-- 함수 인자는 모두 기본값 null이라 아직 새 앱을 받지 않은 화면(인자 없이 부름)도 그대로 된다.

alter table public.posts add column text_align smallint check (text_align between 0 and 2);
alter table public.images add column text_align smallint check (text_align between 0 and 2);
grant select (text_align) on public.posts to authenticated;

-- 1) 사진 자리 잡기: 정렬을 받는다
drop function public.reserve_upload(uuid[], text);
create function public.reserve_upload(p_rooms uuid[], p_message text, p_align smallint default null)
returns table (image_id uuid, r2_key text)
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); s private.settings; t timestamptz := private.now();
        rooms uuid[]; i uuid; k text;
begin
  select * into s from private.settings;
  if s.upload_blocked then raise exception 'upload_blocked'; end if;
  select array_agg(distinct x) into rooms from unnest(p_rooms) x where x is not null;
  if rooms is null or cardinality(rooms) = 0 then raise exception 'no_rooms'; end if;
  if cardinality(rooms) > s.max_joined_rooms then raise exception 'too_many_rooms'; end if;
  if exists (select 1 from unnest(rooms) x
             where not exists (select 1 from public.room_members m where m.room_id = x and m.user_id = u)) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if char_length(coalesce(p_message, '')) > 80 then raise exception 'message_too_long'; end if;
  if p_align is not null and p_align not between 0 and 2 then raise exception 'bad_align'; end if;
  perform 1 from public.profiles where id = u for update;
  if private.used_today(u, t) >= s.daily_photos then raise exception 'daily_limit'; end if;
  -- 저장 경로: 추측할 수 없는 무작위 값, 사용자 ID·날짜를 넣지 않는다
  k := 'p/' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.images (owner_id, r2_key, status, record_date, room_ids, message, text_align, reserved_until, created_at)
  values (u, k, 'reserved', private.record_date(t), rooms, btrim(coalesce(p_message, '')), p_align, t + interval '10 minutes', t)
  returning id into i;
  return query select i, k;
end $$;
revoke all on function public.reserve_upload(uuid[], text, smallint) from public, anon;
grant execute on function public.reserve_upload(uuid[], text, smallint) to authenticated;

-- 2) 사진 게시(Worker 전용): 정렬도 게시물로 옮긴다. 인자·권한은 그대로
create or replace function public.complete_upload(p_image uuid, p_bytes int) returns setof uuid
language plpgsql security definer set search_path = ''
as $$
declare im public.images; t timestamptz := private.now(); rid uuid; pid uuid;
begin
  select * into im from public.images x where x.id = p_image for update;
  if im.id is null or im.status <> 'reserved' then raise exception 'no_reservation'; end if;
  if im.reserved_until <= t then raise exception 'reservation_expired'; end if;
  -- 예약 뒤 새벽 4시를 넘기면 다시 예약(새 날 장수로 센다)
  if private.record_date(t) <> im.record_date then raise exception 'reservation_expired'; end if;
  if im.owner_id is null or not private.is_active(im.owner_id) then raise exception 'no_owner'; end if;
  if p_bytes is null or p_bytes <= 0 or p_bytes > (select s.max_photo_bytes from private.settings s) then
    raise exception 'bad_size';
  end if;
  if (select s.upload_blocked from private.settings s) then raise exception 'upload_blocked'; end if;
  update public.images set status = 'posted', bytes = p_bytes, reserved_until = null where id = im.id;
  foreach rid in array im.room_ids loop
    -- 예약 뒤 룸을 나갔으면 그 룸에는 올리지 않는다
    if exists (select 1 from public.room_members m where m.room_id = rid and m.user_id = im.owner_id) then
      insert into public.posts (room_id, image_id, author_id, message, text_align, created_at, record_date, expires_at)
      values (rid, im.id, im.owner_id, im.message, im.text_align, t, im.record_date, private.expires_at(im.record_date))
      returning id into pid;
      return next pid;
    end if;
  end loop;
  -- 들어갈 룸이 하나도 없으면 파일은 지울 대상 (장수는 그대로 센다)
  if not exists (select 1 from public.posts x where x.image_id = im.id) then
    update public.images set status = 'purge', purge_after = t where id = im.id;
  end if;
end $$;

-- 3) 글만 올리기: 정렬을 받는다
drop function public.create_text_post(uuid[], text, smallint);
create function public.create_text_post(p_rooms uuid[], p_message text, p_paper smallint default 0, p_align smallint default null) returns setof uuid
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); s private.settings; t timestamptz := private.now();
        rooms uuid[]; m text := btrim(coalesce(p_message, '')); i uuid; rid uuid; pid uuid;
begin
  select * into s from private.settings;
  if s.upload_blocked then raise exception 'upload_blocked'; end if;
  select array_agg(distinct x) into rooms from unnest(p_rooms) x where x is not null;
  if rooms is null or cardinality(rooms) = 0 then raise exception 'no_rooms'; end if;
  if cardinality(rooms) > s.max_joined_rooms then raise exception 'too_many_rooms'; end if;
  if exists (select 1 from unnest(rooms) x
             where not exists (select 1 from public.room_members r where r.room_id = x and r.user_id = u)) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if m = '' then raise exception 'message_required'; end if;
  if char_length(m) > 80 then raise exception 'message_too_long'; end if;
  if p_paper is null or p_paper not between 0 and 5 then raise exception 'bad_paper'; end if;
  if p_align is not null and p_align not between 0 and 2 then raise exception 'bad_align'; end if;
  perform 1 from public.profiles where id = u for update;
  if private.used_today(u, t) >= s.daily_photos then raise exception 'daily_limit'; end if;
  insert into public.images (owner_id, r2_key, status, record_date, room_ids, message, text_align, reserved_until, created_at)
  values (u, null, 'reserved', private.record_date(t), rooms, m, p_align, t + interval '10 minutes', t)
  returning id into i;
  -- 예약 → 게시로 바꿔야 활동 기록(images_track)이 사진과 같이 남는다
  update public.images set status = 'posted', bytes = 0, reserved_until = null where id = i;
  foreach rid in array rooms loop
    insert into public.posts (room_id, image_id, author_id, message, created_at, record_date, expires_at, has_photo, paper, text_align)
    values (rid, i, u, m, t, private.record_date(t), private.expires_at(private.record_date(t)), false, p_paper, p_align)
    returning id into pid;
    return next pid;
  end loop;
end $$;
revoke all on function public.create_text_post(uuid[], text, smallint, smallint) from public, anon;
grant execute on function public.create_text_post(uuid[], text, smallint, smallint) to authenticated;

-- 4) 글 고치기: 정렬도 같이 바꿀 수 있다(null이면 정렬은 그대로)
drop function public.edit_post(uuid, text);
create function public.edit_post(p_post uuid, p_message text, p_align smallint default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); m text := btrim(coalesce(p_message, ''));
begin
  if char_length(m) > 80 then raise exception 'message_too_long'; end if;
  if p_align is not null and p_align not between 0 and 2 then raise exception 'bad_align'; end if;
  -- 글만 올린 카드는 글을 비울 수 없다(12/24 text_post.sql과 같은 조건)
  if m = '' and exists (select 1 from public.posts x where x.id = p_post and not x.has_photo) then
    raise exception 'message_required';
  end if;
  update public.posts x set message = m, text_align = coalesce(p_align, x.text_align)
  where x.id = p_post and x.author_id = u and x.deleted_at is null and x.expires_at > private.now()
    and exists (select 1 from public.room_members r where r.room_id = x.room_id and r.user_id = u);
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
end $$;
revoke all on function public.edit_post(uuid, text, smallint) from public, anon;
grant execute on function public.edit_post(uuid, text, smallint) to authenticated;
