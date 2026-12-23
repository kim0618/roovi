import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { getMe, setAvatar, updateProfile, useQuery } from '@/data/api';
import { openAvatarSheet } from '@/lib/startUpload';
import { Avatar, Btn, goBack, Loading, notify, Screen, theme } from '@/ui/kit';

const MAX = 12;

/**
 * 프로필 수정 (12/15): 처음 프로필 설정과 같은 모양(얼굴 + 큰 이름 한 줄)
 * 12/21 프로필 사진: 얼굴을 누르면 촬영·앨범·지우기. 고른 사진은 미리 보여 주고 "저장"할 때 올린다
 */
export default function EditProfile() {
  const q = useQuery(getMe);
  const [name, setName] = useState<string>();
  // undefined = 그대로, null = 지우기, 문자열 = 새로 고른 사진
  const [pick, setPick] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const faceRef = useRef<ComponentRef<typeof View>>(null);
  if (!q.data) return <Screen title="프로필 수정">{<Loading />}</Screen>;
  const me = q.data;
  const value = name ?? me.name;
  const photo = pick === undefined ? me.photo : (pick ?? undefined);
  const nameChanged = !!value.trim() && value.trim() !== me.name;
  const changed = nameChanged || pick !== undefined;
  return (
    <Screen
      title="프로필 수정"
      footer={
        <Btn
          label={busy ? '저장하는 중…' : '저장'}
          disabled={!value.trim() || !changed || busy}
          onPress={async () => {
            setBusy(true);
            try {
              if (pick !== undefined) await setAvatar(pick);
              if (nameChanged) await updateProfile(value.trim());
              goBack('/me');
            } catch (e) {
              notify(e instanceof Error ? e.message : '저장하지 못했어요');
              setBusy(false);
            }
          }}
        />
      }>
      <View style={st.wrap}>
        <Pressable
          onPress={() => openAvatarSheet(setPick, photo ? () => setPick(null) : undefined, undefined, faceRef.current)}
          accessibilityRole="button"
          accessibilityLabel="프로필 사진 바꾸기">
          <View ref={faceRef}>
          <Avatar user={{ ...me, name: value.trim() || ' ', photo }} size={96} />
          <View style={st.badge}>
            <Ionicons name="camera" size={15} color={theme.text} />
          </View>
          </View>
        </Pressable>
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
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.dark ? '#2c2b31' : theme.fill,
    borderWidth: 2,
    borderColor: theme.bg,
  },
  input: { width: '100%', textAlign: 'center', color: theme.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, paddingVertical: 8, marginTop: 24 },
  line: { width: 160, height: 2, borderRadius: 1, marginTop: 4 },
  count: { color: theme.faint, fontSize: 12, marginTop: 8 },
});
