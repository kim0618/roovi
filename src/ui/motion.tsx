import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '@/ui/kit';

/**
 * roovi 모션 (12/15, designbookmark.com/motion에서 고른 움직임을 루비·폴라로이드에 맞게 다시 만든 것)
 * - Burst: 반응 누르면 눌렸다 튀어 오르고 루비 점 고리가 퍼짐 (Like burst, 숫자 굴림은 뺌)
 * - Sand: "곧 사라져요" 글자 아래로 모래알이 조용히 흘러내림 (Sand timeout)
 * - StretchDots: 지금 점이 다음 점 쪽으로 늘어났다 줄어듦 (Pagination dots)
 * 폴라로이드 부채(Fan cards)·얼굴 합류(Follow)는 쓰는 화면 안에 있다
 */

const native = Platform.OS !== 'web';

// ---------- Burst ----------

const RAYS = 8;

export function Burst({
  on,
  onPress,
  onLongPress,
  children,
  style,
  hitSlop,
  accessibilityLabel,
  color = theme.primaryText,
  size = 34,
}: {
  on: boolean;
  onPress: () => void;
  /** 꾹 누르기(12/28 댓글 하트: 누른 사람 보기) */
  onLongPress?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  hitSlop?: number;
  accessibilityLabel?: string;
  color?: string;
  /** 점 고리가 퍼지는 지름 */
  size?: number;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  const [ring] = useState(() => new Animated.Value(0));
  const press = () => {
    const turningOn = !on;
    onPress();
    scale.setValue(0.72);
    Animated.spring(scale, { toValue: 1, friction: 3.2, tension: 260, useNativeDriver: native }).start();
    if (turningOn) {
      ring.setValue(0);
      Animated.timing(ring, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
    }
  };
  return (
    <Pressable onPress={press} onLongPress={onLongPress} hitSlop={hitSlop} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected: on }} style={style}>
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          {Array.from({ length: RAYS }).map((_, i) => {
            const a = (i / RAYS) * Math.PI * 2;
            const r = ring.interpolate({ inputRange: [0, 1], outputRange: [size * 0.25, size * 0.62] });
            return (
              <Animated.View
                key={i}
                style={{
                  position: 'absolute',
                  width: i % 2 ? 4 : 5,
                  height: i % 2 ? 4 : 5,
                  borderRadius: 3,
                  backgroundColor: i % 2 ? '#FCFAF5' : color,
                  opacity: ring.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 0.8, 0] }),
                  transform: [{ translateX: Animated.multiply(r, Math.cos(a)) }, { translateY: Animated.multiply(r, Math.sin(a)) }, { scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }) }],
                }}
              />
            );
          })}
        </View>
        {/* 12/26 아이콘 아래 숫자·밑줄도 가운데로(이용자 의견: 하트 숫자가 왼쪽으로 붙음) */}
        <Animated.View style={{ alignItems: 'center', transform: [{ scale }] }}>{children}</Animated.View>
      </View>
    </Pressable>
  );
}

// ---------- Sand ----------

const GRAINS = [
  { x: 0.12, d: 0, dur: 1700 },
  { x: 0.3, d: 600, dur: 2100 },
  { x: 0.46, d: 1200, dur: 1800 },
  { x: 0.63, d: 300, dur: 2300 },
  { x: 0.78, d: 900, dur: 1900 },
  { x: 0.9, d: 1500, dur: 2000 },
];

/** 글자 아래로 모래알 몇 개가 계속 흘러내린다. 감싼 글자 폭에 맞춰 퍼진다 */
export function Sand({ children, color = theme.primaryText, fall = 14 }: { children: ReactNode; color?: string; fall?: number }) {
  const [w, setW] = useState(0);
  const [t] = useState(() => GRAINS.map(() => new Animated.Value(0)));
  useEffect(() => {
    const loops = t.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(GRAINS[i].d),
          Animated.timing(v, { toValue: 1, duration: GRAINS[i].dur, easing: Easing.in(Easing.quad), useNativeDriver: native }),
          Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: native }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [t]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {children}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0 }}>
        {w > 0 &&
          GRAINS.map((g, i) => (
            <Animated.View
              key={i}
              style={{
                position: 'absolute',
                left: g.x * w,
                top: -3,
                width: 2.5,
                height: 2.5,
                borderRadius: 1.25,
                backgroundColor: color,
                opacity: t[i].interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 0.9, 0.5, 0] }),
                transform: [{ translateY: t[i].interpolate({ inputRange: [0, 1], outputRange: [0, fall] }) }, { translateX: t[i].interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 ? 2 : -2] }) }],
              }}
            />
          ))}
      </View>
    </View>
  );
}

// ---------- StretchDots ----------

const DOT = 6;
const GAP = 6;

/** 지금 점(흰 알약)이 새 자리로 갈 때 앞쪽 끝은 빨리, 뒤쪽 끝은 늦게 따라와서 잠깐 늘어난다. from이 있으면 그 자리에서 출발 */
export function StretchDots({ count, index, from }: { count: number; index: number; from?: number }) {
  const start = from ?? index;
  const [lead] = useState(() => new Animated.Value(start));
  const [tail] = useState(() => new Animated.Value(start));
  useEffect(() => {
    Animated.parallel([
      Animated.spring(lead, { toValue: index, friction: 7, tension: 140, useNativeDriver: false }),
      Animated.spring(tail, { toValue: index, friction: 9, tension: 45, useNativeDriver: false }),
    ]).start();
  }, [index, lead, tail]);
  const step = DOT + GAP;
  return (
    <View style={{ flexDirection: 'row', gap: GAP }} pointerEvents="none">
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: 'rgba(255,255,255,0.4)' }} />
      ))}
      <StretchPill lead={lead} tail={tail} step={step} />
    </View>
  );
}

function StretchPill({ lead, tail, step }: { lead: Animated.Value; tail: Animated.Value; step: number }) {
  // 두 끝 중 왼쪽 = min, 오른쪽 = max. Animated에는 min/max가 없어서 (a+b)/2 ± |a-b|/2 로 만든다
  const diff = Animated.add(lead, Animated.multiply(tail, -1));
  const abs = diff.interpolate({ inputRange: [-100, 0, 100], outputRange: [100, 0, 100] });
  const mid = Animated.multiply(Animated.add(lead, tail), 0.5);
  const leftIdx = Animated.add(mid, Animated.multiply(abs, -0.5));
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: Animated.multiply(leftIdx, step),
        height: DOT,
        width: Animated.add(Animated.multiply(abs, step), DOT),
        borderRadius: DOT / 2,
        backgroundColor: '#FFFFFF',
      }}
    />
  );
}

// ---------- DoubleTap (사진 두 번 톡 = 좋아요, 인스타그램처럼) ----------

/**
 * 사진을 감싸서 두 번 톡 하면 onDouble + 가운데 큰 하트가 튀었다 사라진다.
 * 한 번 톡(onSingle)은 두 번째 톡을 기다렸다가(260ms) 실행한다.
 */
export function DoubleTap({ children, onDouble, onSingle, accessibilityLabel, style }: { children: ReactNode; onDouble: () => void; onSingle?: () => void; accessibilityLabel?: string; style?: StyleProp<ViewStyle> }) {
  const [heart] = useState(() => new Animated.Value(0));
  const tap = useRef<{ last: number; timer?: ReturnType<typeof setTimeout> }>({ last: 0 });
  const press = () => {
    const t = Date.now();
    if (t - tap.current.last < 260) {
      if (tap.current.timer) clearTimeout(tap.current.timer);
      tap.current.last = 0;
      onDouble();
      heart.setValue(0);
      Animated.sequence([
        Animated.spring(heart, { toValue: 1, friction: 4, tension: 180, useNativeDriver: native }),
        Animated.delay(260),
        Animated.timing(heart, { toValue: 2, duration: 220, useNativeDriver: native }),
      ]).start();
      return;
    }
    tap.current.last = t;
    if (onSingle) tap.current.timer = setTimeout(onSingle, 260);
  };
  return (
    <Pressable onPress={press} accessibilityLabel={accessibilityLabel} style={style}>
      {children}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Animated.Text
          style={{
            fontSize: 96,
            color: '#fff',
            textShadowColor: 'rgba(0,0,0,0.35)',
            textShadowRadius: 18,
            opacity: heart.interpolate({ inputRange: [0, 0.2, 1, 2], outputRange: [0, 1, 1, 0] }),
            transform: [{ scale: heart.interpolate({ inputRange: [0, 1, 2], outputRange: [0.3, 1, 1.15] }) }],
          }}>
          ♥
        </Animated.Text>
      </View>
    </Pressable>
  );
}
