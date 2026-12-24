// roovi Worker: 사진 올리기·보기, 사진 주소 서명, 계정 삭제, 관리자 사진 열람·사용량, 정기 정리·웹 푸시(크론).
// 원칙(04-security): 앱이 보내는 건 믿지 않는다. 사용자는 토큰을 검증해 꺼낸 ID만 쓰고, R2 경로는 사용자에게 주지 않는다.

import type { Env } from './env';
import { detectType, hasLocation } from './image';
import { sendPending } from './push';
import { signPhoto, verifyPhoto } from './sign';
import { deleteAuthUser, HttpError, serviceRpc, userRpc, verifyUser } from './supabase';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 사진 주소 유효 시간. 볼 때마다 권한을 다시 보므로 길어도 된다(같은 주소가 오래 가야 기기 캐시가 듣는다) */
const SIGN_TTL = 24 * 60 * 60;
const MAX_BYTES = 307200;
/** 프로필 사진(정사각형 512px JPEG) 상한 */
const AVATAR_BYTES = 153600;
const COVER_BYTES = 409600;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
    // 허용 안 된 웹 주소에서 온 요청은 막는다(앱은 Origin이 없다)
    if (req.headers.get('Origin') && !cors) return json({ error: 'not_allowed' }, 403);
    try {
      await rateLimit(req, env);
      const res = await route(req, env);
      for (const [k, v] of Object.entries(cors ?? {})) res.headers.set(k, v);
      // 응답이 Origin에 따라 다르다는 걸 항상 알린다. 없으면 브라우저가 <img>로 받아 둔(허용 머리글 없는) 사진을
      // 저장용 fetch(mode: cors)에 그대로 꺼내 써서 막힌다(12/17 배포 웹에서 저장 전부 실패)
      res.headers.set('Vary', 'Origin');
      return res;
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, 'server_error');
      // 기록에 토큰·사진 경로·사진 내용을 남기지 않는다(04-security 10절): 오류 이름만
      if (err.status >= 500) console.error('worker error', err.code, e instanceof HttpError ? '' : String(e).slice(0, 200));
      return json({ error: err.code }, err.status, { ...(cors ?? {}), Vary: 'Origin' });
    }
  },

  // 매분: 쌓인 알림을 기기로 보내기(웹 푸시). 매시간 5분(한국 새벽 4시 5분 포함): 만료·삭제 정리 → R2 파일 지우기 → 사용량 단계별 조치
  // 무료 요금제는 계정 전체 크론이 5개라(12/21) 매분 하나로 돌리고 정리는 5분에만
  async scheduled(c: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (c.cron === '5 * * * *' || new Date(c.scheduledTime).getUTCMinutes() === 5) ctx.waitUntil(maintenance(env).then(() => sendPending(env)));
    else ctx.waitUntil(sendPending(env));
  },
} satisfies ExportedHandler<Env>;

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  if (req.method === 'GET' && path.startsWith('/img/')) return viewPhoto(env, path.slice(5), url.searchParams);
  if (req.method === 'POST' && path === '/sign') return sign(req, env);
  if (req.method === 'POST' && path === '/upload') return upload(req, env, url.searchParams.get('image') ?? '');
  if (req.method === 'DELETE' && path === '/account') return deleteAccount(req, env);
  if (req.method === 'GET' && path.startsWith('/a/')) return viewAvatar(env, path.slice(3), url.searchParams);
  if (req.method === 'POST' && path === '/avatar') return putAvatar(req, env);
  if (req.method === 'DELETE' && path === '/avatar') return removeAvatar(req, env);
  if (req.method === 'GET' && path.startsWith('/c/')) return viewCover(env, path.slice(3), url.searchParams);
  if (req.method === 'POST' && path === '/cover') return putCover(req, env, url.searchParams.get('room') ?? '');
  if (req.method === 'DELETE' && path === '/cover') return removeCover(req, env, url.searchParams.get('room') ?? '');
  if (req.method === 'POST' && path === '/admin/report-image') return adminReportImage(req, env);
  if (req.method === 'POST' && path === '/admin/image') return adminImage(req, env);
  if (req.method === 'GET' && path === '/admin/usage') return adminUsage(req, env);
  return json({ error: 'not_found' }, 404);
}

// ---------- 요청 속도 제한 (12/22) ----------
// 한 사람(또는 프로그램)이 요청을 쏟아부어 DB·파일 작업과 무료 한도를 다 쓰지 못하게, 접속 주소(IP)마다 1분 한도.
// 내용 도배(댓글·반응 10분당, 사진 하루 10장, 초대·신고·룸 개수)는 DB가 따로 막는다.
// 같은 와이파이의 여러 사람이 한 주소를 나눠 쓰므로 넉넉하게: 사진 보기(사진·프로필·룸 표지) 1분 600, 그 밖 1분 120.
// 막힌 요청도 Worker 요청 수에는 잡힌다(그 뒤의 DB·R2 작업만 아낀다). 무료 한도 자체를 지키려면 도메인을 산 뒤 Cloudflare 규칙으로
async function rateLimit(req: Request, env: Env) {
  const path = new URL(req.url).pathname;
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const view = req.method === 'GET' && /^\/(img|a|c)\//.test(path);
  const rl = view ? env.RL_VIEW : env.RL_API;
  if (!rl) return;
  const { success } = await rl.limit({ key: `${view ? 'v' : 'a'}:${ip}` });
  if (!success) throw new HttpError(429, 'too_many_requests');
}

// ---------- 사진 주소 ----------

async function sign(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const body = (await req.json().catch(() => null)) as { posts?: unknown; users?: unknown; rooms?: unknown } | null;
  const posts = Array.isArray(body?.posts) ? body.posts.filter((p): p is string => typeof p === 'string' && UUID.test(p)) : [];
  // 프로필 사진: 사용자 ID와 사진 판(v, 바뀌면 주소가 달라져 기기 캐시가 새로 받게)
  const users = Array.isArray(body?.users)
    ? body.users.filter((x): x is { id: string; v: string } => !!x && typeof x === 'object' && UUID.test(String((x as { id?: unknown }).id)) && /^[0-9a-f]{1,32}$/.test(String((x as { v?: unknown }).v)))
    : [];
  // 룸 대표 사진: 룸 ID와 사진 판
  const rooms = Array.isArray(body?.rooms)
    ? body.rooms.filter((x): x is { id: string; v: string } => !!x && typeof x === 'object' && UUID.test(String((x as { id?: unknown }).id)) && /^[0-9a-f]{1,32}$/.test(String((x as { v?: unknown }).v)))
    : [];
  if (posts.length > 500 || users.length > 500 || rooms.length > 500) throw new HttpError(400, 'too_many');
  // 한 시간 단위로 맞춰 같은 사진은 같은 주소가 되게(기기 캐시)
  const exp = Math.ceil(Date.now() / 1000 / 3600) * 3600 + SIGN_TTL;
  const origin = new URL(req.url).origin;
  const urls: Record<string, string> = {};
  for (const p of posts) urls[p] = `${origin}/img/${p}?u=${me.id}&e=${exp}&s=${await signPhoto(env.IMG_SIGN_KEY, p, me.id, exp)}`;
  const avatars: Record<string, string> = {};
  for (const x of users) avatars[x.id] = `${origin}/a/${x.id}?u=${me.id}&e=${exp}&v=${x.v}&s=${await signPhoto(env.IMG_SIGN_KEY, `a:${x.id}`, me.id, exp)}`;
  const covers: Record<string, string> = {};
  for (const x of rooms) covers[x.id] = `${origin}/c/${x.id}?u=${me.id}&e=${exp}&v=${x.v}&s=${await signPhoto(env.IMG_SIGN_KEY, `c:${x.id}`, me.id, exp)}`;
  return json({ exp, urls, avatars, covers });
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
  // 글만 올린 카드(12/24): 관리자 함수가 빈 경로를 준다. 사진 파일이 없으니 204로 알려 관리자 웹이 글을 그리게
  if (key === '') return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  const obj = await env.PHOTOS.get(key);
  if (!obj) throw new HttpError(404, 'not_found');
  const type = obj.httpMetadata?.contentType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  return new Response(obj.body, {
    headers: {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      // 공유 캐시(CDN)에는 두지 않고 그 기기에만. 12/22 5분 → 1시간(요청 수 줄이기): 나가기·삭제는 앱이 목록에서 빼므로
      // 기기에 남은 사본이 다시 보이지 않고, 사진 주소는 1시간 단위로 바뀌어 그 이상은 효과가 없다
      'Cache-Control': 'private, max-age=3600',
      'Content-Disposition': 'inline',
    },
  });
}

// ---------- 프로필 사진 ----------

async function viewAvatar(env: Env, user: string, q: URLSearchParams) {
  const viewer = q.get('u') ?? '';
  const exp = Number(q.get('e'));
  if (!UUID.test(user) || !UUID.test(viewer)) throw new HttpError(404, 'not_found');
  if (!(await verifyPhoto(env.IMG_SIGN_KEY, `a:${user}`, viewer, exp, q.get('s') ?? '', Date.now() / 1000))) throw new HttpError(404, 'not_found');
  // 볼 때마다 확인: 나 또는 지금 같은 룸에 있는 사람만
  const key = await serviceRpc<string | null>(env, 'can_view_avatar', { p_user: user, p_viewer: viewer });
  if (!key) throw new HttpError(404, 'not_found');
  return photoResponse(env, key);
}

/** 바꾸기: 파일 검사(형식·크기·위치 정보) → R2 → DB에 경로 → 예전 파일 지우기 */
async function putAvatar(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  if (Number(req.headers.get('Content-Length') ?? '0') > AVATAR_BYTES) throw new HttpError(413, 'bad_size');
  const bytes = await readLimited(req, AVATAR_BYTES);
  if (!bytes || bytes.length === 0) throw new HttpError(413, 'bad_size');
  if (detectType(bytes) !== 'image/jpeg') throw new HttpError(415, 'bad_type');
  if (hasLocation(bytes, 'image/jpeg')) throw new HttpError(422, 'has_location');
  const id = crypto.randomUUID().replace(/-/g, '');
  const key = `avatars/${me.id}/${id}.jpg`;
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  let old: string | null;
  try {
    old = await serviceRpc<string | null>(env, 'set_avatar', { p_user: me.id, p_key: key });
  } catch (e) {
    await env.PHOTOS.delete(key);
    throw e;
  }
  if (old) await env.PHOTOS.delete(old);
  return json({ v: id });
}

async function removeAvatar(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const old = await serviceRpc<string | null>(env, 'set_avatar', { p_user: me.id, p_key: null });
  if (old) await env.PHOTOS.delete(old);
  return new Response(null, { status: 204 });
}

// ---------- 룸 대표 사진 (12/22): 프로필 사진과 같은 방식, 바꾸기는 방장만(DB가 확인), 보기는 지금 멤버만 ----------

async function viewCover(env: Env, room: string, q: URLSearchParams) {
  const viewer = q.get('u') ?? '';
  const exp = Number(q.get('e'));
  if (!UUID.test(room) || !UUID.test(viewer)) throw new HttpError(404, 'not_found');
  if (!(await verifyPhoto(env.IMG_SIGN_KEY, `c:${room}`, viewer, exp, q.get('s') ?? '', Date.now() / 1000))) throw new HttpError(404, 'not_found');
  const key = await serviceRpc<string | null>(env, 'can_view_cover', { p_room: room, p_viewer: viewer });
  if (!key) throw new HttpError(404, 'not_found');
  return photoResponse(env, key);
}

async function putCover(req: Request, env: Env, room: string) {
  const me = await verifyUser(env, req);
  if (!UUID.test(room)) throw new HttpError(400, 'not_found');
  if (Number(req.headers.get('Content-Length') ?? '0') > COVER_BYTES) throw new HttpError(413, 'bad_size');
  const bytes = await readLimited(req, COVER_BYTES);
  if (!bytes || bytes.length === 0) throw new HttpError(413, 'bad_size');
  if (detectType(bytes) !== 'image/jpeg') throw new HttpError(415, 'bad_type');
  if (hasLocation(bytes, 'image/jpeg')) throw new HttpError(422, 'has_location');
  const id = crypto.randomUUID().replace(/-/g, '');
  const key = `covers/${room}/${id}.jpg`;
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  let old: string | null;
  try {
    old = await serviceRpc<string | null>(env, 'set_room_cover', { p_user: me.id, p_room: room, p_key: key });
  } catch (e) {
    await env.PHOTOS.delete(key);
    throw e;
  }
  if (old) await env.PHOTOS.delete(old);
  return json({ v: id });
}

async function removeCover(req: Request, env: Env, room: string) {
  const me = await verifyUser(env, req);
  if (!UUID.test(room)) throw new HttpError(400, 'not_found');
  const old = await serviceRpc<string | null>(env, 'set_room_cover', { p_user: me.id, p_room: room, p_key: null });
  if (old) await env.PHOTOS.delete(old);
  return new Response(null, { status: 204 });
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
  const avatar = await serviceRpc<string | null>(env, 'avatar_key', { p_user: me.id }).catch(() => null);
  try {
    await serviceRpc(env, 'delete_account', { p_user: me.id });
  } catch (e) {
    // 가입(프로필)을 안 마친 계정이면 로그인 계정만 지우면 된다
    if (!(e instanceof HttpError && e.code === 'not_found')) throw e;
  }
  if (avatar) await env.PHOTOS.delete(avatar);
  await deleteAuthUser(env, me.id);
  return new Response(null, { status: 204 });
}

// ---------- 관리자 ----------

/** 신고된 사진 열람: DB가 관리자인지 확인하고 열람 기록을 남긴 뒤 경로를 준다 */
async function adminReportImage(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const body = (await req.json().catch(() => null)) as { report?: unknown; image?: unknown } | null;
  const report = typeof body?.report === 'string' && UUID.test(body.report) ? body.report : '';
  if (!report) throw new HttpError(400, 'not_found');
  // image가 있으면 신고된 사람의 다른 사진(그 사람이 올린 것만, DB가 확인·기록)
  const image = typeof body?.image === 'string' && UUID.test(body.image) ? body.image : '';
  const key = image
    ? await userRpc<string>(env, me.token, 'admin_author_image', { p_report: report, p_image: image })
    : await userRpc<string>(env, me.token, 'admin_report_image', { p_report: report });
  return photoResponse(env, key);
}

// 베타 둘러보기: 룸에 지금 보이는 사진 아무거나(DB가 운영자·스위치 켜짐·보이는 사진인지 확인)
async function adminImage(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  const body = (await req.json().catch(() => null)) as { image?: unknown } | null;
  const image = typeof body?.image === 'string' && UUID.test(body.image) ? body.image : '';
  if (!image) throw new HttpError(400, 'not_found');
  return photoResponse(env, await userRpc<string>(env, me.token, 'admin_image', { p_image: image }));
}

async function adminUsage(req: Request, env: Env) {
  const me = await verifyUser(env, req);
  // 운영자 계정은 앱 프로필이 없으니 get_me가 아니라 admin_check로 본다
  if ((await userRpc<boolean>(env, me.token, 'admin_check')) !== true) throw new HttpError(403, 'not_admin');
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
  // 지워진 룸의 대표 사진 등 남은 파일(12/22)
  // setof text는 값 배열로 온다(혹시 객체로 오면 그 칸 값)
  const trash = (await serviceRpc<(string | { r2_trash_keys: string })[]>(env, 'r2_trash_keys')).map((x) => (typeof x === 'string' ? x : x.r2_trash_keys));
  if (trash.length) {
    await env.PHOTOS.delete(trash);
    await serviceRpc(env, 'r2_trash_done', { p_keys: trash });
  }
  // R2 사용량 단계별 조치(03-phase0 A-2): 60% 기록, 80% 새 가입·초대 제한, 90% 업로드 중지. 끄는 건 관리자가
  const used = Number(await serviceRpc<number>(env, 'storage_bytes'));
  const ratio = used / Number(env.R2_LIMIT_BYTES);
  const reason = `r2 ${Math.round(ratio * 100)}%`;
  if (ratio >= 0.9) await serviceRpc(env, 'worker_set_switch', { p_name: 'upload_blocked', p_reason: reason });
  if (ratio >= 0.8) await serviceRpc(env, 'worker_set_switch', { p_name: 'signup_limited', p_reason: reason });
  if (ratio >= 0.6) console.warn('r2 usage', reason);
  console.log('maintenance', { purged: keys.length, trash: trash.length, usage: reason });
}

// ---------- 공통 ----------

function corsHeaders(req: Request, env: Env): Record<string, string> | null {
  const origin = req.headers.get('Origin');
  if (!origin) return {};
  // 관리자 웹 주소는 공개 저장소에 적지 않으려고 비밀 값(ADMIN_ORIGIN)으로 받는다
  const allowed = [env.ALLOWED_ORIGINS, env.ADMIN_ORIGIN ?? ''].join(',').split(',').map((x) => x.trim()).filter(Boolean);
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
