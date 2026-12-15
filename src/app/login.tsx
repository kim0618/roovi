import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getInvite, useQuery } from '@/data/api';
import { BackBtn, RvMark, T, theme, Wordmark } from '@/ui/kit';
import { SignInPanel } from '@/ui/SignIn';

/** 초대 링크로 온 사람의 로그인 화면. 끝나면 그 초대 화면으로 돌아간다 (일반 로그인은 첫 화면에서) */
export default function Login() {
  const { invite } = useLocalSearchParams<{ invite?: string }>();
  const inv = useQuery(() => (invite ? getInvite(invite) : Promise.resolve(undefined)), [invite]);
  const next = invite ? `/invite/${invite}` : '/rooms';

  const v = inv.data;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: 16 }}>
        <BackBtn fallback="/" />
      </View>

      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 6 }}>
        <RvMark size={84} />
        <View style={{ marginBottom: 6 }}>
          <Wordmark size={36} />
        </View>
        {v?.status === 'ok' ? (
          <View style={{ alignItems: 'center', gap: 4 }}>
            <T bold center style={{ fontSize: 17 }}>
              {v.room.name}
            </T>
            <T sub center small>
              {v.inviter.name}님의 초대
            </T>
          </View>
        ) : null}
      </View>

      <View style={{ padding: 20 }}>
        <SignInPanel next={next} />
      </View>
    </SafeAreaView>
  );
}
