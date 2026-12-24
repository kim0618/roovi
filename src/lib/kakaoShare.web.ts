// 카카오톡 공유(웹, Kakao JavaScript SDK). 비즈 앱·카카오 로그인은 필요 없다.
// 카카오 콘솔: [앱] > [플랫폼 키] > [JavaScript 키] > JavaScript SDK 도메인, [앱] > [제품 링크 관리] > 웹 도메인에 이 사이트 주소가 있어야 한다.
// JavaScript 키는 웹 코드에 넣도록 만든 공개 키(.env EXPO_PUBLIC_KAKAO_JS_KEY). SDK는 배포 파일의 sha384를 직접 계산해 고정(12/21, 2.8.5)

const SDK = 'https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js';
const SRI = 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj';
const KEY = process.env.EXPO_PUBLIC_KAKAO_JS_KEY ?? '';

type KakaoSdk = {
  init: (key: string) => void;
  isInitialized: () => boolean;
  Share: { sendDefault: (o: object) => void };
};

let loading: Promise<KakaoSdk> | undefined;
function load(): Promise<KakaoSdk> {
  loading ??= new Promise<KakaoSdk>((resolve, reject) => {
    const w = window as unknown as { Kakao?: KakaoSdk };
    const ready = () => {
      if (!w.Kakao) return reject(new Error('kakao sdk'));
      if (!w.Kakao.isInitialized()) w.Kakao.init(KEY);
      resolve(w.Kakao);
    };
    if (w.Kakao) return ready();
    const s = document.createElement('script');
    s.src = SDK;
    s.integrity = SRI;
    s.crossOrigin = 'anonymous';
    s.onload = ready;
    s.onerror = () => {
      loading = undefined;
      reject(new Error('kakao sdk'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export const canKakaoShare = () => !!KEY;

/** 초대 화면이 뜰 때 미리 받아 둔다(누른 뒤 받으면 PC 팝업이 막힐 수 있다) */
export const preloadKakao = () => {
  if (KEY) void load().catch(() => {});
};

export async function shareToKakao(p: { title: string; description: string; url: string; imageUrl: string; imageWidth?: number; imageHeight?: number; button: string }) {
  const K = await load();
  const link = { mobileWebUrl: p.url, webUrl: p.url };
  K.Share.sendDefault({
    objectType: 'feed',
    content: { title: p.title, description: p.description, imageUrl: p.imageUrl, imageWidth: p.imageWidth, imageHeight: p.imageHeight, link },
    buttons: [{ title: p.button, link }],
  });
}
