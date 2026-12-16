import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getNotifications, markAllRead, markRead, now, useQuery, userById } from '@/data/api';
import { formatAgo } from '@/lib/day';
import { Avatar, Empty, ErrorBox, Screen, Skeleton, theme } from '@/ui/kit';
import { pushOnce } from '@/lib/nav';

/**
 * 알림 (12/15): 인스타 알림처럼 한 줄 = 왼쪽 얼굴 · 가운데 글 · 오른쪽 그 사진 작게
 * - 곧 사라지는 기록 알림은 왼쪽이 모래시계 동그라미(루비)
 * - 안 읽은 줄은 바탕을 아주 옅게, 시각은 글 끝에 이어서
 */
export default function Notifications() {
  const q = useQuery(getNotifications);
  const unread = q.data?.some((n) => !n.read);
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
        {q.data?.map((n) => (
          <Pressable
            key={n.id}
            onPress={() => {
              markRead(n.id);
              if (n.kind === 'expiring' && n.date) pushOnce(`/room/${n.roomId}?date=${n.date}`);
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
                {n.text} <Text style={st.time}>{formatAgo(n.createdAt, now())}</Text>
              </Text>
              {!n.text.includes(n.roomName) && <Text style={st.room}>{n.roomName}</Text>}
            </View>
            {n.photo && <Image source={{ uri: n.photo }} style={st.thumb} contentFit="cover" />}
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
  time: { color: theme.faint, fontSize: 12, fontWeight: '400' },
  room: { color: theme.sub, fontSize: 12 },
  thumb: { width: 44, height: 44, borderRadius: 8, backgroundColor: theme.fill },
});
