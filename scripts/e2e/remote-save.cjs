// 배포된 웹에서 저장 확인(12/17): 사진 한 장·STORY 탭·STORY 보기·하루치(휴대폰은 한 장씩, PC는 ZIP 하나). 진짜 서버 시험 계정 B 세션을 넣어 돈다
// 사용: node scripts/e2e/remote-save.cjs '<세션 JSON {key,value}>' phone|pc <내려받을 폴더>  (마감된 날·사진 id는 개발 DB 데이터에 맞춰 고친다)
// 배포된 웹에서 저장 확인: 사진 한 장·STORY 탭·STORY 보기·하루치(휴대폰은 한 장씩, PC는 ZIP)
const { chromium } = require(process.env.PW_CORE);
const fs = require('fs');
const [sessJson, mode, OUT] = process.argv.slice(2);
const sess = JSON.parse(sessJson); const phone = mode === 'phone';
const U = 'https://roovis.pages.dev';
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true } : { viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.__rooviAutoConfirm = true; });
  const errs = [];
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 160)));
  page.on('pageerror', (e) => errs.push('JS ' + e.message.slice(0, 120)));
  const wait = (ms) => page.waitForTimeout(ms);
  const lab = (t) => page.getByLabel(t, { exact: true }).locator('visible=true').first();
  const txt = (t) => page.getByText(t, { exact: true }).locator('visible=true').first();
  const log = (c, n, x = '') => console.log(c ? '통과' : '실패', n, x);
  const grab = async (click) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), click()]);
    const f = `${OUT}/${d.suggestedFilename()}`; await d.saveAs(f);
    return { f, size: fs.statSync(f).size, head: fs.readFileSync(f).subarray(0, 4).toString('hex') };
  };
  const step = async (n, fn) => { try { await fn(); } catch (e) { log(false, n, e.message.split('\n')[0]); } };
  await page.goto(U + '/'); await wait(1500);
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [sess.key, JSON.stringify(sess.value)]);
  await page.goto(U + '/post/acadfb95-fbd7-45da-b4c1-47c4410feb09'); await wait(4000);
  await step('사진 한 장', async () => {
    await lab('더 보기').click(); await wait(500);
    const r = await grab(() => txt('이 사진 저장').click());
    log(r.head.startsWith('ffd8') && r.size > 10000, '사진 한 장 jpg', `${r.f.split('/').pop()} ${r.size}`);
  });
  await step('STORY 탭', async () => {
    await page.goto(U + '/stories'); await wait(5000);
    const r = await grab(() => page.getByLabel(/STORY 저장$/).locator('visible=true').first().click());
    log(r.head.startsWith('ffd8') && r.size > 30000, 'STORY 이미지 jpg', `${r.f.split('/').pop()} ${r.size}`);
  });
  await step('STORY 보기·하루치', async () => {
    await page.getByLabel(/ STORY$/).locator('visible=true').first().click(); await wait(4000);
    const r = await grab(() => txt('STORY 저장').click());
    log(r.head.startsWith('ffd8'), 'STORY 보기 이미지', `${r.size}`);
    const got = [];
    const on = async (d) => { const f = `${OUT}/${d.suggestedFilename()}`; await d.saveAs(f); got.push({ n: d.suggestedFilename(), head: fs.readFileSync(f).subarray(0, 4).toString('hex'), size: fs.statSync(f).size }); };
    page.on('download', on);
    await txt('하루치 전체 저장').click(); await wait(8000);
    page.off('download', on);
    if (phone) log(got.length === 3 && got.every((g) => g.head.startsWith('ffd8')), '하루치: 휴대폰은 한 장씩 3장', got.map((g) => `${g.n} ${g.size}`).join(', '));
    else log(got.length === 1 && got[0].head === '504b0304' && got[0].n.endsWith('.zip'), '하루치: PC는 ZIP 하나', got.map((g) => `${g.n} ${g.size}`).join(', '));
  });
  console.log('오류:', errs.length, JSON.stringify(errs.slice(0, 5)));
  await b.close();
})();
