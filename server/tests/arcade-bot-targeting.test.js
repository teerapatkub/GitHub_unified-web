// Who a bot aims its items at, and when it buys them. Pure rules, no database.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pickTarget } = require('../arcade/bot-ticker');

const PHASE = 'ROUND_2';
const seat = (id, user_name, score, extra = {}) => ({ id, user_name, score, has_submitted: 0,
  participant_kind: 'bot', bot_state: {}, attack_effects: [], ...extra });
const profile = { vengeance: 0 };

// Four alive, two go out this round: ranks 0 and 1 are safe.
//   A 400 · Bot 300 · human 250 · B 100
const bot = seat(2, 'Bot', 300);
const A = seat(1, 'A', 400);
const human = seat(3, 'human', 250, { participant_kind: 'human' });
const B = seat(4, 'B', 100);

test('a safe bot hits the player chasing it, not the leader', () => {
  assert.equal(pickTarget(bot, [A, human, B], {}, profile, 0, PHASE, 2)?.user_name, 'human');
});

test('a bot under the line hits the last safe player', () => {
  assert.equal(pickTarget(B, [A, bot, human], {}, profile, 0, PHASE, 2)?.user_name, 'human');
});

test('a human is picked exactly as a bot in the same seat would be', () => {
  const twin = { ...human, participant_kind: 'bot' };
  assert.equal(pickTarget(bot, [A, twin, B], {}, profile, 0, PHASE, 2)?.id, human.id);
});

test('a grudge outweighs the elimination line', () => {
  assert.equal(pickTarget(bot, [A, human, B], { revengeTarget: 'A' }, { vengeance: 1 }, 0, PHASE, 2)?.user_name, 'A');
});

test('no one still typing means no target', () => {
  const sent = p => ({ ...p, has_submitted: 1 });
  assert.equal(pickTarget(bot, [sent(A), sent(human), sent(B)], {}, profile, 0, PHASE, 2), null);
  const hit = { ...human, attack_effects: [{ type: 'inkFog', phase: PHASE, expiresAt: 9000 }] };
  assert.equal(pickTarget(bot, [hit], {}, profile, 0, PHASE, 2), null);
});

test('with nobody on its own side a bot turns to the other side', () => {
  // Under the line a bot aims up; the last one sent has no one above typing.
  const sentA = { ...A, has_submitted: 1 };
  assert.equal(pickTarget(B, [sentA, { ...bot, has_submitted: 1 }, { ...human, has_submitted: 1 }], {}, profile, 0, PHASE, 2), null);
  assert.equal(pickTarget(human, [sentA, { ...bot, has_submitted: 1 }, B], {}, profile, 0, PHASE, 2)?.user_name, 'B');
  // The leader aims down; with only someone above it typing, it hits them.
  assert.equal(pickTarget(bot, [A, { ...human, has_submitted: 1 }, { ...B, has_submitted: 1 }], {}, profile, 0, PHASE, 2)?.user_name, 'A');
});

// ---- Buying -----------------------------------------------------------------
const { buyForBot } = require('../arcade/bot-ticker');
const profiles = require('../../shared/arcadeBotProfiles.json');
const seeded = seed => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const shy = profiles.find(p => p.id === 'bot_syntaxpro'); // aggression 0.3

function shopPhase({ cash, difficulty, inventory = [], seed = 7, calls = 8 }) {
  const player = seat(2, 'Bot', 300, { cash });
  const state = { inventory: [...inventory], self_effects: [] };
  const participants = [player, seat(1, 'A', 320), seat(3, 'B', 120)];
  const memory = {};
  const random = seeded(seed);
  for (let i = 0; i < calls; i++) buyForBot(player, state, shy, random, { participants, memory, phase: 'SHOP_1', difficulty });
  return state.inventory.slice(inventory.length);
}

test('a shy bot with money buys an item in a medium room', () => {
  const bought = shopPhase({ cash: 500, difficulty: 'medium' });
  assert.equal(bought.length, 1);
  assert.notEqual(bought[0].id, 'aiHelper');
});

test('a bot buys nothing it cannot afford or has no room for', () => {
  assert.deepEqual(shopPhase({ cash: 100, difficulty: 'medium' }), []);
  const full = [{ id: 'inkFog' }, { id: 'inkFog' }, { id: 'inkFog' }];
  assert.deepEqual(shopPhase({ cash: 5000, difficulty: 'hard', inventory: full }), []);
});

test('bots in an easy room buy less often than in a hard one', () => {
  const count = difficulty => Array.from({ length: 200 }, (_, i) => shopPhase({ cash: 500, difficulty, seed: i + 1, calls: 3 }).length)
    .reduce((a, b) => a + b, 0);
  assert.ok(count('easy') < count('hard'), `easy ${count('easy')} hard ${count('hard')}`);
});
