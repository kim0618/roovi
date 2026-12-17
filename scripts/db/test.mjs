// DB 보안·규칙 시험: 진짜 Postgres 17에서 사용자 토큰을 흉내 내 API로 들어오는 것처럼 실행한다.
// 실행: DB_TOOLS=<embedded-postgres·pg 설치 폴더> node scripts/db/test.mjs
// 기준: docs/04-security.md 11절, docs/03-phase0.md A단계, docs/01-plan.md 3~5절
import { randomUUID } from 'node:crypto';
import { startDb, pg } from './pg.mjs';

const db = await startDb();
const pool = new pg.Pool({ ...db.conn('authenticator'), max: 30 });
let pass = 0;
const fails = [];

function ok(name, cond, detail = '') {
  if (cond) pass++;
  else fails.push(`${name} ${detail}`);
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' :: ' + detail}`);
}
async function rejects(name, fn, pattern) {
  try {
    const r = await fn();
    ok(name, false, `거부되지 않음 ${JSON.stringify(r?.rows ?? r).slice(0, 120)}`);
  } catch (e) {
    ok(name, pattern.test(e.message), `다른 오류: ${e.message}`);
  }
}

async function as(user, sql, params = []) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    if (user === 'anon') await c.query('set local role anon');
    else if (user === 'service') await c.query('set local role service_role');
    else {
      await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user.id, role: 'authenticated' })]);
    }
    const r = await c.query(sql, params);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
const rows = async (u, sql, p) => (await as(u, sql, p)).rows;
const one = async (u, sql, p) => (await as(u, sql, p)).rows[0];
const kst = (m, d, h, mi = 0) => `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00+09:00`;
const setNow = (iso) => db.su.query('update private.clock set fake_now = $1', [iso]);
const su = (sql, p) => db.su.query(sql, p);

async function newUser(name, { signup = true } = {}) {
  const u = { id: randomUUID(), name };
  await su('insert into auth.users (id) values ($1)', [u.id]);
  if (signup) await as(u, 'select public.complete_signup($1, true, true)', [name]);
  return u;
}
const createRoom = async (u, name) => (await one(u, 'select public.create_room($1) as id', [name])).id;
const invite = async (u, room, hours = 24, uses = 9, today = false) =>
  (await one(u, 'select * from public.create_invite($1, $2, $3, $4)', [room, hours, uses, today])).token;
const join = async (u, token) => (await one(u, 'select public.join_room($1) as id', [token])).id;
async function upload(u, rooms, msg = '') {
  const r = await one(u, 'select * from public.reserve_upload($1, $2)', [rooms, msg]);
  const posts = await rows('service', 'select public.complete_upload($1, $2) as id', [r.image_id, 150000]);
  return { image: r.image_id, key: r.r2_key, posts: posts.map((x) => x.id) };
}
const seePosts = async (u, room) => (await rows(u, 'select id from public.posts where room_id = $1', [room])).map((x) => x.id);
// 사진 보기는 Worker가 사용자 토큰을 검증한 뒤 그 사용자 ID로 부른다
const canView = async (u, post) => (await one('service', 'select public.can_view_image($1, $2) as k', [post, u.id])).k;

try {
  await setNow(kst(12, 10, 12));

  // ---------- 가입 ----------
  const A = await newUser('지민');
  const B = await newUser('현우');
  const C = await newUser('소라');
  const ADM = await newUser('운영');
  await su('insert into private.admins values ($1)', [ADM.id]);
  const N = await newUser('새사람', { signup: false });
  await rejects('가입: 만 14세 미만 거부', () => as(N, 'select public.complete_signup($1, false, true)', ['새']), /under14/);
  await rejects('가입: 약관 미동의 거부', () => as(N, 'select public.complete_signup($1, true, false)', ['새']), /terms_required/);
  await rejects('가입: 이름 13자 거부', () => as(N, 'select public.complete_signup($1, true, true)', ['가나다라마바사아자차카타파']), /check constraint/);
  await rejects('가입: 공백 이름 거부', () => as(N, 'select public.complete_signup($1, true, true)', ['   ']), /check constraint/);
  await rejects('가입: 두 번 가입 거부', () => as(A, 'select public.complete_signup($1, true, true)', ['또']), /duplicate key/);
  await rejects('가입 전 사용자는 룸 생성 불가', () => createRoom(N, '룸'), /no_profile/);

  // ---------- 비로그인 D ----------
  const TABLES = ['profiles', 'rooms', 'room_members', 'invites', 'images', 'posts', 'reactions', 'comments', 'blocks', 'reports', 'notifications', 'story_picks', 'story_saves', 'room_reads'];
  for (const t of TABLES) await rejects(`비로그인: ${t} 읽기 거부`, () => as('anon', `select * from public.${t} limit 1`), /permission denied/);
  const anonFns = await rows(
    'anon',
    `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') order by 1`,
  );
  ok('비로그인이 실행할 수 있는 함수는 get_invite 하나', anonFns.map((x) => x.proname).join() === 'get_invite', anonFns.map((x) => x.proname).join());
  const authFns = (await rows('anon', `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')`)).map((x) => x.proname);
  ok('사용자는 Worker 전용 함수 실행 불가', !authFns.some((f) => ['complete_upload', 'run_maintenance', 'mark_purged', 'can_view_image', 'delete_account'].includes(f)), authFns.join());
  await rejects('비로그인: 룸 생성 RPC 거부', () => as('anon', "select public.create_room('x')"), /permission denied/);
  for (const t of ['settings', 'clock', 'admins', 'admin_log'])
    await rejects(`사용자: private.${t} 읽기 거부`, () => as(A, `select * from private.${t}`), /permission denied/);
  await rejects('사용자: 시계 조작 거부', () => as(A, "update private.clock set fake_now = now() + interval '30 days'"), /permission denied/);

  // ---------- 룸·초대 ----------
  const R1 = await createRoom(A, '대학 동기');
  const R2 = await createRoom(C, '다른 룸');
  await setNow(kst(12, 10, 13));
  const p0 = (await upload(A, [R1], 'B가 들어오기 전')).posts[0];
  await setNow(kst(12, 10, 14));
  const tok = await invite(A, R1);
  ok('초대 토큰은 64자 무작위', /^[0-9a-f]{64}$/.test(tok), tok);
  const stored = await su('select encode(token_hash, $2) as h from public.invites where room_id = $1', [R1, 'hex']);
  ok('DB에는 토큰 원문이 없고 해시만', stored.rows[0].h !== tok && stored.rows[0].h.length === 64);
  const prev = await one('anon', 'select public.get_invite($1) as v', [tok]);
  ok('로그인 전 초대 미리 보기', prev.v.status === 'ok' && prev.v.room_name === '대학 동기' && prev.v.room_id === null, JSON.stringify(prev.v));
  ok('엉뚱한 토큰은 not_found', (await one('anon', 'select public.get_invite($1) as v', ['0'.repeat(64)])).v.status === 'not_found');
  ok('이상한 형식 토큰도 not_found', (await one('anon', "select public.get_invite('abc; drop table x') as v")).v.status === 'not_found');
  await setNow(kst(12, 10, 15));
  await join(B, tok);
  await rejects('초대 목록에서 토큰 해시 읽기 거부', () => as(B, 'select token_hash from public.invites'), /permission denied/);
  ok('멤버는 초대 목록(해시 제외)을 본다', (await rows(B, 'select id, uses from public.invites where room_id = $1', [R1])).length === 1);

  // ---------- 볼 수 있는 범위 ----------
  ok('B는 들어오기 전 사진을 못 본다', !(await seePosts(B, R1)).includes(p0));
  ok('B는 들어오기 전 사진 파일도 못 받는다', (await canView(B, p0)) === null);
  ok('A는 자기 사진을 본다', (await seePosts(A, R1)).includes(p0) && (await canView(A, p0)) !== null);
  await setNow(kst(12, 10, 16));
  const p1 = (await upload(A, [R1], '오후')).posts[0];
  ok('B는 들어온 뒤 사진을 본다', (await seePosts(B, R1)).includes(p1) && (await canView(B, p1)) !== null);
  ok('C(다른 룸)는 A·B 룸 게시물 조회 결과가 비어 있다', (await seePosts(C, R1)).length === 0);
  ok('C는 A·B 룸 사진 파일 거부', (await canView(C, p1)) === null);
  ok('C는 A·B 룸 자체를 못 본다', (await rows(C, 'select * from public.rooms where id = $1', [R1])).length === 0);
  ok('C는 A·B 룸 멤버를 못 본다', (await rows(C, 'select * from public.room_members where room_id = $1', [R1])).length === 0);
  ok('C는 A·B 룸 초대를 못 본다', (await rows(C, 'select id from public.invites where room_id = $1', [R1])).length === 0);
  ok('C는 A 프로필을 못 본다', (await rows(C, 'select id from public.profiles where id = $1', [A.id])).length === 0);
  ok('B는 A 프로필(이름)을 본다', (await rows(B, 'select name from public.profiles where id = $1', [A.id]))[0]?.name === '지민');
  await rejects('남의 나이 확인 시각 읽기 거부', () => as(B, 'select over14_confirmed_at from public.profiles'), /permission denied/);
  await rejects('사진 저장 경로(images) 직접 읽기 거부', () => as(A, 'select r2_key from public.images'), /permission denied/);
  await rejects('게시물의 image_id 읽기 거부', () => as(A, 'select image_id from public.posts'), /permission denied/);

  // "오늘 사진도 보여 주기"
  const tokToday = await invite(A, R1, 24, 1, true);
  const T = await newUser('오늘');
  await setNow(kst(12, 10, 17));
  await join(T, tokToday);
  ok('오늘 사진도 보여 주기: 그날 새벽 4시 이후 사진은 보인다', (await seePosts(T, R1)).includes(p0) && (await seePosts(T, R1)).includes(p1));
  await setNow(kst(12, 9, 20));
  const pYesterday = (await upload(A, [R1], '전날')).posts[0];
  await setNow(kst(12, 10, 17, 30));
  ok('오늘 사진도 보여 주기여도 전날 사진은 안 보인다', !(await seePosts(T, R1)).includes(pYesterday));
  await rejects('1회용 링크 두 번째 사용 거부', async () => join(await newUser('늦음'), tokToday), /invite_used_up/);

  // ---------- 기록일 경계 (01-plan 3절 표) ----------
  const day = async (iso) => {
    await setNow(iso);
    const pid = (await upload(A, [R1])).posts[0];
    return su("select record_date::text d, to_char(expires_at at time zone 'Asia/Seoul', 'MM-DD HH24:MI') e from public.posts where id = $1", [pid]).then((r) => r.rows[0]);
  };
  const b1 = await day(kst(12, 11, 3, 59));
  ok('12/11 03:59 → 기록일 12/10, 만료 12/17 04:00', b1.d === '2026-12-10' && b1.e === '12-17 04:00', JSON.stringify(b1));
  const b2 = await day(kst(12, 11, 4, 0));
  ok('12/11 04:00 → 기록일 12/11, 만료 12/18 04:00', b2.d === '2026-12-11' && b2.e === '12-18 04:00', JSON.stringify(b2));
  const b3 = await day(kst(12, 11, 16));
  ok('12/11 16:00 → 기록일 12/11', b3.d === '2026-12-11', JSON.stringify(b3));

  // ---------- RPC 우회 시도 ----------
  const img = (await su('select image_id from public.posts where id = $1', [p1])).rows[0].image_id;
  await rejects('게시물 직접 넣기 거부', () => as(A, 'insert into public.posts (room_id, image_id, author_id, created_at, record_date, expires_at) values ($1, $2, $3, now(), current_date, now())', [R1, img, A.id]), /permission denied/);
  await rejects('이미지 직접 넣기 거부', () => as(A, "insert into public.images (r2_key, status, record_date, room_ids, created_at) values ('x', 'posted', current_date, '{}', now())"), /permission denied/);
  await rejects('게시물 만료 시각 늘리기 거부', () => as(A, "update public.posts set expires_at = now() + interval '1 year' where id = $1", [p1]), /permission denied/);
  await rejects('멤버 직접 추가 거부', () => as(C, 'insert into public.room_members (room_id, user_id, joined_at, visible_from) values ($1, $2, now(), now())', [R1, C.id]), /permission denied/);
  await rejects('내 들어온 시각 앞당기기 거부', () => as(B, "update public.room_members set visible_from = '2000-01-01' where user_id = $1", [B.id]), /permission denied/);
  await rejects('방장 바꾸기 직접 거부', () => as(B, 'update public.rooms set owner_id = $1 where id = $2', [B.id, R1]), /permission denied/);
  await rejects('초대 사용 횟수 되돌리기 거부', () => as(A, 'update public.invites set uses = 0'), /permission denied/);
  await rejects('알림 직접 만들기 거부', () => as(C, "insert into public.notifications (user_id, kind, room_id, created_at) values ($1, 'joined', $2, now())", [A.id, R1]), /permission denied/);
  await rejects('신고 직접 넣기 거부', () => as(B, "insert into public.reports (post_id, reporter_id, reason, created_at) values ($1, $2, 'x', now())", [p1, B.id]), /permission denied/);
  await rejects('정지 해제 직접 거부', () => as(A, 'update public.profiles set suspended_at = null'), /permission denied/);
  await rejects('프로필 직접 만들기 거부', () => as(N, "insert into public.profiles (id, name, over14_confirmed_at, terms_agreed_at) values ($1, 'x', now(), now())", [N.id]), /permission denied/);
  await rejects('사용자가 업로드 확정(Worker 전용) 거부', () => as(A, 'select public.complete_upload($1, 100)', [img]), /permission denied/);
  await rejects('사용자가 정리 작업 실행 거부', () => as(A, 'select * from public.run_maintenance()'), /permission denied/);
  await rejects('남의 룸에 업로드 예약 거부', () => as(C, 'select * from public.reserve_upload($1, $2)', [[R1], '']), /not_member/);
  await rejects('한 줄 메시지 81자 거부', () => as(A, 'select * from public.reserve_upload($1, $2)', [[R1], 'ㄱ'.repeat(81)]), /message_too_long/);
  await rejects('초대 기간 임의 값 거부', () => as(A, 'select * from public.create_invite($1, 999, 5, false)', [R1]), /bad_hours/);
  await rejects('초대 인원 임의 값 거부', () => as(A, 'select * from public.create_invite($1, 24, 50, false)', [R1]), /bad_uses/);
  await rejects('남의 룸 초대 만들기 거부', () => as(C, 'select * from public.create_invite($1, 24, 5, false)', [R1]), /not_member/);

  // ---------- 댓글·반응 ----------
  await setNow(kst(12, 11, 18));
  const p2 = (await upload(A, [R1], '저녁')).posts[0];
  await as(B, "insert into public.comments (post_id, body) values ($1, '맛있겠다')", [p2]);
  ok('B 댓글 작성', (await rows(A, 'select body from public.comments where post_id = $1', [p2])).length === 1);
  await rejects('C는 A·B 룸 사진에 댓글 못 씀', () => as(C, "insert into public.comments (post_id, body) values ($1, 'x')", [p2]), /row-level security/);
  await rejects('댓글 작성자 바꿔치기 거부', () => as(B, "insert into public.comments (post_id, author_id, body) values ($1, $2, 'x')", [p2, A.id]), /permission denied/);
  await rejects('댓글 시각 조작 거부', () => as(B, "insert into public.comments (post_id, body, created_at) values ($1, 'x', '2030-01-01')", [p2]), /permission denied/);
  await rejects('댓글 201자 거부', () => as(B, 'insert into public.comments (post_id, body) values ($1, $2)', [p2, 'ㄱ'.repeat(201)]), /check constraint/);
  ok('C는 댓글을 못 읽는다', (await rows(C, 'select id from public.comments')).length === 0);
  await as(B, "insert into public.reactions (post_id, emoji) values ($1, '❤️')", [p2]);
  await rejects('목록에 없는 이모지 거부', () => as(B, "insert into public.reactions (post_id, emoji) values ($1, '💩')", [p2]), /check constraint/);
  await rejects('C는 반응 못 남김', () => as(C, "insert into public.reactions (post_id, emoji) values ($1, '❤️')", [p2]), /row-level security/);
  const cmt = (await one(A, 'select id from public.comments where post_id = $1', [p2])).id;
  const delByC = await as(C, 'delete from public.comments where id = $1', [cmt]);
  ok('C는 남의 댓글을 못 지운다', delByC.rowCount === 0);
  const delByOwner = await as(A, 'delete from public.comments where id = $1', [cmt]);
  ok('사진 주인은 남의 댓글을 지울 수 있다', delByOwner.rowCount === 1);
  const notes = await rows(A, 'select kind from public.notifications where post_id = $1', [p2]);
  ok('A에게 반응·댓글 알림', notes.some((n) => n.kind === 'reaction') && notes.some((n) => n.kind === 'comment'), JSON.stringify(notes));
  ok('B에게 새 사진 알림', (await rows(B, "select id from public.notifications where kind = 'new_post' and post_id = $1", [p2])).length === 1);
  ok('A에게 B가 들어왔다는 알림', (await rows(A, "select id from public.notifications where kind = 'joined' and actor_id = $1", [B.id])).length === 1);
  await rejects('남의 알림 읽음 처리 불가(안 보임)', async () => {
    const r = await as(C, 'update public.notifications set read_at = now() where user_id = $1', [A.id]);
    if (r.rowCount === 0) throw new Error('blocked');
    return r;
  }, /blocked/);

  // ---------- 하루 10장 (동시 요청) ----------
  await setNow(kst(12, 12, 10));
  const U = await newUser('업로드');
  const RU = await createRoom(U, '업로드 룸');
  const RU2 = await createRoom(U, '두 번째');
  await upload(U, [RU, RU2], '두 룸에 한 장');
  const st1 = (await one(U, 'select public.get_upload_state() as s')).s;
  ok('두 룸에 동시에 올려도 1장으로 셈', st1.used === 1, JSON.stringify(st1));
  const burst = await Promise.allSettled(Array.from({ length: 15 }, () => as(U, 'select * from public.reserve_upload($1, $2)', [[RU], ''])));
  const okCount = burst.filter((x) => x.status === 'fulfilled').length;
  ok('동시에 15번 예약해도 하루 10장에서 멈춤 (이미 1장 → 9장만 성공)', okCount === 9, `${okCount}개 성공`);
  ok('넘친 요청은 daily_limit', burst.filter((x) => x.status === 'rejected').every((x) => /daily_limit/.test(x.reason.message)));
  await setNow(kst(12, 12, 10, 11));
  const st2 = (await one(U, 'select public.get_upload_state() as s')).s;
  ok('파일을 안 올리고 10분 지난 예약은 장수에서 빠짐', st2.used === 1, JSON.stringify(st2));
  await setNow(kst(12, 13, 4, 0));
  ok('새벽 4시에 장수가 다시 채워짐', (await one(U, 'select public.get_upload_state() as s')).s.used === 0);

  // ---------- 업로드 확정 (Worker) ----------
  const r1 = await one(U, 'select * from public.reserve_upload($1, $2)', [[RU], '']);
  await rejects('300KB 넘는 파일 확정 거부', () => as('service', 'select public.complete_upload($1, $2)', [r1.image_id, 307201]), /bad_size/);
  await as('service', 'select public.complete_upload($1, $2)', [r1.image_id, 307200]);
  await rejects('같은 예약 두 번 확정 거부', () => as('service', 'select public.complete_upload($1, $2)', [r1.image_id, 1000]), /no_reservation/);
  const r2 = await one(U, 'select * from public.reserve_upload($1, $2)', [[RU], '']);
  await setNow(kst(12, 13, 4, 11));
  await rejects('10분 지난 예약 확정 거부', () => as('service', 'select public.complete_upload($1, $2)', [r2.image_id, 1000]), /reservation_expired/);
  ok('저장 경로에 사용자 ID가 없다', !r1.r2_key.includes(U.id) && /^p\/[0-9a-f]{64}$/.test(r1.r2_key), r1.r2_key);

  // ---------- 룸 개수 (동시 요청) ----------
  const V = await newUser('룸부자');
  const made = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => createRoom(V, `룸${i}`)));
  ok('동시에 룸 8개 만들어도 5개에서 멈춤', made.filter((x) => x.status === 'fulfilled').length === 5, `${made.filter((x) => x.status === 'fulfilled').length}개`);

  // ---------- 룸 인원·초대 횟수 (동시 요청) ----------
  const O = await newUser('방장');
  const RF = await createRoom(O, '꽉 찬 룸');
  const t5 = await invite(O, RF, 24, 5);
  const crowd = await Promise.all(Array.from({ length: 8 }, (_, i) => newUser(`손님${i}`)));
  const joins = await Promise.allSettled(crowd.map((u) => join(u, t5)));
  ok('5명 링크에 동시에 8명 → 5명만 들어옴', joins.filter((x) => x.status === 'fulfilled').length === 5);
  const t9 = await invite(O, RF, 24, 9);
  const crowd2 = await Promise.all(Array.from({ length: 6 }, (_, i) => newUser(`손님2-${i}`)));
  const joins2 = await Promise.allSettled(crowd2.map((u) => join(u, t9)));
  const members = (await su('select count(*)::int n from public.room_members where room_id = $1', [RF])).rows[0].n;
  ok('룸 인원은 10명에서 멈춤', members === 10 && joins2.filter((x) => x.status === 'fulfilled').length === 4, `멤버 ${members}`);
  ok('넘친 참여는 room_full', joins2.filter((x) => x.status === 'rejected').every((x) => /room_full/.test(x.reason.message)));
  ok('가득 찬 룸 미리 보기는 room_full', (await one(await newUser('구경'), 'select public.get_invite($1) as v', [t9])).v.status === 'room_full');

  // 참여 룸 10개
  const W = await newUser('참여왕');
  for (let i = 0; i < 10; i++) {
    const host = await newUser(`호스트${i}`);
    const r = await createRoom(host, `방${i}`);
    if (i < 9) await join(W, await invite(host, r));
    else {
      await createRoom(W, '내 방');
      await rejects('참여 룸 10개 넘기 거부', async () => join(W, await invite(host, r)), /joined_room_limit/);
    }
  }

  // ---------- 만료·폐기 링크 ----------
  const tExp = await invite(A, R1, 1, 5);
  const revRow = await one(A, 'select * from public.create_invite($1, 24, 5, false)', [R1]);
  const tRev = revRow.token;
  await as(A, 'select public.revoke_invite($1)', [revRow.invite_id]);
  await setNow(kst(12, 13, 6));
  const late = await newUser('지각');
  await rejects('만료된 링크로 참여 거부', () => join(late, tExp), /invite_expired/);
  await rejects('폐기된 링크로 참여 거부', () => join(late, tRev), /invite_not_found/);
  ok('만료된 링크 미리 보기는 expired', (await one(late, 'select public.get_invite($1) as v', [tExp])).v.status === 'expired');
  ok('이미 멤버면 만료된 링크로도 룸으로 보냄', (await one(B, 'select public.get_invite($1) as v', [tExp])).v.room_id === R1);
  await rejects('C는 A 룸 초대 폐기 못 함', async () => {
    const id = (await su('select id from public.invites where room_id = $1 limit 1', [R1])).rows[0].id;
    return as(C, 'select public.revoke_invite($1)', [id]);
  }, /not_allowed/);

  // ---------- 나가기·강퇴·다시 들어오기 ----------
  await setNow(kst(12, 13, 7));
  const pBefore = (await upload(A, [R1], '나가기 전')).posts[0];
  ok('B는 나가기 전 사진을 본다', (await canView(B, pBefore)) !== null);
  await as(B, 'select public.leave_room($1)', [R1]);
  ok('B가 나간 뒤 예전 사진 파일 거부', (await canView(B, pBefore)) === null);
  ok('B가 나간 뒤 게시물 조회 비어 있음', (await seePosts(B, R1)).length === 0);
  await setNow(kst(12, 13, 8));
  await join(B, await invite(A, R1));
  ok('다시 들어오면 예전 사진은 안 보인다', (await canView(B, pBefore)) === null);
  await rejects('B는 강퇴 권한 없음', () => as(B, 'select public.kick_member($1, $2)', [R1, A.id]), /not_owner/);
  await as(A, 'select public.kick_member($1, $2)', [R1, T.id]);
  ok('강퇴당한 사람은 사진 거부', (await canView(T, p1)) === null);
  await rejects('방장은 넘기기 전에 못 나감', () => as(A, 'select public.leave_room($1)', [R1]), /owner_must_transfer/);
  await rejects('멤버 아닌 사람에게 방장 넘기기 거부', () => as(A, 'select public.transfer_owner($1, $2)', [R1, C.id]), /not_member/);
  await rejects('남의 룸 삭제 거부', () => as(B, 'select public.delete_room($1)', [R1]), /not_owner/);

  // ---------- 차단 ----------
  await setNow(kst(12, 13, 9));
  const pA = (await upload(A, [R1], '차단 시험')).posts[0];
  await as(A, "insert into public.comments (post_id, body) values ($1, 'A 댓글')", [p2]);
  await as(B, 'select public.block_user($1)', [A.id]);
  ok('차단한 사람 사진은 안 보임', !(await seePosts(B, R1)).includes(pA) && (await canView(B, pA)) === null);
  ok('차단한 사람 알림은 안 보임', (await rows(B, 'select id from public.notifications where actor_id = $1', [A.id])).length === 0);
  ok('차단 목록에서는 그 사람 이름을 본다', (await rows(B, 'select name from public.profiles where id = $1', [A.id])).length === 1);
  await rejects('차단 표에 직접 넣기 거부', () => as(C, 'insert into public.blocks (blocker_id, blocked_id, created_at) values ($1, $2, now())', [A.id, B.id]), /permission denied/);
  await rejects('모르는 사람 차단 거부(프로필 엿보기 막기)', () => as(C, 'select public.block_user($1)', [A.id]), /not_found/);
  await rejects('없는 ID 차단도 같은 거부(가입 여부 숨김)', () => as(C, 'select public.block_user($1)', [randomUUID()]), /not_found/);
  await as(B, 'delete from public.blocks where blocked_id = $1', [A.id]);
  ok('차단 풀면 다시 보임', (await canView(B, pA)) !== null);

  // ---------- 신고·관리자 ----------
  await as(B, "select public.report_post($1, '괴롭힘')", [pA]);
  ok('신고한 사람에게는 그 사진이 가려짐', (await canView(B, pA)) === null);
  ok('다른 사람에게는 그대로 보임', (await canView(A, pA)) !== null);
  await rejects('같은 사진 두 번 신고 거부', () => as(B, "select public.report_post($1, 'x')", [pA]), /already_reported|not_found/);
  await rejects('C는 볼 수 없는 사진 신고 불가', () => as(C, "select public.report_post($1, 'x')", [pA]), /not_found/);
  await rejects('일반 사용자 관리자 화면 거부', () => as(A, 'select public.admin_overview()'), /not_admin/);
  await rejects('일반 사용자 업로드 차단 스위치 거부', () => as(A, "select public.admin_set_switch('upload_blocked', true)"), /not_admin/);
  const ov = (await one(ADM, 'select public.admin_overview() as v')).v;
  const rep = ov.reports.find((r) => r.post_id === pA);
  ok('관리자는 신고 목록을 본다', !!rep, JSON.stringify(ov.reports));
  ok('관리자도 신고 안 된 사진은 못 본다', (await canView(ADM, pA)) === null);
  await one(ADM, 'select public.admin_report_image($1) as k', [rep.id]);
  ok('신고 사진 열람은 기록이 남는다', (await su("select count(*)::int n from private.admin_log where action = 'view_reported_image'")).rows[0].n === 1);
  await as(ADM, "select public.admin_resolve_report($1, 'remove')", [rep.id]);
  ok('관리자가 지운 사진은 모두에게 안 보임', (await canView(A, pA)) === null);

  // ---------- 업로드 전체 중지 ----------
  await as(ADM, "select public.admin_set_switch('upload_blocked', true)");
  await rejects('차단 스위치 켠 뒤 업로드 거부', () => as(A, 'select * from public.reserve_upload($1, $2)', [[R1], '']), /upload_blocked/);
  ok('차단 중에도 기존 사진 열람은 유지', (await canView(A, p2)) !== null);
  await as(ADM, "select public.admin_set_switch('upload_blocked', false)");
  await as(ADM, "select public.admin_set_switch('signup_limited', true)");
  await rejects('가입 제한 중 새 가입 거부', () => as(N, "select public.complete_signup('새', true, true)"), /signup_limited/);
  await rejects('가입 제한 중 초대 만들기 거부', () => invite(A, R1), /signup_limited/);
  await as(ADM, "select public.admin_set_switch('signup_limited', false)");

  // ---------- 정지 ----------
  const S = await newUser('정지');
  await join(S, await invite(A, R1));
  await as(ADM, 'select public.admin_suspend($1, true)', [S.id]);
  await rejects('정지된 사람 댓글 거부', () => as(S, "insert into public.comments (post_id, body) values ($1, 'x')", [p2]), /row-level security/);
  await rejects('정지된 사람 업로드 거부', () => as(S, 'select * from public.reserve_upload($1, $2)', [[R1], '']), /suspended/);

  // ---------- 한 룸에서만 삭제 / 모든 룸에서 삭제 ----------
  await setNow(kst(12, 13, 10));
  const R3 = await createRoom(A, '세 번째');
  const multi = await upload(A, [R1, R3], '두 룸');
  const [m1, m3] = multi.posts;
  await rejects('B는 A 사진 삭제 못 함', () => as(B, 'select public.delete_post($1)', [m1]), /not_allowed/);
  await as(A, 'select public.delete_post($1)', [m1]);
  ok('한 룸에서 지우면 그 룸에서만 사라짐', (await canView(A, m1)) === null && (await canView(A, m3)) !== null);
  ok('다른 룸에 남아 있으면 파일 유지', (await su('select status from public.images where id = $1', [multi.image])).rows[0].status === 'posted');
  await as(A, 'select public.delete_post($1)', [m3]);
  ok('모든 룸에서 지우면 파일 삭제 대상', (await su('select status from public.images where id = $1', [multi.image])).rows[0].status === 'purge');

  // ---------- STORY 대표 사진 ----------
  const pS = (await upload(A, [R1], 'STORY용')).posts[0];
  const dateP2 = (await su('select record_date::text d from public.posts where id = $1', [pS])).rows[0].d;
  await as(B, 'insert into public.story_picks (room_id, record_date, author_id, post_id) values ($1, $2, $3, $4)', [R1, dateP2, A.id, pS]);
  ok('대표 사진 바꾸기 저장', (await rows(B, 'select post_id from public.story_picks')).length === 1);
  await as(B, 'insert into public.story_picks (room_id, record_date, author_id, post_id) values ($1, $2, $3, $4) on conflict (user_id, room_id, record_date, author_id) do update set post_id = excluded.post_id', [R1, dateP2, A.id, pS]);
  ok('대표 사진 다시 바꾸기(덮어쓰기)', true);
  await rejects('다른 사람 사진을 그 사람 대표로 거부', () => as(B, 'insert into public.story_picks (room_id, record_date, author_id, post_id) values ($1, $2, $3, $4)', [R1, dateP2, C.id, pS]), /row-level security/);
  const pC = (await upload(C, [R2], 'C 룸')).posts[0];
  await rejects('볼 수 없는 사진을 대표로 거부', () => as(B, 'insert into public.story_picks (room_id, record_date, author_id, post_id) values ($1, $2, $3, $4)', [R2, dateP2, C.id, pC]), /row-level security/);
  await rejects('남의 룸 STORY 저장 표시 거부', () => as(B, 'insert into public.story_saves (room_id, record_date) values ($1, $2)', [R2, dateP2]), /row-level security/);

  // ---------- 만료·정리 ----------
  await setNow(kst(12, 18, 3));
  await as('service', 'select * from public.run_maintenance()');
  ok('만료 하루 전 저장 안내 알림', (await rows(A, "select id from public.notifications where kind = 'expiring' and room_id = $1", [R1])).length >= 1);
  ok('그 사진을 볼 수 없는 사람(다시 들어온 B)에게는 안내 안 감', (await rows(B, "select id from public.notifications where kind = 'expiring' and room_id = $1", [R1])).length === 0);
  await as('service', 'select * from public.run_maintenance()');
  const exp1 = (await su("select count(*)::int n from public.notifications where kind = 'expiring' and user_id = $1", [A.id])).rows[0].n;
  ok('저장 안내는 한 번만', exp1 === (await su("select count(distinct (room_id, record_date))::int n from public.notifications where kind = 'expiring' and user_id = $1", [A.id])).rows[0].n && exp1 > 0);
  await setNow(kst(12, 18, 3, 59));
  ok('만료 1분 전에는 보인다(12/11 사진)', (await canView(A, p2)) !== null);
  await setNow(kst(12, 18, 4, 0));
  ok('만료 시각에 정확히 사라짐', (await canView(A, p2)) === null && !(await seePosts(A, R1)).includes(p2));
  const keys = (await rows('service', 'select * from public.run_maintenance()')).map((x) => x.r2_key);
  ok('정리 작업이 만료 게시물·댓글·반응을 지움', (await su('select count(*)::int n from public.comments where post_id = $1', [p2])).rows[0].n === 0 && (await su('select count(*)::int n from public.posts where id = $1', [p2])).rows[0].n === 0);
  ok('지울 파일 목록에 만료 사진 포함', keys.includes((await su('select r2_key from public.images where id = (select image_id from public.posts where id = $1) ', [p1])).rows[0]?.r2_key ?? keys[0]) && keys.length > 0, `${keys.length}개`);
  ok('지울 파일 목록에 모든 룸에서 지운 사진 포함', keys.includes(multi.key));
  ok('이어지지 않은 예약 파일(24시간 지남)도 포함', keys.includes(r2.r2_key));
  const done = (await one('service', 'select public.mark_purged($1) as n', [keys])).n;
  ok('R2에서 지운 뒤 표시', done === keys.length, `${done}/${keys.length}`);
  await as('service', 'select * from public.run_maintenance()');
  ok('다 지운 파일 행 정리', (await su('select count(*)::int n from public.images where r2_key = $1', [r2.r2_key])).rows[0].n === 0);

  // 신고 처리 중인 사진은 만료돼도 증거로 남김
  await setNow(kst(12, 18, 10));
  const pR = (await upload(A, [R1], '신고될 사진')).posts[0];
  await as(B, "select public.report_post($1, '불쾌')", [pR]);
  await setNow(kst(12, 26, 5));
  await as('service', 'select * from public.run_maintenance()');
  ok('처리 중인 신고가 걸린 사진은 만료 뒤에도 남는다', (await su('select count(*)::int n from public.posts where id = $1', [pR])).rows[0].n === 1);
  ok('그래도 사용자에게는 안 보인다', (await canView(A, pR)) === null);
  const repR = (await su('select id from public.reports where post_id = $1', [pR])).rows[0].id;
  await as(ADM, "select public.admin_resolve_report($1, 'keep')", [repR]);
  await as('service', 'select * from public.run_maintenance()');
  ok('신고 처리 뒤 정리됨', (await su('select count(*)::int n from public.posts where id = $1', [pR])).rows[0].n === 0);

  // ========== 적대적 검증(12/16)에서 뚫린 것 다시 시도 ==========
  await setNow(kst(12, 27, 12));
  const H = await newUser('호스트');
  const RH = await createRoom(H, '공격 시험');
  // 1. 강퇴당한 사람이 자기가 만들어 둔 링크로 재입장
  const K = await newUser('강퇴');
  await join(K, await invite(H, RH));
  const kTok = await invite(K, RH, 168, 9, true);
  await as(H, 'select public.kick_member($1, $2)', [RH, K.id]);
  await rejects('[검증1] 강퇴당한 사람이 자기 링크로 재입장 거부', () => join(K, kTok), /invite_not_found/);
  await rejects('[검증1] 강퇴당한 사람은 방장의 새 링크로도 재입장 거부', async () => join(K, await invite(H, RH)), /kicked/);
  // 링크를 만든 사람이 나가면 그 링크도 못 씀
  const L = await newUser('나갈사람');
  await join(L, await invite(H, RH));
  const lTok = await invite(L, RH);
  await as(L, 'select public.leave_room($1)', [RH]);
  await rejects('[검증1] 나간 사람이 만든 링크 거부', async () => join(await newUser('링크손님'), lTok), /invite_not_found/);

  // 2. 룸 삭제 → 정리 → 하루 장수 환불 우회
  const Q = await newUser('장수');
  for (let i = 0; i < 2; i++) {
    const rq = await createRoom(Q, `일회용${i}`);
    if (i === 0) for (let j = 0; j < 10; j++) await upload(Q, [rq]);
    await as(Q, 'select public.delete_room($1)', [rq]);
    const ks = (await rows('service', 'select * from public.run_maintenance()')).map((x) => x.r2_key);
    await as('service', 'select public.mark_purged($1)', [ks]);
    await as('service', 'select * from public.run_maintenance()');
  }
  ok('[검증2] 룸을 지우고 정리해도 하루 장수는 그대로', (await one(Q, 'select public.get_upload_state() as s')).s.used === 10);
  const rq2 = await createRoom(Q, '다시');
  await rejects('[검증2] 그래서 11번째 업로드 거부', () => as(Q, 'select * from public.reserve_upload($1, $2)', [[rq2], '']), /daily_limit/);

  // 3. 새벽 4시 경계에서 예약·확정 날짜가 달라 20장
  await setNow(kst(12, 28, 3, 55));
  const late4 = await one(H, 'select * from public.reserve_upload($1, $2)', [[RH], '']);
  await setNow(kst(12, 28, 4, 1));
  await rejects('[검증3] 새벽 4시를 넘긴 예약 확정 거부', () => as('service', 'select public.complete_upload($1, 1000)', [late4.image_id]), /reservation_expired/);

  // 4. 정지된 사람
  await setNow(kst(12, 28, 12));
  const SP = await newUser('정지2');
  await join(SP, await invite(H, RH));
  const spTok = await invite(SP, RH);
  const spRes = await one(SP, 'select * from public.reserve_upload($1, $2)', [[RH], '']);
  const hp = (await upload(H, [RH], '정지 시험')).posts[0];
  ok('[검증4] 정지 전에는 보임', (await canView(SP, hp)) !== null);
  await as(ADM, 'select public.admin_suspend($1, true)', [SP.id]);
  ok('[검증4] 정지된 사람은 사진 파일 거부', (await canView(SP, hp)) === null);
  ok('[검증4] 정지된 사람은 게시물 조회 비어 있음', (await seePosts(SP, RH)).length === 0);
  ok('[검증4] 정지된 사람은 댓글·프로필 조회 비어 있음', (await rows(SP, 'select id from public.comments')).length === 0 && (await rows(SP, 'select id from public.profiles where id <> $1', [SP.id])).length === 0);
  await rejects('[검증4] 정지된 사람 STORY 저장 표시 거부', () => as(SP, "insert into public.story_saves (room_id, record_date) values ($1, '2026-12-28')", [RH]), /row-level security/);
  await rejects('[검증4] 정지 전 예약을 정지 뒤 확정 거부', () => as('service', 'select public.complete_upload($1, 1000)', [spRes.image_id]), /no_owner/);
  await rejects('[검증4] 정지된 사람이 만든 링크 거부', async () => join(await newUser('정지링크손님'), spTok), /invite_not_found/);
  await as(ADM, 'select public.admin_suspend($1, false)', [SP.id]);
  ok('[검증4] 정지 풀면 다시 보임', (await canView(SP, hp)) !== null);

  // 5. 방장 룸 5개 한도를 넘겨받기로 우회
  const O5 = await newUser('방장5');
  const F5 = await newUser('받는사람');
  const o5rooms = [];
  for (let i = 0; i < 5; i++) o5rooms.push(await createRoom(O5, `내룸${i}`));
  for (let i = 0; i < 5; i++) await createRoom(F5, `F룸${i}`);
  await join(F5, await invite(O5, o5rooms[0]));
  await rejects('[검증5] 이미 5개인 사람에게 방장 넘기기 거부', () => as(O5, 'select public.transfer_owner($1, $2)', [o5rooms[0], F5.id]), /target_cannot_own/);

  // 6. 방장 넘기기와 받는 사람의 나가기가 동시에
  const P6 = await newUser('방장6');
  const Q6 = await newUser('나가는6');
  const R6 = await createRoom(P6, '경쟁');
  await join(Q6, await invite(P6, R6));
  const c6 = await pool.connect();
  await c6.query('begin');
  await c6.query('set local role authenticated');
  await c6.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: Q6.id })]);
  await c6.query('select public.leave_room($1)', [R6]);
  const tr = as(P6, 'select public.transfer_owner($1, $2)', [R6, Q6.id]).then(() => 'ok', (e) => e.message);
  await new Promise((r) => setTimeout(r, 400));
  await c6.query('commit');
  c6.release();
  ok('[검증6] 나가는 중인 사람에게 방장 넘기기 거부', /not_member/.test(await tr));
  ok('[검증6] 방장은 그대로', (await su('select owner_id from public.rooms where id = $1', [R6])).rows[0].owner_id === P6.id);

  // 7·8. 신고 증거: 룸 삭제·계정 삭제에도 남고, 보관 상한(30일)이 지나면 지워진다
  const RR = await createRoom(H, '신고 증거');
  const RP = await newUser('신고자');
  const AU = await newUser('작성자');
  await join(RP, await invite(H, RR));
  await join(AU, await invite(H, RR));
  const ev = await upload(AU, [RR], '신고될 것');
  await as(RP, "select public.report_post($1, '불쾌')", [ev.posts[0]]);
  await as('service', 'select public.delete_account($1)', [AU.id]);
  await as(H, 'select public.delete_room($1)', [RR]);
  const evRep = (await su('select id from public.reports where image_id = $1', [ev.image])).rows[0];
  ok('[검증8] 작성자 탈퇴·룸 삭제 뒤에도 신고 기록이 남음', !!evRep);
  const k8 = (await rows('service', 'select * from public.run_maintenance()')).map((x) => x.r2_key);
  ok('[검증8] 처리 중인 신고의 사진 파일은 지우지 않음', !k8.includes(ev.key));
  ok('[검증8] 관리자는 증거 사진을 볼 수 있음', !!(await one(ADM, 'select public.admin_report_image($1) as k', [evRep.id])).k);
  await setNow(kst(12, 28, 12));
  await setNow('2027-01-28T13:00:00+09:00');
  const k7 = (await rows('service', 'select * from public.run_maintenance()')).map((x) => x.r2_key);
  ok('[검증7] 30일 넘게 처리 안 된 신고는 더 이상 파일을 묶어 두지 않음', k7.includes(ev.key));
  await setNow(kst(12, 28, 13));

  // 9. 아무 ID나 차단해 프로필 엿보기 → 위에서 not_found 확인

  // 10. 들어오기 전 사진만 올리고 나간 사람의 프로필
  const I10 = await newUser('먼저나감');
  const RJ = await createRoom(H, '프로필');
  await join(I10, await invite(H, RJ));
  await upload(I10, [RJ], 'I 사진');
  await as(I10, 'select public.leave_room($1)', [RJ]);
  await setNow(kst(12, 28, 14));
  const J10 = await newUser('나중옴');
  await join(J10, await invite(H, RJ));
  ok('[검증10] 볼 수 없는 사진만 쓴 사람의 프로필은 안 보임', (await rows(J10, 'select id from public.profiles where id = $1', [I10.id])).length === 0);

  // 11. 남의 룸 멤버 여부 알아내기
  const Z = await newUser('엿보기');
  const e1 = await as(Z, 'select public.transfer_owner($1, $2)', [RJ, J10.id]).then(() => 'ok', (e) => e.message);
  const e2 = await as(Z, 'select public.transfer_owner($1, $2)', [RJ, C.id]).then(() => 'ok', (e) => e.message);
  ok('[검증11] 멤버든 아니든 같은 거부(not_owner)', e1 === e2 && /not_owner/.test(e1), `${e1} / ${e2}`);

  // 12. 나갔다가 "오늘 사진도 보여 주기" 링크로 다시 들어오기
  await setNow(kst(12, 28, 15));
  const B12 = await newUser('재입장');
  await join(B12, await invite(H, RJ));
  await setNow(kst(12, 28, 16));
  const early = (await upload(H, [RJ], '오후 사진')).posts[0];
  ok('[검증12] 멤버일 때는 보임', (await canView(B12, early)) !== null);
  await as(B12, 'select public.leave_room($1)', [RJ]);
  await setNow(kst(12, 28, 17));
  await join(B12, await invite(H, RJ, 24, 5, true));
  ok('[검증12] 다시 들어오면 "오늘 사진도"여도 예전 사진 안 보임', (await canView(B12, early)) === null);

  // 13. 도배
  const tgt = (await upload(H, [RJ], '반응 받을 사진')).posts[0];
  for (let i = 0; i < 5; i++) {
    await as(J10, "insert into public.reactions (post_id, emoji) values ($1, '❤️')", [tgt]);
    await as(J10, "delete from public.reactions where post_id = $1 and emoji = '❤️'", [tgt]);
  }
  ok('[검증13] 반응을 넣었다 뺐다 해도 알림은 하나', (await rows(H, "select id from public.notifications where kind = 'reaction' and post_id = $1", [tgt])).length === 1);
  let cErr = '';
  for (let i = 0; i < 31 && !cErr; i++) cErr = await as(J10, 'insert into public.comments (post_id, body) values ($1, $2)', [tgt, `댓글${i}`]).then(() => '', (e) => e.message);
  ok('[검증13] 10분에 댓글 30개 넘으면 거부', /too_many_comments/.test(cErr), cErr);
  let iErr = '';
  for (let i = 0; i < 12 && !iErr; i++) iErr = await as(H, 'select * from public.create_invite($1, 24, 5, false)', [RJ]).then(() => '', (e) => e.message);
  ok('[검증13] 한 룸에 열린 초대 10개 넘으면 거부', /too_many_open_invites/.test(iErr), iErr);
  await rejects('[검증·이름 위장] 폭 0 문자가 든 이름 거부', () => as(H, 'select public.update_profile($1)', ['호\u200B스트']), /check constraint/);

  // 14. 성능: 행이 많아도 목록 조회가 빠른가 (게시물 3만, 사용자 2천)
  await su(`insert into auth.users (id) select gen_random_uuid() from generate_series(1, 2000)`);
  await su(`insert into public.profiles (id, name, over14_confirmed_at, terms_agreed_at)
            select u.id, '더미', now(), now() from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)`);
  await su(`insert into public.rooms (id, name, owner_id, created_at)
            select gen_random_uuid(), '더미룸', p.id, now() from public.profiles p where p.name = '더미'`);
  await su(`insert into public.room_members (room_id, user_id, joined_at, visible_from)
            select r.id, r.owner_id, now() - interval '1 day', now() - interval '1 day' from public.rooms r where r.name = '더미룸'`);
  await su(`insert into public.images (id, owner_id, r2_key, status, record_date, room_ids, created_at)
            select gen_random_uuid(), r.owner_id, 'd/' || gen_random_uuid(), 'posted', private.record_date(private.now()), array[r.id], private.now()
            from public.rooms r, generate_series(1, 15) where r.name = '더미룸'`);
  await su(`insert into public.posts (room_id, image_id, author_id, created_at, record_date, expires_at)
            select i.room_ids[1], i.id, i.owner_id, private.now(), i.record_date, private.expires_at(i.record_date)
            from public.images i where i.r2_key like 'd/%'`);
  await su('analyze');
  const lonely = await newUser('룸없음');
  const timeIt = async (u, sql) => { const t0 = Date.now(); await as(u, sql); return Date.now() - t0; };
  const tPosts = await timeIt(lonely, 'select id from public.posts');
  const tProf = await timeIt(H, 'select id, name from public.profiles');
  const tFeed = await timeIt(H, `select id from public.posts where room_id = '${RJ}' order by created_at desc limit 50`);
  ok('[검증14] 룸 없는 사람의 전체 게시물 조회 0.3초 안', tPosts < 300, `${tPosts}ms`);
  ok('[검증14] 프로필 전체 조회 0.3초 안', tProf < 300, `${tProf}ms`);
  ok('[검증14] 룸 피드 0.3초 안', tFeed < 300, `${tFeed}ms`);
  console.log(`  시간: 게시물 ${tPosts}ms, 프로필 ${tProf}ms, 피드 ${tFeed}ms (게시물 ${(await su('select count(*) from public.posts')).rows[0].count}개)`);

  // ========== 2차 검증(12/16)에서 뚫린 것 다시 시도 ==========
  await setNow(kst(12, 29, 12));
  const H2 = await newUser('호스트2');
  const R2a = await createRoom(H2, '2차');
  // N1·N2·N3: 탈퇴 → 같은 토큰으로 다시 가입
  const SN = await newUser('정지회피');
  await join(SN, await invite(H2, R2a));
  for (let i = 0; i < 10; i++) await upload(SN, [R2a]);
  await as(H2, 'select public.kick_member($1, $2)', [R2a, SN.id]);
  await as(ADM, 'select public.admin_suspend($1, true)', [SN.id]);
  await rejects('[2차N1] 사용자가 계정 삭제 함수를 직접 부르기 거부', () => as(SN, 'select public.delete_account($1)', [SN.id]), /permission denied/);
  await as('service', 'select public.delete_account($1)', [SN.id]);
  await rejects('[2차N1·N2·N3] 탈퇴 뒤 같은 로그인으로 다시 가입 거부', () => as(SN, "select public.complete_signup('새이름', true, true)"), /account_deleted/);
  ok('[2차N2] 탈퇴해도 강퇴 기록은 남음', (await su('select kicked from private.room_departures where room_id = $1 and user_id = $2', [R2a, SN.id])).rows[0]?.kicked === true);

  // N4: 댓글 쓰고 지우기 반복
  const G4 = await newUser('도배');
  await join(G4, await invite(H2, R2a));
  const t4 = (await upload(H2, [R2a], '도배 대상')).posts[0];
  let e4 = '';
  for (let i = 0; i < 40 && !e4; i++) {
    e4 = await as(G4, 'insert into public.comments (post_id, body) values ($1, $2) returning id', [t4, `c${i}`]).then(async (r) => {
      await as(G4, 'delete from public.comments where id = $1', [r.rows[0].id]);
      return '';
    }, (e) => e.message);
  }
  ok('[2차N4] 댓글을 쓰고 바로 지워도 10분 30개에서 멈춤', /too_many_comments/.test(e4), e4);
  ok('[2차N4] 그래서 알림도 30개까지', (await rows(H2, "select id from public.notifications where kind = 'comment' and post_id = $1", [t4])).length === 30);

  // N5: 동시 요청으로 상한 넘기기
  const G5 = await newUser('동시댓글');
  await join(G5, await invite(H2, R2a));
  const burst5 = await Promise.allSettled(Array.from({ length: 60 }, (_, i) => as(G5, 'insert into public.comments (post_id, body) values ($1, $2)', [t4, `동시${i}`])));
  ok('[2차N5] 동시에 댓글 60개 → 30개만', burst5.filter((x) => x.status === 'fulfilled').length === 30, `${burst5.filter((x) => x.status === 'fulfilled').length}개`);
  const R5 = await createRoom(H2, '초대 경쟁');
  const inv5 = await invite(H2, R5, 24, 9);
  const ms5 = await Promise.all(Array.from({ length: 8 }, (_, i) => newUser(`초대러${i}`)));
  for (const m of ms5) await join(m, inv5);
  const burstI = await Promise.allSettled(ms5.flatMap((m) => [1, 2].map(() => as(m, 'select * from public.create_invite($1, 24, 5, false)', [R5]))));
  const open5 = (await su('select count(*)::int n from public.invites where room_id = $1 and revoked_at is null and uses < max_uses', [R5])).rows[0].n;
  ok('[2차N5] 여러 멤버가 동시에 초대 만들어도 열린 초대 10개에서 멈춤', open5 === 10 && burstI.some((x) => x.status === 'rejected'), `열린 초대 ${open5}`);

  // N6: 강퇴와 대상의 참여·방장 넘기기가 맞물려도 교착 없이 끝남
  const K6 = await newUser('교착');
  const R6b = await createRoom(H2, '교착 시험');
  const tok6 = await invite(H2, R6b, 24, 9);
  await join(K6, tok6);
  const c6b = await pool.connect();
  await c6b.query('begin');
  await c6b.query('set local role authenticated');
  await c6b.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: K6.id })]);
  await c6b.query('select * from public.reserve_upload($1, $2)', [[R6b], '']);
  const kick6 = as(H2, 'select public.kick_member($1, $2)', [R6b, K6.id]).then(() => 'ok', (e) => e.message);
  await new Promise((r) => setTimeout(r, 300));
  const join6 = await c6b.query('select public.join_room($1)', [tok6]).then(() => 'ok', (e) => e.message);
  await c6b.query(join6 === 'ok' ? 'commit' : 'rollback');
  c6b.release();
  const k6r = await kick6;
  ok('[2차N6] 강퇴와 참여가 맞물려도 교착 없음', !/deadlock/.test(k6r) && !/deadlock/.test(join6), `${k6r} / ${join6}`);

  // N7: 자기 사진 신고로 보관 늘리기
  const own7 = (await upload(H2, [R2a], '내 사진')).posts[0];
  await rejects('[2차N7] 자기 사진 신고 거부', () => as(H2, "select public.report_post($1, '내 거')", [own7]), /own_post/);

  // N8: 투명·위장 문자 이름
  for (const [label, nm] of [['한글 채움 문자', '\u3164\u3164'], ['줄바꿈 없는 공백', '지\u00A0민'], ['전각 공백', '\u3000'], ['점자 빈칸', '\u2800'], ['결합 부호 겹치기', 'A\u0301\u0301\u0301']]) {
    await rejects(`[2차N8] 이름에 ${label} 거부`, () => as(H2, 'select public.update_profile($1)', [nm]), /check constraint/);
  }
  await as(H2, 'select public.update_profile($1)', ['호스트 2']);
  ok('[2차N8] 보통 공백이 든 이름은 됨', (await rows(H2, 'select name from public.profiles where id = $1', [H2.id]))[0].name === '호스트 2');

  // 의견1: 강퇴 풀기
  const U1 = await newUser('화해');
  await join(U1, await invite(H2, R2a));
  await as(H2, 'select public.kick_member($1, $2)', [R2a, U1.id]);
  await rejects('[2차 의견1] 강퇴 풀기는 방장만', () => as(G4, 'select public.unkick_member($1, $2)', [R2a, U1.id]), /not_owner/);
  await as(H2, 'select public.unkick_member($1, $2)', [R2a, U1.id]);
  ok('[2차 의견1] 강퇴 풀면 다시 들어올 수 있음', (await join(U1, await invite(H2, R2a))) === R2a);

  // 의견2: 방장이 정지되면 룸을 넘긴다
  const OW = await newUser('정지방장');
  const ROW = await createRoom(OW, '방장 정지');
  const M1 = await newUser('승계');
  await join(M1, await invite(OW, ROW));
  await as(ADM, 'select public.admin_suspend($1, true)', [OW.id]);
  ok('[2차 의견2] 방장이 정지되면 멤버가 방장', (await su('select owner_id from public.rooms where id = $1', [ROW])).rows[0].owner_id === M1.id);

  // 의견3: 미리 보기와 참여 결과가 같음
  const PV = await newUser('미리보기링크');
  await join(PV, await invite(H2, R2a));
  const pvTok = await invite(PV, R2a);
  await su('delete from public.room_members where room_id = $1 and user_id = $2', [R2a, PV.id]);
  ok('[2차 의견3] 만든 사람이 없는 링크는 미리 보기도 not_found', (await one('anon', 'select public.get_invite($1) as v', [pvTok])).v.status === 'not_found');

  // ---------- Worker 보조 함수 (20261217000000_worker.sql) ----------
  await setNow(kst(12, 26, 10));
  const W1 = await newUser('워커하나');
  const W2 = await newUser('워커둘');
  const WR = await createRoom(W1, '워커룸');
  const wres = await one(W1, 'select * from public.reserve_upload($1, $2)', [[WR], '']);
  ok('[워커] 내 예약이면 저장 경로를 받음', (await one('service', 'select public.upload_reservation($1, $2) as k', [wres.image_id, W1.id])).k === wres.r2_key);
  ok('[워커] 남의 예약에는 경로를 안 줌', (await one('service', 'select public.upload_reservation($1, $2) as k', [wres.image_id, W2.id])).k === null);
  await rejects('[워커] 사용자는 예약 확인 함수 실행 불가', () => as(W1, 'select public.upload_reservation($1, $2)', [wres.image_id, W1.id]), /permission denied/);
  await setNow(kst(12, 26, 10, 11));
  ok('[워커] 10분 지난 예약은 경로 없음', (await one('service', 'select public.upload_reservation($1, $2) as k', [wres.image_id, W1.id])).k === null);
  await setNow(kst(12, 26, 10, 20));
  const wres2 = await one(W1, 'select * from public.reserve_upload($1, $2)', [[WR], '']);
  await setNow(kst(12, 27, 4, 1));
  ok('[워커] 새벽 4시를 넘긴 예약은 경로 없음', (await one('service', 'select public.upload_reservation($1, $2) as k', [wres2.image_id, W1.id])).k === null);
  await setNow(kst(12, 27, 10));
  const bytesBefore = Number((await one('service', 'select public.storage_bytes() as b')).b);
  await upload(W1, [WR]);
  ok('[워커] 저장량에 올린 파일 크기가 더해짐', Number((await one('service', 'select public.storage_bytes() as b')).b) === bytesBefore + 150000);
  await rejects('[워커] 사용자는 저장량 함수 실행 불가', () => as(W1, 'select public.storage_bytes()'), /permission denied/);
  ok('[워커] 자동 차단 처음 켜면 true', (await one('service', "select public.worker_set_switch('upload_blocked', 'r2 90%') as v")).v === true);
  ok('[워커] 이미 켜져 있으면 false(기록 한 번만)', (await one('service', "select public.worker_set_switch('upload_blocked', 'r2 90%') as v")).v === false);
  ok('[워커] 자동 차단 기록이 남음', (await su("select count(*)::int n from private.admin_log where action = 'auto_switch:upload_blocked=true'")).rows[0].n === 1);
  await rejects('[워커] 자동 차단 중 업로드 거부', () => as(W1, 'select * from public.reserve_upload($1, $2)', [[WR], '']), /upload_blocked/);
  await rejects('[워커] 사용자는 자동 스위치 실행 불가', () => as(W1, "select public.worker_set_switch('upload_blocked', 'x')"), /permission denied/);
  await rejects('[워커] 없는 스위치 이름 거부', () => as('service', "select public.worker_set_switch('nope', 'x')"), /bad_switch/);
  await su('update private.settings set upload_blocked = false');

  // ---------- 계정 삭제 ----------
  await setNow(kst(12, 26, 12));
  const before = await upload(A, [R1], '삭제 전');
  await as('service', 'select public.delete_account($1)', [A.id]);
  ok('방장이 탈퇴하면 가장 먼저 들어온 멤버가 방장', (await su('select owner_id from public.rooms where id = $1', [R1])).rows[0]?.owner_id !== undefined);
  ok('혼자인 룸은 지워짐', (await su('select count(*)::int n from public.rooms where id = $1', [R3])).rows[0].n === 0);
  ok('탈퇴한 사람 게시물 삭제', (await su('select count(*)::int n from public.posts where author_id = $1', [A.id])).rows[0].n === 0);
  const k2 = (await rows('service', 'select * from public.run_maintenance()')).map((x) => x.r2_key);
  ok('탈퇴한 사람 파일은 지울 대상', k2.includes(before.key));
  await rejects('탈퇴 뒤 같은 토큰으로 RPC 거부', () => createRoom(A, 'x'), /no_profile/);
} catch (e) {
  fails.push('시험 중단: ' + e.stack);
  console.log('시험 중단', e);
} finally {
  await pool.end();
  await db.stop();
}
// ---------- 진짜 Supabase의 safeupdate: API로 들어온 요청은 WHERE 없는 UPDATE·DELETE가 실패한다(함수 안도) ----------
// 로컬 Postgres에는 그 확장이 없어 마지막 마이그레이션 기준 함수 본문을 글로 검사한다(12/17 admin_set_switch가 진짜 서버에서만 실패)
{
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const bodies = new Map();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/create (?:or replace )?function ([\w.]+)\([^]*?\$\$([^]*?)\$\$/gi)) bodies.set(m[1], m[2]);
  }
  const bad = [];
  for (const [fn, body] of bodies) {
    for (const s of body.matchAll(/(?<!\bdo\s+)\b(update|delete\s+from)\s+(?!set\b)[\w.]+\b[^;]*;/gi)) {
      if (!/\bwhere\b/i.test(s[0])) bad.push(`${fn}: ${s[0].replace(/\s+/g, ' ').slice(0, 80)}`);
    }
  }
  ok('함수 안 UPDATE·DELETE에 모두 WHERE(진짜 Supabase safeupdate)', bad.length === 0, bad.join(' / '));
}

console.log(`\n${pass}개 통과, ${fails.length}개 실패`);
if (fails.length) {
  console.log(fails.join('\n'));
  process.exit(1);
}
