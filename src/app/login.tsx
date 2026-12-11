import { useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getInvite, useQuery } from '@/data/api';
import { goBack, RvMark, T, theme, Wordmark } from '@/ui/kit';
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
        <Pressable onPress={() => goBack('/')} hitSlop={12}>
          <Text style={{ fontSize: 22, color: theme.text }}>←</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 6 }}>
        <RvMark size={84} />
        <View style={{ marginBottom: 6 }}>
          <Wordmark size={36} />
        </View>
        {v?.status === 'ok' ? (
          <T sub center>
            {v.inviter.name}님이 초대한 &apos;{v.room.name}&apos;에 들어가려면 먼저 로그인해 주세요.
          </T>
        ) : (
          <T sub center>
            로그인하고 내 룸으로 들어가요.
          </T>
        )}
      </View>

      <View style={{ padding: 20 }}>
        <SignInPanel next={next} />
      </View>
    </SafeAreaView>
  );
}
