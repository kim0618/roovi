import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { getMe, updateProfile, useQuery } from '@/data/api';
import { Avatar, Btn, goBack, Loading, Screen, theme } from '@/ui/kit';

const MAX = 12;

/** 프로필 수정 (12/15): 처음 프로필 설정과 같은 모양(얼굴 + 큰 이름 한 줄) */
export default function EditProfile() {
  const q = useQuery(getMe);
  const [name, setName] = useState<string>();
  if (!q.data) return <Screen title="프로필 수정">{<Loading />}</Screen>;
  const value = name ?? q.data.name;
  return (
    <Screen
      title="프로필 수정"
      footer={
        <Btn
          label="저장"
          disabled={!value.trim() || value.trim() === q.data.name}
          onPress={async () => {
            await updateProfile(value.trim());
            goBack('/me');
          }}
        />
      }>
      <View style={st.wrap}>
        <Avatar user={{ ...q.data, name: value.trim() || ' ' }} size={96} />
        <TextInput
          value={value}
          onChangeText={setName}
          maxLength={MAX}
          accessibilityLabel="이름"
          style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
        <View style={[st.line, { backgroundColor: theme.primaryText }]} />
        {value.length >= MAX * 0.8 && (
          <Text style={st.count}>
            {value.length}/{MAX}
          </Text>
        )}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 36 },
  input: { width: '100%', textAlign: 'center', color: theme.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, paddingVertical: 8, marginTop: 24 },
  line: { width: 160, height: 2, borderRadius: 1, marginTop: 4 },
  count: { color: theme.faint, fontSize: 12, marginTop: 8 },
});
