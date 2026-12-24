// ※ 12/24: 계정 A·B·C는 이미 있음(T에이·T비·T씨). 다시 돌리지 않는다(docs/07-handoff.md 5절)
// 개발용 Supabase에 시험 계정 A·B·C를 만든다(03-phase0 A-1). 메일 발송 없음.
// 실행: SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/dev-users.mjs
//   서비스 키는 대화에 붙이지 말고 터미널에서 직접 넣는다. 출력된 EXPO_PUBLIC_DEV_LOGINS 줄을 .env에 넣는다.
// 개발용 프로젝트에만 쓴다(운영 프로젝트에 시험 계정을 만들지 않는다).
import { randomBytes } from 'node:crypto';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error('SUPABASE_URL, SUPABASE_SECRET_KEY 가 필요해요');
  process.exit(1);
}
const headers = key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
const out = [];
for (const who of ['a', 'b', 'c']) {
  const email = `dev-${who}@roovi.test`;
  const password = randomBytes(18).toString('base64url');
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (res.ok) out.push(`${email}:${password}`);
  else if (res.status === 422) {
    // 이미 있으면 비밀번호만 새로
    const list = await (await fetch(`${url}/auth/v1/admin/users?per_page=1000`, { headers })).json();
    const u = list.users?.find((x) => x.email === email);
    if (!u) throw new Error(`${email} 찾기 실패`);
    const up = await fetch(`${url}/auth/v1/admin/users/${u.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (!up.ok) throw new Error(`${email} 비밀번호 바꾸기 실패 ${up.status}`);
    out.push(`${email}:${password}`);
  } else throw new Error(`${email} 만들기 실패 ${res.status}`);
}
console.log(`EXPO_PUBLIC_DEV_LOGINS=${out.join(',')}`);
