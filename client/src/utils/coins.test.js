import test from 'node:test';
import assert from 'node:assert/strict';
import { displayCoins, exactCoins } from './coins.js';

test('a balance up to the cap is shown as it is', () => {
  assert.equal(displayCoins(1500, 'en-US'), '1,500');
  assert.equal(displayCoins(99_999, 'en-US'), '99,999');
  assert.equal(displayCoins(-5, 'en-US'), '0');
});

test('a balance past the cap says it is more (bug report L16)', () => {
  assert.equal(displayCoins(1_000_099, 'en-US'), '99,999+');
  assert.equal(exactCoins(1_000_099, 'en-US'), '1,000,099');
});
