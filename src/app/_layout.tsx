import { Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces/600SemiBold_Italic';
import { useFonts } from 'expo-font';
import { Stack, useNavigationContainerRef } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { Frame, setNavRef, theme, WORDMARK_FONT } from '@/ui/kit';

export default function RootLayout() {
  setNavRef(useNavigationContainerRef());
  // 이름 글꼴이 늦게 붙어 글자가 바뀌어 보이지 않게, 불러올 때까지(실패해도) 잠깐 기다린다
  const [fontsLoaded, fontError] = useFonts({ [WORDMARK_FONT]: Fraunces_600SemiBold_Italic });
  if (!fontsLoaded && !fontError) return null;
  return (
    <Frame>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }}>
        <Stack.Screen name="upload" options={{ presentation: 'modal' }} />
      </Stack>
    </Frame>
  );
}
