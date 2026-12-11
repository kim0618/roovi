import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';

/**
 * 첫 화면 연출.
 * 1) 화면 전체에 흐린 사진이 깔리고 0.4초마다 툭툭 바뀐다. 가운데 로고는 점점 또렷해진다.
 * 2) 흐림과 어둡게 한 막이 걷히며 사진이 또렷해지고, 화면 전체 배경으로 남는다.
 * 3) 그 뒤에도 사진은 천천히 계속 바뀐다.
 * 눌러서 건너뛸 수 있다. 사진은 GPT로 만든 세로 9:16 배경(assets/intro, 원본은 다운로드 roovi/07_홈_배경사진_세로/결과).
 */
const PHOTOS = [
  // 연출 중에는 앞의 6장만 빠르게 지나가고, 6번째(가장 밝은 바다)가 선명해지며 배경으로 남는다
  require('../../assets/intro/birthday.jpg'),
  require('../../assets/intro/rain.jpg'),
  require('../../assets/intro/dinner.jpg'),
  require('../../assets/intro/snow.jpg'),
  require('../../assets/intro/subway.jpg'),
  require('../../assets/intro/beach.jpg'),
  // 연출이 끝난 뒤에는 아래까지 포함해 전부 천천히 돈다
  require('../../assets/intro/hangang.jpg'),
  require('../../assets/intro/alley.jpg'),
  require('../../assets/intro/walk.jpg'),
  require('../../assets/intro/cafe.jpg'),
];
const INTRO_N = 6;

const SWAP = 380; // 연출 중 사진 바뀌는 간격
const HOLD = SWAP * INTRO_N; // 사진이 화면 전체에 깔려 있는 시간 (약 2.3초)
const MORPH = 560; // 사진이 또렷해지는 시간
const REST_SWAP = 1800; // 연출이 끝난 뒤 사진 바뀌는 간격
const native = Platform.OS !== 'web';
/** 사진 투명도: 연출 중에는 바탕색이 살짝 비쳐 부드럽게, 끝나면 그대로 */
const OPACITY_PLAY = 0.88;

export type Rect = { x: number; y: number; w: number; h: number };

export function IntroBackdrop({
  playing,
  progress,
  morph,
  screen,
  onDone,
}: {
  playing: boolean;
  /** 로고가 또렷해지는 정도 (0→1) */
  progress: Animated.Value;
  /** 흐린 사진 → 또렷한 배경 (0→1). 부모가 이름 글씨 이동에도 같이 쓴다 */
  morph: Animated.Value;
  screen: { w: number; h: number };
  onDone: () => void;
}) {
  const [index, setIndex] = useState(playing ? 0 : 2);
  const [resting, setResting] = useState(!playing);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (!playing) return;
    const swap = setInterval(() => setIndex((i) => Math.min(i + 1, INTRO_N - 1)), SWAP);
    Animated.timing(progress, { toValue: 1, duration: HOLD, easing: Easing.in(Easing.quad), useNativeDriver: native }).start();
    const out = setTimeout(() => {
      clearInterval(swap);
      done.current();
      Animated.timing(morph, { toValue: 1, duration: MORPH, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(() => setResting(true));
    }, HOLD);
    return () => {
      clearInterval(swap);
      clearTimeout(out);
    };
  }, [playing, progress, morph]);

  // 연출이 끝난 뒤에는 천천히 계속 바뀐다
  useEffect(() => {
    if (!resting) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % PHOTOS.length), REST_SWAP);
    return () => clearInterval(t);
  }, [resting]);

  function skip() {
    progress.stopAnimation();
    progress.setValue(1);
    morph.stopAnimation();
    morph.setValue(1);
    setResting(true);
    done.current();
  }

  // 흐림과 어둡게 한 막이 걷힌다
  const blurOpacity = morph.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const shade = morph.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0] });

  if (!screen.w) return null;

  return (
    <Pressable onPress={skip} disabled={resting} style={StyleSheet.absoluteFill} pointerEvents={resting ? 'none' : 'auto'}>
      <Animated.View style={[StyleSheet.absoluteFill, { overflow: 'hidden', opacity: morph.interpolate({ inputRange: [0, 1], outputRange: [OPACITY_PLAY, 1] }) }]}>
        {/* 사진은 미리 다 깔아 두고 보이는 한 장만 바꾼다 (바뀔 때 깜빡이지 않게) */}
        {PHOTOS.map((src, i) => (
          <View key={i} style={[StyleSheet.absoluteFill, { opacity: i === index ? 1 : 0 }]}>
            <Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" />
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: blurOpacity }]}>
              <Image source={src} blurRadius={10} style={{ position: 'absolute', top: '-6%', left: '-6%', width: '112%', height: '112%' }} contentFit="cover" />
            </Animated.View>
          </View>
        ))}
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: shade }]} />
      </Animated.View>
    </Pressable>
  );
}
