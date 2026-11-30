const { test } = require('node:test');
const assert = require('node:assert/strict');
const { arcadeFixture } = require('./helpers/arcade-fixture');

// Spec 0005 tickets 01–02: the host's settings form must never silently turn a
// private room public, and max_players can never drop below who is already in.

async function privateRoom(t) {
  const fixture = await arcadeFixture(t);
  const set = await fixture.call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', password: 'secret1' } });
  assert.equal(set.status, 200);
  return fixture;
}

async function bobCanJoinWith(call, password) {
  await call('/api/arcade/rooms/1/leave', { user: 'bob', body: { user_name: 'bob' } });
  return call('/api/arcade/rooms/join', { user: 'bob', body: { room_code_or_id: 'ARC-TEST', user_name: 'bob', password } });
}

test('saving settings without touching the password keeps the room private', async t => {
  const { call } = await privateRoom(t);
  const saved = await call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', room_name: 'Renamed', max_players: 4 } });
  assert.equal(saved.status, 200);
  const room = (await call('/api/arcade/rooms/1')).body.room;
  assert.equal(room.room_name, 'Renamed');
  assert.equal(room.is_password_protected, true);
  assert.equal((await bobCanJoinWith(call, 'secret1')).status, 200);
});

test('an empty password string is not a request to remove it', async t => {
  const { call } = await privateRoom(t);
  await call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', room_name: 'Test room', password: '' } });
  assert.equal((await call('/api/arcade/rooms/1')).body.room.is_password_protected, true);
  assert.equal((await bobCanJoinWith(call, '')).status, 401);
});

test('clear_password is the only way to make the room public', async t => {
  const { call } = await privateRoom(t);
  await call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', clear_password: true } });
  assert.equal((await call('/api/arcade/rooms/1')).body.room.is_password_protected, false);
  assert.equal((await bobCanJoinWith(call, undefined)).status, 200);
});

test('a new password is stored as bcrypt and never sent to clients', async t => {
  const { call, db } = await privateRoom(t);
  const [[row]] = await db.query('SELECT password FROM arcade_rooms WHERE room_id = 1');
  assert.match(row.password, /^\$2[aby]\$10\$/);
  const state = await call('/api/arcade/rooms/1');
  assert.equal(Object.hasOwn(state.body.room, 'password'), false);
  const list = await call('/api/arcade/rooms');
  assert.equal(JSON.stringify(list.body).includes(row.password), false);
});

test('max_players cannot drop below the people already in the room', async t => {
  const { call, db } = await arcadeFixture(t);
  await call('/api/arcade/rooms/1/add-bot', { body: { host_name: 'alice' } });
  const refused = await call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', max_players: 2 } });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /[฀-๿]/);
  const [[room]] = await db.query('SELECT max_players FROM arcade_rooms WHERE room_id = 1');
  assert.equal(room.max_players, 5);

  const allowed = await call('/api/arcade/rooms/1/settings', { body: { host_name: 'alice', max_players: 3 } });
  assert.equal(allowed.status, 200);
  const [[after]] = await db.query('SELECT max_players FROM arcade_rooms WHERE room_id = 1');
  assert.equal(after.max_players, 3);
});

// Spec 0005 ticket 07 (A8): the lobby showed "0 / 5" with no host for 2–4 s
// because create answered without anyone in the room.
test('creating a room answers with the host already seated', async t => {
  const { call, db } = await arcadeFixture(t);
  await call('/api/arcade/rooms/1/leave', { body: { user_name: 'alice' } });
  const created = await call('/api/arcade/rooms/create', {
    body: { host_name: 'alice', room_name: 'Fresh', round_duration_mode: 'quick', difficulty: 'easy', password: 'pw1' },
  });
  assert.equal(created.status, 200);
  assert.equal(created.body.room.max_players, 5);
  assert.equal(created.body.room.round_duration_mode, 'quick');
  assert.equal(created.body.room.difficulty, 'easy');
  assert.equal(created.body.room.is_password_protected, true);
  assert.equal(Object.hasOwn(created.body.room, 'password'), false);
  assert.deepEqual(created.body.participants.map(p => [p.user_name, p.is_host]), [['alice', 1]]);
  const [[row]] = await db.query('SELECT room_id, password FROM arcade_rooms WHERE room_code = ?', [created.body.room.room_code]);
  assert.equal(row.room_id, created.body.room.room_id);
  assert.match(row.password, /^\$2[aby]\$10\$/);
});

// 2026-11-30: a new room picks easy, medium or hard. The retired mixed
// 'default', or no choice at all, starts an easy room.
test('a new room is easy, medium or hard, never the retired default', async t => {
  const { call } = await arcadeFixture(t);
  await call('/api/arcade/rooms/1/leave', { body: { user_name: 'alice' } });
  for (const [sent, kept] of [['medium', 'medium'], ['hard', 'hard'], ['default', 'easy'], [undefined, 'easy'], ['insane', 'easy']]) {
    const created = await call('/api/arcade/rooms/create', {
      body: { host_name: 'alice', room_name: `Room ${sent}`, difficulty: sent },
    });
    assert.equal(created.status, 200, String(sent));
    assert.equal(created.body.room.difficulty, kept, String(sent));
    await call(`/api/arcade/rooms/${created.body.room.room_id}/leave`, { body: { user_name: 'alice' } });
  }
});

test('only the host can change settings', async t => {
  const { call } = await arcadeFixture(t);
  const res = await call('/api/arcade/rooms/1/settings', { user: 'bob', body: { host_name: 'bob', clear_password: true } });
  assert.equal(res.status, 403);
});
