// 폰(안드로이드 크롬) 시험 도우미(12/24). 먼저 adb 연결과 `adb forward tcp:9223 localabstract:chrome_devtools_remote`.
// 개발 서버를 폰에서 보려면 `adb reverse tcp:8095 tcp:8095`, `adb reverse tcp:8787 tcp:8787`.
//   node scripts/phone/phone.mjs scan <폰 IP>            무선 디버깅 포트 찾기(30000~50000). 페어링: adb pair IP:포트 <6자리>
//   node scripts/phone/phone.mjs tabs                    roovi 탭 목록(localhost·roovis만, 다른 탭은 안 보여 줌)
//   node scripts/phone/phone.mjs soft <경로> [탭 앞부분]   앱 안 이동(새로 안 불러옴, 무선 끊김 피함)
//   node scripts/phone/phone.mjs go <주소> [탭 앞부분]     새로 불러오기(코드 바뀐 뒤만. 개발 서버는 큰 번들이라 무선이 끊길 수 있음)
//   node scripts/phone/phone.mjs eval "<식>" [탭 앞부분]   JS 실행 결과 출력
// 탭 앞부분 기본값 http://localhost:8095
import net from 'node:net';

const [cmd, arg, prefix = 'http://localhost:8095'] = process.argv.slice(2);
const CDP = 'http://localhost:9223';
const mine = (u) => u.startsWith('http://localhost') || u.startsWith('https://roovis.pages.dev');

async function tab() {
  const list = await (await fetch(`${CDP}/json`)).json();
  const t = list.find((x) => x.type === 'page' && x.url.startsWith(prefix));
  if (!t) throw new Error(`${prefix} 탭이 없어요`);
  return t;
}
async function send(t, method, params) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ id: 1, method, params }));
  // 폰 화면이 꺼지면(절전) 크롬이 답을 안 한다: 10초 기다리고 끝냄
  const msg = await Promise.race([new Promise((r) => (ws.onmessage = r)), new Promise((_, no) => setTimeout(() => no(new Error('폰 크롬이 답이 없어요(화면 꺼짐?)')), 10000))]);
  const m = JSON.parse(msg.data);
  ws.close();
  return m.result?.result?.value;
}

if (cmd === 'scan') {
  const open = [];
  const probe = (p) => new Promise((r) => { const s = net.connect({ host: arg, port: p, timeout: 400 }); s.on('connect', () => { open.push(p); s.destroy(); r(); }); s.on('error', r); s.on('timeout', () => { s.destroy(); r(); }); });
  for (let s = 30000; s <= 50000; s += 2000) await Promise.all(Array.from({ length: Math.min(2000, 50001 - s) }, (_, i) => probe(s + i)));
  console.log(open.sort((a, b) => a - b).join(' '));
} else if (cmd === 'tabs') {
  const list = await (await fetch(`${CDP}/json`)).json();
  for (const x of list) if (x.type === 'page' && mine(x.url)) console.log(x.url);
} else if (cmd === 'soft') {
  const t = await tab();
  await fetch(`${CDP}/json/activate/${t.id}`);
  console.log(await send(t, 'Runtime.evaluate', { expression: `history.pushState({}, '', ${JSON.stringify(arg)}); dispatchEvent(new PopStateEvent('popstate', { state: {} })); location.pathname`, returnByValue: true }));
} else if (cmd === 'go') {
  const t = await tab();
  await fetch(`${CDP}/json/activate/${t.id}`);
  await send(t, 'Page.navigate', { url: arg.startsWith('http') ? arg : prefix + arg });
  console.log('이동', arg);
} else if (cmd === 'eval') {
  console.log(JSON.stringify(await send(await tab(), 'Runtime.evaluate', { expression: arg, returnByValue: true })));
} else {
  console.log('쓰는 법은 파일 맨 위 설명');
}
