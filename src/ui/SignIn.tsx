import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { isSignedUp, signIn, useScenario } from '@/data/api';

import { Notice, notify, T, theme } from './kit';

/**
 * 카카오·Google 로그인 버튼 묶음 (홈과 초대용 로그인 화면이 같이 쓴다).
 * 지금은 둘 다 가짜 로그인이고, 실제 연동은 Supabase Auth(Google·Kakao)로 붙인다.
 * 처음 온 사람은 약관 → 프로필을 거쳐 next로 간다.
 */
export function SignInPanel({
  next = '/rooms',
  onPhoto = false,
  devLogin = true,
}: {
  next?: string;
  /** 사진 위(어두운 바탕)에 올릴 때: 설정과 상관없이 흰 Google 버튼 */
  onPhoto?: boolean;
  /** (개발용) 기존 사람 로그인 링크. 개발 빌드에서만 보인다 */
  devLogin?: boolean;
}) {
  const invert = theme.dark || onPhoto;
  const sc = useScenario();
  const [busy, setBusy] = useState(false);

  async function go(asNew: boolean) {
    setBusy(true);
    try {
      await signIn(asNew);
      if (asNew && !isSignedUp()) router.replace({ pathname: '/onboarding/terms', params: { next } });
      else router.replace(next as never);
    } catch (e) {
      notify(e instanceof Error ? e.message : '로그인하지 못했어요');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      {sc.signupLimited && <Notice tone="warn">지금은 새 가입을 잠시 받지 않고 있어요. 이미 가입한 분은 로그인할 수 있어요.</Notice>}
      <Pressable
        disabled={busy}
        onPress={() => go(true)}
        style={({ pressed }) => [btn, { backgroundColor: '#FEE500', opacity: pressed || busy ? 0.7 : 1 }]}>
        <KakaoMark />
        <Text style={{ fontSize: 16, fontWeight: '600', color: 'rgba(0,0,0,0.85)' }}>카카오로 계속하기</Text>
      </Pressable>
      <Pressable
        disabled={busy}
        onPress={() => go(true)}
        style={({ pressed }) => [btn, { backgroundColor: invert ? '#FFFFFF' : theme.text, opacity: pressed || busy ? 0.7 : 1 }]}>
        <Text style={{ fontSize: 18, fontWeight: '800', color: '#4285F4' }}>G</Text>
        <Text style={{ fontSize: 16, fontWeight: '600', color: invert ? '#16161A' : '#FFFFFF' }}>Google로 계속하기</Text>
      </Pressable>
      {devLogin && __DEV__ && (
        <Pressable onPress={() => go(false)} disabled={busy} style={{ alignSelf: 'center', paddingVertical: 4 }}>
          <T small faint>
            (개발용) 이미 가입한 사람으로 로그인
          </T>
        </Pressable>
      )}
    </View>
  );
}

const btn = { height: 52, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 } as const;

/** 카카오 말풍선 표시 (검정 말풍선) */
function KakaoMark() {
  return (
    <View style={{ width: 20, height: 18 }}>
      <View style={{ width: 20, height: 15, borderRadius: 10, backgroundColor: '#000' }} />
      <View style={{ position: 'absolute', left: 4, top: 11, width: 0, height: 0, borderLeftWidth: 3, borderRightWidth: 3, borderTopWidth: 6, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#000', transform: [{ rotate: '20deg' }] }} />
    </View>
  );
}
