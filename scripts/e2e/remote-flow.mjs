// 진짜 Supabase(개발용) + 로컬 Worker 두 사람 흐름 시험. 시험 룸을 만들고 끝에 지운다. 비밀 값은 출력하지 않는다.
// 사용: cd worker && npx wrangler dev (따로 켜 둠) → node scripts/e2e/remote-flow.mjs <정상 JPEG> <GPS 들어간 JPEG>
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(readFileSync(new URL('../../.env', import.meta.url), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SB_URL = env.EXPO_PUBLIC_SUPABASE_URL, KEY = env.EXPO_PUBLIC_SUPABASE_KEY, W = process.env.WORKER_URL ?? env.EXPO_PUBLIC_WORKER_URL;
const logins = env.EXPO_PUBLIC_DEV_LOGINS.split(',').map((s) => s.split(':'));
const ORIGIN = 'http://localhost:8095';

let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) pass++; else fail++; console.log(c ? '통과' : '실패', name, extra); };

async function user(i, name) {
  const sb = createClient(SB_URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email: logins[i][0], password: logins[i][1] });
  if (error) throw error;
  const me = await sb.rpc('get_me');
  if (!me.data) {
    const r = await sb.rpc('complete_signup', { p_name: name, p_over14: true, p_agree: true });
    if (r.error) throw r.error;
  }
  const token = data.session.access_token;
  const w = (path, init = {}) => fetch(W + path, { ...init, headers: { Origin: ORIGIN, ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  return { sb, id: data.user.id, w, token };
}

const A = await user(0, '에이'), B = await user(1, '비'), C = await user(2, '씨');
const meA = await A.sb.rpc('get_me');
ok(meA.data && !meA.error, 'get_me 모양', JSON.stringify(meA.data)?.slice(0, 120));

const room = await A.sb.rpc('create_room', { p_name: '시험 룸 ' + Date.now() % 10000 });
ok(typeof room.data === 'string', 'create_room 결과가 id 문자열', room.error?.message ?? '');
const inv = await A.sb.rpc('create_invite', { p_room: room.data, p_hours: 24, p_max_uses: 3, p_include_today: true });
ok(Array.isArray(inv.data) && inv.data[0]?.token, 'create_invite 결과가 배열(setof)', inv.error?.message ?? JSON.stringify(inv.data)?.slice(0, 80));
const join = await B.sb.rpc('join_room', { p_token: inv.data[0].token });
ok(!join.error, 'B 초대로 참여', join.error?.message ?? '');

const st = await A.sb.rpc('get_upload_state');
ok(st.data && 'used' in (Array.isArray(st.data) ? st.data[0] : st.data), 'get_upload_state 모양', JSON.stringify(st.data));

async function upload(u, file, msg) {
  const r = await u.sb.rpc('reserve_upload', { p_rooms: [room.data], p_message: msg });
  if (r.error) return { status: 0, body: r.error.message };
  const id = r.data[0].image_id;
  const res = await u.w(`/upload?image=${id}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: readFileSync(file) });
  return { status: res.status, body: await res.text(), id };
}
const up = await upload(A, process.argv[2], '첫 사진');
ok(up.status === 200, 'A 사진 올리기(Worker, JWT 검증 포함)', `${up.status} ${up.body.slice(0, 120)}`);
const gps = await upload(A, process.argv[3], '위치 있음');
ok(gps.status && gps.status >= 400, '위치 정보 사진 거부', `${gps.status} ${gps.body?.slice(0, 80)}`);

const postsB = await B.sb.from('posts').select('id,message,author_id').eq('room_id', room.data);
ok(postsB.data?.length === 1, 'B가 룸 게시물 1개 봄', JSON.stringify(postsB.data?.map((p) => p.message)) + (postsB.error?.message ?? ''));
const postId = postsB.data?.[0]?.id;
const postsC = await C.sb.from('posts').select('id').eq('room_id', room.data);
ok(postsC.data?.length === 0, 'C(남)는 게시물 못 봄');

const sB = await (await B.w('/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ posts: [postId] }) })).json();
const img = await fetch(sB.urls?.[postId] ?? 'http://x');
const ct = img.headers.get('content-type');
ok(img.status === 200 && ct?.startsWith('image/'), 'B 서명 주소로 사진 받기', `${img.status} ${ct} ${(await img.arrayBuffer()).byteLength}B`);

const sC = await (await C.w('/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ posts: [postId] }) })).json();
const imgC = await fetch(sC.urls?.[postId] ?? 'http://x');
ok(imgC.status >= 400, 'C는 서명받아도 사진 못 받음', String(imgC.status));
const forged = (sB.urls?.[postId] ?? '').replace(`u=${B.id}`, `u=${C.id}`);
ok((await fetch(forged)).status >= 400, '주소의 보는 사람 바꿔치기 거부');

const pick = await B.sb.from('story_picks').upsert({ room_id: room.data, record_date: (await B.sb.from('posts').select('record_date').eq('id', postId)).data[0].record_date, author_id: A.id, post_id: postId }, { onConflict: 'user_id,room_id,record_date,author_id' });
ok(!pick.error, 'B STORY 대표 사진 고르기(upsert)', pick.error?.message ?? '');
const pick2 = await B.sb.from('story_picks').upsert({ room_id: room.data, record_date: (await B.sb.from('posts').select('record_date').eq('id', postId)).data[0].record_date, author_id: A.id, post_id: postId }, { onConflict: 'user_id,room_id,record_date,author_id' });
ok(!pick2.error, '같은 칸 다시 고르기(upsert 갱신 경로)', pick2.error?.message ?? '');

const noAuth = await fetch(W + '/sign', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: '{"posts":[]}' });
ok(noAuth.status === 401, '토큰 없이 Worker 거부', String(noAuth.status));
const badOrigin = await fetch(W + '/sign', { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: `Bearer ${B.token}` } });
ok(badOrigin.status === 403, '허용 안 된 Origin 거부', String(badOrigin.status));

const usage = await C.w('/admin/usage');
ok(usage.status === 403, '관리자 아닌 사람 /admin/usage 거부', String(usage.status));

// 정리: 룸 지우기
const del = await A.sb.rpc('delete_room', { p_room: room.data });
ok(!del.error, '룸 지우기', del.error?.message ?? '');
console.log(`\n${pass} 통과 / ${fail} 실패`);
