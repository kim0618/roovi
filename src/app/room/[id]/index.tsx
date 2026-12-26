import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getRoom, markRoomAlertsSeen, markRoomSeen, meId, now, storyPickOf, useQuery, useUploadLock, type RoomDay, type RoomDetail } from '@/data/api';
import type { Post } from '@/data/types';
import { DAY, dayNumber, dayStartOf, dayTitle, formatExpiry, isLastDay, weekdayOf } from '@/lib/day';
import { Avatar, BackBtn, Collage, ErrorBox, HAND_FONT, notify, POLA_PHOTO_H, shotOf, Skeleton, T, theme } from '@/ui/kit';
import { PostCard } from '@/ui/PostCard';
import { openUploadSheet } from '@/lib/startUpload';
import { Sand } from '@/ui/motion';
import { usePullRefresh } from '@/ui/pull';
import { pushOnce } from '@/lib/nav';


/** 룸 화면: 멤버 줄 + 7일 띠 + 날짜별 피드 */
export default function RoomScreen() {
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const q = useQuery(() => getRoom(id), [id]);
  // 올리기가 막혔으면(10장 다 씀·차단) 버튼을 흐리게. 누르면 이유가 토스트로 뜬다
  const locked = !!useUploadLock();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const pull = usePullRefresh(true);
  // 12/22 7일 띠가 위에 붙어 있다(스크롤해도 다른 날로 바로 감). 날짜 머리는 그냥 흘러간다
  // 날짜로 건너뛰기: 그날 날짜 머리가 띠 바로 아래에 오게. 스크롤하면 지금 보고 있는 날이 띠에 표시된다
  const offsets = useRef<Record<string, number>>({});
  const stripH = useRef(0);
  const jumpingUntil = useRef(0);
  const [selected, setSelected] = useState<string | undefined>(date);

  const jump = (d: string) => {
    setSelected(d);
    // 건너뛰는 동안 그날 사진을 미리 받기 시작한다(도착해서야 받기 시작해 1~2초 빈 칸이었음, 12/23)
    const urls = q.data?.days.find((x) => x.date === d)?.posts.map((p) => p.photo).filter(Boolean) ?? [];
    if (urls.length) void Image.prefetch(urls).catch(() => {});
    const y = offsets.current[d];
    if (y === undefined) return;
    jumpingUntil.current = Date.now() + 700;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - stripH.current), animated: true });
  };
  const track = (y: number, viewH = 0, contentH = 0) => {
    if (Date.now() < jumpingUntil.current) return;
    // 맨 아래까지 내렸으면 화면에 보이는 가장 옛날 날을 표시(맨 아래 날은 띠 밑까지 올라올 수 없어 앞날에 머물렀음)
    const atBottom = viewH > 0 && y + viewH >= contentH - 8;
    const line = atBottom ? y + viewH - 60 : y + stripH.current + 40;
    const seen = Object.entries(offsets.current)
      .filter(([, top]) => top <= line)
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    if (seen && seen !== selected) setSelected(seen);
  };

  useEffect(() => markRoomSeen(id), [id]);
  // 룸을 열어 봤으면 그 룸의 새 사진·입장 알림은 읽음(푸시로 바로 들어와도). 새로 불러올 때마다 확인하지만 안 읽은 게 없으면 서버를 안 부른다
  useEffect(() => {
    if (q.data) void markRoomAlertsSeen(id, date).catch(() => undefined);
  }, [q.data, id, date]);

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
            onPress={() => openUploadSheet({ roomId: id, anchor: 'top' })}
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
          <ScrollView
            ref={scrollRef}
            stickyHeaderIndices={[1]}
            contentContainerStyle={{ paddingBottom: 60 }}
            {...pull.scrollProps}
            scrollEventThrottle={16}
            onScroll={(e) => {
              pull.scrollProps.onScroll?.(e);
              track(e.nativeEvent.contentOffset.y, e.nativeEvent.layoutMeasurement.height, e.nativeEvent.contentSize.height);
            }}>
            <MemberStrip d={q.data} roomId={id} />
            {/* 7일 띠는 스크롤해도 위에 붙어 있다(stickyHeaderIndices) */}
            <View onLayout={(e) => (stripH.current = e.nativeEvent.layout.height)} style={st.stripWrap}>
              <DayStrip days={q.data.days} visibleFrom={q.data.visibleFrom} selected={selected} onSelect={jump} />
            </View>
            {/* 들어오기 전 날은 볼 사진이 없으니 아예 빼고, 7일 띠에서도 흐리게 둔다 */}
            {segmentsOf(shown).map((seg) =>
              seg.length > 1 ? (
                // 사진 없는 날이 이어지면 한 줄로 묶는다(12/22 시간 흐름 시험: "사진 없음" 줄이 5개 이어져 곧 사라질 날까지 한참 내려가야 했음)
                <View key={seg[0].date} onLayout={(e) => seg.forEach((d) => (offsets.current[d.date] = e.nativeEvent.layout.y))}>
                  <View style={st.dayHeadWrap}>
                    <View style={st.dayHead}>
                      <T bold style={{ fontSize: 15 }}>
                        {dayTitle(seg[seg.length - 1].date, now())} ~ {dayTitle(seg[0].date, now())}
                      </T>
                    </View>
                  </View>
                  <T small faint style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
                    사진 없음
                  </T>
                </View>
              ) : (
                <View key={seg[0].date} onLayout={(e) => (offsets.current[seg[0].date] = e.nativeEvent.layout.y)}>
                  <View style={st.dayHeadWrap}>
                    <DayHead day={seg[0]} />
                  </View>
                  <DaySection roomId={id} roomName={q.data!.room.name} day={seg[0]} isPersonal={q.data!.members.length === 1} />
                </View>
              ),
            )}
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
        {/* 12/26 얼굴을 누르면 그 사람이 이 룸에 올린 최근 7일을 스토리처럼(member/[uid]). 올린 게 없으면 알림 한 줄 */}
        {d.members.map((m) => {
          const has = d.days.some((day) => day.posts.some((p) => p.authorId === m.user.id));
          const label = m.user.id === meId() ? '나' : m.user.name;
          return (
            <Pressable
              key={m.user.id}
              onPress={() => (has ? pushOnce(`/room/${roomId}/member/${m.user.id}`) : notify(`${label === '나' ? '내가' : `${label}님이`} 최근 7일 동안 올린 사진이 없어요`))}
              accessibilityRole="button"
              accessibilityLabel={`${label} 스토리`}
              style={{ alignItems: 'center', gap: 4, width: 52 }}>
              <Avatar user={m.user} size={40} ring={m.postedToday ? 'filled' : 'empty'} />
              <T small sub={!m.postedToday} numberOfLines={1}>
                {label}
              </T>
            </Pressable>
          );
        })}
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
  return (
    <View style={st.strip}>
      {ordered.map((day, i) => {
        const isToday = i === ordered.length - 1;
        const last = i === 0;
        const on = selected ? selected === day.date : isToday;
        const locked = dayStartOf(day.date) + DAY <= visibleFrom; // 들어오기 전 날
        return (
          <Pressable key={day.date} disabled={locked} onPress={() => onSelect(day.date)} style={[st.cell, on && st.cellOn, locked && { opacity: 0.3 }]}>
            <T small faint={!on} style={[{ fontSize: 10, lineHeight: 13 }, on && { color: '#fff' }]}>
              {isToday ? '오늘' : weekdayOf(day.date)}
            </T>
            <T bold style={[{ fontSize: 14, lineHeight: 17 }, on && { color: '#fff' }]}>
              {dayNumber(day.date)}
            </T>
            {/* 점 = 그날 올린 수, 사라질 날은 점 옆에 작은 모래시계(12/24 "날짜 영역이 너무 커": 글자 한 줄을 빼서 띠를 낮춤.
                언제 사라지는지는 아래 날짜 머리 "곧 사라져요 · 12/25 새벽 4시"에 있다) */}
            <View style={st.dots}>
              {Array.from({ length: Math.min(day.posts.length, 4) }).map((_, k) => (
                <View key={k} style={[st.dot, on && { backgroundColor: '#fff' }]} />
              ))}
              {last && !locked && day.posts.length > 0 && <Ionicons name="hourglass-outline" size={9} color={on ? '#fff' : theme.primaryText} accessibilityLabel="곧 사라짐" />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** 날짜 머리 (스크롤하면 위에 붙는다) */
/** 날짜 목록을 묶음으로: 사진 있는 날·오늘은 한 날씩, 사진 없는 지난날이 이어지면 한 묶음(최신이 앞) */
function segmentsOf(days: RoomDay[]): RoomDay[][] {
  const out: RoomDay[][] = [];
  const emptyPast = (d: RoomDay) => d.posts.length === 0 && dayTitle(d.date, now()) !== '오늘';
  for (const day of days) {
    const prev = out[out.length - 1];
    if (prev && emptyPast(day) && emptyPast(prev[0])) prev.push(day);
    else out.push([day]);
  }
  return out;
}

function DayHead({ day }: { day: RoomDay }) {
  const lastDay = isLastDay(day.date, now()) && day.posts.length > 0;
  return (
    <View style={st.dayHead}>
      <T bold style={{ fontSize: 15 }}>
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
  const today = title === '오늘';
  const polaRef = useRef<ComponentRef<typeof View>>(null);
  return (
    <View>

      {day.closed && day.posts.length > 0 && <StoryCard roomId={roomId} day={day} isPersonal={isPersonal} />}

      {day.posts.length === 0 &&
        (today ? (
          <Pressable
            onPress={() => polaRef.current?.measureInWindow((x, y, w, h) => openUploadSheet({ roomId, anchor: { x, y, w, h, align: 'beside' } }))}
            accessibilityRole="button"
            accessibilityLabel="오늘 첫 사진 올리기"
            style={({ pressed }) => [st.emptyToday, locked && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}>
            <View ref={polaRef} style={st.emptyPola}>
              <View style={st.emptyPhoto}>
                <Ionicons name="add" size={22} color={theme.sub} />
              </View>
            </View>
            <T style={{ fontFamily: HAND_FONT, fontSize: 20, color: theme.sub }}>오늘의 첫 장</T>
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

function StoryCard({ roomId, day, isPersonal }: { roomId: string; day: RoomDay; isPersonal: boolean }) {
  // 멤버마다 자동 대표 사진(하트 가장 많은 것, 없으면 마지막) 1장
  const byAuthor = new Map<string, Post[]>();
  day.posts.forEach((p) => byAuthor.set(p.authorId, [...(byAuthor.get(p.authorId) ?? []), p]));
  const picks = [...byAuthor.values()].map((ps) => storyPickOf(ps)).slice(0, 4);
  return (
    <View style={st.story}>
      <Pressable onPress={() => pushOnce(`/room/${roomId}/story/${day.date}`)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Collage photos={picks.map(shotOf)} radius={10} style={{ width: 56, height: 70 }} />
        <View style={{ flex: 1 }}>
          <T bold>{isPersonal ? '이날의 STORY' : `이날의 STORY · ${byAuthor.size}명`}</T>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.faint} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  upBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 32, paddingLeft: 9, paddingRight: 12, borderRadius: 16, backgroundColor: theme.primary },
  inviteBubble: { width: 44, height: 44, marginTop: 4, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.line, alignItems: 'center', justifyContent: 'center' },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  members: { gap: 6, paddingTop: 4, paddingBottom: 10 },
  strip: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 4, borderRadius: 8, gap: 0 },
  cellOn: { backgroundColor: theme.primary },
  dots: { flexDirection: 'row', gap: 2, height: 9, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: theme.sub },
  stripWrap: { backgroundColor: theme.bg, zIndex: 2 },
  dayHeadWrap: { paddingTop: 10, paddingBottom: 6 },
  dayHead: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  emptyToday: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 16, marginTop: 12, marginBottom: 4, alignSelf: 'flex-start' },
  emptyPola: { width: 64, padding: 5, paddingBottom: 14, borderRadius: 3, borderWidth: 1.5, borderColor: theme.line, borderStyle: 'dashed', transform: [{ rotate: '-3deg' }] },
  emptyPhoto: { aspectRatio: 1 / POLA_PHOTO_H, borderRadius: 2, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
  story: { marginHorizontal: 16, marginTop: 10, padding: 12, paddingBottom: 0, borderRadius: 14, backgroundColor: theme.fill, gap: 10 },
});
