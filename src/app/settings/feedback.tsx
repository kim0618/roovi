import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput } from 'react-native';

import { sendFeedback } from '@/data/api';
import { Btn, goBack, notify, Screen, theme } from '@/ui/kit';

/** 의견 보내기 (12/22): 운영자에게 기능 요청·의견. 보내기만 하고 답장·목록은 없다 */
export default function Feedback() {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Screen
      title="의견 보내기"
      footer={
        <Btn
          label={busy ? '보내는 중' : '보내기'}
          disabled={!body.trim() || busy}
          onPress={async () => {
            setBusy(true);
            try {
              await sendFeedback(body);
              notify('보냈어요. 고마워요!');
              goBack('/me');
            } catch (e) {
              notify(e instanceof Error ? e.message : '보내지 못했어요');
              setBusy(false);
            }
          }}
        />
      }>
      <Text style={st.lead}>roovi에 바라는 점이 있나요?</Text>
      <TextInput
        value={body}
        onChangeText={setBody}
        placeholder="있었으면 하는 기능, 불편한 점, 무엇이든 적어 주세요"
        placeholderTextColor={theme.faint}
        maxLength={1000}
        multiline
        autoFocus
        style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
      />
    </Screen>
  );
}

const st = StyleSheet.create({
  lead: { color: theme.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 8 },
  input: { minHeight: 180, borderRadius: 14, backgroundColor: theme.fill, padding: 14, color: theme.text, fontSize: 15, lineHeight: 22, textAlignVertical: 'top' },
});
