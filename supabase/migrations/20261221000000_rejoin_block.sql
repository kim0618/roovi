-- 12/21 탈퇴 뒤 재가입 제한(약관 제3조 3항, 사용자 확정): 일반 탈퇴 30일, 이용 정지 중 탈퇴 1년.
-- 로그인 계정(auth.users)은 탈퇴하면 지워지고, 같은 구글·카카오로 다시 오면 새 계정이 생긴다. 그래서 계정 번호가 아니라
-- 로그인 회사와 그 회사의 사용자 번호(auth.identities.provider_id)를 SHA-256으로 남겨 비교한다(원래 번호는 남기지 않음).
-- 함께: 끝난 신고·운영자 기록 1년 보관 후 삭제(방침 3번).

create table private.signup_blocks (
  provider text not null,
  id_hash text not null,
  until timestamptz not null,
  primary key (provider, id_hash)
);

create function private.identity_hashes(p_user uuid) returns table (provider text, id_hash text)
language sql stable security definer set search_path = ''
as $$
  select i.provider, encode(pg_catalog.sha256(convert_to(i.provider_id, 'UTF8')), 'hex')
  from auth.identities i where i.user_id = p_user
$$;
revoke execute on function private.identity_hashes(uuid) from public;

create or replace function public.delete_account(p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare sus boolean;
begin
  select p.suspended_at is not null into sus from public.profiles p where p.id = p_user for update;
  if sus is null then raise exception 'not_found'; end if;
  insert into private.account_tombstones (user_id, was_suspended, deleted_at) values (p_user, sus, private.now())
  on conflict (user_id) do nothing;
  insert into private.signup_blocks (provider, id_hash, until)
  select h.provider, h.id_hash, private.now() + case when sus then interval '1 year' else interval '30 days' end
  from private.identity_hashes(p_user) h
  on conflict (provider, id_hash) do update set until = greatest(private.signup_blocks.until, excluded.until);
  delete from public.profiles where id = p_user;
end $$;

create or replace function public.complete_signup(p_name text, p_over14 boolean, p_agree boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := auth.uid(); s private.settings;
begin
  if u is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into s from private.settings;
  if s.signup_limited then raise exception 'signup_limited'; end if;
  if exists (select 1 from private.account_tombstones t where t.user_id = u) then raise exception 'account_deleted'; end if;
  if exists (
    select 1 from private.identity_hashes(u) h
    join private.signup_blocks b on b.provider = h.provider and b.id_hash = h.id_hash
    where b.until > private.now()
  ) then raise exception 'rejoin_blocked'; end if;
  if not coalesce(p_over14, false) then raise exception 'under14'; end if;
  if not coalesce(p_agree, false) then raise exception 'terms_required'; end if;
  insert into public.profiles (id, name, over14_confirmed_at, terms_agreed_at)
  values (u, btrim(p_name), private.now(), private.now());
end $$;

create or replace function public.run_maintenance() returns table (r2_key text)
language plpgsql security definer set search_path = ''
as $$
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
  delete from public.story_picks where record_date < today - 8;
  delete from public.story_saves where record_date < today - 8;
  delete from private.action_log where at < t - interval '1 day';
  delete from private.activity_days where day < today - 180;

  -- 12/21 보관 기간(약관·방침): 재가입 제한은 기한까지, 끝난 신고·운영자 기록은 1년
  delete from private.signup_blocks where until <= t;
  delete from private.account_tombstones where deleted_at < t - interval '1 year';
  delete from public.reports where status <> 'open' and coalesce(resolved_at, created_at) < t - interval '1 year';
  delete from private.admin_log where created_at < t - interval '1 year';

  return query select i.r2_key from public.images i where i.status = 'purge' order by i.purge_after limit 1000;
end $$;
