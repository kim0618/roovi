// 화면이 부르는 유일한 데이터 입구.
// `.env`에 서버 주소(EXPO_PUBLIC_SUPABASE_URL 등, remote/config.ts)가 있으면 진짜 서버(Supabase·Worker)를,
// 없으면 가짜 데이터(mock.ts)를 쓴다. 두 경우 모두 같은 모양의 데이터 묶음(db)을 놓고 아래 계산을 똑같이 한다.
// 진짜 서버일 때 권한 판단(들어온 뒤 사진만, 만료, 삭제, 차단)은 DB(RLS)·Worker가 하고 이미 거른 것만 온다.
// 가짜 데이터일 때는 화면 확인을 위해 여기서 같은 규칙을 흉내 낸다(canView).

import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { dayStartOf, expiresAtOf, recordDateOf, visibleDates, type RecordDate } from '@/lib/day';
import { currentEndpoint } from '@/lib/push';

import * as mockDb from './mock';
import * as R from './remote';
import { REMOTE } from './remote/config';
import type { Align, AppNotification, Comment, DevScenario, Invite, Membership, Post, Room, User } from './types';

type Db = typeof mockDb & { unseen?: Record<string, number> };
const db: Db = REMOTE ? (R.remoteDb as unknown as Db) : mockDb;

// ---------- 변경 알림 (화면 새로 그리기) ----------

let version = 0;
const listeners = new Set<() => void>();
// 화면이 직접 읽는 값은 바뀔 때마다 새 객체로 만들어 둔다 (같은 객체를 고쳐 쓰면 화면이 못 알아챔)
let scenarioSnap: DevScenario = { ...db.scenario };
// 12/22 탭 배지 = 알림 탭을 마지막으로 연 뒤에 온 안 읽은 알림 수(탭을 열면 0). 목록의 안 읽은 표시는 그대로
const SEEN_KEY = 'roovi.alertsSeen';
function seenMap(): Record<string, number> {
  try {
    return JSON.parse((Platform.OS === 'web' ? globalThis.localStorage?.getItem(SEEN_KEY) : null) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
const seenMem: Record<string, number> = seenMap();
const badgeCount = () => db.notifications.filter((n) => !n.read && n.createdAt > (seenMem[db.ME] ?? 0)).length;
let unreadSnap = badgeCount();
/** 알림 탭을 열었다: 배지를 0으로 */
export function markAlertsSeen() {
  seenMem[db.ME] = Date.now();
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(SEEN_KEY, JSON.stringify(seenMem));
  if (unreadSnap === 0) return;
  unreadSnap = 0;
  listeners.forEach((l) => l());
}
function changed() {
  version += 1;
  scenarioSnap = { ...db.scenario };
  unreadSnap = badgeCount();
  listeners.forEach((l) => l());
}
// 서버에서 새로 받은 뒤: 안 읽은 알림 숫자가 바뀌었을 때만 그 숫자를 쓰는 곳(탭 배지)을 다시 그린다.
// version은 안 올려서 읽기 화면은 다시 읽지 않는다("다시 시도" 뒤 배지가 0으로 남던 것, 12/18)
if (REMOTE)
  R.onLoaded(() => {
    const n = badgeCount();
    if (n === unreadSnap) return;
    unreadSnap = n;
    listeners.forEach((l) => l());
  });
// 다른 앱에 갔다가 돌아오면(웹은 탭이 다시 보이면) 떠 있는 화면을 서버에서 새로 받는다. 그 전엔 화면을 새로 열 때만 받아서,
// 열어 둔 룸에 친구가 올린 사진이 안 보였다(12/18 5명 시험). 방금 받았으면(20초 안) 그대로 둔다
if (REMOTE)
  AppState.addEventListener('change', (s) => {
    if (s !== 'active' || !R.signedInId() || R.loadedAge() < 20_000) return;
    R.invalidate();
    changed();
  });
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export class ApiError extends Error {}

/** 진짜 서버에 붙어 있는지(개발 화면 표시용) */
export const isRemote = REMOTE;

// 진짜 서버: 저장된 로그인 정보를 읽고, 로그인 상태가 바뀌면 화면을 다시 그린다
let authReady = !REMOTE;
if (REMOTE)
  void R.initAuth(changed).then(() => {
    authReady = true;
    changed();
  });

/** 저장된 로그인 정보를 다 읽었는지(진짜 서버는 앱이 켜진 뒤 잠깐 걸린다). 그 전에는 로그인 안 한 것으로 보지 않는다 */
export function useAuthReady() {
  return useSyncExternalStore(subscribe, () => authReady, () => authReady);
}

/** 운영자가 이용을 정지한 계정으로 로그인해 있는지(첫 화면 안내) */
export function useSuspended() {
  return useSyncExternalStore(subscribe, () => (REMOTE ? R.remoteDb.suspended : false), () => false);
}

/** 가입(이름·동의)까지 마친 계정인지. 진짜 서버에서 이미 가입한 사람은 로그인 뒤 동의·프로필 화면을 건너뛴다 */
export const isSignedUp = () => (REMOTE ? R.remoteDb.hasProfile : false);

/** 읽기 전에 서버에서 최신 묶음을 받는다(가짜 데이터면 아무것도 안 함) */
async function pull() {
  if (REMOTE) await R.sync();
}

/** 진짜 서버 쓰기: 끝나면 화면을 다시 그린다 */
async function write<T>(fn: () => Promise<T>): Promise<T> {
  const out = await fn();
  changed();
  return out;
}

/** 연결 끊김 문구. 화면(ErrorBox)은 이 문구일 때 "다시 시도"를 보여 준다 */
export const NETWORK_ERROR = '연결이 끊겼어요';

function guardNetwork() {
  if (db.scenario.networkError) throw new ApiError(NETWORK_ERROR);
}

// 시험용(개발 모드만): 화면을 다시 그리지 않고 연결 상태만 바꾼다. 실제로 연결이 조용히 돌아온 뒤 "다시 시도"를 누르는 상황을 흉내 낸다
if (__DEV__ && typeof window !== 'undefined') (window as unknown as { __rooviSetOffline: (v: boolean) => void }).__rooviSetOffline = (v) => (db.scenario.networkError = v);

/** 화면에 떠 있는 데이터를 전부 다시 읽는다("다시 시도") */
export function refetch() {
  changed();
}

/** 올리기가 막힌 이유(차단·10장 다 씀·룸 없음). 바뀌면 화면이 다시 그린다 */
export function useUploadLock() {
  useSyncExternalStore(subscribe, () => version, () => version);
  return uploadLockReason();
}

type Query<T> = { data: T | undefined; error: string | undefined; loading: boolean };

/** 데이터 읽기 훅. 데이터가 바뀌면 자동으로 다시 읽는다. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []): Query<T> {
  const v = useSyncExternalStore(subscribe, () => version, () => version);
  const [state, setState] = useState<Query<T>>({ data: undefined, error: undefined, loading: true });
  useEffect(() => {
    let alive = true;
    fn().then(
      (data) => alive && setState({ data, error: undefined, loading: false }),
      (e: unknown) => alive && setState({ data: undefined, error: e instanceof Error ? e.message : '알 수 없는 오류', loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, ...deps]);
  return state;
}

// 실제 서버처럼 매번 새 복사본을 돌려준다 (가짜 데이터를 화면과 공유하면 바뀐 걸 못 알아챈다)
// 시험용(개발 모드만): window.__rooviDelay(ms)로 읽기를 일부러 늦춰 불러오는 중 화면을 본다
const delay = () => (__DEV__ && typeof window !== 'undefined' ? ((window as unknown as { __rooviDelay?: number }).__rooviDelay ?? 60) : 60);
const wait = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), delay()));

// ---------- 공통 ----------

export const now = () => db.MOCK_NOW;
export const meId = () => db.ME;

export function userById(id: string): User {
  return db.users.find((u) => u.id === id) ?? { id, name: '알 수 없음', color: '#bbb' };
}

function myMembership(room: Room): Membership | undefined {
  return room.members.find((m) => m.userId === db.ME);
}

/** 이 멤버가 사진을 보기 시작하는 시각. 서버 값(visible_from)을 그대로 쓰고, 가짜 데이터는 룸 만든 시각(12/26 규칙: 처음 들어온 사람은 룸 기록 전체) */
function visibleFromOf(m: Membership, room: Room): number {
  return m.visibleFrom ?? room.createdAt;
}

/** 이 사진을 지금 내가 볼 수 있는가 (나중에 Worker의 can_view와 같은 규칙) */
function canView(p: Post, room: Room): boolean {
  if (p.deleted) return false;
  if (db.blocked.includes(p.authorId)) return false;
  // 내가 신고한 사진은 내 화면에서 가린다(운영자 확인과 별개)
  if (db.reports.some((r) => r.postId === p.id && r.reporterId === db.ME)) return false;
  const m = myMembership(room);
  if (!m) return false;
  const date = recordDateOf(p.createdAt);
  if (expiresAtOf(date) <= now()) return false;
  return p.createdAt >= visibleFromOf(m, room);
}

/** 화면에 내보낼 사진: 차단한 사람의 댓글·반응은 뺀다(원본은 그대로) */
function scrub(p: Post): Post {
  if (!db.blocked.length) return p;
  return {
    ...p,
    comments: p.comments.filter((c) => !db.blocked.includes(c.authorId)),
    reactions: p.reactions.map((r) => ({ ...r, userIds: r.userIds.filter((u) => !db.blocked.includes(u)) })).filter((r) => r.userIds.length > 0),
  };
}

function roomOrThrow(id: string) {
  const room = db.rooms.find((r) => r.id === id);
  if (!room || !myMembership(room)) throw new ApiError('룸을 찾을 수 없어요.');
  return room;
}

// ---------- 룸 목록 ----------

export type RoomSummary = {
  room: Room;
  memberCount: number;
  isPersonal: boolean;
  /** 오늘부터 과거로 7일, 날짜별 사진 수 */
  activity: { date: RecordDate; count: number }[];
  /** 홈 카드를 옆으로 넘겨 한 장씩 보는 것(12/26): 최근 사진·글 10장까지, 최신 → 오래된 것. 카드가 대표 사진을 맨 앞에 붙인다 */
  slides: { id: string; photo: string; date: RecordDate; author: string; message: string; text?: string; paper?: number; align?: Align }[];
  lastPost?: { author: User; message: string; createdAt: number };
  /** 볼 수 있는 사진 최신순 (홈 목록에 가로로 보여 준다) */
  /** text: 글만 올린 것(photo는 빈 값, 12/24) */
  recent: { id: string; photo: string; date: RecordDate; text?: string; paper?: number; align?: Align }[];
  /** 볼 수 있는 사진 전체 수 */
  photoCount: number;
  unseen: number;
  /** 멤버 얼굴 줄(홈 카드). 나를 맨 앞에, 오늘 올린 사람은 채운 테두리 */
  members: { user: User; postedToday: boolean }[];
};

export async function getRooms(): Promise<RoomSummary[]> {
  guardNetwork();
  await pull();
  const dates = visibleDates(now());
  const list = db.rooms
    .filter((r) => myMembership(r))
    .map((room): RoomSummary => {
      const visible = db.posts.filter((p) => p.roomId === room.id && canView(p, room));
      const last = [...visible].sort((a, b) => b.createdAt - a.createdAt)[0];
      return {
        room,
        memberCount: room.members.length,
        isPersonal: room.members.length === 1,
        activity: dates.map((date) => ({ date, count: visible.filter((p) => recordDateOf(p.createdAt) === date).length })),
        slides: [...visible]
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 10)
          .map((p) => ({ id: p.id, photo: p.photo, date: recordDateOf(p.createdAt), author: userById(p.authorId).name, message: p.message, ...(p.textOnly ? { text: p.message, paper: p.paper, align: p.align } : {}) })),
        lastPost: last && { author: userById(last.authorId), message: last.message, createdAt: last.createdAt },
        recent: [...visible].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8).map((p) => ({ id: p.id, photo: p.photo, date: recordDateOf(p.createdAt), ...(p.textOnly ? { text: p.message, paper: p.paper, align: p.align } : {}) })),
        photoCount: visible.length,
        unseen: db.unseen ? (db.unseen[room.id] ?? 0) : db.seenRooms.includes(room.id) ? 0 : room.id === 'r4' ? 1 : room.id === 'r1' ? 2 : 0,
        members: [...room.members]
          .sort((a, b) => Number(b.userId === meId()) - Number(a.userId === meId()))
          .map((m) => ({ user: userById(m.userId), postedToday: visible.some((p) => p.authorId === m.userId && recordDateOf(p.createdAt) === dates[0]) })),
      };
    });
  list.sort((a, b) => (b.lastPost?.createdAt ?? b.room.createdAt) - (a.lastPost?.createdAt ?? a.room.createdAt));
  return wait(list);
}

/** 룸에 들어가면 홈의 "새 사진 N"을 지운다 */
export function markRoomSeen(roomId: string) {
  if (db.seenRooms.includes(roomId)) return;
  db.seenRooms.push(roomId);
  if (db.unseen) db.unseen[roomId] = 0;
  changed();
  if (REMOTE) void R.markRoomSeen(roomId).catch(() => undefined);
}

// ---------- 룸 화면 ----------

export type RoomDay = {
  date: RecordDate;
  expiresAt: number;
  posts: Post[];
  /** 하루가 마감되어 STORY가 있는 날 */
  closed: boolean;
};

export type RoomDetail = {
  room: Room;
  members: { user: User; postedToday: boolean; isOwner: boolean; joinedAt: number }[];
  me: Membership;
  /** 내가 오늘 중간에 들어와서 이전 사진이 가려진 경우 */
  joinedMidway: boolean;
  /** 이 시각 이후 사진부터 나에게 보인다 */
  visibleFrom: number;
  days: RoomDay[];
};

export async function getRoom(id: string): Promise<RoomDetail> {
  guardNetwork();
  await pull();
  const room = roomOrThrow(id);
  const me = myMembership(room)!;
  const today = recordDateOf(now());
  const visible = db.posts.filter((p) => p.roomId === room.id && canView(p, room));
  const days = visibleDates(now()).map((date) => ({
    date,
    expiresAt: expiresAtOf(date),
    posts: visible.filter((p) => recordDateOf(p.createdAt) === date).sort((a, b) => b.createdAt - a.createdAt).map(scrub),
    closed: date !== today,
  }));
  const members = room.members.map((m) => ({
    user: userById(m.userId),
    isOwner: room.ownerId === m.userId,
    joinedAt: m.joinedAt,
    // 내가 볼 수 있는 사진 기준 (들어오기 전 사진으로 "올림" 표시가 생기지 않게)
    postedToday: visible.some((p) => p.authorId === m.userId && recordDateOf(p.createdAt) === today),
  }));
  const visibleFrom = visibleFromOf(me, room);
  const joinedMidway = visibleFrom > dayStartOf(visibleDates(now())[6]);
  return wait({ room, members, me, joinedMidway, visibleFrom, days });
}

// ---------- 사진 상세 ----------

export type PostDetail = { post: Post; room: Room; author: User; date: RecordDate; expiresAt: number; dayPostIds: string[]; /** dayPostIds와 같은 순서의 사진 주소(글만 올린 건 빈 값). 옆 장을 미리 받아 둔다(12/26) */ dayPhotos: string[]; authorDayCount: number; inStory: boolean };

export async function getPost(id: string): Promise<PostDetail> {
  guardNetwork();
  await pull();
  const post = db.posts.find((p) => p.id === id);
  const room = post && db.rooms.find((r) => r.id === post.roomId);
  if (!post || !room || !canView(post, room)) throw new ApiError('사진을 볼 수 없어요. 삭제됐거나 기간이 지났어요.');
  const date = recordDateOf(post.createdAt);
  const dayPosts = db.posts.filter((p) => p.roomId === room.id && canView(p, room) && recordDateOf(p.createdAt) === date).sort((a, b) => b.createdAt - a.createdAt);
  const dayPostIds = dayPosts.map((p) => p.id);
  const dayPhotos = dayPosts.map((p) => (p.textOnly ? '' : p.photo));
  // 올린 사람의 그날 이 룸 사진들: 2장 이상이면 STORY 사진을 고를 수 있다
  const authorDay = db.posts.filter((p) => p.roomId === room.id && p.authorId === post.authorId && canView(p, room) && recordDateOf(p.createdAt) === date);
  const inStory = storyPickOf(authorDay).id === post.id;
  return wait({ post: scrub(post), room, author: userById(post.authorId), date, expiresAt: expiresAtOf(date), dayPostIds, dayPhotos, authorDayCount: authorDay.length, inStory });
}

export async function toggleReaction(postId: string, emoji: string) {
  if (REMOTE) {
    // 화면은 누른 순간 바뀌고(R이 먼저 고쳐 둠), 서버 반영이 끝나면 한 번 더 그린다
    const job = R.toggleReaction(postId, emoji);
    changed();
    return write(() => job);
  }
  const post = db.posts.find((p) => p.id === postId)!;
  let r = post.reactions.find((x) => x.emoji === emoji);
  if (!r) {
    r = { emoji, userIds: [] };
    post.reactions.push(r);
  }
  const adding = !r.userIds.includes(db.ME);
  // 이모지는 여러 개 같이(12/26, 전엔 하나만 바꿔 끼움). 하트도 따로 누르고 뺀다
  r.userIds = adding ? [...r.userIds, db.ME] : r.userIds.filter((u) => u !== db.ME);
  post.reactions = post.reactions.filter((x) => x.userIds.length > 0);
  changed();
}

/** 댓글 하트 켜고 끄기(12/28) */
export async function toggleCommentLike(postId: string, commentId: string) {
  if (REMOTE) {
    const job = R.toggleCommentLike(commentId);
    changed();
    return write(() => job);
  }
  const c = db.posts.find((p) => p.id === postId)?.comments.find((x) => x.id === commentId);
  if (!c) return;
  c.likes = (c.likes ?? []).includes(db.ME) ? (c.likes ?? []).filter((u) => u !== db.ME) : [...(c.likes ?? []), db.ME];
  changed();
}

export async function addComment(postId: string, text: string, parentId?: string) {
  if (REMOTE) return write(() => R.addComment(postId, text, parentId));
  const post = db.posts.find((p) => p.id === postId)!;
  // 답글은 한 단계만: 답글에 단 답글은 그 원댓글 아래로(DB와 같게)
  const par = parentId ? post.comments.find((x) => x.id === parentId) : undefined;
  const top = par?.parentId ?? par?.id;
  const c: Comment = { id: `c${Date.now()}`, authorId: db.ME, text, createdAt: now(), ...(top ? { parentId: top } : {}) };
  post.comments = [...post.comments, c];
  changed();
}

export async function deleteComment(postId: string, commentId: string) {
  if (REMOTE) {
    const job = R.deleteComment(commentId);
    changed();
    return write(() => job);
  }
  const post = db.posts.find((p) => p.id === postId)!;
  post.comments = post.comments.filter((c) => c.id !== commentId && c.parentId !== commentId);
  changed();
}

/** 내 댓글 고치기(12/26, 200자, 쓴 사람만) */
export async function editComment(postId: string, commentId: string, text: string) {
  const t = text.trim();
  if (!t) throw new ApiError('댓글을 적어 주세요.');
  if (t.length > 200) throw new ApiError('댓글은 200자까지 쓸 수 있어요.');
  if (REMOTE) return write(() => R.editComment(commentId, t));
  const c = db.posts.find((p) => p.id === postId)?.comments.find((x) => x.id === commentId);
  if (c && c.text !== t) {
    c.text = t;
    c.edited = true;
  }
  changed();
}

/** 내 사진 한 줄 고치기(80자, 이 룸 게시물만) */
export async function editPost(postId: string, message: string, align?: Align) {
  if (message.trim().length > 80) throw new ApiError('한 줄은 80자까지 쓸 수 있어요.');
  if (REMOTE) return write(() => R.editPost(postId, message, align));
  const post = db.posts.find((p) => p.id === postId)!;
  post.message = message.trim();
  if (align) post.align = align;
  changed();
}

export async function deletePost(postId: string) {
  if (REMOTE) return write(() => R.deletePost(postId));
  const post = db.posts.find((p) => p.id === postId)!;
  post.deleted = true;
  changed();
}

export async function reportPost(postId: string, reason: string) {
  if (REMOTE) return write(() => R.reportPost(postId, reason));
  if (db.reports.some((r) => r.postId === postId && r.reporterId === db.ME)) throw new ApiError('이미 신고한 사진이에요');
  db.reports.push({ id: `rep${Date.now()}`, postId, reporterId: db.ME, reason, createdAt: now(), status: 'open' });
  const post = db.posts.find((p) => p.id === postId);
  if (post) post.reported = true;
  changed();
  return post?.roomId;
}

/** 운영자에게 의견 보내기 (12/22): 보내기만, 1000자, 하루 5개 */
export async function sendFeedback(body: string) {
  const b = body.trim();
  if (!b) throw new ApiError('내용을 적어 주세요');
  if (b.length > 1000) throw new ApiError('1000자까지 보낼 수 있어요');
  if (REMOTE) return R.sendFeedback(b);
}

export async function blockUser(userId: string) {
  if (REMOTE) return write(() => R.blockUser(userId));
  if (!db.blocked.includes(userId)) db.blocked.push(userId);
  changed();
}

export async function unblockUser(userId: string) {
  if (REMOTE) return write(() => R.unblockUser(userId));
  const i = db.blocked.indexOf(userId);
  if (i >= 0) db.blocked.splice(i, 1);
  changed();
}

export async function getBlocked(): Promise<User[]> {
  await pull();
  return wait(db.blocked.map(userById));
}

// ---------- STORY ----------

/**
 * STORY 대표 사진 자동 선택 (12/14 사용자 결정): 하트를 가장 많이 받은 사진,
 * 하트가 같거나 하나도 없으면 그중 마지막에 올린 사진. 사람이 직접 바꾸면 그게 우선
 */
export function autoPick<P extends Pick<Post, 'createdAt' | 'reactions'>>(choices: P[]): P {
  const hearts = (p: P) => p.reactions.find((r) => r.emoji === '❤️')?.userIds.length ?? 0;
  return choices.reduce((best, p) => (hearts(p) > hearts(best) || (hearts(p) === hearts(best) && p.createdAt > best.createdAt) ? p : best));
}

export type StoryEntry = { user: User; pick: Post; choices: Post[] };
export type StoryDetail = { room: Room; date: RecordDate; expiresAt: number; entries: StoryEntry[]; joinedMidway: boolean };

export async function getStory(roomId: string, date: RecordDate): Promise<StoryDetail> {
  guardNetwork();
  await pull();
  const room = roomOrThrow(roomId);
  const me = myMembership(room)!;
  const dayPosts = db.posts
    .filter((p) => p.roomId === roomId && canView(p, room) && recordDateOf(p.createdAt) === date)
    .sort((a, b) => a.createdAt - b.createdAt);
  const authors = [...new Set(dayPosts.map((p) => p.authorId))];
  const entries = authors.slice(0, 10).map((uid) => {
    const choices = dayPosts.filter((p) => p.authorId === uid);
    return { user: userById(uid), choices, pick: storyPickOf(choices) };
  });
  const vf = visibleFromOf(me, room);
  const joinedMidway = vf > dayStartOf(date) && recordDateOf(vf) === date;
  return wait({ room, date, expiresAt: expiresAtOf(date), entries, joinedMidway });
}

/** STORY 탭: 내 룸들의 마감된 날 STORY를 최신 날짜순으로 (사진이 있는 날만) */
export type StoryListItem = { room: Room; date: RecordDate; expiresAt: number; picks: { user: User; photo: string; text?: string; paper?: number; align?: Align }[]; isPersonal: boolean; saved: boolean };

export async function getStories(): Promise<StoryListItem[]> {
  guardNetwork();
  await pull();
  const today = recordDateOf(now());
  const out: StoryListItem[] = [];
  for (const room of db.rooms.filter((r) => myMembership(r))) {
    const visible = db.posts.filter((p) => p.roomId === room.id && canView(p, room));
    for (const date of visibleDates(now())) {
      if (date === today) continue;
      const dayPosts = visible.filter((p) => recordDateOf(p.createdAt) === date).sort((a, b) => a.createdAt - b.createdAt);
      if (!dayPosts.length) continue;
      const authors = [...new Set(dayPosts.map((p) => p.authorId))].slice(0, 10);
      const picks = authors.map((uid) => {
        const choices = dayPosts.filter((p) => p.authorId === uid);
        const pick = storyPickOf(choices);
        return { user: userById(uid), photo: pick.photo, ...(pick.textOnly ? { text: pick.message, paper: pick.paper, align: pick.align } : {}) };
      });
      out.push({ room, date, expiresAt: expiresAtOf(date), picks, isPersonal: room.members.length === 1, saved: !!db.storySaves[`${room.id}:${date}`] });
    }
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.room.name.localeCompare(b.room.name)));
  return wait(out);
}

/** STORY를 기기에 저장했다고 표시 (STORY 탭 "저장함"·"저장 안 한 STORY"에 쓰임) */
export async function markStorySaved(roomId: string, date: RecordDate) {
  if (REMOTE) return write(() => R.markStorySaved(roomId, date));
  db.storySaves[`${roomId}:${date}`] = true;
  changed();
}

/** 한 사람의 그날 STORY 사진: 올린 사람이 고른 것, 없으면 자동(❤️ 많은 것, 같으면 늦게 올린 것). 모든 멤버에게 같다 (12/22) */
export function storyPickOf<P extends Pick<Post, 'createdAt' | 'reactions' | 'storyPick'>>(choices: P[]): P {
  return choices.find((c) => c.storyPick) ?? autoPick(choices);
}

/** 내 사진을 그날 이 룸 STORY 사진으로 (같은 날 같은 룸의 내 다른 사진은 풀림) */
export async function setStoryPost(postId: string) {
  if (REMOTE) return write(() => R.setStoryPost(postId));
  const post = db.posts.find((p) => p.id === postId);
  if (!post || post.authorId !== db.ME) throw new ApiError('내 사진만 고를 수 있어요');
  const date = recordDateOf(post.createdAt);
  for (const p of db.posts) if (p.roomId === post.roomId && p.authorId === db.ME && recordDateOf(p.createdAt) === date) p.storyPick = p.id === postId;
  changed();
}

// ---------- 올리기 ----------

export type UploadState = { used: number; limit: number; blocked: boolean };

export async function getUploadState(): Promise<UploadState> {
  guardNetwork();
  if (REMOTE) return R.getUploadState();
  return wait({
    used: db.scenario.dailyLimitReached ? db.quota.limit : db.quota.used,
    limit: db.quota.limit,
    blocked: db.scenario.uploadBlocked,
  });
}

/** + 를 눌렀을 때 선택창을 띄울지 바로 판단(웹은 누른 그 자리에서 파일 창을 열어야 해서 기다리지 않는다). 막혔으면 안내 문구 */
export function uploadLockReason(): string | undefined {
  if (db.scenario.uploadBlocked) return '지금은 사진을 올릴 수 없어요';
  // 앱을 연 직후엔 룸 목록을 아직 받는 중이라 비어 있다: 그때 누르면 룸이 있는데도 "먼저 룸을 만들어"가 떴다(12/24 운영). 받기 전엔 막지 않는다
  if ((!REMOTE || R.firstLoadDone()) && !db.rooms.some((r) => myMembership(r))) return '먼저 룸을 만들어 주세요';
  if (db.scenario.dailyLimitReached || db.quota.used >= db.quota.limit) return '오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.';
  return undefined;
}

export async function uploadPost(photo: string, roomIds: string[], message: string, align?: Align) {
  guardNetwork();
  if (REMOTE) return write(() => R.uploadPost(photo, roomIds, message, align));
  if (db.scenario.uploadBlocked) throw new ApiError('지금은 사진을 올릴 수 없어요');
  if (db.scenario.dailyLimitReached || db.quota.used >= db.quota.limit) throw new ApiError('오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.');
  roomIds.forEach((roomId, i) => {
    db.posts.push({
      id: `new${Date.now()}${i}`,
      roomId,
      authorId: db.ME,
      photo,
      message,
      ...(align ? { align } : {}),
      createdAt: now(),
      reactions: [],
      comments: [],
    });
  });
  db.quota.used += 1;
  changed();
}

/** 글만 올리기(12/24): 사진 없이 손글씨 카드 한 장. 하루 10개 한도는 사진과 합쳐 센다 */
export async function createTextPost(roomIds: string[], message: string, paper = 0, align?: Align) {
  guardNetwork();
  const m = message.trim();
  if (!m) throw new ApiError('글을 적어 주세요.');
  if (REMOTE) return write(() => R.createTextPost(roomIds, m, paper, align));
  if (db.scenario.uploadBlocked) throw new ApiError('지금은 사진을 올릴 수 없어요');
  if (db.scenario.dailyLimitReached || db.quota.used >= db.quota.limit) throw new ApiError('오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.');
  roomIds.forEach((roomId, i) => {
    db.posts.push({ id: `new${Date.now()}${i}`, roomId, authorId: db.ME, photo: '', textOnly: true, paper, ...(align ? { align } : {}), message: m, createdAt: now(), reactions: [], comments: [] });
  });
  db.quota.used += 1;
  changed();
}

export async function getMyRooms(): Promise<Room[]> {
  await pull();
  return wait(db.rooms.filter((r) => myMembership(r)));
}

// ---------- 룸 만들기·초대·관리 ----------

export async function createRoom(name: string): Promise<Room> {
  guardNetwork();
  if (REMOTE) {
    const id = await R.createRoom(name);
    await R.sync(true);
    changed();
    const made = db.rooms.find((r) => r.id === id);
    if (!made) throw new ApiError('룸을 찾을 수 없어요.');
    return made;
  }
  const mine = db.rooms.filter((r) => r.ownerId === db.ME).length;
  if (mine >= 5) throw new ApiError('룸은 5개까지 만들 수 있어요.');
  const room: Room = {
    id: `r${Date.now()}`,
    name,
    // 사진이 없을 때 동그라미 바탕: 필름 사진 톤의 옅은 색을 돌아가며
    coverColor: ['#E6DCC8', '#D9CFC4', '#CFD9C4', '#C4D3D9', '#D9C4CC'][db.rooms.length % 5],
    ownerId: db.ME,
    createdAt: now(),
    members: [{ userId: db.ME, joinedAt: now(), includeJoinDay: true }],
  };
  db.rooms.push(room);
  changed();
  return room;
}

export async function getInvites(roomId: string): Promise<Invite[]> {
  if (REMOTE) return R.getInvites(roomId);
  return wait(db.invites.filter((i) => i.roomId === roomId && !i.revoked && i.expiresAt > now() && i.uses < i.maxUses));
}

export async function createInvite(roomId: string, opts: { hours: number; maxUses: number; includeToday: boolean }): Promise<Invite> {
  guardNetwork();
  if (REMOTE) return write(() => R.createInvite(roomId, opts));
  const inv: Invite = {
    token: Math.random().toString(36).slice(2, 10),
    roomId,
    createdBy: db.ME,
    expiresAt: now() + opts.hours * 60 * 60 * 1000,
    maxUses: opts.maxUses,
    uses: 0,
    includeToday: opts.includeToday,
  };
  db.invites.push(inv);
  changed();
  return inv;
}

export async function revokeInvite(token: string) {
  if (REMOTE) return write(() => R.revokeInvite(token));
  const inv = db.invites.find((i) => i.token === token);
  if (inv) inv.revoked = true;
  changed();
}

export type InviteView =
  | { status: 'ok'; invite: Invite; room: Room; inviter: User; memberCount: number; alreadyMember: boolean }
  | { status: 'expired' | 'used_up' | 'not_found' | 'room_full' };

export async function getInvite(token: string): Promise<InviteView> {
  guardNetwork();
  if (REMOTE) {
    const v = await R.getInvite(token);
    if (v.status !== 'ok') return { status: v.status };
    const roomId = v.room_id ?? '';
    return {
      status: 'ok',
      invite: { token, roomId, createdBy: '', expiresAt: 0, maxUses: 0, uses: 0, includeToday: v.include_today },
      room: { id: roomId, name: v.room_name, coverColor: v.cover_color, ownerId: '', members: [], createdAt: 0 },
      inviter: { id: '', name: v.inviter?.name ?? '', color: v.inviter?.color ?? '#8a8f98' },
      memberCount: v.member_count,
      alreadyMember: v.already_member,
    };
  }
  const invite = db.invites.find((i) => i.token === token && !i.revoked);
  if (!invite) return wait({ status: 'not_found' as const });
  const target = db.rooms.find((r) => r.id === invite.roomId);
  if (!target) return wait({ status: 'not_found' as const });
  // 이미 들어와 있는 사람은 링크가 만료·다 씀·가득 참이어도 그냥 룸으로 보낸다
  if (myMembership(target))
    return wait({ status: 'ok' as const, invite, room: target, inviter: userById(invite.createdBy), memberCount: target.members.length, alreadyMember: true });
  if (invite.expiresAt <= now()) return wait({ status: 'expired' as const });
  if (invite.uses >= invite.maxUses) return wait({ status: 'used_up' as const });
  const room = db.rooms.find((r) => r.id === invite.roomId)!;
  if (room.members.length >= 10) return wait({ status: 'room_full' as const });
  return wait({
    status: 'ok' as const,
    invite,
    room,
    inviter: userById(invite.createdBy),
    memberCount: room.members.length,
    alreadyMember: !!myMembership(room),
  });
}

export async function joinByInvite(token: string): Promise<string> {
  if (REMOTE) {
    const v = await getInvite(token);
    if (v.status === 'ok' && v.alreadyMember && v.room.id) return v.room.id;
    return write(() => R.joinByInvite(token));
  }
  const v = await getInvite(token);
  if (v.status !== 'ok') throw new ApiError('초대 링크를 쓸 수 없어요.');
  if (!v.alreadyMember) {
    v.room.members.push({ userId: db.ME, joinedAt: now(), includeJoinDay: v.invite.includeToday, visibleFrom: v.room.createdAt });
    v.invite.uses += 1;
    changed();
  }
  return v.room.id;
}

export async function renameRoom(roomId: string, name: string) {
  if (REMOTE) return write(() => R.renameRoom(roomId, name));
  roomOrThrow(roomId).name = name;
  changed();
}

export async function transferOwner(roomId: string, userId: string) {
  if (REMOTE) return write(() => R.transferOwner(roomId, userId));
  roomOrThrow(roomId).ownerId = userId;
  changed();
}

export async function kickMember(roomId: string, userId: string) {
  if (REMOTE) return write(() => R.kickMember(roomId, userId));
  const room = roomOrThrow(roomId);
  room.members = room.members.filter((m) => m.userId !== userId);
  changed();
}

export async function leaveRoom(roomId: string) {
  if (REMOTE) return write(() => R.leaveRoom(roomId));
  const room = roomOrThrow(roomId);
  room.members = room.members.filter((m) => m.userId !== db.ME);
  changed();
}

export async function deleteRoom(roomId: string) {
  if (REMOTE) return write(() => R.deleteRoom(roomId));
  const i = db.rooms.findIndex((r) => r.id === roomId);
  if (i >= 0) db.rooms.splice(i, 1);
  changed();
}

// ---------- 알림 ----------

export async function getNotifications(): Promise<(AppNotification & { roomName: string; photo?: string; postAt?: number; textOnly?: boolean })[]> {
  guardNetwork();
  await pull();
  return wait(
    db.notifications
      .filter((n) => db.rooms.some((r) => r.id === n.roomId && myMembership(r)) && !(n.actorId && db.blocked.includes(n.actorId)))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((n) => ({
        ...n,
        roomName: db.rooms.find((r) => r.id === n.roomId)?.name ?? '',
        // 오른쪽 작은 사진(사진에 관한 알림만, 지워진 사진은 없음)
        photo: db.posts.find((p) => p.id === n.postId && !p.deleted)?.photo,
        // 그 사진을 올린 시각(새 사진 알림을 기록일별로 묶을 때)
        postAt: db.posts.find((p) => p.id === n.postId)?.createdAt,
        // 글만 올린 것(묶음 문구 "글 N개", 12/24)
        textOnly: !!db.posts.find((p) => p.id === n.postId)?.textOnly,
      })),
  );
}

/**
 * 화면에서 직접 본 것의 알림을 읽음으로 (12/26 이용자 의견 "알림 눌러서 봐도 색 안 바뀜").
 * 알림 목록을 거치지 않고 푸시·룸·사진으로 바로 열어도 같은 걸 다시 "안 읽음"으로 보여 주지 않게.
 * 이미 다 읽었으면 서버를 부르지 않는다.
 */
async function markSeenWhere(match: (n: AppNotification) => boolean) {
  const ids = db.notifications.filter((n) => !n.read && match(n)).map((n) => n.id);
  if (!ids.length) return;
  if (REMOTE) return write(() => R.markReadMany(ids));
  db.notifications.forEach((n) => ids.includes(n.id) && (n.read = true));
  changed();
}

/** 사진 상세를 열었다: 그 사진의 새 사진·반응·댓글 알림 */
export function markPostSeen(postId: string) {
  return markSeenWhere((n) => n.postId === postId);
}

/** 룸을 열었다: 그 룸의 새 사진·입장 알림, 날짜로 들어왔으면 그날 저장 안내도 */
export function markRoomAlertsSeen(roomId: string, date?: string) {
  return markSeenWhere((n) => n.roomId === roomId && (n.kind === 'new_post' || n.kind === 'joined' || (n.kind === 'expiring' && !!date && n.date === date)));
}

export async function markRead(id: string) {
  if (REMOTE) return write(() => R.markRead(id));
  const n = db.notifications.find((x) => x.id === id);
  if (n && !n.read) {
    n.read = true;
    changed();
  }
}

export async function markAllRead() {
  if (REMOTE) return write(() => R.markAllRead());
  db.notifications.forEach((n) => (n.read = true));
  changed();
}

export function useUnreadCount() {
  return useSyncExternalStore(subscribe, () => unreadSnap, () => unreadSnap);
}

// ---------- 내 정보 ----------

export async function getMe(): Promise<User & { roomCount: number; ownedCount: number }> {
  await pull();
  const me = userById(db.ME);
  return wait({
    ...me,
    roomCount: db.rooms.filter((r) => myMembership(r)).length,
    ownedCount: db.rooms.filter((r) => r.ownerId === db.ME).length,
  });
}

/** 내 일주일: 보이는 7일(오래된 날 → 오늘) 날마다 내가 올린 사진 중 가장 최근 한 장 */
export async function getMyWeek(): Promise<{ date: RecordDate; post?: { id: string; photo: string; text?: string; paper?: number; align?: Align }; count: number }[]> {
  await pull();
  const dates = [...visibleDates(now())].reverse();
  const mine = db.posts.filter((p) => p.authorId === db.ME && db.rooms.some((r) => r.id === p.roomId && canView(p, r))).sort((a, b) => b.createdAt - a.createdAt);
  return wait(
    dates.map((date) => {
      const day = mine.filter((p) => recordDateOf(p.createdAt) === date);
      // 여러 룸에 같이 올린 한 장은 1로 센다: 사진은 주소, 글은 글+시각으로
      return { date, post: day[0] && { id: day[0].id, photo: day[0].photo, ...(day[0].textOnly ? { text: day[0].message, paper: day[0].paper, align: day[0].align } : {}) }, count: new Set(day.map((p) => (p.textOnly ? `t:${p.createdAt}:${p.message}` : p.photo))).size };
    }),
  );
}

export async function updateProfile(name: string) {
  if (REMOTE) return write(() => R.updateProfile(name));
  const me = db.users.find((u) => u.id === db.ME)!;
  me.name = name;
  changed();
}

/** 프로필 사진 바꾸기(고른 사진 주소) · 지우기(null). 가짜 데이터에서는 고른 사진을 그대로 보여 준다 */
export async function setAvatar(uri: string | null) {
  if (REMOTE) return write(() => R.setAvatar(uri));
  const me = db.users.find((u) => u.id === db.ME)!;
  if (uri) me.photo = uri;
  else delete me.photo;
  changed();
}

/** 룸 대표 사진 바꾸기(고른 사진 주소) · 지우기(null). 방장만 */
export async function setRoomCover(roomId: string, uri: string | null) {
  if (REMOTE) return write(() => R.setRoomCover(roomId, uri));
  const room = db.rooms.find((r) => r.id === roomId)!;
  if (room.ownerId !== db.ME) throw new ApiError('방장만 바꿀 수 있어요');
  if (uri) room.cover = uri;
  else delete room.cover;
  changed();
}

// ---------- 알림 설정·웹 푸시 구독 (12/18). 가짜 데이터에서는 이 기기 안에서만 기억한다 ----------

export type NotifyPrefs = { new_post: boolean; reaction: boolean; expiring: boolean };
let mockPrefs: NotifyPrefs = { new_post: true, reaction: true, expiring: true };
export async function getNotifyPrefs(): Promise<NotifyPrefs> {
  if (REMOTE) return R.getNotifyPrefs();
  return wait({ ...mockPrefs });
}
export async function setNotifyPrefs(p: NotifyPrefs) {
  if (REMOTE) return R.setNotifyPrefs(p);
  mockPrefs = { ...p };
}
/**
 * 룸마다 알림 끄기(12/26): 끄면 그 룸의 폰 알림만 안 온다(앱 안 알림은 그대로).
 * null = 아직 이 기능이 없는 DB(마이그레이션 20261226040000 전): 화면은 스위치를 숨긴다
 */
const mockMuted = new Set<string>();
export async function getRoomMuted(roomId: string): Promise<boolean | null> {
  if (!REMOTE) return wait(mockMuted.has(roomId));
  try {
    return (await R.getMutedRooms()).includes(roomId);
  } catch {
    return null;
  }
}
export async function setRoomMuted(roomId: string, on: boolean) {
  if (REMOTE) return R.setRoomMuted(roomId, on);
  if (on) mockMuted.add(roomId);
  else mockMuted.delete(roomId);
}

export async function savePushSubscription(endpoint: string, p256dh: string, auth: string) {
  if (REMOTE) return R.pushSubscribe(endpoint, p256dh, auth);
}
export async function removePushSubscription(endpoint: string) {
  if (REMOTE) return R.pushUnsubscribe(endpoint);
}

// 관리자 기능은 앱에 없다(12/17 관리자 전용 웹 admin-web/로 옮김)

// ---------- 개발용 상태 전환 ----------

export function getScenario(): DevScenario {
  return { ...db.scenario };
}

export function useScenario() {
  return useSyncExternalStore(subscribe, () => scenarioSnap, () => scenarioSnap);
}

/** 로그인. 기능 구현 단계에서 카카오·Google 로그인(Supabase Auth)으로 바뀐다. 새 가입이 막혀 있으면 새 사람은 못 들어온다 */
export async function signIn(asNew: boolean, which = 0): Promise<void> {
  guardNetwork();
  // which: 진짜 서버 개발 모드의 시험 계정 순서(A·B·C)
  if (REMOTE) return write(() => R.signIn(asNew, which));
  if (asNew && db.scenario.signupLimited) throw new ApiError('지금은 새 가입을 잠시 받지 않고 있어요. 잠시 뒤에 다시 시도해 주세요.');
  db.scenario.signedIn = true;
  changed();
  await wait(null);
}

/** 카카오·구글 로그인. 진짜 서버 웹은 그 회사 화면으로 넘어간다(돌아오면 /auth/callback). 가짜 데이터는 바로 로그인 */
export async function signInSocial(provider: R.SocialProvider, next: string): Promise<void> {
  guardNetwork();
  if (REMOTE) return R.signInSocial(provider, next);
  return signIn(true);
}

/** 처음 프로필 이름 칸에 미리 넣을 값: 카카오 닉네임·구글 이름(바꿀 수 있음, 12자까지) */
export function suggestedName(max: number) {
  return REMOTE ? Array.from(R.providerName()).slice(0, max).join('').trim() : '';
}

let finishing: Promise<{ result: 'signedUp' | 'new' | 'none'; next: string | null; failed: boolean }> | undefined;
/**
 * 소셜 로그인에서 돌아왔을 때: 세션을 만들고 가입(약관·이름)까지 마친 사람인지.
 * 한 번만 처리한다(개발 모드에서 화면 효과가 두 번 돌아도 일회용 코드를 두 번 쓰지 않게 같은 약속을 돌려준다)
 */
export function finishSocialSignIn() {
  finishing ??= (async () => {
    if (!REMOTE) return { result: 'signedUp' as const, next: null, failed: false };
    let next: string | null = null;
    let failed = false;
    try {
      next = await R.finishSocialSignIn();
    } catch {
      failed = true;
    }
    await R.initAuth(changed);
    await R.sync(true).catch(() => {});
    changed();
    const result = !R.signedInId() ? ('none' as const) : R.remoteDb.hasProfile ? ('signedUp' as const) : ('new' as const);
    return { result, next, failed };
  })().finally(() => setTimeout(() => (finishing = undefined), 3000));
  return finishing;
}

export function signOut() {
  if (REMOTE) {
    // 이 기기로 오던 알림을 끊고 나간다(같은 기기에 다른 사람이 로그인할 수 있어서)
    void currentEndpoint()
      .then((ep) => (ep ? R.pushUnsubscribe(ep) : undefined))
      .catch(() => {})
      .then(() => R.signOut())
      .then(changed);
    return;
  }
  db.scenario.signedIn = false;
  changed();
}

/** 계정 삭제: 진짜 서버는 Worker가 DB 정리 → 로그인 계정 삭제까지 한다 */
export async function deleteAccount() {
  if (REMOTE) return write(() => R.deleteAccount());
  signOut();
}

export function setScenario(patch: Partial<DevScenario>) {
  Object.assign(db.scenario, patch);
  changed();
}
