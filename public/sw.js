// roovi 서비스 워커: 웹 푸시 알림을 받아 띄우고, 누르면 그 화면을 연다(12/18).
// 화면 파일을 저장해 두는 기능(오프라인 캐시)은 넣지 않는다: 배포하면 바로 새 화면이 나와야 해서.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch (_) {
    m = {};
  }
  // 아이폰은 푸시를 받고 알림을 안 띄우면 구독을 끊는다: 내용이 비어도 항상 띄운다
  e.waitUntil(
    self.registration.showNotification(m.title || 'roovi', {
      body: m.body || '',
      tag: m.tag,
      renotify: !!m.tag,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: m.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(
    (async () => {
      // 열려 있는 roovi 화면이 있으면 그 화면을 쓴다(새 탭을 만들지 않는다). 최근에 본 화면이 앞에 온다.
      const wins = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(
        (w) => new URL(w.url).origin === self.location.origin,
      );
      const open = wins.find((w) => w.focused) || wins.find((w) => w.visibilityState === 'visible') || wins[0];
      if (open) {
        await open.focus().catch(() => {});
        // 앱 안에서 화면만 바꾸라고 알린다(페이지를 다시 불러오지 않아 빠르다). 답이 없으면 주소를 바꾼다.
        if (await askApp(open, url.pathname + url.search)) return;
        if ('navigate' in open) await open.navigate(url.href).catch(() => {});
        return;
      }
      // 크롬이 꺼져 있던 경우: 브라우저에서는 새 탭, 홈 화면에 추가한 앱이면 앱 창으로 열린다
      await self.clients.openWindow(url.href);
    })(),
  );
});

function askApp(client, path) {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(false), 1500);
    ch.port1.onmessage = () => {
      clearTimeout(t);
      resolve(true);
    };
    try {
      client.postMessage({ type: 'roovi-open', path }, [ch.port2]);
    } catch (_) {
      clearTimeout(t);
      resolve(false);
    }
  });
}
