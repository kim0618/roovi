import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getRooms, now, useQuery, type RoomSummary } from '@/data/api';
import { formatAgo } from '@/lib/day';
import { Btn, Empty, ErrorBox, Loading, Screen, T, theme } from '@/ui/kit';

/** 홈 = 룸 목록. 룸마다 최근 7일 사진을 가로로 보여 줘서 어느 룸에 뭐가 올라왔는지 바로 보인다 */
export default function Rooms() {
  const q = useQuery(getRooms);
  return (
    <Screen
      back={false}
      brand
      right={
        <Pressable onPress={() => router.push('/room/new')} hitSlop={10}>
          <T bold>+ 룸</T>
        </Pressable>
      }>
      {q.loading && <Loading />}
      {q.error && <ErrorBox message={q.error} />}
      {q.data && q.data.length === 0 && (
        <Empty
          title="아직 룸이 없어요"
          desc="룸을 만들고 가까운 사람을 초대해 보세요. 혼자 쓰는 개인 룸도 돼요."
          action={<Btn label="룸 만들기" onPress={() => router.push('/room/new')} />}
        />
      )}
      {q.data?.map((r, i) => (
        <View key={r.room.id} style={i > 0 ? st.divided : undefined}>
          <RoomRow r={r} />
        </View>
      ))}
    </Screen>
  );
}

const SHOW = 5; // 한 줄에 보여 줄 사진 수 (넘치면 마지막 칸에 +N)

function RoomRow({ r }: { r: RoomSummary }) {
  const shown = r.recent.slice(0, SHOW);
  const more = r.photoCount - shown.length;
  return (
    <Pressable onPress={() => router.push(`/room/${r.room.id}`)} style={({ pressed }) => [st.row, pressed && { opacity: 0.6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <T bold style={{ flexShrink: 1, fontSize: 17 }}>
          {r.room.name}
        </T>
        <T small faint>
          {r.isPersonal ? '개인' : r.memberCount}
        </T>
        <View style={{ flex: 1 }} />
        {r.lastPost && (
          <T small faint>
            {formatAgo(r.lastPost.createdAt, now())}
          </T>
        )}
        {r.unseen > 0 && (
          <View style={st.dot}>
            <Text style={st.dotText}>{r.unseen}</Text>
          </View>
        )}
      </View>

      {shown.length > 0 ? (
        <View style={st.strip}>
          {shown.map((p, i) => (
            <View key={p.id} style={st.thumb}>
              <Image source={{ uri: p.photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
              {i === shown.length - 1 && more > 0 && (
                <View style={st.more}>
                  <Text style={st.moreText}>+{more}</Text>
                </View>
              )}
            </View>
          ))}
        </View>
      ) : (
        <View style={[st.strip, st.emptyStrip]}>
          <T small faint>
            최근 7일 사진이 없어요
          </T>
        </View>
      )}

      {r.lastPost && (
        <T small sub numberOfLines={1}>
          {r.isPersonal ? r.lastPost.message || '사진' : `${r.lastPost.author.name}: ${r.lastPost.message || '사진'}`}
        </T>
      )}
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: { gap: 10, paddingVertical: 14 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line },
  strip: { flexDirection: 'row', gap: 4 },
  thumb: { flex: 1, maxWidth: `${100 / SHOW}%`, aspectRatio: 4 / 5, borderRadius: 8, overflow: 'hidden', backgroundColor: theme.fill },
  emptyStrip: { height: 56, borderRadius: 8, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
  more: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  moreText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  dot: { backgroundColor: theme.primary, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  dotText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
