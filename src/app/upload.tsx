import Ionicons from '@expo/vector-icons/Ionicons';
import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { createTextPost, getMyRooms, getUploadState, uploadPost, useQuery } from '@/data/api';
import type { Align, Room } from '@/data/types';
import { openUploadSheet, pickedPhoto } from '@/lib/startUpload';
import { AlignPicker, Btn, defaultAlign, ErrorBox, goBack, INK, Loading, Notice, notify, Polaroid, Screen, T, DEFAULT_PAPER, PaperPicker, paperOf, TextShotInput, theme } from '@/ui/kit';

const HAND = 'NanumPenScript';
const MAX = 80;
/** 한 줄 칸 글씨 한 줄 높이 */
const HAND_LINE = 30;
/** 글만 쓰기 글씨 크기: 보이는 카드(kit TextShot)와 같은 규칙, 짧을수록 크게 */

/**
 * 올리기 (12/14 3차): + 를 누르면 [촬영] [앨범에서 고르기] 선택창(src/ui/UploadSheet.tsx) → 고른 사진이 든 이 화면.
 * 사진 없는 올리기 화면은 없다(주소로 바로 오거나 새로 고침해 사진이 없으면 룸 목록으로).
 * 올린 사진은 STORY에서 폴라로이드 한 장이 되므로, 올리는 순간부터 폴라로이드에 쓰는 모양
 * - 가운데 폴라로이드 한 장: 사진 칸(4:5) + 아래 흰 칸에 손글씨로 한 줄
 * - 보낼 룸은 공유창처럼 룸 커버 동그라미(줄바꿈), 고르면 루비 테두리 + 체크
 * - 버튼 글자가 보낼 곳을 그대로 보여 줌("제주 여행에 올리기")
 * - 글만 쓰기(?text=1, 12/24): 사진 칸 자리에 바로 손글씨로 쓴다(80자, 짧을수록 크게). 아래 한 줄 칸은 없음
 */
export default function Upload() {
  const { room, pick: pickKey, text: textParam } = useLocalSearchParams<{ room?: string; pick?: string; text?: string }>();
  const textMode = textParam === '1';
  const state = useQuery(getUploadState);
  const rooms = useQuery(getMyRooms);
  const [fontsLoaded] = useFonts({ [HAND]: NanumPenScript_400Regular });
  const [photo, setPhoto] = useState<string | undefined>(() => pickedPhoto(pickKey));
  const changeRef = useRef<ComponentRef<typeof Pressable>>(null);
  // 아직 안 건드렸으면(undefined) 룸 안에서 왔을 땐 그 룸, 룸이 하나뿐이면 그 룸이 골라진 채로(12/18 5명 시험: 한 번 더 눌러야 했음)
  const [touched, setPicked] = useState<string[] | undefined>(room ? [room] : undefined);
  const picked = touched ?? (rooms.data?.length === 1 ? [rooms.data[0].id] : []);
  const [message, setMessage] = useState('');
  const [paper, setPaper] = useState(DEFAULT_PAPER);
  // 글 정렬(12/26 이용자 의견): 글 카드는 가운데, 사진 밑 한 줄은 오른쪽에서 시작
  const [align, setAlign] = useState<Align>(() => defaultAlign(textMode));
  const [msgH, setMsgH] = useState(HAND_LINE);
  const line = message.length > 40 ? 26 : HAND_LINE;
  const [busy, setBusy] = useState(false);
  // 12/23 갤럭시(360×620 브라우저): 폴라로이드가 화면을 거의 다 채워 보낼 룸이 버튼 밑으로 밀려 잘렸다.
  // 제목·버튼·보낼 룸 한 줄이 같이 보이게 화면 높이에 맞춰 폭을 정한다. 처음 높이로 고정(자판이 뜰 때 사진이 줄어들지 않게)
  const [paperW] = useState(() => {
    const { width, height } = Dimensions.get('window');
    return Math.max(200, Math.min(340, width * 0.86, (height - 345) / 1.25));
  });

  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

  if (!photo && !textMode) return <Redirect href="/rooms" />;
  if (state.loading || rooms.loading) return <Screen title="올리기">{<Loading />}</Screen>;
  if (state.error) return <Screen title="올리기">{<ErrorBox message={state.error} />}</Screen>;
  const s = state.data!;
  const left = s.limit - s.used;
  const locked = s.blocked || left <= 0;
  const target = picked.length === 1 ? rooms.data?.find((r) => r.id === picked[0])?.name : undefined;
  const label = busy ? '올리는 중…' : picked.length === 0 ? '보낼 룸을 골라 주세요' : target ? `${target}에 올리기` : `${picked.length}개 룸에 올리기`;

  return (
    <Screen
      title="올리기"
      footer={
        <Btn
          label={label}
          disabled={picked.length === 0 || busy || locked || (textMode && !message.trim())}
          onPress={async () => {
            setBusy(true);
            try {
              if (textMode) await createTextPost(picked, message.trim(), paper, align);
              else await uploadPost(photo!, picked, message.trim(), align);
              // 룸 하나에 올렸으면 그 룸으로 가서 올라간 걸 바로 보여 준다(룸 안에서 올렸으면 그대로 돌아감)
              if (!room && picked.length === 1) router.replace(`/room/${picked[0]}`);
              else goBack();
            } catch (e) {
              notify(e instanceof Error ? e.message : '올리지 못했어요');
            } finally {
              setBusy(false);
            }
          }}
        />
      }>
      {s.blocked && <Notice tone="warn">지금은 사진을 올릴 수 없어요</Notice>}
      {!s.blocked && left <= 0 && <Notice tone="warn">오늘 10장을 다 올렸어요</Notice>}

      {textMode && (
        <Polaroid
          width={paperW}
          tilt={-1}
          lift="high"
          pad={12}
          style={st.paper}
          photoBg={paperOf(paper).bg}
          photo={
            <TextShotInput value={message} onChange={setMessage} label="글 쓰기" placeholder="여기에 적어 주세요" max={MAX} paper={paper} align={align} />
          }
          caption={
            <View style={st.textFoot}>
              {message.length >= MAX * 0.8 && (
                <Text style={st.count}>
                  {message.length}/{MAX}
                </Text>
              )}
            </View>
          }
        />
      )}
      {textMode && <PaperPicker value={paper} onChange={setPaper} />}
      {textMode && <AlignPicker value={align} onChange={setAlign} />}

      {/* 폴라로이드: 사진 + 아래 흰 칸에 손글씨 한 줄 */}
      {!textMode && photo && (
        <Polaroid
          width={paperW}
          tilt={-1}
          lift="high"
          pad={12}
          style={st.paper}
          photo={
            <>
              <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
              <Pressable
                ref={changeRef}
                onPress={() => changeRef.current?.measureInWindow((x, y, w, h) => openUploadSheet({ title: '사진 바꾸기', anchor: { x, y, w, h }, onPick: setPhoto }))} hitSlop={8} accessibilityRole="button" accessibilityLabel="다른 사진 고르기" style={st.change}>
                <Ionicons name="images-outline" size={15} color="#fff" />
                <Text style={st.changeText}>바꾸기</Text>
              </Pressable>
            </>
          }
          caption={
            <View style={st.caption}>
              {/* 12/21 사용자 "텍스트 쓰는것도 없는데": 비어 있을 땐 연필 + 쓰는 줄로 칸임을 보이게. 글은 폴라로이드 오른쪽 아래에 쓰듯 오른쪽 정렬("오른쪽에 써지는게 더 자연스럽지않나") */}
              {/* 길게 쓰면 칸이 다섯 줄까지 자라고, 40자를 넘으면 글씨를 조금 줄인다(좁은 폰에서 80자가 다섯 줄)(한 줄 칸이면 앞부분이 밀려 안 보였음, 12/23). 줄바꿈 글자는 받지 않는다 */}
              <TextInput
                value={message}
                onChangeText={(t) => setMessage(t.replace(/\n/g, ''))}
                multiline
                submitBehavior="blurAndSubmit"
                onContentSizeChange={(e) => setMsgH(Math.min(line * 5, Math.max(line, Math.ceil(e.nativeEvent.contentSize.height))))}
                placeholder="한 줄 남기기"
                placeholderTextColor="rgba(59,47,39,0.55)"
                maxLength={MAX}
                accessibilityLabel="한 줄 남기기"
                spellCheck={false}
                autoCorrect={false}
                style={[st.hand, { textAlign: align, height: msgH, fontSize: line === HAND_LINE ? 24 : 20, lineHeight: line, fontFamily: fontsLoaded ? HAND : undefined }, Platform.OS === 'web' && ({ outlineStyle: 'none', resize: 'none' } as object)]}
              />
              {!message && <Ionicons name="pencil" size={17} color="rgba(59,47,39,0.55)" />}
              {message.length >= MAX * 0.8 && (
                <Text style={st.count}>
                  {message.length}/{MAX}
                </Text>
              )}
            </View>
          }
        />
      )}

      {!textMode && photo && <AlignPicker value={align} onChange={setAlign} />}

      {/* 보낼 룸: 공유창처럼 룸 커버 동그라미 */}
      <View style={{ gap: 10 }}>
        <T bold>보낼 룸</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 14 }}>
          {rooms.data?.map((r) => (
            <RoomPick key={r.id} room={r} on={picked.includes(r.id)} onPress={() => toggle(r.id)} />
          ))}
        </View>
      </View>
    </Screen>
  );
}

function RoomPick({ room, on, onPress }: { room: Room; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={room.name} style={{ width: 56, alignItems: 'center', gap: 4 }}>
      <View style={[st.ring, on && { borderColor: theme.primaryText }]}>
        <View style={[st.cover, { backgroundColor: room.cover ? theme.fill : room.coverColor }]}>
          {room.cover ? <Image source={{ uri: room.cover }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text style={st.initial}>{room.name.slice(0, 1)}</Text>}
        </View>
        {on && (
          <View style={st.check}>
            <Ionicons name="checkmark" size={11} color="#fff" />
          </View>
        )}
      </View>
      <Text numberOfLines={1} style={[st.roomName, on && { color: theme.text, fontWeight: '700' }]}>
        {room.name}
      </Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  paper: { alignSelf: 'center', marginTop: 8 },
  textFoot: { height: 34, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 4 },
  change: { position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 11, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.55)' },
  changeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  caption: { minHeight: 52, paddingVertical: 10, marginTop: 6, marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(59,47,39,0.16)' },
  hand: { flex: 1, color: INK, fontSize: 24, lineHeight: HAND_LINE, paddingVertical: 0, textAlign: 'right' },
  count: { color: 'rgba(59,47,39,0.45)', fontSize: 11 },
  ring: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  cover: { flex: 1, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#3B2F27', fontSize: 17, fontWeight: '700' },
  check: { position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: 9, backgroundColor: theme.primary, borderWidth: 2, borderColor: theme.bg, alignItems: 'center', justifyContent: 'center' },
  roomName: { color: theme.sub, fontSize: 12, maxWidth: 56 },
});
