// Posting a Competitive challenge must not be a way to make coins
// (docs/bug-reports/2026-11-29-bug-hunt.md, C2). Before this, a player with
// 100 coins posted a challenge worth 999,999, accepted and solved it
// themselves, claimed the mail, and had 1,000,099 coins. Also covered: the
// daily posting limit of 3 per player (admins exempt), and a solver being paid
// once per challenge however many times they accept and submit again.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');

const CASES = [{ input: '1', expected: '1' }, { input: '2', expected: '2' }];
const ECHO = 'a = input()\nprint(a)';
let serial = 0;
const post = (player, overrides = {}) => player.call('/api/competitive/challenges', {
  body: {
    title: `โจทย์ทดสอบ ${++serial}`,
    description: 'พิมพ์ค่าที่รับเข้ามา',
    reward: 300,
    time_limit: 300,
    test_cases: CASES,
    ...overrides,
  },
});

test('Competitive posting cannot mint coins and is limited to 3 a day', { timeout: 600_000 }, async t => {
  const url = await createTestDatabase(t, 'pyarena_cposting');
  const server = await startServer(t, { url, players: ['solver', 'burst', 'boss'] });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  await db.query('UPDATE users SET level = 10, virtual_currency = 100');
  const { solver, burst, boss } = server.players;
  const mailCoins = async (userId, title) => {
    const { rows } = await db.query(
      'SELECT COALESCE(SUM(attachment_coins), 0)::int AS n FROM user_mailbox WHERE user_id = $1 AND content LIKE $2',
      [userId, `%${title}%`],
    );
    return rows[0].n;
  };

  await t.test('rewards and time limits outside the allowed range are refused, and nothing is created', async () => {
    const { rows: [before] } = await db.query("SELECT COUNT(*)::int AS n FROM problem_modes WHERE mode = 'competitive'");
    for (const bad of [{ reward: 999999 }, { reward: -500 }, { reward: 0 }, { reward: 'abc' }, { reward: 12.5 }, { time_limit: 0 }, { time_limit: 999999 }, { time_limit: 'xyz' }]) {
      const res = await post(boss, bad);
      assert.equal(res.status, 400, `${JSON.stringify(bad)} -> ${JSON.stringify(res.body)}`);
      assert.ok(res.body.error, 'the refusal says why');
    }
    const { rows: [after] } = await db.query("SELECT COUNT(*)::int AS n FROM problem_modes WHERE mode = 'competitive'");
    assert.equal(after.n, before.n);
  });

  await t.test('a player cannot choose their own closing date', async () => {
    const res = await post(boss, { expires_at: '2099-12-31T00:00:00Z' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { rows: [row] } = await db.query('SELECT expires_at FROM multiplayer_challenges WHERE challenge_id = $1', [res.body.challenge_id]);
    assert.ok(new Date(row.expires_at).getTime() < Date.now() + 25 * 3600_000, 'closes within a day, not in 2099');
  });

  await t.test('the creator can neither accept nor submit their own challenge', async () => {
    const res = await post(server, { reward: 1000 });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const id = res.body.challenge_id;
    const accept = await server.call(`/api/competitive/challenges/${id}/accept`, { body: { user_id: server.userId } });
    assert.equal(accept.status, 403, JSON.stringify(accept.body));
    const submit = await server.call(`/api/competitive/challenges/${id}/submit`, { body: { user_id: server.userId, code: ECHO } });
    assert.equal(submit.status, 403, JSON.stringify(submit.body));
    const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM user_mailbox WHERE user_id = $1 AND attachment_coins > 0', [server.userId]);
    assert.equal(rows[0].n, 0, 'no coins were mailed to the creator');
  });

  await t.test('a solver is paid once per challenge, and the creator bonus once per solver', async () => {
    const title = `จ่ายครั้งเดียว ${Date.now()}`;
    const created = await post(server, { title, reward: 500 });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.challenge_id;

    const solveOnce = async () => {
      const accept = await solver.call(`/api/competitive/challenges/${id}/accept`, { body: { user_id: solver.userId } });
      assert.equal(accept.status, 200, JSON.stringify(accept.body));
      const submit = await solver.call(`/api/competitive/challenges/${id}/submit`, { body: { user_id: solver.userId, code: ECHO } });
      assert.equal(submit.status, 200, JSON.stringify(submit.body));
      return submit.body;
    };
    const first = await solveOnce();
    assert.ok(first.rewardCoins > 0, 'the first correct answer is paid');
    const paid = await mailCoins(solver.userId, title);
    const bonus = await mailCoins(server.userId, title);
    assert.equal(paid, first.rewardCoins);
    assert.ok(bonus > 0, 'the creator gets a bonus for a solver');

    const second = await solveOnce();
    assert.equal(second.rewardCoins, 0, 'solving again pays nothing');
    assert.equal(second.creatorBonusCoins, 0);
    assert.equal(await mailCoins(solver.userId, title), paid);
    assert.equal(await mailCoins(server.userId, title), bonus);
  });

  await t.test('a player may post 3 challenges a day; the 4th is refused and the quota says so', async () => {
    // `server` (the probe player) has posted 2 above.
    const quotaBefore = await server.call('/api/competitive/post-quota', { method: 'GET' });
    assert.equal(quotaBefore.status, 200, JSON.stringify(quotaBefore.body));
    assert.deepEqual(
      { limit: quotaBefore.body.limit, used: quotaBefore.body.used, remaining: quotaBefore.body.remaining },
      { limit: 3, used: 2, remaining: 1 },
    );
    assert.equal((await post(server)).status, 201);
    const fourth = await post(server);
    assert.equal(fourth.status, 429, JSON.stringify(fourth.body));
    assert.ok(fourth.body.error);
    const quotaAfter = await server.call('/api/competitive/post-quota', { method: 'GET' });
    assert.equal(quotaAfter.body.remaining, 0);
  });

  await t.test('five posts sent at once still create only three', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => post(burst)));
    assert.equal(results.filter(r => r.status === 201).length, 3, JSON.stringify(results.map(r => r.status)));
    assert.equal(results.filter(r => r.status === 429).length, 2);
  });

  await t.test('admins are not limited per day', async () => {
    await db.query('UPDATE users SET role = $1 WHERE user_id = $2', ['admin', boss.userId]);
    // boss posted 1 above; 3 more makes 4.
    for (let i = 0; i < 3; i += 1) assert.equal((await post(boss)).status, 201);
    const quota = await boss.call('/api/competitive/post-quota', { method: 'GET' });
    assert.equal(quota.body.unlimited, true);
  });
});
