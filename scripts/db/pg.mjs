// 로컬 시험용 진짜 Postgres 17을 띄우고 Supabase 흉내 + 마이그레이션을 입힌다.
// embedded-postgres·pg는 저장소에 넣지 않았다: DB_TOOLS=<embedded-postgres와 pg를 설치한 폴더>
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tools = process.env.DB_TOOLS;
if (!tools) throw new Error('DB_TOOLS 폴더를 지정하세요 (npm i embedded-postgres@17 pg 한 곳)');
const req = createRequire(join(tools, 'package.json'));
const EmbeddedPostgres = (await import(req.resolve('embedded-postgres'))).default;
export const pg = req('pg');

export async function startDb({ port = 54329 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'roovi-pg-'));
  const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'pw', port, persistent: false, onLog: () => {}, onError: () => {} });
  await server.initialise();
  await server.start();
  await server.createDatabase('roovi');
  const conn = (user) => ({ host: 'localhost', port, user, password: 'pw', database: 'roovi' });
  const su = new pg.Client(conn('postgres'));
  await su.connect();
  await su.query(readFileSync(join(here, 'supabase-stub.sql'), 'utf8'));
  const mig = new pg.Client(conn('migrator'));
  await mig.connect();
  const migDir = join(here, '../../supabase/migrations');
  for (const f of readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) {
    await mig.query(readFileSync(join(migDir, f), 'utf8'));
  }
  await mig.end();
  const stop = async () => {
    await su.end();
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  };
  return { su, conn, stop };
}
