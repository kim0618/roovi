import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';

import { createInvite, getInvites, getRoom, now, revokeInvite, useQuery } from '@/data/api';
import type { Invite } from '@/data/types';
import { Btn, Choice, confirmAsk, notify, Notice, Row, Screen, SectionTitle, T, ToggleRow } from '@/ui/kit';

const HOUR = 60 * 60 * 1000;

function linkOf(inv: Invite) {
  return `https://roovi.pages.dev/invite/${inv.token}`;
}

async function share(inv: Invite, roomName: string) {
  const url = linkOf(inv);
  const message = `roovi ${roomName} 룸에 초대할게요\n${url}`;
  if (Platform.OS === 'web') {
    if (navigator.share) await navigator.share({ text: message }).catch(() => {});
    else {
      await navigator.clipboard?.writeText(url).catch(() => {});
      notify('링크를 복사했어요');
    }
  } else await Share.share({ message });
}

/** 초대 링크 만들기·공유·관리 */
export default function InviteScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const room = useQuery(() => getRoom(id), [id]);
  const invites = useQuery(() => getInvites(id), [id]);
  const [hours, setHours] = useState(24);
  const [uses, setUses] = useState(5);
  const [includeToday, setIncludeToday] = useState(false);
  const [made, setMade] = useState<Invite>();
  const full = (room.data?.members.length ?? 0) >= 10;

  return (
    <Screen title="초대하기" right={fresh ? <Btn label="건너뛰기" kind="text" onPress={() => router.replace(`/room/${id}`)} /> : undefined}>
      {fresh && <Notice>{`${room.data?.room.name ?? ''} 룸을 만들었어요. 함께할 사람을 초대해 보세요.`}</Notice>}
      {full && <Notice tone="warn">룸이 가득 찼어요 (10명).</Notice>}

      {made ? (
        <View style={{ gap: 10 }}>
          <T bold>초대 링크가 만들어졌어요</T>
          <Notice>
            <T small>{linkOf(made)}</T>
          </Notice>
          <Btn label="링크 보내기" onPress={() => share(made, room.data?.room.name ?? '')} />
          <Btn label="새 링크 만들기" kind="text" onPress={() => setMade(undefined)} />
        </View>
      ) : (
        <>
          <SectionTitle>링크 유효 시간</SectionTitle>
          <Choice
            options={[
              { label: '1시간', value: 1 },
              { label: '24시간', value: 24 },
              { label: '7일', value: 168 },
            ]}
            value={hours}
            onChange={setHours}
          />
          <SectionTitle>쓸 수 있는 횟수</SectionTitle>
          <Choice
            options={[
              { label: '1명', value: 1 },
              { label: '5명', value: 5 },
              { label: '9명', value: 9 },
            ]}
            value={uses}
            onChange={setUses}
          />
          <ToggleRow
            label="오늘 기록도 보여 주기"
            desc={includeToday ? '들어온 사람이 오늘 새벽 4시 이후 올라온 사진부터 볼 수 있어요.' : '들어온 사람은 들어온 뒤에 올라온 사진부터 볼 수 있어요.'}
            value={includeToday}
            onChange={setIncludeToday}
          />
          <Btn
            label="초대 링크 만들기"
            disabled={full}
            onPress={async () => setMade(await createInvite(id, { hours, maxUses: uses, includeToday }))}
          />
        </>
      )}

      <SectionTitle>사용 중인 링크</SectionTitle>
      {invites.data?.length === 0 && (
        <T small faint>
          없음
        </T>
      )}
      <View>
        {invites.data?.map((inv) => {
          const expired = inv.expiresAt <= now();
          return (
            <Row
              key={inv.token}
              label={`${inv.uses}/${inv.maxUses}명 사용 · ${expired ? '만료됨' : `${Math.round((inv.expiresAt - now()) / HOUR)}시간 남음`}`}
              right={<Btn label="폐기" kind="text" onPress={() => confirmAsk('이 링크로는 더 이상 들어올 수 없어요.', () => revokeInvite(inv.token), '폐기')} />}
            />
          );
        })}
      </View>
    </Screen>
  );
}
