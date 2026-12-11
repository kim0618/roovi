import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { createRoom, getMe, useQuery } from '@/data/api';
import { Btn, Field, notify, RoomCover, Screen, T } from '@/ui/kit';

/** 룸 만들기: 이름 + 대표 이미지 → 바로 초대 화면으로 */
export default function NewRoom() {
  const me = useQuery(getMe);
  const [name, setName] = useState('');
  const full = (me.data?.ownedCount ?? 0) >= 5;

  return (
    <Screen
      title="룸 만들기"
      footer={
        <Btn
          label="만들고 초대하기"
          disabled={!name.trim() || full}
          onPress={async () => {
            try {
              const room = await createRoom(name.trim());
              router.replace(`/room/${room.id}/invite?fresh=1`);
            } catch (e) {
              notify(e instanceof Error ? e.message : '만들지 못했어요');
            }
          }}
        />
      }>
      <View style={{ alignItems: 'center', gap: 8, marginVertical: 8 }}>
        <RoomCover color="#e3e3e3" size={96} />
        <T small sub>
          대표 이미지 고르기
        </T>
      </View>
      <Field label="룸 이름" value={name} onChange={setName} placeholder="예: 대학 동기, 우리 가족, 나만의 기록" maxLength={20} />
      <View style={{ gap: 4 }}>
        <T small sub>
          · 최대 10명까지 들어올 수 있어요
        </T>
        <T small sub>
          · 혼자 쓰는 개인 룸으로 써도 돼요
        </T>
        <T small sub>
          · 만든 룸 {me.data?.ownedCount ?? '-'}/5
        </T>
      </View>
      {full && (
        <T small danger>
          룸은 5개까지 만들 수 있어요.
        </T>
      )}
    </Screen>
  );
}
