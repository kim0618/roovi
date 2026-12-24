-- 글 카드 종이 고르기(12/24 사용자 "지금 타입 다 가능하게 고르게"): 0 크림(전에 올린 글) 1 공책 줄 2 연분홍 3 하늘 4 연두 5 먹색.
-- 색 번호는 앱 kit의 TEXT_PAPERS 순서와 같다. 사진 게시물은 0 그대로(쓰지 않음).
alter table public.posts add column paper smallint not null default 0 check (paper between 0 and 5);
grant select (paper) on public.posts to authenticated;

-- 종이 번호를 받는다. 기본값이 있어 아직 새 앱을 받지 않은 화면(번호 없이 부름)도 크림으로 올라간다
drop function public.create_text_post(uuid[], text);
create function public.create_text_post(p_rooms uuid[], p_message text, p_paper smallint default 0) returns setof uuid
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
  perform 1 from public.profiles where id = u for update;
  if private.used_today(u, t) >= s.daily_photos then raise exception 'daily_limit'; end if;
  insert into public.images (owner_id, r2_key, status, record_date, room_ids, message, reserved_until, created_at)
  values (u, null, 'reserved', private.record_date(t), rooms, m, t + interval '10 minutes', t)
  returning id into i;
  -- 예약 → 게시로 바꿔야 활동 기록(images_track)이 사진과 같이 남는다
  update public.images set status = 'posted', bytes = 0, reserved_until = null where id = i;
  foreach rid in array rooms loop
    insert into public.posts (room_id, image_id, author_id, message, created_at, record_date, expires_at, has_photo, paper)
    values (rid, i, u, m, t, private.record_date(t), private.expires_at(private.record_date(t)), false, p_paper)
    returning id into pid;
    return next pid;
  end loop;
end $$;
revoke all on function public.create_text_post(uuid[], text, smallint) from public, anon;
grant execute on function public.create_text_post(uuid[], text, smallint) to authenticated;
