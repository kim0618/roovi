// 시험 계정 세션을 파일로 만든다(비밀번호를 바꾸지 않아 폰 로그인이 유지됨). 관리 키로 일회용 로그인 링크 → 세션.
// 값은 화면에 찍지 않고 파일로만: node scripts/dev/make-session.mjs <사용자 id> <내보낼 파일>
// 파일은 {key, value}: 브라우저 localStorage에 key = JSON(value)로 넣으면 그 사람으로 로그인. 쓴 뒤 바로 지울 것
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const env = (f) => Object.fromEntries(fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]));
const app = env('.env'), wk = env('worker/.dev.vars');
const [uid, out] = process.argv.slice(2);
if (!uid || !out) throw new Error('쓰는 법: node scripts/dev/make-session.mjs <사용자 id> <내보낼 파일>');
const url = app.EXPO_PUBLIC_SUPABASE_URL;
const admin = createClient(url, wk.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data: u, error: e1 } = await admin.auth.admin.getUserById(uid); if (e1) throw e1;
const { data: l, error: e2 } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email }); if (e2) throw e2;
const pub = createClient(url, app.EXPO_PUBLIC_SUPABASE_KEY, { auth: { persistSession: false } });
const { data: v, error: e3 } = await pub.auth.verifyOtp({ token_hash: l.properties.hashed_token, type: 'magiclink' }); if (e3) throw e3;
const ref = new URL(url).hostname.split('.')[0];
fs.writeFileSync(out, JSON.stringify({ key: `sb-${ref}-auth-token`, value: v.session }), { mode: 0o600 });
console.log('세션 만듦');
