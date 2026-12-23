// 웹 푸시 보내기(브라우저 구독으로). 외부 라이브러리 없이 WebCrypto로:
// - 내용 암호화: RFC 8291(aes128gcm). 푸시 서비스(구글·애플 등)는 내용을 볼 수 없다
// - 보내는 서버 확인: RFC 8292(VAPID, ES256 서명)
// 맞는지는 scripts/dev/webpush-vector.mjs가 RFC 8291 부록 A의 값으로 확인한다.

export type PushSub = { endpoint: string; p256dh: string; auth: string };
/** 시험용: 임시 키와 salt를 정해 넣으면 결과가 RFC 예시와 같아야 한다 */
export type Fixed = { asPrivate: string; asPublic: string; salt: string };

const enc = new TextEncoder();

export function b64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(t, (c) => c.charCodeAt(0));
}
function cat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
/** 압축 안 한 공개 키(65바이트) + 비밀 값(d) → JWK */
function jwk(pub: Uint8Array, d?: string): JsonWebKey {
  return { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ...(d ? { d } : {}), ext: true };
}

/** RFC 8291: 받는 기기의 공개 키·auth로 내용을 암호화해 aes128gcm 본문을 만든다 */
export async function encryptPayload(sub: Pick<PushSub, 'p256dh' | 'auth'>, plaintext: Uint8Array, fixed?: Fixed): Promise<Uint8Array> {
  const uaPublic = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  let asPrivate: CryptoKey;
  let asPublic: Uint8Array;
  if (fixed) {
    asPublic = unb64u(fixed.asPublic);
    asPrivate = await crypto.subtle.importKey('jwk', jwk(asPublic, fixed.asPrivate), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } else {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    asPrivate = pair.privateKey;
    asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  }
  const salt = fixed ? unb64u(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, asPrivate, 256));

  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = cat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hmac(prkKey, cat(keyInfo, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, cat(plaintext, new Uint8Array([2]))));
  // 머리: salt(16) · 기록 크기 4096(4) · 키 길이(1) · 임시 공개 키(65)
  const header = cat(salt, new Uint8Array([0, 0, 0x10, 0]), new Uint8Array([asPublic.length]), asPublic);
  return cat(header, cipher);
}

/** RFC 8292: 푸시 서비스에 보낼 VAPID 머리글 */
export async function vapidHeader(endpoint: string, publicKey: string, privateKey: string, subject: string): Promise<string> {
  const pub = unb64u(publicKey);
  const key = await crypto.subtle.importKey('jwk', jwk(pub, privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

/** 알려진 푸시 서비스 주소만(DB에서도 같은 검사를 한다) */
export const PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;

/** 한 기기로 보낸다. 돌려주는 값: 푸시 서비스 응답 코드(404·410이면 구독이 없어진 것) */
export async function sendPush(
  sub: PushSub,
  message: unknown,
  vapid: { publicKey: string; privateKey: string; subject: string },
  opts: { ttl?: number; topic?: string } = {},
): Promise<number> {
  if (!PUSH_HOST.test(sub.endpoint)) return 410;
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(message)));
  const headers: Record<string, string> = {
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(opts.ttl ?? 6 * 3600),
    // 12/23 갤럭시: normal이면 꺼져 있던 크롬이 깨어나도 처리를 '나중 작업'으로 미뤄 알림이 안 떴다(6분 넘게).
    // roovi 푸시는 언제나 사람이 볼 알림을 띄우므로 high(FCM 높은 우선순위)
    Urgency: 'high',
    Authorization: await vapidHeader(sub.endpoint, vapid.publicKey, vapid.privateKey, vapid.subject),
  };
  // 같은 topic은 아직 기기에 안 닿았으면 새것으로 바뀐다(32자 이하, 영문·숫자·-_)
  if (opts.topic) headers.Topic = opts.topic;
  const res = await fetch(sub.endpoint, { method: 'POST', headers, body });
  return res.status;
}
