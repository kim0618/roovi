// 진짜 서버(Supabase + Worker)에서 데이터를 읽어 api.ts가 쓰는 데이터 묶음(가짜 데이터와 같은 모양)을 채운다.
// 화면 규칙 계산(7일·날짜 묶기·STORY 대표 사진 등)은 api.ts의 같은 코드를 그대로 쓴다.
// 보기 권한은 DB(RLS)가 이미 거른 것만 오므로 여기서 다시 판단하지 않는다.

import type { Session } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import type { RecordDate } from '@/lib/day';

import type { AppNotification, DevScenario, Invite, NotificationKind, Post, Report, Room, User } from '../types';
import { supabase } from './client';
import { DEV_LOGINS, WORKER_URL } from './config';
import { preparePhoto } from './photo';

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
  storyPicks: {} as Record<string, string>,
  seenRooms: [] as string[],
  storySaves: {} as Record<string, true>,
  scenario: { signedIn: false, uploadBlocked: false, signupLimited: false, networkError: false, dailyLimitReached: false } as DevScenario,
  usage: { r2StorageGB: 0, r2StorageLimitGB: 10, workersRequestsToday: 0, workersLimit: 100000, dbMB: 0, dbLimitMB: 500, users: 0, dau: 0, activeRooms: 0 },
  quota: { used: 0, limit: 10 },
  /** 룸별 "새 사진 N" (마지막으로 들어간 뒤 다른 사람이 올린 수) */
  unseen: {} as Record<string, number>,
  /** 가입(이름·동의)을 마쳤는지. 로그인은 했지만 프로필이 없으면 false */
  hasProfile: false,
  isAdmin: false,
};

// ---------- 오류 문구 ----------

export class RemoteError extends Error {}

const MESSAGES: Record<string, string> = {
  daily_limit: '오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.',
  upload_blocked: '지금은 사진을 올릴 수 없어요',
  signup_limited: '지금은 새 가입을 잠시 받지 않고 있어요. 잠시 뒤에 다시 시도해 주세요.',
  account_deleted: '탈퇴한 계정이에요. 같은 계정으로는 다시 가입할 수 없어요.',
  under14: '만 14세 이상만 쓸 수 있어요.',
  terms_required: '약관에 동의해 주세요.',
  not_signed_in: '다시 로그인해 주세요.',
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
  already_reported: '이미 신고한 사진이에요',
  own_post: '내 사진은 신고할 수 없어요.',
  message_too_long: '한 줄은 80자까지 쓸 수 있어요.',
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

const session = { userId: '', token: '' };

// 화면의 "로그인함"(scenario.signedIn)은 가입(이름·동의)까지 마친 상태. 로그인만 하고 가입 전이면 첫 화면에 머문다
function applySession(s: Session | null) {
  session.userId = s?.user.id ?? '';
  session.token = s?.access_token ?? '';
  if (!s) {
    remoteDb.hasProfile = false;
    remoteDb.scenario = { ...remoteDb.scenario, signedIn: false };
  }
}

let ready: Promise<void> | undefined;
/** 저장된 로그인 정보를 한 번 읽고, 바뀔 때마다 따라간다 */
export function initAuth(onChange: () => void): Promise<void> {
  if (!ready) {
    ready = supabase.auth
      .getSession()
      .then(({ data }) => applySession(data.session))
      .then(() => sync(true))
      .catch(() => undefined);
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

export async function signOut() {
  await supabase.auth.signOut();
  applySession(null);
  invalidate();
}

/** 처음 가입(이름 + 14세·약관 확인). 확인 화면을 다 통과한 뒤에만 부른다 */
export async function completeSignup(name: string) {
  await rpc('complete_signup', { p_name: name, p_over14: true, p_agree: true });
  invalidate();
}

export async function updateProfile(name: string) {
  if (!remoteDb.hasProfile) return completeSignup(name);
  await rpc('update_profile', { p_name: name });
  invalidate();
}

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

/** 아직 서명 안 된(또는 곧 끝나는) 사진 주소를 한 번에 받아 둔다 */
async function signPhotos(postIds: string[]) {
  const soon = Date.now() + 60 * 60 * 1000;
  const need = postIds.filter((id) => (signed.get(id)?.exp ?? 0) < soon);
  for (let i = 0; i < need.length; i += 500) {
    const res = await worker('/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ posts: need.slice(i, i + 500) }) });
    const out = (await res.json()) as { exp: number; urls: Record<string, string> };
    for (const [id, url] of Object.entries(out.urls)) signed.set(id, { url, exp: out.exp * 1000 });
  }
}

export const photoOf = (postId: string) => signed.get(postId)?.url ?? '';

// ---------- 한 번에 읽기 ----------

type Row = Record<string, unknown>;
let loadedAt = 0;
let loading: Promise<void> | undefined;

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
  if (loading) return loading;
  loading = load().finally(() => (loading = undefined));
  return loading;
}

async function load() {
  const me = await rpc<{ id: string; name: string; color: string; photo_key: string | null; suspended: boolean; is_admin: boolean } | null>('get_me');
  remoteDb.hasProfile = !!me;
  remoteDb.isAdmin = !!me?.is_admin;
  remoteDb.scenario = { ...remoteDb.scenario, signedIn: !!me };
  if (!me) {
    loadedAt = Date.now();
    return;
  }
  const [rooms, posts, profiles, notes, blocks, picks, saves, reads, reports, upload] = await Promise.all([
    supabase.from('rooms').select('id,name,cover_color,cover_key,owner_id,created_at,room_members(user_id,joined_at,include_join_day,visible_from)'),
    // 보이는 7일치(RLS가 거름). 반응·댓글도 차단한 사람 것은 RLS가 뺀다
    supabase
      .from('posts')
      .select('id,room_id,author_id,message,created_at,record_date,expires_at,reactions(user_id,emoji,created_at),comments(id,author_id,body,created_at)')
      .order('created_at', { ascending: false })
      .limit(3000),
    supabase.from('profiles').select('id,name,color,photo_key'),
    supabase.from('notifications').select('id,kind,room_id,post_id,actor_id,record_date,created_at,read_at').order('created_at', { ascending: false }).limit(200),
    supabase.from('blocks').select('blocked_id'),
    supabase.from('story_picks').select('room_id,record_date,author_id,post_id'),
    supabase.from('story_saves').select('room_id,record_date'),
    supabase.from('room_reads').select('room_id,seen_at'),
    supabase.from('reports').select('id,post_id,reason,created_at,status'),
    rpc<{ used: number; limit: number; blocked: boolean }>('get_upload_state'),
  ]).catch((e: unknown) => {
    throw toError(e);
  });

  remoteDb.users = must(profiles as { data: Row[] | null; error: unknown }).map((p) => ({ id: String(p.id), name: String(p.name), color: String(p.color) }));
  remoteDb.rooms = must(rooms as { data: Row[] | null; error: unknown }).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    coverColor: String(r.cover_color),
    ownerId: String(r.owner_id),
    createdAt: ms(r.created_at as string),
    members: ((r.room_members as Row[]) ?? []).map((m) => ({ userId: String(m.user_id), joinedAt: ms(m.joined_at as string), includeJoinDay: !!m.include_join_day })),
  }));
  const postRows = must(posts as { data: Row[] | null; error: unknown });
  await signPhotos(postRows.map((p) => String(p.id)));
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
      reactions: [...byEmoji].map(([emoji, userIds]) => ({ emoji, userIds })),
      comments: ((p.comments as Row[]) ?? [])
        .map((c) => ({ id: String(c.id), authorId: String(c.author_id), text: String(c.body), createdAt: ms(c.created_at as string) }))
        .sort((a, b) => a.createdAt - b.createdAt),
    };
  });
  remoteDb.blocked = must(blocks as { data: Row[] | null; error: unknown }).map((b) => String(b.blocked_id));
  remoteDb.storyPicks = Object.fromEntries(
    must(picks as { data: Row[] | null; error: unknown }).map((x) => [`${x.room_id}:${x.record_date}:${session.userId}:${x.author_id}`, String(x.post_id)]),
  );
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
  loadedAt = Date.now();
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
  if (kind === 'new_post') text = `${actor}님이 ${room}에 사진을 올렸어요`;
  else if (kind === 'reaction') {
    const emoji = post?.reactions.find((r) => r.userIds.includes(actorId ?? ''))?.emoji;
    text = emoji ? `${actor}님이 내 사진에 ${emoji}를 남겼어요` : `${actor}님이 내 사진에 반응을 남겼어요`;
  } else if (kind === 'comment') {
    const last = [...(post?.comments ?? [])].reverse().find((c) => c.authorId === actorId);
    text = last ? `${actor}님이 댓글을 남겼어요: ${last.text}` : `${actor}님이 댓글을 남겼어요`;
  } else if (kind === 'joined') text = actorId === session.userId ? `${room}에 들어왔어요` : `${actor}님이 ${room}에 들어왔어요`;
  else if (kind === 'expiring' && date) text = `${room} ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} 사진이 내일 새벽 4시에 사라져요`;
  return { id: String(n.id), kind, roomId, postId, actorId, date, text, createdAt: ms(n.created_at as string), read: !!n.read_at };
}

// ---------- 쓰기 ----------

export async function toggleReaction(postId: string, emoji: string) {
  const mine = remoteDb.posts.find((p) => p.id === postId)?.reactions.find((r) => r.emoji === emoji)?.userIds.includes(session.userId);
  const q = mine
    ? supabase.from('reactions').delete().eq('post_id', postId).eq('user_id', session.userId).eq('emoji', emoji)
    : supabase.from('reactions').insert({ post_id: postId, emoji });
  must(await q);
  invalidate();
}

export async function addComment(postId: string, text: string) {
  must(await supabase.from('comments').insert({ post_id: postId, body: text }));
  invalidate();
}

export async function deleteComment(commentId: string) {
  must(await supabase.from('comments').delete().eq('id', commentId));
  invalidate();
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

export async function blockUser(userId: string) {
  await rpc('block_user', { p_user: userId });
  invalidate();
}

export async function unblockUser(userId: string) {
  must(await supabase.from('blocks').delete().eq('blocker_id', session.userId).eq('blocked_id', userId));
  invalidate();
}

export async function markStorySaved(roomId: string, date: RecordDate) {
  const r = await supabase.from('story_saves').insert({ room_id: roomId, record_date: date });
  // 이미 저장 표시가 있으면(중복) 그대로 둔다
  if (r.error && (r.error as { code?: string }).code !== '23505') throw toError(r.error);
  invalidate();
}

export async function setStoryPick(roomId: string, date: RecordDate, userId: string, postId: string) {
  must(await supabase.from('story_picks').upsert({ room_id: roomId, record_date: date, author_id: userId, post_id: postId }, { onConflict: 'user_id,room_id,record_date,author_id' }));
  invalidate();
}

export async function markRoomSeen(roomId: string) {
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
export async function uploadPost(photo: string, roomIds: string[], message: string) {
  const file = await preparePhoto(photo);
  const rows = await rpc<{ image_id: string; r2_key: string }[]>('reserve_upload', { p_rooms: roomIds, p_message: message });
  const imageId = rows[0]?.image_id;
  if (!imageId) throw new RemoteError('잠시 뒤에 다시 시도해 주세요.');
  await worker(`/upload?image=${encodeURIComponent(imageId)}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file.body });
  invalidate();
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

// ---------- 관리자 ----------

export async function getAdmin() {
  return rpc<{
    users: number;
    active_today: number;
    active_rooms: number;
    settings: { upload_blocked: boolean; signup_limited: boolean };
    reports: { id: string; post_id: string | null; reason: string; created_at: string; reporter: string | null; author: string | null; author_id: string | null }[];
  }>('admin_overview');
}

/** R2 저장량(Worker가 DB의 파일 크기 합으로 센다, 관리자만) */
export async function getUsage(): Promise<{ r2Bytes: number; r2LimitBytes: number }> {
  return (await worker('/admin/usage')).json() as Promise<{ r2Bytes: number; r2LimitBytes: number }>;
}

/** 신고된 사진 열람: 열 때마다 서버에 기록이 남는다. 사진은 Worker가 관리자 확인 뒤 보낸다 */
export async function adminReportImageUrl(reportId: string): Promise<string> {
  const res = await worker('/admin/report-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: reportId }) });
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function resolveReport(id: string, action: 'keep' | 'remove') {
  await rpc('admin_resolve_report', { p_report: id, p_action: action });
  invalidate();
}

export async function setSwitch(name: 'upload_blocked' | 'signup_limited', on: boolean) {
  await rpc('admin_set_switch', { p_name: name, p_on: on });
  invalidate();
}

// ---------- 계정 삭제 (Worker만: DB 정리 → 로그인 계정 삭제) ----------

export async function deleteAccount() {
  await worker('/account', { method: 'DELETE' });
  await signOut();
}
