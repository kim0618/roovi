// 공통 부품. 색은 palette.ts의 색표에서 온다 (밝은 화면/다크모드).

import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { isValidElement, useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { registerToastLift, showConfirm, showToast } from '@/lib/overlay';
import { NETWORK_ERROR, refetch } from '@/data/api';
import type { Align, User } from '@/data/types';

import { buildTheme } from './palette';
import { usePullRefresh, useTabTop } from './pull';

export const theme = buildTheme();

// ---------- 뒤로 가기 (주소로 바로 들어와 이전 화면이 없으면 fallback으로) ----------

// 루트 스택 상태를 읽으려고 _layout.tsx에서 내비게이션 참조를 넘겨받는다
type NavState = { type?: string; index?: number; routes?: { state?: NavState }[] };
type NavRef = { getRootState?: () => NavState | undefined };

/** 현재 화면까지 내려가며 가장 깊이 쌓인 스택의 화면 수 */
function stackDepth(state: NavState | undefined) {
  let max = 0;
  let cur = state;
  while (cur) {
    if (cur.type === 'stack') max = Math.max(max, cur.routes?.length ?? 0);
    cur = cur.routes?.[cur.index ?? 0]?.state;
  }
  return max;
}
let navRef: NavRef | undefined;
export function setNavRef(ref: NavRef) {
  navRef = ref;
}

/** n개 화면을 한 번에 닫는다(예: 신고 → 사진 상세까지 닫고 그 전 화면으로). 쌓인 게 모자라면 fallback으로 */
export function goBackBy(n: number, fallback: string) {
  if (stackDepth(navRef?.getRootState?.()) > n) router.dismiss(n);
  else router.replace(fallback);
}

export function goBack(fallback = '/rooms') {
  // 주소로 바로 들어오면 웹 브라우저 기록과 앱 화면 쌓임이 달라 router.canGoBack()이 틀릴 수 있어,
  // 쌓인 화면이 실제로 2개 이상일 때만 뒤로 간다
  if (stackDepth(navRef?.getRootState?.()) > 1) router.back();
  else router.replace(fallback);
}

// ---------- 알림 (12/15: 브라우저 기본창 대신 앱 안 토스트·확인창, src/ui/Overlay.tsx) ----------

export function notify(message: string) {
  showToast(message);
}

/** 12/22 확인 창은 모두 질문 한 줄(title) + 필요하면 설명(message) */
export function confirmAsk(title: string, message: string | undefined, onYes: () => void, yesLabel = '확인') {
  showConfirm({ title, message, onYes, yesLabel });
}

// ---------- 화면 틀 ----------

/**
 * 웹 화면 틀. 폰에서는 화면에 꽉 차게(최대 480).
 * PC·태블릿처럼 넓고 높은 창에서는 실제 폰 크기 390×844로 가운데 고정해서, 보는 비율이 폰과 같게 한다(12/15)
 */
const PHONE = { w: 390, h: 844 };
export function Frame({ children }: { children: ReactNode }) {
  const win = useWindowDimensions();
  const desk = Platform.OS === 'web' && win.width >= 600 && win.height >= 640;
  return (
    <View style={[s.outside, desk && { justifyContent: 'center' }]}>
      <View style={desk ? [s.phone, { height: Math.min(PHONE.h, win.height - 32) }] : s.frame}>{children}</View>
    </View>
  );
}

/** 이름 글꼴 (Fraunces SemiBold Italic, _layout에서 불러온다) */
export const WORDMARK_FONT = 'Fraunces_600SemiBold_Italic';
/** 폴라로이드 아래 손글씨 (앱 시작 때 _layout에서 불러 둔다) */
export const HAND_FONT = 'NanumPenScript';
/** 폴라로이드 종이 색 */
export const PAPER = '#FCFAF5';
/** 폴라로이드 손글씨 잉크 색 */
export const INK = '#3B2F27';
/** 폴라로이드 사진 칸 높이 = 폭 × 1.25 (4:5). STORY 그림(StoryCanvas·save.tsx)도 이 값을 쓴다 */
export const POLA_PHOTO_H = 1.25;

/** 이름 글씨의 r·v 색: 검은 바탕·사진 위에서 묻히지 않게 버튼 루비보다 조금 밝게 (#111113 대비 4.7) */
const ACCENT = theme.dark ? '#F0304F' : theme.primary;

/** roovi 이름 글씨 (12/11 확정). 어디서나 같은 글꼴, r과 v만 루비색 */
export function Wordmark({ size = 34, color = theme.text }: { size?: number; color?: string }) {
  return (
    <Text style={{ fontFamily: WORDMARK_FONT, fontSize: size, color, letterSpacing: -0.3 }}>
      <Text style={{ color: ACCENT }}>r</Text>
      oo
      <Text style={{ color: ACCENT }}>v</Text>i
    </Text>
  );
}

/** rv 앱 아이콘 (12/11 확정): 루비 칸 + 이름 글씨체의 흰 rv. 아이콘 파일은 다운로드 roovi/00_확정/앱아이콘 */
export function RvMark({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.23, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: WORDMARK_FONT, fontSize: size * 0.62, lineHeight: size * 0.8, color: '#FFFFFF', letterSpacing: -size * 0.075, marginLeft: -size * 0.06, marginTop: -size * 0.1 }}>rv</Text>
    </View>
  );
}

/** 머리줄 로고: roovi 글씨만 */
export function Brand({ size = 28 }: { size?: number }) {
  return <Wordmark size={size * 0.86} />;
}

/** 뒤로 버튼: 모든 머리줄 공통 (12/14 글자 ← 대신 아이콘) */
export function BackBtn({ fallback }: { fallback?: string }) {
  return (
    <Pressable onPress={() => goBack(fallback)} hitSlop={12} accessibilityRole="button" accessibilityLabel="뒤로" style={{ marginLeft: -6 }}>
      <Ionicons name="chevron-back" size={26} color={theme.text} />
    </Pressable>
  );
}

/** 머리줄 오른쪽 알약 버튼 (룸 목록 "+ 룸", 룸 화면 "초대") */
export function PillBtn({ icon, label, a11y, onPress }: { icon: ComponentProps<typeof Ionicons>['name']; label: string; a11y?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={a11y ?? label} style={({ pressed }) => [s.pill, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={16} color={theme.text} />
      <Text style={s.pillText}>{label}</Text>
    </Pressable>
  );
}

/** 사진 칸에 들어가는 것: 사진 주소, 또는 글만 올린 것의 글(12/24) */
export type Shot = string | { text: string; paper?: number; align?: Align };
/**
 * 웹 아래 여백: 홈 바(safe-area-inset-bottom) + extra, 적어도 min. 브라우저가 CSS로 직접 계산한다(12/26 아이폰).
 * react-native-web은 문자열 값을 그대로 CSS로 넘긴다. 홈 바가 없는 기기는 env()가 0이라 min이 된다
 */
export const webSafeBottom = (min: number, extra = 0) => `max(${min}px, calc(env(safe-area-inset-bottom) + ${extra}px))` as unknown as number;

export const shotOf = (p: { photo: string; message: string; textOnly?: boolean; paper?: number; align?: Align }): Shot => (p.textOnly ? { text: p.message, paper: p.paper, align: p.align } : p.photo);

/** 글 정렬(12/26). 정렬 없이 올라간 예전 글은 그때 모양대로: 글 카드 가운데, 사진 밑 한 줄 왼쪽 */
export const alignOf = (p: { align?: Align; textOnly?: boolean }): Align => p.align ?? (p.textOnly ? 'center' : 'left');
/** 새로 쓸 때 처음 정렬: 글 카드 가운데, 사진 밑 한 줄 오른쪽(12/21 "오른쪽에 써지는 게 자연스럽다", 쓰는 칸과 같게) */
export const defaultAlign = (textOnly: boolean): Align => (textOnly ? 'center' : 'right');

/** 정렬 고르기(올리기·고치기): 왼쪽·가운데·오른쪽 세 칸. 아이콘은 줄 세 개를 그 쪽으로 붙여 그린다 */
export function AlignPicker({ value, onChange }: { value: Align; onChange: (a: Align) => void }) {
  const items: { a: Align; label: string }[] = [
    { a: 'left', label: '왼쪽 정렬' },
    { a: 'center', label: '가운데 정렬' },
    { a: 'right', label: '오른쪽 정렬' },
  ];
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
      {items.map(({ a, label }) => {
        const on = a === value;
        const ink = on ? theme.bg : theme.sub;
        const side = a === 'left' ? 'flex-start' : a === 'right' ? 'flex-end' : 'center';
        return (
          <Pressable key={a} onPress={() => onChange(a)} hitSlop={4} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={label} style={{ width: 40, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? theme.text : theme.fill }}>
            <View style={{ width: 16, gap: 3, alignItems: side }}>
              {[16, 10, 13].map((w, i) => (
                <View key={i} style={{ width: w, height: 2, borderRadius: 1, backgroundColor: ink }} />
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * 글 카드 종이(12/24 사용자 "지금 타입 다 가능하게 고르게"). 번호는 DB posts.paper와 같다(0~5, 순서를 바꾸지 말 것).
 * 0 크림은 고르기 전에 올린 글. rule: 공책 줄 색(글 줄에 맞춰 그음)
 */
export const TEXT_PAPERS: { name: string; bg: string; ink: string; rule?: string }[] = [
  { name: '크림', bg: '#F1EADF', ink: INK },
  { name: '공책', bg: '#FFFDF8', ink: INK, rule: 'rgba(120,150,190,0.3)' },
  { name: '연분홍', bg: '#F6DCD6', ink: INK },
  { name: '하늘', bg: '#D9E6EF', ink: INK },
  { name: '연두', bg: '#DFEAD3', ink: INK },
  { name: '먹색', bg: '#2B2A2F', ink: '#F3EDE2' },
];
/** 글 쓸 때 처음 골라져 있는 종이: 하늘 */
export const DEFAULT_PAPER = 3;
/** 종이 고르는 줄 순서(처음 골라진 하늘부터) */
export const PAPER_ORDER = [3, 2, 4, 0, 1, 5];
export const paperOf = (n?: number) => TEXT_PAPERS[n ?? 0] ?? TEXT_PAPERS[0];

/** 공책 줄: 글 첫 줄 위치(y)와 줄 높이(lh)에 맞춰 칸 전체에 가로줄. 각 줄 칸의 아래에 긋는다 */
function Rules({ y, lh, color }: { y: number; lh: number; color: string }) {
  const start = (y % lh) - lh;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: start }}>
        {Array.from({ length: 40 }, (_, i) => (
          <View key={i} style={{ height: lh, borderBottomWidth: 1, borderBottomColor: color }} />
        ))}
      </View>
    </View>
  );
}

/** 종이 고르기 줄(올리기 화면): 동그라미 6개 */
export function PaperPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12 }}>
      {PAPER_ORDER.map((n) => {
        const p = TEXT_PAPERS[n];
        const on = n === value;
        return (
          <Pressable key={n} onPress={() => onChange(n)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${p.name} 종이`} hitSlop={6}>
            <View style={{ width: 30, height: 30, borderRadius: 15, padding: 2, borderWidth: 2, borderColor: on ? theme.text : 'transparent' }}>
              <View style={{ flex: 1, borderRadius: 13, backgroundColor: p.bg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.25)' }}>
                {p.rule && <View style={{ position: 'absolute', left: 0, right: 0, top: 9, height: 7, borderTopWidth: 1, borderBottomWidth: 1, borderColor: p.rule }} />}
              </View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * 글만 올린 것의 사진 칸(12/24): 종이 위 손글씨를 칸 가운데에 크게. 짧을수록 크게 쓴다.
 * scale: 칸 폭 360 기준 크기 비율(방 카드·상세 1, STORY 장·조각은 작게)
 */
/** 글 카드 글씨 크기(칸 폭 320 기준): 짧을수록 크게. 올리기·수정 칸도 같은 규칙 */
export const textShotSize = (text: string) => {
  const n = Array.from(text).length;
  const byChars = n <= 12 ? 40 : n <= 30 ? 32 : n <= 55 ? 27 : 23;
  // 줄바꿈으로 줄이 많으면 글자가 적어도 작게(5줄이 카드 안에 들게)
  const lines = text.split('\n').length;
  const byLines = lines <= 2 ? 40 : lines === 3 ? 32 : lines === 4 ? 27 : 23;
  return Math.min(byChars, byLines);
};

/** 글 카드 줄 수 한도(12/24 사용자 "줄바꿈은 못해?"): 엔터로 줄을 바꾸되 5줄까지, 넘는 줄바꿈은 지운다 */
export const TEXT_MAX_LINES = 5;
const keepLines = (t: string) => {
  const parts = t.split('\n');
  return parts.length > TEXT_MAX_LINES ? parts.slice(0, TEXT_MAX_LINES - 1).join('\n') + '\n' + parts.slice(TEXT_MAX_LINES - 1).join('') : t;
};

/** 글 카드 안에서 바로 쓰는 칸(올리기·수정). 같은 글씨의 보이지 않는 글로 높이를 재서 줄이 늘면 칸도 늘어난다 */
export function TextShotInput({ value, onChange, label, placeholder, max = 80, paper, align = 'center' }: { value: string; onChange: (t: string) => void; label: string; placeholder: string; max?: number; paper?: number; align?: Align }) {
  const [h, setH] = useState(0);
  const [y, setY] = useState<number>();
  const pp = paperOf(paper);
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  // 고칠 때 커서를 글 끝에: 웹은 처음 잡힐 때 맨 앞이라 이어 쓰면 글 앞에 붙었다(12/24 에뮬레이터)
  useEffect(() => {
    const t = setTimeout(() => {
      const el = ref.current as unknown as { setSelectionRange?: (a: number, b: number) => void; setSelection?: (a: number, b: number) => void; value?: string } | null;
      const n = el?.value?.length ?? value.length;
      if (el?.setSelectionRange) el.setSelectionRange(n, n);
      else el?.setSelection?.(n, n);
    }, 80);
    return () => clearTimeout(t);
    // 처음 열릴 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const size = textShotSize(value);
  const font = { fontFamily: HAND_FONT, fontSize: size, lineHeight: Math.round(size * 1.3), textAlign: align };
  // 카드 어디를 눌러도 글 칸으로(12/24 "안써지는데": 숨은 높이 재기 글자가 글 칸을 덮어 터치를 가로챘고, 글 칸 밖 빈 곳은 눌러도 반응이 없었다)
  return (
    <Pressable onPress={() => ref.current?.focus()} accessible={false} style={[StyleSheet.absoluteFill, { justifyContent: 'center', padding: 22 }, Platform.OS === 'web' && ({ cursor: 'text' } as object)]}>
      {pp.rule && y !== undefined && <Rules y={y} lh={font.lineHeight} color={pp.rule} />}
      <Text style={[font, { position: 'absolute', left: 22, right: 22, opacity: 0, pointerEvents: 'none' }]} onLayout={(e) => setH(e.nativeEvent.layout.height)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        {(value || placeholder) + '\u200b'}
      </Text>
      <TextInput
        value={value}
        onChangeText={(t) => onChange(keepLines(t))}
        multiline
        autoFocus
        submitBehavior="newline"
        placeholder={placeholder}
        placeholderTextColor={pp.ink === INK ? 'rgba(59,47,39,0.45)' : 'rgba(243,237,226,0.45)'}
        maxLength={max}
        accessibilityLabel={label}
        spellCheck={false}
        autoCorrect={false}
        scrollEnabled={false}
        ref={ref}
        onLayout={(e) => setY(e.nativeEvent.layout.y)}
        style={[font, { color: pp.ink, width: '100%', paddingVertical: 0, height: h || undefined, maxHeight: '100%' }, Platform.OS === 'web' && ({ outlineStyle: 'none', resize: 'none', overflow: 'hidden' } as object)]}
      />
    </Pressable>
  );
}

export function TextShot({ text, paper, align = 'center', scale = 1, lines, style }: { text: string; paper?: number; align?: Align; scale?: number; lines?: number; style?: object }) {
  const size = Math.round(textShotSize(text) * scale);
  const lh = Math.round(size * 1.3);
  const pp = paperOf(paper);
  const [y, setY] = useState<number>();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: pp.bg, alignItems: 'center', justifyContent: 'center', padding: Math.round(22 * scale) }, style]}>
      {pp.rule && y !== undefined && <Rules y={y} lh={lh} color={pp.rule} />}
      {/* 정렬이 가운데가 아니면 글 칸을 카드 폭만큼 펴야 줄이 그 쪽으로 붙는다 */}
      <Text style={{ fontFamily: HAND_FONT, color: pp.ink, fontSize: size, lineHeight: lh, textAlign: align, alignSelf: align === 'center' ? 'auto' : 'stretch' }} numberOfLines={lines} onLayout={pp.rule ? (e) => setY(e.nativeEvent.layout.y) : undefined}>
        {text}
      </Text>
    </View>
  );
}

/** STORY 조각 표지: 1장 전체, 2장 좌우, 3장 왼쪽 큰 1 + 오른쪽 2, 4장 2×2 (빈 칸이 안 남게). 글만 올린 것은 작은 글 카드 */
export function Collage({ photos, radius = 12, style }: { photos: Shot[]; radius?: number; style?: ViewStyle }) {
  const p = photos.slice(0, 4);
  const cols = p.length <= 1 ? [p] : p.length === 2 ? [[p[0]], [p[1]]] : p.length === 3 ? [[p[0]], [p[1], p[2]]] : [[p[0], p[2]], [p[1], p[3]]];
  return (
    <View style={[{ borderRadius: radius, overflow: 'hidden', flexDirection: 'row', gap: 2, backgroundColor: theme.fill }, style]}>
      {cols.map((col, c) => (
        <View key={c} style={{ flex: 1, gap: 2 }}>
          {col.map((shot, i) =>
            typeof shot === 'string' ? (
              <Image key={i} source={{ uri: shot }} style={{ flex: 1 }} contentFit="cover" transition={150} />
            ) : (
              <View key={i} style={{ flex: 1 }}>
                <TextShot text={shot.text} paper={shot.paper} align={shot.align} scale={p.length === 1 ? 0.85 : p.length === 2 ? 0.55 : 0.45} lines={3} />
              </View>
            ),
          )}
        </View>
      ))}
    </View>
  );
}

export function Screen({
  brand,
  tagline = '우리들의 일주일',
  title,
  back = true,
  right,
  children,
  scroll = true,
  footer,
  tab,
  refresh,
  overlay,
}: {
  /** 제목 자리에 로고를 보여 준다 (홈) */
  brand?: boolean;
  /** brand일 때 로고 아래 작은 글자 (홈 "우리들의 일주일", STORY 탭 "STORY") */
  tagline?: string;
  title?: string;
  back?: boolean;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
  /** 하단 탭 화면 이름: 그 탭을 다시 누르면 맨 위로 */
  tab?: string;
  /** 당겨서 새로 고침 */
  refresh?: boolean;
  /** 본문 위에 떠 있는 것(⋯ 메뉴 등): 머리 바로 아래 칸 전체를 덮는 자리에 그린다 */
  overlay?: ReactNode;
}) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  useTabTop(tab, ref);
  const pull = usePullRefresh(!!refresh && scroll);
  // 아래 입력줄·단추는 아이폰 홈 막대·안드로이드 아래 가로줄 위에 둔다. 자판이 떠 있으면 자판 바로 위라 그 여백은 뺀다
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  const webKb = useWebKeyboardInset();
  // 12/26 아이폰(이용자 의견 "하단이 잘 안 눌림, 아래가 조금 잘림"): 웹은 브라우저가 직접 계산하는 홈 바 높이(env)로. JS로 잰 값은 처음에 0으로 올 수 있다
  const footerBottom = keyboard || webKb ? 16 + webKb : Platform.OS === 'web' ? webSafeBottom(16, 8) : Math.max(16, insets.bottom + 8);
  // 아이폰 카드 모양 창(올리기 화면)처럼 화면 맨 위에서 시작하지 않으면, 자판 피하기가 그만큼 덜 올린다: 내려온 만큼 보정
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const [winY, setWinY] = useState(0);
  // 아래 버튼 칸 높이를 안내 띠에 알려 줘서 띠가 버튼을 가리지 않게
  const [lift] = useState(() => registerToastLift());
  useEffect(() => () => {
    lift.clear();
  }, [lift]);
  return (
    <SafeAreaView
      ref={rootRef}
      style={s.screen}
      edges={['top']}
      onLayout={() => {
        if (Platform.OS !== 'web') rootRef.current?.measureInWindow((_x, y) => setWinY(Math.max(0, Math.round(y))));
      }}>
      {(brand || title !== undefined || back) && (
        <View style={[s.header, brand && { height: 68 }]}>
          <View style={s.headerSide}>
            {back && (
              <BackBtn />
            )}
          </View>
          {brand ? (
            // 로고를 누르면 홈(룸 목록)으로
            <Pressable onPress={() => router.navigate('/rooms')} accessibilityRole="link" accessibilityLabel="홈으로" style={{ flex: 1, alignItems: 'center' }}>
              <Brand size={30} />
              <Text style={s.tagline}>{tagline}</Text>
            </Pressable>
          ) : (
            <Text style={s.headerTitle} numberOfLines={1}>
              {title}
            </Text>
          )}
          <View style={[s.headerSide, { alignItems: 'flex-end' }]}>{right}</View>
        </View>
      )}
      {/* 앱(안드로이드)은 화면 끝까지 그리는 방식이라 자판이 올라와도 화면이 줄지 않는다: 본문과 아래 입력줄을 자판 위로 올린다 */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'web' ? undefined : 'padding'} enabled={Platform.OS !== 'web'} keyboardVerticalOffset={winY}>
      {scroll ? (
        <View style={{ flex: 1 }} {...pull.wrapProps}>
          {pull.indicator}
          <Animated.View style={[{ flex: 1 }, pull.shift]}>
            <ScrollView ref={ref} contentContainerStyle={s.body} {...pull.scrollProps}>
              {children}
            </ScrollView>
          </Animated.View>
        </View>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
      {overlay && <View style={StyleSheet.absoluteFill} pointerEvents="box-none">{overlay}</View>}
      {footer && <View style={[s.footer, { paddingBottom: footerBottom }]} onLayout={(e) => lift.set(e.nativeEvent.layout.height)}>{footer}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * 웹에서 자판이 가린 높이. 안드로이드 크롬은 아래 설정(interactive-widget)으로 화면이 줄어 0이 되고,
 * 그 설정을 모르는 브라우저(아이폰 사파리 등)는 자판이 화면을 덮기만 해서 아래 버튼이 가려진다(12/22 여러 명 시험): 그만큼 버튼 칸을 올린다
 */
export function useWebKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const f = () => {
      const covered = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      // 주소창이 줄었다 늘었다 하는 정도(수십 px)는 자판이 아니다
      setInset(covered > 120 ? covered : 0);
    };
    vv.addEventListener('resize', f);
    vv.addEventListener('scroll', f);
    return () => {
      vv.removeEventListener('resize', f);
      vv.removeEventListener('scroll', f);
    };
  }, []);
  return inset;
}

/** 앱에서 자판이 떠 있는가(웹은 늘 false) */
function useKeyboardShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    // 아이폰은 자판이 뜨기 직전(will) 알림이 있어 움직임이 맞고, 안드로이드는 did만 있다
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEv, () => setShown(true));
    const b = Keyboard.addListener(hideEv, () => setShown(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return shown;
}

// ---------- 글자 ----------

export function T({ children, sub, faint, small, bold, big, center, danger, style, numberOfLines }: {
  children: ReactNode;
  numberOfLines?: number;
  sub?: boolean;
  faint?: boolean;
  small?: boolean;
  bold?: boolean;
  big?: boolean;
  center?: boolean;
  danger?: boolean;
  style?: object;
}) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        { color: theme.text, fontSize: 15, lineHeight: 21 },
        sub && { color: theme.sub },
        faint && { color: theme.faint },
        small && { fontSize: 13, lineHeight: 18 },
        big && { fontSize: 22, lineHeight: 28, fontWeight: '700' },
        bold && { fontWeight: '600' },
        center && { textAlign: 'center' },
        danger && { color: theme.danger },
        style,
      ]}>
      {children}
    </Text>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.sectionTitle}>
      <T small sub bold>
        {children}
      </T>
      {right}
    </View>
  );
}

// ---------- 버튼 ----------

export function Btn({ label, onPress, kind = 'primary', disabled, style }: {
  label: string;
  onPress?: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'text';
  disabled?: boolean;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={kind === 'text' ? 10 : undefined}
      style={({ pressed }) => [
        s.btn,
        kind === 'primary' && { backgroundColor: theme.primary },
        kind === 'secondary' && { backgroundColor: theme.fill },
        kind === 'danger' && { backgroundColor: theme.fill },
        // 글자 버튼은 좌우 여백 없이 (머리줄 72 칸에서도 한 줄로), 대신 hitSlop으로 누르는 범위를 넓힌다
        kind === 'text' && { backgroundColor: 'transparent', paddingVertical: 8, paddingHorizontal: 0 },
        disabled && { opacity: 0.35 },
        pressed && { opacity: 0.7 },
        style,
      ]}>
      <Text
        numberOfLines={1}
        style={[
          s.btnText,
          kind === 'primary' && { color: theme.onPrimary },
          kind === 'danger' && { color: theme.danger },
          kind === 'text' && { color: theme.sub, fontWeight: '500' },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

// ---------- 목록 한 줄 ----------

export function Row({ label, value, onPress, danger, left, right }: {
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: theme.fill }]}>
      {left}
      <T danger={danger} style={{ flex: 1 }}>
        {label}
      </T>
      {value !== undefined && <T sub>{value}</T>}
      {right}
      {onPress && !right && <T faint>›</T>}
    </Pressable>
  );
}

export function ToggleRow({ label, desc, value, onChange }: { label: string; desc?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <T>{label}</T>
        {desc && (
          <T small sub>
            {desc}
          </T>
        )}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: theme.primary, false: theme.line }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)} />
    </View>
  );
}

export function Field({ label, value, onChange, placeholder, maxLength, multiline }: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      {label && (
        <T small sub bold>
          {label}
        </T>
      )}
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.faint}
        maxLength={maxLength}
        multiline={multiline}
        style={[s.input, multiline && { minHeight: 80, textAlignVertical: 'top' }]}
      />
      {!!maxLength && value.length >= maxLength * 0.8 && (
        <T small faint style={{ textAlign: 'right' }}>
          {value.length}/{maxLength}
        </T>
      )}
    </View>
  );
}

/** 여러 개 중 하나 고르기 */
export function Choice<V extends string | number>({ options, value, onChange }: {
  options: { label: string; value: V }[];
  value: V;
  onChange: (v: V) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      {options.map((o) => (
        <Pressable key={String(o.value)} onPress={() => onChange(o.value)} style={[s.chip, value === o.value && s.chipOn]}>
          <Text style={[s.chipText, value === o.value && { color: theme.onPrimary }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ---------- 사람·사진 ----------

export function Avatar({ user, size = 36, ring }: { user: User; size?: number; ring?: 'filled' | 'empty' }) {
  // 프로필 사진이 있으면 사진, 없거나 못 불러오면(권한이 없어진 사람 등) 색 + 첫 글자
  const [broken, setBroken] = useState<string>();
  const photo = user.photo && user.photo !== broken ? user.photo : undefined;
  const inner = (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: user.color, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {photo ? (
        <Image source={{ uri: photo }} style={{ width: size, height: size }} contentFit="cover" transition={120} onError={() => setBroken(photo)} accessibilityIgnoresInvertColors />
      ) : (
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.4 }}>{user.name.slice(0, 1)}</Text>
      )}
    </View>
  );
  if (!ring) return inner;
  return (
    <View
      style={{
        padding: 2,
        borderRadius: size,
        borderWidth: 2,
        borderColor: ring === 'filled' ? theme.primaryText : theme.line,
        borderStyle: ring === 'filled' ? 'solid' : 'dashed',
      }}>
      {inner}
    </View>
  );
}

/**
 * 루비 폴라로이드 한 장(12/24: 화면마다 따로 그리다 비율·종이·그림자가 어긋나서 하나로 묶음).
 * 크림 종이 + 4:5 사진 칸(photo) + 아래 한 줄 칸(caption). 화면마다 다른 건 폭·기울기·그림자 세기뿐.
 * 기울기 규칙: 크게 보는 화면(사진 상세)은 0, 혼자 놓인 한 장(올리기·초대하기·초대받은 화면)은 -1, 줄지어 놓인 카드(룸 피드)는 카드마다 ±0.6.
 * STORY 그림은 그림 크기에 맞춰 직접 계산해 그리므로(StoryCanvas·save.tsx) 이 부품 대신 PAPER·INK·POLA_PHOTO_H를 같이 쓴다
 */
export function Polaroid({ photo, caption, width, tilt = 0, lift = 'low', pad = 10, photoBg, style }: { photo: ReactNode; caption?: ReactNode; width?: number; tilt?: number; lift?: 'low' | 'high'; pad?: number; photoBg?: string; style?: object }) {
  return (
    <View style={[pola.paper, lift === 'high' ? pola.high : pola.low, { padding: pad, paddingBottom: 0 }, width !== undefined && { width }, tilt ? { transform: [{ rotate: `${tilt}deg` }] } : null, style]}>
      <View style={[pola.photo, photoBg ? { backgroundColor: photoBg } : null]}>{photo}</View>
      {caption}
    </View>
  );
}

/** 폴라로이드 아래 손글씨 한 줄. big = 혼자 놓인 한 장(초대)의 가운데 이름 */
export function PolaroidLine({ children, lines = 2, big = false, align }: { children: ReactNode; lines?: number; big?: boolean; align?: Align }) {
  return (
    <Text numberOfLines={lines} style={[pola.line, big && pola.lineBig, { fontFamily: HAND_FONT }, align && { textAlign: align }]}>
      {children}
    </Text>
  );
}

const pola = StyleSheet.create({
  paper: { backgroundColor: PAPER, borderRadius: 3, shadowColor: '#000' },
  low: { shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  high: { shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  photo: { width: '100%', aspectRatio: 1 / POLA_PHOTO_H, borderRadius: 2, overflow: 'hidden', backgroundColor: '#18171A' },
  line: { color: INK, fontSize: 24, lineHeight: 30, minHeight: 34, paddingHorizontal: 4, paddingTop: 4, paddingBottom: 4 },
  lineBig: { fontSize: 26, lineHeight: 32, paddingTop: 10, paddingBottom: 10, textAlign: 'center' },
});

export function Photo({ uri, ratio = 4 / 5, radius = 12, style }: { uri?: string; ratio?: number; radius?: number; style?: object }) {
  // 받는 동안은 회색 칸이 숨 쉬듯 깜빡인다(빈 칸이 그대로면 "사진이 없는" 것처럼 보였음, 12/23). 사진 주소가 바뀌면 다시 받는 중
  const [loadedUri, setLoadedUri] = useState<string>();
  const loading = !!uri && loadedUri !== uri;
  return (
    <View style={[{ width: '100%', aspectRatio: ratio, borderRadius: radius, overflow: 'hidden', backgroundColor: theme.fill }, style]}>
      {loading && <Pulse />}
      {uri && <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} onLoad={() => setLoadedUri(uri)} onError={() => setLoadedUri(uri)} />}
    </View>
  );
}

/** 사진 받는 동안 칸 전체를 천천히 밝혔다 어둡게(불러오는 중 회색 틀과 같은 박자) */
function Pulse() {
  const [a] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 800, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(a, { toValue: 0, duration: 800, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [a]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)', opacity: a }]} />;
}

export function RoomCover({ uri, color, size = 52 }: { uri?: string; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: 14, overflow: 'hidden', backgroundColor: theme.dark ? theme.fill : color }}>
      {uri && <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />}
    </View>
  );
}

// ---------- 상태 ----------

/**
 * 불러오는 중 회색 틀 (12/16): 피드가 있는 화면은 돌아가는 표시 대신 그 화면 모양을 흐리게 미리 깔아 둔다(큰 SNS 방식).
 * 실제 서버를 붙이면 로딩이 길어지므로, 빈 화면에서 내용이 "툭" 튀어나오지 않게. 천천히 숨 쉬듯 밝아졌다 어두워진다
 */
/** 회색 틀 한 조각 */
function B({ style }: { style: ViewStyle }) {
  return <View style={[{ backgroundColor: theme.fill }, style]} />;
}

export function Skeleton({ kind }: { kind: 'rooms' | 'feed' | 'stories' | 'list' | 'post' }) {
  const [a] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 800, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(a, { toValue: 0, duration: 800, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [a]);
  return (
    <Animated.View accessibilityLabel="불러오는 중" style={{ opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }}>
      {kind === 'rooms' && (
        <View style={{ gap: 14, paddingTop: 4 }}>
          <B style={{ width: '100%', aspectRatio: 1.45, borderRadius: 18 }} />
          <B style={{ width: '100%', aspectRatio: 1.45, borderRadius: 18 }} />
        </View>
      )}
      {kind === 'feed' && (
        <View style={{ paddingHorizontal: 16, gap: 18, paddingTop: 16 }}>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            {[0, 1, 2, 3].map((i) => (
              <B key={i} style={{ width: 46, height: 46, borderRadius: 23 }} />
            ))}
          </View>
          <B style={{ width: '100%', height: 58, borderRadius: 12 }} />
          <B style={{ width: 52, height: 16, borderRadius: 6 }} />
          <B style={{ width: '100%', aspectRatio: 0.78, borderRadius: 3 }} />
        </View>
      )}
      {kind === 'stories' && (
        <View style={{ gap: 12, paddingTop: 18 }}>
          <B style={{ width: 90, height: 16, borderRadius: 6 }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {/* 앱(네이티브)에서 % 너비 + aspectRatio가 높이로 안 바뀌는 경우가 있어 바깥 칸에 너비, 안쪽에 비율 */}
            <View style={{ width: '48.4%' }}>
              <B style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: 18 }} />
            </View>
            <View style={{ width: '48.4%' }}>
              <B style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: 18 }} />
            </View>
          </View>
        </View>
      )}
      {kind === 'list' && (
        <View style={{ paddingTop: 6 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
              <B style={{ width: 40, height: 40, borderRadius: 20 }} />
              <View style={{ flex: 1, gap: 7 }}>
                <B style={{ width: '78%', height: 13, borderRadius: 6 }} />
                <B style={{ width: '34%', height: 11, borderRadius: 6 }} />
              </View>
            </View>
          ))}
        </View>
      )}
      {kind === 'post' && (
        <View style={{ gap: 14, paddingTop: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <B style={{ width: 28, height: 28, borderRadius: 14 }} />
            <B style={{ width: 90, height: 13, borderRadius: 6 }} />
          </View>
          <B style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: 14 }} />
          <B style={{ width: '60%', height: 15, borderRadius: 6 }} />
        </View>
      )}
    </Animated.View>
  );
}

export function Loading() {
  return (
    <View style={{ padding: 40 }}>
      <ActivityIndicator color={theme.primaryText} />
    </View>
  );
}

/** 읽기 실패 화면 (12/15): 가운데 아이콘 + 한 줄. 연결 끊김이면 "다시 시도" */
export function ErrorBox({ message }: { message: string }) {
  const offline = message === NETWORK_ERROR;
  return (
    <View style={{ alignItems: 'center', paddingVertical: 72, paddingHorizontal: 32, gap: 14 }}>
      <Ionicons name={offline ? 'cloud-offline-outline' : 'image-outline'} size={40} color={theme.faint} />
      <T center>{message}</T>
      {offline && (
        <Pressable onPress={refetch} accessibilityRole="button" style={({ pressed }) => [s.retry, pressed && { opacity: 0.7 }]}>
          <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700' }}>다시 시도</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Notice({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' }) {
  return <View style={[s.notice, tone === 'warn' && { backgroundColor: theme.warn }]}>{isValidElement(children) ? children : <T small>{children}</T>}</View>;
}

export function Empty({ title, desc, action }: { title: string; desc?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24, gap: 8 }}>
      <T bold center>
        {title}
      </T>
      {desc && (
        <T sub small center>
          {desc}
        </T>
      )}
      {action && <View style={{ marginTop: 12, alignSelf: 'stretch' }}>{action}</View>}
    </View>
  );
}

export const s = StyleSheet.create({
  outside: { flex: 1, backgroundColor: theme.outside, alignItems: 'center' },
  frame: { flex: 1, width: '100%', maxWidth: theme.maxWidth, backgroundColor: theme.bg },
  phone: { width: PHONE.w, backgroundColor: theme.bg, borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: theme.line },
  screen: { flex: 1, backgroundColor: theme.bg },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  headerSide: { width: 72 },
  tagline: { color: theme.sub, fontSize: 11, marginTop: -1, letterSpacing: 0.5 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 30, paddingLeft: 9, paddingRight: 11, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.faint },
  pillText: { color: theme.text, fontSize: 13, fontWeight: '700' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '600', color: theme.text },
  body: { padding: 16, gap: 16, paddingBottom: 48 },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line, gap: 8 },
  sectionTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  btn: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center' },
  btnText: { fontSize: 15, fontWeight: '600', color: theme.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  input: { borderWidth: 1, borderColor: theme.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 15, color: theme.text },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: theme.fill },
  chipOn: { backgroundColor: theme.primary },
  chipText: { fontSize: 14, color: theme.text },
  notice: { backgroundColor: theme.fill, borderRadius: 12, padding: 14, gap: 10 },
  retry: { height: 40, paddingHorizontal: 20, borderRadius: 20, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
});
