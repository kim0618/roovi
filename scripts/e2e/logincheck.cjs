const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const OUT = process.argv[2]; const B = process.env.E2E_URL || 'http://localhost:8095'; const log = [];
const ok = (n, c, x='') => log.push(`${c ? 'PASS' : 'FAIL'} ${n}${x ? ' :: ' + x : ''}`);
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errs = []; page.on('console', m => { if (['error','warning'].includes(m.type())) errs.push(m.text().slice(0,150)); });
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.addInitScript(() => { window.__rooviDialogs = []; window.__rooviAutoConfirm = true; }); // 앱 안 알림 문구 기록, 확인창은 바로 통과
  const appDialogs = () => page.evaluate(() => window.__rooviDialogs || []);

  const v = s => page.getByText(s, { exact: false }).locator('visible=true').first();
  const click = async s => { await page.getByText(s, { exact: true }).locator('visible=true').first().click(); await page.waitForTimeout(900); };
  const w = ms => page.waitForTimeout(ms);
  const agree = async () => { await page.getByLabel('모두 동의', { exact: true }).locator('visible=true').first().click(); await w(200); await click('동의하고 계속'); };

  // 1. 홈 → 로그인 → 새 가입 → 룸 목록
  await page.goto(B + '/'); await w(2500);
  ok('홈 보임', await v('우리들의 일주일').isVisible());
  await page.screenshot({ path: OUT + '/home.png' });
  ok('홈에 Google 버튼', await v('Google로 계속하기').isVisible());
  await click('Google로 계속하기');
  ok('약관 화면으로', await v('동의하고 계속').isVisible());
  await agree();
  await page.locator('input').locator('visible=true').first().fill('테스트'); await click('완료');
  ok('가입 후 룸 목록', page.url().endsWith('/rooms') && await v('대학 동기').isVisible(), page.url());
  // 로그인 상태로 홈 주소 → 룸 목록
  await page.evaluate(() => history.pushState({}, '', '/')); await page.goto(B + '/'); await w(2000);
  // (새로 고침하면 가짜 데이터가 처음으로 돌아가므로 로그아웃 상태가 정상)
  ok('새로 고침하면 홈(가짜 데이터 초기화)', await v('우리들의 일주일').isVisible());

  // 2. 기존 사용자 로그인 → 나 → 로그아웃 → 홈
  await page.goto(B + '/login'); await w(1500);
  await click('(개발용) 이미 가입한 사람으로 로그인');
  ok('기존 사용자 → 룸 목록', page.url().endsWith('/rooms'), page.url());
  await page.getByLabel('나', { exact: true }).locator('visible=true').last().click(); await w(900); await click('로그아웃');
  ok('로그아웃 → 홈', await v('우리들의 일주일').isVisible(), page.url());

  // 3. 초대 링크로 처음 온 사람
  await page.goto(B + '/invite/abc123'); await w(2500);
  ok('초대: 로그인하고 들어가기', await v('로그인하고 들어가기').isVisible());
  ok('초대: 로그인 전엔 이미 참여 중 안 보임', !(await page.getByText('이미 참여 중').count()));
  await page.screenshot({ path: OUT + '/invite_out.png' });
  await click('로그인하고 들어가기');
  ok('로그인에 초대 문구', await v('님의 초대').isVisible());
  await page.screenshot({ path: OUT + '/login_invite.png' });
  await click('Google로 계속하기'); await agree();
  await page.locator('input').locator('visible=true').first().fill('새친구'); await click('완료');
  ok('가입 후 초대 화면으로 돌아옴', page.url().includes('/invite/abc123'), page.url());
  const btn = (await page.getByText('룸으로 가기').count()) ? '룸으로 가기' : '들어가기';
  await click(btn);
  ok('룸으로 들어감', page.url().includes('/room/'), page.url());

  // 4. 새 가입 제한
  await page.goto(B + '/dev'); await w(2000);
  await page.locator('[role=switch]').locator('visible=true').nth(1).click(); await w(300);
  await page.getByText('로그인 (초대 링크로 들어온 경우)', { exact: true }).locator('visible=true').first().click(); await w(1200);
  ok('가입 제한 안내', await v('새 가입을 잠시 받지 않고').isVisible());
  await click('Google로 계속하기');
  ok('가입 제한 시 새 가입 막힘', (await appDialogs()).some(d => d.includes('새 가입')) && page.url().includes('/login'), JSON.stringify(dialogs));
  await page.screenshot({ path: OUT + '/login_limited.png' });

  console.log(log.join('\n')); console.log('CONSOLE', JSON.stringify([...new Set(errs)].slice(0,8)));
  await browser.close();
})();
