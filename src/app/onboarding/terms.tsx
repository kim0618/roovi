import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Btn, Screen, theme } from '@/ui/kit';
import { type LegalDoc, PRIVACY, TERMS } from '@/lib/legal';
import { LegalText } from '@/ui/LegalText';
import { pushOnce } from '@/lib/nav';

type Key = 'age' | 'terms' | 'privacy' | 'notice7' | 'beta';
const ITEMS: { key: Key; label: string; desc?: string; doc?: LegalDoc }[] = [
  { key: 'age', label: '만 14세 이상이에요' },
  // 약관·방침은 들어가서 보지 않고 펼친 채로(12/18 사용자 "들어가서 보게 하지 말고 펼쳐진 상태로")
  { key: 'terms', label: '이용약관', doc: TERMS },
  { key: 'privacy', label: '개인정보처리방침', doc: PRIVACY },
  { key: 'notice7', label: '사진은 7일 뒤 사라져요', desc: '남기고 싶은 사진은 기간 안에 저장해 주세요.' },
  // 베타 동안 운영자 사진 열람(12/18 사용자 결정). 앱스토어 심사 제출 전에 관리자 스위치를 끄고 이 항목도 뺀다
  { key: 'beta', label: '사진 열람', desc: '베타 기간에는 오류와 악용을 확인하려고 운영자가 룸 사진과 한 줄 글을 볼 수 있어요. 정식 출시 전에 꺼져요.' },
];

/**
 * 처음 가입할 때 약관 동의와 나이 확인 (12/15)
 * - 국내 앱처럼 체크 동그라미: 맨 위 "모두 동의"(루비), 그 아래 항목 5개. 약관·방침은 들어가지 않고 항목 아래에 전문을 그대로 펼친다(상자·안쪽 스크롤 없음)
 * - 7일 항목과 베타 열람 항목만 한 줄 설명(7일은 이 앱의 약속, 베타 열람은 예상 못 할 내용이라 직접 보여야 함)
 */
export default function Terms() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [on, setOn] = useState<Record<Key, boolean>>({ age: false, terms: false, privacy: false, notice7: false, beta: false });
  const all = Object.values(on).every(Boolean);
  const setAll = (v: boolean) => setOn({ age: v, terms: v, privacy: v, notice7: v, beta: v });

  return (
    <Screen title="시작하기 전에" footer={<Btn label="동의하고 계속" disabled={!all} onPress={() => pushOnce({ pathname: '/onboarding/profile', params: next ? { next } : {} })} />}>
      <Pressable onPress={() => setAll(!all)} accessibilityRole="checkbox" accessibilityState={{ checked: all }} accessibilityLabel="모두 동의" style={[st.allRow, all && { borderColor: theme.primaryText }]}>
        <Check on={all} big />
        <Text style={st.allText}>모두 동의</Text>
      </Pressable>
      <View style={{ gap: 2 }}>
        {ITEMS.map((it) => (
          <View key={it.key}>
          <View style={st.row}>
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
          </View>
          {/* 약관·방침 전문: 들어가지 않고 항목 아래에 그대로 쭉 펼친다(12/18 사용자, 따로 상자·스크롤 영역 없이 화면 스크롤만) */}
          {it.doc && (
            <View style={{ paddingLeft: 50, paddingRight: 16, paddingBottom: 12 }}>
              <LegalText doc={it.doc} small />
            </View>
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
