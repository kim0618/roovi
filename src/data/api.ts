// 화면이 부르는 유일한 데이터 입구.
// 지금은 가짜 데이터(mock.ts)를 메모리에서 바꾸고, 기능 구현 단계에서 이 파일 안쪽만 Supabase·Worker 호출로 바꾼다.
// 권한 판단(들어온 뒤 사진만, 만료, 삭제)은 나중에 DB·Worker가 하지만, 화면 확인을 위해 여기서 같은 규칙을 흉내 낸다.

import { useEffect, useState, useSyncExternalStore } from 'react';

import { dayStartOf, expiresAtOf, recordDateOf, visibleDates, type RecordDate } from '@/lib/day';

import * as db from './mock';
import type { AppNotification, Comment, DevScenario, Invite, Membership, Post, Room, User } from './types';

// ---------- 변경 알림 (화면 새로 그리기) ----------

let version = 0;
const listeners = new Set<() => void>();
// 화면이 직접 읽는 값은 바뀔 때마다 새 객체로 만들어 둔다 (같은 객체를 고쳐 쓰면 화면이 못 알아챔)
let scenarioSnap: DevScenario = { ...db.scenario };
let unreadSnap = db.notifications.filter((n) => !n.read).length;
function changed() {
  version += 1;
  scenarioSnap = { ...db.scenario };
  unreadSnap = db.notifications.filter((n) => !n.read).length;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export class ApiError extends Error {}

function guardNetwork() {
  if (db.scenario.networkError) throw new ApiError('연결이 끊겼어요. 잠시 후 다시 시도해 주세요.');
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
const wait = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), 60));

// ---------- 공통 ----------

export const now = () => db.MOCK_NOW;
export const meId = () => db.ME;

export function userById(id: string): User {
  return db.users.find((u) => u.id === id) ?? { id, name: '알 수 없음', color: '#bbb' };
}

function myMembership(room: Room): Membership | undefined {
  return room.members.find((m) => m.userId === db.ME);
}

/** 이 사진을 지금 내가 볼 수 있는가 (나중에 Worker의 can_view와 같은 규칙) */
function canView(p: Post, room: Room): boolean {
  if (p.deleted) return false;
  if (db.blocked.includes(p.authorId)) return false;
  const m = myMembership(room);
  if (!m) return false;
  const date = recordDateOf(p.createdAt);
  if (expiresAtOf(date) <= now()) return false;
  const visibleFrom = m.includeJoinDay ? dayStartOf(recordDateOf(m.joinedAt)) : m.joinedAt;
  return p.createdAt >= visibleFrom;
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
  lastPost?: { author: User; message: string; createdAt: number };
  /** 볼 수 있는 사진 최신순 (홈 목록에 가로로 보여 준다) */
  recent: { id: string; photo: string }[];
  /** 볼 수 있는 사진 전체 수 */
  photoCount: number;
  unseen: number;
};

export async function getRooms(): Promise<RoomSummary[]> {
  guardNetwork();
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
        lastPost: last && { author: userById(last.authorId), message: last.message, createdAt: last.createdAt },
        recent: [...visible].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8).map((p) => ({ id: p.id, photo: p.photo })),
        photoCount: visible.length,
        unseen: room.id === 'r4' ? 1 : room.id === 'r1' ? 2 : 0,
      };
    });
  list.sort((a, b) => (b.lastPost?.createdAt ?? b.room.createdAt) - (a.lastPost?.createdAt ?? a.room.createdAt));
  return wait(list);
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
  const room = roomOrThrow(id);
  const me = myMembership(room)!;
  const today = recordDateOf(now());
  const visible = db.posts.filter((p) => p.roomId === room.id && canView(p, room));
  const days = visibleDates(now()).map((date) => ({
    date,
    expiresAt: expiresAtOf(date),
    posts: visible.filter((p) => recordDateOf(p.createdAt) === date).sort((a, b) => b.createdAt - a.createdAt),
    closed: date !== today,
  }));
  const members = room.members.map((m) => ({
    user: userById(m.userId),
    isOwner: room.ownerId === m.userId,
    joinedAt: m.joinedAt,
    // 내가 볼 수 있는 사진 기준 (들어오기 전 사진으로 "올림" 표시가 생기지 않게)
    postedToday: visible.some((p) => p.authorId === m.userId && recordDateOf(p.createdAt) === today),
  }));
  const joinedMidway = !me.includeJoinDay && recordDateOf(me.joinedAt) >= visibleDates(now())[6];
  const visibleFrom = me.includeJoinDay ? dayStartOf(recordDateOf(me.joinedAt)) : me.joinedAt;
  return wait({ room, members, me, joinedMidway, visibleFrom, days });
}

// ---------- 사진 상세 ----------

export type PostDetail = { post: Post; room: Room; author: User; date: RecordDate; expiresAt: number; dayPostIds: string[] };

export async function getPost(id: string): Promise<PostDetail> {
  guardNetwork();
  const post = db.posts.find((p) => p.id === id);
  const room = post && db.rooms.find((r) => r.id === post.roomId);
  if (!post || !room || !canView(post, room)) throw new ApiError('사진을 볼 수 없어요. 삭제됐거나 기간이 지났어요.');
  const date = recordDateOf(post.createdAt);
  const dayPostIds = db.posts
    .filter((p) => p.roomId === room.id && canView(p, room) && recordDateOf(p.createdAt) === date)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => p.id);
  return wait({ post, room, author: userById(post.authorId), date, expiresAt: expiresAtOf(date), dayPostIds });
}

export async function toggleReaction(postId: string, emoji: string) {
  const post = db.posts.find((p) => p.id === postId)!;
  let r = post.reactions.find((x) => x.emoji === emoji);
  if (!r) {
    r = { emoji, userIds: [] };
    post.reactions.push(r);
  }
  r.userIds = r.userIds.includes(db.ME) ? r.userIds.filter((u) => u !== db.ME) : [...r.userIds, db.ME];
  post.reactions = post.reactions.filter((x) => x.userIds.length > 0);
  changed();
}

export async function addComment(postId: string, text: string) {
  const post = db.posts.find((p) => p.id === postId)!;
  const c: Comment = { id: `c${Date.now()}`, authorId: db.ME, text, createdAt: now() };
  post.comments = [...post.comments, c];
  changed();
}

export async function deletePost(postId: string) {
  const post = db.posts.find((p) => p.id === postId)!;
  post.deleted = true;
  changed();
}

export async function reportPost(postId: string, reason: string) {
  db.reports.push({ id: `rep${Date.now()}`, postId, reporterId: db.ME, reason, createdAt: now(), status: 'open' });
  const post = db.posts.find((p) => p.id === postId);
  if (post) post.reported = true;
  changed();
}

export async function blockUser(userId: string) {
  if (!db.blocked.includes(userId)) db.blocked.push(userId);
  changed();
}

export async function unblockUser(userId: string) {
  const i = db.blocked.indexOf(userId);
  if (i >= 0) db.blocked.splice(i, 1);
  changed();
}

export async function getBlocked(): Promise<User[]> {
  return wait(db.blocked.map(userById));
}

// ---------- STORY ----------

export type StoryEntry = { user: User; pick: Post; choices: Post[] };
export type StoryDetail = { room: Room; date: RecordDate; expiresAt: number; entries: StoryEntry[]; joinedMidway: boolean };

export async function getStory(roomId: string, date: RecordDate): Promise<StoryDetail> {
  guardNetwork();
  const room = roomOrThrow(roomId);
  const me = myMembership(room)!;
  const dayPosts = db.posts
    .filter((p) => p.roomId === roomId && canView(p, room) && recordDateOf(p.createdAt) === date)
    .sort((a, b) => a.createdAt - b.createdAt);
  const authors = [...new Set(dayPosts.map((p) => p.authorId))];
  const entries = authors.slice(0, 10).map((uid) => {
    const choices = dayPosts.filter((p) => p.authorId === uid);
    const pickedId = db.storyPicks[`${roomId}:${date}:${uid}`];
    return { user: userById(uid), choices, pick: choices.find((c) => c.id === pickedId) ?? choices[choices.length - 1] };
  });
  const joinedMidway = !me.includeJoinDay && recordDateOf(me.joinedAt) === date;
  return wait({ room, date, expiresAt: expiresAtOf(date), entries, joinedMidway });
}

export async function setStoryPick(roomId: string, date: RecordDate, userId: string, postId: string) {
  db.storyPicks[`${roomId}:${date}:${userId}`] = postId;
  changed();
}

// ---------- 올리기 ----------

export type UploadState = { used: number; limit: number; blocked: boolean };

export async function getUploadState(): Promise<UploadState> {
  guardNetwork();
  return wait({
    used: db.scenario.dailyLimitReached ? db.quota.limit : db.quota.used,
    limit: db.quota.limit,
    blocked: db.scenario.uploadBlocked,
  });
}

export async function uploadPost(photo: string, roomIds: string[], message: string) {
  guardNetwork();
  if (db.scenario.uploadBlocked) throw new ApiError('지금은 사진을 올릴 수 없어요. 잠시 후 다시 시도해 주세요.');
  if (db.scenario.dailyLimitReached || db.quota.used >= db.quota.limit) throw new ApiError('오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.');
  roomIds.forEach((roomId, i) => {
    db.posts.push({
      id: `new${Date.now()}${i}`,
      roomId,
      authorId: db.ME,
      photo,
      message,
      createdAt: now(),
      reactions: [],
      comments: [],
    });
  });
  db.quota.used += 1;
  changed();
}

export async function getMyRooms(): Promise<Room[]> {
  return wait(db.rooms.filter((r) => myMembership(r)));
}

// ---------- 룸 만들기·초대·관리 ----------

export async function createRoom(name: string): Promise<Room> {
  guardNetwork();
  const mine = db.rooms.filter((r) => r.ownerId === db.ME).length;
  if (mine >= 5) throw new ApiError('룸은 5개까지 만들 수 있어요.');
  const room: Room = {
    id: `r${Date.now()}`,
    name,
    coverColor: '#e3e3e3',
    ownerId: db.ME,
    createdAt: now(),
    members: [{ userId: db.ME, joinedAt: now(), includeJoinDay: true }],
  };
  db.rooms.push(room);
  changed();
  return room;
}

export async function getInvites(roomId: string): Promise<Invite[]> {
  return wait(db.invites.filter((i) => i.roomId === roomId && !i.revoked));
}

export async function createInvite(roomId: string, opts: { hours: number; maxUses: number; includeToday: boolean }): Promise<Invite> {
  guardNetwork();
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
  const inv = db.invites.find((i) => i.token === token);
  if (inv) inv.revoked = true;
  changed();
}

export type InviteView =
  | { status: 'ok'; invite: Invite; room: Room; inviter: User; memberCount: number; alreadyMember: boolean }
  | { status: 'expired' | 'used_up' | 'not_found' | 'room_full' };

export async function getInvite(token: string): Promise<InviteView> {
  guardNetwork();
  const invite = db.invites.find((i) => i.token === token && !i.revoked);
  if (!invite) return wait({ status: 'not_found' as const });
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
  const v = await getInvite(token);
  if (v.status !== 'ok') throw new ApiError('초대 링크를 쓸 수 없어요.');
  if (!v.alreadyMember) {
    v.room.members.push({ userId: db.ME, joinedAt: now(), includeJoinDay: v.invite.includeToday });
    v.invite.uses += 1;
    changed();
  }
  return v.room.id;
}

export async function renameRoom(roomId: string, name: string) {
  roomOrThrow(roomId).name = name;
  changed();
}

export async function transferOwner(roomId: string, userId: string) {
  roomOrThrow(roomId).ownerId = userId;
  changed();
}

export async function kickMember(roomId: string, userId: string) {
  const room = roomOrThrow(roomId);
  room.members = room.members.filter((m) => m.userId !== userId);
  changed();
}

export async function leaveRoom(roomId: string) {
  const room = roomOrThrow(roomId);
  room.members = room.members.filter((m) => m.userId !== db.ME);
  changed();
}

export async function deleteRoom(roomId: string) {
  const i = db.rooms.findIndex((r) => r.id === roomId);
  if (i >= 0) db.rooms.splice(i, 1);
  changed();
}

// ---------- 알림 ----------

export async function getNotifications(): Promise<(AppNotification & { roomName: string })[]> {
  guardNetwork();
  return wait(
    [...db.notifications]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((n) => ({ ...n, roomName: db.rooms.find((r) => r.id === n.roomId)?.name ?? '' })),
  );
}

export async function markAllRead() {
  db.notifications.forEach((n) => (n.read = true));
  changed();
}

export function useUnreadCount() {
  return useSyncExternalStore(subscribe, () => unreadSnap, () => unreadSnap);
}

// ---------- 내 정보 ----------

export async function getMe(): Promise<User & { roomCount: number; ownedCount: number }> {
  const me = userById(db.ME);
  return wait({
    ...me,
    roomCount: db.rooms.filter((r) => myMembership(r)).length,
    ownedCount: db.rooms.filter((r) => r.ownerId === db.ME).length,
  });
}

export async function updateProfile(name: string) {
  const me = db.users.find((u) => u.id === db.ME)!;
  me.name = name;
  changed();
}

// ---------- 관리자 ----------

export async function getAdmin() {
  return wait({
    usage: { ...db.usage },
    scenario: { ...db.scenario },
    reports: db.reports.map((r) => {
      const post = db.posts.find((p) => p.id === r.postId);
      return { ...r, post, author: post && userById(post.authorId), reporter: userById(r.reporterId) };
    }),
  });
}

export async function resolveReport(id: string, action: 'keep' | 'remove') {
  const r = db.reports.find((x) => x.id === id);
  if (!r) return;
  r.status = 'resolved';
  if (action === 'remove') {
    const p = db.posts.find((x) => x.id === r.postId);
    if (p) p.deleted = true;
  }
  changed();
}

// ---------- 개발용 상태 전환 ----------

export function getScenario(): DevScenario {
  return { ...db.scenario };
}

export function useScenario() {
  return useSyncExternalStore(subscribe, () => scenarioSnap, () => scenarioSnap);
}

/** 로그인. 기능 구현 단계에서 카카오·Google 로그인(Supabase Auth)으로 바뀐다. 새 가입이 막혀 있으면 새 사람은 못 들어온다 */
export async function signIn(asNew: boolean): Promise<void> {
  guardNetwork();
  if (asNew && db.scenario.signupLimited) throw new ApiError('지금은 새 가입을 잠시 받지 않고 있어요. 잠시 뒤에 다시 시도해 주세요.');
  db.scenario.signedIn = true;
  changed();
  await wait(null);
}

export function signOut() {
  db.scenario.signedIn = false;
  changed();
}

export function setScenario(patch: Partial<DevScenario>) {
  Object.assign(db.scenario, patch);
  changed();
}
