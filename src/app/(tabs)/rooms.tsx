import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { getRooms, now, useQuery, useUploadLock, type RoomSummary } from '@/data/api';
import { formatAgo, shortLabel, weekdayOf } from '@/lib/day';
import { Avatar, Btn, Empty, ErrorBox, PillBtn, Screen, Skeleton, T, TextShot, theme } from '@/ui/kit';
import { openUploadSheet } from '@/lib/startUpload';
import { pushOnce } from '@/lib/nav';
import { refreshRoomWidget } from '@/widget/update';
import { installAsked, installWay, markInstallAsked } from '@/lib/install';
import { openInstallGuide } from '@/ui/InstallGuide';
import { PushAsk } from '@/ui/PushAsk';

/**
 * 홈 = 룸 목록 (12/14, 실제 앱 조사 뒤 다시 정함)
 * - 모임 단위 앱(밴드·Homeroom·SWSH·Cluster)은 홈에서 모임 하나를 큰 대표 사진 한 장으로 보여 준다
 *   → 룸마다 화면 폭 대표 사진 카드. 사진 한 장씩 보는 피드는 룸 안에서
 * - roovi는 "룸 + 7일"이라 카드 위에 스토리 진행 막대 같은 7칸 막대를 얹어 최근 7일을 보여 준다
 *   (왼쪽 = 곧 사라지는 날, 오른쪽 끝 = 오늘, 사진 있는 날은 밝게)
 * - 인스타그램식 전체 피드는 룸 경계(가족·친구)가 섞여서 버림
 */
export default function Rooms() {
  const q = useQuery(getRooms);
  // 룸 목록이 새로 오면 안드로이드 홈 화면 위젯도 같이 바꾼다(웹은 아무 일 없음)
  useEffect(() => {
    if (q.data) void refreshRoomWidget();
  }, [q.data]);
  // 웹: 처음 한 번 "홈 화면에 추가" 안내(12/21). 브라우저의 설치 창 신호가 늦게 올 수 있어 잠깐 기다렸다가 고른다
  const listed = !!q.data;
  // 알림 묻는 카드는 홈 화면 추가 창이 뜨는 첫 방문엔 쉬고 다음부터(창 두 개가 한꺼번에 묻지 않게)
  const [installFirst] = useState(() => {
    const way = installWay();
    return way !== 'installed' && way !== 'none' && !installAsked();
  });
  useEffect(() => {
    if (!listed || installAsked()) return;
    const t = setTimeout(() => {
      const way = installWay();
      if (way === 'installed' || way === 'none') return;
      markInstallAsked();
      openInstallGuide(way);
    }, 1500);
    return () => clearTimeout(t);
  }, [listed]);
  return (
    <Screen tab="rooms" refresh back={false} brand right={<PillBtn icon="add" label="룸" a11y="룸 만들기" onPress={() => pushOnce('/room/new')} />}>
      {q.loading && <Skeleton kind="rooms" />}
      {q.error && <ErrorBox message={q.error} />}
      {q.data && q.data.length === 0 && (
        <Empty
          title="아직 룸이 없어요"
          action={<Btn label="룸 만들기" onPress={() => pushOnce('/room/new')} />}
        />
      )}
      {!!q.data?.length && (
        <View style={{ gap: 14 }}>
          <PushAsk ready={!installFirst} />
          {q.data.map((r) => (
            <RoomCard key={r.room.id} r={r} />
          ))}
        </View>
      )}
    </Screen>
  );
}

/** 안 본 것이 글뿐이면 "새 글", 사진뿐이면 "새 사진", 섞이면 "새 글·사진"(12/24 글만 올리기). 최근 8개로 판단 */
function newLabel(r: RoomSummary) {
  const seen = r.recent.slice(0, r.unseen);
  const texts = seen.filter((x) => x.text !== undefined).length;
  if (texts === 0) return '새 사진';
  return texts === seen.length && r.unseen <= seen.length ? '새 글' : '새 글·사진';
}

// 카드를 옆으로 밀고 손을 떼는 순간 카드 누르기(룸 열기)도 잡힐 수 있어서, 방금 밀었으면 그 누르기는 무시한다
const swipeClock = { at: 0 };
const markSwipe = () => {
  swipeClock.at = Date.now();
};
const justSwiped = () => Date.now() - swipeClock.at < 400;
// 마우스가 있는 기기(PC)만: 카드에 마우스를 올리면 양옆 화살표로 넘긴다(12/26 "PC에서는 어떻게 넘기는데"). 폰은 밀기
const CAN_HOVER = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

function RoomCard({ r }: { r: RoomSummary }) {
  const locked = !!useUploadLock();
  // 12/26 사용자 "위 막대가 있으니 사람들이 옆으로 넘기려 한다 → 넘길 수 있게", "막대도 사진 수만큼", "대표 사진은 무조건 첫 번째":
  // 카드를 밀면 한 장씩. idx = 지금 보는 장(0 = 첫 장)
  const [idx, setIdx] = useState(0);
  const [hover, setHover] = useState(false);
  // 표지(12/24 사용자 "대표사진이 있으면 대표사진, 없으면 최근사진, 그것도 없으면 텍스트"):
  // 대표 사진 → 최근 7일 중 가장 최근 사진 → 가장 최근 글 카드. 셋 다 없는 룸(막 만든 룸·7일 동안 아무것도 없는 룸)은 아래 작은 빈 카드
  const first = r.recent[0];
  const latestPhoto = r.recent.find((x) => x.text === undefined && !!x.photo)?.photo;
  const cover = r.room.cover || latestPhoto || undefined;
  const coverText = !cover ? first?.text : undefined;
  const coverPaper = first?.paper;
  const coverAlign = first?.align;
  const isNew = now() - r.room.createdAt < 24 * 3600 * 1000;
  const members = r.isPersonal ? '개인' : `${r.memberCount}명`;
  // 글 카드는 줄바꿈이 있을 수 있어 한 줄로 펴서 보여 준다
  const lastMsg = r.lastPost?.message.replace(/\s*\n\s*/g, ' ');
  const last = r.lastPost && (r.isPersonal ? lastMsg || '사진' : `${r.lastPost.author.name}: ${lastMsg || '사진'}`);
  const open = () => pushOnce(`/room/${r.room.id}`);

  if (!cover && coverText === undefined) {
    return (
      <View style={st.emptyCard}>
        {/* 대표 사진도 올린 것도 없는 룸(막 만든 룸 등): 룸 설정의 표지와 같은 색 칸 + 첫 글자로 얼굴을 만든다(12/24) */}
        <Pressable onPress={open} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[st.emptyCover, { backgroundColor: r.room.coverColor }]}>
          <Text style={st.emptyInitial}>{Array.from(r.room.name)[0] ?? ''}</Text>
        </Pressable>
        <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={r.room.name} style={({ pressed }) => [{ flex: 1, gap: 3 }, pressed && { opacity: 0.6 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <T bold numberOfLines={1} style={{ fontSize: 18, flexShrink: 1 }}>
              {r.room.name}
            </T>
            <T small faint>
              {members}
            </T>
            {isNew && (
              <T small style={{ color: theme.primaryText, fontWeight: '700' }}>
                새 룸
              </T>
            )}
          </View>
          <T small sub>
            {isNew ? '첫 사진이나 글을 올려 보세요' : '최근 7일 동안 올라온 게 없어요'}
          </T>
        </Pressable>
        <Pressable
          onPress={() => openUploadSheet({ roomId: r.room.id, roomName: r.room.name })}
          accessibilityRole="button"
          accessibilityLabel={`${r.room.name}에 사진 올리기`}
          hitSlop={8}
          style={[st.addBtn, locked && { opacity: 0.4 }]}>
          <Ionicons name="add" size={24} color={theme.text} />
        </Pressable>
      </View>
    );
  }

  // activity는 오늘부터 과거로 → 왼쪽이 가장 오래된 날(곧 사라짐)이 되게 뒤집는다
  const week = [...r.activity].reverse();
  const expiring = week[0].count;
  // 넘길 장(막대도 이 수만큼, 10장까지): 첫 장은 표지 규칙 그대로(12/24) = 대표 사진 → 없으면 가장 최근 사진 → 없으면 가장 최근 글.
  // 그다음은 최신 → 지난 순. 대표 사진은 게시물이 아니라 따로 한 장(cover)
  const lead = r.room.cover ? undefined : (r.slides.find((x) => x.text === undefined && !!x.photo) ?? r.slides[0]);
  const days = [...(r.room.cover ? [{ cover: r.room.cover }] : []), ...(lead ? [lead] : []), ...r.slides.filter((x) => x !== lead)].slice(0, 10);
  const at = Math.min(idx, Math.max(0, days.length - 1));
  const slide = days[at];
  const shown = slide && !('cover' in slide) ? slide : undefined;
  const cur = shown;
  // 게시물 장이면 아래 한 줄도 그 장을 올린 사람·글로
  const shownMsg = shown?.message.replace(/\s*\n\s*/g, ' ');
  // 한 장 넘기기(d = 1 다음 장, -1 이전 장)
  const step = (d: 1 | -1) => setIdx(Math.min(days.length - 1, Math.max(0, at + d)));
  // 옆으로 밀기: 왼쪽으로 밀면 다음 장, 오른쪽으로 밀면 이전 장
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => days.length > 0 && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < 40) return;
      markSwipe();
      step(g.dx < 0 ? 1 : -1);
    },
  });
  const openShown = () => {
    if (justSwiped()) return;
    if (cur) pushOnce(`/room/${r.room.id}?date=${cur.date}`);
    else open();
  };
  return (
    // 넘기기는 바깥 틀이 받는다(Pressable은 자기 터치 처리로 밀기 손잡이를 덮어써서 안 넘어갔다)
    // 마우스 올림은 바깥 틀에서 잰다(카드 Pressable에 걸면 화살표 위로 가는 순간 "나감"으로 쳐서 화살표가 사라졌다)
    <View {...swipe.panHandlers} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} style={Platform.OS === 'web' ? ({ touchAction: 'pan-y' } as object) : undefined}>
    <Pressable onPress={openShown} accessibilityRole="button" accessibilityLabel={r.room.name} accessibilityHint="옆으로 밀면 한 장씩 넘겨 봐요" style={({ pressed }) => [st.card, pressed && { opacity: 0.85 }]}>
      {shown ? (
        shown.text !== undefined ? <TextShot text={shown.text} paper={shown.paper} align={shown.align} style={{ paddingTop: 56, paddingBottom: 100 }} scale={0.95} lines={3} /> : <Image source={{ uri: shown.photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      ) : slide && 'cover' in slide ? (
        <Image source={{ uri: slide.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      ) : coverText !== undefined ? <TextShot text={coverText} paper={coverPaper} align={coverAlign} style={{ paddingTop: 56, paddingBottom: 100 }} scale={0.95} lines={3} /> : <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />}
      <LinearGradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']} style={st.topShade} />
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.88)']} locations={[0, 0.45, 1]} style={st.bottomShade} />

      <View style={st.weekBar} accessibilityLabel={`최근 사진·글 ${days.length}장`}>
        {/* 막대 = 넘길 장 수(12/26). 보는 장까지 흰색(인스타처럼 지나온 장도 흰색) */}
        {days.map((d, i) => (
          <View key={'cover' in d ? 'cover' : d.id} style={[st.seg, { backgroundColor: i <= at ? '#FFFFFF' : 'rgba(255,255,255,0.4)' }]} />
        ))}
      </View>

      {expiring > 0 && (
        <View style={st.expBadge}>
          <Ionicons name="hourglass-outline" size={12} color="#fff" />
          <Text style={st.newText}>곧 사라짐 {expiring}</Text>
        </View>
      )}

      {r.unseen > 0 && (
        <View style={st.newBadge}>
          <Text style={st.newText}>{newLabel(r)} {r.unseen}</Text>
        </View>
      )}

      <View style={st.info}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 7 }}>
          <Text numberOfLines={1} style={st.name}>
            {r.room.name}
          </Text>
          <View style={{ flex: 1 }} />
          {/* 넘겨 보는 중이면 그 날짜, 아니면 마지막으로 올라온 때 */}
          {cur ? (
            <Text style={st.meta}>
              {shortLabel(cur.date)} {weekdayOf(cur.date)}
            </Text>
          ) : (
            r.lastPost && <Text style={st.meta}>{formatAgo(r.lastPost.createdAt, now())}</Text>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {!r.isPersonal && <Faces members={r.members} />}
          {/* 대표 사진만 있고 7일 동안 올라온 게 없으면 그 사실을 같은 자리에 */}
          <Text numberOfLines={1} style={[st.last, { flex: 1 }]}>
            {shown ? (r.isPersonal ? shownMsg || '사진' : `${shown.author}: ${shownMsg || '사진'}`) : (last ?? (isNew ? '첫 사진이나 글을 올려 보세요' : '최근 7일 동안 올라온 게 없어요'))}
          </Text>
        </View>
      </View>
      {/* PC: 마우스를 올리면 양옆 화살표(끝이면 그쪽은 숨김) */}
      {CAN_HOVER && hover && days.length > 0 && (
        <>
          {at > 0 && (
            <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="이전 장" style={[st.arrow, { left: 10 }]}>
              <Ionicons name="chevron-back" size={18} color="#fff" />
            </Pressable>
          )}
          {at < days.length - 1 && (
            <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="다음 장" style={[st.arrow, { right: 10 }]}>
              <Ionicons name="chevron-forward" size={18} color="#fff" />
            </Pressable>
          )}
        </>
      )}
    </Pressable>
    </View>
  );
}

/** 멤버 얼굴 겹침: 오늘 올린 사람은 루비 테두리, 아직인 사람은 흐리게 */
function Faces({ members }: { members: RoomSummary['members'] }) {
  const shown = members.slice(0, 5);
  const posted = members.filter((m) => m.postedToday).length;
  return (
    <View style={{ flexDirection: 'row' }} accessibilityLabel={`오늘 ${members.length}명 중 ${posted}명 올림`}>
      {shown.map((m, i) => (
        <View key={m.user.id} style={[st.face, { marginLeft: i ? -7 : 0, borderColor: m.postedToday ? theme.primaryText : 'rgba(0,0,0,0.6)', opacity: m.postedToday ? 1 : 0.5 }]}>
          <Avatar user={m.user} size={22} />
        </View>
      ))}
      {members.length > shown.length && <Text style={[st.meta, { marginLeft: 4, alignSelf: 'center' }]}>+{members.length - shown.length}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  face: { borderRadius: 14, borderWidth: 2 },
  expBadge: { position: 'absolute', top: 26, left: 12, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  card: { width: '100%', aspectRatio: 1.45, borderRadius: 18, overflow: 'hidden', backgroundColor: theme.fill, justifyContent: 'flex-end' },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 64 },
  bottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
  weekBar: { position: 'absolute', top: 12, left: 14, right: 14, flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 3, borderRadius: 2 },
  arrow: { position: 'absolute', top: '50%', marginTop: -16, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  newBadge: { position: 'absolute', top: 26, right: 12, backgroundColor: theme.primary, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  newText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  info: { paddingHorizontal: 16, paddingBottom: 14, gap: 3 },
  name: { color: '#fff', fontSize: 20, fontWeight: '700', flexShrink: 1 },
  // 시각은 줄지도 꺾이지도 않게(긴 룸 이름이면 "1시간 / 전"으로 갈라졌음, 12/23): 줄어드는 쪽은 룸 이름
  meta: { color: 'rgba(255,255,255,0.72)', fontSize: 13, flexShrink: 0 },
  last: { color: 'rgba(255,255,255,0.88)', fontSize: 14 },
  emptyCover: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emptyInitial: { color: '#3B2F27', fontSize: 20, fontWeight: '800' },
  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.line },
  addBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
});
