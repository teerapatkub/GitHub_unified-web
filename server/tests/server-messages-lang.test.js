// One language everywhere, server side: what a learner-facing route says follows
// X-PyArena-Lang, and a request without the header is Thai exactly as before.
// The real server is booted on a disposable database and driven over HTTP.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');

const THAI = /[฀-๿]/;

test('learner-facing server messages follow the request language', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_msglang');
  const server = await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());

  // lang undefined sends no header at all (an old client, a bot).
  const call = async (route, { lang, method = 'GET', body, token = server.token } = {}) => {
    const response = await fetch(`${server.baseURL}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-pyarena-request': '1',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(lang ? { 'X-PyArena-Lang': lang } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };

  await t.test('a bad lesson id', async () => {
    const en = await call('/api/lessons/abc', { lang: 'en' });
    assert.equal(en.status, 400);
    assert.ok(en.body.error && !THAI.test(en.body.error), en.body.error);
    const th = await call('/api/lessons/abc', { lang: 'th' });
    assert.equal(th.body.error, 'รหัสบทเรียนไม่ถูกต้อง');
    const none = await call('/api/lessons/abc');
    assert.equal(none.body.error, 'รหัสบทเรียนไม่ถูกต้อง');
    const odd = await call('/api/lessons/abc', { lang: 'fr' });
    assert.equal(odd.body.error, 'รหัสบทเรียนไม่ถูกต้อง');
  });

  await t.test('a wrong exercise answer gets its hint in the request language', async () => {
    const { rows: [ex] } = await db.query(`
      SELECT m.entry_id FROM problem_modes m JOIN problems p ON p.problem_id = m.problem_id
       WHERE m.mode = 'lesson' AND p.is_auto_gradable = 1
         AND p.solution_code IS NOT NULL AND btrim(p.solution_code) <> ''
         AND jsonb_array_length(p.test_cases) > 0
       ORDER BY m.entry_id LIMIT 1`);
    assert.ok(ex, 'the seeded bank has an auto-gradable lesson exercise');
    const submit = (lang) => call(`/api/exercises/${ex.entry_id}/submit`, {
      method: 'POST', lang, body: { user_id: server.userId, submitted_code: 'print("zzz")' },
    });
    const en = await submit('en');
    assert.equal(en.status, 400, JSON.stringify(en.body));
    assert.ok(en.body.error && !THAI.test(en.body.error), JSON.stringify(en.body));
    assert.ok(en.body.hint, JSON.stringify(en.body));
    assert.doesNotMatch(en.body.hint, THAI, en.body.hint);
    assert.doesNotMatch(en.body.detail, THAI, en.body.detail);
    const th = await submit('th');
    assert.match(th.body.error, THAI);
    assert.match(th.body.hint, THAI, th.body.hint);
    assert.match(th.body.detail, THAI, th.body.detail);
    // No header: Thai, exactly as before.
    const none = await submit(undefined);
    assert.equal(none.body.error, 'ยังผ่านไม่ครบทุกเทสเคส');
    assert.match(none.body.hint, THAI);
  });

  await t.test('the sign-in guard, the promotion exam and the placement test', async () => {
    const guarded = await call('/api/shop/items', { lang: 'en', token: null });
    assert.equal(guarded.status, 401);
    assert.equal(guarded.body.message, 'Please sign in again.');
    assert.equal((await call('/api/shop/items', { token: null })).body.message, 'กรุณาเข้าสู่ระบบอีกครั้ง');

    const exam = await call('/api/learning/promotion-exam/submit', { method: 'POST', lang: 'en', body: {} });
    assert.equal(exam.status, 400);
    assert.equal(exam.body.error, 'Send your answers.');
    const placement = await call('/api/assessment/submit', { method: 'POST', lang: 'en', body: {} });
    assert.equal(placement.body.error, 'Send the level option and your answers.');
    assert.equal((await call('/api/assessment/submit', { method: 'POST', body: {} })).body.error, 'ต้องส่งตัวเลือกระดับและคำตอบมาด้วย');
  });

  await t.test('profile, shop and mailbox refusals', async () => {
    for (const [route, opts] of [
      ['/api/shop/buy', { method: 'POST', body: { userId: server.userId, itemId: 999999 } }],
      ['/api/arcade/rooms/create', { method: 'POST', body: {} }],
      ['/api/password/forgot', { method: 'POST', body: { email: 'nope' }, token: null }],
      ['/api/mailbox/abc/read-all', { method: 'POST', body: {} }],
    ]) {
      const en = await call(route, { ...opts, lang: 'en' });
      const text = en.body?.error || en.body?.message;
      assert.ok(text, `${route}: ${JSON.stringify(en)}`);
      assert.doesNotMatch(text, THAI, `${route} en: ${text}`);
      const th = await call(route, { ...opts, lang: 'th' });
      const thText = th.body?.error || th.body?.message;
      assert.match(thText, THAI, `${route} th: ${thText}`);
    }
  });
});
