// 당겨서 새로 고침 + 탭 다시 누르면 맨 위로 (12/16)
// - 앱(iOS·Android): 기본 RefreshControl
// - 웹: 기본 기능이 없어 직접 만든다. 맨 위에서 아래로 당기면 돌아가는 표시가 내려오고, 충분히 당겼다 놓으면 다시 읽는다.
//   브라우저 자체의 "당겨서 새로 고침"(페이지 전체 다시 불러오기)은 _layout.tsx의 overscroll-behavior로 막는다
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { ActivityIndicator, Animated, Platform, RefreshControl, ScrollView, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { refetch } from '@/data/api';

// kit.tsx가 이 파일을 불러오므로 kit의 theme 대신 같은 값을 직접 만든다(서로 불러오면 처음 읽을 때 비어 있음)
import { buildTheme } from './palette';

const theme = buildTheme();
const PULL_MAX = 90; // 표시가 내려오는 최대 거리
const PULL_GO = 58; // 이만큼 넘게 당겼다 놓으면 새로 고침
const web = Platform.OS === 'web';

// ---------- 탭 다시 누르면 맨 위로 ----------

const tabListeners = new Map<string, Set<() => void>>();

/** 이미 보고 있는 탭을 다시 눌렀을 때(탭 바가 부름) */
export function emitTabTop(tab: string) {
  tabListeners.get(tab)?.forEach((l) => l());
}

/** 이 탭 화면의 스크롤을 맨 위로 올리는 신호를 받는다 */
export function useTabTop(tab: string | undefined, ref: RefObject<ComponentRef<typeof ScrollView> | null>) {
  useEffect(() => {
    if (!tab) return;
    const fn = () => ref.current?.scrollTo({ y: 0, animated: true });
    const set = tabListeners.get(tab) ?? new Set();
    set.add(fn);
    tabListeners.set(tab, set);
    return () => {
      set.delete(fn);
    };
  }, [tab, ref]);
}

// ---------- 당겨서 새로 고침 ----------

/**
 * <View style={{flex:1}} {...pull.wrapProps}>{pull.indicator}<Animated.View style={[{flex:1}, pull.shift]}><ScrollView {...pull.scrollProps}>…</ScrollView></Animated.View></View>
 * (내용을 내리는 건 바깥 Animated.View: 일반 ScrollView에는 움직이는 값이 안 먹는다)
 * 손가락은 바깥 틀(wrapProps)이 받는다: 웹 ScrollView는 자체 터치 처리를 해서 ScrollView에 붙이면 덮인다.
 * on이 false면 아무것도 안 붙인다.
 */
export function usePullRefresh(on: boolean, onRefresh: () => void = refetch) {
  const topRef = useRef(0); // 지금 스크롤 위치(0이면 맨 위)
  const startRef = useRef({ x: 0, y: 0 }); // 손가락을 댄 자리
  const [pull] = useState(() => new Animated.Value(0));
  const [busy, setBusy] = useState(false);
  const settle = (to: number) => Animated.spring(pull, { toValue: to, useNativeDriver: false, friction: 8, tension: 90 }).start();
  const run = () => {
    setBusy(true);
    onRefresh();
    // 가짜 데이터는 바로 읽히지만, 돌아가는 표시를 잠깐 보여 줘야 새로 읽은 줄 안다
    setTimeout(() => {
      setBusy(false);
      settle(0);
    }, 650);
  };
  // 손가락 위치: 웹 터치 이벤트는 위치가 touches 안에 있다(놓을 때는 changedTouches)
  const at = (e: GestureResponderEvent) => {
    const n = e.nativeEvent as unknown as { pageX?: number; pageY?: number; touches?: { pageX: number; pageY: number }[]; changedTouches?: { pageX: number; pageY: number }[] };
    const t = n.touches?.[0] ?? n.changedTouches?.[0] ?? { pageX: n.pageX ?? 0, pageY: n.pageY ?? 0 };
    return { x: t.pageX, y: t.pageY };
  };
  const dist = (e: GestureResponderEvent) => {
    const p = at(e);
    return { dx: p.x - startRef.current.x, dy: p.y - startRef.current.y };
  };

  if (!on) return { wrapProps: {}, scrollProps: {}, shift: undefined, indicator: null };
  if (!web) return { wrapProps: {}, shift: undefined, scrollProps: { refreshControl: <RefreshControl refreshing={busy} onRefresh={run} tintColor={theme.faint} /> }, indicator: null };
  return {
    wrapProps: {
      onTouchStart: (e: GestureResponderEvent) => {
        startRef.current = at(e);
      },
      // 맨 위에 있을 때 아래로 당기는 손가락만 가져온다(위로 미는 스크롤·옆으로 밀기는 그대로)
      onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => {
        const { dx, dy } = dist(e);
        return !busy && topRef.current <= 0 && dy > 10 && dy > Math.abs(dx) * 1.5;
      },
      onResponderMove: (e: GestureResponderEvent) => pull.setValue(Math.max(0, Math.min(PULL_MAX, dist(e).dy * 0.5))),
      onResponderRelease: (e: GestureResponderEvent) => {
        if (dist(e).dy * 0.5 >= PULL_GO) {
          settle(PULL_GO * 0.8);
          run();
        } else settle(0);
      },
      onResponderTerminate: () => settle(0),
    },
    scrollProps: {
      onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
        topRef.current = e.nativeEvent.contentOffset.y;
      },
      scrollEventThrottle: 16,
    },
    shift: { transform: [{ translateY: pull }] },
    indicator: (
      <Animated.View
        testID="pull-indicator"
        pointerEvents="none"
        style={[st.ind, { opacity: pull.interpolate({ inputRange: [0, 24, PULL_GO], outputRange: [0, 0.4, 1] }), transform: [{ translateY: pull.interpolate({ inputRange: [0, PULL_MAX], outputRange: [-30, PULL_MAX * 0.55] }) }] }]}>
        <View style={st.dot}>
          <ActivityIndicator size="small" color={theme.text} />
        </View>
      </Animated.View>
    ),
  };
}

const st = StyleSheet.create({
  ind: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  dot: { width: 34, height: 34, borderRadius: 17, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center' },
});
