// 진짜 Supabase DB에 supabase/migrations를 순서대로 입힌다(아직 안 입힌 것만).
// 기록은 Supabase CLI와 같은 표(supabase_migrations.schema_migrations)에 남겨, 나중에 CLI로 바꿔도 이어진다.
// 사용: DB_TOOLS=~/tools/roovi-db node scripts/db/apply-remote.mjs
//   접속 주소는 supabase/.env.db.local의 SUPABASE_DB_URL(저장소에 안 올라감)
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tools = process.env.DB_TOOLS;
if (!tools) throw new Error('DB_TOOLS 폴더를 지정하세요 (pg를 설치한 곳)');
const pg = createRequire(join(tools, 'package.json'))('pg');

const envFile = readFileSync(join(here, '../../supabase/.env.db.local'), 'utf8');
const url = envFile.match(/^SUPABASE_DB_URL=(.+)$/m)?.[1]?.trim();
if (!url) throw new Error('supabase/.env.db.local에 SUPABASE_DB_URL이 없습니다');

const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await db.connect();
await db.query(`create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`);
const done = new Set((await db.query('select version from supabase_migrations.schema_migrations')).rows.map((r) => r.version));

const migDir = join(here, '../../supabase/migrations');
for (const f of readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) {
  const [version, ...rest] = f.replace(/\.sql$/, '').split('_');
  if (done.has(version)) { console.log('이미 입힘', f); continue; }
  const sql = readFileSync(join(migDir, f), 'utf8');
  await db.query('begin');
  try {
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)', [version, rest.join('_'), [sql]]);
    await db.query('commit');
    console.log('입힘', f);
  } catch (e) {
    await db.query('rollback');
    console.error('실패', f, e.message);
    process.exitCode = 1;
    break;
  }
}
await db.end();
