import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { createRoom, getMe, useQuery } from '@/data/api';
import { Btn, notify, Notice, Screen, theme } from '@/ui/kit';

const MAX = 20;
const IDEAS = ['대학 동기', '우리 가족', '나만의 기록', '여행', '운동 메이트'];

/**
 * 룸 만들기 (12/15): 이름 하나만 크게 쓰고 바로 초대로
 * - 홈 카드의 얼굴은 그 룸의 가장 최근 사진이라 대표 이미지는 고르지 않는다(눌러도 안 되던 빈 상자 삭제)
 * - 설명 줄 없음. 이름 예시는 누르면 채워지는 알약으로, 5개를 다 만들었을 때만 안내
 */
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
      {full && <Notice tone="warn">룸은 5개까지 만들 수 있어요</Notice>}
      <View style={[st.wrap, full && { opacity: 0.4 }]} pointerEvents={full ? 'none' : 'auto'}>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="룸 이름"
          placeholderTextColor={theme.faint}
          maxLength={MAX}
          autoFocus={!full}
          accessibilityLabel="룸 이름"
          style={[st.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
        <View style={[st.line, !!name && { backgroundColor: theme.primaryText }]} />
        {name.length >= MAX * 0.8 && (
          <Text style={st.count}>
            {name.length}/{MAX}
          </Text>
        )}
        <View style={st.ideas}>
          {IDEAS.map((v) => (
            <Pressable key={v} onPress={() => setName(v)} accessibilityRole="button" style={({ pressed }) => [st.idea, name === v && st.ideaOn, pressed && { opacity: 0.7 }]}>
              <Text style={[st.ideaText, name === v && { color: theme.text }]}>{v}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 48, gap: 0 },
  input: { width: '100%', textAlign: 'center', color: theme.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.6, paddingVertical: 8 },
  line: { width: 160, height: 2, borderRadius: 1, backgroundColor: theme.line, marginTop: 4 },
  count: { color: theme.faint, fontSize: 12, marginTop: 8 },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 28, paddingHorizontal: 8 },
  idea: { height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: theme.line, justifyContent: 'center' },
  ideaOn: { borderColor: theme.primaryText },
  ideaText: { color: theme.sub, fontSize: 14 },
});
