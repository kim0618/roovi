import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { finishSocialSignIn } from '@/data/api';
import { notify, theme } from '@/ui/kit';

/**
 * 카카오·구글 로그인에서 돌아오는 곳(웹). 주소의 ID 토큰·일회용 코드를 oidc.ts가 확인해 세션으로 바꾼다.
 * 이미 가입한 사람은 next로, 처음 온 사람은 약관 → 이름 → next, 취소·실패면 첫 화면으로
 */
export default function AuthCallback() {
  const { next: qNext } = useLocalSearchParams<{ next?: string }>();

  useEffect(() => {
    let alive = true;
    void finishSocialSignIn().then(({ result, next, failed }) => {
      if (!alive) return;
      const n = next ?? qNext;
      const to = n && n.startsWith('/') && !n.startsWith('//') ? n : '/rooms';
      if (result === 'signedUp') router.replace(to as never);
      else if (result === 'new') router.replace({ pathname: '/onboarding/terms', params: { next: to } });
      else {
        if (failed) notify('로그인하지 못했어요. 다시 시도해 주세요.');
        router.replace('/');
      }
    });
    return () => {
      alive = false;
    };
  }, [qNext]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={theme.primaryText} />
    </View>
  );
}
