/** 앱(네이티브)은 이미 앱이다. 웹 판은 install.web.ts */
export type InstallWay = 'installed' | 'prompt' | 'ios' | 'android' | 'none';
export const installWay = (): InstallWay => 'none';
export const useInstallWay = (): InstallWay => 'none';
export const promptInstall = async (): Promise<boolean> => false;
export const installAsked = (): boolean => true;
export const markInstallAsked = (): void => {};
