import assert from 'node:assert/strict';
import { test } from 'node:test';

import { signPhoto, verifyPhoto } from '../src/sign.ts';

const K = 'test-key-0123456789';
const P = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';
const now = 1_800_000_000;

test('서명: 같은 사진·사람·시각이면 통과', async () => {
  const s = await signPhoto(K, P, U, now + 60);
  assert.equal(await verifyPhoto(K, P, U, now + 60, s, now), true);
});
test('서명: 다른 사람 ID로 바꾸면 거부', async () => {
  const s = await signPhoto(K, P, U, now + 60);
  assert.equal(await verifyPhoto(K, P, '33333333-3333-4333-8333-333333333333', now + 60, s, now), false);
});
test('서명: 다른 사진으로 바꾸면 거부', async () => {
  const s = await signPhoto(K, P, U, now + 60);
  assert.equal(await verifyPhoto(K, '44444444-4444-4444-8444-444444444444', U, now + 60, s, now), false);
});
test('서명: 기한을 늘리면 거부, 지난 주소도 거부', async () => {
  const s = await signPhoto(K, P, U, now + 60);
  assert.equal(await verifyPhoto(K, P, U, now + 999999, s, now), false);
  assert.equal(await verifyPhoto(K, P, U, now + 60, s, now + 61), false);
});
test('서명: 다른 키·엉터리 서명은 거부', async () => {
  const s = await signPhoto('other-key', P, U, now + 60);
  assert.equal(await verifyPhoto(K, P, U, now + 60, s, now), false);
  assert.equal(await verifyPhoto(K, P, U, now + 60, '!!!', now), false);
  assert.equal(await verifyPhoto(K, P, U, NaN, s, now), false);
});
