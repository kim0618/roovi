import { Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces/600SemiBold_Italic';
import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import { useFonts } from 'expo-font';
import { router, Stack, useNavigationContainerRef, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { ApiError, isRemote, useAuthReady, useScenario } from '@/data/api';
import { RemoteError, signedInId } from '@/data/remote';
import '@/lib/install'; // 브라우저의 "홈 화면에 추가" 신호는 일찍 오므로 처음부터 받아 둔다
import { resumePendingPick } from '@/lib/startUpload';
import { StoryShotHost } from '@/lib/storyShot';
import { Frame, HAND_FONT, notify, setNavRef, theme, WORDMARK_FONT } from '@/ui/kit';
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
    // html·body에만 건다(12/23 갤럭시): 모든 요소(*)에 걸면 둥근 모서리용 overflow:hidden 카드가 스와이프를 붙잡아 사진 위에서 시작한 스크롤이 안 됐다
    '*{word-break:keep-all;overflow-wrap:anywhere;scrollbar-width:none}*::-webkit-scrollbar{display:none}html,body{overscroll-behavior-y:none}';
  document.head.appendChild(tag);
}

// 안드로이드 크롬: 자판이 뜨면 화면(레이아웃)을 자판 위까지 줄인다. 기본값은 자판이 화면을 덮기만 해서 아래 "올리기" 버튼이 가려졌다(12/22 여러 명 시험)
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const vp = document.querySelector('meta[name="viewport"]');
  if (vp && !/interactive-widget/.test(vp.getAttribute('content') ?? '')) vp.setAttribute('content', `${vp.getAttribute('content')}, interactive-widget=resizes-content`);
  // 12/23 Expo 기본 틀이 lang="en"이라 크롬이 "영어 페이지를 번역할까요?"를 띄움(설치한 앱에서도). 배포본은 deploy-web.sh가 파일에서 바꾸고, 여기선 개발 서버용
  document.documentElement.lang = 'ko';
  // 12/26 아이폰(이용자 의견 "아이폰에서 터치가 잘 안 됨, 특히 하단 탭"): 아이폰·아이패드에서만
  // 1) viewport-fit=cover: 없으면 홈 바 높이(safe-area-inset-bottom)가 0으로 와서 하단 탭이 홈 바 위에 겹쳤다. 그 자리는 iOS가 쓸어 올리기로 먼저 가로챈다
  // 2) 화면 높이를 실제로 보이는 높이(100dvh)로: 100%는 사파리 아래 주소창에 가려지는 부분까지 잡을 수 있다
  //    아래 여백(홈 바)은 하단 탭·아래 버튼 칸이 직접 env로 띄운다(kit webSafeBottom)
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    const c = vp?.getAttribute('content') ?? '';
    if (vp && !/viewport-fit/.test(c)) vp.setAttribute('content', `${c}, viewport-fit=cover`);
    if (!document.getElementById('ios-height')) {
      const tag = document.createElement('style');
      tag.id = 'ios-height';
      // 3) 위 여백(12/26 운영 점검): 홈 화면 앱은 상태 표시줄이 투명(black-translucent)이라 화면이 시계 밑까지 올라간다.
      //    안전 영역 라이브러리가 웹에서 위 높이를 0으로 줘서 머리줄이 시계와 겹칠 수 있었다 → 브라우저가 직접 계산(env). 사파리 안에서는 0
      tag.textContent = '@supports (height: 100dvh){html,body,#root{height:100dvh}}#root{box-sizing:border-box;padding-top:env(safe-area-inset-top)}';
      document.head.appendChild(tag);
    }
  }
}

// 브라우저 포커스 테두리(흰 줄): 손·마우스로 누를 땐 안 보이게, Tab·방향키로 옮길 때만 보이게.
// 크롬은 캡처용 Shift 같은 키만 눌러도 방금 누른 칸에 테두리를 그려서, 키 종류로 직접 가른다
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('focus-ring')) {
  const tag = document.createElement('style');
  tag.id = 'focus-ring';
  tag.textContent = 'html:not([data-kb]) *:focus{outline:none!important}';
  document.head.appendChild(tag);
  const root = document.documentElement;
  window.addEventListener('pointerdown', () => root.removeAttribute('data-kb'), true);
  window.addEventListener('keydown', (e) => { if (/^(Tab|Arrow)/.test(e.key)) root.setAttribute('data-kb', ''); }, true);
}

// 12/23 갤럭시: 탭이 열리던 순간 네트워크가 잠깐 끊겨 글꼴(아이콘·roovi 글씨) 받기가 실패하면 브라우저는 다시 받지 않아
// 새로 고침 전까지 아이콘이 네모(☒)로 남았다. 실패한 글꼴이 있으면 @font-face 규칙을 새로 끼워 다시 받게 한다
if (Platform.OS === 'web' && typeof document !== 'undefined' && document.fonts) {
  const retryFonts = () => {
    if (![...document.fonts].some((f) => f.status === 'error')) return false;
    const sheet = (document.getElementById('expo-generated-fonts') as HTMLStyleElement | null)?.sheet;
    if (!sheet) return false;
    for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
      const r = sheet.cssRules[i];
      if (!(r instanceof CSSFontFaceRule)) continue;
      const text = r.cssText;
      sheet.deleteRule(i);
      sheet.insertRule(text, i);
      void document.fonts.load(`16px "${r.style.getPropertyValue('font-family').replace(/["']/g, '')}"`).catch(() => {});
    }
    return true;
  };
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    retryFonts();
    if (tries >= 20) clearInterval(timer);
  }, 3000);
  window.addEventListener('online', retryFonts);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && retryFonts());
}

// 버튼이 부른 쓰기가 실패했는데 그 자리에서 안 잡은 경우(방장 넘기기·내보내기·차단 해제·반응 등) 조용히 묻히지 않게 안내로 띄운다(12/22 전체 시험)
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (e) => {
    const r: unknown = e.reason;
    if (r instanceof ApiError || r instanceof RemoteError) {
      notify(r.message);
      e.preventDefault();
    }
  });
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
  // 12/22 가입 화면(약관·이름)은 로그인만 하고 가입 전인 사람만. 로그인 자체가 없으면 첫 화면으로
  const onboarding = path.startsWith('/onboarding/');
  const out = isRemote && mounted && authReady && !sc.signedIn && (!OPEN.test(path) || (onboarding && !signedInId()));
  useEffect(() => {
    if (!out) return;
    // 12/22 로그인 뒤 원래 가려던 화면으로 돌아가게 갈 곳을 들고 간다(알림 눌러 룸으로 왔는데 로그인이 풀려 있던 경우)
    // 탭 화면(룸 목록 등)은 로그인하면 어차피 가는 곳이고, 로그아웃 직후에도 여기를 지나므로 룸·사진 같은 안쪽 화면만 들고 간다
    if (/^\/(room|post)\//.test(path)) router.replace({ pathname: '/', params: { next: path } });
    else router.replace('/');
  }, [out, onboarding, path]);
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
  // 12/23 폰 알림을 누르면 서비스워커가 열려 있는 이 화면에 "여기로 가" 하고 알려 준다: 새로 불러오지 않고 앱 안에서 옮긴다
  useEffect(() => {
    if (Platform.OS !== 'web' || !ready || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
    const sw = navigator.serviceWorker;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; path?: string } | null;
      if (d?.type !== 'roovi-open' || typeof d.path !== 'string' || !d.path.startsWith('/')) return;
      if (location.pathname + location.search !== d.path) router.push(d.path as never);
      e.ports[0]?.postMessage('ok');
    };
    sw.addEventListener('message', onMsg);
    sw.startMessages?.();
    // 이 화면이 홈 화면에 추가한 앱인지 알려 둔다: 알림을 누르면 숨은 크롬 탭이 아니라 앱 창을 고르게(12/23)
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    void sw.ready.then((reg) => reg.active?.postMessage({ type: 'roovi-mode', standalone })).catch(() => {});
    return () => sw.removeEventListener('message', onMsg);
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
