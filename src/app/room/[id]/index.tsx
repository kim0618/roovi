import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getRoom, markRoomSeen, markStorySaved, meId, now, storyPickOf, useQuery, useUploadLock, type RoomDay, type RoomDetail } from '@/data/api';
import type { Post } from '@/data/types';
import { DAY, dayNumber, dayStartOf, dayTitle, formatExpiry, isLastDay, weekdayOf } from '@/lib/day';
import { Avatar, BackBtn, Collage, ErrorBox, HAND_FONT, notify, Skeleton, T, theme } from '@/ui/kit';
import { PostCard } from '@/ui/PostCard';
import { openUploadSheet } from '@/lib/startUpload';
import { Sand } from '@/ui/motion';
import { usePullRefresh } from '@/ui/pull';
import { pushOnce } from '@/lib/nav';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** 룸 화면: 멤버 줄 + 7일 띠 + 날짜별 피드 */
export default function RoomScreen() {
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const q = useQuery(() => getRoom(id), [id]);
  // 올리기가 막혔으면(10장 다 씀·차단) 버튼을 흐리게. 누르면 이유가 토스트로 뜬다
  const locked = !!useUploadLock();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const pull = usePullRefresh(true);
  const offsets = useRef<Record<string, number>>({});
  const [selected, setSelected] = useState<string | undefined>(date);

  const jump = (d: string) => {
    setSelected(d);
    const y = offsets.current[d];
    if (y !== undefined) scrollRef.current?.scrollTo({ y, animated: true }); // 날짜 머리가 맨 위에 오게
  };

  useEffect(() => markRoomSeen(id), [id]);

  useEffect(() => {
    if (date && q.data) setTimeout(() => jump(date), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, !!q.data]);

  const shown = q.data ? q.data.days.filter((day) => dayStartOf(day.date) + DAY > q.data!.visibleFrom) : [];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={['top']}>
      <View style={st.header}>
        <BackBtn />
        <T bold numberOfLines={1} style={{ flex: 1, fontSize: 17 }}>
          {q.data?.room.name ?? ''}
        </T>
        {q.data && (
          <Pressable
            onPress={() => openUploadSheet({ roomId: id, roomName: q.data!.room.name, anchor: 'top' })}
            accessibilityRole="button"
            accessibilityLabel="이 룸에 사진 올리기"
            hitSlop={6}
            style={({ pressed }) => [st.upBtn, locked && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}>
            <Ionicons name="add" size={18} color="#fff" />
            <T small bold style={{ color: '#fff' }}>
              올리기
            </T>
          </Pressable>
        )}
        <Pressable onPress={() => pushOnce(`/room/${id}/settings`)} hitSlop={10} accessibilityRole="button" accessibilityLabel="룸 설정">
          <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
        </Pressable>
      </View>

      {q.loading && <Skeleton kind="feed" />}
      {q.error && (
        <View style={{ padding: 16 }}>
          <ErrorBox message={q.error} />
        </View>
      )}
      {q.data && (
        <>
          {/* 멤버 줄·7일 띠도 사진과 같이 스크롤된다(위에 남는 건 얇은 제목 줄뿐) */}
          <View style={{ flex: 1 }} {...pull.wrapProps}>
          {pull.indicator}
          <Animated.View style={[{ flex: 1 }, pull.shift]}>
          <ScrollView ref={scrollRef} stickyHeaderIndices={shown.map((_, k) => 2 + k * 2)} contentContainerStyle={{ paddingBottom: 60 }} {...pull.scrollProps}>
            <MemberStrip d={q.data} roomId={id} />
            <DayStrip days={q.data.days} visibleFrom={q.data.visibleFrom} selected={selected} onSelect={jump} />
            {/* 들어오기 전 날은 볼 사진이 없으니 아예 빼고, 7일 띠에서도 흐리게 둔다.
                날짜 머리는 스크롤해도 위에 붙어 있게 따로 꺼낸다(stickyHeaderIndices) */}
            {shown.flatMap((day) => [
              <View key={`h${day.date}`} onLayout={(e) => (offsets.current[day.date] = e.nativeEvent.layout.y)} style={st.dayHeadWrap}>
                <DayHead day={day} />
              </View>,
              <DaySection key={day.date} roomId={id} roomName={q.data!.room.name} day={day} isPersonal={q.data!.members.length === 1} />,
            ])}
          </ScrollView>
          </Animated.View>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

/** 멤버 줄: 오늘 올린 사람은 채운 테두리, 안 올린 사람은 점선 */
function MemberStrip({ d, roomId }: { d: RoomDetail; roomId: string }) {
  return (
    <View style={st.members}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
        {d.members.map((m) => (
          <View key={m.user.id} style={{ alignItems: 'center', gap: 4, width: 52 }}>
            <Avatar user={m.user} size={40} ring={m.postedToday ? 'filled' : 'empty'} />
            <T small sub={!m.postedToday} numberOfLines={1}>
              {m.user.id === meId() ? '나' : m.user.name}
            </T>
          </View>
        ))}
        {/* 멤버 줄 끝 = 초대 (점선 동그라미) */}
        <Pressable onPress={() => pushOnce(`/room/${roomId}/invite`)} accessibilityRole="button" accessibilityLabel="초대" style={{ alignItems: 'center', gap: 4, width: 52 }}>
          <View style={st.inviteBubble}>
            <Ionicons name="person-add-outline" size={18} color={theme.sub} />
          </View>
          <T small sub>
            초대
          </T>
        </Pressable>
      </ScrollView>
    </View>
  );
}

/** 7일 띠: 왼쪽이 6일 전(곧 사라짐), 오른쪽 끝이 오늘 */
function DayStrip({ days, visibleFrom, selected, onSelect }: { days: RoomDay[]; visibleFrom: number; selected?: string; onSelect: (d: string) => void }) {
  const ordered = [...days].reverse();
  // 아주 좁은 화면(360 미만)에선 칸이 좁아 "곧 사라짐"이 아무 데서나 꺾이므로 두 줄로 나눠 둔다
  const narrow = useWindowDimensions().width < 360;
  return (
    <View style={st.strip}>
      {ordered.map((day, i) => {
        const isToday = i === ordered.length - 1;
        const last = i === 0;
        const on = selected ? selected === day.date : isToday;
        const locked = dayStartOf(day.date) + DAY <= visibleFrom; // 들어오기 전 날
        return (
          <Pressable key={day.date} disabled={locked} onPress={() => onSelect(day.date)} style={[st.cell, on && st.cellOn, locked && { opacity: 0.3 }]}>
            <T small faint={!on} style={on ? { color: '#fff' } : undefined}>
              {isToday ? '오늘' : weekdayOf(day.date)}
            </T>
            <T bold style={on ? { color: '#fff' } : undefined}>
              {dayNumber(day.date)}
            </T>
            <View style={st.dots}>
              {Array.from({ length: Math.min(day.posts.length, 4) }).map((_, k) => (
                <View key={k} style={[st.dot, on && { backgroundColor: '#fff' }]} />
              ))}
            </View>
            {last && !locked && (
              <T small center style={{ fontSize: 10, lineHeight: 12, color: on ? '#fff' : theme.primaryText }}>
                {narrow ? '곧\n사라짐' : '곧 사라짐'}
              </T>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** 날짜 머리 (스크롤하면 위에 붙는다) */
function DayHead({ day }: { day: RoomDay }) {
  const lastDay = isLastDay(day.date, now());
  return (
    <View style={st.dayHead}>
      <T bold style={{ fontSize: 17 }}>
        {dayTitle(day.date, now())}
      </T>
      {lastDay && (
        <Sand fall={10}>
          <T small style={{ color: theme.primaryText, fontWeight: '600' }}>
            곧 사라져요 · {formatExpiry(day.expiresAt)}
          </T>
        </Sand>
      )}
    </View>
  );
}

function DaySection({ roomId, roomName, day, isPersonal }: { roomId: string; roomName: string; day: RoomDay; isPersonal: boolean }) {
  const locked = !!useUploadLock();
  const title = dayTitle(day.date, now());
  const lastDay = isLastDay(day.date, now());
  const today = title === '오늘';
  return (
    <View>

      {day.closed && day.posts.length > 0 && <StoryCard roomId={roomId} roomName={roomName} day={day} isPersonal={isPersonal} lastDay={lastDay} />}

      {day.posts.length === 0 &&
        (today ? (
          <Pressable
            onPress={() => openUploadSheet({ roomId, roomName })}
            accessibilityRole="button"
            accessibilityLabel="오늘 첫 사진 올리기"
            style={({ pressed }) => [st.emptyToday, locked && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}>
            <View style={st.emptyPhoto}>
              <Ionicons name="add" size={34} color={theme.sub} />
            </View>
            <T style={{ fontFamily: HAND_FONT, fontSize: 24, color: theme.sub }}>오늘의 첫 장</T>
          </Pressable>
        ) : (
          <T small faint style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
            사진 없음
          </T>
        ))}

      {day.posts.map((p) => (
        <PostCard key={p.id} p={p} />
      ))}
    </View>
  );
}

function StoryCard({ roomId, roomName, day, isPersonal, lastDay }: { roomId: string; roomName: string; day: RoomDay; isPersonal: boolean; lastDay: boolean }) {
  // 멤버마다 자동 대표 사진(하트 가장 많은 것, 없으면 마지막) 1장
  const byAuthor = new Map<string, Post[]>();
  day.posts.forEach((p) => byAuthor.set(p.authorId, [...(byAuthor.get(p.authorId) ?? []), p]));
  const picks = [...byAuthor.values()].map((ps) => storyPickOf(roomId, day.date, ps)).slice(0, 4);
  return (
    <View style={st.story}>
      <Pressable onPress={() => pushOnce(`/room/${roomId}/story/${day.date}`)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Collage photos={picks.map((p) => p.photo)} radius={10} style={{ width: 56, height: 70 }} />
        <View style={{ flex: 1 }}>
          <T bold>{isPersonal ? '이날의 STORY' : `이날의 STORY · ${byAuthor.size}명`}</T>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.faint} />
      </Pressable>
      <View style={st.storyActions}>
        <SaveBtn
          icon="image-outline"
          label="STORY 저장"
          onPress={() => {
            markStorySaved(roomId, day.date);
            notify('STORY 한 장을 기기에 저장해요. (기능 구현 단계에서 연결)');
          }}
        />
        <View style={st.storyDivider} />
        <SaveBtn
          icon="download-outline"
          label={`하루치 저장 · ${day.posts.length}장`}
          strong={lastDay}
          onPress={() => notify(`${day.posts.length}장을 ZIP으로 저장해요.\n(기능 구현 단계에서 연결)`)}
        />
      </View>
    </View>
  );
}

/** STORY 카드 아래 저장 버튼. 마지막 날엔 하루치 저장을 루비로 강조 */
function SaveBtn({ icon, label, strong, onPress }: { icon: IconName; label: string; strong?: boolean; onPress: () => void }) {
  const color = strong ? theme.primaryText : theme.text;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [st.saveBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={17} color={color} />
      <T small bold numberOfLines={1} style={{ color }}>
        {label}
      </T>
    </Pressable>
  );
}

const st = StyleSheet.create({
  upBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 32, paddingLeft: 9, paddingRight: 12, borderRadius: 16, backgroundColor: theme.primary },
  inviteBubble: { width: 44, height: 44, marginTop: 4, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.line, alignItems: 'center', justifyContent: 'center' },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  members: { gap: 6, paddingTop: 4, paddingBottom: 10 },
  strip: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 10, gap: 1, minHeight: 66 },
  cellOn: { backgroundColor: theme.primary },
  dots: { flexDirection: 'row', gap: 2, height: 6, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: theme.sub },
  dayHeadWrap: { backgroundColor: theme.bg, paddingTop: 14, paddingBottom: 8, zIndex: 2 },
  dayHead: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  emptyToday: { marginHorizontal: 16, marginTop: 16, padding: 10, paddingBottom: 6, borderRadius: 3, borderWidth: 1.5, borderColor: theme.line, borderStyle: 'dashed', gap: 4, transform: [{ rotate: '-0.6deg' }] },
  emptyPhoto: { aspectRatio: 1.5, borderRadius: 2, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
  story: { marginHorizontal: 16, marginTop: 10, padding: 12, paddingBottom: 0, borderRadius: 14, backgroundColor: theme.fill, gap: 10 },
  storyActions: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line, marginHorizontal: -12 },
  storyDivider: { width: StyleSheet.hairlineWidth, height: 20, backgroundColor: theme.line },
  saveBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44 },
});
