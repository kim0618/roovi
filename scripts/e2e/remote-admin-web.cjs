// 관리자 전용 웹(admin-web/) 화면 시험 (12/17). 진짜 Supabase(개발용) + Worker.
// 운영자 로그인은 시험 계정 A(운영자 명단에 있음)를 짧은 아이디 dev-a로. 일회용 계정 Y가 사진을 올리고 시험 계정 B가 신고한 뒤, 관리자 웹에서 사진 보기·정지·정지 풀기·사진 삭제·스위치·기록을 누른다.
// 정지된 동안 앱(8095) 첫 화면에 안내가 뜨는지도 본다. 끝나면 Y를 지우고 시험 룸을 지운다.
//   로컬: Worker 8787, 앱 8095(npm run web), 관리자 웹 8096(ADMIN_LOCAL=1 bash scripts/admin.sh --dry 뒤 dist-admin을 localhost로 띄움)
//   PW_CORE=<playwright-core> CHROME_PATH=<chrome> node scripts/e2e/remote-admin-web.cjs <정상 JPEG> [관리자 웹 주소] [Worker 주소]
const { readFileSync } = require('node:fs');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require(process.env.PW_CORE);

const rd = (f) => Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const root = __dirname + '/../../';
const env = rd(root + '.env'), dv = rd(root + 'worker/.dev.vars');
const SB = env.EXPO_PUBLIC_SUPABASE_URL, KEY = env.EXPO_PUBLIC_SUPABASE_KEY, SECRET = dv.SUPABASE_SECRET_KEY;
const IMG = readFileSync(process.argv[2]);
const ADMIN = process.argv[3] ?? 'http://localhost:8096';
const W = process.argv[4] ?? env.EXPO_PUBLIC_WORKER_URL;
const APP = 'http://localhost:8095';
// 실행마다 다른 사유(중간에 멈춘 실행이 남긴 신고와 섞이지 않게)
const REASON = `관리웹 시험 신고 ${Date.now().toString(36)}`;
const adminH = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };
const logins = env.EXPO_PUBLIC_DEV_LOGINS.split(',').map((s) => s.split(':'));

let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { c ? pass++ : fail++; console.log(c ? '통과' : '실패', name, c ? '' : extra); };

async function login(email, password) {
  const sb = createClient(SB, KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const w = (path, init = {}) => fetch(W + path, { ...init, headers: { Origin: APP, ...(init.headers ?? {}), Authorization: `Bearer ${data.session.access_token}` } });
  return { sb, id: data.user.id, session: data.session, w };
}

(async () => {
  // ---- 준비: Y가 올리고 B가 신고 ----
  const yEmail = 'dev-y@roovi.test', yPw = 'Tmp-' + Math.random().toString(36).slice(2) + 'Aa9';
  const cu = await fetch(`${SB}/auth/v1/admin/users`, { method: 'POST', headers: adminH, body: JSON.stringify({ email: yEmail, password: yPw, email_confirm: true }) });
  ok(cu.ok, '일회용 계정 Y 만들기', String(cu.status));
  const Y = await login(yEmail, yPw);
  await Y.sb.rpc('complete_signup', { p_name: 'Y시험', p_over14: true, p_agree: true });
  // 신고하는 사람: 시험 계정 C(B는 일반 계정 로그인 거부 시험에 씀, 신고는 하루 20건 한도)
  const B = await login(...(logins[2] ?? logins[1]));
  const room = (await Y.sb.rpc('create_room', { p_name: '관리웹 시험' })).data;
  const inv = (await Y.sb.rpc('create_invite', { p_room: room, p_hours: 1, p_max_uses: 2, p_include_today: true })).data[0].token;
  await B.sb.rpc('join_room', { p_token: inv });
  const r = await Y.sb.rpc('reserve_upload', { p_rooms: [room], p_message: '' });
  const up = await Y.w(`/upload?image=${r.data[0].image_id}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: IMG });
  ok(up.status === 200, 'Y 사진 올리기', String(up.status));
  const post = (await B.sb.from('posts').select('id').eq('room_id', room)).data[0].id;
  ok(!(await B.sb.rpc('report_post', { p_post: post, p_reason: REASON })).error, 'B가 신고');

  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('페이지 오류 ' + e.message));
  p.on('console', (m) => m.type() === 'error' && !/status of 400/.test(m.text()) && errs.push(m.text().slice(0, 160)));
  p.on('response', (x) => x.status() >= 400 && !(x.status() === 400 && x.url().includes('grant_type=password')) && errs.push(x.status() + ' ' + x.url().slice(0, 90)));
  p.on('dialog', (d) => d.accept());
  const body = async () => (await p.innerText('body')).replace(/\s+/g, ' ');
  const signIn = async (email, pw) => {
    await p.fill('input[placeholder=아이디]', email);
    await p.fill('input[type=password]', pw);
    await p.click('button[type=submit]');
    await p.waitForTimeout(3500);
  };

  try {
    // ---- 로그인 ----
    await p.goto(ADMIN); await p.waitForTimeout(1500);
    await signIn('dev-a', 'wrong-password-123');
    ok((await body()).includes('이메일이나 비밀번호가 맞지 않아요'), '틀린 비밀번호 거부');
    await signIn(...logins[1]);
    ok((await body()).includes('운영자 계정이 아니에요'), '일반 계정(B) 로그인 거부');
    await signIn('dev-a', logins[0][1]);
    const t0 = await body();
    ok(['처리할 신고', '오늘 활동한 사람', '오늘 올린 사진', '오늘 가입', '사진 저장량', '제한', '최근 조치'].every((x) => t0.includes(x)) && !t0.includes('정지된 사람'), '운영자 짧은 아이디로 로그인 뒤 현황 구역(신고는 따로)', t0.slice(0, 200));
    ok(/^신고\s*\d+$/.test((await p.locator('a.tab[href="#/reports"]').innerText()).trim()), '신고 탭에 처리할 건수', await p.locator('a.tab[href="#/reports"]').innerText());
    ok(/사진 저장량 [\d.]+%( 미만)? [\d.]+(MB|GB) \/ [\d.]+GB/.test(t0), '사용량(Worker 경유)', t0.slice(0, 300));
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-1.png', fullPage: true });

    // ---- 현황의 처리할 신고 카드 → 신고 탭 → 신고 상세 ----
    await p.locator('a.stat.link').click(); await p.waitForTimeout(3000);
    const rt = await body();
    ok(p.url().endsWith('#/reports') && ['처리할 신고', '처리한 신고', '정지된 사람'].every((x) => rt.includes(x)), '신고 탭 구역', rt.slice(0, 200));
    const rrow = p.locator('a.rrow', { hasText: REASON });
    ok((await rrow.count()) === 1, '처리할 신고 줄');
    await rrow.click(); await p.waitForTimeout(3000);
    const rd = await body();
    ok(p.url().includes('#/r/') && rd.includes(REASON) && rd.includes('신고한 사람') && rd.includes('올린 사람') && rd.includes('받은 신고'), '신고 상세 열림', rd.slice(0, 300));
    await p.waitForTimeout(1500);
    ok((await p.locator('.viewer img').evaluate((i) => i.naturalWidth)) > 0 && (await p.locator('.viewer').boundingBox()).height > 500, '신고 상세에 들어가면 사진이 바로 큰 화면으로');
    ok((await p.locator('.thumb img').count()) >= 1 && (await p.locator('.thumb .mark').count()) >= 1, '신고된 사람 최근 사진(신고된 것 표시)');
    await p.locator('.thumb').first().click(); await p.waitForTimeout(800);
    ok((await p.locator('.viewer .cap').count()) === 1, '최근 사진 누르면 큰 화면에');
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-report.png', fullPage: false });

    // ---- 정지 ----
    await p.getByRole('button', { name: 'Y시험님 이용 정지' }).click(); await p.waitForTimeout(3500);
    ok((await body()).includes('정지됨') && (await p.getByRole('button', { name: 'Y시험님 이용 정지' }).count()) === 0, '신고 상세에 정지 표시');
    await p.click('a.tab[href="#/reports"]'); await p.waitForTimeout(3500);
    const t1 = await body();
    ok(/정지된 사람 \d+ .*Y시험/.test(t1), '정지된 사람 목록에 Y', t1.slice(t1.indexOf('정지된 사람'), t1.indexOf('정지된 사람') + 80));
    ok((await p.locator('a.rrow', { hasText: REASON }).innerText()).includes('정지됨'), '신고 줄에 정지 표시');
    ok((await Y.sb.rpc('get_me')).data?.suspended === true, '서버: Y 정지됨');
    ok(!!(await Y.sb.rpc('create_room', { p_name: 'x' })).error, '정지된 Y 룸 만들기 거부');

    // 정지된 Y로 앱을 열면 첫 화면에 안내
    const a = await b.newPage({ viewport: { width: 390, height: 844 } });
    await a.goto(APP + '/x404');
    await a.evaluate(([k, v]) => localStorage.setItem(k, v), [`sb-${new URL(SB).hostname.split('.')[0]}-auth-token`, JSON.stringify(Y.session)]);
    await a.goto(APP + '/rooms'); await a.waitForTimeout(5000);
    const at = (await a.innerText('body')).replace(/\s+/g, ' ');
    ok(a.url() === APP + '/' && at.includes('이용이 제한된 계정이에요'), '정지된 사람: 앱 첫 화면 안내', a.url() + ' ' + at.slice(0, 120));
    await a.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-app-suspended.png' });
    await a.close();

    // ---- 정지 풀기 ----
    await p.locator('.list > div', { hasText: 'Y시험' }).getByText('정지 풀기').click(); await p.waitForTimeout(3500);
    ok((await p.getByRole('button', { name: '정지 풀기' }).count()) === 0, '정지 풀기 뒤 목록에서 빠짐');
    ok((await Y.sb.rpc('get_me')).data?.suspended === false, '서버: Y 정지 풀림');

    // ---- 회원 목록·상세 ----
    await p.getByRole('link', { name: '회원', exact: true }).click(); await p.waitForTimeout(3000);
    ok(/^\d+$/.test(await p.locator('h2.title .count').innerText()) && (await p.locator('a.member').count()) >= 1, '회원 목록');
    const total = Number(await p.locator('h2.title .count').innerText());
    const firstNames = await p.locator('a.member b').allInnerTexts();
    ok(firstNames.length === Math.min(15, total), '회원 한 쪽에 15명까지', `${firstNames.length}/${total}`);
    if (total > 15) {
      await p.locator('.pager .pg', { hasText: '2' }).click(); await p.waitForTimeout(2500);
      const second = await p.locator('a.member b').allInnerTexts();
      ok(second.length === Math.min(15, total - 15) && (await p.locator('.pager').innerText()).includes(`16–`), '쪽 번호로 다음 쪽', (await p.locator('.pager').innerText()));
      await p.locator('.pager .pg', { hasText: '1' }).first().click(); await p.waitForTimeout(2000);
    }
    await p.fill('input[type=search]', 'Y시험'); await p.waitForTimeout(2500);
    const rows = p.locator('a.member');
    ok((await rows.count()) === 1 && (await rows.first().locator('.hot').innerText()) === '1', '이름으로 찾기', await rows.first().innerText().catch(() => ''));
    await rows.first().click(); await p.waitForTimeout(3000);
    const d = await body();
    ok(d.includes('관리웹 시험') && !d.includes('방장') && d.includes('받은 신고 1 ') && d.includes('처리 전') && d.includes('이용 정지') && d.includes('정지 풀기'), '회원 상세: 룸(정지 때 방장 넘어감)·신고·조치', d.slice(0, 400));
    ok((await p.locator('.day.on').count()) === 1 && (await p.locator('.day').count()) === 14, '회원 상세: 최근 14일 중 오늘 올림');
    ok((await p.locator('.mini', { hasText: '올린 사진' }).locator('b').innerText()) === '1' && !d.includes('마지막 활동없음'), '회원 상세: 7일 활동 횟수·마지막 활동', d.slice(0, 300));
    ok(!/관리웹 시험 신고.*사진 보기|<img/.test(await p.innerHTML('main')), '회원 상세에 사진 없음');
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-member.png', fullPage: true });
    await p.getByRole('button', { name: '이용 정지' }).click(); await p.waitForTimeout(3500);
    ok((await Y.sb.rpc('get_me')).data?.suspended === true, '회원 상세에서 정지');
    await p.getByRole('button', { name: '정지 풀기' }).click(); await p.waitForTimeout(3500);
    ok((await Y.sb.rpc('get_me')).data?.suspended === false, '회원 상세에서 정지 풀기');
    await p.click('a[href="#/members"]'); await p.waitForTimeout(2500);
    await p.getByRole('button', { name: '신고 많은 순' }).click(); await p.waitForTimeout(2500);
    ok((await p.locator('a.member').count()) >= 1, '신고 많은 순 정렬');
    await p.getByRole('button', { name: '최근 활동' }).click(); await p.waitForTimeout(2500);
    ok(/방금|분 전/.test(await p.locator('a.member').first().innerText()), '최근 활동순 정렬', await p.locator('a.member').first().innerText());
    await p.getByRole('link', { name: '통계', exact: true }).click(); await p.waitForTimeout(3500);
    const st = await body();
    ok(st.includes('다시 오는 비율') && st.includes('룸 크기별') && (await p.locator('.vbars').count()) >= 2 && /사진 올림\s*[1-9]\d*명/.test(st), '통계 탭: 날짜별·시각·기능 사용', st.slice(0, 400));
    ok(!st.includes('Y시험') && !st.includes('관리웹 시험'), '통계에 이름·룸 이름 없음');
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-stats.png', fullPage: true });

    // ---- 룸 (베타 동안 관리자 사진 보기) ----
    await p.click('a.tab[href="#/rooms"]'); await p.waitForTimeout(3000);
    const roomRow = p.locator('a.trow.rlist', { hasText: '관리웹 시험' });
    ok((await roomRow.count()) === 1 && /2명/.test(await roomRow.innerText()), '룸 탭에 시험 룸(인원)', await roomRow.first().innerText().catch(() => ''));
    await roomRow.click(); await p.waitForTimeout(5000);
    ok((await p.locator('.viewer img').count()) === 1 && (await p.locator('.viewer img').evaluate((i) => i.naturalWidth)) > 0, '룸 들어가면 사진이 바로 큰 화면에');
    ok((await p.locator('.thumb img').count()) >= 1 && (await p.locator('.thumb .mark').count()) >= 1, '룸 사진 목록(신고됨 표시)');
    ok((await p.locator('.rside a.name', { hasText: 'Y시험' }).count()) === 1, '룸 멤버에서 회원 상세로');
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-members.png', fullPage: true });
    await p.click('a.tab[href="#/reports"]'); await p.waitForTimeout(3500);

    // ---- 사진 삭제 (신고 상세에서) → 처리한 신고로 ----
    await p.locator('a.rrow', { hasText: REASON }).click(); await p.waitForTimeout(3000);
    await p.getByRole('button', { name: '사진 삭제' }).click(); await p.waitForTimeout(3500);
    await p.click('a.tab[href="#/reports"]'); await p.waitForTimeout(3500);
    const doneRow = p.locator('a.rrow', { hasText: REASON });
    ok((await doneRow.count()) === 1 && (await doneRow.innerText()).includes('사진 삭제'), '처리한 신고는 "처리한 신고"로 옮겨짐', await doneRow.first().innerText().catch(() => ''));
    await p.getByRole('link', { name: '현황', exact: true }).click(); await p.waitForTimeout(3500);
    ok(((await Y.sb.from('posts').select('id').eq('id', post)).data ?? []).length === 0, '지운 사진은 올린 사람도 못 봄');

    // ---- 스위치 ----
    const sw = p.getByLabel('업로드 전체 중지');
    await sw.check(); await p.waitForTimeout(2500);
    ok((await Y.sb.rpc('get_upload_state')).data?.blocked === true || !!(await Y.sb.rpc('reserve_upload', { p_rooms: [room], p_message: '' })).error, '업로드 중지 켬 → 서버 막힘');
    await sw.uncheck(); await p.waitForTimeout(2500);
    const bw = p.getByLabel('관리자 사진 보기(베타)');
    ok(await bw.isChecked(), '관리자 사진 보기 기본 켬');
    await bw.uncheck(); await p.waitForTimeout(2500);
    await p.click('a.tab[href="#/rooms"]'); await p.waitForTimeout(3000);
    ok((await body()).includes('관리자 사진 보기가 꺼져 있어요'), '끄면 룸 사진 막힘');
    // 끈 상태에서 막힌 요청(400 browse_off)은 일부러 낸 것
    for (let i = errs.length - 1; i >= 0; i--) if (/^400 .*rpc\/admin_rooms/.test(errs[i])) errs.splice(i, 1);
    await p.getByRole('link', { name: '현황', exact: true }).click(); await p.waitForTimeout(3500);
    await p.getByLabel('관리자 사진 보기(베타)').check(); await p.waitForTimeout(2500);

    // ---- 기록·새로 고침·로그아웃 ----
    await p.reload(); await p.waitForTimeout(4000);
    await p.getByRole('button', { name: /더 보기/ }).click().catch(() => {});
    const t2 = await body();
    const logPart = t2.slice(t2.indexOf('최근 조치'));
    ok(['업로드 중지 끔', '업로드 중지 켬', '신고 사진 삭제', '정지 풀기 · Y시험', '이용 정지 · Y시험'].every((x) => logPart.includes(x)) && !/열람/.test(logPart), '새로 고침해도 로그인 유지 + 조치 기록(열람 기록 없음)', logPart.slice(0, 300));
    ok(!(await p.getByLabel('업로드 전체 중지').isChecked()), '스위치 꺼진 상태로 다시 그려짐');
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-2.png', fullPage: true });
    await p.getByText('로그아웃').click(); await p.waitForTimeout(1500);
    ok(await p.locator('input[type=password]').isVisible(), '로그아웃 뒤 로그인 화면');
  } catch (e) {
    ok(false, '시험 중단', e.message.slice(0, 300));
    await p.screenshot({ path: '/tmp/claude-1000/s/248835117845/scratchpad/admin-web-err.png', fullPage: true });
  }
  ok(errs.length === 0, '브라우저 오류 0', JSON.stringify(errs.slice(0, 6)));
  await b.close();

  // ---- 정리 ----
  await Y.sb.rpc('admin_set_switch', { p_name: 'upload_blocked', p_on: false }); // Y는 운영자가 아니라 실패해도 됨(위에서 껐다)
  const del = await Y.w('/account', { method: 'DELETE' });
  ok(del.status === 204, 'Y 계정 삭제', String(del.status));
  const dr = await B.sb.rpc('delete_room', { p_room: room });
  ok(!dr.error, '시험 룸 지우기(B가 넘겨받음)', dr.error?.message ?? '');
  console.log(`\n${pass}개 통과, ${fail}개 실패`);
  process.exit(fail ? 1 : 0);
})();
