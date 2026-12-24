-- 글만 올리기(12/24 사용자 "이미지를 안올리고 텍스트만 올리는것도 있어야할거같은데").
-- 글도 사진과 같은 "올린 한 장"(images 행)으로 센다. 그래서 하루 10개 한도·7일 뒤 정리·신고 증거 보관이 사진과 같은 길을 탄다.
-- 다른 점은 파일이 없다는 것뿐(r2_key 비움). 앱은 posts.has_photo로 사진 칸 대신 손글씨 카드를 그린다.

-- 1. 파일 없는 한 장을 허용, 게시물에 사진 유무 표시(앱이 읽는 칸)
alter table public.images alter column r2_key drop not null;
alter table public.posts add column has_photo boolean not null default true;
grant select (has_photo) on public.posts to authenticated;

-- 2. 파일 없는 한 장은 지울 파일도 없다: "지울 대상"이 되는 순간 바로 "지움 끝"으로(정리 작업·삭제·신고 보관이 어느 길로 오든)
create function private.text_image_purged() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.r2_key is null and new.status = 'purge' then
    new.status := 'purged';
    new.purged_at := coalesce(new.purge_after, private.now());
  end if;
  return new;
end $$;
create trigger images_text_purged before update of status on public.images
for each row when (new.status = 'purge' and new.r2_key is null) execute function private.text_image_purged();

-- 3. 글만 올리기: 사진 예약(reserve_upload)과 같은 확인(업로드 중지·룸 멤버·하루 10개) 뒤 바로 게시
create function public.create_text_post(p_rooms uuid[], p_message text) returns setof uuid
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
  perform 1 from public.profiles where id = u for update;
  if private.used_today(u, t) >= s.daily_photos then raise exception 'daily_limit'; end if;
  insert into public.images (owner_id, r2_key, status, record_date, room_ids, message, reserved_until, created_at)
  values (u, null, 'reserved', private.record_date(t), rooms, m, t + interval '10 minutes', t)
  returning id into i;
  -- 예약 → 게시로 바꿔야 활동 기록(images_track)이 사진과 같이 남는다
  update public.images set status = 'posted', bytes = 0, reserved_until = null where id = i;
  foreach rid in array rooms loop
    insert into public.posts (room_id, image_id, author_id, message, created_at, record_date, expires_at, has_photo)
    values (rid, i, u, m, t, private.record_date(t), private.expires_at(private.record_date(t)), false)
    returning id into pid;
    return next pid;
  end loop;
end $$;
revoke all on function public.create_text_post(uuid[], text) from public, anon;
grant execute on function public.create_text_post(uuid[], text) to authenticated;

-- 4. 한 줄 고치기: 글만 올린 카드는 글을 비울 수 없다(비우면 빈 카드가 됨)
create or replace function public.edit_post(p_post uuid, p_message text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); m text := btrim(coalesce(p_message, ''));
begin
  if char_length(m) > 80 then raise exception 'message_too_long'; end if;
  if m = '' and exists (select 1 from public.posts x where x.id = p_post and not x.has_photo) then
    raise exception 'message_required';
  end if;
  update public.posts x set message = m
  where x.id = p_post and x.author_id = u and x.deleted_at is null and x.expires_at > private.now()
    and exists (select 1 from public.room_members r where r.room_id = x.room_id and r.user_id = u);
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
end $$;

-- 5. 폰 알림 문구가 "사진을 올렸어요"/"글을 남겼어요"를 가르게 사진 유무를 함께 준다(돌려주는 칸이 바뀌어 다시 만든다)
drop function public.push_pending();
create function public.push_pending() returns table (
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
    and case
      when m.kind in ('new_post', 'joined') then coalesce(pr.new_post, true)
      when m.kind in ('reaction', 'comment') then coalesce(pr.reaction, true)
      else coalesce(pr.expiring, true)
    end
  order by m.created_at;
end $$;
revoke all on function public.push_pending() from public, anon, authenticated;
grant execute on function public.push_pending() to service_role;
