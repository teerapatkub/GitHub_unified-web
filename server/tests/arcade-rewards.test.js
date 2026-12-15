const { test } = require('node:test');
const assert = require('node:assert/strict');
const { coinRewardByRank: COINS } = require('../../shared/arcadeConfig.json');
const { arcadeFixture } = require('./helpers/arcade-fixture');
const { createArcadePhaseFinalizer } = require('../arcade/phase-finalizer');

async function finishableMatch(db, call, roomId = 1) {
  const start = await call(`/api/arcade/rooms/${roomId}/start`, { body: {} });
  assert.equal(start.status, 200);
  await db.query("UPDATE arcade_participants SET score = CASE WHEN user_name = 'alice' THEN 500 ELSE 100 END WHERE room_id = ?", [roomId]);
  await db.query("UPDATE arcade_rooms SET phase = 'ROUND_2', phase_deadline = CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE room_id = ?", [roomId]);
  return (await call(`/api/arcade/rooms/${roomId}`)).body.room;
}

test('finishing a match pays each account once despite concurrent and repeated workers', async t => {
  const { db, call } = await arcadeFixture(t);
  const room = await finishableMatch(db, call);
  const first = createArcadePhaseFinalizer({ db });
  const restarted = createArcadePhaseFinalizer({ db });
  await Promise.all([first(room), restarted(room)]);
  await restarted(room);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1]);
  assert.equal((await call('/api/auth/me', { user: 'bob' })).body.virtual_currency, COINS[2]);
  const state = (await call('/api/arcade/rooms/1')).body;
  assert.equal(state.room.phase, 'RESULT');
  assert.deepEqual(state.participants.map(p => p.coins_awarded), [COINS[1], COINS[2]]);
});

test('wallet, career statistics and match completion roll back together before a retry', async t => {
  const { db, call } = await arcadeFixture(t);
  const room = await finishableMatch(db, call);
  await db.query(`CREATE FUNCTION reject_stats() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stats unavailable'; END $$`);
  await db.query('CREATE TRIGGER fail_stats BEFORE INSERT ON arcade_player_stats FOR EACH ROW EXECUTE FUNCTION reject_stats()');
  const finalize = createArcadePhaseFinalizer({ db });
  await assert.rejects(finalize(room), /stats unavailable/);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, 0);
  assert.equal((await call('/api/arcade/rooms/1')).body.room.phase, 'ROUND_2');
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.matches_played, 0);
  await db.query('DROP TRIGGER fail_stats ON arcade_player_stats');
  await createArcadePhaseFinalizer({ db })(room);
  await finalize(room);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1]);
  assert.deepEqual((await call('/api/arcade/players/alice/stats')).body.stats,
    { user_name: 'alice', matches_played: 1, wins: 1, best_rank: 1, total_score: 500, total_cash_earned: 500 });
  assert.deepEqual((await call('/api/arcade/players/bob/stats')).body.stats,
    { user_name: 'bob', matches_played: 1, wins: 0, best_rank: 2, total_score: 100, total_cash_earned: 500 });
});

test('final standings include bots and break tied scores consistently without paying bots', async t => {
  const { db, call } = await arcadeFixture(t);
  await db.query("INSERT INTO users (username) VALUES ('Bot_Test')");
  await db.query("INSERT INTO arcade_participants (room_id, user_name, participant_kind, bot_profile) VALUES (1, 'Bot_Test', 'bot', 'bot_pyninja')");
  const room = await finishableMatch(db, call);
  // An already-eliminated bot has a fixed score, so no synthetic random score is involved.
  // All three tie at 500 with no round results recorded, so nothing in play
  // tells alice and bob apart and the row order settles it (standings.js;
  // real rounds always leave results). Bob goes out in round 2 and so ranks
  // above the bot, which was already out.
  await db.query("UPDATE arcade_participants SET score = 500, is_eliminated = CASE WHEN user_name = 'Bot_Test' THEN 1 ELSE 0 END");
  await createArcadePhaseFinalizer({ db })(room);
  const state = (await call('/api/arcade/rooms/1')).body;
  assert.deepEqual(state.room.final_standings.map(p => [p.name, p.rank, p.coins, p.eliminated]),
    [['alice', 1, COINS[1], false], ['bob', 2, COINS[2], true], ['Bot_Test', 3, 0, true]]);
  assert.equal((await call('/api/arcade/players/Bot_Test/stats')).body.stats.matches_played, 0);
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.wins, 1);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1]);
  assert.equal((await call('/api/auth/me', { user: 'bob' })).body.virtual_currency, COINS[2]);
});

test('a fault paying the second account leaves no partial payout or completed history', async t => {
  const { db, call } = await arcadeFixture(t);
  const room = await finishableMatch(db, call);
  await db.query("INSERT INTO arcade_round_history (room_id,match_id,user_name,round_num,code) VALUES (1,?,'alice',1,'saved answer')", [room.current_match_id]);
  await db.query(`CREATE FUNCTION reject_bob_wallet() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.username = 'bob' THEN RAISE EXCEPTION 'wallet unavailable'; END IF; RETURN NEW; END $$`);
  await db.query('CREATE TRIGGER fail_wallet BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION reject_bob_wallet()');
  await assert.rejects(createArcadePhaseFinalizer({ db })(room), /wallet unavailable/);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, 0);
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.matches_played, 0);
  assert.deepEqual((await call('/api/arcade/players/alice/history')).body.matches, []);
  const failed = (await call('/api/arcade/rooms/1')).body;
  assert.equal(failed.room.phase, 'ROUND_2');
  assert.equal(failed.room.final_standings, null);
  assert.ok(failed.participants.every(p => p.coins_awarded === 0));
  await db.query('DROP TRIGGER fail_wallet ON users');
  await createArcadePhaseFinalizer({ db })(room);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1]);
  assert.equal((await call('/api/arcade/players/alice/history')).body.matches.length, 1);
});

test('rematches pay separately and retain rewards after players leave and the room is deleted', async t => {
  const { db, call } = await arcadeFixture(t);
  const first = await finishableMatch(db, call);
  await createArcadePhaseFinalizer({ db })(first);
  assert.equal((await call('/api/arcade/rooms/1/finish-choice', { body: { choice: 'REMAIN' } })).status, 200);
  assert.equal((await call('/api/arcade/rooms/1/finish-choice', { user: 'bob', body: { choice: 'REMAIN' } })).status, 200);
  const second = await finishableMatch(db, call);
  await createArcadePhaseFinalizer({ db })(first);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1]);
  await createArcadePhaseFinalizer({ db })(second);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1] * 2);
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.matches_played, 2);
  await db.query('DELETE FROM arcade_rooms WHERE room_id = 1');
  await require('../arcade/migrate-rewards').migrateArcadeRewards(db);
  await createArcadePhaseFinalizer({ db })(second);
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1] * 2);
  assert.equal((await call('/api/auth/me', { user: 'bob' })).body.virtual_currency, COINS[2] * 2);
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.wins, 2);
});

test('separate matches for the same accounts settle concurrently without lost credits', async t => {
  const { db, call } = await arcadeFixture(t);
  const first = await finishableMatch(db, call);
  await db.query("INSERT INTO arcade_rooms (room_code,host_name) VALUES ('SECOND','alice')");
  await db.query("INSERT INTO arcade_participants (room_id,user_name,is_host) VALUES (2,'bob',0),(2,'alice',1)");
  const second = await finishableMatch(db, call, 2);
  await Promise.all([first, second].map(room => createArcadePhaseFinalizer({ db })(room)));
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1] * 2);
  assert.equal((await call('/api/auth/me', { user: 'bob' })).body.virtual_currency, COINS[2] * 2);
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.matches_played, 2);
});

test('a post-commit hook failure and a restarted ticker cannot repay a completed match', async t => {
  const { settleDueArcadeRooms } = require('../arcade/match-ticker');
  const { db, call } = await arcadeFixture(t);
  await finishableMatch(db, call);
  const failures = await settleDueArcadeRooms({ db, afterMatchSettled: async () => { throw new Error('post-commit interruption'); } });
  assert.equal(failures.length, 1);
  assert.equal((await call('/api/arcade/rooms/1')).body.room.phase, 'RESULT');
  await settleDueArcadeRooms({ db });
  assert.equal((await call('/api/auth/me')).body.virtual_currency, COINS[1]);
  assert.equal((await call('/api/arcade/players/alice/stats')).body.stats.matches_played, 1);
});

// Audit 2026-12-15: in a 0-0 match the player knocked out in round 2 was ranked
// first and paid the winner's coins, above the player who survived to the end.
test('a survivor ranks above an eliminated player with the same score', async t => {
  const { db, call } = await arcadeFixture(t);
  const room = await finishableMatch(db, call);
  await db.query("UPDATE arcade_participants SET score = 0, is_eliminated = CASE WHEN user_name = 'alice' THEN 1 ELSE 0 END");
  await createArcadePhaseFinalizer({ db })(room);
  const state = (await call('/api/arcade/rooms/1')).body;
  assert.deepEqual(state.room.final_standings.map(p => [p.name, p.rank, p.coins]),
    [['bob', 1, COINS[1]], ['alice', 2, COINS[2]]]);
});
