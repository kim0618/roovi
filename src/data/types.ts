import type { RecordDate } from '@/lib/day';

export type User = {
  id: string;
  name: string;
  /** 프로필 사진 대신 쓰는 색 (기본 화면 단계) */
  color: string;
  photo?: string;
};

export type Membership = {
  userId: string;
  joinedAt: number;
  /** 초대 링크의 "오늘 기록도 보여 주기"로 들어왔는지 */
  includeJoinDay: boolean;
};

export type Room = {
  id: string;
  name: string;
  cover?: string;
  coverColor: string;
  ownerId: string;
  members: Membership[];
  createdAt: number;
};

export type Reaction = { emoji: string; userIds: string[] };

export type Comment = { id: string; authorId: string; text: string; createdAt: number };

export type Post = {
  id: string;
  roomId: string;
  authorId: string;
  photo: string;
  message: string;
  createdAt: number;
  reactions: Reaction[];
  comments: Comment[];
  deleted?: boolean;
  reported?: boolean;
  /** 올린 사람이 그날 STORY 사진으로 고른 것 (12/22) */
  storyPick?: boolean;
  /** 사진 없이 글만 올린 것(12/24). photo는 빈 값, 글은 message */
  textOnly?: boolean;
  /** 글 카드 종이 번호(0~5, kit TEXT_PAPERS). 사진이면 없음 */
  paper?: number;
};

export type Invite = {
  token: string;
  roomId: string;
  createdBy: string;
  expiresAt: number;
  maxUses: number;
  uses: number;
  includeToday: boolean;
  revoked?: boolean;
};

export type NotificationKind = 'new_post' | 'reaction' | 'comment' | 'expiring' | 'joined';

export type AppNotification = {
  id: string;
  kind: NotificationKind;
  roomId: string;
  postId?: string;
  date?: RecordDate;
  actorId?: string;
  text: string;
  createdAt: number;
  read: boolean;
};

export type Report = {
  id: string;
  postId: string;
  reporterId: string;
  reason: string;
  createdAt: number;
  status: 'open' | 'resolved';
};

/** 개발 화면에서 바꿀 수 있는 상태 */
export type DevScenario = {
  /** 로그인한 상태인지. 기능 구현 단계에서 진짜 세션으로 바뀐다 */
  signedIn: boolean;
  uploadBlocked: boolean;
  signupLimited: boolean;
  networkError: boolean;
  dailyLimitReached: boolean;
};
