import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getNotifications, markAlertsSeen, markAllRead, markRead, now, useQuery, userById } from '@/data/api';
import { formatAgo, recordDateOf } from '@/lib/day';
import { Avatar, Empty, ErrorBox, Screen, Skeleton, theme } from '@/ui/kit';
import { pushOnce } from '@/lib/nav';

/**
 * 알림 (12/15): 인스타 알림처럼 한 줄 = 왼쪽 얼굴 · 가운데 글 · 오른쪽 그 사진 작게
 * - 곧 사라지는 기록 알림은 왼쪽이 모래시계 동그라미(루비)
 * - 안 읽은 줄은 바탕을 아주 옅게, 시각은 글 끝에 이어서
 * - 12/22 같은 룸·같은 날 새 사진 알림은 한 줄로 묶는다("지아님 외 2명이 asd에 사진 5장을 올렸어요", 누르면 그날로). 탭을 열면 아래 탭 숫자는 0
 */
type Item = Awaited<ReturnType<typeof getNotifications>>[number];
type Row = Item & { ids: string[]; count: number };

function group(list: Item[]): Row[] {
  const rows: Row[] = [];
  const byKey = new Map<string, { row: Row; actors: string[]; texts: number }>();
  for (const n of list) {
    if (n.kind !== 'new_post') {
      rows.push({ ...n, ids: [n.id], count: 1 });
      continue;
    }
    const day = recordDateOf(n.postAt ?? n.createdAt);
    const key = `${n.roomId}|${day}`;
    const g = byKey.get(key);
    if (!g) {
      const row: Row = { ...n, ids: [n.id], count: 1, date: day };
      byKey.set(key, { row, actors: n.actorId ? [n.actorId] : [], texts: n.textOnly ? 1 : 0 });
      rows.push(row);
      continue;
    }
    g.row.ids.push(n.id);
    g.row.count += 1;
    if (n.textOnly) g.texts += 1;
    g.row.read = g.row.read && n.read;
    if (!g.row.photo && n.photo) g.row.photo = n.photo; // 맨 앞 사진이 지워졌으면 묶음의 다른 사진으로
    if (n.actorId && !g.actors.includes(n.actorId)) g.actors.push(n.actorId);
    const [first, ...rest] = g.actors;
    const who = `${first ? userById(first).name : '누군가'}님${rest.length ? ` 외 ${rest.length}명` : ''}`;
    // 글만 올린 것이 섞이면 "사진·글 N개", 다 글이면 "글 N개를 남겼어요"(12/24)
    g.row.text =
      g.texts === 0 ? `${who}이 ${n.roomName}에 사진 ${g.row.count}장을 올렸어요` : g.texts === g.row.count ? `${who}이 ${n.roomName}에 글 ${g.row.count}개를 남겼어요` : `${who}이 ${n.roomName}에 사진·글 ${g.row.count}개를 올렸어요`;
  }
  return rows;
}

export default function Notifications() {
  const q = useQuery(getNotifications);
  const unread = q.data?.some((n) => !n.read);
  useFocusEffect(useCallback(() => markAlertsSeen(), []));
  const rows = q.data ? group(q.data) : undefined;
  return (
    <Screen
      tab="notifications"
      refresh
      back={false}
      title="알림"
      right={
        unread ? (
          <Pressable onPress={markAllRead} hitSlop={10} accessibilityRole="button">
            <Text style={st.readAll}>모두 읽음</Text>
          </Pressable>
        ) : undefined
      }>
      {q.loading && <Skeleton kind="list" />}
      {q.error && <ErrorBox message={q.error} />}
      {q.data?.length === 0 && <Empty title="새 알림이 없어요" />}
      <View style={{ marginHorizontal: -16 }}>
        {rows?.map((n) => (
          <Pressable
            key={n.id}
            onPress={() => {
              n.ids.forEach((x) => void markRead(x));
              if ((n.kind === 'expiring' || n.count > 1) && n.date) pushOnce(`/room/${n.roomId}?date=${n.date}`);
              else if (n.postId) pushOnce(`/post/${n.postId}`);
              else pushOnce(`/room/${n.roomId}`);
            }}
            style={({ pressed }) => [st.row, !n.read && st.unread, pressed && { opacity: 0.6 }]}>
            {n.kind === 'expiring' ? (
              <View style={[st.icon, { backgroundColor: theme.primarySoft }]}>
                <Ionicons name="hourglass-outline" size={18} color={theme.primaryText} />
              </View>
            ) : n.actorId ? (
              <Avatar user={userById(n.actorId)} size={40} />
            ) : (
              <View style={st.icon}>
                <Ionicons name="albums-outline" size={18} color={theme.sub} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[st.text, n.kind === 'expiring' && { fontWeight: '700' }]} numberOfLines={3}>
                {n.text}
              </Text>
              {/* 둘째 줄은 모든 알림이 같은 모양: [룸 이름 ·] 시각 (시각이 문장 끝에서 "18시간 / 전"으로 갈라지지 않게) */}
              <Text style={st.room} numberOfLines={1}>
                {[!n.text.includes(n.roomName) && n.roomName, formatAgo(n.createdAt, now())].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {!!n.photo && <Image source={{ uri: n.photo }} style={st.thumb} contentFit="cover" />}
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  readAll: { color: theme.sub, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  unread: { backgroundColor: theme.dark ? 'rgba(200,23,58,0.07)' : 'rgba(176,16,42,0.045)' },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
  text: { color: theme.text, fontSize: 14, lineHeight: 20 },
  room: { color: theme.sub, fontSize: 12 },
  thumb: { width: 44, height: 44, borderRadius: 8, backgroundColor: theme.fill },
});
