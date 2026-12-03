// Competitive cards and result mail (docs/bug-reports/2026-11-29-bug-hunt.md):
// L6 - a wrong answer can be sent again, so the list says which submissions
//      passed (is_solved) and the card offers "ส่งใหม่".
// L8 - the result mail in Thai is Thai all through: the built-in test
//      challenges use their Thai names and the rubric advice is in Thai.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');

const ECHO = 'a = input()\nprint(a)';
const WRONG = 'print("nope")';

test('Competitive: wrong answers can be retried and the Thai mail stays Thai', { timeout: 600_000 }, async t => {
  const url = await createTestDatabase(t, 'pyarena_cretry');
  const server = await startServer(t, { url, players: ['solver'], env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '', LLM_JUDGE_MODEL: '' } });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  await db.query('UPDATE users SET level = 10, virtual_currency = 100');
  const { solver } = server.players;

  const card = async (id) => {
    const res = await solver.call(`/api/competitive/challenges?userId=${solver.userId}`, { method: 'GET' });
    const list = Array.isArray(res.body) ? res.body : res.body.challenges;
    return list.find((c) => Number(c.challenge_id) === Number(id));
  };
  const send = async (id, code) => {
    const accept = await solver.call(`/api/competitive/challenges/${id}/accept`, { body: { user_id: solver.userId } });
    assert.equal(accept.status, 200, JSON.stringify(accept.body));
    const submit = await solver.call(`/api/competitive/challenges/${id}/submit`, { body: { user_id: solver.userId, code } });
    assert.equal(submit.status, 200, JSON.stringify(submit.body));
  };
  const latestMail = async () => (await db.query(
    'SELECT title, content FROM user_mailbox WHERE user_id = $1 ORDER BY mail_id DESC LIMIT 1', [solver.userId])).rows[0];

  await t.test('a wrong answer is submitted but not solved, and can be sent again', async () => {
    const created = await server.call('/api/competitive/challenges', {
      body: { title: 'ทวนค่า', description: 'พิมพ์ค่าที่รับเข้ามา', reward: 300, time_limit: 300, test_cases: [{ input: '1', expected: '1' }, { input: '2', expected: '2' }] },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.challenge_id;

    await send(id, WRONG);
    assert.deepEqual([(await card(id)).is_submitted, (await card(id)).is_solved], [1, 0]);
    const mail = await latestMail();
    assert.doesNotMatch(mail.content, /Rubric score/);
    assert.match(mail.content, /คะแนนตามเกณฑ์/);

    await send(id, ECHO);
    assert.deepEqual([(await card(id)).is_submitted, (await card(id)).is_solved], [1, 1]);
  });

  await t.test('a built-in test challenge is named in Thai in the Thai mail', async () => {
    const { rows: [hello] } = await db.query(
      "SELECT challenge_id FROM multiplayer_challenges WHERE is_test = 1 AND title LIKE '%Hello World%' LIMIT 1");
    assert.ok(hello, 'the seed has the Hello World test challenge');
    await send(hello.challenge_id, 'print("Hello World")');
    const mail = await latestMail();
    assert.match(mail.title, /โจทย์ทดสอบ 1: การแสดงผลข้อความ/);
    assert.doesNotMatch(mail.title, /Hello World/);
  });
});
