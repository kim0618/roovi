/**
 * 카톡·라인·인스타 같은 앱 안 브라우저 (12/21). 초대 링크는 대부분 카톡에서 눌러 여기로 열리는데,
 * 여기서는 구글 로그인이 막히고(구글이 앱 안 브라우저를 거부) 홈 화면 추가·알림도 안 된다. 그래서 기본 브라우저로 넘긴다.
 * - 카톡: kakaotalk://web/openExternal (아이폰은 사파리, 안드로이드는 기본 브라우저)
 * - 라인: 주소에 openExternalBrowser=1
 * - 그 밖의 안드로이드 앱: intent:// 로 크롬(없으면 같은 주소 그대로)
 * - 그 밖의 아이폰 앱: 넘길 방법이 없어 안내 화면만
 */
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const android = /Android/i.test(ua);
const kakao = /KAKAOTALK/i.test(ua);
const line = /\bLine\//i.test(ua);
const other = /Instagram|FBAN|FBAV|NAVER\(inapp|DaumApps|everytimeApp|Whale\/.*inapp|; wv\)/i.test(ua);

export type InApp = false | 'kakao' | 'line' | 'android' | 'ios';
export function inAppBrowser(): InApp {
  if (kakao) return 'kakao';
  if (line) return 'line';
  if (other) return android ? 'android' : 'ios';
  return false;
}

/** 기본 브라우저로 넘긴다. 넘길 방법이 있으면 true */
export function escapeInApp(): boolean {
  const kind = inAppBrowser();
  const url = window.location.href;
  if (kind === 'kakao') {
    window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
    return true;
  }
  if (kind === 'line') {
    const u = new URL(url);
    if (u.searchParams.get('openExternalBrowser') === '1') return false;
    u.searchParams.set('openExternalBrowser', '1');
    window.location.replace(u.toString());
    return true;
  }
  if (kind === 'android') {
    const scheme = window.location.protocol.replace(':', '');
    window.location.href = `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
    return true;
  }
  return false;
}
