import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { getNotifications, markAllRead, now, useQuery } from '@/data/api';
import { formatAgo } from '@/lib/day';
import { Empty, ErrorBox, Loading, Screen, T, theme } from '@/ui/kit';

/** 알림 목록: 새 사진, 반응, 댓글, 만료 하루 전 */
export default function Notifications() {
  const q = useQuery(getNotifications);
  return (
    <Screen
      back={false}
      title="알림"
      right={
        <Pressable onPress={markAllRead} hitSlop={10}>
          <T small sub>
            모두 읽음
          </T>
        </Pressable>
      }>
      {q.loading && <Loading />}
      {q.error && <ErrorBox message={q.error} />}
      {q.data?.length === 0 && <Empty title="새 알림이 없어요" />}
      {q.data?.map((n) => (
        <Pressable
          key={n.id}
          onPress={() => {
            if (n.kind === 'expiring' && n.date) router.push(`/room/${n.roomId}?date=${n.date}`);
            else if (n.postId) router.push(`/post/${n.postId}`);
            else router.push(`/room/${n.roomId}`);
          }}
          style={({ pressed }) => [
            { flexDirection: 'row', gap: 10, paddingVertical: 10 },
            pressed && { opacity: 0.6 },
          ]}>
          <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: n.read ? 'transparent' : theme.primary }} />
          <View style={{ flex: 1, gap: 2 }}>
            <T style={n.kind === 'expiring' ? { fontWeight: '600' } : undefined}>{n.text}</T>
            <T small faint>
              {n.roomName} · {formatAgo(n.createdAt, now())}
            </T>
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}
