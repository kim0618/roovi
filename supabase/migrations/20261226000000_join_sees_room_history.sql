-- 새로 들어온 사람도 룸에 남아 있는 기록(최근 7일)을 본다 (12/26 사용자 결정, 이용자 의견 "초대 전에 올린 게 들어오면 안 보임").
-- 전: 들어온 시각 이후 사진만("오늘 사진도 보여 주기"면 그날 새벽 4시부터).
-- 후: 처음 들어오는 사람은 visible_from = 룸 만든 시각(= 룸의 모든 사진, 만료된 것은 원래대로 안 보임).
--     예전에 그 룸에 있었던 사람(나감·강퇴 풀림)은 그대로 다시 들어온 시각부터(예전 기록은 다시 보이지 않음).
-- 사진 파일(can_view)·피드·STORY·ZIP은 모두 visible_from 하나를 보므로 이 함수와 기존 멤버 값만 바꾸면 된다.
-- invites.include_today·join_room 인자는 옛 앱이 깨지지 않게 그대로 둔다(이제 처음 들어오는 사람에게는 영향 없음).

create or replace function public.join_room(p_token text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); v public.invites; s private.settings; t timestamptz := private.now();
        dep private.room_departures; today boolean;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'invite_not_found'; end if;
  select * into s from private.settings;
  perform 1 from public.profiles where id = u for update;
  select * into v from public.invites x where x.token_hash = sha256(convert_to(p_token, 'UTF8')) and x.revoked_at is null;
  if v.id is null then raise exception 'invite_not_found'; end if;
  perform 1 from public.rooms where id = v.room_id for update;
  select * into v from public.invites x where x.id = v.id for update;
  if exists (select 1 from public.room_members m where m.room_id = v.room_id and m.user_id = u) then
    return v.room_id;
  end if;
  if s.signup_limited then raise exception 'signup_limited'; end if;
  if v.revoked_at is not null then raise exception 'invite_not_found'; end if;
  if v.expires_at <= t then raise exception 'invite_expired'; end if;
  if v.uses >= v.max_uses then raise exception 'invite_used_up'; end if;
  -- 링크를 만든 사람이 이제 멤버가 아니거나 정지됐으면 그 링크는 못 쓴다
  if v.created_by is null or not private.is_active(v.created_by)
     or not exists (select 1 from public.room_members m where m.room_id = v.room_id and m.user_id = v.created_by) then
    raise exception 'invite_not_found';
  end if;
  select * into dep from private.room_departures d where d.room_id = v.room_id and d.user_id = u;
  if dep.kicked then raise exception 'kicked'; end if;
  if (select count(*) from public.room_members m where m.room_id = v.room_id) >= s.max_members then
    raise exception 'room_full';
  end if;
  if (select count(*) from public.room_members m where m.user_id = u) >= s.max_joined_rooms then
    raise exception 'joined_room_limit';
  end if;
  -- 처음 들어오는 사람은 룸의 기록 전체, 예전에 있었던 사람은 다시 들어온 시각부터 (예전 기록은 다시 보이지 않음)
  today := v.include_today and dep.room_id is null;
  insert into public.room_members (room_id, user_id, joined_at, include_join_day, visible_from)
  values (v.room_id, u, t, today, case when dep.room_id is null then (select r.created_at from public.rooms r where r.id = v.room_id) else t end);
  update public.invites set uses = uses + 1 where id = v.id;
  return v.room_id;
end $$;

-- 이미 들어와 있는 멤버도 같은 규칙으로: 그 룸을 나갔던 적이 없으면 룸 만든 시각부터
update public.room_members m
set visible_from = r.created_at
from public.rooms r
where r.id = m.room_id
  and m.visible_from > r.created_at
  and not exists (select 1 from private.room_departures d where d.room_id = m.room_id and d.user_id = m.user_id);
