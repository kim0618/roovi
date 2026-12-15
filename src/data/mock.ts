// 기본 화면 단계의 가짜 데이터. 기능 구현 단계에서 api.ts 안쪽만 Supabase로 바꾼다.
// 화면은 이 파일을 직접 부르지 않는다.

import { kst } from '@/lib/day';

import type { AppNotification, DevScenario, Invite, Post, Report, Room, User } from './types';

/** 가짜 "지금": 2026-12-16(수) 21:30 KST */
export const MOCK_NOW = kst(2026, 12, 16, 21, 30);

export const ME = 'me';

export const users: User[] = [
  { id: 'me', name: '준호', color: '#8a8f98' },
  { id: 'jimin', name: '지민', color: '#c98b6b' },
  { id: 'hyunwoo', name: '현우', color: '#6b8fc9' },
  { id: 'sora', name: '소라', color: '#9b7bc0' },
  { id: 'mom', name: '엄마', color: '#c96b8a' },
  { id: 'dad', name: '아빠', color: '#6bb09b' },
  { id: 'seoyeon', name: '서연', color: '#c0a35a' },
  // 가득 찬 룸(r7) 예시용
  { id: 'minji', name: '민지', color: '#b0806b' },
  { id: 'taeho', name: '태호', color: '#6b9bb0' },
  { id: 'haeun', name: '하은', color: '#a07bb0' },
  { id: 'doyun', name: '도윤', color: '#7bb07f' },
];

const photo = (seed: string) => `https://picsum.photos/seed/roovi-${seed}/600/750`;

export const rooms: Room[] = [
  {
    id: 'r1',
    name: '대학 동기',
    coverColor: '#d9cfc4',
    cover: photo('cover-r1'),
    ownerId: 'me',
    createdAt: kst(2026, 11, 2, 20),
    members: [
      { userId: 'me', joinedAt: kst(2026, 11, 2, 20), includeJoinDay: true },
      { userId: 'jimin', joinedAt: kst(2026, 11, 2, 21), includeJoinDay: false },
      { userId: 'hyunwoo', joinedAt: kst(2026, 11, 3, 9), includeJoinDay: false },
      // 소라는 12/14 오후에 들어옴: 그 전 사진은 소라에게 안 보인다
      { userId: 'sora', joinedAt: kst(2026, 12, 14, 15), includeJoinDay: false },
    ],
  },
  {
    id: 'r2',
    name: '우리 가족',
    coverColor: '#cfd9c4',
    cover: photo('cover-r2'),
    ownerId: 'mom',
    createdAt: kst(2026, 10, 20, 10),
    members: [
      { userId: 'mom', joinedAt: kst(2026, 10, 20, 10), includeJoinDay: true },
      { userId: 'dad', joinedAt: kst(2026, 10, 20, 11), includeJoinDay: false },
      { userId: 'me', joinedAt: kst(2026, 10, 20, 12), includeJoinDay: false },
    ],
  },
  {
    id: 'r3',
    name: '나만의 기록',
    coverColor: '#e3e3e3',
    ownerId: 'me',
    createdAt: kst(2026, 11, 10, 8),
    members: [{ userId: 'me', joinedAt: kst(2026, 11, 10, 8), includeJoinDay: true }],
  },
  {
    id: 'r4',
    name: '주말 러닝',
    coverColor: '#c4d3d9',
    cover: photo('cover-r4'),
    ownerId: 'seoyeon',
    createdAt: kst(2026, 12, 1, 7),
    members: [
      { userId: 'seoyeon', joinedAt: kst(2026, 12, 1, 7), includeJoinDay: true },
      { userId: 'jimin', joinedAt: kst(2026, 12, 1, 8), includeJoinDay: false },
      // 나는 오늘 오후 2시에 초대로 들어옴 ("오늘 기록도 보여 주기" 꺼짐)
      { userId: 'me', joinedAt: kst(2026, 12, 16, 14), includeJoinDay: false },
    ],
  },
  {
    id: 'r5',
    name: '제주 여행',
    coverColor: '#e6dcc8',
    ownerId: 'me',
    createdAt: kst(2026, 12, 16, 20),
    members: [{ userId: 'me', joinedAt: kst(2026, 12, 16, 20), includeJoinDay: true }],
  },
  // 내가 아직 안 들어간 룸: 서연이 보낸 초대(book42)로 "들어가기" 모션을 볼 수 있게 (12/15)
  {
    id: 'r6',
    name: '독서 모임',
    coverColor: '#C4D3D9',
    ownerId: 'seoyeon',
    createdAt: kst(2026, 12, 1, 20),
    members: [
      { userId: 'seoyeon', joinedAt: kst(2026, 12, 1, 20), includeJoinDay: true },
      { userId: 'sora', joinedAt: kst(2026, 12, 2, 9), includeJoinDay: false },
    ],
  },
  // 10명이 다 찬 룸: 초대받아도 "룸이 가득 찼어요" (12/15)
  {
    id: 'r7',
    name: '동아리',
    coverColor: '#D9C9B8',
    ownerId: 'minji',
    createdAt: kst(2026, 12, 3, 20),
    members: ['minji', 'taeho', 'haeun', 'doyun', 'jimin', 'hyunwoo', 'sora', 'mom', 'dad', 'seoyeon'].map((userId, i) => ({ userId, joinedAt: kst(2026, 12, 3, 20 + (i % 3)), includeJoinDay: true })),
  },
];

let seq = 0;
function post(roomId: string, authorId: string, d: number, h: number, min: number, message: string, extra: Partial<Post> = {}): Post {
  seq += 1;
  const id = `p${seq}`;
  return {
    id,
    roomId,
    authorId,
    photo: photo(id),
    message,
    createdAt: kst(2026, 12, d, h, min),
    reactions: [],
    comments: [],
    ...extra,
  };
}

export const posts: Post[] = [
  // 대학 동기: 7일 내내 활발, 12/10은 마지막 날(오늘 밤 새벽 4시에 사라짐)
  post('r1', 'jimin', 10, 12, 20, '오늘 점심 🍜', { reactions: [{ emoji: '❤️', userIds: ['me', 'hyunwoo'] }] }),
  post('r1', 'me', 10, 19, 5, '퇴근길 노을'),
  post('r1', 'hyunwoo', 11, 1, 30, '새벽 야근 중...', { comments: [{ id: 'c1', authorId: 'jimin', text: '고생한다 ㅠ', createdAt: kst(2026, 12, 11, 8) }] }),
  post('r1', 'jimin', 12, 9, 0, '출근 커피'),
  post('r1', 'hyunwoo', 12, 13, 10, '회사 앞 고양이'),
  post('r1', 'me', 12, 22, 40, '오늘 산 책'),
  post('r1', 'jimin', 14, 11, 0, '브런치'),
  post('r1', 'sora', 14, 18, 30, '드디어 들어왔다 👋', { reactions: [{ emoji: '🎉', userIds: ['me', 'jimin', 'hyunwoo'] }] }),
  post('r1', 'hyunwoo', 14, 20, 0, '헬스 끝'),
  post('r1', 'me', 15, 8, 30, '비 온다'),
  post('r1', 'sora', 15, 12, 45, '점심은 김밥'),
  post('r1', 'jimin', 15, 23, 50, '야식 참는 중', { reactions: [{ emoji: '❤️', userIds: ['me', 'hyunwoo', 'sora'] }] }), // 12/15 지민 2장 중 하트 많은 이 사진이 STORY 대표(마지막 사진 아님)
  post('r1', 'jimin', 16, 3, 50, '3시 50분, 아직 어제야', {
    comments: [{ id: 'c2', authorId: 'hyunwoo', text: '빨리 자', createdAt: kst(2026, 12, 16, 9) }],
  }),
  post('r1', 'jimin', 16, 12, 10, '오늘 점심 🍱', {
    reactions: [
      { emoji: '❤️', userIds: ['me', 'sora'] },
      { emoji: '😋', userIds: ['hyunwoo'] },
    ],
    comments: [{ id: 'c3', authorId: 'me', text: '맛있겠다', createdAt: kst(2026, 12, 16, 12, 30) }],
  }),
  post('r1', 'me', 16, 18, 20, '오늘도 수고했어', { reported: false, reactions: [{ emoji: '❤️', userIds: ['sora'] }] }),
  post('r1', 'hyunwoo', 16, 20, 5, '이상한 사진', { reported: true }),

  // 우리 가족: 띄엄띄엄
  post('r2', 'mom', 11, 7, 30, '아침 산책'),
  post('r2', 'dad', 13, 17, 0, '텃밭 배추 다 컸다', { reactions: [{ emoji: '👍', userIds: ['me', 'mom'] }] }),
  post('r2', 'mom', 15, 19, 0, '오늘 저녁'),
  post('r2', 'mom', 16, 10, 0, '김장 시작'),

  // 나만의 기록
  post('r3', 'me', 11, 23, 0, '일기 대신'),
  post('r3', 'me', 14, 22, 0, '이번 주 목표'),

  // 주말 러닝: 내가 들어오기 전 사진(안 보여야 함)과 들어온 뒤 사진
  post('r4', 'seoyeon', 13, 7, 0, '한강 10km'),
  post('r4', 'jimin', 16, 8, 0, '아침 러닝 (내가 들어오기 전)'),
  post('r4', 'seoyeon', 16, 19, 30, '저녁 러닝 같이 할 사람'),
];

export const invites: Invite[] = [
  {
    token: 'abc123',
    roomId: 'r1',
    createdBy: 'me',
    expiresAt: MOCK_NOW + 2 * 24 * 60 * 60 * 1000,
    maxUses: 5,
    uses: 1,
    includeToday: false,
  },
  {
    token: 'book42',
    roomId: 'r6',
    createdBy: 'seoyeon',
    expiresAt: MOCK_NOW + 24 * 60 * 60 * 1000,
    maxUses: 5,
    uses: 1,
    includeToday: false,
  },
  {
    token: 'expired1',
    roomId: 'r6',
    createdBy: 'seoyeon',
    expiresAt: MOCK_NOW - 60 * 60 * 1000,
    maxUses: 3,
    uses: 1,
    includeToday: false,
  },
  {
    token: 'full1',
    roomId: 'r7',
    createdBy: 'minji',
    expiresAt: MOCK_NOW + 24 * 60 * 60 * 1000,
    maxUses: 5,
    uses: 2,
    includeToday: false,
  },
  {
    token: 'usedup1',
    roomId: 'r6',
    createdBy: 'seoyeon',
    expiresAt: MOCK_NOW + 24 * 60 * 60 * 1000,
    maxUses: 3,
    uses: 3,
    includeToday: false,
  },
];

export const notifications: AppNotification[] = [
  { id: 'n1', kind: 'new_post', roomId: 'r4', actorId: 'seoyeon', postId: 'p25', text: '서연님이 주말 러닝에 사진을 올렸어요', createdAt: kst(2026, 12, 16, 19, 30), read: false },
  { id: 'n2', kind: 'reaction', roomId: 'r1', actorId: 'sora', postId: 'p15', text: '소라님이 내 사진에 ❤️를 남겼어요', createdAt: kst(2026, 12, 16, 18, 40), read: false },
  { id: 'n3', kind: 'expiring', roomId: 'r1', date: '2026-12-10', text: '대학 동기 12/10 사진이 내일 새벽 4시에 사라져요', createdAt: kst(2026, 12, 16, 4, 0), read: false },
  { id: 'n4', kind: 'joined', roomId: 'r4', actorId: 'me', text: '주말 러닝에 들어왔어요', createdAt: kst(2026, 12, 16, 14, 0), read: true },
  { id: 'n5', kind: 'comment', roomId: 'r1', actorId: 'hyunwoo', postId: 'p13', text: '현우님이 댓글을 남겼어요: 빨리 자', createdAt: kst(2026, 12, 16, 9, 0), read: true },
];

export const reports: Report[] = [
  { id: 'rep1', postId: 'p16', reporterId: 'sora', reason: '불쾌한 사진', createdAt: kst(2026, 12, 16, 20, 30), status: 'open' },
];

export const blocked: string[] = [];

/** 사진별로 STORY 대표 사진을 바꿨을 때 기록: key = `${roomId}:${date}:${userId}` */
export const storyPicks: Record<string, string> = {};
/** 들어가 본 룸 (홈 "새 사진 N" 뱃지 지우기) */
export const seenRooms: string[] = [];

/** 내가 기기에 저장한 STORY: key = `${roomId}:${date}` (실제로는 기기에만 기록) */
export const storySaves: Record<string, true> = { 'r1:2026-12-14': true };

export const scenario: DevScenario = {
  signedIn: false,
  uploadBlocked: false,
  signupLimited: false,
  networkError: false,
  dailyLimitReached: false,
};

export const usage = {
  r2StorageGB: 1.2,
  r2StorageLimitGB: 10,
  workersRequestsToday: 18400,
  workersLimit: 100000,
  dbMB: 42,
  dbLimitMB: 500,
  users: 37,
  dau: 14,
  activeRooms: 9,
};

/** 오늘 내가 올린 사진 수 (하루 10장 제한) */
export const quota = { used: 3, limit: 10 };
