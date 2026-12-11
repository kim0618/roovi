import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { deleteRoom, getRoom, kickMember, leaveRoom, meId, renameRoom, transferOwner, useQuery } from '@/data/api';
import { Avatar, Btn, confirmAsk, ErrorBox, Field, Loading, RoomCover, Row, Screen, SectionTitle, T } from '@/ui/kit';

/** 룸 설정: 이름·대표 이미지, 멤버(방장 위임·강제 퇴장), 초대 링크, 나가기·삭제 */
export default function RoomSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(() => getRoom(id), [id]);
  const [name, setName] = useState<string>();

  if (q.loading) return <Screen title="룸 설정">{<Loading />}</Screen>;
  if (q.error || !q.data) return <Screen title="룸 설정">{<ErrorBox message={q.error ?? ''} />}</Screen>;
  const { room, members } = q.data;
  const isOwner = room.ownerId === meId();
  const editing = name ?? room.name;

  return (
    <Screen title="룸 설정">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <RoomCover uri={room.cover} color={room.coverColor} size={64} />
        <View style={{ flex: 1 }}>
          {isOwner ? (
            <Field value={editing} onChange={setName} maxLength={20} />
          ) : (
            <T bold style={{ fontSize: 18 }}>
              {room.name}
            </T>
          )}
        </View>
      </View>
      {isOwner && name !== undefined && name !== room.name && <Btn label="이름 저장" onPress={() => renameRoom(id, name.trim())} />}

      <SectionTitle>멤버 {members.length}/10</SectionTitle>
      <View>
        {members.map((m) => {
          const me = m.user.id === meId();
          return (
            <Row
              key={m.user.id}
              left={<Avatar user={m.user} size={32} />}
              label={`${me ? '나' : m.user.name}${m.isOwner ? ' · 방장' : ''}`}
              right={
                isOwner && !me ? (
                  <View style={{ flexDirection: 'row' }}>
                    <Btn
                      label="방장 넘기기"
                      kind="text"
                      onPress={() => confirmAsk(`${m.user.name}님에게 방장을 넘길까요?`, () => transferOwner(id, m.user.id), '넘기기')}
                    />
                    <Btn
                      label="내보내기"
                      kind="text"
                      onPress={() =>
                        confirmAsk(`${m.user.name}님을 내보낼까요?\n지금부터 이 룸의 사진을 볼 수 없어요.`, () => kickMember(id, m.user.id), '내보내기')
                      }
                    />
                  </View>
                ) : undefined
              }
            />
          );
        })}
      </View>
      <Row label="초대 링크 관리" onPress={() => router.push(`/room/${id}/invite`)} />

      <SectionTitle>보관</SectionTitle>
      <T small sub>
        이 룸의 사진은 오늘 포함 최근 7일만 보여요. 기록일로부터 7일째 되는 날 새벽 4시가 지나면 사라져요.
      </T>

      <SectionTitle>나가기</SectionTitle>
      {!(isOwner && members.length > 1) && (
        <Btn
          label="룸 나가기"
          kind="danger"
          onPress={() =>
            confirmAsk('룸을 나가면 이 룸의 사진을 더 이상 볼 수 없어요. 다시 들어오면 그 뒤에 올라온 사진부터 보여요.', async () => {
              await leaveRoom(id);
              router.replace('/rooms');
            }, '나가기')
          }
        />
      )}
      {isOwner && members.length > 1 && (
        <T small sub>
          방장은 다른 멤버에게 방장을 넘긴 뒤 나갈 수 있어요.
        </T>
      )}
      {isOwner && (
        <Btn
          label="룸 삭제"
          kind="danger"
          onPress={() =>
            confirmAsk('룸과 모든 사진이 모든 멤버에게서 사라져요. 되돌릴 수 없어요.', async () => {
              await deleteRoom(id);
              router.replace('/rooms');
            }, '삭제')
          }
        />
      )}
    </Screen>
  );
}
