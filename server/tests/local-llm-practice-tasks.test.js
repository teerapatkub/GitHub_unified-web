// Practice problems the local model writes for Hard Challenge - Spec 0004,
// ticket 02. Debug Lab is drawn from the bank only and never asks the model: its
// "bugs" left the output unchanged in 14 of 15 generated problems (2026-10-27).
// The real server is booted against a fake Ollama and driven
// through GET /api/learning/ai-task, the endpoint the learner's page calls.
//
// A generated problem's expected outputs are what its own solution prints for
// each test input, not what the model wrote down (the model's own values were
// wrong in 8 of 10 generated problems, 2026-10-27). It reaches a learner only
// when that solution runs cleanly on every input. Anything else - broken JSON,
// a missing field, a solution that crashes or prints nothing, a timeout - gets
// the built-in problem instead.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { startFakeOllama } = require('./helpers/fake-ollama');
const { createTestDatabase, startServer } = require('./helpers/start-server');

const greetingTask = (overrides = {}) => ({
  title: 'Fix the Greeting',
  instructions: ['แก้โค้ดให้ทักทายโดยมีช่องว่างหลังคำว่า Hello'],
  example: { input: 'Pong', output: 'Hello Pong' },
  starterCode: 'name = input()\nprint("Hello" + name)',
  solutionCode: 'name = input()\nprint("Hello " + name)',
  testCases: [
    { input: 'Pong', expected: 'Hello Pong' },
    { input: 'Mi', expected: 'Hello Mi' },
    { input: 'Ann', expected: 'Hello Ann' },
  ],
  rewardXp: 120,
  rewardCoins: 30,
  ...overrides,
});

const BUILT_IN_DEBUG_LAB = 'Fix the Tax Calculator';
const BUILT_IN_CHALLENGE = 'Calculate VAT';

test('practice problems come from the local model only when they check out', { timeout: 600_000 }, async t => {
  const ollama = await startFakeOllama();
  t.after(() => ollama.close());
  const url = await createTestDatabase(t, 'pyarena_tasks');
  const server = await startServer(t, {
    url,
    env: { LLM_BASE_URL: ollama.baseURL, LLM_CHAT_MODEL: 'scb10x/typhoon2.5-qwen3-4b', LLM_TIMEOUT_MS: '1500' },
  });
  const db = new Pool({ connectionString: url, ssl: false });
  // The database is dropped WITH (FORCE) at teardown, which ends idle clients.
  db.on('error', () => {});
  t.after(() => db.end());

  // The bank is always tried first; empty it so every draw reaches the model.
  await db.query("UPDATE problem_modes SET is_active = 0 WHERE mode = 'lesson'");

  const draw = async (mode = 'challenge') => {
    await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    ollama.reset();
    const res = await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=${mode}`, { method: 'GET' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { rows: [row] } = await db.query('SELECT test_cases_json, ai_payload FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    return { task: res.body.task, row };
  };

  await t.test('a problem whose solution passes its own tests is served', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask()) }));
    const { task, row } = await draw();
    assert.equal(task.title, 'Fix the Greeting');
    // Challenge starts from an empty editor (2026-11-30), never the model's starter.
    assert.equal(task.starterCode, '# เขียนโค้ดของคุณตั้งแต่บรรทัดแรกที่นี่\n');
    assert.deepEqual(JSON.parse(row.test_cases_json), greetingTask().testCases);
    assert.doesNotMatch(JSON.stringify(row.ai_payload), /solutionCode|print\("Hello " \+ name\)/, 'the solution must never be stored with the task');
    const [sent] = ollama.chatRequests();
    assert.equal(sent.body.model, 'scb10x/typhoon2.5-qwen3-4b');
    assert.deepEqual(sent.body.response_format, { type: 'json_object' });
  });

  // One language everywhere (Task 13): the model is asked to write in the
  // request's language, the task remembers it, and grading is the same either way.
  await t.test('the language of the request is asked of the model and recorded on the task', async () => {
    const drawIn = async (lang, mode = 'challenge') => {
      await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
      ollama.reset();
      const res = await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=${mode}`, { method: 'GET', lang });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const { rows: [row] } = await db.query('SELECT lang, test_cases_json FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
      return { task: res.body.task, row, prompt: ollama.chatRequests()[0]?.body.messages.map(m => m.content).join('\n') };
    };
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({ instructions: ['Fix the code so it greets with a space after Hello'] })) }));

    const english = await drawIn('en');
    assert.equal(english.row.lang, 'en');
    assert.match(english.prompt, /Write the title and instructions in English/);
    assert.doesNotMatch(english.prompt, /[฀-๿]/);

    const thai = await drawIn(undefined);
    assert.equal(thai.row.lang, 'th', 'a missing header is Thai, as before');
    assert.match(thai.prompt, /Write the title and instructions in Thai/);

    // Tests and expected output are the model's, never translated. Challenge's
    // empty-editor comment is the one thing that follows the language.
    assert.deepEqual(JSON.parse(english.row.test_cases_json), JSON.parse(thai.row.test_cases_json));
    assert.equal(english.task.starterCode, '# Write your code from scratch here\n');
    assert.equal(thai.task.starterCode, '# เขียนโค้ดของคุณตั้งแต่บรรทัดแรกที่นี่\n');
  });

  await t.test('the built-in problem is written in the request language, with the same code and tests', async () => {
    ollama.respond(() => ({ status: 500, body: { error: 'model crashed' } }));
    const draw1 = async (lang) => {
      await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
      const res = await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=exercise`, { method: 'GET', lang });
      const { rows: [row] } = await db.query('SELECT lang, test_cases_json FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
      return { task: res.body.task, row };
    };
    const en = await draw1('en');
    const th = await draw1(undefined);
    assert.equal(en.row.lang, 'en');
    assert.doesNotMatch(en.task.instructions.join('\n'), /[฀-๿]/);
    assert.match(th.task.instructions.join('\n'), /[฀-๿]/);
    assert.equal(en.task.title, th.task.title);
    assert.equal(en.task.starterCode, th.task.starterCode);
    assert.equal(en.row.test_cases_json, th.row.test_cases_json);
  });

  await t.test('an existing task in the request language is preferred over one in the other', async () => {
    await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    const insert = (title, lang, updated) => db.query(
      `INSERT INTO learning_ai_tasks (user_id, mode, title, instructions_json, starter_code, test_cases_json, status, lang, updated_at)
       VALUES ($1, 'challenge', $2, '[]', '', '[]', 'ACTIVE', $3, $4)`,
      [server.userId, title, lang, updated],
    );
    await insert('English one', 'en', '2026-01-01T00:00:00Z');
    await insert('Thai one', 'th', '2026-02-01T00:00:00Z');
    const get = async (lang) => (await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=challenge&prewarm=1`, { method: 'GET', lang })).body.task.title;
    assert.equal(await get('en'), 'English one');
    assert.equal(await get(undefined), 'Thai one');
  });

  await t.test('text that is not JSON gets the built-in problem', async () => {
    ollama.respond(() => ({ content: 'นี่คือโจทย์ของคุณ: ให้เขียนโปรแกรมทักทาย' }));
    assert.equal((await draw()).task.title, BUILT_IN_CHALLENGE);
  });

  await t.test('JSON without test cases gets the built-in problem, not a mix of the two', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({ testCases: undefined })) }));
    const { task, row } = await draw();
    assert.equal(task.title, BUILT_IN_CHALLENGE);
    assert.doesNotMatch(row.test_cases_json, /Hello/);
  });

  await t.test('a wrong expected output is replaced by what the solution prints', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({ testCases: [
      { input: 'Pong', expected: 'Hello Pong' },
      { input: 'Mi', expected: 'Hi Mi' },
      { input: 'Ann' },
    ] })) }));
    const { task, row } = await draw();
    assert.equal(task.title, 'Fix the Greeting');
    assert.deepEqual(JSON.parse(row.test_cases_json), greetingTask().testCases);
  });

  await t.test('output from an input() prompt is not part of the expected output', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({
      solutionCode: 'name = input("Your name: ")\nprint("Hello " + name)',
    })) }));
    const { row } = await draw();
    assert.deepEqual(JSON.parse(row.test_cases_json), greetingTask().testCases);
  });

  await t.test('a solution that crashes on one of its inputs gets the built-in problem', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({
      solutionCode: 'name = input()\nprint("Hello " + name[3])',
      testCases: [{ input: 'Pong' }, { input: 'Mi' }, { input: 'Anne' }],
    })) }));
    assert.equal((await draw()).task.title, BUILT_IN_CHALLENGE);
  });

  await t.test('a solution that prints the same thing whatever the input gets the built-in problem', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({
      starterCode: 'name = input()\nprint("Helo World")',
      solutionCode: 'name = input()\nprint("Hello World")',
    })) }));
    assert.equal((await draw()).task.title, BUILT_IN_CHALLENGE);
  });

  await t.test('a solution that prints nothing gets the built-in problem', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({ solutionCode: 'name = input()' })) }));
    assert.equal((await draw()).task.title, BUILT_IN_CHALLENGE);
  });

  await t.test('a Debug Lab never asks the model, even with the bank empty', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask()) }));
    assert.equal((await draw('exercise')).task.title, BUILT_IN_DEBUG_LAB);
    assert.equal(ollama.chatRequests().length, 0);
  });

  await t.test('a model slower than LLM_TIMEOUT_MS gets the built-in problem', async () => {
    ollama.respond(() => ({ delayMs: 4000, content: JSON.stringify(greetingTask()) }));
    assert.equal((await draw()).task.title, BUILT_IN_CHALLENGE);
  });

  await t.test('a Hard Challenge may start from comments only', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({ title: 'Greet Everyone', starterCode: '# write your code here' })) }));
    assert.equal((await draw('challenge')).task.title, 'Greet Everyone');
  });

  await t.test('an example that matches none of the tests is replaced by the first test', async () => {
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({ example: { input: 'Zed', output: 'Hi Zed' } })) }));
    const { task } = await draw();
    assert.deepEqual(task.example, { input: 'Pong', output: 'Hello Pong' });
  });

  await t.test('more than five tests are cut to the five that were checked', async () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    ollama.respond(() => ({ content: JSON.stringify(greetingTask({
      testCases: names.map(n => ({ input: n, expected: `Hello ${n}` })),
    })) }));
    const { task, row } = await draw();
    assert.equal(task.title, 'Fix the Greeting');
    assert.deepEqual(JSON.parse(row.test_cases_json).map(c => c.input), ['A', 'B', 'C', 'D', 'E']);
  });
});

test('without LLM_BASE_URL a practice problem is the built-in one, and no model is called', { timeout: 600_000 }, async t => {
  const ollama = await startFakeOllama();
  t.after(() => ollama.close());
  const url = await createTestDatabase(t, 'pyarena_tasks_nollm');
  const server = await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: 'scb10x/typhoon2.5-qwen3-4b' } });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  await db.query("UPDATE problem_modes SET is_active = 0 WHERE mode = 'lesson'");

  const res = await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=exercise`, { method: 'GET' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.task.title, BUILT_IN_DEBUG_LAB);
  assert.equal(ollama.requests.length, 0);
});

// Debug Lab and Hard Challenge draw from the bilingual problem bank first.
// Finding for Task 13: the task takes the request's language from the bank's
// title_en/desc_en; nothing is translated here. A fresh seed does NOT give every
// problem an English title, so English draws prefer problems that have one.
test('a problem drawn from the bank is worded in the request language, with the same code and tests', { timeout: 600_000 }, async t => {
  const ollama = await startFakeOllama();
  t.after(() => ollama.close());
  const url = await createTestDatabase(t, 'pyarena_tasks_bank');
  const server = await startServer(t, {
    url,
    env: { LLM_BASE_URL: ollama.baseURL, LLM_CHAT_MODEL: 'scb10x/typhoon2.5-qwen3-4b', LLM_TIMEOUT_MS: '1500' },
  });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());

  const drawIn = async (lang, mode = 'exercise') => {
    await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    const res = await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=${mode}`, { method: 'GET', lang });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { rows: [row] } = await db.query('SELECT lang, problem_id, test_cases_json FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    const { rows: [problem] } = await db.query('SELECT title_th, title_en, desc_th, desc_en FROM problems WHERE problem_id = $1', [row.problem_id]);
    return { task: res.body.task, row, problem };
  };

  await t.test('English: the English title and description, an English Debug Lab line, lang recorded', async () => {
    const { task, row, problem } = await drawIn('en');
    assert.equal(row.lang, 'en');
    assert.ok(problem.title_en?.trim());
    assert.equal(task.title, problem.title_en);
    assert.doesNotMatch(task.title, /[฀-๿]/);
    // A bug-planted Debug Lab starts with a line saying so; a problem that takes
    // no bug starts with its own description. Neither is Thai. (Later lines may
    // keep Thai on purpose: 13 problems must print a Thai string.)
    assert.doesNotMatch(task.instructions[0], /[฀-๿]/);
    assert.ok(task.instructions.join('\n').includes(problem.desc_en.split('\n')[0].trim()));
  });

  await t.test('Thai, and no header, are exactly the Thai text as before', async () => {
    for (const lang of ['th', undefined]) {
      const { task, row, problem } = await drawIn(lang);
      assert.equal(row.lang, 'th');
      assert.equal(task.title, problem.title_th);
      assert.ok(
        task.instructions[0] === 'โค้ดด้านล่างมีบั๊ก 1 จุด: รันได้แต่ผลลัพธ์ผิด หาจุดที่ผิดแล้วแก้ให้ได้ผลลัพธ์ตามตัวอย่าง'
          || task.instructions[0] === problem.desc_th.split('\n').map(l => l.trim()).filter(Boolean)[0],
        task.instructions[0],
      );
    }
  });

  await t.test('switching language gives an English task, keeps the Thai one, and does not reset rerolls', async () => {
    await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    const get = async (lang) => (await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=exercise`, { method: 'GET', lang })).body.task;
    const thai = await get('th');
    // One reroll spent in Thai.
    const rerolled = (await server.call('/api/learning/ai-task/reroll', { body: { userId: server.userId, mode: 'exercise' }, lang: 'th' })).body.task;
    assert.equal(rerolled.taskId, thai.taskId);
    assert.equal(rerolled.rerollsUsed, 1);

    const english = await get('en');
    assert.notEqual(english.taskId, rerolled.taskId);
    assert.doesNotMatch(english.title, /[฀-๿]/);
    assert.equal(english.rerollsUsed, 1, 'a language switch must not hand out fresh rerolls');
    const { rows: active } = await db.query("SELECT lang FROM learning_ai_tasks WHERE user_id = $1 AND mode = 'exercise' AND status = 'ACTIVE' ORDER BY lang", [server.userId]);
    assert.deepEqual(active.map(r => r.lang), ['en', 'th'], 'one active task per language');

    // Back to Thai: the original task, not a new one.
    assert.equal((await get('th')).taskId, rerolled.taskId);
    assert.equal((await get('en')).taskId, english.taskId);

    // A reroll in English spends the shared allowance.
    await server.call('/api/learning/ai-task/reroll', { body: { userId: server.userId, mode: 'exercise' }, lang: 'en' });
    assert.equal((await get('th')).rerollsUsed, 2);
    await server.call('/api/learning/ai-task/reroll', { body: { userId: server.userId, mode: 'exercise' }, lang: 'th' });
    // The reroll dropped the stale English twin; switching back builds a new
    // one that carries the three rerolls already spent.
    assert.equal((await get('en')).rerollsUsed, 3);
    const refused = await server.call('/api/learning/ai-task/reroll', { body: { userId: server.userId, mode: 'exercise' }, lang: 'en' });
    assert.equal(refused.status, 400, 'three rerolls in total, in any language');
  });

  // A task keeps the words it was handed out with. 81 problems had no English
  // until 2026-12-11, so English tasks drawn before then hold the Thai fallback;
  // the words come from the bank again on every load, so they turn English.
  await t.test('a task handed out before its problem had English shows the English once it has', async () => {
    await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    const first = (await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=exercise`, { method: 'GET', lang: 'en' })).body.task;
    const { rows: [problem] } = await db.query('SELECT title_th, title_en, desc_th, desc_en FROM problems WHERE problem_id = $1', [first.problemId]);
    await db.query('UPDATE learning_ai_tasks SET title = $2, instructions_json = $3 WHERE task_id = $1',
      [first.taskId, problem.title_th, JSON.stringify([problem.desc_th])]);

    const again = (await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=exercise`, { method: 'GET', lang: 'en' })).body.task;
    assert.equal(again.taskId, first.taskId, 'the same task, not a new draw');
    assert.equal(again.title, problem.title_en);
    assert.deepEqual(again.instructions, first.instructions);
  });

  // The twin is the same problem and the same pay, and a task is paid once
  // however many languages it was opened in or how many submits race.
  await t.test('the other-language twin is the same problem and pays once', async (st) => {
    const { rows: [before50] } = await db.query('SELECT level, xp, virtual_currency FROM users WHERE user_id = $1', [server.userId]);
    st.after(() => db.query('UPDATE users SET level = $2, xp = $3, virtual_currency = $4 WHERE user_id = $1',
      [server.userId, before50.level, before50.xp, before50.virtual_currency]));
    await db.query('UPDATE users SET level = 50, xp = $2, virtual_currency = 0 WHERE user_id = $1', [server.userId, require('../levels').xpForLevel(50)]);
    const wallet = async () => {
      const { rows: [u] } = await db.query('SELECT xp, virtual_currency FROM users WHERE user_id = $1', [server.userId]);
      return { xp: Number(u.xp), coins: Number(u.virtual_currency) };
    };
    const rows = async () => (await db.query(
      "SELECT task_id, lang, status, problem_id, reward_xp, reward_coins, rerolls_used FROM learning_ai_tasks WHERE user_id = $1 AND mode = 'exercise' ORDER BY lang", [server.userId])).rows;
    const solve = async (taskId, problemId) => {
      const { rows: [p] } = await db.query('SELECT solution_code FROM problems WHERE problem_id = $1', [problemId]);
      return server.call('/api/learning/ai-task/submit', { body: { userId: server.userId, taskId, mode: 'exercise', code: p.solution_code }, lang: 'en' });
    };
    const freshTwins = async () => {
      await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
      for (const lang of ['th', 'en']) {
        const res = await server.call(`/api/learning/ai-task?userId=${server.userId}&mode=exercise`, { method: 'GET', lang });
        assert.equal(res.status, 200, JSON.stringify(res.body));
      }
      const [en, th] = await rows();
      assert.deepEqual([en.lang, th.lang], ['en', 'th']);
      return { th, en };
    };
    const paid = (before, after) => ({ xp: after.xp - before.xp, coins: after.coins - before.coins });
    // What one payment is: the task's reward, plus any achievement it unlocked
    // (the first solve of a new account pays those too).
    const due = (row, body) => ({
      xp: Number(row.reward_xp),
      coins: Number(row.reward_coins) + (body.new_achievements || []).reduce((sum, a) => sum + Number(a.reward || 0), 0),
    });

    await st.test('same problem, same pay, same rerolls', async () => {
      const { th, en } = await freshTwins();
      assert.equal(en.problem_id, th.problem_id);
      assert.equal(en.reward_xp, th.reward_xp);
      assert.equal(en.reward_coins, th.reward_coins);
      assert.equal(en.rerolls_used, th.rerolls_used);
    });

    await st.test('solving one closes the other and the second submit pays nothing', async () => {
      const { th, en } = await freshTwins();
      const before = await wallet();
      const first = await solve(en.task_id, en.problem_id);
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.deepEqual(paid(before, await wallet()), due(en, first.body));
      assert.deepEqual((await rows()).map(r => r.status), ['COMPLETED', 'COMPLETED']);
      const afterFirst = await wallet();
      const second = await solve(th.task_id, th.problem_id);
      assert.ok([404, 409].includes(second.status), `status ${second.status}`);
      assert.deepEqual(await wallet(), afterFirst);
    });

    await st.test('racing a task and its twin pays once', async () => {
      const { th, en } = await freshTwins();
      const before = await wallet();
      const results = await Promise.all([solve(en.task_id, en.problem_id), solve(th.task_id, th.problem_id)]);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 404]);
      assert.deepEqual(paid(before, await wallet()), due(en, results.find(x => x.status === 200).body));
    });

    await st.test('submitting the same task twice at once pays once', async () => {
      const { th } = await freshTwins();
      const before = await wallet();
      const results = await Promise.all([solve(th.task_id, th.problem_id), solve(th.task_id, th.problem_id)]);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 404]);
      assert.deepEqual(paid(before, await wallet()), due(th, results.find(x => x.status === 200).body));
    });
  });

  await t.test('at a high level, an English draw prefers a problem that has an English title', async () => {
    const { rows: [saved] } = await db.query('SELECT level, xp, virtual_currency FROM users WHERE user_id = $1', [server.userId]);
    await db.query('UPDATE users SET level = 50 WHERE user_id = $1', [server.userId]);
    try {
    const { rows: [has] } = await db.query(
      `SELECT count(*)::int AS n FROM problem_modes m JOIN problems p ON p.problem_id = m.problem_id
        WHERE m.mode = 'lesson' AND COALESCE(m.is_active, 1) = 1 AND p.is_auto_gradable = 1
          AND p.test_kind = 'stdio' AND NULLIF(TRIM(p.title_en), '') IS NOT NULL`);
    assert.ok(has.n > 0, 'the seed must have some problem with an English title');
    for (let i = 0; i < 8; i++) {
      const { problem } = await drawIn('en');
      assert.ok(problem.title_en?.trim(), `draw ${i} has no English title`);
    }
    } finally {
      await db.query('UPDATE users SET level = $2, xp = $3, virtual_currency = $4 WHERE user_id = $1',
        [server.userId, saved.level, saved.xp, saved.virtual_currency]);
    }
  });

  await t.test('a reroll follows the language of the reroll request', async () => {
    await db.query('DELETE FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    await drawIn('en');
    const res = await server.call('/api/learning/ai-task/reroll', { body: { userId: server.userId, mode: 'exercise' }, lang: 'en' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { rows: [row] } = await db.query('SELECT lang FROM learning_ai_tasks WHERE user_id = $1', [server.userId]);
    assert.equal(row.lang, 'en');
    assert.doesNotMatch(res.body.task.title, /[฀-๿]/);
  });
});
