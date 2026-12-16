// roovi Worker: 사진 올리기·보기, 사진 주소 서명, 계정 삭제, 관리자 사진 열람·사용량, 정기 정리(크론).
// 원칙(04-security): 앱이 보내는 건 믿지 않는다. 사용자는 토큰을 검증해 꺼낸 ID만 쓰고, R2 경로는 사용자에게 주지 않는다.

import type { Env } from './env';
import { detectType, hasLocation } from './image';
import { signPhoto, verifyPhoto } from './sign';
import { deleteAuthUser, HttpError, serviceRpc, userRpc, verifyUser } from './supabase';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 사진 주소 유효 시간. 볼 때마다 권한을 다시 보므로 길어도 된다(같은 주소가 오래 가야 기기 캐시가 듣는다) */
const SIGN_TTL = 24 * 60 * 60;
const MAX_BYTES = 307200;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
    // 허용 안 된 웹 주소에서 온 요청은 막는다(앱은 Origin이 없다)
    if (req.headers.get('Origin') && !cors) return json({ error: 'not_allowed' }, 403);
    try {
      const res = await route(req, env);
      for (const [k, v] of Object.entries(cors ?? {})) res.headers.set(k, v);
      return res;
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, 'server_error');
      // 기록에 토큰·사진 경로·사진 내용을 남기지 않는다(04-security 10절): 오류 이름만
      if (err.status >= 500) console.error('worker error', err.code, e instanceof HttpError ? '' : String(e).slice(0, 200));
      return json({ error: err.code }, err.status, cors ?? {});
    }
  },

  // 매시간 5분(한국 새벽 4시 5분 포함): 만료·삭제 정리 → R2 파일 지우기 → 사용량 단계별 조치
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(maintenance(env));
  },
} satisfies ExportedHandler<Env>;

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  if (req.method === 'GET' && path.startsWith('/img/')) return viewPhoto(env, path.slice(5), url.searchParams);
  if (req.method === 'POST' && path === '/sign') return sign(req, env);
  if (req.method === 'POST' && path === '/upload') return upload(req, env, url.searchParams.get('image') ?? '');
  if (req.method === 'DELETE' && path === '/account') return deleteAccount(req, env);
  if (req.method === 'POST' && path === '/admin/report-image') return adminReportImage(req, env);
  if (req.method === 'GET' && path === '/admin/usage') return adminUsage(req, env);
  return json({ error: 'not_found' }, 404);
}

// ---------- 사진 주소 ----------

async function sign(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const body = (await req.json().catch(() => null)) as { posts?: unknown } | null;
  const posts = Array.isArray(body?.posts) ? body.posts.filter((p): p is string => typeof p === 'string' && UUID.test(p)) : [];
  if (posts.length > 500) throw new HttpError(400, 'too_many');
  // 한 시간 단위로 맞춰 같은 사진은 같은 주소가 되게(기기 캐시)
  const exp = Math.ceil(Date.now() / 1000 / 3600) * 3600 + SIGN_TTL;
  const origin = new URL(req.url).origin;
  const urls: Record<string, string> = {};
  for (const p of posts) urls[p] = `${origin}/img/${p}?u=${me.id}&e=${exp}&s=${await signPhoto(env.IMG_SIGN_KEY, p, me.id, exp)}`;
  return json({ exp, urls });
}

async function viewPhoto(env: Env, post: string, q: URLSearchParams) {
  const viewer = q.get('u') ?? '';
  const exp = Number(q.get('e'));
  if (!UUID.test(post) || !UUID.test(viewer)) throw new HttpError(404, 'not_found');
  if (!(await verifyPhoto(env.IMG_SIGN_KEY, post, viewer, exp, q.get('s') ?? '', Date.now() / 1000))) throw new HttpError(404, 'not_found');
  // 볼 때마다 권한 확인: 나간 사람·들어오기 전 사진·삭제·만료·차단·신고한 사진은 여기서 막힌다
  const key = await serviceRpc<string | null>(env, 'can_view_image', { p_post: post, p_viewer: viewer });
  if (!key) throw new HttpError(404, 'not_found');
  return photoResponse(env, key);
}

async function photoResponse(env: Env, key: string) {
  const obj = await env.PHOTOS.get(key);
  if (!obj) throw new HttpError(404, 'not_found');
  const type = obj.httpMetadata?.contentType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  return new Response(obj.body, {
    headers: {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      // 공유 캐시(CDN)에는 두지 않고, 기기에만 잠깐. 다시 볼 때 권한을 또 확인하게 짧게
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': 'inline',
    },
  });
}

// ---------- 올리기 2단계 (1단계 reserve_upload는 앱이 DB에 바로) ----------

async function upload(req: Request, env: Env, image: string) {
  const me = await verifyUser(env, req);
  if (!UUID.test(image)) throw new HttpError(400, 'no_reservation');
  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BYTES) throw new HttpError(413, 'bad_size');
  // 이 예약이 토큰 주인 것이고 아직 유효한가(남의 예약에 파일을 넣지 못하게)
  const key = await serviceRpc<string | null>(env, 'upload_reservation', { p_image: image, p_owner: me.id });
  if (!key) throw new HttpError(409, 'no_reservation');
  const bytes = await readLimited(req, MAX_BYTES);
  if (!bytes || bytes.length === 0) throw new HttpError(413, 'bad_size');
  const type = detectType(bytes);
  if (!type) throw new HttpError(415, 'bad_type');
  if (hasLocation(bytes, type)) throw new HttpError(422, 'has_location');
  // 전체 차단 장치: 90%면 업로드를 막는다(크론보다 먼저 닿을 수 있어 여기서도 본다)
  const used = await serviceRpc<number>(env, 'storage_bytes');
  if (Number(used) + bytes.length >= Number(env.R2_LIMIT_BYTES) * 0.9) {
    await serviceRpc(env, 'worker_set_switch', { p_name: 'upload_blocked', p_reason: `r2 ${Math.round((Number(used) / Number(env.R2_LIMIT_BYTES)) * 100)}%` });
    throw new HttpError(503, 'upload_blocked');
  }
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: type } });
  try {
    const posts = await serviceRpc<string[]>(env, 'complete_upload', { p_image: image, p_bytes: bytes.length });
    return json({ posts });
  } catch (e) {
    // 게시물이 안 생겼으면 파일도 남기지 않는다(파일 없는 게시물·게시물 없는 파일 둘 다 없게)
    await env.PHOTOS.delete(key);
    throw e;
  }
}

/** 본문을 상한까지만 읽는다(Content-Length를 속여도 넘치면 중단) */
async function readLimited(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel();
      throw new HttpError(413, 'bad_size');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ---------- 계정 삭제 (DB 정리 → 로그인 계정 삭제) ----------

async function deleteAccount(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  try {
    await serviceRpc(env, 'delete_account', { p_user: me.id });
  } catch (e) {
    // 가입(프로필)을 안 마친 계정이면 로그인 계정만 지우면 된다
    if (!(e instanceof HttpError && e.code === 'not_found')) throw e;
  }
  await deleteAuthUser(env, me.id);
  return new Response(null, { status: 204 });
}

// ---------- 관리자 ----------

/** 신고된 사진 열람: DB가 관리자인지 확인하고 열람 기록을 남긴 뒤 경로를 준다 */
async function adminReportImage(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const body = (await req.json().catch(() => null)) as { report?: unknown } | null;
  const report = typeof body?.report === 'string' && UUID.test(body.report) ? body.report : '';
  if (!report) throw new HttpError(400, 'not_found');
  const key = await userRpc<string>(env, me.token, 'admin_report_image', { p_report: report });
  return photoResponse(env, key);
}

async function adminUsage(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const info = await userRpc<{ is_admin?: boolean } | null>(env, me.token, 'get_me');
  if (!info?.is_admin) throw new HttpError(403, 'not_admin');
  const used = await serviceRpc<number>(env, 'storage_bytes');
  return json({ r2Bytes: Number(used), r2LimitBytes: Number(env.R2_LIMIT_BYTES) });
}

// ---------- 정기 정리 ----------

export async function maintenance(env: Env) {
  const rows = await serviceRpc<{ r2_key: string }[]>(env, 'run_maintenance');
  const keys = rows.map((r) => r.r2_key);
  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000);
    await env.PHOTOS.delete(chunk);
    await serviceRpc(env, 'mark_purged', { p_keys: chunk });
  }
  // R2 사용량 단계별 조치(03-phase0 A-2): 60% 기록, 80% 새 가입·초대 제한, 90% 업로드 중지. 끄는 건 관리자가
  const used = Number(await serviceRpc<number>(env, 'storage_bytes'));
  const ratio = used / Number(env.R2_LIMIT_BYTES);
  const reason = `r2 ${Math.round(ratio * 100)}%`;
  if (ratio >= 0.9) await serviceRpc(env, 'worker_set_switch', { p_name: 'upload_blocked', p_reason: reason });
  if (ratio >= 0.8) await serviceRpc(env, 'worker_set_switch', { p_name: 'signup_limited', p_reason: reason });
  if (ratio >= 0.6) console.warn('r2 usage', reason);
  console.log('maintenance', { purged: keys.length, usage: reason });
}

// ---------- 공통 ----------

function corsHeaders(req: Request, env: Env): Record<string, string> | null {
  const origin = req.headers.get('Origin');
  if (!origin) return {};
  const allowed = env.ALLOWED_ORIGINS.split(',').map((x) => x.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });
}
