import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeDebuffs } from './opponentDebuffs.js';

// The shop poll carries each opponent's active effects with local expiry
// times (useShopEconomy.js); the player card shows the debuffs among them.
test('an active debuff shows with whole seconds left', () => {
  assert.deepEqual(activeDebuffs([{ type: 'capsLockLock', expiresAt: 5600 }], 1000), [{ type: 'capsLockLock', secondsLeft: 5 }]);
});

test('expired effects and self buffs are not shown', () => {
  assert.deepEqual(activeDebuffs([
    { type: 'inkFog', expiresAt: 1000 },
    { type: 'shield', expiresAt: 9000 },
    { type: 'keyScrambler', expiresAt: 3000 },
    { type: 'blackout', expiresAt: 8000 },
  ], 1000), [{ type: 'blackout', secondsLeft: 7 }, { type: 'keyScrambler', secondsLeft: 2 }]);
});

test('no effects means no badges', () => {
  assert.deepEqual(activeDebuffs(undefined, 1000), []);
});
