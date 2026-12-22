import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { suggestedName, updateProfile } from '@/data/api';
import { Avatar, Btn, Screen, theme } from '@/ui/kit';

const MAX = 12;

/**
 * 처음 프로필 설정 (12/15): 룸 만들기와 같은 모양, 이름 하나를 크게
 * - 얼굴은 이름 첫 글자가 바로 들어가는 동그라미(눌러도 안 되던 "사진 바꾸기"는 뺌)
 * - 카카오 닉네임·구글 이름을 미리 넣어 둔다(12/21, 그대로 완료하거나 고쳐 쓰면 된다)
 */
export default function ProfileSetup() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [name, setName] = useState(() => suggestedName(MAX));
  return (
    <Screen
      title="프로필"
      footer={
        <Btn
          label="완료"
          disabled={name.trim().length === 0}
          onPress={async () => {
            await updateProfile(name.trim());
            router.replace(next?.startsWith('/') ? next : '/rooms');
          }}
        />
      }>
      <View style={st.wrap}>
        <Avatar user={{ id: 'me', name: name.trim() || ' ', color: name.trim() ? '#B06A55' : theme.fill }} size={96} />
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="룸에서 보일 이름"
          placeholderTextColor={theme.faint}
          maxLength={MAX}
          autoFocus
          accessibilityLabel="이름"
          style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
        <View style={[st.line, !!name && { backgroundColor: theme.primaryText }]} />
        {name.length >= MAX * 0.8 && (
          <Text style={st.count}>
            {name.length}/{MAX}
          </Text>
        )}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 36 },
  input: { width: '100%', textAlign: 'center', color: theme.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, paddingVertical: 8, marginTop: 24 },
  line: { width: 160, height: 2, borderRadius: 1, backgroundColor: theme.line, marginTop: 4 },
  count: { color: theme.faint, fontSize: 12, marginTop: 8 },
});
