import Ionicons from '@expo/vector-icons/Ionicons';
import { deleteAccount } from '@/data/api';
import { router } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Btn, confirmAsk, notify, Screen, theme } from '@/ui/kit';

type Icon = ComponentProps<typeof Ionicons>['name'];

const POINTS: { icon: Icon; text: string }[] = [
  { icon: 'images-outline', text: '내가 올린 사진, 댓글, 반응이 모든 룸에서 지워져요' },
  { icon: 'swap-horizontal-outline', text: '내가 방장인 룸은 다른 멤버에게 넘어가고, 혼자 있는 룸은 삭제돼요' },
  { icon: 'people-outline', text: '이미 다른 멤버가 저장한 사진은 그 사람의 기기에 남을 수 있어요' },
  { icon: 'download-outline', text: '남기고 싶은 사진은 삭제 전에 저장해 주세요' },
];

/** 계정 삭제 (12/15, 웹 경로로도 들어올 수 있어야 함: 스토어 요구): 선 아이콘 한 줄씩 + 약관 화면과 같은 체크 동그라미 */
export default function DeleteAccount() {
  const [ok, setOk] = useState(false);
  return (
    <Screen
      title="계정 삭제"
      footer={<Btn label="계정 삭제" kind="danger" disabled={!ok} onPress={() => confirmAsk('계정을 삭제할까요?', '되돌릴 수 없어요.', () => {
              deleteAccount().then(
                () => router.replace('/'),
                (e: unknown) => notify(e instanceof Error ? e.message : '잠시 뒤에 다시 시도해 주세요.'),
              );
            }, '삭제')} />}>
      <Text style={st.lead}>계정을 삭제하면</Text>
      <View style={{ gap: 16 }}>
        {POINTS.map((p) => (
          <View key={p.icon} style={st.point}>
            <Ionicons name={p.icon} size={20} color={theme.sub} />
            <Text style={st.pointText}>{p.text}</Text>
          </View>
        ))}
      </View>
      <Pressable onPress={() => setOk(!ok)} accessibilityRole="checkbox" accessibilityState={{ checked: ok }} accessibilityLabel="위 내용을 확인했어요" style={[st.check, ok && { borderColor: theme.danger }]}>
        <View style={[st.circle, ok ? { backgroundColor: theme.danger, borderColor: theme.danger } : null]}>
          <Ionicons name="checkmark" size={14} color={ok ? '#fff' : theme.faint} />
        </View>
        <Text style={st.checkText}>위 내용을 확인했어요</Text>
      </Pressable>
    </Screen>
  );
}

const st = StyleSheet.create({
  lead: { color: theme.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 8 },
  point: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  pointText: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 21 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: theme.line, marginTop: 8 },
  circle: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: theme.line, alignItems: 'center', justifyContent: 'center' },
  checkText: { color: theme.text, fontSize: 15, fontWeight: '600' },
});
