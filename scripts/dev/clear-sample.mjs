// 샘플 계정(sample-*@roovi.test) 지우기: 진짜 탈퇴 흐름(Worker DELETE /account)으로 지워 사진 파일도 정리된다
// 사용: node scripts/dev/clear-sample.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { createClient } = createRequire(join(root, 'package.json'))('@supabase/supabase-js');
const rd = (f) => Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const env = rd(join(root, '.env')), dv = rd(join(root, 'worker/.dev.vars'));
const SB = env.EXPO_PUBLIC_SUPABASE_URL, KEY = env.EXPO_PUBLIC_SUPABASE_KEY, SECRET = dv.SUPABASE_SECRET_KEY, W = env.EXPO_PUBLIC_WORKER_URL;
const adminH = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

const list = await (await fetch(`${SB}/auth/v1/admin/users?per_page=1000`, { headers: adminH })).json();
const samples = (list.users ?? []).filter((u) => /^sample-\d+@roovi\.test$/.test(u.email ?? ''));
console.log('샘플 계정', samples.length, '명');
for (const u of samples) {
  // 비밀번호를 새로 정해 로그인한 뒤 앱과 같은 탈퇴(방장 룸 넘김·사진 정리 포함)
  const password = 'S-' + randomBytes(12).toString('base64url');
  await fetch(`${SB}/auth/v1/admin/users/${u.id}`, { method: 'PUT', headers: adminH, body: JSON.stringify({ password }) });
  const sb = createClient(SB, KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email: u.email, password });
  if (error) { console.log(u.email, '로그인 실패', error.message); continue; }
  const res = await fetch(`${W}/account`, { method: 'DELETE', headers: { Origin: 'http://localhost:8095', Authorization: `Bearer ${data.session.access_token}` } });
  if (res.status !== 204) {
    // 앱 프로필이 없는 등으로 탈퇴가 안 되면 로그인 계정만 지운다
    await fetch(`${SB}/auth/v1/admin/users/${u.id}`, { method: 'DELETE', headers: adminH });
  }
  console.log(u.email, res.status === 204 ? '탈퇴' : `로그인 계정만 지움(${res.status})`);
}
