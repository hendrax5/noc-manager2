import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash as nativeHash } from 'node:crypto';
import { createHash } from './hash.js';

test('portable SHA-256 agrees with native across padding, wide input and chunks', async () => {
  for (const data of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(10000), 'kasus–日本語']) {
    assert.equal(await createHash().update(data).digest('hex'), nativeHash('sha256').update(data).digest('hex'));
  }
  const h = createHash();
  h.update('a'.repeat(70));
  h.update('b'.repeat(80));
  assert.equal(await h.digest('hex'), nativeHash('sha256').update('a'.repeat(70) + 'b'.repeat(80)).digest('hex'));
});
