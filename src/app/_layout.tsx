import { Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces/600SemiBold_Italic';
import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import { useFonts } from 'expo-font';
import { router, Stack, useNavigationContainerRef, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { isRemote, useAuthReady, useScenario } from '@/data/api';
import '@/lib/install'; // 브라우저의 "홈 화면에 추가" 신호는 일찍 오므로 처음부터 받아 둔다
import { resumePendingPick } from '@/lib/startUpload';
import { StoryShotHost } from '@/lib/storyShot';
import { Frame, HAND_FONT, setNavRef, theme, WORDMARK_FONT } from '@/ui/kit';
import { InAppGate } from '@/ui/InAppGate';
import { Overlay } from '@/ui/Overlay';
import { UploadSheet } from '@/ui/UploadSheet';

// PC 크롬은 폰 틀 안에 회색 스크롤 막대를 그린다. 휴대폰처럼 막대는 숨기고 스크롤만 남긴다
// 웹은 한글을 글자마다 끊어 "2시/간 전"처럼 보인다. 낱말 단위로 끊고, 너무 긴 낱말만 쪼갠다
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('ko-wrap')) {
  const tag = document.createElement('style');
  tag.id = 'ko-wrap';
  tag.textContent =
    // 마지막: 브라우저 자체의 "당겨서 새로 고침"(페이지 전체 다시 불러오기)과 튕김을 막는다. 앱 안 당겨서 새로 고침은 src/ui/pull.tsx
    '*{word-break:keep-all;overflow-wrap:anywhere;scrollbar-width:none}*::-webkit-scrollbar{display:none}html,body,*{overscroll-behavior-y:none}';
  document.head.appendChild(tag);
}

// 홈 화면에 추가했을 때 앱처럼 열리게(주소창 없이) + 아이폰 웹 알림은 이렇게 추가한 경우에만 된다(12/18 웹 푸시)
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.querySelector('link[rel=manifest]')) {
  const add = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.head.appendChild(el);
  };
  add('link', { rel: 'manifest', href: '/manifest.json' });
  add('link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' });
  add('meta', { name: 'theme-color', content: '#111113' });
  add('meta', { name: 'apple-mobile-web-app-title', content: 'roovi' });
  add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' });
}

/** 로그인 없이 열 수 있는 화면: 첫 화면, 소셜 로그인에서 돌아오는 곳, 초대, 가입(약관·프로필), 약관 전문, 개발용 */
const OPEN = /^\/($|login|auth\/|invite\/|onboarding\/|settings\/legal|dev)/;

/**
 * (진짜 서버일 때만) 로그인 정보를 다 읽었는데 가입을 마친 사람이 아니면 첫 화면으로 보낸다. 가짜 데이터는 디자인 확인용이라 그대로 둔다.
 * 웹에서 /rooms 같은 주소로 바로 오거나, 로그인만 하고 가입(약관·이름) 전에 앱을 다시 연 경우
 */
function useSignInGuard(mounted: boolean) {
  const path = usePathname();
  const sc = useScenario();
  const authReady = useAuthReady();
  const out = isRemote && mounted && authReady && !sc.signedIn && !OPEN.test(path);
  useEffect(() => {
    if (out) router.replace('/');
  }, [out]);
}

export default function RootLayout() {
  setNavRef(useNavigationContainerRef());
  // 이름 글꼴이 늦게 붙어 글자가 바뀌어 보이지 않게, 불러올 때까지(실패해도) 잠깐 기다린다
  const [fontsLoaded, fontError] = useFonts({ [WORDMARK_FONT]: Fraunces_600SemiBold_Italic, [HAND_FONT]: NanumPenScript_400Regular });
  const ready = fontsLoaded || !!fontError;
  // 사진 고르는 사이 앱이 내려갔다 다시 떴으면 고른 사진으로 올리기 화면을 이어서 연다(안드로이드만)
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void resumePendingPick(), 600);
    return () => clearTimeout(t);
  }, [ready]);
  useSignInGuard(ready);
  if (!ready) return null;
  return (
    <Frame>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      {/* STORY 이미지 찍기용(앱만). 화면들 뒤에 깔리도록 Stack보다 먼저 */}
      <StoryShotHost />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }}>
        <Stack.Screen name="upload" options={{ presentation: 'modal' }} />
      </Stack>
      <UploadSheet />
      <Overlay />
      {/* 카톡 등 앱 안 브라우저면 기본 브라우저로 넘기고 안내 화면으로 덮는다(웹) */}
      <InAppGate />
    </Frame>
  );
}
