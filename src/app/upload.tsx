import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { getMyRooms, getUploadState, uploadPost, useQuery } from '@/data/api';
import { Btn, ErrorBox, goBack, Field, Loading, Notice, notify, Photo, RoomCover, Screen, T, theme } from '@/ui/kit';

/** 올리기: 사진 고르기 → 보낼 룸 고르기(여러 개) → 한 줄 메시지 */
export default function Upload() {
  const { room } = useLocalSearchParams<{ room?: string }>();
  const state = useQuery(getUploadState);
  const rooms = useQuery(getMyRooms);
  const [photo, setPhoto] = useState<string>();
  const [picked, setPicked] = useState<string[]>(room ? [room] : []);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (camera: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled) setPhoto(res.assets[0].uri);
  };

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  if (state.loading || rooms.loading) return <Screen title="올리기">{<Loading />}</Screen>;
  if (state.error) return <Screen title="올리기">{<ErrorBox message={state.error} />}</Screen>;
  const s = state.data!;
  const left = s.limit - s.used;

  return (
    <Screen
      title="올리기"
      footer={
        <View style={{ gap: 6 }}>
        {!s.blocked && left > 0 && (!photo || picked.length === 0) && (
          <T small sub center>
            {!photo ? '사진을 먼저 골라 주세요' : '보낼 룸을 골라 주세요'}
          </T>
        )}
        <Btn
          label={picked.length > 1 ? `${picked.length}개 룸에 올리기` : '올리기'}
          disabled={!photo || picked.length === 0 || busy || s.blocked || left <= 0}
          onPress={async () => {
            setBusy(true);
            try {
              await uploadPost(photo!, picked, message.trim());
              goBack();
            } catch (e) {
              notify(e instanceof Error ? e.message : '올리지 못했어요');
            } finally {
              setBusy(false);
            }
          }}
        />
        </View>
      }>
      {s.blocked && <Notice tone="warn">지금은 사진을 올릴 수 없어요. 잠시 후 다시 시도해 주세요. 이미 올라온 사진은 그대로 볼 수 있어요.</Notice>}
      {!s.blocked && left <= 0 && <Notice tone="warn">오늘은 10장을 모두 올렸어요. 새벽 4시에 다시 채워져요.</Notice>}
      {!s.blocked && left > 0 && (
        <T small sub>
          오늘 {left}장 더 올릴 수 있어요 (하루 {s.limit}장)
        </T>
      )}

      {photo ? (
        <View style={{ gap: 8 }}>
          <Photo uri={photo} />
          <Btn label="다른 사진 고르기" kind="text" onPress={() => setPhoto(undefined)} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, opacity: s.blocked || left <= 0 ? 0.4 : 1 }} pointerEvents={s.blocked || left <= 0 ? 'none' : 'auto'}>
          <Pressable onPress={() => pick(true)} style={{ flex: 1, aspectRatio: 1, borderRadius: 14, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <T style={{ fontSize: 28 }}>📷</T>
            <T bold>촬영</T>
          </Pressable>
          <Pressable onPress={() => pick(false)} style={{ flex: 1, aspectRatio: 1, borderRadius: 14, backgroundColor: theme.fill, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <T style={{ fontSize: 28 }}>🖼️</T>
            <T bold>앨범에서</T>
          </Pressable>
        </View>
      )}

      <Field value={message} onChange={setMessage} placeholder="한 줄 남기기 (선택)" maxLength={80} />

      <T small sub bold>
        보낼 룸 {picked.length > 0 && `· ${picked.length}개`}
      </T>
      <View style={{ gap: 4 }}>
        {rooms.data?.map((r) => {
          const on = picked.includes(r.id);
          return (
            <Pressable key={r.id} onPress={() => toggle(r.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <RoomCover uri={r.cover} color={r.coverColor} size={40} />
              <T style={{ flex: 1 }}>{r.name}</T>
              <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? theme.primary : theme.line, backgroundColor: on ? theme.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on && <T style={{ color: '#fff', fontSize: 13 }}>✓</T>}
              </View>
            </Pressable>
          );
        })}
      </View>
      <T small faint>
        여러 룸에 동시에 보내도 하루 10장 중 1장만 써요. 위치 정보는 지우고 올려요.
      </T>
    </Screen>
  );
}
