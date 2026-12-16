-- roovi Worker 보조 함수 (2026-12-16). 전부 서비스 키(Worker) 전용.
-- 앞 마이그레이션(init)과 같은 원칙: 앱이 보내는 건 믿지 않는다, search_path 고정.

-- 올리기 2단계 전에: 이 예약이 토큰 주인(Worker가 검증한 사용자) 것이고 아직 유효한가.
-- 유효하면 저장할 R2 경로, 아니면 null. complete_upload는 사용자를 모르므로 Worker가 먼저 이걸로 확인한다
-- (예약 ID를 알아낸 다른 사람이 남의 예약에 자기 파일을 넣지 못하게).
create function public.upload_reservation(p_image uuid, p_owner uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select i.r2_key from public.images i
  where i.id = p_image and i.owner_id = p_owner and i.status = 'reserved'
    and i.reserved_until > private.now()
    and i.record_date = private.record_date(private.now())
    and private.is_active(p_owner)
$$;

-- R2에 실제로 남아 있는 파일 크기 합(바이트). 지울 대상(purge)도 아직 R2에 있으므로 센다.
-- R2 목록을 매번 훑는 대신 DB 기록으로 센다(파일은 Worker를 거쳐서만 들어가고 크기를 기록한다).
create function public.storage_bytes() returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(i.bytes), 0)::bigint from public.images i where i.status in ('posted', 'purge')
$$;

-- R2 사용량 단계별 자동 조치(60/80/90%, 03-phase0 A-2): 관리자 없이 Worker 크론이 스위치를 켠다. 기록은 남긴다.
-- 켜기만 한다. 끄는 건 관리자가 확인한 뒤 관리자 화면에서(자동으로 다시 열리지 않게).
create function public.worker_set_switch(p_name text, p_reason text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare was boolean;
begin
  if p_name = 'upload_blocked' then
    select s.upload_blocked into was from private.settings s;
    update private.settings set upload_blocked = true, updated_at = now() where not upload_blocked;
  elsif p_name = 'signup_limited' then
    select s.signup_limited into was from private.settings s;
    update private.settings set signup_limited = true, updated_at = now() where not signup_limited;
  else
    raise exception 'bad_switch';
  end if;
  if not was then
    insert into private.admin_log (admin_id, action, target) values (null, 'auto_switch:' || p_name || '=true', left(coalesce(p_reason, ''), 200));
  end if;
  return not was;
end $$;

revoke execute on function public.upload_reservation(uuid, uuid), public.storage_bytes(), public.worker_set_switch(text, text)
  from public, anon, authenticated;
grant execute on function public.upload_reservation(uuid, uuid), public.storage_bytes(), public.worker_set_switch(text, text)
  to service_role;
