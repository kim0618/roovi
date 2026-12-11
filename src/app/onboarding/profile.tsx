import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { updateProfile } from '@/data/api';
import { Avatar, Btn, Field, Screen, T } from '@/ui/kit';

/** 처음 프로필 설정 */
export default function ProfileSetup() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [name, setName] = useState('');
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
      <View style={{ alignItems: 'center', gap: 8, marginVertical: 12 }}>
        <Avatar user={{ id: 'me', name: name || '?', color: '#8a8f98' }} size={88} />
        <T small sub>
          사진 바꾸기
        </T>
      </View>
      <Field label="이름" value={name} onChange={setName} placeholder="룸에서 보일 이름" maxLength={12} />
      <T small sub>
        이름은 같은 룸 멤버에게만 보여요.
      </T>
    </Screen>
  );
}
