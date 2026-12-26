import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { getStories, markStorySaved, now, useQuery, type StoryListItem } from '@/data/api';
import { dayTitle, formatExpiry, isLastDay } from '@/lib/day';
import { fileName, saveStoryImage, tellSaved } from '@/lib/save';
import { Collage, Empty, ErrorBox, Screen, Skeleton, T, theme } from '@/ui/kit';
import { Sand } from '@/ui/motion';
import { pushOnce } from '@/lib/nav';

/**
 * STORY 탭 = 사라지기 전에 챙기는 곳 (12/14)
 * - 곧 사라지는 날(마지막 날)을 맨 위에, 나머지는 최신 날짜부터
 * - 카드마다 저장했으면 "저장함", 안 했으면 바로 저장하는 버튼
 * 카드 모양은 홈 룸 카드와 같은 문법(사진이 꽉 차고 아래 흰 글자). 폴라로이드는 밖으로 내보내는 STORY 이미지에만
 */
export default function Stories() {
  const q = useQuery(getStories);
  // 아주 좁은 화면(360 미만)에선 날짜까지 넣으면 두 줄로 꺾이므로 사라지는 시각만
  const narrow = useWindowDimensions().width < 360;
  const groups = new Map<string, StoryListItem[]>();
  q.data?.forEach((s) => groups.set(s.date, [...(groups.get(s.date) ?? []), s]));
  // 곧 사라지는 날을 맨 위로
  const ordered = [...groups.entries()].sort(([a], [b]) => Number(isLastDay(b, now())) - Number(isLastDay(a, now())));
  return (
    <Screen tab="stories" refresh brand tagline="STORY" back={false}>
      {q.loading && <Skeleton kind="stories" />}
      {q.error && <ErrorBox message={q.error} />}
      {q.data && q.data.length === 0 && <Empty title="아직 STORY가 없어요" />}
      {ordered.map(([date, items]) => {
        const last = isLastDay(date, now());
        return (
          <View key={date} style={{ gap: 10, paddingTop: 18 }}>
            <View style={st.head}>
              {last ? (
                <Sand>
                  <T bold style={{ fontSize: 17, color: theme.primaryText }}>
                    곧 사라져요
                  </T>
                </Sand>
              ) : (
                <T bold style={{ fontSize: 17 }}>
                  {dayTitle(date, now())}
                </T>
              )}
              {last && (
                <T small numberOfLines={1} style={{ color: theme.primaryText, fontWeight: '600', flexShrink: 1 }}>
                  {narrow ? `${formatExpiry(items[0].expiresAt)}까지` : `${dayTitle(date, now())} 기록 · ${formatExpiry(items[0].expiresAt)}까지`}
                </T>
              )}
            </View>
            <View style={st.grid}>
              {items.map((s) => (
                <StoryTile key={s.room.id} s={s} urgent={last} wide={items.length === 1} />
              ))}
            </View>
          </View>
        );
      })}
    </Screen>
  );
}

/** 그날 카드가 하나뿐이면 가로를 꽉 채운 넓은 카드(12/22, 반쪽만 차고 오른쪽이 비어 보였다) */
function StoryTile({ s, urgent, wide }: { s: StoryListItem; urgent: boolean; wide: boolean }) {
  return (
    <View style={[st.tile, wide && { width: '100%' }]}>
      {/* 높이 잡기: 앱(네이티브)은 줄바꿈 칸 안에서 % 너비 + aspectRatio를 높이로 바꾸지 않아 카드 높이가 0이 된다 */}
      <View style={{ width: '100%', aspectRatio: wide ? 16 / 10 : 4 / 5 }} />
      <Pressable onPress={() => pushOnce(`/room/${s.room.id}/story/${s.date}`)} accessibilityRole="button" accessibilityLabel={`${s.room.name} STORY`} style={({ pressed }) => [StyleSheet.absoluteFill, pressed && { opacity: 0.85 }]}>
        <Collage photos={s.picks.map((p) => (p.text ? { text: p.text, paper: p.paper, align: p.align } : p.photo))} radius={0} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.88)']} locations={[0, 0.5, 1]} style={st.shade} />
        <View style={st.info}>
          <Text numberOfLines={1} style={st.name}>
            {s.room.name}
          </Text>
          <Text style={st.meta}>{s.isPersonal ? '개인' : `${s.picks.length}명 참여`}</Text>
        </View>
      </Pressable>
      {s.saved ? (
        <View style={st.savedPill} pointerEvents="none">
          <Ionicons name="checkmark" size={12} color="#fff" />
          <Text style={st.savedText}>저장함</Text>
        </View>
      ) : (
        <Pressable
          onPress={async () => {
            // 밖으로 나가는 이미지에는 "나" 대신 실제 이름
            const ok = await saveStoryImage(
              s.picks.map((p) => ({ id: p.user.id, name: p.user.name, photo: p.photo, ...(p.text ? { text: p.text, paper: p.paper, align: p.align } : {}) })),
              s.room.name,
              s.date,
              fileName('roovi', s.room.name, s.date, 'STORY'),
            );
            if (tellSaved(ok, 'STORY를 저장했어요')) markStorySaved(s.room.id, s.date);
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${s.room.name} STORY 저장`}
          style={[st.saveBtn, urgent && { backgroundColor: theme.primary }]}>
          <Ionicons name="download-outline" size={17} color="#fff" />
        </Pressable>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  tile: { width: '48.4%', borderRadius: 18, overflow: 'hidden', backgroundColor: theme.fill },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '50%' },
  info: { position: 'absolute', left: 0, right: 44, bottom: 0, paddingHorizontal: 12, paddingBottom: 11, gap: 1 },
  name: { color: '#fff', fontSize: 16, fontWeight: '700' },
  meta: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  savedPill: { position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.5)' },
  savedText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  saveBtn: { position: 'absolute', right: 10, bottom: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
});
