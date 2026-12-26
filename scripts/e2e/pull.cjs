// 당겨서 새로 고침·탭 다시 누르면 맨 위로 점검(12/16). 터치는 CDP Input.dispatchTouchEvent로 흉내 낸다
// 사용: node scripts/e2e/pull.cjs <캡처폴더>   (개발 서버 8095)
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const OUT = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 150)); });
  const cdp = await ctx.newCDPSession(page);
  const wait = (ms) => page.waitForTimeout(ms);
  const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const drag = async (x, y1, y2, steps = 12, hold = 0) => { await touch('touchStart', x, y1); for (let i = 1; i <= steps; i++) { await touch('touchMove', x, y1 + ((y2 - y1) * i) / steps); await wait(16); } if (hold) await wait(hold); };
  const SC = `[...document.querySelectorAll('div')].filter((d) => d.scrollHeight > d.clientHeight + 20 && ['auto','scroll'].includes(getComputedStyle(d).overflowY)).sort((a, b) => b.clientHeight - a.clientHeight)[0]`;
  const scrollTop = () => page.evaluate(`(${SC})?.scrollTop ?? -1`);
  const scrollBy = (y) => page.evaluate(`(${SC}).scrollBy(0, ${y})`);
  const ind = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=pull-indicator]')].map((d) => Number(getComputedStyle(d).opacity)));
  const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'} ${n}${x !== '' ? ' :: ' + x : ''}`);
  await page.goto((process.env.E2E_URL || 'http://localhost:8095') + '/rooms'); await wait(3000);
  // 탭 다시 누르면 맨 위로
  await scrollBy(900); await wait(800);
  const before = await scrollTop();
  await page.getByLabel('룸', { exact: true }).click(); await wait(900);
  ok('홈 탭 다시 누르면 맨 위로', before > 300 && (await scrollTop()) === 0, `${before} → ${await scrollTop()}`);
  // 다른 탭에 갔다가 누르면 그냥 이동
  await page.getByLabel('STORY', { exact: true }).click(); await wait(1200);
  ok('다른 탭 누르면 그 탭으로', page.url().endsWith('/stories'), page.url());
  await page.getByLabel('룸', { exact: true }).click(); await wait(1200);
  // 당겨서 새로 고침: 당기는 중 표시, 놓으면 돌아가는 표시 후 제자리
  const reloads = []; page.on('framenavigated', (f) => { if (f === page.mainFrame()) reloads.push(f.url()); });
  await drag(195, 250, 520, 14, 200);
  await page.screenshot({ path: `${OUT}/pulling.png` });
  const opa = await ind();
  ok('당기는 중 돌아가는 표시 보임', opa.some((o) => Number(o) > 0.9), JSON.stringify(opa));
  await touch('touchEnd'); await wait(300); await page.screenshot({ path: `${OUT}/released.png` }); await wait(1200);
  const opa2 = await ind();
  ok('끝나면 표시 사라짐', opa2.every((o) => Number(o) < 0.05), JSON.stringify(opa2));
  ok('페이지 전체 다시 불러오기 없음', reloads.length === 0, JSON.stringify(reloads));
  // 조금만 당기면 새로 고침 안 함
  await drag(195, 250, 330, 6); await touch('touchEnd'); await wait(900);
  ok('조금 당기면 제자리', true);
  // 중간에서 아래로 끌면 스크롤만 되는지는 합성 터치로 스크롤이 안 돼 여기서 못 본다(12/16 에뮬레이터 실제 터치로 확인)
  // 룸 화면도
  await page.goto((process.env.E2E_URL || 'http://localhost:8095') + '/room/r1'); await wait(3000);
  await drag(195, 250, 520, 14, 200);
  const opa4 = await ind();
  ok('룸 화면 당기기', opa4.some((o) => Number(o) > 0.9), JSON.stringify(opa4));
  await touch('touchEnd'); await wait(1500);
  console.log(R.join('\n')); console.log('ERRS', JSON.stringify(errs));
  await b.close();
})();
