-- 예전 "보는 사람이 STORY 대표 사진을 바꿈" 표를 지운다(12/22 올린 사람이 고르는 방식으로 바뀜, 새 앱 12/23 배포, 12/24 사용자 결정)
-- 이 표를 쓰던 함수 둘(룸 나가기 처리·매일 정리)에서 그 줄만 빼고 다시 만든 뒤 표를 지운다

CREATE OR REPLACE FUNCTION private.depart(p_room uuid, p_user uuid, p_kicked boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.room_members where room_id = p_room and user_id = p_user;
  update public.invites set revoked_at = private.now()
  where room_id = p_room and created_by = p_user and revoked_at is null;
  delete from public.room_reads where room_id = p_room and user_id = p_user;
  delete from public.notifications where room_id = p_room and user_id = p_user;
  delete from public.story_saves where room_id = p_room and user_id = p_user;
  insert into private.room_departures (room_id, user_id, left_at, kicked)
  values (p_room, p_user, private.now(), p_kicked)
  on conflict (room_id, user_id) do update set left_at = excluded.left_at,
    kicked = private.room_departures.kicked or excluded.kicked;
end $function$;


CREATE OR REPLACE FUNCTION public.run_maintenance()
 RETURNS TABLE(r2_key text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t timestamptz := private.now(); today date := private.record_date(private.now());
begin
  -- 만료 하루 전 저장 안내 (그 사진을 볼 수 있는 사람에게, 사람·룸·날짜마다 한 번)
  insert into public.notifications (user_id, kind, room_id, record_date, created_at)
  select distinct m.user_id, 'expiring', x.room_id, x.record_date, t
  from public.posts x join public.room_members m on m.room_id = x.room_id and x.created_at >= m.visible_from
  where x.deleted_at is null and x.expires_at > t and x.expires_at <= t + interval '1 day'
  on conflict do nothing;

  -- 보관 상한이 지난 신고는 자동 종료 (관리자 목록에 영원히 남지 않게)
  update public.reports set status = 'resolved', resolved_at = t, action = 'expired'
  where status = 'open' and created_at <= t - make_interval(days => (select s.report_hold_days from private.settings s));

  -- 만료된 게시물 (처리 중인 신고가 걸린 건 보관 상한까지 증거로 남긴다)
  delete from public.posts x
  where x.expires_at <= t and not private.held_by_report(x.image_id);

  -- 예약만 하고 24시간 안에 이어지지 않은 파일
  update public.images set status = 'purge', purge_after = t
  where status = 'reserved' and created_at <= t - interval '24 hours';

  -- 어느 룸에도 살아 있지 않은 파일
  update public.images i set status = 'purge', purge_after = t
  where i.status = 'posted'
    and not exists (select 1 from public.posts x where x.image_id = i.id and x.deleted_at is null and x.expires_at > t)
    and not private.held_by_report(i.id);

  -- 다 지운 파일 행 정리: 게시물이 없고, 하루 장수를 세는 기록일이 지난 것만
  delete from public.images i
  where i.status = 'purged' and i.record_date < today
    and not exists (select 1 from public.posts x where x.image_id = i.id);

  -- 오래된 부수 기록
  delete from public.notifications where created_at < t - interval '8 days';
  delete from public.invites where coalesce(revoked_at, expires_at) < t - interval '1 day';
  delete from public.story_saves where record_date < today - 8;
  delete from private.action_log where at < t - interval '1 day';
  delete from private.activity_days where day < today - 180;

  -- 12/21 보관 기간(약관·방침): 재가입 제한은 기한까지, 끝난 신고·운영자 기록은 1년
  delete from private.signup_blocks where until <= t;
  delete from private.account_tombstones where deleted_at < t - interval '1 year';
  delete from public.reports where status <> 'open' and coalesce(resolved_at, created_at) < t - interval '1 year';
  delete from private.admin_log where created_at < t - interval '1 year';
  delete from public.feedback where created_at < t - interval '1 year';

  return query select i.r2_key from public.images i where i.status = 'purge' order by i.purge_after limit 1000;
end $function$;


drop table public.story_picks;
