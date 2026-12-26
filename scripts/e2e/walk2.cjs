const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const OUT = process.argv[2]; const IMG = process.argv[3];
const B = process.env.E2E_URL || 'http://localhost:8095';
const log = []; const errors = []; const dialogs = [];
const ok = (name, cond, extra='') => log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text().slice(0, 160)); });
  page.on('dialog', d => { dialogs.push(d.message().replace(/\n/g, ' ')); d.accept(); });
  await page.addInitScript(() => { window.__rooviDialogs = []; window.__rooviAutoConfirm = true; }); // 앱 안 알림 문구 기록, 확인창은 바로 통과
  const appDialogs = () => page.evaluate(() => window.__rooviDialogs || []);
  const shot = n => page.screenshot({ path: `${OUT}/${n}.png` });
  const v = s => page.getByText(s, { exact: false }).locator('visible=true').first();
  const vx = s => page.getByText(s, { exact: true }).locator('visible=true').first();
  const ph = s => page.getByPlaceholder(s).locator('visible=true').first();
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, String(e).split('\n')[0].slice(0, 160)); await shot('fail_' + name.replace(/\s/g,'_')); } };
  const wait = ms => page.waitForTimeout(ms);

  await page.goto(B + '/', { waitUntil: 'load' }); await wait(4000);

  await step('가입', async () => {
    await vx('카카오로 계속하기').click(); await wait(900);
    await page.getByLabel('모두 동의', { exact: true }).locator('visible=true').first().click(); await wait(200);
    await vx('동의하고 계속').click(); await wait(1000);
    ok('약관 → 프로필', page.url().includes('/onboarding/profile'), page.url());
    await ph('룸에서 보일 이름').fill('테스터'); await wait(200);
    await vx('완료').click(); await wait(1500);
    ok('프로필 → 룸 목록', page.url().endsWith('/rooms'), page.url());
  });

  await step('룸·반응', async () => {
    await v('대학 동기').click(); await wait(1500);
    ok('룸 열림', page.url().includes('/room/r1'), page.url());
    const hearts = page.getByLabel('좋아요', { exact: true }).locator('visible=true');
    const before = await hearts.count();
    await hearts.first().click(); await wait(500);
    ok('빈 하트 눌러 반응', (await hearts.count()) === before - 1, `${before}→${await hearts.count()}`);
    await vx('10').click(); await wait(900); await shot('11_day10');
    ok('7일 띠 10일 누르면 그날로 이동', await v('곧 사라져요').isVisible());
  });

  await step('룸 안에서 올리기', async () => {
    await page.getByLabel('이 룸에 사진 올리기', { exact: true }).locator('visible=true').first().click(); await wait(500);
    ok('룸 + → 룸 이름 붙은 선택창', await page.getByText('대학 동기', { exact: true }).locator('visible=true').count() >= 2 && await page.getByLabel('앨범에서 고르기', { exact: true }).locator('visible=true').first().isVisible());
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), page.getByLabel('앨범에서 고르기', { exact: true }).locator('visible=true').first().click()]);
    await fc.setFiles(IMG); await wait(1500);
    ok('이 룸이 골라진 채로 올리기 화면', await v('대학 동기에 올리기').isVisible(), page.url());
    await ph('한 줄 남기기').fill('룸에서 올림');
    await v('대학 동기에 올리기').click(); await wait(1500);
    ok('올린 뒤 그 룸으로 돌아옴', page.url().includes('/room/r1'), page.url());
    ok('룸에 바로 보임', await page.getByText('룸에서 올림').locator('visible=true').count() > 0);
  });

  await step('댓글', async () => {
    await page.getByText('오늘도 수고했어').locator('visible=true').first().scrollIntoViewIfNeeded().catch(()=>{});
    // 지민 점심 사진으로 들어가기
    await v('오늘 점심 🍱').scrollIntoViewIfNeeded(); 
    const card = page.getByLabel('댓글 1', { exact: true }).locator('visible=true').first();
    await card.click(); await wait(1500);
    ok('사진 상세 열림', page.url().includes('/post/'), page.url());
    await ph('댓글 남기기').fill('테스트 댓글'); await wait(200);
    await page.getByLabel('보내기', { exact: true }).locator('visible=true').first().click(); await wait(600);
    ok('댓글 추가', await v('테스트 댓글').isVisible());
    await shot('12_comment');
    await page.getByLabel('뒤로', { exact: true }).locator('visible=true').first().click(); await wait(900);
    ok('← 로 룸 복귀', page.url().includes('/room/r1'), page.url());
  });

  await step('내 사진 삭제', async () => {
    await v('오늘도 수고했어').scrollIntoViewIfNeeded();
    // 내 사진 카드의 사진을 눌러 상세로: 메시지 위 사진 영역은 이미지라 텍스트로 못 잡으니 '반응 남기기' 이용
    const mineCount = await page.getByText('오늘도 수고했어').locator('visible=true').count();
    ok('삭제 전 내 사진 보임', mineCount > 0);
    await page.goto(B + '/post/p15'); await wait(1500); // 직접 진입 + 삭제 후 fallback 확인
    await page.getByLabel('더 보기', { exact: true }).locator('visible=true').first().click(); await wait(300);
    await vx('삭제').click(); await wait(1500);
    ok('삭제 문구', (await appDialogs()).some(d => d.includes('이미 저장한 멤버')));
    ok('직접 들어온 사진 삭제 후 룸으로 이동', page.url().includes('/room/r1'), page.url());
    ok('삭제 후 피드에서 빠짐', (await page.getByText('오늘도 수고했어').locator('visible=true').count()) === 0);
  });

  await step('올리기', async () => {
    await page.getByLabel('뒤로', { exact: true }).locator('visible=true').first().click(); await wait(1200);
    await page.getByLabel('사진 올리기', { exact: true }).locator('visible=true').first().click(); await wait(500);
    ok('+ → 선택창', await page.getByLabel('앨범에서 고르기', { exact: true }).locator('visible=true').first().isVisible() && await page.getByLabel('촬영', { exact: true }).locator('visible=true').first().isVisible());
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), page.getByLabel('앨범에서 고르기', { exact: true }).locator('visible=true').first().click()]);
    await fc.setFiles(IMG); await wait(1500);
    ok('앨범 → 사진 든 올리기', page.url().includes('/upload?pick='), page.url());
    await v('제주 여행').click(); await v('나만의 기록').click();
    await ph('한 줄 남기기').fill('업로드 테스트');
    await shot('13_upload');
    await v('2개 룸에 올리기').click(); await wait(1500);
    ok('올리기 후 이전 화면으로', page.url().endsWith('/rooms'), page.url());
    await v('나만의 기록').click(); await wait(1500);
    ok('올린 사진 보임', await v('업로드 테스트').isVisible());
    await shot('14_after_upload');
  });

  await step('룸 만들기·초대', async () => {
    await page.getByLabel('뒤로', { exact: true }).locator('visible=true').first().click(); await wait(1000);
    await page.getByLabel('룸 만들기').locator('visible=true').first().click(); await wait(1000);
    await ph('룸 이름').fill('새 룸');
    await vx('만들고 초대하기').click(); await wait(1500);
    ok('만들고 초대 화면', page.url().includes('/invite'), page.url());
    await vx('초대 링크 보내기').click(); await wait(800);
    ok('링크 생성', await v('roovi.pages.dev/invite/').isVisible());
    await shot('15_invite_made');
  });

  await step('업로드 차단 상태', async () => {
    await page.goto(B + '/dev'); await wait(1500);
    await page.locator('[role=switch]').locator('visible=true').nth(2).click(); await wait(300);
    await vx('룸 목록 (홈)').scrollIntoViewIfNeeded(); await vx('룸 목록 (홈)').click(); await wait(1500);
    const before = (await appDialogs()).length;
    await page.getByLabel('사진 올리기', { exact: true }).locator('visible=true').first().click(); await wait(800);
    ok('차단 안내 보임', (await appDialogs()).slice(before).some(d => d.includes('지금은 사진을 올릴 수 없어요')) && !(await page.getByLabel('앨범에서 고르기', { exact: true }).locator('visible=true').first().isVisible().catch(() => false)));
    await shot('16_blocked');
  });

  console.log(log.join('\n'));
  console.log('DIALOGS', JSON.stringify([...dialogs, ...(await appDialogs())]));
  console.log('CONSOLE', JSON.stringify([...new Set(errors)].slice(0, 12), null, 1));
  await browser.close();
})();
