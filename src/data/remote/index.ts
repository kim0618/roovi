// 진짜 서버(Supabase + Worker)에서 데이터를 읽어 api.ts가 쓰는 데이터 묶음(가짜 데이터와 같은 모양)을 채운다.
// 화면 규칙 계산(7일·날짜 묶기·STORY 대표 사진 등)은 api.ts의 같은 코드를 그대로 쓴다.
// 보기 권한은 DB(RLS)가 이미 거른 것만 오므로 여기서 다시 판단하지 않는다.

import type { Session } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { expiresAtOf, type RecordDate } from '@/lib/day';

import type { Align, AppNotification, DevScenario, Invite, NotificationKind, Post, Report, Room, User } from '../types';
import { supabase } from './client';
import { DEV_LOGINS, WORKER_URL } from './config';
import { finishOidc, oidcReady, startOidc, type SocialProvider } from './oidc';
import { prepareAvatar, prepareCover, preparePhoto } from './photo';

// ---------- 데이터 묶음 (mock.ts와 같은 이름·모양) ----------

export const remoteDb = {
  get MOCK_NOW() {
    return Date.now();
  },
  get ME() {
    return session.userId;
  },
  users: [] as User[],
  rooms: [] as Room[],
  posts: [] as Post[],
  invites: [] as Invite[],
  notifications: [] as AppNotification[],
  reports: [] as Report[],
  blocked: [] as string[],
  seenRooms: [] as string[],
  storySaves: {} as Record<string, true>,
  scenario: { signedIn: false, uploadBlocked: false, signupLimited: false, networkError: false, dailyLimitReached: false } as DevScenario,
  usage: { r2StorageGB: 0, r2StorageLimitGB: 10, workersRequestsToday: 0, workersLimit: 100000, dbMB: 0, dbLimitMB: 500, users: 0, dau: 0, activeRooms: 0 },
  quota: { used: 0, limit: 10 },
  /** 룸별 "새 사진 N" (마지막으로 들어간 뒤 다른 사람이 올린 수) */
  unseen: {} as Record<string, number>,
  /** 가입(이름·동의)을 마쳤는지. 로그인은 했지만 프로필이 없으면 false */
  hasProfile: false,
  /** 운영자가 이용을 정지한 계정(첫 화면에 안내만 띄우고 앱은 못 쓴다) */
  suspended: false,
};

// ---------- 오류 문구 ----------

export class RemoteError extends Error {}

const MESSAGES: Record<string, string> = {
  daily_limit: '오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.',
  upload_blocked: '지금은 사진을 올릴 수 없어요',
  signup_limited: '지금은 새 가입을 잠시 받지 않고 있어요. 잠시 뒤에 다시 시도해 주세요.',
  account_deleted: '탈퇴한 계정이에요. 같은 계정으로는 다시 가입할 수 없어요.',
  rejoin_blocked: '탈퇴한 계정은 30일(이용 정지 중 탈퇴는 1년)이 지나야 다시 가입할 수 있어요.',
  under14: '만 14세 이상만 쓸 수 있어요.',
  terms_required: '약관에 동의해 주세요.',
  not_signed_in: '다시 로그인해 주세요.',
  too_many_requests: '요청이 너무 많아요. 잠시 뒤 다시 해 주세요.',
  no_profile: '가입을 마쳐 주세요.',
  suspended: '이용이 제한된 계정이에요.',
  not_member: '룸을 찾을 수 없어요.',
  not_found: '찾을 수 없어요.',
  not_owner: '방장만 할 수 있어요.',
  not_allowed: '할 수 없는 작업이에요.',
  owned_room_limit: '룸은 5개까지 만들 수 있어요.',
  joined_room_limit: '룸은 10개까지 들어갈 수 있어요.',
  room_full: '룸이 가득 찼어요. 10명까지 함께할 수 있어요.',
  owner_must_transfer: '방장을 다른 멤버에게 넘긴 뒤 나갈 수 있어요.',
  target_cannot_own: '그 멤버는 이미 방장인 룸이 5개예요.',
  invite_not_found: '초대 링크를 쓸 수 없어요.',
  invite_expired: '기간이 지난 초대 링크예요.',
  invite_used_up: '이미 다 쓴 초대 링크예요.',
  kicked: '이 룸에는 다시 들어갈 수 없어요.',
  too_many_invites: '링크를 너무 많이 만들었어요. 잠시 뒤에 다시 시도해 주세요.',
  too_many_open_invites: '사용 중인 링크가 너무 많아요. 안 쓰는 링크를 폐기해 주세요.',
  too_many_comments: '댓글을 너무 빨리 남기고 있어요. 잠시 뒤에 다시 시도해 주세요.',
  too_many_reactions: '잠시 뒤에 다시 시도해 주세요.',
  too_many_reports: '오늘은 신고를 더 할 수 없어요.',
  too_many_feedback: '의견은 하루 5번까지 보낼 수 있어요. 내일 다시 보내 주세요.',
  already_reported: '이미 신고한 사진이에요',
  own_post: '내 사진은 신고할 수 없어요.',
  message_too_long: '한 줄은 80자까지 쓸 수 있어요.',
  message_required: '글을 적어 주세요.',
  reservation_expired: '올리는 데 시간이 너무 걸렸어요. 다시 올려 주세요.',
  bad_size: '사진이 너무 커요.',
  bad_type: 'JPEG·WebP 사진만 올릴 수 있어요.',
  has_location: '위치 정보가 든 사진은 올릴 수 없어요.',
  same_user: '할 수 없는 작업이에요.',
};

function toError(e: unknown): RemoteError {
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/Failed to fetch|Network request failed|NetworkError|fetch failed/i.test(raw)) return new RemoteError('연결이 끊겼어요');
  const key = Object.keys(MESSAGES).find((k) => raw === k || raw.startsWith(`${k}:`) || raw.includes(`"${k}"`));
  // 알 수 없는 서버 오류 원문은 화면에 내보내지 않는다(내부 정보 노출 방지)
  return new RemoteError(key ? MESSAGES[key] : '잠시 뒤에 다시 시도해 주세요.');
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toError(error);
  return data as T;
}

function must<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw toError(r.error);
  return (r.data ?? []) as T;
}

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0);

// ---------- 로그인 ----------

const session = { userId: '', token: '', name: '' };

// 화면의 "로그인함"(scenario.signedIn)은 가입(이름·동의)까지 마친 상태. 로그인만 하고 가입 전이면 첫 화면에 머문다
function applySession(s: Session | null) {
  session.userId = s?.user.id ?? '';
  session.token = s?.access_token ?? '';
  // 카카오 닉네임·구글 이름(로그인 때 받은 값). 처음 이름 칸의 기본값으로만 쓴다
  const meta = (s?.user.user_metadata ?? {}) as { name?: unknown; full_name?: unknown };
  session.name = String(meta.name ?? meta.full_name ?? '').trim();
  if (!s) {
    remoteDb.hasProfile = false;
    remoteDb.suspended = false;
    remoteDb.scenario = { ...remoteDb.scenario, signedIn: false };
  }
}

let ready: Promise<void> | undefined;
/** 서버에서 새로 받은 뒤 부른다(탭의 안 읽은 알림 숫자처럼 읽기 화면 밖에서 쓰는 값을 맞춘다) */
let afterLoad: (() => void) | undefined;
export function onLoaded(fn: () => void) {
  afterLoad = fn;
}
/** 저장된 로그인 정보를 한 번 읽고, 바뀔 때마다 따라간다 */
export function initAuth(onChange: () => void): Promise<void> {
  if (!ready) {
    ready = supabase.auth
      .getSession()
      .then(({ data }) => applySession(data.session))
      .then(() => sync(true))
      .catch(() => {
        // 저장된 로그인은 있는데 켤 때 서버에 못 닿았으면(지하철 등) 로그인한 채로 둔다. 화면은 "연결이 끊겼어요"와 다시 시도를 보여 주고,
        // 다시 닿으면 load()가 가입·정지 상태를 바로잡는다(12/18 사용자 "로그아웃할 때까지 로그인 유지")
        if (session.userId) {
          remoteDb.hasProfile = true;
          remoteDb.scenario = { ...remoteDb.scenario, signedIn: true };
        }
      });
    supabase.auth.onAuthStateChange((_event, s) => {
      const before = session.userId;
      applySession(s);
      if (before !== session.userId) invalidate();
      onChange();
    });
  }
  return ready;
}

/**
 * 로그인. 지금은 개발 전용 시험 계정만(카카오·Google은 기능이 다 된 뒤 마지막에 붙인다, 03-phase0 A-1).
 * asNew: 새로 가입하는 흐름인지(가입이 막혀 있으면 여기서 알려 준다)
 */
export async function signIn(asNew: boolean, which = 0): Promise<void> {
  const logins = DEV_LOGINS.split(',').map((x) => x.trim()).filter(Boolean);
  const pick = logins[which] ?? logins[0];
  if (!pick) throw new RemoteError('소셜 로그인은 아직 준비 중이에요.');
  const [email, password] = [pick.slice(0, pick.indexOf(':')), pick.slice(pick.indexOf(':') + 1)];
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw toError(error);
  applySession(data.session);
  invalidate();
  await sync(true);
  void asNew;
}

export type { SocialProvider } from './oidc';
/** 소셜 로그인(웹): 카카오·구글 화면으로 넘어갔다가 /auth/callback으로 돌아온다(oidc.ts). 앱(네이티브)은 앱 출시 때 붙인다 */
export async function signInSocial(provider: SocialProvider, next: string): Promise<void> {
  if (Platform.OS !== 'web') throw new RemoteError('앱 로그인은 준비 중이에요.');
  if (!oidcReady(provider)) throw new RemoteError('이 로그인은 준비 중이에요.');
  await startOidc(provider, next);
}

/** /auth/callback: 돌아온 값으로 세션을 만든다. 갈 곳(next)을 돌려준다, 진행 중인 로그인이 없으면 null */
export async function finishSocialSignIn(): Promise<string | null> {
  if (Platform.OS !== 'web') return null;
  const next = await finishOidc();
  if (next === null) return null;
  const { data } = await supabase.auth.getSession();
  applySession(data.session);
  invalidate();
  return next;
}

/** 로그인 회사가 준 이름(처음 프로필 이름 칸의 기본값) */
export const providerName = () => session.name;

export async function signOut() {
  // 이 기기에서 먼저 로그아웃 상태로: 서버 로그아웃이 끝나기 전에 첫 화면이 옛 로그인으로 데이터를 받다 401이 나던 것(12/22 전체 시험)
  applySession(null);
  invalidate();
  await supabase.auth.signOut();
}

/** 처음 가입(이름 + 14세·약관 확인). 확인 화면을 다 통과한 뒤에만 부른다 */
export async function completeSignup(name: string) {
  await rpc('complete_signup', { p_name: name, p_over14: true, p_agree: true });
  // 다음 동기화를 기다리지 않고 바로 가입한 사람으로 본다(가입 직후 룸 목록이 로그인 검사에 걸려 첫 화면으로 튕기지 않게)
  remoteDb.hasProfile = true;
  remoteDb.scenario = { ...remoteDb.scenario, signedIn: true };
  invalidate();
}

export async function updateProfile(name: string) {
  if (!remoteDb.hasProfile) return completeSignup(name);
  await rpc('update_profile', { p_name: name });
  invalidate();
}

/** 프로필 사진 바꾸기(uri) · 지우기(null): 파일은 Worker가 검사해 받고 DB에 적는다 */
export async function setAvatar(uri: string | null) {
  if (uri) {
    let body: Blob;
    try {
      body = await prepareAvatar(uri);
    } catch {
      throw toError('bad_size');
    }
    await worker('/avatar', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body });
  } else await worker('/avatar', { method: 'DELETE' });
  invalidate();
}

/** 룸 대표 사진 바꾸기(uri) · 지우기(null): 방장만(DB가 확인) */
export async function setRoomCover(roomId: string, uri: string | null) {
  const q = `?room=${encodeURIComponent(roomId)}`;
  if (uri) {
    let body: Blob;
    try {
      body = await prepareCover(uri);
    } catch {
      throw toError('bad_size');
    }
    await worker(`/cover${q}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body });
  } else await worker(`/cover${q}`, { method: 'DELETE' });
  invalidate();
}

// ---------- 알림 설정·웹 푸시 구독 (12/18) ----------

export type NotifyPrefs = { new_post: boolean; reaction: boolean; expiring: boolean };
export const getNotifyPrefs = () => rpc<NotifyPrefs>('get_notify_prefs');
export const setNotifyPrefs = (p: NotifyPrefs) => rpc<void>('set_notify_prefs', { p_new_post: p.new_post, p_reaction: p.reaction, p_expiring: p.expiring });
// 룸마다 알림 끄기(12/26, 마이그레이션 20261226040000)
export const getMutedRooms = async () => ((await rpc<string[]>('get_muted_rooms')) ?? []).map(String);
export const setRoomMuted = (roomId: string, on: boolean) => rpc<void>('set_room_muted', { p_room: roomId, p_on: on });
export const pushSubscribe = (endpoint: string, p256dh: string, auth: string) => rpc<void>('push_subscribe', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth });
export const pushUnsubscribe = (endpoint: string) => rpc<void>('push_unsubscribe', { p_endpoint: endpoint });

// ---------- 사진 주소 (Worker가 서명한 주소, 볼 때마다 Worker가 권한을 다시 확인) ----------

const signed = new Map<string, { url: string; exp: number }>();

async function worker(path: string, init: RequestInit = {}) {
  if (!session.token) throw new RemoteError('다시 로그인해 주세요.');
  let res: Response;
  try {
    res = await fetch(`${WORKER_URL}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${session.token}` } });
  } catch {
    throw new RemoteError('연결이 끊겼어요');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw toError(body.error ?? `http_${res.status}`);
  }
  return res;
}

/** 아직 서명 안 된(또는 곧 끝나는) 사진 주소를 한 번에 받아 둔다. 프로필 사진은 사진 판(v)이 바뀌어도 새로 받는다 */
async function signPhotos(postIds: string[], users: { id: string; v: string }[] = [], rooms: { id: string; v: string }[] = []) {
  const soon = Date.now() + 60 * 60 * 1000;
  const need = postIds.filter((id) => (signed.get(id)?.exp ?? 0) < soon);
  const needUsers = users.filter((u) => {
    const s = avatarSigned.get(u.id);
    return !s || s.v !== u.v || s.exp < soon;
  });
  const needRooms = rooms.filter((r) => {
    const s = coverSigned.get(r.id);
    return !s || s.v !== r.v || s.exp < soon;
  });
  for (let i = 0; i < Math.max(need.length, needUsers.length, needRooms.length); i += 500) {
    const res = await worker('/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ posts: need.slice(i, i + 500), users: needUsers.slice(i, i + 500), rooms: needRooms.slice(i, i + 500) }),
    });
    const out = (await res.json()) as { exp: number; urls: Record<string, string>; avatars?: Record<string, string>; covers?: Record<string, string> };
    for (const [id, url] of Object.entries(out.urls)) signed.set(id, { url, exp: out.exp * 1000 });
    for (const [id, url] of Object.entries(out.avatars ?? {})) avatarSigned.set(id, { url, exp: out.exp * 1000, v: needUsers.find((u) => u.id === id)?.v ?? '' });
    for (const [id, url] of Object.entries(out.covers ?? {})) coverSigned.set(id, { url, exp: out.exp * 1000, v: needRooms.find((r) => r.id === id)?.v ?? '' });
  }
}

export const photoOf = (postId: string) => signed.get(postId)?.url ?? '';

const avatarSigned = new Map<string, { url: string; exp: number; v: string }>();
const coverSigned = new Map<string, { url: string; exp: number; v: string }>();
/** 프로필 사진 경로(avatars/<사용자>/<판>.jpg)에서 판만 */
const avatarVersion = (key: unknown) => (typeof key === 'string' ? (/\/([0-9a-f]{32})\.jpg$/.exec(key)?.[1] ?? '') : '');

// ---------- 한 번에 읽기 ----------

type Row = Record<string, unknown>;
let loadedAt = 0;
let loading: Promise<void> | undefined;
/** 반응·댓글 하트를 누른 횟수, 그리고 지금 받기를 시작할 때의 값 */
let tapSeq = 0;
let loadSeq = 0;
// 로그인한 뒤 룸·사진을 한 번이라도 다 받았는지(invalidate와 달리 다시 받는 동안에도 true). 다른 계정으로 바뀌면 다시 false
let loadedFor = '';
/** 이 계정 자료를 한 번이라도 다 받았는지. 받기 전엔 룸이 비어 있어 "룸 없음"으로 잘못 판단하지 않게(12/24) */
export const firstLoadDone = () => !!session.userId && loadedFor === session.userId;

/** 마지막으로 서버에서 받은 지 얼마나 됐는지(ms). 앱이 다시 앞으로 나왔을 때 새로 받을지 정한다 */
export const loadedAge = () => Date.now() - loadedAt;
export const signedInId = () => session.userId;

/** 다음 읽기 때 서버에서 다시 받게 한다 (쓰기 뒤에 부른다) */
export function invalidate() {
  loadedAt = 0;
}

/** 화면이 읽기 전에 부른다. 방금 읽었으면(1.5초 안) 그대로 쓴다 */
export async function sync(force = false): Promise<void> {
  if (!session.userId) {
    remoteDb.hasProfile = false;
    return;
  }
  if (!force && Date.now() - loadedAt < 1500) return;
  // 반응을 서버에 맞추는 중엔 다시 받지 않는다(받은 옛 상태가 방금 누른 화면을 덮어 깜빡이지 않게)
  if (!force && (reactJobs.size || likeJobs.size)) return;
  // 받는 도중에 하트·반응을 눌렀으면 그 받기는 옛 상태라, 끝난 뒤 한 번 더 받는다(12/28 "하트 누르고 뒤로 가면 반영 안 됨")
  if (loading) return tapSeq !== loadSeq ? loading.then(() => sync()) : loading;
  loadSeq = tapSeq;
  loading = load().finally(() => (loading = undefined));
  return loading;
}

/** 서버가 한 번에 주는 행 수(Supabase 기본 1000)에 잘리지 않게 끝까지 나눠 받는다. 정렬이 고정돼야 겹치거나 빠지지 않는다 */
const PAGE = 1000;
// 12/26에 생긴 칸: 글 정렬(posts.text_align, 마이그레이션 20261226010000), 댓글 고친 시각(comments.edited_at, 20261226020000), 답글(comments.parent_id, 20261226050000).
// 개발 서버가 운영 DB를 같이 써서, 그 마이그레이션 전 DB면 칸이 없다: 처음 받을 때 칸이 없다는 오류(42703)가 나면
// 두 칸 없이 받고, 올리기·고치기에도 정렬을 보내지 않는다(옛 함수 그대로). 두 마이그레이션은 같이 입힌다
let alignCol = true;
const ALIGNS: Align[] = ['left', 'center', 'right'];
const alignNo = (a?: Align) => (a && alignCol ? { p_align: ALIGNS.indexOf(a) } : {});
const postCols = () =>
  `id,room_id,author_id,message,created_at,record_date,expires_at,story_pick,has_photo,paper${alignCol ? ',text_align' : ''},reactions(user_id,emoji,created_at),comments(id,author_id,body,created_at${alignCol ? ',edited_at,parent_id,comment_likes(user_id)' : ''})`;
async function loadPosts() {
  const q = () =>
    allRows((from, to) =>
      supabase
        .from('posts')
        .select(postCols())
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>,
    );
  let r = await q();
  if (r.error && alignCol && (r.error as { code?: string }).code === '42703') {
    alignCol = false;
    r = await q();
  }
  return r;
}

async function allRows(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const rows: Row[] = [];
  // 받는 사이 새 행이 앞에 끼면 다음 쪽에 같은 행이 또 온다: id가 있으면 한 번만
  const seen = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const r = await page(from, from + PAGE - 1);
    if (r.error) return { data: null, error: r.error };
    for (const row of r.data ?? []) {
      const id = row.id == null ? null : String(row.id);
      if (id !== null && seen.has(id)) continue;
      if (id !== null) seen.add(id);
      rows.push(row);
    }
    if ((r.data?.length ?? 0) < PAGE) return { data: rows, error: null };
  }
}

async function load() {
  const me = await rpc<{ id: string; name: string; color: string; photo_key: string | null; suspended: boolean; is_admin: boolean } | null>('get_me');
  remoteDb.hasProfile = !!me;
  remoteDb.suspended = !!me?.suspended;
  remoteDb.scenario = { ...remoteDb.scenario, signedIn: !!me && !me.suspended };
  if (!me || me.suspended) {
    loadedAt = Date.now();
    return;
  }
  const [rooms, posts, profiles, notes, blocks, saves, reads, reports, upload] = await Promise.all([
    supabase.from('rooms').select('id,name,cover_color,cover_key,owner_id,created_at,room_members(user_id,joined_at,include_join_day,visible_from)'),
    // 보이는 7일치(RLS가 거름). 반응·댓글도 차단한 사람 것은 RLS가 뺀다
    loadPosts(),
    supabase.from('profiles').select('id,name,color,photo_key'),
    supabase.from('notifications').select('id,kind,room_id,post_id,actor_id,record_date,created_at,read_at,comment_id').order('created_at', { ascending: false }).limit(200),
    supabase.from('blocks').select('blocked_id'),
    supabase.from('story_saves').select('room_id,record_date'),
    supabase.from('room_reads').select('room_id,seen_at'),
    supabase.from('reports').select('id,post_id,reason,created_at,status'),
    rpc<{ used: number; limit: number; blocked: boolean }>('get_upload_state'),
  ]).catch((e: unknown) => {
    throw toError(e);
  });

  const roomRows = must(rooms as { data: Row[] | null; error: unknown });
  const postRows = must(posts as { data: Row[] | null; error: unknown });
  const avatarUsers = must(profiles as { data: Row[] | null; error: unknown })
    .map((p) => ({ id: String(p.id), v: avatarVersion(p.photo_key) }))
    .filter((u) => u.v);
  const coverRooms = roomRows.map((r) => ({ id: String(r.id), v: avatarVersion(r.cover_key) })).filter((r) => r.v);
  await signPhotos(
    // 글만 올린 것은 받을 사진이 없다(12/24)
    postRows.filter((p) => p.has_photo !== false).map((p) => String(p.id)),
    avatarUsers,
    coverRooms,
  );
  remoteDb.rooms = roomRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    ...(avatarVersion(r.cover_key) && coverSigned.get(String(r.id)) ? { cover: coverSigned.get(String(r.id))!.url } : {}),
    coverColor: String(r.cover_color),
    ownerId: String(r.owner_id),
    createdAt: ms(r.created_at as string),
    members: ((r.room_members as Row[]) ?? []).map((m) => ({ userId: String(m.user_id), joinedAt: ms(m.joined_at as string), includeJoinDay: !!m.include_join_day, visibleFrom: ms(m.visible_from as string) })),
  }));
  remoteDb.users = must(profiles as { data: Row[] | null; error: unknown }).map((p) => {
    const a = avatarVersion(p.photo_key) ? avatarSigned.get(String(p.id)) : undefined;
    return { id: String(p.id), name: String(p.name), color: String(p.color), ...(a ? { photo: a.url } : {}) };
  });
  remoteDb.posts = postRows.map((p) => {
    const byEmoji = new Map<string, string[]>();
    for (const r of (p.reactions as Row[]) ?? []) byEmoji.set(String(r.emoji), [...(byEmoji.get(String(r.emoji)) ?? []), String(r.user_id)]);
    return {
      id: String(p.id),
      roomId: String(p.room_id),
      authorId: String(p.author_id),
      photo: photoOf(String(p.id)),
      message: String(p.message ?? ''),
      createdAt: ms(p.created_at as string),
      storyPick: !!p.story_pick,
      ...(p.has_photo === false ? { textOnly: true, paper: Number(p.paper ?? 0) } : {}),
      ...(p.text_align != null ? { align: ALIGNS[Number(p.text_align)] } : {}),
      reactions: [...byEmoji].map(([emoji, userIds]) => ({ emoji, userIds })),
      comments: ((p.comments as Row[]) ?? [])
        .map((c) => ({ id: String(c.id), authorId: String(c.author_id), text: String(c.body), createdAt: ms(c.created_at as string), ...(c.edited_at ? { edited: true } : {}), ...(c.parent_id ? { parentId: String(c.parent_id) } : {}), likes: ((c.comment_likes as Row[]) ?? []).map((l) => String(l.user_id)) }))
        .sort((a, b) => a.createdAt - b.createdAt),
    };
  });
  // 받는 동안 누른 것: 받은 옛 상태 위에 지금 원하는 상태를 다시 얹고, 다음 읽기 때 서버에서 새로 받게 한다
  const tapped = tapSeq !== loadSeq;
  if (tapped) {
    for (const [postId, want] of reactWant) {
      const post = remoteDb.posts.find((x) => x.id === postId);
      if (post) for (const [e, v] of want) setMine(post, e, v);
    }
    for (const [commentId, on] of likeWant) {
      const c = remoteDb.posts.flatMap((x) => x.comments).find((x) => x.id === commentId);
      if (c) c.likes = on ? [...new Set([...(c.likes ?? []), session.userId])] : (c.likes ?? []).filter((u) => u !== session.userId);
    }
  }
  remoteDb.blocked = must(blocks as { data: Row[] | null; error: unknown }).map((b) => String(b.blocked_id));
  remoteDb.storySaves = Object.fromEntries(must(saves as { data: Row[] | null; error: unknown }).map((x) => [`${x.room_id}:${x.record_date}`, true as const]));
  remoteDb.reports = must(reports as { data: Row[] | null; error: unknown }).map((r) => ({
    id: String(r.id),
    postId: String(r.post_id ?? ''),
    reporterId: session.userId,
    reason: String(r.reason),
    createdAt: ms(r.created_at as string),
    status: r.status === 'open' ? ('open' as const) : ('resolved' as const),
  }));
  // 새 사진 N: 마지막으로 들어간 뒤 다른 사람이 올린 사진
  const seen = new Map(must(reads as { data: Row[] | null; error: unknown }).map((x) => [String(x.room_id), ms(x.seen_at as string)]));
  remoteDb.unseen = Object.fromEntries(
    remoteDb.rooms.map((r) => [r.id, remoteDb.posts.filter((p) => p.roomId === r.id && p.authorId !== session.userId && p.createdAt > (seen.get(r.id) ?? 0)).length]),
  );
  remoteDb.seenRooms = remoteDb.rooms.filter((r) => !remoteDb.unseen[r.id]).map((r) => r.id);
  remoteDb.notifications = must(notes as { data: Row[] | null; error: unknown }).map(noteOf);
  remoteDb.quota = { used: upload.used, limit: upload.limit };
  remoteDb.scenario = { ...remoteDb.scenario, uploadBlocked: upload.blocked };
  loadedAt = tapped ? 0 : Date.now();
  loadedFor = session.userId;
  afterLoad?.();
}

/** 알림 문구는 화면에서 만든다(서버에는 종류·대상만 있다) */
function noteOf(n: Row): AppNotification {
  const kind = String(n.kind) as NotificationKind;
  const roomId = String(n.room_id);
  const postId = n.post_id ? String(n.post_id) : undefined;
  const actorId = n.actor_id ? String(n.actor_id) : undefined;
  const actor = remoteDb.users.find((u) => u.id === actorId)?.name ?? '누군가';
  const room = remoteDb.rooms.find((r) => r.id === roomId)?.name ?? '';
  const date = n.record_date ? (String(n.record_date) as RecordDate) : undefined;
  const post = remoteDb.posts.find((p) => p.id === postId);
  let text = '';
  if (kind === 'new_post') text = post?.textOnly ? `${actor}님이 ${room}에 글을 남겼어요` : `${actor}님이 ${room}에 사진을 올렸어요`;
  else if (kind === 'reaction') {
    const emoji = post?.reactions.find((r) => r.userIds.includes(actorId ?? ''))?.emoji;
    const mine = post?.textOnly ? '내 글에' : '내 사진에';
    text = emoji ? `${actor}님이 ${mine} ${emoji}를 남겼어요` : `${actor}님이 ${mine} 반응을 남겼어요`;
  } else if (kind === 'comment') {
    const last = [...(post?.comments ?? [])].reverse().find((c) => c.authorId === actorId);
    text = last ? `${actor}님이 댓글을 남겼어요: ${last.text}` : `${actor}님이 댓글을 남겼어요`;
  } else if (kind === 'comment_like') {
    const c = post?.comments.find((x) => x.id === String(n.comment_id ?? ''));
    text = c ? `${actor}님이 내 댓글을 좋아해요: ${c.text}` : `${actor}님이 내 댓글을 좋아해요`;
  } else if (kind === 'joined') text = actorId === session.userId ? `${room}에 들어왔어요` : `${actor}님이 ${room}에 들어왔어요`;
  else if (kind === 'expiring' && date) {
    // 문구는 볼 때 기준(12/24: 전날 받은 알림이 다음 날에도 "내일 사라져요"로 남아 있었음). 지났으면 "사라졌어요", 자정이 지났으면 "오늘"
    const exp = expiresAtOf(date);
    const kstDay = (t: number) => Math.floor((t + 9 * 3600e3) / 86400e3);
    const when = Date.now() >= exp ? '' : kstDay(Date.now()) === kstDay(exp) ? '오늘 ' : '내일 ';
    text = `${room} ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} 사진이 ${when ? `${when}새벽 4시에 사라져요` : '사라졌어요'}`;
  }
  return { id: String(n.id), kind, roomId, postId, actorId, date, text, createdAt: ms(n.created_at as string), read: !!n.read_at };
}

// ---------- 쓰기 ----------

/**
 * 반응: 누르는 순간 화면을 바꾸고(기다리지 않음), 서버에는 사진마다 한 줄로 "마지막으로 원한 상태"만 맞춘다.
 * 빠르게 여러 번 눌러도 요청이 겹치지 않는다(12/22 여러 명 시험: 이모지 5번 연타 → 409 오류·최종 상태 틀림).
 * 하트는 따로, 이모지는 한 사람이 하나: 다른 이모지를 켜면 내 예전 이모지는 끈다(DB 트리거와 같은 규칙)
 */
const reactWant = new Map<string, Map<string, boolean>>(); // 사진 → 이모지 → 원하는 상태
const reactSent = new Map<string, Map<string, boolean>>(); // 사진 → 이모지 → 서버에 있는 상태
const reactJobs = new Map<string, Promise<void>>();

function setMine(post: Post, emoji: string, on: boolean) {
  const me = session.userId;
  let r = post.reactions.find((x) => x.emoji === emoji);
  if (!r) {
    r = { emoji, userIds: [] };
    post.reactions = [...post.reactions, r];
  }
  r.userIds = on ? (r.userIds.includes(me) ? r.userIds : [...r.userIds, me]) : r.userIds.filter((u) => u !== me);
  post.reactions = post.reactions.filter((x) => x.userIds.length > 0);
}

export function toggleReaction(postId: string, emoji: string): Promise<void> {
  const post = remoteDb.posts.find((p) => p.id === postId);
  if (!post || !session.userId) return Promise.resolve();
  const want = reactWant.get(postId) ?? new Map<string, boolean>();
  const sent = reactSent.get(postId) ?? new Map<string, boolean>();
  reactWant.set(postId, want);
  reactSent.set(postId, sent);
  const mineOf = (e: string) => !!post.reactions.find((r) => r.emoji === e)?.userIds.includes(session.userId);
  // 서버 상태를 처음 알게 되는 이모지는 지금 화면 상태가 곧 서버 상태
  for (const r of post.reactions) if (!sent.has(r.emoji) && mineOf(r.emoji)) sent.set(r.emoji, true);
  if (!sent.has(emoji)) sent.set(emoji, false);
  // 12/26 이모지는 여러 개 같이(전엔 하나만, 다른 것을 누르면 바꿔 끼움): 누른 것만 켜고 끈다
  const on = !mineOf(emoji);
  tapSeq += 1;
  setMine(post, emoji, on);
  want.set(emoji, on);
  loadedAt = Date.now();
  const running = reactJobs.get(postId);
  if (running) return running;
  const job = (async () => {
    try {
      for (;;) {
        const diff = [...want].filter(([e, v]) => sent.get(e) !== v);
        if (!diff.length) break;
        // 끄기를 먼저 보낸다(마이그레이션 20261226030000 전 DB의 "이모지 하나" 규칙에 걸리지 않게)
        const [e, v] = diff.find(([, x]) => !x) ?? diff[0];
        const r = v
          ? await supabase.from('reactions').insert({ post_id: postId, emoji: e })
          : await supabase.from('reactions').delete().eq('post_id', postId).eq('user_id', session.userId).eq('emoji', e);
        // 이미 있음(23505)은 원한 상태가 이미 서버에 있다는 뜻
        if (r.error && !(v && (r.error as { code?: string }).code === '23505')) throw toError(r.error);
        sent.set(e, v);
      }
      loadedAt = Date.now();
    } catch (err) {
      // 실패하면 서버 상태로 다시 받아 화면을 바로잡는다
      invalidate();
      throw err;
    } finally {
      // 다 맞췄으면 기억을 비운다(다음에 누를 땐 그때 받은 화면 상태가 곧 서버 상태)
      reactJobs.delete(postId);
      reactWant.delete(postId);
      reactSent.delete(postId);
    }
  })();
  reactJobs.set(postId, job);
  return job;
}

/**
 * 댓글 하트(12/28): 반응과 같은 방식. 누르는 순간 화면을 바꾸고, 서버에는 댓글마다 한 줄로 마지막으로 원한 상태만 맞춘다
 */
const likeWant = new Map<string, boolean>();
const likeJobs = new Map<string, Promise<void>>();
export function toggleCommentLike(commentId: string): Promise<void> {
  const c = remoteDb.posts.flatMap((p) => p.comments).find((x) => x.id === commentId);
  const me = session.userId;
  if (!c || !me) return Promise.resolve();
  const on = !(c.likes ?? []).includes(me);
  tapSeq += 1;
  c.likes = on ? [...(c.likes ?? []), me] : (c.likes ?? []).filter((u) => u !== me);
  likeWant.set(commentId, on);
  loadedAt = Date.now();
  const running = likeJobs.get(commentId);
  if (running) return running;
  const job = (async () => {
    // 처음 누르기 전 서버 상태는 누르기 전 화면 상태
    let sent = !on;
    try {
      for (;;) {
        const want = likeWant.get(commentId)!;
        if (want === sent) break;
        const r = want
          ? await supabase.from('comment_likes').insert({ comment_id: commentId })
          : await supabase.from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', me);
        if (r.error && !(want && (r.error as { code?: string }).code === '23505')) throw toError(r.error);
        sent = want;
      }
      loadedAt = Date.now();
    } catch (err) {
      invalidate();
      throw err;
    } finally {
      likeJobs.delete(commentId);
      likeWant.delete(commentId);
    }
  })();
  likeJobs.set(commentId, job);
  return job;
}

export async function addComment(postId: string, text: string, parentId?: string) {
  // 답글(12/26): DB가 답글의 답글을 원댓글로 바꿔 넣으므로 돌려받은 parent_id를 쓴다. 칸이 없는 옛 DB면 그냥 댓글로
  const reply = parentId && alignCol ? { parent_id: parentId } : {};
  const row = must(await supabase.from('comments').insert({ post_id: postId, body: text, ...reply }).select(parentId && alignCol ? 'id,created_at,parent_id' : 'id,created_at').single()) as unknown as Row;
  // 전체를 다시 받으면 느린 연결에서 몇 초 걸려 보낸 댓글이 늦게 뜬다(12/21 운영 시험): 받은 행을 바로 붙이고 지금 읽은 것으로 친다
  const post = remoteDb.posts.find((x) => x.id === postId);
  if (post && session.userId) {
    post.comments = [...post.comments, { id: String(row.id), authorId: session.userId, text, createdAt: ms(row.created_at as string), ...(row.parent_id ? { parentId: String(row.parent_id) } : {}) }];
    loadedAt = Date.now();
  } else invalidate();
}

/** 댓글 지우기: 화면에서 먼저 빼고(서버 응답 동안 지운 댓글이 남아 있던 것, 12/23) 서버에 보낸다. 실패하면 다시 받아 되돌린다 */
export function deleteComment(commentId: string): Promise<void> {
  const post = remoteDb.posts.find((p) => p.comments.some((c) => c.id === commentId));
  if (post) {
    // 원댓글을 지우면 답글도 같이 지워진다(DB on delete cascade)
    post.comments = post.comments.filter((c) => c.id !== commentId && c.parentId !== commentId);
    loadedAt = Date.now();
  }
  return (async () => {
    try {
      must(await supabase.from('comments').delete().eq('id', commentId));
      loadedAt = Date.now();
    } catch (e) {
      invalidate();
      throw e;
    }
  })();
}

/** 내 댓글 고치기(12/26): 고친 값을 바로 반영(다시 받기 없이) */
export async function editComment(commentId: string, text: string) {
  const body = text.trim();
  await rpc('edit_comment', { p_comment: commentId, p_body: body });
  const c = remoteDb.posts.flatMap((p) => p.comments).find((x) => x.id === commentId);
  if (c && c.text !== body) {
    c.text = body;
    c.edited = true;
  }
  loadedAt = Date.now();
}

/** 내 사진 한 줄 고치기: 고친 값을 바로 반영(다시 받기 없이) */
export async function editPost(postId: string, message: string, align?: Align) {
  await rpc('edit_post', { p_post: postId, p_message: message, ...alignNo(align) });
  const post = remoteDb.posts.find((x) => x.id === postId);
  if (post) {
    post.message = message.trim();
    if (align && alignCol) post.align = align;
    loadedAt = Date.now();
  } else invalidate();
}

export async function deletePost(postId: string) {
  await rpc('delete_post', { p_post: postId });
  invalidate();
}

export async function reportPost(postId: string, reason: string) {
  const roomId = remoteDb.posts.find((p) => p.id === postId)?.roomId;
  await rpc('report_post', { p_post: postId, p_reason: reason });
  invalidate();
  return roomId;
}

export async function sendFeedback(body: string) {
  await rpc('send_feedback', { p_body: body });
}

export async function blockUser(userId: string) {
  await rpc('block_user', { p_user: userId });
  invalidate();
}

export async function unblockUser(userId: string) {
  must(await supabase.from('blocks').delete().eq('blocker_id', session.userId).eq('blocked_id', userId));
  invalidate();
}

export async function markStorySaved(roomId: string, date: RecordDate) {
  // 이미 저장 표시가 있으면 그대로 둔다(ON CONFLICT DO NOTHING: 409를 내지 않아 브라우저 오류 기록에도 안 남는다)
  const r = await supabase
    .from('story_saves')
    .upsert({ room_id: roomId, record_date: date }, { onConflict: 'user_id,room_id,record_date', ignoreDuplicates: true });
  if (r.error && (r.error as { code?: string }).code !== '23505') throw toError(r.error);
  invalidate();
}

export async function setStoryPost(postId: string) {
  await rpc('set_story_post', { p_post: postId });
  invalidate();
}

export async function markRoomSeen(roomId: string) {
  // 로그인 없이 룸 주소로 들어오면 첫 화면으로 넘어가기 전에 한 번 불린다. 로그인 정보가 없으면 보내지 않는다
  if (!(await supabase.auth.getSession()).data.session) return;
  await rpc('mark_room_seen', { p_room: roomId });
  invalidate();
}

export async function getUploadState() {
  const s = await rpc<{ used: number; limit: number; blocked: boolean }>('get_upload_state');
  remoteDb.quota = { used: s.used, limit: s.limit };
  remoteDb.scenario = { ...remoteDb.scenario, uploadBlocked: s.blocked };
  return s;
}

/**
 * 올리기: ① 자리 잡기(하루 장수·룸 권한, DB) → ② 사진을 다시 저장해 위치 정보를 빼고 300KB 아래로(기기)
 * → ③ Worker로 파일 전송(Worker가 크기·형식·위치 정보를 다시 확인하고 게시물을 만든다)
 */
export async function uploadPost(photo: string, roomIds: string[], message: string, align?: Align) {
  const file = await preparePhoto(photo);
  const rows = await rpc<{ image_id: string; r2_key: string }[]>('reserve_upload', { p_rooms: roomIds, p_message: message, ...alignNo(align) });
  const imageId = rows[0]?.image_id;
  if (!imageId) throw new RemoteError('잠시 뒤에 다시 시도해 주세요.');
  const res = await worker(`/upload?image=${encodeURIComponent(imageId)}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file.body });
  const postIds = ((await res.json().catch(() => ({}))) as { posts?: string[] }).posts ?? [];
  // 올린 사진을 바로 보여 준다: 전체 다시 받기(느린 폰에서 3~5초, 그동안 빈 룸이 보여 실패한 줄 앎, 12/22 에뮬레이터 시험)를
  // 기다리지 않고 방금 만든 사진 행만 받아 붙인다. 사진은 기기의 원본 미리보기로 먼저 보이고 다음 다시 받기 때 서버 주소로 바뀐다
  // (사진 표의 image_id 칸은 앱이 못 읽으므로 Worker가 돌려준 게시물 번호로 받는다)
  const made = postIds.length ? await supabase.from('posts').select('id,room_id,author_id,message,created_at').in('id', postIds) : null;
  if (!made || made.error || !made.data?.length) {
    invalidate();
    return;
  }
  const fresh: Post[] = (made.data as Row[]).map((p) => ({
    id: String(p.id),
    roomId: String(p.room_id),
    authorId: String(p.author_id),
    photo,
    message: String(p.message ?? ''),
    ...(align && alignCol ? { align } : {}),
    createdAt: ms(p.created_at as string),
    reactions: [],
    comments: [],
  }));
  const ids = new Set(fresh.map((p) => p.id));
  remoteDb.posts = [...fresh, ...remoteDb.posts.filter((p) => !ids.has(p.id))];
  loadedAt = Date.now();
}

/** 글만 올리기(12/24): 사진 예약·Worker 없이 DB 함수 하나로 바로 게시. 만든 행을 받아 바로 보여 준다(uploadPost와 같은 이유) */
export async function createTextPost(roomIds: string[], message: string, paper: number, align?: Align) {
  const ids = (await rpc<string[] | { create_text_post: string }[]>('create_text_post', { p_rooms: roomIds, p_message: message, p_paper: paper, ...alignNo(align) })) ?? [];
  const postIds = ids.map((x) => (typeof x === 'string' ? x : x.create_text_post));
  const made = postIds.length ? await supabase.from('posts').select('id,room_id,author_id,message,created_at').in('id', postIds) : null;
  if (!made || made.error || !made.data?.length) {
    invalidate();
    return;
  }
  const fresh: Post[] = (made.data as Row[]).map((p) => ({
    id: String(p.id),
    roomId: String(p.room_id),
    authorId: String(p.author_id),
    photo: '',
    textOnly: true,
    paper,
    ...(align && alignCol ? { align } : {}),
    message: String(p.message ?? ''),
    createdAt: ms(p.created_at as string),
    reactions: [],
    comments: [],
  }));
  const set = new Set(fresh.map((p) => p.id));
  remoteDb.posts = [...fresh, ...remoteDb.posts.filter((p) => !set.has(p.id))];
  remoteDb.quota = { ...remoteDb.quota, used: remoteDb.quota.used + 1 };
  loadedAt = Date.now();
}

export async function createRoom(name: string): Promise<string> {
  const id = await rpc<string>('create_room', { p_name: name });
  invalidate();
  return id;
}

export async function renameRoom(roomId: string, name: string) {
  await rpc('rename_room', { p_room: roomId, p_name: name });
  invalidate();
}

export async function transferOwner(roomId: string, userId: string) {
  await rpc('transfer_owner', { p_room: roomId, p_user: userId });
  invalidate();
}

export async function kickMember(roomId: string, userId: string) {
  await rpc('kick_member', { p_room: roomId, p_user: userId });
  invalidate();
}

export async function leaveRoom(roomId: string) {
  await rpc('leave_room', { p_room: roomId });
  invalidate();
}

export async function deleteRoom(roomId: string) {
  await rpc('delete_room', { p_room: roomId });
  invalidate();
}

export async function markRead(id: string) {
  must(await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null));
  invalidate();
}

/** 여러 알림을 한 번에 읽음으로 (사진·룸을 직접 열었을 때, 12/26) */
export async function markReadMany(ids: string[]) {
  if (!ids.length) return;
  must(await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids).is('read_at', null));
  invalidate();
}

export async function markAllRead() {
  must(await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', session.userId).is('read_at', null));
  invalidate();
}

// ---------- 초대 ----------
// 링크 원문은 만들 때 한 번만 받는다(DB에는 해시만). 그래서 이 기기에서 만든 것만 기억해 두고 복사할 수 있다(09-db "정한 것")

const RAW_KEY = 'roovi.invites';
const raw = new Map<string, string>();
let rawLoaded = false;
async function rawStore() {
  if (rawLoaded) return;
  rawLoaded = true;
  try {
    const s = Platform.OS === 'web' ? globalThis.localStorage?.getItem(RAW_KEY) : null;
    for (const [id, t] of Object.entries(JSON.parse(s ?? '{}') as Record<string, string>)) raw.set(id, t);
  } catch {
    // 못 읽으면 이 기기에서 만든 링크도 새로 만들어야 할 뿐
  }
}
function rawSave() {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(RAW_KEY, JSON.stringify(Object.fromEntries(raw)));
}

/** 화면의 Invite.token: 원문을 알면 원문, 모르면 'id:' + 초대 ID(복사 불가, 폐기만) */
const tokenOf = (id: string) => raw.get(id) ?? `id:${id}`;

export async function getInvites(roomId: string): Promise<Invite[]> {
  await rawStore();
  const rows = must(
    await supabase.from('invites').select('id,room_id,created_by,created_at,expires_at,max_uses,uses,include_today,revoked_at').eq('room_id', roomId).is('revoked_at', null),
  ) as Row[];
  return rows
    .map((v) => ({
      token: tokenOf(String(v.id)),
      roomId: String(v.room_id),
      createdBy: String(v.created_by ?? ''),
      expiresAt: ms(v.expires_at as string),
      maxUses: Number(v.max_uses),
      uses: Number(v.uses),
      includeToday: !!v.include_today,
    }))
    .filter((i) => i.expiresAt > Date.now() && i.uses < i.maxUses);
}

export async function createInvite(roomId: string, opts: { hours: number; maxUses: number; includeToday: boolean }): Promise<Invite> {
  await rawStore();
  const rows = await rpc<{ invite_id: string; token: string; expires_at: string }[]>('create_invite', {
    p_room: roomId,
    p_hours: opts.hours,
    p_max_uses: opts.maxUses,
    p_include_today: opts.includeToday,
  });
  const r = rows[0];
  raw.set(r.invite_id, r.token);
  rawSave();
  invalidate();
  return { token: r.token, roomId, createdBy: session.userId, expiresAt: ms(r.expires_at), maxUses: opts.maxUses, uses: 0, includeToday: opts.includeToday };
}

export async function revokeInvite(token: string) {
  await rawStore();
  const id = token.startsWith('id:') ? token.slice(3) : [...raw].find(([, t]) => t === token)?.[0];
  if (!id) throw new RemoteError('찾을 수 없어요.');
  await rpc('revoke_invite', { p_invite: id });
  invalidate();
}

export type RemoteInviteView =
  | { status: 'expired' | 'used_up' | 'not_found' | 'room_full' }
  | {
      status: 'ok';
      already_member: boolean;
      room_id: string | null;
      room_name: string;
      cover_color: string;
      member_count: number;
      inviter: { name: string; color: string } | null;
      include_today: boolean;
    };

export async function getInvite(token: string): Promise<RemoteInviteView> {
  return rpc<RemoteInviteView>('get_invite', { p_token: token });
}

export async function joinByInvite(token: string): Promise<string> {
  const id = await rpc<string>('join_room', { p_token: token });
  invalidate();
  return id;
}

// ---------- 계정 삭제 (Worker만: DB 정리 → 로그인 계정 삭제) ----------

export async function deleteAccount() {
  await worker('/account', { method: 'DELETE' });
  // 계정이 이미 서버에서 지워져 서버 로그아웃은 403이 난다: 이 기기의 로그인만 지운다(12/18 5명 시험)
  await supabase.auth.signOut({ scope: 'local' });
  applySession(null);
  invalidate();
}
