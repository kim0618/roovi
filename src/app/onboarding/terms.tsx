import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Btn, Screen, theme } from '@/ui/kit';
import { pushOnce } from '@/lib/nav';

type Key = 'age' | 'terms' | 'privacy' | 'notice7';
const ITEMS: { key: Key; label: string; desc?: string; link?: boolean }[] = [
  { key: 'age', label: '만 14세 이상이에요' },
  { key: 'terms', label: '이용약관', link: true },
  { key: 'privacy', label: '개인정보처리방침', link: true },
  { key: 'notice7', label: '사진은 7일 뒤 사라져요', desc: '남기고 싶은 사진은 기간 안에 저장해 주세요.' },
];

/**
 * 처음 가입할 때 약관 동의와 나이 확인 (12/15)
 * - 국내 앱처럼 체크 동그라미: 맨 위 "모두 동의"(루비), 그 아래 항목 4개. 약관·방침은 줄 오른쪽 > 로 전문
 * - 7일 항목만 한 줄 설명(이 앱의 약속이라 남김)
 */
export default function Terms() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [on, setOn] = useState<Record<Key, boolean>>({ age: false, terms: false, privacy: false, notice7: false });
  const all = Object.values(on).every(Boolean);
  const setAll = (v: boolean) => setOn({ age: v, terms: v, privacy: v, notice7: v });

  return (
    <Screen title="시작하기 전에" footer={<Btn label="동의하고 계속" disabled={!all} onPress={() => pushOnce({ pathname: '/onboarding/profile', params: next ? { next } : {} })} />}>
      <Pressable onPress={() => setAll(!all)} accessibilityRole="checkbox" accessibilityState={{ checked: all }} accessibilityLabel="모두 동의" style={[st.allRow, all && { borderColor: theme.primaryText }]}>
        <Check on={all} big />
        <Text style={st.allText}>모두 동의</Text>
      </Pressable>
      <View style={{ gap: 2 }}>
        {ITEMS.map((it) => (
          <View key={it.key} style={st.row}>
            <Pressable onPress={() => setOn((o) => ({ ...o, [it.key]: !o[it.key] }))} accessibilityRole="checkbox" accessibilityState={{ checked: on[it.key] }} accessibilityLabel={it.label} style={st.rowMain}>
              <Check on={on[it.key]} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.label}>
                  {it.label}
                  <Text style={st.req}> 필수</Text>
                </Text>
                {it.desc && <Text style={st.desc}>{it.desc}</Text>}
              </View>
            </Pressable>
            {it.link && (
              <Pressable onPress={() => pushOnce('/settings/legal')} hitSlop={10} accessibilityRole="link" accessibilityLabel={`${it.label} 전문 보기`}>
                <Ionicons name="chevron-forward" size={18} color={theme.faint} />
              </Pressable>
            )}
          </View>
        ))}
      </View>
    </Screen>
  );
}

function Check({ on, big }: { on: boolean; big?: boolean }) {
  const size = big ? 26 : 22;
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }, on ? { backgroundColor: theme.primary } : { borderWidth: 1.5, borderColor: theme.line }]}>
      <Ionicons name="checkmark" size={size * 0.62} color={on ? '#fff' : theme.faint} />
    </View>
  );
}

const st = StyleSheet.create({
  allRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 60, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: theme.line, marginTop: 8, marginBottom: 6 },
  allText: { color: theme.text, fontSize: 17, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, minHeight: 52 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  label: { color: theme.text, fontSize: 15 },
  req: { color: theme.faint, fontSize: 12 },
  desc: { color: theme.sub, fontSize: 12 },
});
