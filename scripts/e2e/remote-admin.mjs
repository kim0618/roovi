// 진짜 Supabase(개발용) + 로컬 Worker: 신고·관리자 열람/처리, 사용량, 자동 차단, 사진 내려받기(CORS), 계정 삭제.
// 사용: Worker 두 개를 켜 둔다(같은 .dev.vars)
//   cd worker && npx wrangler@4 dev --port 8787 --ip 127.0.0.1
//   cd worker && npx wrangler@4 dev --port 8788 --ip 127.0.0.1 --inspector-port 9230 --var R2_LIMIT_BYTES:200000   (자동 차단 시험용)
//   DB_TOOLS=~/tools/roovi-db node scripts/e2e/remote-admin.mjs <정상 JPEG>
// 시험 계정 A를 관리자로 지정한다(개발용 프로젝트에서만). 일회용 계정 dev-x@roovi.test를 만들어 지운다.
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url);
const readEnv = (p) => Object.fromEntries(readFileSync(new URL(p, root), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const env = readEnv('.env');
const SECRET = readEnv('worker/.dev.vars').SUPABASE_SECRET_KEY;
const SB_URL = env.EXPO_PUBLIC_SUPABASE_URL, KEY = env.EXPO_PUBLIC_SUPABASE_KEY, W = env.EXPO_PUBLIC_WORKER_URL;
const W2 = W.replace(':8787', ':8788');
const ORIGIN = 'http://localhost:8095';
const logins = env.EXPO_PUBLIC_DEV_LOGINS.split(',').map((s) => s.split(':'));
const IMG = readFileSync(process.argv[2]);

const pg = createRequire(join(process.env.DB_TOOLS, 'package.json'))('pg');
const db = new pg.Client({ connectionString: readEnv('supabase/.env.db.local').SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
const admin = { apikey: SECRET, 'Content-Type': 'application/json' };

let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) pass++; else fail++; console.log(c ? '통과' : '실패', name, extra); };

async function login(email, password, name) {
  const sb = createClient(SB_URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  if (!(await sb.rpc('get_me')).data) {
    const r = await sb.rpc('complete_signup', { p_name: name, p_over14: true, p_agree: true });
    if (r.error) throw r.error;
  }
  const token = data.session.access_token;
  const w = (path, init = {}, base = W) => fetch(base + path, { ...init, headers: { Origin: ORIGIN, ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  return { sb, id: data.user.id, w };
}
const A = await login(...logins[0], '에이'), B = await login(...logins[1], '비'), C = await login(...logins[2], '씨');
await db.query('insert into private.admins (user_id) values ($1) on conflict do nothing', [A.id]);
const offAll = async () => {
  for (const n of ['upload_blocked', 'signup_limited']) {
    const r = await A.sb.rpc('admin_set_switch', { p_name: n, p_on: false });
    if (r.error) return r.error.message;
  }
  return '';
};
const off0 = await offAll();
ok(!off0, '시작 전 관리자가 스위치 끔(admin_set_switch)', off0);

const room = (await A.sb.rpc('create_room', { p_name: '관리 시험' })).data;
const inv = (await A.sb.rpc('create_invite', { p_room: room, p_hours: 24, p_max_uses: 5, p_include_today: true })).data[0].token;
await B.sb.rpc('join_room', { p_token: inv });

async function upload(u, base = W) {
  const r = await u.sb.rpc('reserve_upload', { p_rooms: [room], p_message: '' });
  if (r.error) return { status: 0, body: r.error.message };
  const res = await u.w(`/upload?image=${r.data[0].image_id}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: IMG }, base);
  return { status: res.status, body: await res.text() };
}

// ---- 사진 내려받기(앱의 하루치 ZIP·STORY 저장은 브라우저 fetch(mode: cors)) ----
ok((await upload(A)).status === 200, 'A 사진 올리기');
const post = (await B.sb.from('posts').select('id').eq('room_id', room)).data[0].id;
const s = await (await B.w('/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ posts: [post] }) })).json();
const got = await fetch(s.urls[post], { headers: { Origin: ORIGIN } });
ok(got.status === 200 && got.headers.get('access-control-allow-origin') === ORIGIN, '사진 받기에 CORS 머리글(저장용 fetch 가능)', `${got.status} ${got.headers.get('access-control-allow-origin')}`);

// ---- 신고 → 관리자 ----
const rep = await B.sb.rpc('report_post', { p_post: post, p_reason: '시험 신고' });
ok(!rep.error, 'B가 A 사진 신고', rep.error?.message ?? '');
const ov = await A.sb.rpc('admin_overview');
const report = ov.data?.reports?.find((r) => r.post_id === post);
ok(!!report, 'admin_overview에 신고가 보임(관리자 A)', ov.error?.message ?? `신고 ${ov.data?.reports?.length}건`);
ok((await C.sb.rpc('admin_overview')).error?.code === '42501', '관리자 아닌 C는 admin_overview 거부');
const ri = await A.w('/admin/report-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: report?.id }) });
ok(ri.status === 200 && ri.headers.get('content-type')?.startsWith('image/'), '관리자 신고 사진 열람', `${ri.status} ${(await ri.arrayBuffer()).byteLength}B`);
const riC = await C.w('/admin/report-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: report?.id }) });
ok(riC.status === 403, '관리자 아닌 C 신고 사진 거부', String(riC.status));
const log = await db.query("select count(*)::int n from private.admin_log where action = 'view_reported_image' and target = $1", [report?.id]);
ok(log.rows[0].n === 0, '열람 기록은 남기지 않음(12/18 결정)', `${log.rows[0].n}건`);
const us = await A.w('/admin/usage');
const usj = await us.json();
ok(us.status === 200 && usj.r2Bytes > 0, '관리자 사용량', JSON.stringify(usj));
const res = await A.sb.rpc('admin_resolve_report', { p_report: report?.id, p_action: 'remove' });
ok(!res.error, '신고 처리(내리기)', res.error?.message ?? '');
const gone = await A.sb.from('posts').select('id').eq('id', post);
ok(gone.data?.length === 0, '내린 사진은 작성자에게도 안 보임', JSON.stringify(gone.data));
const gone2 = await fetch(s.urls[post]);
ok(gone2.status === 404, '내린 사진의 기존 서명 주소도 404', String(gone2.status));

// ---- 자동 차단(한도 200KB인 두 번째 Worker) ----
const t2 = await upload(A, W2);
ok(t2.status === 503 && t2.body.includes('upload_blocked'), '90% 넘으면 올리기 막음(Worker)', `${t2.status} ${t2.body}`);
const sw = await db.query('select upload_blocked from private.settings');
ok(sw.rows[0].upload_blocked === true, '차단 스위치가 DB에 켜짐');
const st = (await B.sb.rpc('get_upload_state')).data;
ok(st?.blocked === true, '앱에 막힘 상태가 보임(get_upload_state)', JSON.stringify(st));
const res2 = await B.sb.rpc('reserve_upload', { p_rooms: [room], p_message: '' });
ok(!!res2.error, '막힌 동안 자리 잡기(reserve_upload)도 거부', res2.error?.message ?? '');
// 이름으로 부르는 explorer 경로는 같은 이름의 8787로 간다. 8788 자체 주소로 부르고, waitUntil이라 끝날 때까지 기다린다
const sched = await fetch('http://127.0.0.1:8788/cdn-cgi/local/scheduled');
let sw2;
for (let i = 0; i < 20; i++) {
  sw2 = await db.query('select upload_blocked, signup_limited from private.settings');
  if (sw2.rows[0].signup_limited) break;
  await new Promise((r) => setTimeout(r, 500));
}
ok(sched.ok && sw2.rows[0].signup_limited === true, '정기 정리가 80% 넘어 새 가입·초대 제한 켬', `${sched.status} ${JSON.stringify(sw2.rows[0])}`);
const autoLog = await db.query("select count(*)::int n from private.admin_log where action like 'auto_switch:%'");
ok(autoLog.rows[0].n >= 2, '자동 조치 기록', `${autoLog.rows[0].n}건`);
const off1 = await offAll();
const sw3 = await db.query('select upload_blocked, signup_limited from private.settings');
ok(!sw3.rows[0].upload_blocked && !sw3.rows[0].signup_limited, '관리자가 스위치 끔', off1 || JSON.stringify(sw3.rows[0]));

// ---- 계정 삭제 ----
const email = 'dev-x@roovi.test', pw = 'Tmp-' + Math.random().toString(36).slice(2) + 'Aa9';
const cu = await fetch(`${SB_URL}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password: pw, email_confirm: true }) });
ok(cu.ok, '일회용 계정 만들기', String(cu.status));
const X = await login(email, pw, '엑스');
await X.sb.rpc('join_room', { p_token: inv });
ok((await upload(X)).status === 200, 'X 사진 올리기');
const del = await X.w('/account', { method: 'DELETE' });
ok(del.status === 204, 'X 계정 삭제(Worker)', String(del.status));
const au = await fetch(`${SB_URL}/auth/v1/admin/users/${X.id}`, { headers: admin });
ok(au.status === 404, '로그인 계정도 지워짐', String(au.status));
const left = await db.query('select (select count(*) from public.profiles where id = $1)::int p, (select count(*) from public.posts where author_id = $1)::int x, (select count(*) from private.account_tombstones where user_id = $1)::int t', [X.id]);
ok(left.rows[0].p === 0 && left.rows[0].x === 0 && left.rows[0].t === 1, '프로필·게시물 없음, 묘비 남음', JSON.stringify(left.rows[0]));
const again = await X.sb.rpc('get_me');
ok(!again.data, '지운 계정의 남은 토큰으로 내 정보 없음', JSON.stringify(again.data ?? again.error?.message));
const again2 = await X.sb.rpc('complete_signup', { p_name: '다시', p_over14: true, p_agree: true });
ok(!!again2.error, '같은 토큰으로 다시 가입 거부', again2.error?.message ?? '가입됨');

// 정리
await A.sb.rpc('delete_room', { p_room: room });
await db.end();
console.log(`\n${pass} 통과 / ${fail} 실패`);
