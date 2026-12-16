// 파일 검사 시험: node --test test/  (Node 24는 .ts를 그대로 돌린다)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { detectType, hasLocation, tiffHasGps } from '../src/image.ts';

const real = new Uint8Array(readFileSync(new URL('../../assets/intro/hangang.jpg', import.meta.url)));

/** TIFF(EXIF 본체) 만들기: 첫 IFD에 주어진 태그들 */
function tiff(tags: number[], le = true): Uint8Array {
  const b = new Uint8Array(8 + 2 + tags.length * 12 + 4);
  const v = new DataView(b.buffer);
  b.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0);
  v.setUint16(2, 42, le);
  v.setUint32(4, 8, le);
  v.setUint16(8, tags.length, le);
  tags.forEach((t, i) => v.setUint16(10 + i * 12, t, le));
  return b;
}
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of xs) {
    out.set(x, at);
    at += x.length;
  }
  return out;
};
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** JPEG APP1 덩어리 */
const app1 = (body: Uint8Array) => cat(new Uint8Array([0xff, 0xe1, ((body.length + 2) >> 8) & 0xff, (body.length + 2) & 0xff]), body);
/** 진짜 사진의 SOI 뒤에 덩어리를 끼워 넣는다 */
const withSegment = (seg: Uint8Array) => cat(real.subarray(0, 2), seg, real.subarray(2));
const riffChunk = (id: string, body: Uint8Array) => {
  const h = new Uint8Array(8);
  h.set(ascii(id), 0);
  new DataView(h.buffer).setUint32(4, body.length, true);
  return cat(h, body, body.length & 1 ? new Uint8Array(1) : new Uint8Array(0));
};
const webp = (...chunks: Uint8Array[]) => {
  const body = cat(ascii('WEBP'), ...chunks);
  const h = new Uint8Array(8);
  h.set(ascii('RIFF'), 0);
  new DataView(h.buffer).setUint32(4, body.length, true);
  return cat(h, body);
};
const vp8 = riffChunk('VP8 ', new Uint8Array(10));

test('형식: 진짜 JPEG는 jpeg', () => assert.equal(detectType(real), 'image/jpeg'));
test('형식: WebP는 webp', () => assert.equal(detectType(webp(vp8)), 'image/webp'));
test('형식: PNG·HTML·빈 파일은 거부', () => {
  assert.equal(detectType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null);
  assert.equal(detectType(ascii('<html><script>alert(1)</script>')), null);
  assert.equal(detectType(new Uint8Array(0)), null);
});

test('위치: 진짜 사진(위치 정보 없음)은 통과', () => assert.equal(hasLocation(real, 'image/jpeg'), false));
test('위치: EXIF에 GPS 항목(II)이 있으면 거부', () => assert.equal(hasLocation(withSegment(app1(cat(ascii('Exif\0\0'), tiff([0x0112, 0x8825])))), 'image/jpeg'), true));
test('위치: EXIF에 GPS 항목(MM)이 있으면 거부', () => assert.equal(hasLocation(withSegment(app1(cat(ascii('Exif\0\0'), tiff([0x8825], false)))), 'image/jpeg'), true));
test('위치: EXIF가 있어도 GPS가 없으면 통과(회전 정보만)', () => assert.equal(hasLocation(withSegment(app1(cat(ascii('Exif\0\0'), tiff([0x0112, 0x0110])))), 'image/jpeg'), false));
test('위치: XMP에 GPS 값이 있으면 거부', () =>
  assert.equal(hasLocation(withSegment(app1(ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><exif:GPSLatitude>37,30.0N</exif:GPSLatitude></x:xmpmeta>'))), 'image/jpeg'), true));
test('위치: 깨진 EXIF(바이트 순서 표시 없음)는 거부 쪽', () => assert.equal(tiffHasGps(ascii('XXxxxxxxxxxxxxxx')), true));
test('위치: 사진 데이터 앞 구조가 깨지면 거부 쪽', () => assert.equal(hasLocation(cat(new Uint8Array([0xff, 0xd8, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55])), 'image/jpeg'), true));
test('위치: WebP EXIF에 GPS면 거부, 없으면 통과', () => {
  assert.equal(hasLocation(webp(vp8, riffChunk('EXIF', tiff([0x8825]))), 'image/webp'), true);
  assert.equal(hasLocation(webp(vp8, riffChunk('EXIF', cat(ascii('Exif\0\0'), tiff([0x8825])))), 'image/webp'), true);
  assert.equal(hasLocation(webp(vp8, riffChunk('EXIF', tiff([0x0112]))), 'image/webp'), false);
  assert.equal(hasLocation(webp(vp8, riffChunk('XMP ', ascii('<exif:GPSLongitude>127</exif:GPSLongitude>'))), 'image/webp'), true);
  assert.equal(hasLocation(webp(vp8), 'image/webp'), false);
});
