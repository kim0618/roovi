// 웹 푸시 암호화(worker/src/webpush.ts)를 RFC 8291 부록 A의 예시 값으로 확인하고, VAPID 서명이 공개 키로 검증되는지 본다.
// 실행: node scripts/dev/webpush-vector.mjs  (Node 23.6 이상: .ts를 그대로 읽는다)
import { webcrypto } from 'node:crypto';

import { encryptPayload, unb64u, b64u, vapidHeader } from '../../worker/src/webpush.ts';

const sp = (s) => s.replace(/\s+/g, '');
const plain = unb64u('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24');
const out = await encryptPayload(
  { p256dh: sp('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'), auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
  plain,
  {
    asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
    asPublic: sp('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
    salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  },
);
const want =
  sp('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z 9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A8') +
  '';
const header = b64u(out.slice(0, 86));
const cipher = b64u(out.slice(86));
let fail = 0;
const check = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  if (!cond) fail++;
};
check('RFC 8291 부록 A 머리(86바이트)', header === want);
check('RFC 8291 부록 A 암호문', cipher === sp('8pfeW0KbunFT06SuDKoJH9Ql87S1QUrd irN6GcG7sFz1y1sqLgVi1VhjVkHsUoEs bI_0LpXMuGvnzQ'));

// VAPID: 새 키로 서명하고 공개 키로 검증
const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pub = b64u(new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey)));
const d = (await webcrypto.subtle.exportKey('jwk', pair.privateKey)).d;
const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', pub, d, 'https://roovis.pages.dev');
const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
const [hd, bd, sg] = t.split('.');
const ok = await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, unb64u(sg), new TextEncoder().encode(`${hd}.${bd}`));
const claims = JSON.parse(new TextDecoder().decode(unb64u(bd)));
check('VAPID 서명이 공개 키로 검증됨', ok && k === pub);
check('VAPID aud는 푸시 서비스 주소의 origin', claims.aud === 'https://fcm.googleapis.com' && claims.sub === 'https://roovis.pages.dev' && claims.exp > Date.now() / 1000);
process.exit(fail ? 1 : 0);
