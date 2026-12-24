import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { reportPost } from '@/data/api';
import { Btn, goBackBy, notify, Screen, theme } from '@/ui/kit';

const REASONS = ['불쾌하거나 선정적인 내용', '괴롭힘·따돌림', '나를 허락 없이 찍은 사진', '폭력·위험한 내용', '기타'];

/** 신고 (12/15): 이유는 한 줄씩 동그라미 고르기, "기타"면 아래 입력 칸 */
export default function Report() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  return (
    <Screen
      title="신고"
      footer={
        <Btn
          label="신고하기"
          kind="danger"
          disabled={!reason || (reason === '기타' && !detail.trim())}
          onPress={async () => {
            try {
              const roomId = await reportPost(postId, reason === '기타' ? detail.trim() : reason);
              notify('신고했어요. 내 화면에서는 가려 둘게요.');
              // 신고한 사진은 내 화면에서 가려지므로 사진 상세까지 닫고 그 전 화면으로
              goBackBy(2, roomId ? `/room/${roomId}` : '/rooms');
            } catch (e) {
              notify(e instanceof Error ? e.message : '신고하지 못했어요');
            }
          }}
        />
      }>
      <Text style={st.lead}>어떤 문제인가요?</Text>
      <View style={st.group}>
        {REASONS.map((r, i) => {
          const on = r === reason;
          return (
            <Pressable key={r} onPress={() => setReason(r)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[st.row, i > 0 && st.line]}>
              <Text style={st.label}>{r}</Text>
              <View style={[st.radio, on && { borderColor: theme.primaryText }]}>{on && <View style={st.dot} />}</View>
            </Pressable>
          );
        })}
      </View>
      {reason === '기타' && (
        <TextInput
          value={detail}
          onChangeText={setDetail}
          placeholder="내용을 적어 주세요"
          placeholderTextColor={theme.faint}
          maxLength={200}
          multiline
          style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  lead: { color: theme.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 8 },
  group: { borderRadius: 14, backgroundColor: theme.fill, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 52, paddingHorizontal: 16 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line },
  label: { flex: 1, color: theme.text, fontSize: 15 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: theme.line, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.primaryText },
  input: { minHeight: 96, borderRadius: 14, backgroundColor: theme.fill, padding: 14, color: theme.text, fontSize: 15, textAlignVertical: 'top' },
});
