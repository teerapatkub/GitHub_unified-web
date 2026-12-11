// scripts/translate-problems.js fills empty English prose through the local
// model (ai/llm.js), never through the old provider key. Run as a person would:
// a child process against a booted database, with a fake Ollama answering.
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const test = require('node:test');
const { Pool } = require('pg');
const { startFakeOllama } = require('./helpers/fake-ollama');
const { createTestDatabase, startServer } = require('./helpers/start-server');
const { pinnedStrings } = require('../scripts/translate-problems');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'translate-problems.js');
const MODEL = 'translate-model-under-test';

const runScript = (args, env) => new Promise((resolve) => {
  execFile(process.execPath, [SCRIPT, ...args], {
    cwd: path.join(__dirname, '..'),
    // NVIDIA_* blanked so a pass cannot come from the old provider.
    env: { ...process.env, NVIDIA_API_KEY: '', NVIDIA_AI_MODEL: '', PGSSLMODE: 'disable', ...env },
    timeout: 120_000,
  }, (error, stdout, stderr) => resolve({ code: error ? (error.code ?? 1) : 0, out: `${stdout}\n${stderr}` }));
});

test('translate-problems uses the local model', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_translate');
  await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const ollama = await startFakeOllama();
  t.after(() => ollama.close());
  const env = { DATABASE_URL: url, LLM_BASE_URL: ollama.baseURL, LLM_TRANSLATE_MODEL: MODEL };

  // Problem 151 must print Thai: the English text has to keep those words.
  const row = async () => (await pool.query(
    `SELECT title_th, desc_th, title_en, desc_en, md5(coalesce(starter_code,'') || coalesce(solution_code,'') || test_kind || test_cases::text) AS code
       FROM problems WHERE problem_id = 151`)).rows[0];
  const before = await row();
  const pinned = pinnedStrings((await pool.query('SELECT test_cases FROM problems WHERE problem_id = 151')).rows[0].test_cases);
  assert.ok(pinned.length > 0, 'problem 151 prints Thai');
  const keptInSource = pinned.filter((p) => before.desc_th.includes(p));
  assert.ok(keptInSource.length > 0, 'the Thai description quotes what must be printed');
  const clear = () => pool.query("UPDATE problems SET title_en = NULL, desc_en = NULL WHERE problem_id = 151");

  await t.test('with no translate model it stops and names the local model settings', async () => {
    await clear();
    const result = await runScript(['--ids', '151'], { ...env, LLM_TRANSLATE_MODEL: '' });
    assert.notEqual(result.code, 0);
    assert.match(result.out, /LLM_TRANSLATE_MODEL/);
    assert.doesNotMatch(result.out, /NVIDIA/);
    assert.equal(ollama.chatRequests().length, 0);
  });

  await t.test('a good reply is written, through the translate model, code untouched', async () => {
    await clear();
    ollama.reset();
    const desc = `Print the even numbers. ${keptInSource.map((p) => `Then print "${p}".`).join(' ')}`;
    ollama.respond(() => ({ content: JSON.stringify({ items: [{ id: 151, title_en: 'Print even numbers', desc_en: desc }] }) }));
    const result = await runScript(['--ids', '151'], env);
    assert.equal(result.code, 0, result.out);
    const requests = ollama.chatRequests();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.model, MODEL);
    assert.match(JSON.stringify(requests[0].body.messages), /MUST_PRINT/);
    const after = await row();
    assert.equal(after.title_en, 'Print even numbers');
    assert.equal(after.desc_en, desc);
    assert.equal(after.title_th, before.title_th);
    assert.equal(after.code, before.code);
  });

  await t.test('a reply that translates the Thai the program prints is refused', async () => {
    await clear();
    ollama.reset();
    ollama.respond(() => ({ content: JSON.stringify({ items: [{ id: 151, title_en: 'Print even numbers', desc_en: 'Print the even numbers, then print "done".' }] }) }));
    const result = await runScript(['--ids', '151'], env);
    assert.notEqual(result.code, 0);
    assert.match(result.out, /dropped required output string/);
    const after = await row();
    assert.equal(after.title_en, null, 'nothing is written half right');
    assert.equal(after.desc_en, null);
  });

  await t.test('--dry asks the model but writes nothing', async () => {
    await clear();
    ollama.reset();
    ollama.respond(() => ({ content: JSON.stringify({ items: [{ id: 151, title_en: 'Print even numbers', desc_en: `Print ${keptInSource.map((p) => `"${p}"`).join(' ')}` }] }) }));
    const result = await runScript(['--ids', '151', '--dry'], env);
    assert.equal(result.code, 0, result.out);
    assert.equal(ollama.chatRequests().length, 1);
    assert.equal((await row()).title_en, null);
  });
});
