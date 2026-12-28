import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, KeyboardAvoidingView, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { addComment, getRoom, markPostSeen, meId, useQuery } from '@/data/api';
import { formatTime, recordDateOf, shortLabel, weekdayOf } from '@/lib/day';
import { pushOnce } from '@/lib/nav';
import { alignOf, Avatar, ErrorBox, goBack, Loading, notify, Screen, TextShot, useWebKeyboardInset, webSafeBottom } from '@/ui/kit';

/**
 * 사람 스토리 (12/26 이용자 의견 "스토리 기능", 사용자 "룸 들어가서 사람 누르면 스토리처럼"):
 * 룸 안 멤버 줄의 얼굴을 누르면 그 사람이 이 룸에 올린 최근 7일 사진·글을 인스타 스토리처럼 본다.
 * - 오래된 것부터, 장 수만큼 위 진행 막대. 한 장 5초 뒤 자동으로 다음 장, 누르고 있으면 멈춤
 * - 오른쪽(70%)을 누르거나 왼쪽으로 밀면 다음, 왼쪽(30%)을 누르거나 오른쪽으로 밀면 이전
 * - 그 사람의 마지막 장 다음은 멤버 줄 순서로 다음 사람(올린 게 있는 사람만), 마지막 사람이면 닫힘
 * - 아래: 한 줄 글, 댓글 칸(12/28 사용자 "스토리에서 바로 댓글": 쓰는 동안 멈춤, 보내면 그 자리에 남음), 말풍선(숫자)은 사진 상세. 본 사진의 알림은 읽음
 * 보는 범위는 룸 화면과 같다(들어온 시각·차단·신고 거름은 getRoom이 이미 함)
 */
const SHOW_MS = 5000;
const WHITE_SUB = 'rgba(255,255,255,0.72)';

// 다음 사람으로 넘어가면(같은 화면, 주소만 바뀜) 처음 장부터 다시: 사람마다 새로 만든다
export default function MemberStoryRoute() {
  const { id, uid } = useLocalSearchParams<{ id: string; uid: string }>();
  return <MemberStory key={uid} id={id} uid={uid} />;
}

function MemberStory({ id, uid }: { id: string; uid: string }) {
  const q = useQuery(() => getRoom(id), [id]);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [progress] = useState(() => new Animated.Value(0));
  const held = useRef(false);
  // 댓글 칸(12/28): 쓰는 동안은 장이 넘어가지 않는다
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const kb = useWebKeyboardInset();

  // 이 룸에서 이 사람이 올린 것(오래된 것부터), 그리고 올린 게 있는 사람들 순서(멤버 줄 순서)
  const data = useMemo(() => {
    if (!q.data) return undefined;
    const all = q.data.days.flatMap((d) => d.posts);
    const of = (u: string) => all.filter((p) => p.authorId === u).sort((a, b) => a.createdAt - b.createdAt);
    const order = q.data.members.map((m) => m.user).filter((u) => of(u.id).length > 0);
    const user = q.data.members.find((m) => m.user.id === uid)?.user;
    return { room: q.data.room, user, posts: of(uid), order };
  }, [q.data, uid]);
  const posts = data?.posts ?? [];
  const post = posts[Math.min(page, Math.max(0, posts.length - 1))];

  const nextPerson = () => {
    const order = data?.order ?? [];
    const i = order.findIndex((u) => u.id === uid);
    const next = i >= 0 ? order[i + 1] : undefined;
    if (next) router.replace(`/room/${id}/member/${next.id}`);
    else goBack(`/room/${id}`);
  };
  // 넘기기는 모두 setPage로. 마지막 장을 넘으면(page = 장 수) 아래 효과가 다음 사람으로 보낸다
  const step = (d: 1 | -1) => setPage((p) => Math.max(0, p + d));
  const go = (i: number) => setPage(Math.max(0, i));
  useEffect(() => {
    if (posts.length && page >= posts.length) nextPerson();
    // 장 번호가 끝을 넘을 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, posts.length]);

  // 한 장마다 막대가 5초 동안 차오르고, 다 차면 다음 장
  const run = (from: number) => {
    progress.setValue(from);
    Animated.timing(progress, { toValue: 1, duration: SHOW_MS * (1 - from), easing: Easing.linear, useNativeDriver: false }).start(({ finished }) => {
      if (finished && !held.current) step(1);
    });
  };
  useEffect(() => {
    if (!post) return;
    run(0);
    void markPostSeen(post.id).catch(() => undefined);
    return () => progress.stopAnimation();
    // 장이 바뀔 때만 새로 시작
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id]);
  // 누르고 있으면 멈추고, 떼면 남은 만큼 이어서
  const hold = (on: boolean) => {
    // 댓글을 쓰는 중이면 손을 떼도 이어 가지 않는다
    if (!on && typing) return;
    held.current = on;
    if (on) progress.stopAnimation();
    else progress.stopAnimation((v) => run(v));
  };

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) < 40) return;
          step(g.dx < 0 ? 1 : -1);
        },
      }),
    [],
  );

  if (q.loading) return <Screen title="스토리">{<Loading />}</Screen>;
  if (q.error || !data) return <Screen title="스토리">{<ErrorBox message={q.error ?? ''} />}</Screen>;
  if (!post || !data.user) return <Screen title="스토리">{<ErrorBox message="최근 7일 동안 올린 사진이 없어요" />}</Screen>;
  const name = data.user.id === meId() ? '나' : data.user.name;
  const focus = (on: boolean) => {
    setTyping(on);
    held.current = on;
    if (on) progress.stopAnimation();
    else progress.stopAnimation((v) => run(v));
  };
  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      await addComment(post.id, t);
      setText('');
      inputRef.current?.blur();
      notify('댓글을 남겼어요');
    } catch (e) {
      notify(e instanceof Error ? e.message : '댓글을 남기지 못했어요');
    } finally {
      setSending(false);
    }
  };
  const date = recordDateOf(post.createdAt);

  return (
    <KeyboardAvoidingView style={st.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS !== 'web'}>
      <Stack.Screen options={{ gestureEnabled: false, fullScreenGestureEnabled: false }} />
      <View style={StyleSheet.absoluteFill} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} {...swipe.panHandlers}>
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {post.textOnly ? (
            <View style={st.center}>
              <View style={{ width: Math.min(size.w * 0.82, (size.h - 260) * 0.8), aspectRatio: 0.8, borderRadius: 4, overflow: 'hidden' }}>
                <TextShot text={post.message} paper={post.paper} align={alignOf(post)} />
              </View>
            </View>
          ) : (
            <>
              {/* 사진 비율이 화면과 달라도 자르지 않는다: 뒤에 같은 사진을 흐리게, 앞에 사진 전체(STORY 보기와 같게) */}
              <Image source={{ uri: post.photo }} contentFit="cover" blurRadius={Platform.OS === 'web' ? 0 : 30} style={[StyleSheet.absoluteFill, { opacity: 0.45 }, Platform.OS === 'web' ? ({ filter: 'blur(28px)' } as object) : null]} />
              <Image source={{ uri: post.photo }} contentFit="contain" style={StyleSheet.absoluteFill} />
            </>
          )}
        </View>
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          <Pressable style={{ flex: 3 }} onPress={() => (typing ? inputRef.current?.blur() : go(page - 1))} onPressIn={() => hold(true)} onPressOut={() => hold(false)} accessibilityRole="button" accessibilityLabel="이전" />
          <Pressable style={{ flex: 7 }} onPress={() => (typing ? inputRef.current?.blur() : go(page + 1))} onPressIn={() => hold(true)} onPressOut={() => hold(false)} accessibilityRole="button" accessibilityLabel="다음" />
        </View>
      </View>

      {/* 위: 진행 막대 + 얼굴·이름·날짜 + 닫기 */}
      <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={st.topShade} pointerEvents="none" />
      <SafeAreaView edges={['top']} style={st.top} pointerEvents="box-none">
        <View style={st.bars} pointerEvents="none">
          {posts.map((p, i) => (
            <View key={p.id} style={st.bar}>
              <Animated.View
                style={[
                  st.barFill,
                  { width: i < page ? '100%' : i > page ? '0%' : progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
                ]}
              />
            </View>
          ))}
        </View>
        <View style={st.headRow} pointerEvents="box-none">
          <Avatar user={data.user} size={32} />
          <View style={{ flex: 1 }} pointerEvents="none">
            <Text numberOfLines={1} style={st.name}>
              {name} <Text style={st.headSub}>{data.room.name}</Text>
            </Text>
            <Text style={st.headSub}>
              {shortLabel(date)} {weekdayOf(date)} {formatTime(post.createdAt)}
            </Text>
          </View>
          <Pressable onPress={() => goBack(`/room/${id}`)} hitSlop={12} accessibilityRole="button" accessibilityLabel="닫기">
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>
      </SafeAreaView>

      {/* 아래: 한 줄 + 댓글·반응(사진 상세로) */}
      {!post.textOnly && <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']} style={st.bottomShade} pointerEvents="none" />}
      {/* 웹은 맨 아래에 홈 바 높이(env)만큼 빈 칸(12/26 아이폰: 아래 버튼이 홈 바에 겹침). SafeAreaView에 여백을 직접 주면 자기 계산값으로 덮는다 */}
      <SafeAreaView edges={Platform.OS === 'web' ? [] : ['bottom']} style={[st.bottom, kb > 0 && { bottom: kb }]} pointerEvents="box-none">
        {!!post.message && !post.textOnly && (
          <Text style={st.msg} pointerEvents="none">
            {post.message}
          </Text>
        )}
        <View style={st.sendRow}>
          <View style={st.inputBox}>
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={setText}
              onFocus={() => focus(true)}
              onBlur={() => focus(false)}
              onSubmitEditing={send}
              submitBehavior="submit"
              maxLength={200}
              placeholder={data.user.id === meId() ? '댓글 남기기' : `${name}님에게 댓글 남기기`}
              placeholderTextColor={WHITE_SUB}
              accessibilityLabel="댓글 남기기"
              enterKeyHint="send"
              style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
            />
            {!!text.trim() && (
              <Pressable onPress={send} disabled={sending} hitSlop={6} accessibilityRole="button" accessibilityLabel="보내기" style={[st.send, sending && { opacity: 0.5 }]}>
                <Ionicons name="arrow-up" size={15} color="#000000" />
              </Pressable>
            )}
          </View>
          <Pressable onPress={() => pushOnce(`/post/${post.id}`)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`댓글·반응 보기${post.comments.length ? ` ${post.comments.length}개` : ''}`} style={st.open}>
            <Ionicons name="chatbubble-outline" size={19} color="#FFFFFF" />
            {post.comments.length > 0 && <Text style={st.openText}>{post.comments.length}</Text>}
          </Pressable>
        </View>
        {Platform.OS === 'web' && !kb && <View style={{ height: webSafeBottom(0), marginTop: -12 }} pointerEvents="none" />}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000', overflow: 'hidden', ...(Platform.OS === 'web' ? ({ touchAction: 'pan-y', overscrollBehaviorX: 'none' } as object) : null) },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topShade: { position: 'absolute', left: 0, right: 0, top: 0, height: 140 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, paddingTop: 8, gap: 10 },
  bars: { flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: '#FFFFFF' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  name: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  headSub: { color: WHITE_SUB, fontSize: 12, fontWeight: '400' },
  bottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 200 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 14, gap: 12 },
  msg: { color: '#FFFFFF', fontSize: 15 },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputBox: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 36, paddingLeft: 14, paddingRight: 3, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)', backgroundColor: 'rgba(0,0,0,0.25)' },
  input: { flex: 1, color: '#FFFFFF', fontSize: 14, paddingVertical: 0, height: 34 },
  send: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  open: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 2 },
  openText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
