// 저장·신고 점검(12/15): 사진 한 장·STORY 이미지·하루치 ZIP이 실제로 내려받아지는지, 신고는 사유를 골라야 버튼이 켜지고 신고하면 그 사진이 가려지는지
// 사용: node scripts/e2e/save.cjs <캡처폴더>   (개발 서버 8095)
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const fs = require('fs');
const OUT = process.argv[2];
const log = []; const errors = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.__rooviDialogs = []; window.__rooviAutoConfirm = true; });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 160)); });
  const wait = (ms) => page.waitForTimeout(ms);
  const lab = (t) => page.getByLabel(t, { exact: true }).locator('visible=true').first();
  const txt = (t) => page.getByText(t, { exact: true }).locator('visible=true').first();
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, e.message.split('\n')[0]); } };
  const grab = async (name, click) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), click()]);
    const file = `${OUT}/${d.suggestedFilename()}`; await d.saveAs(file);
    const head = fs.readFileSync(file).subarray(0, 4);
    return { file, size: fs.statSync(file).size, head: head.toString('hex') };
  };

  await page.goto((process.env.E2E_URL || 'http://localhost:8095') + '/post/p14'); await wait(3000);
  await step('사진 저장', async () => {
    await lab('더 보기').click(); await wait(500);
    const r = await grab('photo', () => txt('이 사진 저장').click());
    ok('사진 한 장 jpg', r.head.startsWith('ffd8') && r.size > 10000, `${r.file} ${r.size}`);
  });
  await step('신고 사유', async () => {
    await page.goto((process.env.E2E_URL || 'http://localhost:8095') + '/report/p14'); await wait(2500);
    const off = () => page.locator('[aria-disabled="true"]', { hasText: '신고하기' }).count();
    ok('처음엔 신고하기 꺼짐', (await off()) === 1);
    ok('안내 문구 없음', !(await page.getByText(/운영자가 확인해요/).count()));
    await txt('괴롭힘·따돌림').click(); await wait(300);
    ok('사유 고르면 켜짐', (await off()) === 0);
    await txt('신고하기').click(); await wait(2000);
    ok('신고하면 룸으로', page.url().endsWith('/room/r1'), page.url());
    // 주소로 다시 열면 가짜 데이터가 처음으로 돌아가므로 돌아온 룸 화면에서 바로 본다
    ok('신고한 사진은 룸에서 빠짐', (await page.getByText('오늘 점심 🍱', { exact: true }).count()) === 0 && (await page.getByText('오늘 점심 🍜', { exact: true }).count()) === 1);
  });
  await step('STORY 탭 저장', async () => {
    await page.goto((process.env.E2E_URL || 'http://localhost:8095') + '/stories'); await wait(3000);
    const r = await grab('story', () => page.getByLabel(/STORY 저장$/).locator('visible=true').first().click());
    ok('STORY 이미지 jpg', r.head.startsWith('ffd8') && r.size > 50000, `${r.file} ${r.size}`);
    await wait(500);
    ok('저장함 표시', await page.getByText('저장함').locator('visible=true').count() > 0);
  });
  await step('STORY 보기 저장', async () => {
    await page.getByLabel(/ STORY$/).locator('visible=true').first().click(); await wait(2500);
    const r = await grab('story2', () => txt('STORY 저장').click());
    ok('STORY 보기 이미지', r.head.startsWith('ffd8'), `${r.file} ${r.size}`);
    // 휴대폰(터치 화면)은 갤러리에 보이게 한 장씩 내려받는다(PC는 ZIP 하나)
    const names = [];
    const onDl = async (d) => { names.push(d.suggestedFilename()); await d.saveAs(`${OUT}/${d.suggestedFilename()}`); };
    page.on('download', onDl);
    await txt('하루치 전체 저장').click(); await wait(4000);
    page.off('download', onDl);
    ok('하루치: 휴대폰은 사진이 한 장씩(roovi 이름)', names.length === 3 && names.every((n) => /^roovi-.*\.jpg$/.test(n)), names.join(', '));
  });
  const dialogs = await page.evaluate(() => window.__rooviDialogs);
  ok('개발용 문구 없음', !dialogs.some((d) => /기능 구현/.test(d)), JSON.stringify(dialogs));
  console.log(log.join('\n')); console.log('CONSOLE', JSON.stringify(errors));
  await b.close();
})();
