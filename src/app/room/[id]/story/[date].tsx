import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getStory, markStorySaved, meId, setStoryPick, useQuery } from '@/data/api';
import { formatTime, shortLabel, weekdayOf } from '@/lib/day';
import { ErrorBox, goBack, Loading, Screen, theme } from '@/ui/kit';
import { StoryCanvas } from '@/ui/StoryCanvas';
import { fileName, savePhoto, saveStoryImage, saveZip, tellSaved } from '@/lib/save';

/**
 * STORY 보기 (12/14): 인스타 스토리처럼 화면을 꽉 채우는 보기 화면
 * - 첫 장 = 그날 모음(저장·공유될 9:16 이미지 그대로), 다음 장부터 사람마다 대표 사진을 화면 가득
 * - 위: 장 수만큼 진행 막대, 룸 이름·날짜, 닫기
 * - 오른쪽을 누르거나 왼쪽으로 밀면 다음 장, 왼쪽을 누르거나 오른쪽으로 밀면 이전 장
 * - 아래: 사람 장이면 이름·시각·한 줄, 2장 이상 올린 사람이면 대표 사진 바꾸기, 맨 아래 저장 버튼
 * 저장되는 이미지는 StoryCanvas(폴라로이드, 인스타용 위·아래 빈자리 포함), 근거 docs/08-sns-research.md
 */
const WHITE_SUB = 'rgba(255,255,255,0.72)';
// 밀고 손을 떼는 순간 누르기 영역도 눌린 것으로 잡힐 수 있어서, 방금 밀었으면 그 누르기는 무시한다
const swipeClock = { at: 0 };
const markSwipe = () => {
  swipeClock.at = Date.now();
};
const justSwiped = () => Date.now() - swipeClock.at < 400;

export default function Story() {
  const { id, date } = useLocalSearchParams<{ id: string; date: string }>();
  const q = useQuery(() => getStory(id, date), [id, date]);
  const [page, setPage] = useState(0);
  const [picking, setPicking] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const total = (q.data?.entries.length ?? 0) + 1;
  // 옆으로 밀기: 가로로 움직이기 시작하면 부모가 가져가서(안쪽 누르기 영역은 취소됨) 손을 뗄 때 넘긴다
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) < 40) return;
          markSwipe();
          setPage((p) => Math.min(total - 1, Math.max(0, p + (g.dx < 0 ? 1 : -1))));
          setPicking(false);
        },
      }),
    [total],
  );

  if (q.loading) return <Screen title="STORY">{<Loading />}</Screen>;
  if (q.error || !q.data) return <Screen title="STORY">{<ErrorBox message={q.error ?? ''} />}</Screen>;
  const s = q.data;
  const nameOf = (uid: string, name: string) => (uid === meId() ? '나' : name);
  const count = s.entries.length + 1;
  const member = page > 0 ? s.entries[page - 1] : undefined;
  const go = (i: number) => {
    if (i < 0 || i >= count || justSwiped()) return;
    setPage(i);
    setPicking(false);
  };

  return (
    <View style={st.root}>
      {/* 화면 쌓기의 "밀어서 뒤로" 제스처를 끈다: 켜 두면 오른쪽으로 밀 때 이전 장이 아니라 STORY가 닫힌다. 닫기는 X */}
      <Stack.Screen options={{ gestureEnabled: false, fullScreenGestureEnabled: false }} />
      {/* 본문: 누르거나 밀어서 넘김 */}
      <View
        style={StyleSheet.absoluteFill}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        {...swipe.panHandlers}>
        {/* 내용은 누르기를 받지 않고, 위에 얹은 왼쪽 30%·오른쪽 70% 영역이 이전·다음을 맡는다 */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {member ? (
              <>
                {/* 사진 비율이 화면과 달라도 자르지 않는다: 뒤에 같은 사진을 흐리게 깔고 앞에 사진 전체 */}
                <Image source={{ uri: member.pick.photo }} contentFit="cover" blurRadius={Platform.OS === 'web' ? 0 : 30} style={[StyleSheet.absoluteFill, { opacity: 0.45 }, Platform.OS === 'web' ? ({ filter: 'blur(28px)' } as object) : null]} />
                <Image source={{ uri: member.pick.photo }} contentFit="contain" style={StyleSheet.absoluteFill} />
              </>
            ) : (
              size.w > 0 && (
                // 모음 장은 위 머리줄(약 80)과 아래 설명·버튼(약 130) 사이에 들어가게: 저장 이미지의 룸 이름·roovi가 가리지 않도록
                <View style={[st.center, { paddingTop: 80, paddingBottom: 130 }]}>
                  <View style={{ width: Math.min(size.w - 24, (size.h - 80 - 130) * (9 / 16)) }}>
                    <StoryCanvas entries={s.entries.map((e) => ({ id: e.user.id, name: nameOf(e.user.id, e.user.name), photo: e.pick.photo }))} roomName={s.room.name} date={date} preview />
                  </View>
                </View>
              )
            )}
        </View>
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          <Pressable style={{ flex: 3, justifyContent: 'center' }} onPress={() => go(page - 1)} accessibilityRole="button" accessibilityLabel="이전 장">
            {page > 0 && <Ionicons name="chevron-back" size={22} color="rgba(255,255,255,0.7)" style={st.edgeArrow} />}
          </Pressable>
          <Pressable style={{ flex: 7, justifyContent: 'center', alignItems: 'flex-end' }} onPress={() => go(page + 1)} accessibilityRole="button" accessibilityLabel="다음 장">
            {page < count - 1 && <Ionicons name="chevron-forward" size={22} color="rgba(255,255,255,0.7)" style={st.edgeArrow} />}
          </Pressable>
        </View>
      </View>

      {/* 위: 진행 막대 + 룸 이름·날짜 + 닫기 */}
      <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={st.topShade} pointerEvents="none" />
      <SafeAreaView edges={['top']} style={st.top} pointerEvents="box-none">
        <View style={st.bars} pointerEvents="none">
          {Array.from({ length: count }, (_, i) => (
            <View key={i} style={[st.bar, { backgroundColor: i <= page ? '#FFFFFF' : 'rgba(255,255,255,0.3)' }]} />
          ))}
        </View>
        <View style={st.headRow} pointerEvents="box-none">
          <View style={{ flex: 1 }} pointerEvents="none">
            <Text numberOfLines={1} style={st.roomName}>
              {s.room.name}
            </Text>
            <Text style={st.headSub}>
              {shortLabel(date)} {weekdayOf(date)}
            </Text>
          </View>
          <Pressable onPress={() => goBack(`/room/${id}`)} hitSlop={12} accessibilityRole="button" accessibilityLabel="닫기">
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>
      </SafeAreaView>

      {/* 아래: 지금 장 설명 + 대표 사진 바꾸기 + 저장 */}
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.75)']} style={st.bottomShade} pointerEvents="none" />
      <SafeAreaView edges={['bottom']} style={st.bottom} pointerEvents="box-none">
        <View style={{ gap: 4 }} pointerEvents="none">
          {member ? (
            <>
              <Text style={st.who}>
                {nameOf(member.user.id, member.user.name)} <Text style={st.whoTime}>{formatTime(member.pick.createdAt)}</Text>
              </Text>
              {!!member.pick.message && <Text style={st.msg}>{member.pick.message}</Text>}
            </>
          ) : null}
        </View>

        {member && member.choices.length > 1 && (
          <View style={{ gap: 8 }}>
            <Pressable onPress={() => setPicking(!picking)} accessibilityRole="button" accessibilityLabel={`${member.user.name} 대표 사진 바꾸기`} style={st.pickPill}>
              <Ionicons name="images-outline" size={14} color="#FFFFFF" />
              <Text style={st.pickText}>대표 사진 바꾸기 · {member.choices.length}장</Text>
            </Pressable>
            {picking && (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {member.choices.map((c) => {
                    const picked = c.id === member.pick.id;
                    return (
                      <Pressable key={c.id} onPress={() => setStoryPick(id, date, member.user.id, c.id)} accessibilityRole="button" accessibilityLabel={picked ? '지금 대표 사진' : '이 사진으로 바꾸기'} style={[st.choice, { borderColor: picked ? theme.primaryText : 'rgba(255,255,255,0.3)' }]}>
                        <Image source={{ uri: c.photo }} contentFit="cover" style={{ width: '100%', height: '100%', borderRadius: 9 }} />
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            )}
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={async () => {
              const files = s.entries.flatMap((e) => e.choices.map((p, i) => ({ url: p.photo, name: fileName('roovi', s.room.name, date, nameOf(e.user.id, e.user.name), String(i + 1)) })));
              tellSaved(await saveZip(files, fileName('roovi', s.room.name, date)), `사진 ${files.length}장을 저장했어요`);
            }} accessibilityRole="button" style={[st.btn, st.btnGhost]}>
            <Text style={st.btnText}>하루치 전체 저장</Text>
          </Pressable>
          <Pressable
            onPress={async () => {
              const ok = member
                ? await savePhoto(member.pick.photo, fileName('roovi', s.room.name, date, nameOf(member.user.id, member.user.name)))
                : await saveStoryImage(
                    s.entries.map((e) => ({ id: e.user.id, name: nameOf(e.user.id, e.user.name), photo: e.pick.photo })),
                    s.room.name,
                    date,
                    fileName('roovi', s.room.name, date, 'STORY'),
                  );
              if (tellSaved(ok, member ? '사진을 저장했어요' : 'STORY를 저장했어요') && !member) markStorySaved(id, date);
            }}
            accessibilityRole="button"
            style={[st.btn, { backgroundColor: theme.primary }]}>
            <Text style={st.btnText}>{member ? '이 사진 저장' : 'STORY 저장'}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const st = StyleSheet.create({
  // 웹: 가로 밀기를 브라우저(뒤로 가기)가 아니라 이 화면이 받도록
  root: { flex: 1, backgroundColor: '#000000', overflow: 'hidden', ...(Platform.OS === 'web' ? ({ touchAction: 'pan-y', overscrollBehaviorX: 'none' } as object) : null) },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  edgeArrow: { marginHorizontal: 6, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  topShade: { position: 'absolute', left: 0, right: 0, top: 0, height: 140 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, paddingTop: 8, gap: 10 },
  bars: { flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 2.5, borderRadius: 2 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  roomName: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  headSub: { color: WHITE_SUB, fontSize: 12, marginTop: 1 },
  bottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 260 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 14, gap: 14 },
  who: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  whoTime: { color: WHITE_SUB, fontSize: 13, fontWeight: '400' },
  msg: { color: '#FFFFFF', fontSize: 15 },
  pickPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.16)' },
  pickText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  choice: { width: 56, height: 56, borderRadius: 12, borderWidth: 2, padding: 1 },
  btn: { flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.14)' },
  btnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
