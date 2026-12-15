const { test } = require('node:test');
const assert = require('node:assert/strict');
const { arcadeFixture } = require('./helpers/arcade-fixture');

test('room state never exposes drafts or submitted answers, even to a submitted viewer', async t => {
  const { call, db } = await arcadeFixture(t);
  await db.query("UPDATE arcade_participants SET has_submitted = 1, submitted_code = 'locked secret' WHERE user_name = 'bob'");
  const state = await call('/api/arcade/rooms/1');
  assert.equal(state.status, 200);
  for (const player of state.body.participants) {
    assert.equal(Object.hasOwn(player, 'draft_code'), false);
    assert.equal(Object.hasOwn(player, 'submitted_code'), false);
  }
  assert.equal((await call('/api/arcade/rooms/1', { user: null })).status, 401);
});

test('code access uses the signed-in member and preserves self, submitted and eliminated spectator rights', async t => {
  const { call, db } = await arcadeFixture(t);
  assert.equal((await call('/api/arcade/rooms/1/code/alice')).body.code, 'alice draft');
  assert.equal((await call('/api/arcade/rooms/1/code/bob')).status, 403);
  assert.equal((await call('/api/arcade/rooms/1/code/bob?viewer=bob')).status, 403);
  assert.equal((await call('/api/arcade/rooms/1/code/bob', { user: 'outsider' })).status, 404);
  await db.query("UPDATE arcade_participants SET has_submitted = 1, submitted_code = 'alice locked' WHERE user_name = 'alice'");
  assert.equal((await call('/api/arcade/rooms/1/code/alice')).body.code, 'alice locked');
  assert.equal((await call('/api/arcade/rooms/1/code/bob')).body.code, 'bob secret');
  await db.query("UPDATE arcade_participants SET has_submitted = 0, is_eliminated = 1 WHERE user_name = 'alice'");
  assert.equal((await call('/api/arcade/rooms/1/code/bob')).body.code, 'bob secret');
});

test('personal history cannot be used as an opponent answer key', async t => {
  const { call, db } = await arcadeFixture(t);
  const matchId = (await call('/api/arcade/rooms/1/start', { body: {} })).body.match_id;
  await db.query("INSERT INTO arcade_round_history (room_id,match_id,user_name,round_num,code,match_ended_at) VALUES (1,?,'bob',1,'historic secret',CURRENT_TIMESTAMP)", [matchId]);
  assert.equal((await call('/api/arcade/players/bob/history')).status, 403);
  assert.equal((await call('/api/arcade/rooms/1/round-history?user_name=bob')).status, 403);
  const own = await call('/api/arcade/players/bob/history', { user: 'bob' });
  assert.equal(own.body.matches[0].rounds[0].code, 'historic secret');
});

// Audit 2026-12-15: the room poll listed all four drawn problems from round 1
// on, so anyone could read rounds 2-4 from /api/arcade/tasks in advance.
test('the room poll shows only the problems of rounds that have started', async t => {
  const { call, db } = await arcadeFixture(t);
  // An easy room draws rounds 1-3 from easy and its finale from medium.
  await db.query("UPDATE arcade_rooms SET difficulty = 'easy'");
  for (const [id, difficulty] of [[1, 'easy'], [2, 'easy'], [3, 'easy'], [4, 'medium']]) {
    await db.query('INSERT INTO arcade_tasks (task_id, work_chars, difficulty) VALUES (?, 10, ?)', [id, difficulty]);
  }
  assert.equal((await call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', round_format: 'classic' } })).status, 200);
  assert.equal((await call('/api/arcade/rooms/1/start', { user: 'alice', body: {} })).status, 200);
  const [[drawn]] = await db.query('SELECT round_task_ids FROM arcade_rooms WHERE room_id = 1');
  const ids = drawn.round_task_ids;
  assert.equal(ids.length, 4);
  const seen = async user => (await call('/api/arcade/rooms/1', { user })).body.room.round_task_ids;
  assert.deepEqual(await seen('alice'), ids.slice(0, 1));
  assert.deepEqual(await seen('outsider'), ids.slice(0, 1));
  await db.query("UPDATE arcade_rooms SET phase = 'SHOP_2' WHERE room_id = 1");
  assert.deepEqual(await seen('alice'), ids.slice(0, 2));
  await db.query("UPDATE arcade_rooms SET phase = 'ROUND_3' WHERE room_id = 1");
  assert.deepEqual(await seen('alice'), ids.slice(0, 3));
  await db.query("UPDATE arcade_rooms SET phase = 'RESULT' WHERE room_id = 1");
  assert.deepEqual(await seen('alice'), ids);
});
