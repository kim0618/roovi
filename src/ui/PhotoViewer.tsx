import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBackToClose } from '@/lib/backClose';

const MAX = 4;
const DOUBLE = 2.5;
const ND = Platform.OS !== 'web';

/**
 * 사진 크게 보기 (12/22, 12/15에 미뤘던 것)
 * - 검은 화면에 사진 전체(자르지 않음). 왼쪽 위 X·휴대폰 뒤로 키로 닫힘
 * - 두 손가락 벌리기 = 확대(최대 4배), 두 번 톡 = 2.5배 ↔ 원래, 확대한 상태에서 끌기 = 옮기기
 * - 원래 크기에서 아래로 끌면 닫힘(인스타그램·카톡 사진 보기처럼). PC는 마우스 휠로 확대
 * - 제스처 라이브러리 없이 PanResponder로(앱 전체 감싸기 없이 웹·앱 같은 코드)
 */
export function PhotoViewer({ uri, onClose }: { uri: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const dismiss = useBackToClose(true, onClose);
  // 애니메이션 값·제스처 상태·PanResponder는 처음 한 번만 만든다
  const [v] = useState(makeViewer);
  const box = useRef<unknown>(null);

  useEffect(() => {
    v.setEnv(width, height, () => dismiss());
  }, [v, width, height, dismiss]);

  useEffect(() => {
    Animated.timing(v.fade, { toValue: 1, duration: 160, useNativeDriver: ND }).start();
  }, [v]);

  // PC: 마우스 휠로 확대·축소
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = box.current as HTMLElement | null;
    if (!el?.addEventListener) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = Math.max(1, Math.min(MAX, v.cur.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      v.set(s, s === 1 ? 0 : v.cur.x, s === 1 ? 0 : v.cur.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [v]);

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, st.bg, { opacity: v.fade }]} />
      <View ref={box as never} style={StyleSheet.absoluteFill} {...v.pan.panHandlers} accessibilityLabel="크게 보기 (두 번 누르면 확대)">
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: v.tx }, { translateY: v.ty }, { scale: v.scale }] }]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
        </Animated.View>
      </View>
      <Pressable onPress={() => dismiss()} hitSlop={12} accessibilityRole="button" accessibilityLabel="닫기" style={[st.close, { top: insets.top + 10 }]}>
        <Ionicons name="close" size={24} color="#fff" />
      </Pressable>
    </Modal>
  );
}

function makeViewer() {
  const scale = new Animated.Value(1);
  const tx = new Animated.Value(0);
  const ty = new Animated.Value(0);
  const fade = new Animated.Value(0);
  const v = {
    scale,
    tx,
    ty,
    fade,
    W: 0,
    H: 0,
    close: () => {},
    setEnv(W: number, H: number, close: () => void) {
      v.W = W;
      v.H = H;
      v.close = close;
    },
    // 지금 값(Animated 값은 바로 읽기 어려워 따로 들고 있음)
    cur: { s: 1, x: 0, y: 0 },
    g: { dist: 0, s: 1, x: 0, y: 0, pinch: false, moved: false, lastTap: 0 },
    set(s: number, x: number, y: number, animate = false) {
      const mx = ((s - 1) * v.W) / 2;
      const my = ((s - 1) * v.H) / 2;
      const n = { s, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
      v.cur = n;
      if (animate) {
        Animated.parallel([
          Animated.spring(scale, { toValue: n.s, useNativeDriver: ND, friction: 8 }),
          Animated.spring(tx, { toValue: n.x, useNativeDriver: ND, friction: 8 }),
          Animated.spring(ty, { toValue: n.y, useNativeDriver: ND, friction: 8 }),
        ]).start();
      } else {
        scale.setValue(n.s);
        tx.setValue(n.x);
        ty.setValue(n.y);
      }
    },
    pan: undefined as unknown as ReturnType<typeof PanResponder.create>,
  };
  const distance = (e: GestureResponderEvent) => {
    const t = e.nativeEvent.touches;
    if (!t || t.length < 2) return 0;
    return Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
  };
  v.pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      v.g = { ...v.g, dist: distance(e), s: v.cur.s, x: v.cur.x, y: v.cur.y, pinch: false, moved: false };
    },
    onPanResponderMove: (e, gs) => {
      const d = distance(e);
      if (d > 0) {
        // 두 손가락: 처음 잡은 거리 대비 벌어진 만큼
        if (!v.g.pinch) v.g = { ...v.g, pinch: true, dist: d, s: v.cur.s, x: v.cur.x, y: v.cur.y };
        v.g.moved = true;
        v.set(Math.max(1, Math.min(MAX, (v.g.s * d) / v.g.dist)), v.g.x, v.g.y);
        return;
      }
      if (Math.abs(gs.dx) > 6 || Math.abs(gs.dy) > 6) v.g.moved = true;
      if (v.g.pinch) return;
      if (v.cur.s > 1) v.set(v.cur.s, v.g.x + gs.dx, v.g.y + gs.dy);
      else {
        // 원래 크기: 아래로 끌면 따라 내려가고 흐려짐
        ty.setValue(Math.max(0, gs.dy));
        fade.setValue(Math.max(0.3, 1 - Math.max(0, gs.dy) / 400));
      }
    },
    onPanResponderRelease: (_, gs) => {
      if (!v.g.moved) {
        const t = Date.now();
        if (t - v.g.lastTap < 280) {
          v.g.lastTap = 0;
          v.set(v.cur.s > 1 ? 1 : DOUBLE, 0, 0, true);
        } else v.g.lastTap = t;
        return;
      }
      if (v.cur.s <= 1 && !v.g.pinch) {
        if (gs.dy > 120) v.close();
        else {
          Animated.spring(ty, { toValue: 0, useNativeDriver: ND, friction: 8 }).start();
          Animated.timing(fade, { toValue: 1, duration: 120, useNativeDriver: ND }).start();
        }
      }
      if (v.cur.s < 1.05) v.set(1, 0, 0, true);
    },
  });
  return v;
}

const st = StyleSheet.create({
  bg: { backgroundColor: '#000' },
  close: { position: 'absolute', left: 12, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
});
