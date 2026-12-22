import { Platform } from 'react-native';

/** 배포된 웹 주소(앱이 만드는 링크용). roovi.pages.dev는 다른 서비스가 쓰고 있어 roovis */
export const WEB_URL = 'https://roovis.pages.dev';

/** 링크에 쓸 주소: 웹은 지금 열린 주소(도메인을 바꿔도 그대로), 앱은 배포 주소 */
export const siteUrl = () => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : WEB_URL);
