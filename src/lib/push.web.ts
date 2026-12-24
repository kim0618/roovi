// 웹 푸시 알림(12/18): 서비스 워커(public/sw.js) 등록 → 브라우저 구독 → 서버에 저장. 보내기는 Worker가 1분마다.
// 갤럭시(크롬)는 사이트에서 바로, 아이폰은 사파리 "홈 화면에 추가"로 연 경우에만(iOS 16.4+), 카톡 안 브라우저는 안 된다.
export type PushState = 'unsupported' | 'install' | 'inapp' | 'blocked' | 'off' | 'on';
type Save = (endpoint: string, p256dh: string, auth: string) => Promise<unknown>;

const KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? '';

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const inApp = () => /KAKAOTALK|Instagram|FBAN|FBAV|NAVER\(inapp|Line\//i.test(navigator.userAgent);
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64: string) {
  const t = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(t, (c) => c.charCodeAt(0));
}

async function current(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!KEY) return 'unsupported';
  if (inApp()) return 'inapp';
  if (!supported()) return isIOS() && !standalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}

function toSave(sub: PushSubscription) {
  const j = sub.toJSON();
  return { endpoint: j.endpoint ?? '', p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' };
}

/** 누른 순간(사용자 동작 안)에 불러야 브라우저가 권한 창을 띄운다 */
export async function enablePush(save: Save): Promise<PushState> {
  const st = await pushState();
  if (st === 'unsupported' || st === 'install' || st === 'inapp' || st === 'blocked') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) }));
  const s = toSave(sub);
  await save(s.endpoint, s.p256dh, s.auth);
  return 'on';
}

export async function disablePush(remove: (endpoint: string) => Promise<unknown>): Promise<PushState> {
  const sub = await current();
  if (sub) {
    await remove(sub.endpoint).catch(() => {});
    await sub.unsubscribe().catch(() => false);
  }
  return pushState();
}

/** 이미 켜 둔 기기면 서버 기록을 다시 맞춘다(다른 계정으로 로그인했거나 브라우저가 구독을 바꾼 경우) */
// 개발 서버(localhost 등)는 운영과 같은 DB를 쓴다. 열 때마다 저절로 구독을 저장하면 그 계정에 기기가 하나 더 생겨
// 운영 알림이 폰 크롬(개발 주소)과 홈 화면 앱(운영)으로 두 번 왔다(12/24). 개발 주소에서는 설정에서 직접 켤 때만 저장한다
const devHost = () => /^(localhost|127\.|10\.|192\.168\.)/.test(location.hostname);

export async function syncPush(save: Save) {
  if (devHost()) return;
  if (!KEY || !supported() || Notification.permission !== 'granted') return;
  const sub = await current();
  if (!sub) return;
  const s = toSave(sub);
  await save(s.endpoint, s.p256dh, s.auth).catch(() => {});
}

/** 브라우저가 아직 한 번도 묻지 않았는지(묻는 카드는 이때만 띄운다. 허용해 놓고 설정에서 끈 사람은 다시 조르지 않는다) */
export function neverAsked(): boolean {
  return supported() && Notification.permission === 'default';
}

export const isAndroid = () => /Android/i.test(navigator.userAgent);

export async function currentEndpoint(): Promise<string | null> {
  return (await current().catch(() => null))?.endpoint ?? null;
}
