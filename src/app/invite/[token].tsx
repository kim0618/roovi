import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getInvite, joinByInvite, useQuery, useScenario } from '@/data/api';
import { Btn, Loading, notify, RoomCover, T, theme } from '@/ui/kit';

/** 초대 링크로 들어온 화면 (아직 가입 전이면 로그인 → 약관 → 여기로 돌아온다) */
export default function InviteLanding() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const sc = useScenario();
  const q = useQuery(() => getInvite(token), [token]);
  const v = q.data;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 28, gap: 16, alignItems: 'center' }}>
        {q.loading && <Loading />}
        {v?.status === 'ok' && (
          <>
            <RoomCover uri={v.room.cover} color={v.room.coverColor} size={96} />
            <T center sub>
              {v.inviter.name}님이 초대했어요
            </T>
            <T big center>
              {v.room.name}
            </T>
            <T center sub small>
              멤버 {v.memberCount}명 · 비공개 룸{sc.signedIn && v.alreadyMember ? ' · 이미 참여 중' : ''}
            </T>
            <View style={{ backgroundColor: theme.fill, borderRadius: 12, padding: 14, gap: 4, alignSelf: 'stretch' }}>
              <T small>· 사진은 오늘 포함 최근 7일 동안만 보여요</T>
              <T small>· 그중에서 {v.invite.includeToday ? '오늘 새벽 4시 이후' : '내가 들어온 뒤'}에 올라온 사진부터 볼 수 있어요</T>
            </View>
          </>
        )}
        {v && v.status !== 'ok' && (
          <>
            <T big center>
              {v.status === 'expired' && '초대 링크가 만료됐어요'}
              {v.status === 'used_up' && '이미 다 사용된 링크예요'}
              {v.status === 'not_found' && '없거나 폐기된 링크예요'}
              {v.status === 'room_full' && '룸이 가득 찼어요'}
            </T>
            <T center sub>
              초대한 사람에게 새 링크를 받아 주세요.
            </T>
          </>
        )}
      </View>
      <View style={{ padding: 20, gap: 8 }}>
        {v?.status === 'ok' && (
          <Btn
            label={!sc.signedIn ? '로그인하고 들어가기' : v.alreadyMember ? '룸으로 가기' : '들어가기'}
            onPress={async () => {
              if (!sc.signedIn) {
                router.push({ pathname: '/login', params: { invite: token } });
                return;
              }
              try {
                const roomId = await joinByInvite(token);
                router.replace(`/room/${roomId}`);
              } catch (e) {
                notify(e instanceof Error ? e.message : '들어가지 못했어요');
              }
            }}
          />
        )}
        <Btn label="roovi 둘러보기" kind="text" onPress={() => router.replace('/')} />
      </View>
    </SafeAreaView>
  );
}
