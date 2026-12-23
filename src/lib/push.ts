// 앱(네이티브) 푸시는 아직 없다(Expo 푸시 + 개발자 계정 필요). 웹은 push.web.ts
export type PushState = 'unsupported' | 'install' | 'inapp' | 'blocked' | 'off' | 'on';
type Save = (endpoint: string, p256dh: string, auth: string) => Promise<unknown>;

export async function pushState(): Promise<PushState> {
  return 'unsupported';
}
export async function enablePush(_save: Save): Promise<PushState> {
  return 'unsupported';
}
export async function disablePush(_remove: (endpoint: string) => Promise<unknown>): Promise<PushState> {
  return 'unsupported';
}
export async function syncPush(_save: Save) {}
export function neverAsked(): boolean {
  return false;
}
export const isAndroid = () => false;
export async function currentEndpoint(): Promise<string | null> {
  return null;
}
