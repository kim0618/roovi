// 공통 부품. 색은 palette.ts의 색표에서 온다 (밝은 화면/다크모드).

import { Image } from 'expo-image';
import { router } from 'expo-router';
import { isValidElement, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { User } from '@/data/types';

import { buildTheme } from './palette';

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

export function goBack(fallback = '/rooms') {
  // 주소로 바로 들어오면 웹 브라우저 기록과 앱 화면 쌓임이 달라 router.canGoBack()이 틀릴 수 있어,
  // 쌓인 화면이 실제로 2개 이상일 때만 뒤로 간다
  if (stackDepth(navRef?.getRootState?.()) > 1) router.back();
  else router.replace(fallback);
}

// ---------- 알림창 (웹에서는 브라우저 기본창) ----------

export function notify(message: string) {
  if (Platform.OS === 'web') window.alert(message);
  else Alert.alert('', message);
}

export function confirmAsk(message: string, onYes: () => void, yesLabel = '확인') {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert('', message, [
    { text: '취소', style: 'cancel' },
    { text: yesLabel, style: 'destructive', onPress: onYes },
  ]);
}

// ---------- 화면 틀 ----------

/** 웹에서는 가운데 휴대폰 폭으로 보여 준다 */
export function Frame({ children }: { children: ReactNode }) {
  return (
    <View style={s.outside}>
      <View style={s.frame}>{children}</View>
    </View>
  );
}

/** 이름 글꼴 (Fraunces SemiBold Italic, _layout에서 불러온다) */
export const WORDMARK_FONT = 'Fraunces_600SemiBold_Italic';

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

export function Screen({
  brand,
  title,
  back = true,
  right,
  children,
  scroll = true,
  footer,
}: {
  /** 제목 자리에 로고를 보여 준다 (홈) */
  brand?: boolean;
  title?: string;
  back?: boolean;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
}) {
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      {(brand || title !== undefined || back) && (
        <View style={s.header}>
          <View style={s.headerSide}>
            {back && (
              <Pressable onPress={() => goBack()} hitSlop={12}>
                <Text style={s.headerBack}>←</Text>
              </Pressable>
            )}
          </View>
          {brand ? (
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Brand size={26} />
            </View>
          ) : (
            <Text style={s.headerTitle} numberOfLines={1}>
              {title}
            </Text>
          )}
          <View style={[s.headerSide, { alignItems: 'flex-end' }]}>{right}</View>
        </View>
      )}
      {scroll ? <ScrollView contentContainerStyle={s.body}>{children}</ScrollView> : <View style={{ flex: 1 }}>{children}</View>}
      {footer && <View style={s.footer}>{footer}</View>}
    </SafeAreaView>
  );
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
      style={({ pressed }) => [
        s.btn,
        kind === 'primary' && { backgroundColor: theme.primary },
        kind === 'secondary' && { backgroundColor: theme.fill },
        kind === 'danger' && { backgroundColor: theme.fill },
        kind === 'text' && { backgroundColor: 'transparent', paddingVertical: 8 },
        disabled && { opacity: 0.35 },
        pressed && { opacity: 0.7 },
        style,
      ]}>
      <Text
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
      {maxLength && (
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
  const inner = (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: user.color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.4 }}>{user.name.slice(0, 1)}</Text>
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

export function Photo({ uri, ratio = 4 / 5, radius = 12, style }: { uri?: string; ratio?: number; radius?: number; style?: object }) {
  return (
    <View style={[{ width: '100%', aspectRatio: ratio, borderRadius: radius, overflow: 'hidden', backgroundColor: theme.fill }, style]}>
      {uri && <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />}
    </View>
  );
}

export function RoomCover({ uri, color, size = 52 }: { uri?: string; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: 14, overflow: 'hidden', backgroundColor: theme.dark ? theme.fill : color }}>
      {uri && <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />}
    </View>
  );
}

// ---------- 상태 ----------

export function Loading() {
  return (
    <View style={{ padding: 40 }}>
      <ActivityIndicator color={theme.primaryText} />
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={s.notice}>
      <T center>{message}</T>
      {onRetry && <Btn label="다시 시도" kind="secondary" onPress={onRetry} />}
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
  screen: { flex: 1, backgroundColor: theme.bg },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  headerSide: { width: 72 },
  headerBack: { fontSize: 22, color: theme.text },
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
});
