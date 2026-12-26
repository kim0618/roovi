import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';

import { deleteRoom, getRoom, getRoomMuted, kickMember, leaveRoom, meId, renameRoom, setRoomCover, setRoomMuted, transferOwner, useQuery } from '@/data/api';
import { Avatar, confirmAsk, ErrorBox, Loading, notify, Screen, theme, ToggleRow } from '@/ui/kit';
import { openAvatarSheet } from '@/lib/startUpload';
import { pushOnce } from '@/lib/nav';
import { useBackToClose } from '@/lib/backClose';

/**
 * 룸 설정 (12/15)
 * - 12/22 맨 위 대표 사진(둥근 사각형, 사람 얼굴과 구분): 방장이 누르면 촬영·앨범·지우기, 고르면 바로 올림. 초대 카드·올리기의 보낼 룸·홈 카드(사진 없을 때)에 쓰임
 * - 그 아래 룸 이름을 크게(방장은 눌러서 바로 고침, 바뀌면 [저장])
 * - 멤버: 맨 위 "초대하기" 줄, 그 아래 얼굴·이름·방장 표시. 방장은 멤버 줄 오른쪽 ⋯ 를 누르면 그 바로 아래에 [방장 넘기기] [내보내기] 메뉴가 뜬다(12/22, 줄 사이에 끼어 목록을 밀던 것 → 위에 뜨게)
 * - 맨 아래 나가기·삭제는 빨간 글자 줄로만(큰 버튼 없음). 7일 설명은 "7일 안내" 화면에 있으므로 여기선 뺌
 */
export default function RoomSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(() => getRoom(id), [id]);
  // 고치던 이름은 룸 번호와 함께 둔다: 다른 룸 설정으로 바뀌면 비어 보인다(앞 룸 이름이 따라와 [저장]이 보였음, 12/23)
  const [draft, setDraft] = useState<{ room: string; text: string }>();
  const name = draft?.room === id ? draft.text : undefined;
  const setName = (text: string | undefined) => setDraft(text === undefined ? undefined : { room: id, text });
  const [openMember, setOpenMember] = useState<{ id: string; name: string; at: Rect }>();
  const closeMember = () => setOpenMember(undefined);
  const dismissMember = useBackToClose(!!openMember, closeMember);
  const [coverBusy, setCoverBusy] = useState(false);
  // 이 룸 알림(12/26): 받아 오기 전 undefined, 이 기능이 없는 DB면 null(스위치 숨김)
  const [muted, setMuted] = useState<{ room: string; on: boolean | null }>();
  useEffect(() => {
    let live = true;
    void getRoomMuted(id).then((on) => live && setMuted({ room: id, on }));
    return () => {
      live = false;
    };
  }, [id]);
  const mutedNow = muted?.room === id ? muted.on : undefined;
  const [nameH, setNameH] = useState<number>();
  const coverRef = useRef<ComponentRef<typeof View>>(null);

  if (q.loading) return <Screen title="룸 설정">{<Loading />}</Screen>;
  if (q.error || !q.data) return <Screen title="룸 설정">{<ErrorBox message={q.error ?? ''} />}</Screen>;
  const { room, members } = q.data;
  const isOwner = room.ownerId === meId();
  const editing = name ?? room.name;
  const dirty = isOwner && name !== undefined && name.trim() !== '' && name.trim() !== room.name;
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
    <Screen
      title="룸 설정"
      overlay={
        openMember && (
          <PopMenu at={openMember.at} onClose={() => dismissMember()}>
            <PopItem label="방장 넘기기" icon="swap-horizontal-outline" onPress={() => dismissMember(() => confirmAsk(`${openMember.name}님에게 방장을 넘길까요?`, '넘기면 룸 설정·내보내기는 새 방장만 할 수 있어요.', () => transferOwner(id, openMember.id), '넘기기'))} />
            <PopItem label="내보내기" icon="remove-circle-outline" danger onPress={() => dismissMember(() => confirmAsk(`${openMember.name}님을 내보낼까요?`, '지금부터 이 룸의 사진을 볼 수 없어요.', () => kickMember(id, openMember.id), '내보내기'))} />
          </PopMenu>
        )
      }>
      {/* 대표 사진 */}
      <View style={st.coverWrap}>
        <Pressable
          disabled={!isOwner || coverBusy}
          onPress={() => openAvatarSheet((uri) => changeCover(uri), room.cover ? () => changeCover(null) : undefined, '대표 사진', coverRef.current)}
          accessibilityRole={isOwner ? 'button' : 'image'}
          accessibilityLabel={isOwner ? '대표 사진 바꾸기' : '대표 사진'}>
          <View ref={coverRef} style={[st.cover, { backgroundColor: room.cover ? theme.fill : room.coverColor }]}>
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
          // 긴 이름은 두 줄로 넘어간다(한 줄 칸이면 화면 밖으로 밀려 연필·저장이 잘렸음, 12/23). 줄바꿈 글자는 받지 않는다
          <TextInput
            value={editing}
            onChangeText={(t) => setName(t.replace(/\n/g, ''))}
            maxLength={20}
            multiline
            rows={1}
            scrollEnabled={false}
            submitBehavior="blurAndSubmit"
            onContentSizeChange={(e) => setNameH(Math.ceil(e.nativeEvent.contentSize.height))}
            accessibilityLabel="룸 이름"
            style={[st.name, nameH ? { height: nameH } : null, Platform.OS === 'web' && ({ outlineStyle: 'none', resize: 'none' } as object)]}
          />
        ) : (
          <Text style={st.name} numberOfLines={2}>
            {room.name}
          </Text>
        )}
        {dirty ? (
          <Pressable
            onPress={async () => {
              try {
                await renameRoom(id, name!.trim());
                setName(undefined);
              } catch (e) {
                notify(e instanceof Error ? e.message : '저장하지 못했어요');
              }
            }}
            accessibilityRole="button"
            style={st.save}>
            <Text style={st.saveText}>저장</Text>
          </Pressable>
        ) : (
          isOwner && <Ionicons name="pencil" size={15} color={theme.faint} />
        )}
      </View>

      {/* 이 룸 알림(12/26 이용자 의견 "룸마다 알림을 따로 끌 수 있으면"): 끄면 폰 알림만 안 온다 */}
      {typeof mutedNow === 'boolean' && (
        <View style={st.section}>
          <ToggleRow
            label="이 룸 알림"
            desc="끄면 이 룸 소식은 폰 알림으로 오지 않아요. 앱 안 알림에는 그대로 남아요"
            value={!mutedNow}
            onChange={async (v) => {
              setMuted({ room: id, on: !v });
              try {
                await setRoomMuted(id, !v);
              } catch (e) {
                setMuted({ room: id, on: v });
                notify(e instanceof Error ? e.message : '바꾸지 못했어요');
              }
            }}
          />
        </View>
      )}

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
          return (
            <View key={m.user.id} style={st.row}>
              <Avatar user={m.user} size={34} />
              <Text style={st.rowText}>{me ? `${m.user.name} (나)` : m.user.name}</Text>
              {m.isOwner && <Text style={st.owner}>방장</Text>}
              <View style={{ flex: 1 }} />
              {isOwner && !me && <MoreBtn name={m.user.name} onOpen={(at) => setOpenMember({ id: m.user.id, name: m.user.name, at })} />}
            </View>
          );
        })}
      </View>

      {/* 나가기·삭제 */}
      <View style={[st.section, { marginTop: 12 }]}>
        {canLeave ? (
          <Pressable
            onPress={() =>
              confirmAsk('룸을 나갈까요?', '이 룸의 사진을 더 이상 볼 수 없어요. 다시 들어오면 그 뒤에 올라온 사진부터 보여요.', async () => {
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
              confirmAsk('룸을 삭제할까요?', '룸과 모든 사진이 모든 멤버에게서 사라져요. 되돌릴 수 없어요.', async () => {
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
  cover: { width: 76, height: 76, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  coverInitial: { color: '#3B2F27', fontSize: 30, fontWeight: '800' },
  coverBusy: { backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.dark ? '#2c2b31' : theme.fill,
    borderWidth: 2,
    borderColor: theme.bg,
  },
  nameBox: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  name: { flex: 1, minWidth: 0, color: theme.text, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, paddingVertical: 4 },
  save: { height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: theme.primary, justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  section: { gap: 2 },
  sectionTitle: { color: theme.sub, fontSize: 13, fontWeight: '700', marginBottom: 4, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50 },
  rowText: { color: theme.text, fontSize: 15 },
  addCircle: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.primaryText, alignItems: 'center', justifyContent: 'center' },
  owner: { color: theme.primaryText, fontSize: 12, fontWeight: '700' },
  pop: { position: 'absolute', width: 200, borderRadius: 14, overflow: 'hidden', backgroundColor: theme.dark ? '#232227' : theme.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.line },
  popItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 46, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line },
  popText: { color: theme.text, fontSize: 15 },
  hint: { color: theme.faint, fontSize: 12 },
});

type Rect = { x: number; y: number; w: number; h: number };

/** 멤버 줄 오른쪽 ⋯: 누르면 버튼의 화면 위치를 재서 메뉴를 그 아래에 띄운다 */
function MoreBtn({ name, onOpen }: { name: string; onOpen: (at: Rect) => void }) {
  const ref = useRef<ComponentRef<typeof Pressable>>(null);
  return (
    <Pressable ref={ref} onPress={() => ref.current?.measureInWindow((x, y, w, h) => onOpen({ x, y, w, h }))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${name} 관리`}>
      <Ionicons name="ellipsis-horizontal" size={18} color={theme.sub} />
    </Pressable>
  );
}

/** 위에 뜨는 작은 메뉴: 버튼 바로 아래 오른쪽 끝 맞춤, 아래 공간이 모자라면 버튼 위로. 바깥을 누르면 닫힘 */
function PopMenu({ at, onClose, children }: { at: Rect; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number }>();
  const below = box ? at.y + at.h + 6 - box.y : 0;
  const up = box ? below + 100 > box.h : false;
  return (
    <View ref={ref} style={StyleSheet.absoluteFill} onLayout={() => ref.current?.measureInWindow((x, y, w, h) => setBox({ x, y, w, h }))}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="메뉴 닫기" />
      {box && <View style={[st.pop, { right: Math.max(12, box.x + box.w - (at.x + at.w)) }, up ? { bottom: box.y + box.h - at.y + 6 } : { top: below }]}>{children}</View>}
    </View>
  );
}

function PopItem({ label, icon, danger, onPress }: { label: string; icon: 'swap-horizontal-outline' | 'remove-circle-outline'; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [st.popItem, pressed && { backgroundColor: theme.dark ? 'rgba(255,255,255,0.05)' : theme.fill }]}>
      <Text style={[st.popText, danger && { color: theme.danger }]}>{label}</Text>
      <Ionicons name={icon} size={18} color={danger ? theme.danger : theme.text} />
    </Pressable>
  );
}
