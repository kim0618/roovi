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
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        if ('navigate' in open) await open.navigate(url.href).catch(() => {});
        return;
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
