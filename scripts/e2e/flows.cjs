// 흐름 빈틈 점검(12/15): 새 사진 뱃지·알림 읽음·혼자인 방장·한 룸 올리기·차단 댓글·초대 링크
// 가짜 데이터는 새로 고침하면 처음으로 돌아가므로 처음 한 번만 주소로 열고 나머지는 앱 안에서 누른다
// 사용: node scripts/e2e/flows.cjs <캡처폴더> <시험사진>   (개발 서버 8095)
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const OUT = process.argv[2]; const IMG = process.argv[3];
const log = []; const dialogs = []; const errors = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await page.addInitScript(() => { window.__rooviDialogs = []; window.__rooviAutoConfirm = true; }); // 앱 안 알림 문구 기록, 확인창은 바로 통과
  const appDialogs = () => page.evaluate(() => window.__rooviDialogs || []);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 160)); });
  const wait = (ms) => page.waitForTimeout(ms);
  const lab = (t) => page.getByLabel(t, { exact: true }).locator('visible=true').first();
  const txt = (t) => page.getByText(t, { exact: true }).locator('visible=true').first();
  const back = async () => { await lab('뒤로').click(); await wait(900); };
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, e.message.split('\n')[0]); } };

  await page.goto((process.env.E2E_URL || 'http://localhost:8095') + '/rooms'); await wait(2500);

  await step('새 사진 뱃지', async () => {
    ok('홈에 새 사진 2', await txt('새 사진 2').isVisible());
    await lab('대학 동기').click(); await wait(1500);
    await back();
    ok('룸에 들어갔다 오면 새 사진 뱃지 사라짐', !(await txt('새 사진 2').isVisible().catch(() => false)));
  });

  await step('알림 읽음', async () => {
    const badge = async () => (await page.getByLabel('알림', { exact: true }).locator('visible=true').first().innerText()).replace(/\D/g, '');
    const before = await badge();
    await lab('알림').click(); await wait(1200);
    await page.getByText(/서연님이 주말 러닝에 사진을 올렸어요/).locator('visible=true').first().click(); await wait(1500);
    ok('알림 누르면 그 사진으로', page.url().includes('/post/p25'), page.url());
    await back();
    const after = await badge();
    // 12/23부터 알림 탭을 열면 배지는 0(본 것으로 침). 12/26부터 사진·룸을 직접 열어도 그 알림은 읽음
    ok('알림 탭을 열면 배지 0', Number(before) > 0 && Number(after || 0) === 0, `${before}→${after}`);
    await page.getByText(/소라님이 내 사진에/).locator('visible=true').first().click(); await wait(1500);
    ok('반응 알림은 그 사진으로', page.url().includes('/post/p15'), page.url());
    await back();
  });

  await step('혼자인 방장', async () => {
    await lab('룸').click(); await wait(1200);
    await lab('제주 여행').click(); await wait(1500);
    await lab('룸 설정').click(); await wait(1200);
    ok('혼자인 방장은 나가기 없음', !(await txt('룸 나가기').isVisible().catch(() => false)));
    ok('삭제는 있음', await txt('룸 삭제').isVisible());
    await back(); await back();
  });

  await step('한 룸에 올리기', async () => {
    await lab('사진 올리기').click(); await wait(500);
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), lab('앨범에서 고르기').click()]);
    await fc.setFiles(IMG); await wait(1500);
    await lab('제주 여행').click(); await wait(200);
    await txt('제주 여행에 올리기').click(); await wait(1800);
    ok('탭 +로 한 룸에 올리면 그 룸으로', page.url().includes('/room/r5'), page.url());
    await back();
  });

  await step('초대 링크', async () => {
    await lab('대학 동기').click(); await wait(1500);
    await lab('초대').click(); await wait(1200);
    await txt('초대 링크 보내기').click(); await wait(900);
    const n = await page.getByLabel('링크 폐기', { exact: true }).locator('visible=true').count();
    await page.getByLabel('링크 폐기', { exact: true }).locator('visible=true').last().click(); await wait(900);
    ok('폐기하면 목록에서 빠짐', (await page.getByLabel('링크 폐기', { exact: true }).locator('visible=true').count()) === n - 1);
    ok('폐기 뒤엔 새 링크 만들기', await txt('초대 링크 보내기').isVisible());
    await back();
  });

  await step('차단한 사람 댓글', async () => {
    await page.getByText('3시 50분, 아직 어제야').locator('visible=true').first().scrollIntoViewIfNeeded();
    await page.getByText('3시 50분, 아직 어제야').locator('visible=true').first().click(); await wait(1500);
    ok('차단 전 현우 댓글 보임', await txt('빨리 자').isVisible());
    await back();
    await page.getByText('이상한 사진').locator('visible=true').first().click(); await wait(1500);
    await lab('더 보기').click(); await wait(400);
    await txt('현우 차단').click().catch(async () => { await page.getByText(/차단/).locator('visible=true').first().click(); }); await wait(1500);
    await page.getByText('3시 50분, 아직 어제야').locator('visible=true').first().click().catch(() => {}); await wait(1500);
    ok('차단 뒤 현우 댓글 안 보임', !(await txt('빨리 자').isVisible().catch(() => false)), page.url());
  });

  await step('두 번 톡·반응 목록·댓글 삭제·토스트', async () => {
    // 앞 단계에서 현우를 차단했으므로 지민 사진으로 (지금은 /post/p13, 뒤로 = 대학 동기)
    await back();
    const before = await page.getByLabel('좋아요 취소', { exact: true }).count();
    await page.getByLabel('지민의 사진', { exact: true }).locator('visible=true').nth(1).dblclick(); await wait(900);
    ok('사진 두 번 톡 = 좋아요', (await page.getByLabel('좋아요 취소', { exact: true }).count()) === before + 1);
    ok('두 번 톡은 상세로 안 넘어감', page.url().includes('/room/r1'), page.url());
    await page.getByText('오늘 점심 🍱').locator('visible=true').first().click(); await wait(1500);
    await lab('반응한 사람 보기').click(); await wait(500);
    ok('반응한 사람 목록', await txt('반응').isVisible());
    await lab('닫기').click(); await wait(400);
    const n = await page.getByLabel('댓글 삭제', { exact: true }).count();
    await lab('댓글 삭제').click(); await wait(600);
    ok('내 댓글 삭제', (await page.getByLabel('댓글 삭제', { exact: true }).count()) === n - 1);
    ok('브라우저 기본 알림창 없음', dialogs.length === 0, JSON.stringify(dialogs));
  });

  await page.screenshot({ path: `${OUT}/flows_end.png` });
  console.log(log.join('\n'));
  console.log('DIALOGS', JSON.stringify([...dialogs, ...(await appDialogs())]));
  console.log('CONSOLE', JSON.stringify(errors));
  await b.close();
})();
