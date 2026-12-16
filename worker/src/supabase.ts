// Supabase 호출 (Worker 안에서만). 서비스 키는 Worker 비밀 값에만 있다(04-security 2절).
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

import type { Env } from './env';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

/** 서비스 키 헤더. 새 비밀 키(sb_secret_)는 JWT가 아니라 apikey에만 싣는다 */
function serviceHeaders(env: Env): Record<string, string> {
  const k = env.SUPABASE_SECRET_KEY;
  return k.startsWith('sb_') ? { apikey: k } : { apikey: k, Authorization: `Bearer ${k}` };
}

/** DB 오류 원문에서 우리 오류 이름(daily_limit 등)만 꺼낸다. 나머지는 내부 오류로 숨긴다 */
function dbError(status: number, body: string): HttpError {
  let msg = '';
  try {
    msg = String((JSON.parse(body) as { message?: string }).message ?? '');
  } catch {
    // 본문이 JSON이 아님
  }
  if (/^[a-z_0-9]+$/.test(msg)) return new HttpError(status >= 500 ? 400 : status, msg);
  if (/permission denied/.test(msg)) return new HttpError(403, 'not_allowed');
  return new HttpError(502, 'server_error');
}

/** 서비스 키로 RPC (Worker 전용 함수) */
export async function serviceRpc<T>(env: Env, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...serviceHeaders(env), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw dbError(res.status, text);
  return (text ? JSON.parse(text) : null) as T;
}

/** 사용자 토큰 그대로 RPC (관리자 함수처럼 DB가 호출자를 확인해야 하는 것) */
export async function userRpc<T>(env: Env, token: string, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw dbError(res.status, text);
  return (text ? JSON.parse(text) : null) as T;
}

/** 로그인 계정 지우기 (관리 API, 서비스 키) */
export async function deleteAuthUser(env: Env, userId: string) {
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: serviceHeaders(env) });
  if (!res.ok && res.status !== 404) throw new HttpError(502, 'server_error');
}

// ---------- 사용자 토큰 검증 (04-security 3절: 서명·만료를 확인하고 사용자 ID를 꺼낸다) ----------

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export async function verifyUser(env: Env, req: Request): Promise<{ id: string; token: string }> {
  const h = req.headers.get('Authorization') ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) throw new HttpError(401, 'not_signed_in');
  const opts = { issuer: `${env.SUPABASE_URL}/auth/v1`, audience: 'authenticated' };
  let payload: JWTPayload;
  try {
    if (env.SUPABASE_JWT_SECRET) {
      // 예전 방식 프로젝트(대칭 키)
      payload = (await jwtVerify(token, new TextEncoder().encode(env.SUPABASE_JWT_SECRET), opts)).payload;
    } else {
      // 새 방식(비대칭 서명 키): 공개 키 목록으로 확인
      jwks ??= createRemoteJWKSet(new URL(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
      payload = (await jwtVerify(token, jwks, opts)).payload;
    }
  } catch {
    throw new HttpError(401, 'not_signed_in');
  }
  if (payload.role !== 'authenticated' || typeof payload.sub !== 'string') throw new HttpError(401, 'not_signed_in');
  return { id: payload.sub, token };
}
