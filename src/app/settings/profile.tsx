import { useState } from 'react';
import { View } from 'react-native';

import { getMe, updateProfile, useQuery } from '@/data/api';
import { Avatar, Btn, Field, goBack, Loading, Screen, T } from '@/ui/kit';

/** 프로필 수정 */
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
          disabled={!value.trim()}
          onPress={async () => {
            await updateProfile(value.trim());
            goBack('/me');
          }}
        />
      }>
      <View style={{ alignItems: 'center', gap: 8, marginVertical: 12 }}>
        <Avatar user={{ ...q.data, name: value || '?' }} size={88} />
        <T small sub>
          사진 바꾸기
        </T>
      </View>
      <Field label="이름" value={value} onChange={setName} maxLength={12} />
    </Screen>
  );
}
