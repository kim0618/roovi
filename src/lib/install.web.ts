/**
 * 홈 화면에 추가 (12/21). 추가해서 열면 주소창 없이 앱처럼 열리고, 아이폰은 이렇게 열어야 알림을 받는다.
 * - 갤럭시 등 크롬 계열: 브라우저가 주는 설치 창(beforeinstallprompt)을 붙잡아 두었다가 우리 버튼으로 띄운다
 * - 아이폰: 버튼으로 띄울 방법이 없어 "공유 → 홈 화면에 추가" 안내
 * - 그 밖의 안드로이드 브라우저: 메뉴에서 추가 안내. PC는 묻지 않는다
 */
import { useEffect, useState } from 'react';

export type InstallWay = 'installed' | 'prompt' | 'ios' | 'android' | 'none';
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: PromptEvent | null = null;
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as PromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    changed();
  });
}

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
const android = /Android/i.test(ua);
const standalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

export function installWay(): InstallWay {
  if (standalone()) return 'installed';
  // PC 크롬도 설치 신호를 보내지만 묻지 않는다(12/21 PC에서 안내 창이 화면을 가림)
  if (!ios && !android) return 'none';
  if (deferred) return 'prompt';
  return ios ? 'ios' : 'android';
}

export function useInstallWay(): InstallWay {
  const [way, setWay] = useState(installWay);
  useEffect(() => {
    const f = () => setWay(installWay());
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  }, []);
  return way;
}

/** 브라우저의 설치 창을 띄운다. 추가했으면 true */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  changed();
  return outcome === 'accepted';
}

const KEY = 'roovi-install-asked';
export const installAsked = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
};
export const markInstallAsked = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* 저장소를 못 쓰면 다음에 또 묻는다 */
  }
};
