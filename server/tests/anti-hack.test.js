const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { createAntiHackGuard } = require('../security/anti-hack');

function runGuard(guard, { userId = 7, ip = '127.0.0.1', body = {} } = {}) {
  const res = new EventEmitter();
  res.statusCode = 200;
  res.headers = {};
  res.status = (code) => { res.statusCode = code; return res; };
  res.set = (name, value) => { res.headers[name] = value; return res; };
  res.json = (value) => { res.body = value; return res; };
  let continued = false;
  guard({ player: { user_id: userId }, ip, body }, res, () => { continued = true; });
  return { res, continued: () => continued };
}

test('learning API guard rejects non-text and oversized code before route work', () => {
  const guard = createAntiHackGuard({ maxCodeBytes: 4 });
  const nonText = runGuard(guard, { body: { submitted_code: ['print(1)'] } });
  assert.equal(nonText.res.statusCode, 400);
  assert.equal(nonText.continued(), false);

  const oversized = runGuard(guard, { body: { code: '12345' } });
  assert.equal(oversized.res.statusCode, 413);
  assert.equal(oversized.continued(), false);
});

test('learning API guard rejects oversized quiz answer objects', () => {
  const guard = createAntiHackGuard({ maxAnswers: 2, maxAnswerLength: 3 });
  const tooMany = runGuard(guard, { body: { answers: { 0: 'a', 1: 'b', 2: 'c' } } });
  assert.equal(tooMany.res.statusCode, 400);

  const tooLong = runGuard(guard, { body: { answers: { 0: 'long' } } });
  assert.equal(tooLong.res.statusCode, 400);
});

test('learning API guard caps concurrent writes per account', () => {
  const guard = createAntiHackGuard({ maxConcurrentPerUser: 1 });
  const first = runGuard(guard);
  assert.equal(first.continued(), true);

  const blocked = runGuard(guard);
  assert.equal(blocked.res.statusCode, 429);
  assert.equal(blocked.res.headers['Retry-After'], '60');

  first.res.emit('finish');
  const after = runGuard(guard);
  assert.equal(after.continued(), true);
  after.res.emit('finish');
});

test('learning API guard limits repeated requests per account', () => {
  const guard = createAntiHackGuard({ maxRequestsPerUser: 1 });
  const first = runGuard(guard);
  first.res.emit('finish');

  const second = runGuard(guard);
  assert.equal(second.res.statusCode, 429);
  assert.equal(second.continued(), false);
});
