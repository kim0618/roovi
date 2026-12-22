// 진짜 Supabase(개발용)에서 한 번에 받는 행 수 제한(1000)과 앱의 나눠 받기 확인. 개발 DB에 게시물 1100개를 직접 넣고 끝에 룸을 지운다
// (남은 가짜 사진 기록은 다음 정리 크론이 치운다). 사용: node scripts/e2e/remote-paging.mjs
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs';
const env = Object.fromEntries(readFileSync(new URL('../../.env', import.meta.url),'utf8').split('\n').filter(l=>/^\w+=/.test(l)).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]));
const L = env.EXPO_PUBLIC_DEV_LOGINS.split(',').map(s=>s.split(':'));
const pg = createRequire((process.env.DB_TOOLS ?? '') + '/package.json')('pg');
const db = new pg.Client({ connectionString: readFileSync(new URL('../../supabase/.env.db.local', import.meta.url),'utf8').match(/^SUPABASE_DB_URL=(.+)$/m)[1], ssl: { rejectUnauthorized: false } });
await db.connect();
const login = async (i) => { const sb = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_KEY, { auth: { persistSession: false } }); await sb.auth.signInWithPassword({ email: L[i][0], password: L[i][1] }); return sb; };
const A = await login(0), B = await login(1);
const aId = (await A.auth.getUser()).data.user.id;
const room = (await A.rpc('create_room', { p_name: '1000개 시험' })).data;
const tok = (await A.rpc('create_invite', { p_room: room, p_hours: 1, p_max_uses: 2, p_include_today: true })).data[0].token;
console.log('B 참여', (await B.rpc('join_room', { p_token: tok })).error?.message ?? 'OK');
const N = 1100;
const ins = await db.query(`
  with base as (select p.record_date, p.expires_at from public.posts p where p.deleted_at is null order by p.created_at desc limit 1),
  im as (
    insert into public.images (owner_id, r2_key, status, record_date, room_ids, bytes, created_at)
    select $1, 'p/pagetest-' || g, 'posted', (select record_date from base), array[$2::uuid], 1000, now() - make_interval(secs => g)
    from generate_series(1, $3) g returning id, created_at, record_date)
  insert into public.posts (room_id, image_id, author_id, message, created_at, record_date, expires_at)
  select $2, im.id, $1, '', im.created_at, im.record_date, (select expires_at from base) from im returning id`, [aId, room, N]);
console.log('넣은 게시물', ins.rowCount);
const plain = await B.from('posts').select('id').eq('room_id', room).order('created_at', { ascending: false });
console.log('한 번에 받기(고치기 전 방식):', plain.data?.length, plain.error?.message ?? '');
const rows = []; const seen = new Set();
for (let from = 0; ; from += 1000) {
  const r = await B.from('posts').select('id,room_id,author_id,message,created_at,record_date,expires_at,reactions(user_id,emoji,created_at),comments(id,author_id,body,created_at)').order('created_at', { ascending: false }).order('id').range(from, from + 999);
  if (r.error) { console.log('오류', r.error.message); break; }
  for (const x of r.data) if (!seen.has(x.id)) { seen.add(x.id); rows.push(x); }
  if (r.data.length < 1000) break;
}
console.log('나눠 받기(고친 방식):', rows.filter(r => r.room_id === room).length, '/ 전체', rows.length);
console.log('룸 지우기', (await A.rpc('delete_room', { p_room: room })).error?.message ?? 'OK');
await db.end();
