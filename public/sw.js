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
      icon: ICON,
      badge: BADGE,
      data: { url: m.url || '/' },
    }),
  );
});

// 12/23 갤럭시: 푸시로 깨어난 크롬은 인터넷을 못 써서(백그라운드 데이터 제한으로 보임) 알림 오른쪽 아이콘을 못 받아 글자("R")로 그렸다.
// 앱 화면에서 띄우면 정상. 그래서 아이콘(128px, icon-192.png를 줄인 것)과 상태 표시줄 아이콘(badge-96.png)을 이 파일 안에 넣어 인터넷 없이 쓴다
const ICON =
  'data:image/png;base64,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';
const BADGE =
  'data:image/png;base64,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';

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(openFromNotification(url));
});

// 12/23 갤럭시: 홈 화면에 추가한 roovi와 크롬의 roovi 탭이 함께 열려 있으면 뒤에 숨은 크롬 탭을 골라
// 그 탭만 바뀌고 눈앞엔 아무 일도 없었다. 화면마다 "홈 화면 앱인지"를 알려 받아 저장해 두고(서비스 워커가 다시 떠도 남게) 앱 창을 먼저 고른다.
// 고른 창을 앞으로 못 가져오면 openWindow(설치돼 있으면 roovi 앱으로 열린다). 마지막 누르기 기록은 /__trace에(점검용)
const MODE_CACHE = 'roovi-sw';
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type !== 'roovi-mode' || !e.source || !e.source.id) return;
  e.waitUntil(caches.open(MODE_CACHE).then((c) => c.put('/__mode/' + e.source.id, new Response(d.standalone ? '1' : '0'))));
});

async function openFromNotification(url) {
  const trace = [];
  const t0 = Date.now();
  const log = (...a) => trace.push(Date.now() - t0 + 'ms ' + a.join(' '));
  try {
    const cache = await caches.open(MODE_CACHE);
    const wins = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(
      (w) => new URL(w.url).origin === self.location.origin,
    );
    const modes = await Promise.all(wins.map((w) => cache.match('/__mode/' + w.id).then((r) => (r ? r.text() : ''))));
    log('창', wins.map((w, i) => (modes[i] === '1' ? '앱' : modes[i] === '0' ? '탭' : '?') + ':' + w.visibilityState).join(','));
    // 지금 열린 창 것만 남긴다
    const live = new Set(wins.map((w) => '/__mode/' + w.id));
    for (const k of await cache.keys()) if (k.url.includes('/__mode/') && !live.has(new URL(k.url).pathname)) await cache.delete(k);

    const order = [...wins.keys()].sort((a, b) => rank(wins[b], modes[b]) - rank(wins[a], modes[a]));
    const pick = wins[order[0]];
    if (pick) {
      const front = await pick.focus().catch((err) => (log('focus 실패', err && err.message), null));
      if (front) {
        log('focus', modes[order[0]] === '1' ? '앱' : '탭');
        if (await askApp(front, url.pathname + url.search)) return log('앱 안 이동');
        if ('navigate' in front && (await front.navigate(url.href).catch(() => null))) return log('주소 이동');
      }
    }
    await self.clients.openWindow(url.href);
    log('openWindow');
  } catch (err) {
    log('오류', err && err.message);
    await self.clients.openWindow(url.href).catch(() => {});
  } finally {
    await caches
      .open(MODE_CACHE)
      .then((c) => c.put('/__trace', new Response(new Date().toISOString() + '\n' + trace.join('\n'))))
      .catch(() => {});
  }
}

// 홈 화면 앱 > 보이는 창 > 최근 창(matchAll 순서) 순
function rank(w, mode) {
  return (mode === '1' ? 4 : 0) + (w.focused ? 2 : 0) + (w.visibilityState === 'visible' ? 1 : 0);
}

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
