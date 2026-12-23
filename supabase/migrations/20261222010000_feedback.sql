-- 의견 보내기 (12/22): 이용자가 운영자에게 기능 요청·의견을 보낸다. 운영자는 관리자 웹 "의견" 탭에서 읽는다.
-- 본인도 보낸 뒤 다시 볼 수 없다(보내기만). 탈퇴하면 같이 지워지고, 그 밖에는 1년 뒤 정리 작업이 지운다.
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000 and btrim(body) <> ''),
  created_at timestamptz not null,
  read_at timestamptz
);
create index feedback_user_at on public.feedback (user_id, created_at);
create index feedback_at on public.feedback (created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;

-- 보내기: 하루 5개까지. 정지된 사람도 보낼 수 있다(이의 제기 길)
create function public.send_feedback(p_body text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := auth.uid(); b text := btrim(coalesce(p_body, ''));
begin
  -- require_user는 정지된 사람을 막으므로 직접 확인
  if u is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles p where p.id = u) then raise exception 'no_profile' using errcode = '28000'; end if;
  if b = '' then raise exception 'empty'; end if;
  if char_length(b) > 1000 then raise exception 'too_long'; end if;
  perform 1 from public.profiles where id = u for update;
  if (select count(*) from public.feedback f where f.user_id = u and f.created_at > private.now() - interval '1 day') >= 5 then
    raise exception 'too_many_feedback';
  end if;
  insert into public.feedback (user_id, body, created_at) values (u, b, private.now());
end $$;

-- 관리자: 목록(최근 순), 안 읽은 수(탭 표시), 다 읽음
create function public.admin_feedback(p_limit int) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  return coalesce((
    select json_agg(x order by x.created_at desc) from (
      select f.id, f.body, f.created_at, f.read_at, f.user_id, p.name
      from public.feedback f left join public.profiles p on p.id = f.user_id
      order by f.created_at desc
      limit least(greatest(coalesce(p_limit, 100), 1), 500)
    ) x
  ), '[]'::json);
end $$;

create function public.admin_new_feedback() returns int
language sql stable security definer set search_path = ''
as $$ select case when private.is_admin() then (select count(*)::int from public.feedback f where f.read_at is null) end $$;

create function public.admin_feedback_seen() returns void
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  update public.feedback set read_at = private.now() where read_at is null;
end $$;

revoke execute on function public.send_feedback(text), public.admin_feedback(int), public.admin_new_feedback(), public.admin_feedback_seen() from public, anon;
grant execute on function public.send_feedback(text), public.admin_feedback(int), public.admin_new_feedback(), public.admin_feedback_seen() to authenticated;

-- 정리 작업: 12/21 판에 의견 1년 삭제 한 줄 추가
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
  delete from public.feedback where created_at < t - interval '1 year';

  return query select i.r2_key from public.images i where i.status = 'purge' order by i.purge_after limit 1000;
end $$;
