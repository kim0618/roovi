// 사진 주소 서명: 누가(viewer) 어떤 사진(post)을 언제까지(exp) 볼 수 있게 받은 주소인지 Worker만 만들 수 있게.
// 주소를 받아도 볼 때마다 Worker가 can_view_image로 권한을 다시 확인한다(나간 사람·삭제·만료는 바로 막힘).
// <img>는 로그인 토큰을 실어 보낼 수 없어서 토큰 대신 이 서명을 주소에 싣는다(토큰을 주소에 넣으면 기록에 남는다).

const enc = new TextEncoder();

async function key(secret: string) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function b64url(buf: ArrayBuffer) {
  let s = '';
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function signPhoto(secret: string, post: string, viewer: string, exp: number) {
  return b64url(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(`${post}.${viewer}.${exp}`)));
}

export async function verifyPhoto(secret: string, post: string, viewer: string, exp: number, sig: string, nowSec: number) {
  if (!Number.isFinite(exp) || exp < nowSec) return false;
  const raw = unb64url(sig);
  if (!raw) return false;
  return crypto.subtle.verify('HMAC', await key(secret), raw, enc.encode(`${post}.${viewer}.${exp}`));
}
