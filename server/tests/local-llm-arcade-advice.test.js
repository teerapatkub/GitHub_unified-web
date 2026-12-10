// Post-match Arcade advice from the local model - Spec 0004, ticket 04. The real
// server is booted against a fake Ollama and driven through
// POST /api/arcade/history/:id/advice, the call the round-history panel makes.
// Scores are never involved: the row already holds the measured result.
const assert = require('node:assert/strict');
const test = require('node:test');
const { startServerWithFakeOllama } = require('./helpers/start-server');

const ADVICE_MODEL = 'scb10x/typhoon2.1-gemma3-4b';
const FINDINGS = [{ criterion: 'standard', line: 2, th: 'ชื่อ myList ควรเป็น snake_case', en: 'name myList should be snake_case' }];
const THAI = /[฀-๿]/;

// One finished round of a finished match, played by the probe player.
let rounds = 0;
async function seedFinishedRound(db, username) {
  rounds += 1;
  const code = `ARC-A${rounds}`;
  const { rows: [room] } = await db.query(
    "INSERT INTO arcade_rooms (room_code, room_name, host_name) VALUES ($1, 'Advice room', $2) RETURNING room_id", [code, username]);
  const { rows: [match] } = await db.query(
    "INSERT INTO arcade_matches (room_id, room_code, room_name, ended_at) VALUES ($1, $2, 'Advice room', now()) RETURNING match_id",
    [room.room_id, code]);
  const { rows: [history] } = await db.query(
    `INSERT INTO arcade_round_history
       (room_id, match_id, user_name, round_num, code, pass_count, total_count, quality_score, match_ended_at, quality_rubric, quality_source)
     VALUES ($1, $2, $3, 1, $4, 3, 3, 90, now(), $5, 'metrics') RETURNING id`,
    [room.room_id, match.match_id, username, 'def total(xs):\n    myList = xs\n    return sum(myList)',
      JSON.stringify({ time: 100, efficiency: 100, standard: 70, findings: FINDINGS })]);
  return history.id;
}

async function boot(t, prefix, envFor) {
  const { ollama, server, db } = await startServerWithFakeOllama(t, { prefix, envFor });
  const { rows: [player] } = await db.query('SELECT username FROM users WHERE user_id = $1', [server.userId]);
  return { ollama, server, db, username: player.username };
}

const ask = (server, id) => server.call(`/api/arcade/history/${id}/advice`, { body: {} });
const storedAdvice = async (db, id) => (await db.query('SELECT quality_feedback FROM arcade_round_history WHERE id = $1', [id])).rows[0].quality_feedback;

test('post-match advice comes from the local model, once per round', { timeout: 600_000 }, async t => {
  const { ollama, server, db, username } = await boot(t, 'pyarena_advice', o => ({
    LLM_BASE_URL: o.baseURL, LLM_ADVICE_MODEL: ADVICE_MODEL, LLM_TIMEOUT_MS: '1500',
  }));

  await t.test('the advice is the model\'s, asked of the advice model, and kept', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.reset();
    ollama.respond(() => ({ content: 'ลองตั้งชื่อตัวแปรแบบ snake_case เช่น my_list นะ' }));
    const res = await ask(server, id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body, { advice: 'ลองตั้งชื่อตัวแปรแบบ snake_case เช่น my_list นะ', source: 'ai' });
    assert.equal(await storedAdvice(db, id), 'ลองตั้งชื่อตัวแปรแบบ snake_case เช่น my_list นะ');
    const [sent] = ollama.chatRequests();
    assert.equal(sent.body.model, ADVICE_MODEL);
    assert.match(sent.body.messages.at(-1).content, /snake_case/, 'the measured findings are given to the model');
  });

  await t.test('asking again returns the kept advice without calling the model', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.respond(() => ({ content: 'คำแนะนำครั้งแรก' }));
    await ask(server, id);
    ollama.reset();
    ollama.respond(() => ({ content: 'ไม่ควรถูกเรียก' }));
    assert.equal((await ask(server, id)).body.advice, 'คำแนะนำครั้งแรก');
    assert.equal(ollama.chatRequests().length, 0);
  });

  await t.test('two requests at once for the same round ask the model once', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.reset();
    ollama.respond(() => ({ delayMs: 300, content: 'คำแนะนำเดียว' }));
    const [a, b] = await Promise.all([ask(server, id), ask(server, id)]);
    assert.equal(a.body.advice, 'คำแนะนำเดียว');
    assert.equal(b.body.advice, 'คำแนะนำเดียว');
    assert.equal(ollama.chatRequests().length, 1);
  });

  await t.test('advice is kept per language: a Thai round asked in English is written in English, and Thai stays', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.reset();
    ollama.respond(() => ({ content: 'ชื่อตัวแปรควรเป็น snake_case นะคะ' }));
    const th = await server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'th' });
    assert.equal(th.body.advice, 'ชื่อตัวแปรควรเป็น snake_case นะคะ');

    ollama.reset();
    ollama.respond(() => ({ content: 'Try naming the variable my_list.' }));
    const en = await server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'en' });
    assert.equal(en.status, 200, JSON.stringify(en.body));
    assert.deepEqual(en.body, { advice: 'Try naming the variable my_list.', source: 'ai' });
    const [sent] = ollama.chatRequests();
    assert.equal(sent.body.model, ADVICE_MODEL, 'still the advice model');
    assert.doesNotMatch(sent.body.messages.find(m => m.role === 'system').content, THAI, 'the instruction asks for English');
    assert.doesNotMatch(sent.body.messages.at(-1).content, THAI, 'the findings are given in English');
    const row = (await db.query('SELECT quality_feedback, quality_feedback_en FROM arcade_round_history WHERE id = $1', [id])).rows[0];
    assert.equal(row.quality_feedback, 'ชื่อตัวแปรควรเป็น snake_case นะคะ', 'the Thai advice is untouched');
    assert.equal(row.quality_feedback_en, 'Try naming the variable my_list.');

    ollama.reset();
    ollama.respond(() => ({ content: 'ไม่ควรถูกเรียก' }));
    assert.equal((await server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'th' })).body.advice, 'ชื่อตัวแปรควรเป็น snake_case นะคะ');
    assert.equal((await server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'en' })).body.advice, 'Try naming the variable my_list.');
    assert.equal(ollama.chatRequests().length, 0);
  });

  await t.test('the same round asked in both languages at once is two calls, one per language', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.reset();
    ollama.respond(() => ({ delayMs: 300, content: 'advice' }));
    const [a, b] = await Promise.all([
      server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'th' }),
      server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'en' }),
    ]);
    assert.equal(a.body.source, 'ai');
    assert.equal(b.body.source, 'ai');
    assert.equal(ollama.chatRequests().length, 2);
  });

  await t.test('without the model, English gets the findings in English and Thai keeps Thai', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.reset();
    ollama.respond(() => ({ status: 500, body: { error: 'model crashed' } }));
    const en = await server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'en' });
    assert.equal(en.body.source, 'metrics');
    assert.equal(en.body.advice, 'line 2: name myList should be snake_case');
    const th = await server.call(`/api/arcade/history/${id}/advice`, { body: {}, lang: 'th' });
    assert.match(th.body.advice, /บรรทัด 2: ชื่อ myList/);
  });


  await t.test('a busy model (Ollama 503, queue full) is asked once more and its advice kept', async () => {
    const id = await seedFinishedRound(db, username);
    ollama.reset();
    ollama.respond(() => (ollama.chatRequests().length === 1
      ? { status: 503, body: { error: 'server busy, please try again' } }
      : { content: 'ลองตั้งชื่อตัวแปรให้อ่านง่ายขึ้น' }));
    const res = await ask(server, id);
    assert.deepEqual(res.body, { advice: 'ลองตั้งชื่อตัวแปรให้อ่านง่ายขึ้น', source: 'ai' });
    assert.equal(ollama.chatRequests().length, 2);
  });

  await t.test('a failing or slow model gives the measured findings, and is not kept', async () => {
    for (const reply of [{ status: 500, body: { error: 'model crashed' } }, { delayMs: 4000, content: 'มาช้า' }]) {
      const id = await seedFinishedRound(db, username);
      ollama.respond(() => reply);
      const res = await ask(server, id);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.source, 'metrics');
      assert.match(res.body.advice, /snake_case/);
      assert.equal(await storedAdvice(db, id), null, 'a fallback must not block real advice later');
    }
  });
});

test('system mail carries both languages and an administrator\'s stays as written', { timeout: 600_000 }, async t => {
  const { server, db } = await boot(t, 'pyarena_mail_en', o => ({ LLM_BASE_URL: o.baseURL, LLM_ADVICE_MODEL: ADVICE_MODEL }));
  const cols = (await db.query(
    "SELECT table_name, column_name FROM information_schema.columns WHERE (table_name = 'user_mailbox' AND column_name IN ('title_en','content_en')) OR (table_name = 'arcade_round_history' AND column_name = 'quality_feedback_en')")).rows;
  assert.equal(cols.length, 3, 'migration 202611240002 added the three nullable columns');
  await db.query(
    "INSERT INTO user_mailbox (user_id, title, content, title_en, content_en) VALUES ($1, 'สรุปโจทย์สำเร็จ: A', 'ได้รับรางวัล 5 เหรียญ', 'Challenge completed: A', 'You received 5 coins.')", [server.userId]);
  await db.query("INSERT INTO user_mailbox (user_id, title, content) VALUES ($1, 'ประกาศจากแอดมิน', 'ยินดีต้อนรับ')", [server.userId]);
  const res = await server.call(`/api/mailbox/${server.userId}`, { method: 'GET' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const system = res.body.find(m => m.title.startsWith('สรุปโจทย์'));
  assert.equal(system.title_en, 'Challenge completed: A');
  assert.equal(system.content_en, 'You received 5 coins.');
  const admin = res.body.find(m => m.title === 'ประกาศจากแอดมิน');
  assert.equal(admin.title_en, null);
  assert.equal(admin.content, 'ยินดีต้อนรับ');
});

test('without LLM_BASE_URL the advice is the measured findings and no model is called', { timeout: 600_000 }, async t => {
  const { ollama, server, db, username } = await boot(t, 'pyarena_advice_nollm', () => ({
    LLM_BASE_URL: '', LLM_ADVICE_MODEL: ADVICE_MODEL,
  }));
  const id = await seedFinishedRound(db, username);
  const res = await ask(server, id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.source, 'metrics');
  assert.match(res.body.advice, /snake_case/);
  assert.equal(ollama.requests.length, 0);
});
