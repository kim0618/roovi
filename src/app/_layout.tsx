import { Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces/600SemiBold_Italic';
import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import { useFonts } from 'expo-font';
import { Stack, useNavigationContainerRef } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { resumePendingPick } from '@/lib/startUpload';
import { StoryShotHost } from '@/lib/storyShot';
import { Frame, HAND_FONT, setNavRef, theme, WORDMARK_FONT } from '@/ui/kit';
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
    </Frame>
  );
}
