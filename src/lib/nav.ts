import { router, type Href } from 'expo-router';

/**
 * 같은 주소로 0.8초 안에 다시 이동하라고 하면 무시한다.
 * 앱(네이티브)은 화면이 넘어가는 동안 아래 화면이 아직 눌려서, 빠르게 두 번 누르면 같은 화면이 두 겹으로 쌓인다
 * (그러면 휴대폰 뒤로 키를 두 번 눌러야 돌아간다).
 */
const last = { href: '', at: 0 };

export function pushOnce(href: Href) {
  const key = typeof href === 'string' ? href : JSON.stringify(href);
  const t = Date.now();
  if (key === last.href && t - last.at < 800) return;
  last.href = key;
  last.at = t;
  router.push(href);
}
