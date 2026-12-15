// Level totals at the elimination line are settled by play, never by who
// joined the room first, and players who never scored lose together
// (docs/superpowers/specs/2026-12-15-arcade-tie-break-design.md).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { coinRewardByRank: COINS } = require('../../shared/arcadeConfig.json');
const { arcadeFixture } = require('./helpers/arcade-fixture');
const { createArcadePhaseFinalizer } = require('../arcade/phase-finalizer');

async function endRoundTwo(db, call, setup) {
  const start = await call('/api/arcade/rooms/1/start', { body: {} });
  assert.equal(start.status, 200);
  await setup();
  await db.query("UPDATE arcade_rooms SET phase = 'ROUND_2', phase_deadline = CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE room_id = 1");
  const room = (await call('/api/arcade/rooms/1')).body.room;
  await createArcadePhaseFinalizer({ db })(room);
  return (await call('/api/arcade/rooms/1')).body;
}

test('level totals at the line go to whoever sent first, not to who joined first', async t => {
  const { db, call } = await arcadeFixture(t);
  const state = await endRoundTwo(db, call, async () => {
    // Same total, same round-1 score, tests and quality: bob sent 20 s earlier.
    const marks = elapsed => JSON.stringify([{ round: 1, score: 500, pass: 3, quality: 60, elapsed }]);
    await db.query("UPDATE arcade_participants SET score = 500, round_marks = CASE WHEN user_name = 'alice' THEN ?::jsonb ELSE ?::jsonb END WHERE room_id = 1",
      [marks(40), marks(20)]);
  });
  assert.equal(state.room.phase, 'RESULT');
  assert.deepEqual(state.room.final_standings.map(p => [p.name, p.rank, p.coins, p.eliminated]),
    [['bob', 1, COINS[1], false], ['alice', 2, COINS[2], true]]);
  assert.deepEqual(state.room.last_round_summary.tieBreak, { rule: 'submit_order', out: 'alice', safe: 'bob' });
  const [rows] = await db.query("SELECT user_name, eliminated_round, eliminated_no_score, jsonb_array_length(round_marks) AS marks FROM arcade_participants WHERE room_id = 1 ORDER BY user_name");
  assert.deepEqual(rows.map(r => [r.user_name, r.eliminated_round, r.eliminated_no_score, Number(r.marks)]),
    [['alice', 2, false, 2], ['bob', null, false, 2]]);
  assert.equal((await call('/api/arcade/players/bob/stats')).body.stats.wins, 1);
});

test('when nobody on the line ever scored, they all lose and nobody is paid or wins', async t => {
  const { db, call } = await arcadeFixture(t);
  const state = await endRoundTwo(db, call, async () => {});
  assert.equal(state.room.phase, 'RESULT');
  assert.deepEqual(state.room.final_standings.map(p => [p.name, p.coins, p.eliminated, p.noScore]),
    [['alice', 0, true, true], ['bob', 0, true, true]]);
  assert.deepEqual(state.room.last_round_summary.tieBreak, { rule: 'no_score' });
  assert.equal((await call('/api/auth/me')).body.virtual_currency, 0);
  assert.equal((await call('/api/auth/me', { user: 'bob' })).body.virtual_currency, 0);
  for (const name of ['alice', 'bob']) {
    const stats = (await call(`/api/arcade/players/${name}/stats`)).body.stats;
    assert.equal(stats.matches_played, 1);
    assert.equal(stats.wins, 0);
    assert.equal(stats.best_rank, null);
  }
});

test('a new match clears the round marks and elimination of the last one', async t => {
  const { db, call } = await arcadeFixture(t);
  await endRoundTwo(db, call, async () => {});
  assert.equal((await call('/api/arcade/rooms/1/finish-choice', { body: { choice: 'REMAIN' } })).status, 200);
  assert.equal((await call('/api/arcade/rooms/1/finish-choice', { user: 'bob', body: { choice: 'REMAIN' } })).status, 200);
  const start = await call('/api/arcade/rooms/1/start', { body: {} });
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const [rows] = await db.query('SELECT round_marks, eliminated_round, eliminated_no_score FROM arcade_participants WHERE room_id = 1');
  for (const row of rows) assert.deepEqual([row.round_marks, row.eliminated_round, row.eliminated_no_score], [[], null, false]);
});
