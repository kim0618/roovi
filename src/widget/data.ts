import { getRooms, meId } from '@/data/api';

import type { RoomWidgetData } from './RoomWidget';

/** 위젯에 보여 줄 룸 = 볼 사진이 있는 룸 중 가장 최근에 올라온 곳(홈 목록 맨 위와 같은 순서) */
export async function loadRoomWidgetData(): Promise<RoomWidgetData | null> {
  const rooms = await getRooms().catch(() => []);
  const r = rooms.find((x) => x.recent.length > 0);
  if (!r) return null;
  const who = r.lastPost ? (r.lastPost.author.id === meId() ? '나' : r.lastPost.author.name) : '';
  return {
    roomId: r.room.id,
    roomName: r.room.name,
    photo: r.recent.find((x) => x.photo)?.photo ?? '',
    last: r.lastPost ? (r.lastPost.message ? `${who}: ${r.lastPost.message.replace(/\s*\n\s*/g, ' ')}` : `${who}님이 사진을 올렸어요`) : undefined,
    unseen: r.unseen,
  };
}
