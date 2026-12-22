import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';

import { deleteRoom, getRoom, kickMember, leaveRoom, meId, renameRoom, setRoomCover, transferOwner, useQuery } from '@/data/api';
import { Avatar, confirmAsk, ErrorBox, Loading, notify, Screen, theme } from '@/ui/kit';
import { openAvatarSheet } from '@/lib/startUpload';
import { pushOnce } from '@/lib/nav';

/**
 * 룸 설정 (12/15)
 * - 12/22 맨 위 대표 사진(둥근 사각형, 사람 얼굴과 구분): 방장이 누르면 촬영·앨범·지우기, 고르면 바로 올림. 초대 카드·올리기의 보낼 룸·홈 카드(사진 없을 때)에 쓰임
 * - 그 아래 룸 이름을 크게(방장은 눌러서 바로 고침, 바뀌면 [저장])
 * - 멤버: 맨 위 "초대하기" 줄, 그 아래 얼굴·이름·방장 표시. 방장은 멤버 줄 오른쪽 ⋯ 를 누르면 [방장 넘기기] [내보내기]가 펼쳐짐
 * - 맨 아래 나가기·삭제는 빨간 글자 줄로만(큰 버튼 없음). 7일 설명은 "7일 안내" 화면에 있으므로 여기선 뺌
 */
export default function RoomSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(() => getRoom(id), [id]);
  const [name, setName] = useState<string>();
  const [openMember, setOpenMember] = useState<string>();
  const [coverBusy, setCoverBusy] = useState(false);

  if (q.loading) return <Screen title="룸 설정">{<Loading />}</Screen>;
  if (q.error || !q.data) return <Screen title="룸 설정">{<ErrorBox message={q.error ?? ''} />}</Screen>;
  const { room, members } = q.data;
  const isOwner = room.ownerId === meId();
  const editing = name ?? room.name;
  const dirty = name !== undefined && name.trim() !== '' && name.trim() !== room.name;
  const canLeave = !isOwner;
  // 혼자 남은 방장은 나갈 곳이 없으니 나가기 줄을 숨기고 삭제만 둔다
  const soloOwner = isOwner && members.length <= 1;

  const changeCover = async (uri: string | null) => {
    setCoverBusy(true);
    try {
      await setRoomCover(id, uri);
    } catch (e) {
      notify(e instanceof Error ? e.message : '바꾸지 못했어요');
    } finally {
      setCoverBusy(false);
    }
  };

  return (
    <Screen title="룸 설정">
      {/* 대표 사진 */}
      <View style={st.coverWrap}>
        <Pressable
          disabled={!isOwner || coverBusy}
          onPress={() => openAvatarSheet((uri) => changeCover(uri), room.cover ? () => changeCover(null) : undefined, '대표 사진')}
          accessibilityRole={isOwner ? 'button' : 'image'}
          accessibilityLabel={isOwner ? '대표 사진 바꾸기' : '대표 사진'}>
          <View style={[st.cover, { backgroundColor: room.cover ? theme.fill : room.coverColor }]}>
            {room.cover ? (
              <Image source={{ uri: room.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
            ) : (
              <Text style={st.coverInitial}>{room.name.slice(0, 1)}</Text>
            )}
            {coverBusy && (
              <View style={[StyleSheet.absoluteFill, st.coverBusy]}>
                <ActivityIndicator color="#fff" />
              </View>
            )}
          </View>
          {isOwner && (
            <View style={st.badge}>
              <Ionicons name="camera" size={15} color={theme.text} />
            </View>
          )}
        </Pressable>
      </View>

      {/* 룸 이름 */}
      <View style={st.nameBox}>
        {isOwner ? (
          <TextInput
            value={editing}
            onChangeText={setName}
            maxLength={20}
            accessibilityLabel="룸 이름"
            style={[st.name, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
          />
        ) : (
          <Text style={st.name}>{room.name}</Text>
        )}
        {dirty ? (
          <Pressable
            onPress={async () => {
              await renameRoom(id, name!.trim());
              setName(undefined);
            }}
            accessibilityRole="button"
            style={st.save}>
            <Text style={st.saveText}>저장</Text>
          </Pressable>
        ) : (
          isOwner && <Ionicons name="pencil" size={15} color={theme.faint} />
        )}
      </View>

      {/* 멤버 */}
      <View style={st.section}>
        <Text style={st.sectionTitle}>멤버 {members.length}/10</Text>
        <Pressable onPress={() => pushOnce(`/room/${id}/invite`)} accessibilityRole="button" style={({ pressed }) => [st.row, pressed && { opacity: 0.6 }]}>
          <View style={st.addCircle}>
            <Ionicons name="person-add-outline" size={16} color={theme.primaryText} />
          </View>
          <Text style={[st.rowText, { color: theme.primaryText, fontWeight: '600' }]}>초대하기</Text>
        </Pressable>
        {members.map((m) => {
          const me = m.user.id === meId();
          const open = openMember === m.user.id;
          return (
            <View key={m.user.id}>
              <View style={st.row}>
                <Avatar user={m.user} size={34} />
                <Text style={st.rowText}>{me ? `${m.user.name} (나)` : m.user.name}</Text>
                {m.isOwner && <Text style={st.owner}>방장</Text>}
                <View style={{ flex: 1 }} />
                {isOwner && !me && (
                  <Pressable onPress={() => setOpenMember(open ? undefined : m.user.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${m.user.name} 관리`}>
                    <Ionicons name="ellipsis-horizontal" size={18} color={theme.sub} />
                  </Pressable>
                )}
              </View>
              {open && (
                <View style={st.memberActions}>
                  <Pressable onPress={() => confirmAsk(`${m.user.name}님에게 방장을 넘길까요?`, () => transferOwner(id, m.user.id), '넘기기')} style={st.pill}>
                    <Text style={st.pillText}>방장 넘기기</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => confirmAsk(`${m.user.name}님을 내보낼까요?\n지금부터 이 룸의 사진을 볼 수 없어요.`, () => kickMember(id, m.user.id), '내보내기')}
                    style={st.pill}>
                    <Text style={[st.pillText, { color: theme.danger }]}>내보내기</Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {/* 나가기·삭제 */}
      <View style={[st.section, { marginTop: 12 }]}>
        {canLeave ? (
          <Pressable
            onPress={() =>
              confirmAsk('룸을 나가면 이 룸의 사진을 더 이상 볼 수 없어요. 다시 들어오면 그 뒤에 올라온 사진부터 보여요.', async () => {
                await leaveRoom(id);
                router.replace('/rooms');
              }, '나가기')
            }
            accessibilityRole="button"
            style={st.row}>
            <Text style={[st.rowText, { color: theme.danger }]}>룸 나가기</Text>
          </Pressable>
        ) : soloOwner ? null : (
          <View style={st.row}>
            <Text style={[st.rowText, { color: theme.faint }]}>룸 나가기</Text>
            <View style={{ flex: 1 }} />
            <Text style={st.hint}>방장을 넘긴 뒤 나갈 수 있어요</Text>
          </View>
        )}
        {isOwner && (
          <Pressable
            onPress={() =>
              confirmAsk('룸과 모든 사진이 모든 멤버에게서 사라져요. 되돌릴 수 없어요.', async () => {
                await deleteRoom(id);
                router.replace('/rooms');
              }, '삭제')
            }
            accessibilityRole="button"
            style={st.row}>
            <Text style={[st.rowText, { color: theme.danger }]}>룸 삭제</Text>
          </Pressable>
        )}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  coverWrap: { alignItems: 'center', paddingTop: 12 },
  cover: { width: 96, height: 96, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  coverInitial: { color: '#3B2F27', fontSize: 38, fontWeight: '800' },
  coverBusy: { backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.dark ? '#2c2b31' : theme.fill,
    borderWidth: 2,
    borderColor: theme.bg,
  },
  nameBox: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  name: { flex: 1, color: theme.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5, paddingVertical: 6 },
  save: { height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: theme.primary, justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  section: { gap: 2 },
  sectionTitle: { color: theme.sub, fontSize: 13, fontWeight: '700', marginBottom: 4, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50 },
  rowText: { color: theme.text, fontSize: 15 },
  addCircle: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.primaryText, alignItems: 'center', justifyContent: 'center' },
  owner: { color: theme.primaryText, fontSize: 12, fontWeight: '700' },
  memberActions: { flexDirection: 'row', gap: 8, paddingLeft: 46, paddingBottom: 10 },
  pill: { height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: theme.fill, justifyContent: 'center' },
  pillText: { color: theme.text, fontSize: 13, fontWeight: '600' },
  hint: { color: theme.faint, fontSize: 12 },
});
