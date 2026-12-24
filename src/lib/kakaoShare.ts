// 카카오톡 공유: 웹만(kakaoShare.web.ts). 앱은 출시 때 카카오 앱용 공유를 붙이고, 그 전까지는 휴대폰 공유 창
export const canKakaoShare = () => false;
export const preloadKakao = () => {};
export async function shareToKakao(_: { title: string; description: string; url: string; imageUrl: string; imageWidth?: number; imageHeight?: number; button: string }): Promise<void> {
  throw new Error('kakao share is web only');
}
