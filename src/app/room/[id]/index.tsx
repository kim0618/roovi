import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getRoom, meId, now, toggleReaction, useQuery, type RoomDay, type RoomDetail } from '@/data/api';
import type { Post } from '@/data/types';
import { DAY, dayNumber, dayStartOf, dayTitle, formatExpiry, formatTime, isLastDay, weekdayOf } from '@/lib/day';
import { userById } from '@/data/api';
import { Avatar, Btn, ErrorBox, goBack, Loading, notify, Photo, T, theme } from '@/ui/kit';

/** 룸 화면: 멤버 줄 + 7일 띠 + 날짜별 피드 */
export default function RoomScreen() {
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const q = useQuery(() => getRoom(id), [id]);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef<Record<string, number>>({});
  const [selected, setSelected] = useState<string | undefined>(date);

  const jump = (d: string) => {
    setSelected(d);
    const y = offsets.current[d];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y + 12), animated: true }); // 머리 위 여백(20)을 건너뛰어 날짜 머리가 맨 위에 오게
  };

  useEffect(() => {
    if (date && q.data) setTimeout(() => jump(date), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, !!q.data]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={['top']}>
      <View style={st.header}>
        <Pressable onPress={() => goBack()} hitSlop={12}>
          <T style={{ fontSize: 22 }}>←</T>
        </Pressable>
        <T bold style={{ flex: 1, fontSize: 17 }} >
          {q.data?.room.name ?? ''}
        </T>
        <Pressable onPress={() => router.push(`/room/${id}/invite`)} hitSlop={8}>
          <T bold>초대</T>
        </Pressable>
        <Pressable onPress={() => router.push(`/room/${id}/settings`)} hitSlop={8}>
          <T bold>설정</T>
        </Pressable>
      </View>

      {q.loading && <Loading />}
      {q.error && (
        <View style={{ padding: 16 }}>
          <ErrorBox message={q.error} />
        </View>
      )}
      {q.data && (
        <>
          <MemberStrip d={q.data} />
          <DayStrip days={q.data.days} selected={selected} onSelect={jump} />
          <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: 60 }}>
            {q.data.joinedMidway && (
              <View style={st.midway}>
                <T small>
                  {formatTime(q.data.me.joinedAt)}에 들어왔어요. 그 뒤에 올라온 사진부터 보여요.
                </T>
              </View>
            )}
            {q.data.days.map((day) => (
              <View key={day.date} onLayout={(e) => (offsets.current[day.date] = e.nativeEvent.layout.y)}>
                <DaySection roomId={id} day={day} isPersonal={q.data!.members.length === 1} beforeJoin={dayStartOf(day.date) + DAY <= q.data!.visibleFrom} />
              </View>
            ))}
            <View style={{ padding: 24, alignItems: 'center' }}>
              <T small faint center>
                7일이 지난 기록은 사라졌어요.{'\n'}보이는 기간 안에 저장한 사진은 기기에 남아 있어요.
              </T>
            </View>
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

/** 멤버 줄: 오늘 올린 사람은 채운 테두리, 안 올린 사람은 점선 */
function MemberStrip({ d }: { d: RoomDetail }) {
  const posted = d.members.filter((m) => m.postedToday).length;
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
      </ScrollView>
      <T small faint style={{ paddingHorizontal: 16 }}>
        오늘 {d.members.length}명 중 {posted}명이 올렸어요
      </T>
    </View>
  );
}

/** 7일 띠: 왼쪽이 6일 전(곧 사라짐), 오른쪽 끝이 오늘 */
function DayStrip({ days, selected, onSelect }: { days: RoomDay[]; selected?: string; onSelect: (d: string) => void }) {
  const ordered = [...days].reverse();
  return (
    <View style={st.strip}>
      {ordered.map((day, i) => {
        const isToday = i === ordered.length - 1;
        const last = i === 0;
        const on = selected ? selected === day.date : isToday;
        return (
          <Pressable key={day.date} onPress={() => onSelect(day.date)} style={[st.cell, on && st.cellOn]}>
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
            {last && (
              <T small style={{ fontSize: 10, color: on ? '#fff' : theme.primaryText }}>
                곧 사라짐
              </T>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

function DaySection({ roomId, day, isPersonal, beforeJoin }: { roomId: string; day: RoomDay; isPersonal: boolean; beforeJoin: boolean }) {
  const title = dayTitle(day.date, now());
  const lastDay = isLastDay(day.date, now());
  const today = title === '오늘';
  return (
    <View style={{ paddingTop: 20 }}>
      <View style={st.dayHead}>
        <T bold style={{ fontSize: 17 }}>
          {title}
        </T>
        <T small style={{ color: lastDay ? theme.primaryText : theme.faint, fontWeight: lastDay ? '600' : '400' }}>
          {lastDay ? `곧 사라져요 · ${formatExpiry(day.expiresAt)}` : `${formatExpiry(day.expiresAt)}까지 보여요`}
        </T>
      </View>

      {day.closed && day.posts.length > 0 && <StoryCard roomId={roomId} day={day} isPersonal={isPersonal} lastDay={lastDay} />}

      {day.posts.length === 0 &&
        (today ? (
          <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
            <View style={st.emptyToday}>
              <T sub center>
                오늘은 아직 아무도 올리지 않았어요
              </T>
              <Btn label="첫 사진 올리기" onPress={() => router.push(`/upload?room=${roomId}`)} />
            </View>
          </View>
        ) : (
          <T small faint style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
            {beforeJoin ? '들어오기 전이라 이날 사진은 볼 수 없어요' : '이날은 사진이 없어요'}
          </T>
        ))}

      {day.posts.map((p) => (
        <PostCard key={p.id} p={p} />
      ))}
    </View>
  );
}

function StoryCard({ roomId, day, isPersonal, lastDay }: { roomId: string; day: RoomDay; isPersonal: boolean; lastDay: boolean }) {
  // 멤버당 최신 1장 (실제 대표 사진은 STORY 화면에서 바꿀 수 있음)
  const byAuthor = new Map<string, Post>();
  [...day.posts].reverse().forEach((p) => byAuthor.set(p.authorId, p));
  const picks = [...byAuthor.values()].slice(0, 4);
  return (
    <View style={st.story}>
      <Pressable onPress={() => router.push(`/room/${roomId}/story/${day.date}`)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <View style={st.storyThumb}>
          {picks.map((p) => (
            <View key={p.id} style={{ width: picks.length === 1 ? '100%' : '50%', height: picks.length <= 2 ? '100%' : '50%' }}>
              <Photo uri={p.photo} radius={0} ratio={picks.length === 2 ? 0.5 : 1} />
            </View>
          ))}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T bold>{isPersonal ? '이날의 STORY' : `이날의 STORY · ${byAuthor.size}명`}</T>
          <T small sub>
            {isPersonal ? '하루를 한 장으로' : '한 사람당 한 장씩 모았어요'}
          </T>
        </View>
        <T faint>›</T>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn label="STORY 저장" kind="secondary" style={{ flex: 1, paddingVertical: 10 }} onPress={() => router.push(`/room/${roomId}/story/${day.date}`)} />
        <Btn
          label={`하루치 저장 (${day.posts.length}장)`}
          kind={lastDay ? 'primary' : 'secondary'}
          style={{ flex: 1, paddingVertical: 10 }}
          onPress={() => notify(`${day.posts.length}장을 ZIP으로 저장해요.\n(기능 구현 단계에서 연결)`)}
        />
      </View>
    </View>
  );
}

function PostCard({ p }: { p: Post }) {
  const author = userById(p.authorId);
  const heart = p.reactions.find((r) => r.emoji === '❤️');
  const mine = heart?.userIds.includes(meId());
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Avatar user={author} size={28} />
        <T bold>{p.authorId === meId() ? '나' : author.name}</T>
        <T small faint>
          {formatTime(p.createdAt)}
        </T>
      </View>
      <Pressable onPress={() => router.push(`/post/${p.id}`)}>
        <Photo uri={p.photo} />
      </Pressable>
      {!!p.message && <T>{p.message}</T>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Pressable onPress={() => toggleReaction(p.id, '❤️')} hitSlop={8} accessibilityRole="button" accessibilityLabel="좋아요" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <T style={{ fontSize: 18, color: mine ? theme.primaryText : theme.sub }}>{mine ? '♥' : '♡'}</T>
          {!!heart && (
            <T small sub>
              {heart.userIds.length}
            </T>
          )}
        </Pressable>
        {p.reactions.filter((r) => r.emoji !== '❤️').map((r) => (
          <T key={r.emoji} small sub>
            {r.emoji} {r.userIds.length}
          </T>
        ))}
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => router.push(`/post/${p.id}`)} hitSlop={8}>
          <T small sub>
            {p.comments.length === 0 ? '댓글 달기' : `댓글 ${p.comments.length}`}
          </T>
        </Pressable>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  header: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  members: { gap: 6, paddingBottom: 10 },
  strip: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 10, gap: 1, minHeight: 66 },
  cellOn: { backgroundColor: theme.primary },
  dots: { flexDirection: 'row', gap: 2, height: 6, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: theme.sub },
  midway: { margin: 16, marginBottom: 0, padding: 12, borderRadius: 10, backgroundColor: theme.fill },
  dayHead: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  emptyToday: { padding: 20, borderRadius: 14, borderWidth: 1, borderColor: theme.line, borderStyle: 'dashed', gap: 12 },
  story: { marginHorizontal: 16, marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: theme.fill, gap: 10 },
  storyThumb: { width: 64, height: 64, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', backgroundColor: theme.line },
});
