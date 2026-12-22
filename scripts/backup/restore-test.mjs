// 백업 되살리기 시험 (12/22): 운영 DB는 건드리지 않고, 이 PC의 임시 Postgres 17에 백업 파일을 되살려 본다.
//   DB_TOOLS=~/tools/roovi-db node scripts/backup/restore-test.mjs [백업 파일]   (없으면 ~/roovi-backup의 가장 새 파일)
// A. 문서에 적어 둔 예전 방법(pg_restore --clean, 표를 지우고 다시 만듦) → 권한(누가 읽고 부를 수 있는지)이 남는지
// B. 권장 방법: 마이그레이션으로 표·권한을 새로 만들고 → 백업에서 데이터만 넣기 → 행 수·권한·로그인 사용자 동작을 운영과 비교
// 운영 DB에는 읽기(행 수·권한 목록)만 한다
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const req = createRequire(join(process.env.DB_TOOLS, 'package.json'));
const EmbeddedPostgres = (await import(req.resolve('embedded-postgres'))).default;
const pg = req('pg');
const PGBIN = join(homedir(), 'tools/pg17/usr/lib/postgresql/17/bin');
const PGLIB = join(homedir(), 'tools/pg17/usr/lib/x86_64-linux-gnu');
const backupDir = join(homedir(), 'roovi-backup');
const file = process.argv[2] ?? join(backupDir, readdirSync(backupDir).filter((f) => /^roovi-.*\.dump$/.test(f)).sort().at(-1));
const PROD = readFileSync(join(root, 'supabase/.env.db.local'), 'utf8').match(/^SUPABASE_DB_URL=(.*)$/m)[1].trim();
const PORT = 54341;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { cond ? pass++ : fail++; console.log(`${cond ? '통과' : '실패'} ${name}${cond || !detail ? '' : ' :: ' + detail}`); };
const restore = (db, args, extraEnv = {}) => {
  try {
    execFileSync(join(PGBIN, 'pg_restore'), [...args, '-d', `postgresql://postgres:pw@localhost:${PORT}/${db}`, file], { env: { ...process.env, LD_LIBRARY_PATH: PGLIB, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    return '';
  } catch (e) {
    return String(e.stderr ?? e).split('\n').filter((l) => /error/i.test(l)).slice(0, 6).join(' | ');
  }
};
const MIGS = readdirSync(join(root, 'supabase/migrations')).filter((x) => x.endsWith('.sql')).sort().map((f) => readFileSync(join(root, 'supabase/migrations', f), 'utf8'));
const STUB = readFileSync(join(root, 'scripts/db/supabase-stub.sql'), 'utf8');

// 권한 목록: public·private의 표·함수마다 anon·authenticated·service_role이 무엇을 할 수 있는지
const PRIV_SQL = `
  select 'table ' || n.nspname || '.' || c.relname || ' ' || r.r || ' ' ||
    has_table_privilege(r.r, c.oid, 'select') || has_table_privilege(r.r, c.oid, 'insert') || has_table_privilege(r.r, c.oid, 'update') || has_table_privilege(r.r, c.oid, 'delete') as k
  from pg_class c join pg_namespace n on n.oid = c.relnamespace, (values ('anon'), ('authenticated'), ('service_role')) r(r)
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'v')
  union all
  select 'func ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || r.r || ' ' || has_function_privilege(r.r, p.oid, 'execute')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace, (values ('anon'), ('authenticated'), ('service_role')) r(r)
  where n.nspname in ('public', 'private')
  union all
  select 'rls ' || n.nspname || '.' || c.relname || ' ' || c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
  order by 1`;
const COUNT_TABLES = ['auth.users', 'auth.identities', 'public.profiles', 'public.rooms', 'public.room_members', 'public.invites', 'public.images', 'public.posts', 'public.reactions', 'public.comments', 'public.blocks', 'public.reports', 'public.notifications', 'public.story_picks', 'private.push_subs', 'private.notify_prefs', 'private.r2_trash', 'private.admins', 'private.settings', 'private.activity_days'];

async function q(conn, sql) {
  const c = new pg.Client(conn);
  await c.connect();
  try {
    return (await c.query(sql)).rows;
  } finally {
    await c.end();
  }
}
const local = (db, user = 'postgres') => ({ host: 'localhost', port: PORT, user, password: 'pw', database: db });

console.log('백업 파일:', file.split('/').at(-1));
const prod = { connectionString: PROD, ssl: { rejectUnauthorized: false } };
const prodPriv = (await q(prod, PRIV_SQL)).map((r) => r.k);
const counts = async (conn) => {
  const out = {};
  for (const t of COUNT_TABLES) out[t] = Number((await q(conn, `select count(*)::int n from ${t}`))[0].n);
  return out;
};
const prodCounts = await counts(prod);

const dir = mkdtempSync(join(tmpdir(), 'roovi-restore-'));
const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'pw', port: PORT, persistent: false, onLog: () => {}, onError: () => {} });
await server.initialise();
await server.start();
try {
  // ---------- A. 예전 방법: 표·함수가 있는 DB에 --clean으로 덮기 ----------
  await server.createDatabase('roovi');
  {
    const su = new pg.Client(local('roovi'));
    await su.connect();
    await su.query(STUB);
    await su.end();
    const mig = new pg.Client(local('roovi', 'migrator'));
    await mig.connect();
    for (const m of MIGS) await mig.query(m);
    await mig.end();
    restore('roovi', ['--clean', '--if-exists', '--no-owner', '-n', 'public', '-n', 'private']);
    const after = new Set((await q(local('roovi'), PRIV_SQL)).map((r) => r.k));
    // 예전 방법은 잘못된 방법이라는 것을 확인: 사용자 권한이 운영과 달라져야(=위험) 이 항목이 "통과"
    const lost = prodPriv.filter((k) => !/ service_role /.test(k) && !after.has(k));
    ok('A. 예전 방법(--clean)은 쓰면 안 됨을 확인: 사용자 권한이 운영과 달라짐', lost.length > 0, '');
    console.log(`   예전 방법으로 되살리면 사용자 권한 ${lost.length}개가 운영과 다름(예: ${lost.slice(0, 2).join(' / ')})`);
  }

  // ---------- B. 권장 방법: 마이그레이션 → 데이터만 ----------
  await server.createDatabase('fresh');
  try {
    // Supabase 새 프로젝트처럼: 역할 + auth 표(백업의 auth 구조 그대로)
    const su = new pg.Client(local('fresh'));
    await su.connect();
    await su.query('create schema auth');
    await su.end();
    const authErr = restore('fresh', ['--schema-only', '--no-owner', '--no-privileges', '-n', 'auth']);
    const su2 = new pg.Client(local('fresh'));
    await su2.connect();
    // supabase-stub.sql에서 역할 만들기·auth 표를 뺀 나머지(Supabase 기본 권한)
    await su2.query(`grant create on database fresh to migrator; grant create, usage on schema public to migrator;
      grant usage on schema public to anon, authenticated, service_role;
      alter default privileges for role migrator in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges for role migrator in schema public grant all on functions to anon, authenticated, service_role;
      alter default privileges for role migrator in schema public grant all on sequences to anon, authenticated, service_role;
      grant usage on schema auth to anon, authenticated, service_role, migrator;
      grant select, references on auth.users to migrator; grant select on auth.identities to migrator;
      grant all on auth.users, auth.identities to service_role;`);
    await su2.end();
    ok('B1. 새 DB에 로그인 계정 표(auth) 구조 만들기', !authErr, authErr);
    const mig = new pg.Client(local('fresh', 'migrator'));
    await mig.connect();
    let migErr = '';
    for (const m of MIGS) await mig.query(m).catch((e) => { migErr ||= e.message; });
    await mig.end();
    ok('B2. 마이그레이션으로 표·함수·권한 만들기', !migErr, migErr);
    // 마이그레이션이 미리 넣어 두는 한 줄짜리 표(운영 설정·시계)는 비워야 백업 값이 들어간다(12/22 시험에서 발견: 안 비우면 운영 설정이 기본값으로 남음)
    await q(local('fresh'), 'delete from private.settings; delete from private.clock;');
    // 데이터를 넣는 동안 트리거(알림 만들기·댓글 수 제한 등)를 끈다. Supabase에서도 되는 방법(슈퍼유저 불필요): session_replication_role=replica
    const dataErr = restore('fresh', ['--data-only', '--no-owner', '-n', 'auth', '-n', 'public', '-n', 'private'], { PGOPTIONS: '-c session_replication_role=replica' });
    ok('B3. 백업에서 데이터만 넣기', !dataErr, dataErr);

    const got = await counts(local('fresh'));
    const diff = COUNT_TABLES.filter((t) => got[t] !== prodCounts[t]).map((t) => `${t} 운영 ${prodCounts[t]} / 되살림 ${got[t]}`);
    const prodSettings = JSON.stringify((await q(prod, 'select * from private.settings'))[0]);
    const gotSettings = JSON.stringify((await q(local('fresh'), 'select * from private.settings'))[0]);
    ok('B3-1. 운영 설정(스위치·한도)이 백업 값 그대로', prodSettings === gotSettings, `운영 ${prodSettings} / 되살림 ${gotSettings}`);
    ok(`B4. 행 수가 운영과 같다(표 ${COUNT_TABLES.length}개)`, diff.length === 0, diff.join(', '));
    console.log('   행 수:', COUNT_TABLES.map((t) => `${t.split('.')[1]} ${got[t]}`).join(', '));

    const after = new Set((await q(local('fresh'), PRIV_SQL)).map((r) => r.k));
    // 서버 전용 역할(service_role) 권한은 Supabase 기본 권한과 시험용 흉내가 달라 비교에서 뺀다(같은 마이그레이션을 Supabase에 입히면 운영과 같아짐)
    const userPriv = prodPriv.filter((k) => !/ service_role /.test(k));
    const lost = userPriv.filter((k) => !after.has(k));
    console.log(`   (참고) 서버 전용 역할 권한 차이 ${prodPriv.filter((k) => / service_role /.test(k) && !after.has(k)).length}개는 시험 환경 차이`);
    if (process.env.SHOW_DIFF) console.log('DIFF', JSON.stringify(lost));
    ok(`B5. 사용자(비로그인·로그인) 권한이 운영과 같다(${userPriv.length}개)`, lost.length === 0, `다른 것 ${lost.length}개, 예: ${lost.slice(0, 3).join(' / ')}`);

    // 로그인한 사용자처럼: 내 정보·내 룸·업로드 상태가 나오는지
    const c = new pg.Client(local('fresh', 'authenticator'));
    await c.connect();
    const users = (await q(local('fresh'), `select m.user_id from public.room_members m join public.profiles p on p.id = m.user_id where p.suspended_at is null group by m.user_id order by count(*) desc limit 1`));
    const uid = users[0]?.user_id;
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    const me = (await c.query('select public.get_me() as v')).rows[0].v;
    const rooms = (await c.query('select count(*)::int n from public.rooms')).rows[0].n;
    const state = (await c.query('select public.get_upload_state() as v')).rows[0].v;
    await c.query('rollback');
    await c.end();
    const prodRooms = Number((await q(prod, `select count(*)::int n from public.room_members where user_id = '${uid}'`))[0].n);
    ok('B6. 되살린 DB에서 사용자로 로그인한 것처럼 내 정보·내 룸·올리기 상태가 나온다', !!me && rooms === prodRooms && state?.limit > 0, JSON.stringify({ me: !!me, rooms, prodRooms, state }));

    // 정리 작업도 도는지(되살린 뒤 한 번 돌려 지워졌어야 할 것을 지우라고 문서에 적어 둠)
    const purge = await q(local('fresh'), 'set role service_role; select count(*)::int n from public.run_maintenance()').catch((e) => e.message);
    ok('B7. 되살린 DB에서 정기 정리 작업이 돈다', Array.isArray(purge) || typeof purge !== 'string', String(purge));
  } catch (e) {
    ok('B. 진행', false, String(e.message ?? e).slice(0, 300));
  }
} finally {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${pass}개 통과, ${fail}개 실패`);
process.exit(fail ? 1 : 0);
