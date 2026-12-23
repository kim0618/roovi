import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScenario } from '@/data/api';
import { IntroBackdrop, type Rect } from '@/ui/Intro';
import { T, theme, Wordmark } from '@/ui/kit';
import { SignInPanel } from '@/ui/SignIn';
import { pushOnce } from '@/lib/nav';

/**
 * 첫 화면 (로그인 전, 12/11 확정). 앱을 켜고 처음 한 번만 연출을 보여 준다.
 * 흐린 사진이 화면 전체에서 바뀌는 동안 가운데 큰 roovi 글씨가 또렷해지고,
 * 사진이 선명해지며 글씨는 작아져 아래 제자리로 내려앉는다.
 * 사진은 그대로 배경으로 남고, 아래쪽만 어둡게 깔아 글씨와 로그인 버튼을 올린다.
 */
let introPlayed = false;
const native = Platform.OS !== 'web';

const NAME = 40; // 끝 화면 이름 글자 크기
const NAME_BIG = 2; // 연출 중 이름 글자 배율

/** 창 기준 위치를 잰다. 넓은 화면에선 앱이 가운데 칸에 있으므로 쓸 때 root 위치를 빼서 쓴다 */
type Node = ComponentRef<typeof View>;
function measure(node: Node | null, set: (r: Rect) => void) {
  node?.measureInWindow((x, y, w, h) => set({ x, y, w, h }));
}

export default function Home() {
  const sc = useScenario();
  // 로그인 안 된 채로 룸 같은 화면에 왔다가 여기로 보내졌으면, 로그인 뒤 그 화면으로(앱 안 주소만)
  const { next: rawNext } = useLocalSearchParams<{ next?: string }>();
  const next = rawNext && /^\/(?!\/)/.test(rawNext) && !rawNext.startsWith('/onboarding') ? rawNext : undefined;
  const insets = useSafeAreaInsets();
  const [playing, setPlaying] = useState(!introPlayed);
  const [logo] = useState(() => new Animated.Value(introPlayed ? 1 : 0));
  const [morph] = useState(() => new Animated.Value(introPlayed ? 1 : 0));
  const [show] = useState(() => new Animated.Value(introPlayed ? 1 : 0));
  const [screen, setScreen] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [nameSlot, setNameSlot] = useState<Rect>();
  const once = useRef(false);
  const nameRef = useRef<Node>(null);
  const rootRef = useRef<Node>(null);

  useEffect(() => {
    if (playing || once.current) return;
    once.current = true;
    introPlayed = true;
    Animated.timing(show, { toValue: 1, duration: 480, delay: 260, useNativeDriver: native }).start();
  }, [playing, show]);

  if (sc.signedIn) return <Redirect href={(next ?? '/rooms') as never} />;

  // 이름 글씨 자리를 재야 해서 위로 올라오는 움직임 없이 나타나기만 한다
  const rise = { opacity: show };

  // 움직이는 이름 글씨: 화면 가운데에서 크게 또렷해졌다가 사진이 선명해질 때 작아지며 제자리로 내려간다
  const slot = nameSlot && { y: nameSlot.y - screen.y, h: nameSlot.h };
  // 앱(네이티브)에서는 투명도(logo, 네이티브로 돌림)와 위치(morph, top은 JS로만 됨)를 한 칸에 섞으면 멈춘다 → 두 칸으로 나눈다
  const nameFade = { opacity: slot ? logo : 0 };
  const nameMove = slot
    ? {
        left: 0,
        right: 0,
        alignItems: 'center' as const,
        top: morph.interpolate({ inputRange: [0, 1], outputRange: [(screen.h - slot.h) / 2, slot.y] }),
        transform: [{ scale: morph.interpolate({ inputRange: [0, 1], outputRange: [NAME_BIG, 1] }) }],
      }
    : {};

  return (
    <View ref={rootRef} style={{ flex: 1, backgroundColor: theme.bg }} onLayout={() => measure(rootRef.current, setScreen)}>
      <View pointerEvents="box-none" style={{ flex: 1, zIndex: 2, justifyContent: 'flex-end' }}>
        {/* 사진 위 글자가 읽히도록 아래쪽만 어둡게 (사진이 선명해지면서 같이 나타난다) */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '68%', opacity: morph }}>
          <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.92)']} locations={[0, 0.42, 1]} style={{ flex: 1 }} />
        </Animated.View>
        <View style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 12, gap: 20 }}>
          <Animated.View style={[{ alignItems: 'center', gap: 4 }, rise]}>
            {/* 제자리 (보이지 않음): 움직이는 글씨가 여기로 내려앉는다 */}
            <View ref={nameRef} onLayout={() => measure(nameRef.current, setNameSlot)} style={{ opacity: 0 }}>
              <Wordmark size={NAME} color="#FFFFFF" />
            </View>
            <Text style={{ fontSize: 15, color: 'rgba(255,255,255,0.85)' }}>우리들의 일주일</Text>
          </Animated.View>
          <Animated.View pointerEvents={playing ? 'none' : 'box-none'} style={[{ gap: 14 }, rise]}>
            <SignInPanel onPhoto devLogin={false} next={next} />
            <Pressable onPress={() => pushOnce('/settings/legal')} style={{ alignSelf: 'center' }}>
              <T small faint>
                이용약관·개인정보처리방침
              </T>
            </Pressable>
          </Animated.View>
        </View>
      </View>

      {/* 연출 사진: 화면 전체 배경. 연출 중에는 글씨·버튼보다 위, 끝나면 아래 */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: playing ? 3 : 1 }}>
        <IntroBackdrop playing={playing} progress={logo} morph={morph} screen={screen} onDone={() => setPlaying(false)} />
      </View>

      {__DEV__ && !playing && (
        <Pressable onPress={() => pushOnce('/dev')} hitSlop={8} style={{ position: 'absolute', zIndex: 5, top: insets.top + 12, right: 14, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
          <Text style={{ color: '#fff', fontSize: 12 }}>개발용 화면 목록</Text>
        </Pressable>
      )}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 4 }, nameFade]}>
        <Animated.View style={[{ position: 'absolute' }, nameMove]}>
          <Wordmark size={NAME} color="#FFFFFF" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}
