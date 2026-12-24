// ※ 12/24부터 쓰지 않음: 시험은 T 계정 5개로만(docs/07-handoff.md 5절). 운영과 같은 DB라 돌리면 샘플 15명이 다시 생긴다
// 개발 DB에 샘플 데이터 채우기 (관리자 웹 화면 확인용, 12/18)
// 샘플 계정 15명(sample-01~15@roovi.test)이 진짜 흐름으로 가입 → 룸 → 사진 올리기(assets/intro) → 반응·댓글·룸 열기·신고.
// 지난 14일 가입일·활동 횟수는 지나간 일이라 DB에 직접 적는다(오늘 것은 건드리지 않음).
// 지우기: node scripts/dev/clear-sample.mjs
// 사용: DB_TOOLS=~/tools/roovi-db node scripts/dev/seed-sample.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const req = createRequire(join(root, 'package.json'));
const { createClient } = req('@supabase/supabase-js');
const pg = createRequire(join(process.env.DB_TOOLS ?? '', 'package.json'))('pg');
const rd = (f) => Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const env = rd(join(root, '.env')), dv = rd(join(root, 'worker/.dev.vars'));
const SB = env.EXPO_PUBLIC_SUPABASE_URL, KEY = env.EXPO_PUBLIC_SUPABASE_KEY, SECRET = dv.SUPABASE_SECRET_KEY, W = env.EXPO_PUBLIC_WORKER_URL;
const dbUrl = readFileSync(join(root, 'supabase/.env.db.local'), 'utf8').match(/^SUPABASE_DB_URL=(.+)$/m)[1].trim();
const adminH = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

// 같은 결과가 나오게 고정 난수
let seed = 20261218;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rand() * a.length)];

// 이름, 활동 정도(heavy 자주 / mid 보통 / light 가끔 / gone 처음 며칠만), 가입 며칠 전
const PEOPLE = [
  ['민지', 'heavy', 13], ['서준', 'heavy', 13], ['하은', 'mid', 12], ['도윤', 'mid', 11], ['지아', 'heavy', 10],
  ['시우', 'light', 10], ['수아', 'mid', 9], ['예준', 'gone', 9], ['지호', 'heavy', 8], ['유나', 'mid', 7],
  ['은우', 'light', 6], ['서연', 'gone', 5], ['하준', 'mid', 4], ['채원', 'light', 2], ['지민', 'gone', 1],
];
// 룸: 이름, 방장 번호, 멤버 번호들
const ROOMS = [
  ['대학 동기', 0, [1, 2, 3, 4, 5, 6, 7]],
  ['우리 가족', 8, [9, 10, 0]],
  ['주말 러닝', 3, [4, 11, 12, 1]],
  ['둘만의 방', 1, [2]],
  ['혼자 기록', 13, []],
];
const PHOTOS = ['alley', 'beach', 'birthday', 'cafe', 'dinner', 'hangang', 'rain', 'snow', 'subway', 'walk'];
const MSGS = ['', '', '', '오늘 날씨 최고', '퇴근길', '이거 먹었어', '산책 중', '', '주말!', '비 온다', ''];
const COMMENTS = ['좋다', 'ㅋㅋㅋ', '어디야?', '맛있겠다', '부럽다', '나도 갈래', '사진 잘 나왔네'];
const EMOJI = ['❤️', '😂', '😮', '👍', '🎉'];

const log = (...a) => console.log(...a);

async function makeUser(i) {
  const email = `sample-${String(i + 1).padStart(2, '0')}@roovi.test`;
  const password = 'S-' + randomBytes(12).toString('base64url');
  let res = await fetch(`${SB}/auth/v1/admin/users`, { method: 'POST', headers: adminH, body: JSON.stringify({ email, password, email_confirm: true }) });
  if (!res.ok) throw new Error(`${email} 만들기 실패 ${res.status} (이미 있으면 clear-sample 먼저)`);
  const sb = createClient(SB, KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const e = (await sb.rpc('complete_signup', { p_name: PEOPLE[i][0], p_over14: true, p_agree: true })).error;
  if (e) throw e;
  return { sb, id: data.user.id, name: PEOPLE[i][0], kind: PEOPLE[i][1], ago: PEOPLE[i][2], token: data.session.access_token };
}

async function upload(u, rooms, file, msg) {
  const r = await u.sb.rpc('reserve_upload', { p_rooms: rooms, p_message: msg });
  if (r.error) return log('  올리기 예약 실패', u.name, r.error.message);
  const res = await fetch(`${W}/upload?image=${r.data[0].image_id}`, {
    method: 'POST',
    headers: { Origin: 'http://localhost:8095', 'Content-Type': 'image/jpeg', Authorization: `Bearer ${u.token}` },
    body: readFileSync(join(root, `assets/intro/${file}.jpg`)),
  });
  if (res.status !== 200) log('  올리기 실패', u.name, res.status);
}

const users = [];
for (let i = 0; i < PEOPLE.length; i++) users.push(await makeUser(i));
log('가입', users.length, '명');

// 룸 만들고 초대
const rooms = [];
for (const [name, owner, members] of ROOMS) {
  const o = users[owner];
  const room = (await o.sb.rpc('create_room', { p_name: name })).data;
  for (let k = 0; k < members.length; k += 9) {
    const inv = (await o.sb.rpc('create_invite', { p_room: room, p_hours: 1, p_max_uses: 9, p_include_today: true })).data[0].token;
    for (const m of members.slice(k, k + 9)) {
      const j = await users[m].sb.rpc('join_room', { p_token: inv });
      if (j.error) log('  참여 실패', users[m].name, name, j.error.message);
    }
  }
  rooms.push({ id: room, name, people: [owner, ...members] });
}
log('룸', rooms.length, '개');

// 사진: 활동 정도에 따라 장수
const PER = { heavy: 4, mid: 2, light: 1, gone: 0 };
for (const u of users) {
  const mine = rooms.filter((r) => r.people.includes(users.indexOf(u)));
  for (let n = 0; n < PER[u.kind] && mine.length; n++) {
    const r = pick(mine);
    // 가끔 두 룸에 한 번에
    const targets = mine.length > 1 && rand() < 0.2 ? [r.id, pick(mine.filter((x) => x !== r)).id] : [r.id];
    await upload(u, targets, pick(PHOTOS), pick(MSGS));
  }
}
log('사진 올림');

// 룸 열기·반응·댓글
for (const u of users) {
  if (u.kind === 'gone') continue;
  const mine = rooms.filter((r) => r.people.includes(users.indexOf(u)));
  for (const r of mine) {
    await u.sb.rpc('mark_room_seen', { p_room: r.id });
    const posts = (await u.sb.from('posts').select('id, author_id').eq('room_id', r.id)).data ?? [];
    for (const p of posts) {
      if (p.author_id === u.id) continue;
      if (rand() < (u.kind === 'heavy' ? 0.7 : u.kind === 'mid' ? 0.4 : 0.1)) await u.sb.from('reactions').insert({ post_id: p.id, emoji: pick(EMOJI) });
      if (rand() < (u.kind === 'heavy' ? 0.3 : 0.1)) await u.sb.from('comments').insert({ post_id: p.id, body: pick(COMMENTS) });
    }
    if (u.kind === 'heavy' && rand() < 0.5) {
      const today = new Date(Date.now() + 9 * 3600e3 - 4 * 3600e3).toISOString().slice(0, 10);
      await u.sb.from('story_saves').insert({ room_id: r.id, record_date: today });
    }
  }
}
log('반응·댓글');

// 신고: 같은 사진에 두 명, 다른 사진에 한 명
const big = rooms[0];
const bigPosts = (await users[4].sb.from('posts').select('id, author_id').eq('room_id', big.id)).data ?? [];
const byOther = (who) => bigPosts.find((p) => p.author_id !== users[who].id && p.author_id !== users[4].id);
const target1 = bigPosts.find((p) => p.author_id === users[1].id) ?? byOther(2);
if (target1) {
  for (const [who, reason] of [[2, '불쾌한 사진이에요'], [5, '부적절해요']]) {
    const e = (await users[who].sb.rpc('report_post', { p_post: target1.id, p_reason: reason })).error;
    if (e) log('  신고 실패', e.message);
  }
}
const runPosts = (await users[4].sb.from('posts').select('id, author_id').eq('room_id', rooms[2].id)).data ?? [];
const target2 = runPosts.find((p) => p.author_id !== users[4].id && p.author_id !== users[12].id);
if (target2) {
  const e = (await users[12].sb.rpc('report_post', { p_post: target2.id, p_reason: '광고 같아요' })).error;
  if (e) log('  신고 실패', e.message);
}
log('신고');

// 지난 14일: 가입일, 날짜별 활동 횟수, 올린 시각을 흩어 놓기 (DB 직접)
const ROOM_DATES_SQL = `
  with r as (
    select r.id, r.owner_id, p.terms_agreed_at + interval '2 hours' made
    from public.rooms r join public.profiles p on p.id = r.owner_id where r.owner_id = any($1)),
  u1 as (update public.rooms x set created_at = r.made from r where x.id = r.id)
  update public.room_members m set joined_at = case when m.user_id = r.owner_id then r.made
    else least(private.now(), greatest(r.made, p.terms_agreed_at + interval '1 hour') + make_interval(hours => abs(hashtext(m.user_id::text || m.room_id::text)) % 30)) end
  from r, public.profiles p where m.room_id = r.id and p.id = m.user_id`;
const db = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await db.connect();
const today = (await db.query("select private.record_date(private.now()) d")).rows[0].d;
for (const u of users) {
  await db.query(
    "update public.profiles set created_at = now() - make_interval(days => $2) - make_interval(hours => $3), terms_agreed_at = private.now() - make_interval(days => $2) - make_interval(hours => $3) where id = $1",
    [u.id, u.ago, Math.floor(rand() * 10)],
  );
  const p = { heavy: 0.8, mid: 0.5, light: 0.25, gone: 0 }[u.kind];
  for (let d = u.ago; d >= 1; d--) {
    // 가입한 날은 모두 활동, gone은 가입 뒤 이틀까지만
    const active = d === u.ago || (u.kind === 'gone' ? d >= u.ago - 1 && rand() < 0.7 : rand() < p);
    if (!active) continue;
    const up = rand() < 0.6 ? 1 + Math.floor(rand() * (u.kind === 'heavy' ? 4 : 2)) : 0;
    await db.query(
      `insert into private.activity_days (user_id, day, uploads, comments, reactions, opens, saves)
       values ($1, $2::date - $3::int, $4, $5, $6, $7, $8) on conflict (user_id, day) do nothing`,
      [u.id, today, d, up, Math.floor(rand() * 3), Math.floor(rand() * 6), 1 + Math.floor(rand() * 6), rand() < 0.15 ? 1 : 0],
    );
  }
}
// 룸을 만든 때·들어간 때도 가입일 뒤로(안 그러면 회원 상세 참여 룸이 전부 오늘 참여로 보임). 표시용, visible_from은 그대로
await db.query(ROOM_DATES_SQL, [users.map((u) => u.id)]);
// 오늘 올린 사진의 시각을 최근 7일 여러 시간대로(저녁에 많이). 올린 시각·요일 그래프용
const imgs = (await db.query('select i.id from public.images i where i.owner_id = any($1) and i.bytes is not null', [users.map((u) => u.id)])).rows;
for (const im of imgs) {
  const hour = pick([8, 9, 12, 12, 13, 18, 19, 20, 21, 21, 22, 22, 23, 0]);
  await db.query(
    "update public.images set created_at = least(private.now(), date_trunc('day', private.now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul' - make_interval(days => $2) + make_interval(hours => $3, mins => $4)) where id = $1",
    [im.id, Math.floor(rand() * 6), hour, Math.floor(rand() * 60)],
  );
}
await db.end();
log('지난 14일 기록, 올린 시각', imgs.length, '장');
log('끝. 지우기: node scripts/dev/clear-sample.mjs');
