-- roovi 첫 DB 구조 (2026-12-16, 같은 날 적대적 검증 14건 반영)
-- 원칙 (docs/04-security.md): 앱이 보내는 건 믿지 않는다. 모든 표 RLS 기본 거부,
-- 제한이 걸린 작업(룸 생성·참여·업로드·삭제·차단·신고)은 RPC로만, 한도 확인과 기록은 잠금 안에서 한 번에.
-- 시각은 UTC로 저장하고 기록일(새벽 4시 기준)만 룸 시간대(지금은 한국 고정)로 계산한다.
-- 설명은 docs/09-db.md.

-- ============================================================
-- 0. 비공개 스키마: API로 노출되지 않는 설정·도우미 함수
--    (Supabase 설정의 노출 스키마에 private를 절대 넣지 말 것)
-- ============================================================
create schema if not exists private;
revoke all on schema private from public;
-- RLS 정책이 private 도우미 함수를 부르므로 사용 권한만 준다(표는 따로 막는다)
grant usage on schema private to anon, authenticated, service_role;

-- 시험용 시계: fake_now가 있으면 그 시각을 "지금"으로 쓴다. 서비스 키(관리 스크립트)만 바꿀 수 있다.
create table private.clock (
  id boolean primary key default true check (id),
  fake_now timestamptz
);
insert into private.clock (id) values (true);

create table private.settings (
  id boolean primary key default true check (id),
  max_owned_rooms int not null default 5,
  max_joined_rooms int not null default 10,
  max_members int not null default 10,
  daily_photos int not null default 10,
  max_photo_bytes int not null default 307200,
  -- 도배 막기 (PostgREST를 직접 부르면 Worker 속도 제한을 거치지 않으므로 DB에서)
  comments_per_10min int not null default 30,
  reactions_per_10min int not null default 60,
  invites_per_hour int not null default 20,
  open_invites_per_room int not null default 10,
  reports_per_day int not null default 20,
  -- 처리 안 된 신고의 증거 보관 상한
  report_hold_days int not null default 30,
  upload_blocked boolean not null default false,
  signup_limited boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into private.settings (id) values (true);

create table private.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table private.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid,
  action text not null,
  target text,
  created_at timestamptz not null default now()
);

-- 탈퇴한 로그인 계정: 로그인 계정이 지워지기 전까지 같은 토큰으로 다시 가입해 정지·강퇴·하루 장수를 피하지 못하게
create table private.account_tombstones (
  user_id uuid primary key,
  was_suspended boolean not null,
  deleted_at timestamptz not null
);

-- 도배 상한을 세는 기록 (댓글·반응을 지워도 줄지 않는다)
create table private.action_log (
  user_id uuid not null,
  kind text not null,
  at timestamptz not null
);
create index action_log_idx on private.action_log (user_id, kind, at);

revoke all on all tables in schema private from public, anon, authenticated;

create function private.now() returns timestamptz
language sql stable security definer set search_path = ''
as $$ select coalesce((select c.fake_now from private.clock c), pg_catalog.now()) $$;

-- 기록일: 그 시각을 룸 시간대로 바꾼 뒤 4시간 뺀 날짜
create function private.record_date(ts timestamptz, tz text default 'Asia/Seoul') returns date
language sql stable set search_path = ''
as $$ select ((ts at time zone tz) - interval '4 hours')::date $$;

-- 기록일이 시작되는 시각(그날 새벽 4시)
create function private.day_start(d date, tz text default 'Asia/Seoul') returns timestamptz
language sql stable set search_path = ''
as $$ select (d + time '04:00') at time zone tz $$;

-- 열람 만료: 기록일 + 7일의 새벽 4시
create function private.expires_at(d date, tz text default 'Asia/Seoul') returns timestamptz
language sql stable set search_path = ''
as $$ select private.day_start(d + 7, tz) $$;

-- 이름 검사: 공백만인 이름, 제어 문자, 폭 0·방향 바꾸기·투명 문자(한글 채움 문자 등, 같은 이름 위장), 결합 부호 겹치기 금지
create function private.name_ok(s text, maxlen int) returns boolean
language sql immutable set search_path = ''
as $$
  select s is not null and char_length(s) between 1 and maxlen and btrim(s) <> ''
    and s !~ '[[:cntrl:]\u00A0\u00AD\u115F\u1160\u2000-\u200F\u2028-\u202F\u205F-\u2064\u206A-\u206F\u2800\u3000\u3164\uFEFF\uFFA0]'
    and s !~ '[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]{2,}'
$$;

-- ============================================================
-- 1. 표
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (private.name_ok(name, 12)),
  color text not null default '#8a8f98' check (color ~ '^#[0-9a-fA-F]{6}$'),
  photo_key text,
  over14_confirmed_at timestamptz not null,
  terms_agreed_at timestamptz not null,
  suspended_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (private.name_ok(name, 20)),
  cover_color text not null default '#E6DCC8' check (cover_color ~ '^#[0-9a-fA-F]{6}$'),
  cover_key text,
  owner_id uuid not null references public.profiles (id),
  timezone text not null default 'Asia/Seoul' check (timezone = 'Asia/Seoul'),
  created_at timestamptz not null default now()
);
create index rooms_owner_idx on public.rooms (owner_id);

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null,
  include_join_day boolean not null default false,
  -- 이 시각 이후 사진부터 보인다 (오늘 사진도 보여 주기면 그날 새벽 4시)
  visible_from timestamptz not null,
  primary key (room_id, user_id)
);
create index room_members_user_idx on public.room_members (user_id);

-- 나간 사람·강퇴당한 사람 기록: 강퇴당한 사람은 다시 못 들어오고, 다시 들어온 사람은 예전 기록을 못 본다
create table private.room_departures (
  room_id uuid not null references public.rooms (id) on delete cascade,
  -- 사람 쪽 외래 키를 두지 않는다: 탈퇴해도 기록이 남고, 강퇴 때 프로필 행을 건드리지 않아 잠금이 엉키지 않는다
  user_id uuid not null,
  left_at timestamptz not null,
  kicked boolean not null default false,
  primary key (room_id, user_id)
);
revoke all on private.room_departures from public, anon, authenticated;

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  -- 토큰 원문은 저장하지 않는다(만든 사람에게 한 번만 돌려준다)
  token_hash bytea not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  max_uses int not null check (max_uses between 1 and 9),
  uses int not null default 0 check (uses >= 0),
  include_today boolean not null default false,
  revoked_at timestamptz
);
create index invites_room_idx on public.invites (room_id);
create index invites_creator_idx on public.invites (created_by, created_at);

-- 사진 파일 하나 (여러 룸에 올려도 하나). 앱은 이 표를 직접 못 본다.
-- 하루 장수를 이 표로 센다. 그래서 파일을 지워도 행은 그 기록일이 지날 때까지 남긴다.
create table public.images (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete set null,
  r2_key text not null unique,
  status text not null check (status in ('reserved', 'posted', 'purge', 'purged')),
  record_date date not null,
  room_ids uuid[] not null,
  message text not null default '' check (char_length(message) <= 80),
  bytes int,
  reserved_until timestamptz,
  created_at timestamptz not null,
  purge_after timestamptz,
  purged_at timestamptz
);
create index images_owner_day_idx on public.images (owner_id, record_date);
create index images_status_idx on public.images (status);

-- 룸별 게시물 (이미지 1개 + 룸별 연결 정보)
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  image_id uuid not null references public.images (id),
  author_id uuid not null references public.profiles (id) on delete cascade,
  message text not null default '',
  created_at timestamptz not null,
  record_date date not null,
  expires_at timestamptz not null,
  deleted_at timestamptz,
  deleted_by text check (deleted_by in ('author', 'admin')),
  unique (room_id, image_id)
);
create index posts_room_created_idx on public.posts (room_id, created_at desc);
create index posts_author_idx on public.posts (author_id);
create index posts_expires_idx on public.posts (expires_at);
create index posts_image_idx on public.posts (image_id);

create table public.reactions (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('❤️', '😂', '😮', '😢', '👍', '🎉')),
  created_at timestamptz not null default private.now(),
  primary key (post_id, user_id, emoji)
);
create index reactions_user_idx on public.reactions (user_id, created_at);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 200 and btrim(body) <> ''),
  created_at timestamptz not null default private.now()
);
create index comments_post_idx on public.comments (post_id, created_at);
create index comments_author_idx on public.comments (author_id, created_at);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- 신고: 게시물이 룸·계정 삭제로 지워져도 증거(이미지·작성자·룸)는 남긴다
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts (id) on delete set null,
  image_id uuid not null,
  author_id uuid,
  room_id uuid,
  reporter_id uuid references public.profiles (id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 200 and btrim(reason) <> ''),
  created_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolved_at timestamptz,
  resolved_by uuid,
  action text check (action in ('keep', 'remove', 'expired')),
  unique (post_id, reporter_id)
);
create index reports_image_idx on public.reports (image_id) where status = 'open';
create index reports_reporter_idx on public.reports (reporter_id, created_at);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('new_post', 'reaction', 'comment', 'expiring', 'joined')),
  room_id uuid not null references public.rooms (id) on delete cascade,
  post_id uuid references public.posts (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete cascade,
  record_date date,
  created_at timestamptz not null,
  read_at timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create unique index notifications_expiring_once on public.notifications (user_id, room_id, record_date) where kind = 'expiring';
-- 반응을 넣었다 뺐다 해도 알림은 한 사람·한 사진에 하나
create unique index notifications_reaction_once on public.notifications (user_id, post_id, actor_id) where kind = 'reaction';

-- STORY 대표 사진을 내가 바꾼 것 (내 STORY에만 적용)
create table public.story_picks (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  record_date date not null,
  author_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  primary key (user_id, room_id, record_date, author_id)
);

-- STORY를 기기에 저장했다는 표시 (STORY 탭 "저장함")
create table public.story_saves (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  record_date date not null,
  created_at timestamptz not null default private.now(),
  primary key (user_id, room_id, record_date)
);

-- 룸에 마지막으로 들어간 시각 (홈 "새 사진 N")
create table public.room_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  seen_at timestamptz not null,
  primary key (user_id, room_id)
);

-- ============================================================
-- 2. 권한 판단 도우미 (RLS 정책 안에서 쓴다, 표 권한을 우회해 읽는다)
--    목록 조회는 "내가 볼 수 있는 ID 집합"과 비교해 한 번만 계산하게 한다(행마다 함수 호출 금지)
-- ============================================================
create function private.is_active(u uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = u and p.suspended_at is null) $$;

create function private.is_member(r uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.room_members m where m.room_id = r and m.user_id = auth.uid()) $$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.admins a where a.user_id = auth.uid()) $$;

-- 내 룸 (정지된 사람은 빈 집합)
create function private.my_room_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.room_id from public.room_members m
  where m.user_id = auth.uid() and private.is_active(auth.uid())
$$;

create function private.my_blocked_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select b.blocked_id from public.blocks b where b.blocker_id = auth.uid() $$;

-- 게시물 하나가 이 사람에게 보이는가 (Worker의 사진 보기와 같은 규칙)
create function private.post_visible_for(
  viewer uuid, p_post uuid, p_room uuid, p_author uuid, p_created timestamptz, p_expires timestamptz, p_deleted timestamptz
) returns boolean
language sql stable security definer set search_path = ''
as $$
  select viewer is not null
    and p_deleted is null
    and p_expires > private.now()
    and private.is_active(viewer)
    and exists (
      select 1 from public.room_members m
      where m.room_id = p_room and m.user_id = viewer and p_created >= m.visible_from
    )
    and not exists (select 1 from public.blocks b where b.blocker_id = viewer and b.blocked_id = p_author)
    and not exists (select 1 from public.reports r where r.post_id = p_post and r.reporter_id = viewer)
$$;

create function private.post_visible_by_id(p uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select private.post_visible_for(auth.uid(), x.id, x.room_id, x.author_id, x.created_at, x.expires_at, x.deleted_at)
    from public.posts x where x.id = p
  ), false)
$$;

-- 지금 나에게 보이는 게시물 전체 (post_visible_for와 같은 조건을 집합으로)
create function private.visible_post_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select x.id
  from public.room_members m
  join public.posts x on x.room_id = m.room_id
  where m.user_id = auth.uid() and private.is_active(auth.uid())
    and x.created_at >= m.visible_from
    and x.deleted_at is null
    and x.expires_at > private.now()
    and not exists (select 1 from public.blocks b where b.blocker_id = m.user_id and b.blocked_id = x.author_id)
    and not exists (select 1 from public.reports r where r.post_id = x.id and r.reporter_id = m.user_id)
$$;

create function private.post_author(p uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select x.author_id from public.posts x where x.id = p $$;

-- 나에게 보이는 프로필: 나, 지금 같은 룸 사람, 내가 차단한 사람, 나에게 보이는 사진·댓글을 쓴 사람
create function private.visible_profile_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select auth.uid() where auth.uid() is not null
  union
  select b.user_id from public.room_members a join public.room_members b on b.room_id = a.room_id
  where a.user_id = auth.uid() and private.is_active(auth.uid())
  union
  select k.blocked_id from public.blocks k where k.blocker_id = auth.uid()
  union
  select x.author_id from public.posts x where x.id in (select private.visible_post_ids())
  union
  select c.author_id from public.comments c where c.post_id in (select private.visible_post_ids())
$$;

create function private.pick_ok(p_room uuid, p_date date, p_author uuid, p_post uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.posts x
    where x.id = p_post and x.room_id = p_room and x.record_date = p_date and x.author_id = p_author
      and private.post_visible_for(auth.uid(), x.id, x.room_id, x.author_id, x.created_at, x.expires_at, x.deleted_at)
  )
$$;

-- RPC 공통: 로그인했고 가입을 마쳤고 정지되지 않았는지
create function private.require_user() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles p where p.id = u) then
    raise exception 'no_profile' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles p where p.id = u and p.suspended_at is not null) then
    raise exception 'suspended' using errcode = '42501';
  end if;
  return u;
end $$;

-- ============================================================
-- 3. RLS
-- ============================================================
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.invites enable row level security;
alter table public.images enable row level security;
alter table public.posts enable row level security;
alter table public.reactions enable row level security;
alter table public.comments enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.story_picks enable row level security;
alter table public.story_saves enable row level security;
alter table public.room_reads enable row level security;

create policy profiles_read on public.profiles for select to authenticated
  using (id in (select private.visible_profile_ids()));
create policy rooms_read on public.rooms for select to authenticated
  using (id in (select private.my_room_ids()));
create policy members_read on public.room_members for select to authenticated
  using (room_id in (select private.my_room_ids()));
create policy invites_read on public.invites for select to authenticated
  using (room_id in (select private.my_room_ids()));
-- images: 정책 없음 = 아무도 못 읽음
create policy posts_read on public.posts for select to authenticated
  using (id in (select private.visible_post_ids()));

create policy reactions_read on public.reactions for select to authenticated
  using (post_id in (select private.visible_post_ids()) and user_id not in (select private.my_blocked_ids()));
create policy reactions_add on public.reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and private.post_visible_by_id(post_id));
create policy reactions_remove on public.reactions for delete to authenticated using (user_id = (select auth.uid()));

create policy comments_read on public.comments for select to authenticated
  using (post_id in (select private.visible_post_ids()) and author_id not in (select private.my_blocked_ids()));
create policy comments_add on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()) and private.post_visible_by_id(post_id));
-- 댓글은 쓴 사람이나 사진 주인이 지운다
create policy comments_remove on public.comments for delete to authenticated
  using (author_id = (select auth.uid()) or private.post_author(post_id) = (select auth.uid()));

create policy blocks_read on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy blocks_remove on public.blocks for delete to authenticated using (blocker_id = (select auth.uid()));

create policy reports_read on public.reports for select to authenticated using (reporter_id = (select auth.uid()));

create policy notifications_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (actor_id is null or actor_id not in (select private.my_blocked_ids())));
create policy notifications_mark on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy picks_read on public.story_picks for select to authenticated using (user_id = (select auth.uid()));
create policy picks_add on public.story_picks for insert to authenticated
  with check (user_id = (select auth.uid()) and private.pick_ok(room_id, record_date, author_id, post_id));
create policy picks_change on public.story_picks for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.pick_ok(room_id, record_date, author_id, post_id));
create policy picks_remove on public.story_picks for delete to authenticated using (user_id = (select auth.uid()));

create policy saves_read on public.story_saves for select to authenticated using (user_id = (select auth.uid()));
create policy saves_add on public.story_saves for insert to authenticated
  with check (user_id = (select auth.uid()) and room_id in (select private.my_room_ids()));
create policy saves_remove on public.story_saves for delete to authenticated using (user_id = (select auth.uid()));

create policy reads_read on public.room_reads for select to authenticated using (user_id = (select auth.uid()));

-- 표 권한: Supabase는 public 표에 anon·authenticated 전체 권한을 기본으로 준다. 전부 걷고 필요한 것만 준다.
-- 열 권한이 걸린 표(profiles·posts·invites·reports)는 select=* 대신 열 이름을 적어야 한다.
revoke all on all tables in schema public from anon, authenticated;
grant select (id, name, color, photo_key) on public.profiles to authenticated;
grant select on public.rooms, public.room_members to authenticated;
grant select (id, room_id, created_by, created_at, expires_at, max_uses, uses, include_today, revoked_at) on public.invites to authenticated;
grant select (id, room_id, author_id, message, created_at, record_date, expires_at) on public.posts to authenticated;
grant select, delete on public.reactions to authenticated;
grant insert (post_id, emoji) on public.reactions to authenticated;
grant select, delete on public.comments to authenticated;
grant insert (post_id, body) on public.comments to authenticated;
grant select, delete on public.blocks to authenticated;
grant select (id, post_id, reason, created_at, status) on public.reports to authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, delete on public.story_picks to authenticated;
grant insert (room_id, record_date, author_id, post_id), update (room_id, record_date, author_id, post_id) on public.story_picks to authenticated;
grant select, delete on public.story_saves to authenticated;
grant insert (room_id, record_date) on public.story_saves to authenticated;
grant select on public.room_reads to authenticated;

-- ============================================================
-- 4. 트리거: 도배 막기, 알림 만들기, 계정 삭제 정리
-- ============================================================
-- 사람·종류마다 한 줄로 세워(동시 요청) 최근 기록 수를 센다
create function private.take_slot(p_user uuid, p_kind text, p_limit int, p_window interval) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_kind || ':' || p_user::text, 0));
  if (select count(*) from private.action_log a
      where a.user_id = p_user and a.kind = p_kind and a.at > private.now() - p_window) >= p_limit then
    raise exception 'too_many_%', p_kind;
  end if;
  insert into private.action_log (user_id, kind, at) values (p_user, p_kind, private.now());
end $$;

create function private.limit_comments() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.take_slot(new.author_id, 'comments', (select s.comments_per_10min from private.settings s), interval '10 minutes');
  return new;
end $$;
create trigger comments_limit before insert on public.comments for each row execute function private.limit_comments();

create function private.limit_reactions() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.take_slot(new.user_id, 'reactions', (select s.reactions_per_10min from private.settings s), interval '10 minutes');
  return new;
end $$;
create trigger reactions_limit before insert on public.reactions for each row execute function private.limit_reactions();

create function private.notify_new_post() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, room_id, post_id, actor_id, record_date, created_at)
  select m.user_id, 'new_post', new.room_id, new.id, new.author_id, new.record_date, new.created_at
  from public.room_members m
  where m.room_id = new.room_id and m.user_id <> new.author_id
    and not exists (select 1 from public.blocks b where b.blocker_id = m.user_id and b.blocked_id = new.author_id);
  return null;
end $$;
create trigger posts_notify after insert on public.posts for each row execute function private.notify_new_post();

create function private.notify_reaction() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare p record;
begin
  select x.author_id, x.room_id, x.record_date into p from public.posts x where x.id = new.post_id;
  if p.author_id <> new.user_id
     and exists (select 1 from public.room_members m where m.room_id = p.room_id and m.user_id = p.author_id) then
    insert into public.notifications (user_id, kind, room_id, post_id, actor_id, record_date, created_at)
    values (p.author_id, 'reaction', p.room_id, new.post_id, new.user_id, p.record_date, new.created_at)
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger reactions_notify after insert on public.reactions for each row execute function private.notify_reaction();

create function private.notify_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare p record;
begin
  select x.author_id, x.room_id, x.record_date into p from public.posts x where x.id = new.post_id;
  if p.author_id <> new.author_id
     and exists (select 1 from public.room_members m where m.room_id = p.room_id and m.user_id = p.author_id) then
    insert into public.notifications (user_id, kind, room_id, post_id, actor_id, record_date, created_at)
    values (p.author_id, 'comment', p.room_id, new.post_id, new.author_id, p.record_date, new.created_at);
  end if;
  return null;
end $$;
create trigger comments_notify after insert on public.comments for each row execute function private.notify_comment();

create function private.notify_joined() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, room_id, actor_id, created_at)
  select m.user_id, 'joined', new.room_id, new.user_id, new.joined_at
  from public.room_members m
  where m.room_id = new.room_id and m.user_id <> new.user_id;
  return null;
end $$;
create trigger members_notify after insert on public.room_members for each row execute function private.notify_joined();

-- 룸을 떠날 때(나가기·강퇴) 공통 정리: 그 사람이 만든 초대 폐기, 그 룸 관련 내 기록 지우기, 떠난 기록 남기기
create function private.depart(p_room uuid, p_user uuid, p_kicked boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.room_members where room_id = p_room and user_id = p_user;
  update public.invites set revoked_at = private.now()
  where room_id = p_room and created_by = p_user and revoked_at is null;
  delete from public.room_reads where room_id = p_room and user_id = p_user;
  delete from public.notifications where room_id = p_room and user_id = p_user;
  delete from public.story_picks where room_id = p_room and user_id = p_user;
  delete from public.story_saves where room_id = p_room and user_id = p_user;
  insert into private.room_departures (room_id, user_id, left_at, kicked)
  values (p_room, p_user, private.now(), p_kicked)
  on conflict (room_id, user_id) do update set left_at = excluded.left_at,
    kicked = private.room_departures.kicked or excluded.kicked;
end $$;

-- 방장 자리를 받을 수 있는가: 활동 중이고 방장 룸 한도 안
create function private.can_own_more(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_active(p_user)
    and (select count(*) from public.rooms x where x.owner_id = p_user) < (select s.max_owned_rooms from private.settings s)
$$;

-- 방장이 떠날 때(탈퇴·정지) 룸을 넘긴다: 받을 수 있는 사람(활동 중·5개 미만) 중 가장 먼저 들어온 사람,
-- 없으면 활동 중인 사람, 그래도 없으면 가장 먼저 들어온 사람(룸이 통째로 사라지는 것보다 낫다).
-- p_delete_alone이면 혼자인 룸은 지운다(탈퇴), 아니면 그대로 둔다(정지).
create function private.hand_over_rooms(p_owner uuid, p_delete_alone boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare r record; heir uuid;
begin
  for r in select x.id from public.rooms x where x.owner_id = p_owner loop
    select m.user_id into heir from public.room_members m
      where m.room_id = r.id and m.user_id <> p_owner
      order by private.can_own_more(m.user_id) desc, private.is_active(m.user_id) desc, m.joined_at limit 1;
    if heir is not null then
      update public.rooms set owner_id = heir where id = r.id;
    elsif p_delete_alone then
      delete from public.rooms where id = r.id;
    end if;
  end loop;
end $$;

create function private.before_profile_delete() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.hand_over_rooms(old.id, true);
  update public.invites set revoked_at = private.now() where created_by = old.id and revoked_at is null;
  return old;
end $$;
create trigger profiles_before_delete before delete on public.profiles for each row execute function private.before_profile_delete();

-- ============================================================
-- 5. RPC (앱이 부르는 함수). 모두 권한을 높여 실행되므로 안에서 호출자를 확인한다.
--    잠그는 순서는 항상 사람 → 룸 → 초대 (서로 막히지 않게)
-- ============================================================

-- 가입 마치기: 약관 동의·만 14세 확인·이름
create function public.complete_signup(p_name text, p_over14 boolean, p_agree boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := auth.uid(); s private.settings;
begin
  if u is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into s from private.settings;
  if s.signup_limited then raise exception 'signup_limited'; end if;
  if exists (select 1 from private.account_tombstones t where t.user_id = u) then raise exception 'account_deleted'; end if;
  if not coalesce(p_over14, false) then raise exception 'under14'; end if;
  if not coalesce(p_agree, false) then raise exception 'terms_required'; end if;
  insert into public.profiles (id, name, over14_confirmed_at, terms_agreed_at)
  values (u, btrim(p_name), private.now(), private.now());
end $$;

create function public.update_profile(p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  update public.profiles set name = btrim(p_name) where id = u;
end $$;

create function public.get_me() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare u uuid := auth.uid();
begin
  if u is null then return null; end if;
  return (
    select json_build_object(
      'id', p.id, 'name', p.name, 'color', p.color, 'photo_key', p.photo_key,
      'suspended', p.suspended_at is not null,
      'is_admin', private.is_admin(),
      'room_count', (select count(*) from public.room_members m where m.user_id = u),
      'owned_count', (select count(*) from public.rooms x where x.owner_id = u)
    ) from public.profiles p where p.id = u
  );
end $$;

create function public.create_room(p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); s private.settings; r uuid; t timestamptz := private.now();
begin
  -- 같은 사람의 동시 요청을 한 줄로 세운다
  perform 1 from public.profiles where id = u for update;
  select * into s from private.settings;
  if (select count(*) from public.rooms x where x.owner_id = u) >= s.max_owned_rooms then
    raise exception 'owned_room_limit';
  end if;
  if (select count(*) from public.room_members m where m.user_id = u) >= s.max_joined_rooms then
    raise exception 'joined_room_limit';
  end if;
  insert into public.rooms (name, owner_id, cover_color, created_at)
  values (btrim(p_name), u,
          (array['#E6DCC8', '#D9CFC4', '#CFD9C4', '#C4D3D9', '#D9C4CC'])[1 + floor(random() * 5)::int], t)
  returning id into r;
  insert into public.room_members (room_id, user_id, joined_at, include_join_day, visible_from)
  values (r, u, t, true, private.day_start(private.record_date(t)));
  return r;
end $$;

create function public.rename_room(p_room uuid, p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  update public.rooms set name = btrim(p_name) where id = p_room and owner_id = u;
  if not found then raise exception 'not_owner' using errcode = '42501'; end if;
end $$;

-- 초대 링크 만들기: 토큰 원문은 여기서 한 번만 돌려준다
create function public.create_invite(p_room uuid, p_hours int, p_max_uses int, p_include_today boolean)
returns table (invite_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); s private.settings; t text; i uuid; e timestamptz; n timestamptz := private.now();
begin
  select * into s from private.settings;
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = u) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if s.signup_limited then raise exception 'signup_limited'; end if;
  if p_hours not in (1, 24, 168) then raise exception 'bad_hours'; end if;
  if p_max_uses not between 1 and 9 then raise exception 'bad_uses'; end if;
  perform 1 from public.profiles where id = u for update;
  perform 1 from public.rooms where id = p_room for update;
  if (select count(*) from public.invites v where v.created_by = u and v.created_at > n - interval '1 hour') >= s.invites_per_hour then
    raise exception 'too_many_invites';
  end if;
  if (select count(*) from public.invites v
      where v.room_id = p_room and v.revoked_at is null and v.expires_at > n and v.uses < v.max_uses) >= s.open_invites_per_room then
    raise exception 'too_many_open_invites';
  end if;
  t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  e := n + make_interval(hours => p_hours);
  insert into public.invites (room_id, token_hash, created_by, created_at, expires_at, max_uses, include_today)
  values (p_room, sha256(convert_to(t, 'UTF8')), u, n, e, p_max_uses, coalesce(p_include_today, false))
  returning id into i;
  return query select i, t, e;
end $$;

create function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  update public.invites v set revoked_at = private.now()
  where v.id = p_invite and v.revoked_at is null
    and exists (select 1 from public.room_members m where m.room_id = v.room_id and m.user_id = u)
    and (v.created_by = u or exists (select 1 from public.rooms x where x.id = v.room_id and x.owner_id = u));
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
end $$;

-- 초대 링크 미리 보기 (로그인 전에도 볼 수 있다)
create function public.get_invite(p_token text) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare v public.invites; r public.rooms; n int; mine boolean;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return json_build_object('status', 'not_found'); end if;
  select * into v from public.invites x where x.token_hash = sha256(convert_to(p_token, 'UTF8')) and x.revoked_at is null;
  if v.id is null then return json_build_object('status', 'not_found'); end if;
  -- join_room과 같은 조건: 만든 사람이 지금 활동 중인 멤버가 아니면 없는 링크
  if v.created_by is null or not private.is_active(v.created_by)
     or not exists (select 1 from public.room_members m where m.room_id = v.room_id and m.user_id = v.created_by) then
    return json_build_object('status', 'not_found');
  end if;
  select * into r from public.rooms x where x.id = v.room_id;
  mine := auth.uid() is not null and exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = auth.uid());
  select count(*) into n from public.room_members m where m.room_id = r.id;
  if not mine then
    if v.expires_at <= private.now() then return json_build_object('status', 'expired'); end if;
    if v.uses >= v.max_uses then return json_build_object('status', 'used_up'); end if;
    if n >= (select s.max_members from private.settings s) then return json_build_object('status', 'room_full'); end if;
  end if;
  return json_build_object(
    'status', 'ok', 'already_member', mine, 'room_id', case when mine then r.id end,
    'room_name', r.name, 'cover_color', r.cover_color, 'member_count', n,
    'inviter', (select json_build_object('name', p.name, 'color', p.color) from public.profiles p where p.id = v.created_by),
    'include_today', v.include_today
  );
end $$;

create function public.join_room(p_token text) returns uuid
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
  -- 예전에 있었던 사람은 "오늘 사진도 보여 주기"여도 들어온 시각부터 (예전 기록은 다시 보이지 않음)
  today := v.include_today and dep.room_id is null;
  insert into public.room_members (room_id, user_id, joined_at, include_join_day, visible_from)
  values (v.room_id, u, t, today, case when today then private.day_start(private.record_date(t)) else t end);
  update public.invites set uses = uses + 1 where id = v.id;
  return v.room_id;
end $$;

create function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); others int;
begin
  perform 1 from public.profiles where id = u for update;
  perform 1 from public.rooms where id = p_room for update;
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = u) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if exists (select 1 from public.rooms x where x.id = p_room and x.owner_id = u) then
    select count(*) into others from public.room_members m where m.room_id = p_room and m.user_id <> u;
    if others > 0 then raise exception 'owner_must_transfer'; end if;
    delete from public.rooms where id = p_room;
    return;
  end if;
  perform private.depart(p_room, u, false);
end $$;

create function public.transfer_owner(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  -- 방장이 아니면 아무것도 잠그지 않고 거절, 잠금은 사람 → 룸 순서, 잠근 뒤 다시 확인
  if not exists (select 1 from public.rooms x where x.id = p_room and x.owner_id = u) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_user = u then raise exception 'same_user'; end if;
  perform 1 from public.profiles where id = p_user for update;
  perform 1 from public.rooms where id = p_room for update;
  if not exists (select 1 from public.rooms x where x.id = p_room and x.owner_id = u) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = p_user) then
    raise exception 'not_member';
  end if;
  if not private.can_own_more(p_user) then raise exception 'target_cannot_own'; end if;
  update public.rooms set owner_id = p_user where id = p_room;
end $$;

create function public.kick_member(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  if not exists (select 1 from public.rooms x where x.id = p_room and x.owner_id = u) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_user = u then raise exception 'same_user'; end if;
  perform 1 from public.profiles where id = p_user for update;
  perform 1 from public.rooms where id = p_room for update;
  if not exists (select 1 from public.rooms x where x.id = p_room and x.owner_id = u) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = p_user) then
    raise exception 'not_member';
  end if;
  perform private.depart(p_room, p_user, true);
end $$;

-- 강퇴 풀기 (방장): 다시 초대받을 수 있게
create function public.unkick_member(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  if not exists (select 1 from public.rooms x where x.id = p_room and x.owner_id = u) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  update private.room_departures set kicked = false where room_id = p_room and user_id = p_user and kicked;
  if not found then raise exception 'not_kicked'; end if;
end $$;

create function public.delete_room(p_room uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  perform 1 from public.rooms where id = p_room for update;
  delete from public.rooms where id = p_room and owner_id = u;
  if not found then raise exception 'not_owner' using errcode = '42501'; end if;
end $$;

create function public.mark_room_seen(p_room uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = u) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  insert into public.room_reads (user_id, room_id, seen_at) values (u, p_room, private.now())
  on conflict (user_id, room_id) do update set seen_at = excluded.seen_at;
end $$;

-- 차단: 지금 나에게 보이는 사람만 (아무 ID나 넣어 프로필을 엿보거나 가입 여부를 알아내지 못하게)
create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user();
begin
  if p_user = u or p_user not in (select private.visible_profile_ids()) then raise exception 'not_found'; end if;
  insert into public.blocks (blocker_id, blocked_id, created_at) values (u, p_user, private.now())
  on conflict do nothing;
end $$;

-- 하루 장수: 예약했거나 올린 사진(지운 것도 포함), 파일 없이 10분 지난 예약은 뺀다
create function private.used_today(u uuid, t timestamptz) returns int
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.images i
  where i.owner_id = u and i.record_date = private.record_date(t)
    and (i.status <> 'reserved' or i.reserved_until > t)
$$;

create function public.get_upload_state() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare u uuid := private.require_user(); s private.settings;
begin
  select * into s from private.settings;
  return json_build_object('used', private.used_today(u, private.now()), 'limit', s.daily_photos, 'blocked', s.upload_blocked);
end $$;

-- 업로드 1단계: 하루 장수·룸 권한을 확인하고 자리를 잡는다. 실제 파일은 Worker가 받는다.
create function public.reserve_upload(p_rooms uuid[], p_message text)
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
  perform 1 from public.profiles where id = u for update;
  if private.used_today(u, t) >= s.daily_photos then raise exception 'daily_limit'; end if;
  -- 저장 경로: 추측할 수 없는 무작위 값, 사용자 ID·날짜를 넣지 않는다
  k := 'p/' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.images (owner_id, r2_key, status, record_date, room_ids, message, reserved_until, created_at)
  values (u, k, 'reserved', private.record_date(t), rooms, btrim(coalesce(p_message, '')), t + interval '10 minutes', t)
  returning id into i;
  return query select i, k;
end $$;

-- 업로드 2단계 (Worker 전용, 서비스 키): 파일을 R2에 넣은 뒤 게시물을 만든다
create function public.complete_upload(p_image uuid, p_bytes int) returns setof uuid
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
      insert into public.posts (room_id, image_id, author_id, message, created_at, record_date, expires_at)
      values (rid, im.id, im.owner_id, im.message, t, im.record_date, private.expires_at(im.record_date))
      returning id into pid;
      return next pid;
    end if;
  end loop;
  -- 들어갈 룸이 하나도 없으면 파일은 지울 대상 (장수는 그대로 센다)
  if not exists (select 1 from public.posts x where x.image_id = im.id) then
    update public.images set status = 'purge', purge_after = t where id = im.id;
  end if;
end $$;

-- 사진 보기 (Worker 전용): Worker가 사용자 토큰을 검증해 꺼낸 사용자 ID로 부른다.
-- 볼 수 있으면 R2 경로, 아니면 null. 사용자는 R2 경로를 직접 받지 못한다.
create function public.can_view_image(p_post uuid, p_viewer uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select i.r2_key from public.posts x join public.images i on i.id = x.image_id
  where x.id = p_post and i.status = 'posted'
    and private.post_visible_for(p_viewer, x.id, x.room_id, x.author_id, x.created_at, x.expires_at, x.deleted_at)
$$;

-- 처리 안 된 신고가 걸려 있어 증거로 남겨야 하는가 (보관 상한 안에서만)
create function private.held_by_report(p_image uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.image_id = p_image and r.status = 'open'
      and r.created_at > private.now() - make_interval(days => (select s.report_hold_days from private.settings s))
  )
$$;

-- 이미지가 어느 룸에도 살아 있지 않으면 지울 대상으로
create function private.maybe_purge_image(p_image uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.posts x where x.image_id = p_image and x.deleted_at is null and x.expires_at > private.now())
     and not private.held_by_report(p_image) then
    update public.images set status = 'purge', purge_after = private.now()
    where id = p_image and status = 'posted';
  end if;
end $$;

-- 사진 삭제: 이 룸에서만. 모든 룸에서 지워지면 파일도 지울 대상
create function public.delete_post(p_post uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); img uuid;
begin
  update public.posts set deleted_at = private.now(), deleted_by = 'author'
  where id = p_post and author_id = u and deleted_at is null
  returning image_id into img;
  if img is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform private.maybe_purge_image(img);
end $$;

create function public.report_post(p_post uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid := private.require_user(); x public.posts;
begin
  if not private.post_visible_by_id(p_post) then raise exception 'not_found'; end if;
  perform 1 from public.profiles where id = u for update;
  if (select count(*) from public.reports r where r.reporter_id = u and r.created_at > private.now() - interval '1 day')
     >= (select s.reports_per_day from private.settings s) then
    raise exception 'too_many_reports';
  end if;
  select * into x from public.posts where id = p_post;
  if x.author_id = u then raise exception 'own_post'; end if;
  insert into public.reports (post_id, image_id, author_id, room_id, reporter_id, reason, created_at)
  values (p_post, x.image_id, x.author_id, x.room_id, u, btrim(p_reason), private.now());
exception when unique_violation then
  raise exception 'already_reported';
end $$;

-- 계정 삭제 (Worker 전용): Worker가 토큰을 검증해 꺼낸 사용자 ID로 부르고, 이어서 관리 API로 로그인 계정을 지운다.
-- 내 데이터를 지우고(방장 룸은 넘기거나 삭제) 묘비를 남겨, 로그인 계정이 지워지기 전에 같은 토큰으로 다시 가입하지 못하게 한다.
-- 정지된 사람도 탈퇴는 할 수 있다(개인정보 삭제 요구). 다시 가입은 막힌다.
create function public.delete_account(p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare sus boolean;
begin
  select p.suspended_at is not null into sus from public.profiles p where p.id = p_user for update;
  if sus is null then raise exception 'not_found'; end if;
  insert into private.account_tombstones (user_id, was_suspended, deleted_at) values (p_user, sus, private.now())
  on conflict (user_id) do nothing;
  delete from public.profiles where id = p_user;
end $$;

-- ============================================================
-- 6. 관리자
-- ============================================================
create function private.require_admin() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create function public.admin_overview() returns json
language plpgsql stable security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); t timestamptz := private.now();
begin
  return json_build_object(
    'users', (select count(*) from public.profiles),
    'active_today', (select count(distinct x.author_id) from public.posts x where x.record_date = private.record_date(t)),
    'active_rooms', (select count(distinct x.room_id) from public.posts x where x.expires_at > t),
    'settings', (select row_to_json(s) from private.settings s),
    'reports', coalesce((
      select json_agg(json_build_object(
        'id', r.id, 'post_id', r.post_id, 'reason', r.reason, 'created_at', r.created_at,
        'reporter_id', r.reporter_id, 'author_id', r.author_id,
        'reporter', (select p.name from public.profiles p where p.id = r.reporter_id),
        'author', (select p.name from public.profiles p where p.id = r.author_id),
        'author_suspended', (select p.suspended_at is not null from public.profiles p where p.id = r.author_id)
      ) order by r.created_at)
      from public.reports r where r.status = 'open'
    ), '[]'::json)
  );
end $$;

-- 신고된 사진 열람: 열 때마다 기록을 남긴다
create function public.admin_report_image(p_report uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); k text;
begin
  select i.r2_key into k from public.reports r join public.images i on i.id = r.image_id
  where r.id = p_report and i.status in ('posted', 'purge');
  if k is null then raise exception 'not_found'; end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'view_reported_image', p_report::text);
  return k;
end $$;

create function public.admin_resolve_report(p_report uuid, p_action text) returns void
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin(); img uuid;
begin
  if p_action not in ('keep', 'remove') then raise exception 'bad_action'; end if;
  select r.image_id into img from public.reports r where r.id = p_report and r.status = 'open';
  if img is null then raise exception 'not_found'; end if;
  -- 같은 사진의 신고를 함께 닫는다
  update public.reports set status = 'resolved', resolved_at = private.now(), resolved_by = a, action = p_action
  where image_id = img and status = 'open';
  if p_action = 'remove' then
    -- 같은 사진이 올라간 모든 룸에서 내린다
    update public.posts set deleted_at = private.now(), deleted_by = 'admin'
    where image_id = img and deleted_at is null;
  end if;
  perform private.maybe_purge_image(img);
  insert into private.admin_log (admin_id, action, target) values (a, 'resolve_report:' || p_action, p_report::text);
end $$;

create function public.admin_set_switch(p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  if p_name = 'upload_blocked' then
    update private.settings set upload_blocked = p_on, updated_at = now();
  elsif p_name = 'signup_limited' then
    update private.settings set signup_limited = p_on, updated_at = now();
  else
    raise exception 'bad_switch';
  end if;
  insert into private.admin_log (admin_id, action, target) values (a, 'switch:' || p_name || '=' || p_on, null);
end $$;

-- 사용자 정지: 보기·쓰기 모두 막고 그 사람이 만든 초대를 폐기
create function public.admin_suspend(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare a uuid := private.require_admin();
begin
  update public.profiles set suspended_at = case when p_on then private.now() end where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if p_on then
    update public.invites set revoked_at = private.now() where created_by = p_user and revoked_at is null;
    -- 정지된 방장의 룸은 다른 멤버에게 넘긴다(아무도 관리 못 하는 룸이 생기지 않게)
    perform private.hand_over_rooms(p_user, false);
  end if;
  insert into private.admin_log (admin_id, action, target) values (a, case when p_on then 'suspend' else 'unsuspend' end, p_user::text);
end $$;

-- ============================================================
-- 7. 정기 정리 (Worker 크론, 서비스 키 전용)
-- ============================================================
-- 만료 게시물·댓글·반응을 지우고, 지울 파일 목록을 돌려준다. Worker는 R2에서 지운 뒤 mark_purged를 부른다.
create function public.run_maintenance() returns table (r2_key text)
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

  return query select i.r2_key from public.images i where i.status = 'purge' order by i.purge_after limit 1000;
end $$;

create function public.mark_purged(p_keys text[]) returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  update public.images set status = 'purged', purged_at = private.now()
  where r2_key = any (p_keys) and status = 'purge';
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================
-- 8. 함수 실행 권한: 기본(누구나)을 걷고 필요한 것만
-- ============================================================
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

-- RLS 정책·기본값·표 검사가 부르는 도우미 (사용자가 직접 부를 길은 없다: private는 API에 노출 안 됨)
grant execute on function private.now(), private.record_date(timestamptz, text), private.day_start(date, text),
  private.expires_at(date, text), private.name_ok(text, int), private.is_active(uuid), private.is_member(uuid),
  private.my_room_ids(), private.my_blocked_ids(), private.visible_post_ids(), private.visible_profile_ids(),
  private.post_visible_by_id(uuid), private.post_author(uuid), private.pick_ok(uuid, date, uuid, uuid)
  to authenticated, service_role;

grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function
  public.complete_signup(text, boolean, boolean), public.update_profile(text), public.get_me(),
  public.create_room(text), public.rename_room(uuid, text),
  public.create_invite(uuid, int, int, boolean), public.revoke_invite(uuid), public.join_room(text),
  public.leave_room(uuid), public.transfer_owner(uuid, uuid), public.kick_member(uuid, uuid), public.delete_room(uuid),
  public.mark_room_seen(uuid), public.block_user(uuid), public.get_upload_state(), public.reserve_upload(uuid[], text),
  public.delete_post(uuid), public.report_post(uuid, text), public.unkick_member(uuid, uuid),
  public.admin_overview(), public.admin_report_image(uuid), public.admin_resolve_report(uuid, text),
  public.admin_set_switch(text, boolean), public.admin_suspend(uuid, boolean)
  to authenticated;
-- Worker 전용
grant execute on function public.complete_upload(uuid, int), public.can_view_image(uuid, uuid), public.delete_account(uuid),
  public.run_maintenance(), public.mark_purged(text[])
  to service_role;
