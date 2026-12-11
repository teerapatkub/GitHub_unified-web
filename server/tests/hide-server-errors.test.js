// runtime/hideServerErrors.js: a 500 reaches the player as a plain message,
// whatever the handler put in it (docs/bug-reports/2026-12-11-pentest.md,
// finding 4). Exercised with a stand-in request and response, so every case is
// a 500 on purpose rather than whatever a route happens to break on.
const assert = require('node:assert/strict');
const test = require('node:test');
const { answerUncaughtErrors, hideServerErrorDetails } = require('../runtime/hideServerErrors');

const fakeExchange = () => {
  const req = { method: 'POST', originalUrl: '/api/x', headers: {}, query: {} };
  const res = {
    statusCode: 200,
    headersSent: false,
    sent: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.sent = body; return this; },
    end() { return this; },
  };
  return { req, res };
};

const quietly = (fn) => (t) => {
  t.mock.method(console, 'error', () => {});
  return fn(t);
};

const LEAK = /sql:|SELECT |22P02|stack|\.js:\d+/;

test('a 500 keeps its other fields but loses the error text', quietly(() => {
  const { req, res } = fakeExchange();
  hideServerErrorDetails(req, res, () => {});
  res.status(500).json({
    success: false,
    error: 'error [22P02] invalid input sql: SELECT 1 at Z:\\code\\x.js:12:3',
    details: 'stack ...',
    sql: 'SELECT 1',
  });
  assert.equal(res.sent.success, false);
  assert.equal(typeof res.sent.error, 'string');
  assert.ok(res.sent.error.length > 0);
  assert.doesNotMatch(JSON.stringify(res.sent), LEAK);
  assert.equal(res.sent.details, undefined);
  assert.equal(res.sent.sql, undefined);
}));

test('other statuses pass through unchanged', quietly(() => {
  for (const status of [200, 400, 403, 404, 503]) {
    const { req, res } = fakeExchange();
    hideServerErrorDetails(req, res, () => {});
    res.status(status).json({ error: 'what the player did wrong' });
    assert.deepEqual(res.sent, { error: 'what the player did wrong' }, String(status));
  }
}));

test('an error no route caught is answered in JSON without its stack', quietly(() => {
  const { req, res } = fakeExchange();
  answerUncaughtErrors(new Error('boom at Z:\\code\\server.js:99:1'), req, res, () => {});
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(JSON.stringify(res.sent), /boom|\.js:\d+/);
}));

test('a client error Express raised keeps its 4xx status', quietly(() => {
  const { req, res } = fakeExchange();
  answerUncaughtErrors(Object.assign(new Error('Unexpected token } in JSON'), { status: 400 }), req, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.doesNotMatch(JSON.stringify(res.sent), /Unexpected token/);
}));
