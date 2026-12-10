const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createCompetitiveAiRouter, generateChallenge, validateChallenge, restrictedSolution } = require('../competitiveAi');
const { createLocalJsonAsker } = require('../ai/localJson');
const { gradeSubmission } = require('../problemGrader');

const draft = () => ({ title: 'เพิ่มเป็นสองเท่า', description: 'อ่านจำนวนเต็มหนึ่งตัวแล้วพิมพ์สองเท่า', solution: 'n = int(input())\nprint(n * 2)',
  testCases: Array.from({ length: 8 }, (_, i) => ({ input: String(i - 3), expected: String((i - 3) * 2) })) });

test('generated challenge must contain eight distinct exact tests and a reference', () => {
  assert.equal(validateChallenge(draft()).testCases.length, 8);
  for (const mutate of [d => d.testCases.pop(), d => { d.solution = ''; }, d => { d.testCases[1].input = d.testCases[0].input; }]) {
    const d = draft(); mutate(d); assert.throws(() => validateChallenge(d), { status: 422 });
  }
});

test('reference solution passes real Python cases; solution is withheld from generated draft', async () => {
  const result = await generateChallenge({ topic: 'Math', scope: 'community' }, { ask: async () => draft() });
  assert.equal(result.verifiedCases, 8);
  assert.equal(result.solution, undefined);
  const invalid = draft(); invalid.solution = 'print(999)';
  await assert.rejects(generateChallenge({ topic: 'Math', scope: 'weekly' }, { ask: async () => invalid }), { status: 422 });
});

test('generated reference cannot import modules, read files or access introspection', async () => {
  for (const source of ["import os\nprint('ok')", "print(open('secret').read())", "print((1).__class__)", "print(getattr(1, '__class__'))"]) {
    const result = await gradeSubmission({ problem: { test_kind: 'stdio', test_cases: [{ input: '', expected: 'ok' }] }, code: restrictedSolution(source), timeoutMs: 1000 });
    assert.equal(result.passed, 0);
  }
});

test('expected outputs are what the reference prints, not what the model wrote', async () => {
  const wrong = draft();
  for (const c of wrong.testCases) c.expected = 'nonsense';
  const result = await generateChallenge({ topic: 'Math', scope: 'community' }, { ask: async () => wrong });
  assert.deepEqual(result.testCases.map(c => c.expected), wrong.testCases.map(c => String(Number(c.input) * 2)));
});

test('quotes the model wraps around a whole stdin line are removed before running', async () => {
  // Seen 2026-11-09: the model wrote inputs as "Python", so len(input()) counted the quotes (8, not 6).
  const words = ['Python', 'Code', 'A', 'Hello', 'PyArena', '123', 'Programming', 'Test'];
  const quoted = {
    title: 'นับตัวอักษร', description: 'อ่านข้อความหนึ่งบรรทัดแล้วพิมพ์จำนวนตัวอักษร', solution: 'print(len(input()))',
    testCases: words.map((w, i) => ({ input: i % 2 ? `'${w}'` : `"${w}"` })),
  };
  const result = await generateChallenge({ topic: 'String', scope: 'community' }, { ask: async () => quoted });
  assert.deepEqual(result.testCases.map(c => c.input), words);
  assert.deepEqual(result.testCases.map(c => c.expected), words.map(w => String(w.length)));
});

test('a draft whose line breaks came back as a literal \\n is read as real line breaks', async () => {
  // Seen 2026-11-30: about a third of local-model drafts escaped their newlines
  // twice, so the solution was one line of "nums = []\\nfor ..." and every input
  // crashed with "unexpected character after line continuation character". The
  // retry sent the same draft back and got the same mistake three times.
  const asked = [];
  const flattened = {
    title: 'รวมตัวเลข', description: 'อ่านจำนวนตัวเลข n แล้วอ่านตัวเลขอีก n บรรทัด พิมพ์ผลรวม',
    solution: 'n = int(input())\\ntotal = 0\\nfor _ in range(n):\\n    total += int(input())\\nprint(total)',
    testCases: [[1, 5], [2, 1, 2], [3, 1, 2, 3], [2, -4, 4], [1, 0], [4, 1, 1, 1, 1], [2, 10, 20], [3, 7, 8, 9]]
      .map(([n, ...xs]) => ({ input: [n, ...xs].join('\\n') })),
  };
  const result = await generateChallenge({ topic: 'Loop', scope: 'community' }, { ask: async (req) => { asked.push(req); return flattened; } });
  assert.equal(asked.length, 1, 'no retry was needed');
  assert.equal(result.testCases[1].input, '2\n1\n2');
  assert.deepEqual(result.testCases.map(c => c.expected), ['5', '3', '6', '0', '0', '4', '30', '24']);
});

test('a solution that already has real line breaks keeps its \\n escapes', async () => {
  // print("a\\nb") is a real escape inside a string literal, not a flattened line.
  const kept = { title: 'สองบรรทัด', description: 'พิมพ์ข้อความแล้วตามด้วยบรรทัดใหม่', solution: 'x = input()\nprint(x + "\\n" + x)', testCases: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(input => ({ input })) };
  const result = await generateChallenge({ topic: 'String', scope: 'community' }, { ask: async () => kept });
  assert.equal(result.testCases[0].expected, 'a\na');
});

test('quotes inside a line, or only on one side, are kept', async () => {
  const lines = ['say "hi"', '"open', "it's", 'a "b" c', 'x', 'y', 'z', 'w'];
  const kept = { title: 'สะท้อน', description: 'พิมพ์ข้อความที่อ่านได้', solution: 'print(input()[::-1])', testCases: lines.map(input => ({ input })) };
  const result = await generateChallenge({ topic: 'String', scope: 'community' }, { ask: async () => kept });
  assert.deepEqual(result.testCases.map(c => c.input), lines);
});

test('the local model is asked, never an external provider; its failures map to clear statuses', async () => {
  const asked = [];
  const fakeCaller = (reply) => (options) => ({
    enabled: Boolean(options.baseURL && options.model), model: options.model,
    call: async (request) => { asked.push({ options, request }); if (reply instanceof Error) throw reply; return reply; },
  });
  const env = { LLM_BASE_URL: 'http://ollama:11434/v1', LLM_CHAT_MODEL: 'local-model' };
  const args = { instruction: 'test', data: { topic: 'Loop' }, schema: { type: 'object' } };
  await assert.rejects(createLocalJsonAsker({}, { createCaller: fakeCaller('{}') })(args), { status: 503 });
  assert.deepEqual(await createLocalJsonAsker(env, { createCaller: fakeCaller('ok: {"a":1}') })(args), { a: 1 });
  assert.equal(asked[0].options.model, 'local-model');
  assert.equal(asked[0].options.baseURL, 'http://ollama:11434/v1');
  assert.equal(asked[0].request.json, true);
  await assert.rejects(createLocalJsonAsker(env, { createCaller: fakeCaller('not json') })(args), { status: 422 });
  await assert.rejects(createLocalJsonAsker(env, { createCaller: fakeCaller(Object.assign(new Error('busy'), { status: 503 })) })(args), { status: 429 });
  await assert.rejects(createLocalJsonAsker(env, { createCaller: fakeCaller(new Error('Request timed out.')) })(args), { status: 504 });
});

test('generation enforces identity, level, admin scope and cooldown without publishing', async t => {
  const generated = [];
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.headers['x-role']) req.player = { user_id: req.headers['x-id'] || '1', role: req.headers['x-role'], level: Number(req.headers['x-level'] || 10) }; next(); });
  app.use(createCompetitiveAiRouter({ generate: async data => { generated.push(data); return { title: 'preview', verifiedCases: 8 }; } }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  const post = (body, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({})).status, 401);
  assert.equal((await post({}, { 'x-role': 'user', 'x-level': '9' })).status, 403);
  assert.equal((await post({ scope: 'weekly' }, { 'x-role': 'user' })).status, 403);
  assert.equal((await post({ topic: 'invalid' }, { 'x-role': 'user' })).status, 400);
  assert.equal((await post({ topic: 'Loop' }, { 'x-role': 'user' })).status, 200);
  assert.equal((await post({}, { 'x-role': 'user' })).status, 429);
  assert.equal((await post({ scope: 'weekly' }, { 'x-role': 'admin', 'x-id': '2' })).status, 200);
  assert.deepEqual(generated, [{ topic: 'Loop', scope: 'community' }, { topic: 'Python', scope: 'weekly' }]);
});

// 2026-11-30: the page shows a progress bar instead of "please wait 60 seconds".
test('a streaming request hears each stage, then the draft; a second one is told how long to wait', async t => {
  let clock = 1_000_000;
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.player = { user_id: '5', role: 'user', level: 10 }; next(); });
  app.use(createCompetitiveAiRouter({
    now: () => clock,
    generate: async (_request, { onProgress }) => {
      onProgress({ stage: 'writing', attempt: 1 });
      onProgress({ stage: 'testing', attempt: 1 });
      onProgress({ stage: 'writing', attempt: 2 });
      onProgress({ stage: 'testing', attempt: 2 });
      return { title: 'preview', verifiedCases: 8 };
    },
  }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  const post = (headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ topic: 'Loop' }) });

  const streamed = await post({ Accept: 'text/event-stream' });
  assert.equal(streamed.status, 200);
  assert.match(streamed.headers.get('content-type'), /text\/event-stream/);
  const events = (await streamed.text()).split('\n\n').filter(Boolean).map(block => JSON.parse(block.replace(/^data: /, '')));
  assert.deepEqual(events.map(e => e.stage || (e.done ? 'done' : 'other')), ['queued', 'writing', 'testing', 'writing', 'testing', 'done']);
  assert.deepEqual(events.at(-1).draft, { title: 'preview', verifiedCases: 8 });

  clock += 15_000;
  const again = await post({ Accept: 'text/event-stream' });
  assert.equal(again.status, 429);
  assert.equal((await again.json()).retryAfterMs, 45_000);
});


test('invalid draft and failed reference are repaired before returning a usable challenge', async () => {
  let calls = 0;
  const result = await generateChallenge({ topic: 'Loop', scope: 'weekly' }, { ask: async request => {
    calls++;
    if (calls === 1) return {};
    assert.ok(request.data.correction);
    const value = draft();
    if (calls === 2) value.solution = 'print(undefined_name)';
    else value.solution = 'for _ in range(1):\n    print(int(input()) * 2)';
    return value;
  } });
  assert.equal(calls, 3);
  assert.equal(result.verifiedCases, 8);
});

// Fix list item 6 (2026-11-12): the description's example came from the model
// and could disagree with the tests ("สมชาย มีตรี" called 10 letters, tests said
// 8), it said stdin/stdout to beginners, and the post form got no reward or time.
test('the description example is the solution\'s real run, and the form gets terms', async () => {
  const told = { ...draft(), description: 'อ่าน stdin หนึ่งบรรทัดแล้วพิมพ์สองเท่า\n\nตัวอย่าง\n5 -> 11' };
  const result = await generateChallenge({ topic: 'Math', scope: 'community' }, { ask: async () => told });
  assert.doesNotMatch(result.description, /5 -> 11/, 'the model\'s own example is dropped');
  assert.doesNotMatch(result.description, /stdin/);
  assert.match(result.description, /ตัวอย่างที่ 1\nข้อมูลที่รับเข้า:\n-3\nผลลัพธ์ที่ต้องแสดง:\n-6/);
  assert.equal(result.topic, 'Math');
  assert.equal(result.rewardCoins, 900);
  assert.equal(result.timeLimitSec, 600);
});

// Fix list item 5 (2026-11-12): a poster can pick several lesson topics at once
// (List + Loop) to ask for a problem that uses them together.
test('generation takes up to three topics; a combination is written live, not from the one-topic pool', async t => {
  const generated = [];
  const taken = [];
  const pool = { take: async (topic) => { taken.push(topic); return { title: 'from pool', description: 'd', testCases: [] }; } };
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.player = { user_id: req.headers['x-id'], role: 'user', level: 10 }; next(); });
  app.use(createCompetitiveAiRouter({ pool, generate: async data => { generated.push(data); return { title: 'live', verifiedCases: 8, topic: data.topic }; } }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  const post = (id, body) => fetch(`http://127.0.0.1:${server.address().port}/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-id': id }, body: JSON.stringify(body) });

  for (const [id, topics] of [['a', []], ['b', ['Loop', 'nope']], ['c', ['Loop', 'Loop']], ['d', ['Loop', 'List', 'Math', 'String']], ['e', 'Loop']]) {
    assert.equal((await post(id, { topics })).status, 400, `topics ${JSON.stringify(topics)} should be refused`);
  }

  const combo = await post('f', { topics: ['Loop', 'List'] });
  assert.equal(combo.status, 200);
  // Order follows the topic list, whatever order they were clicked in.
  assert.deepEqual(generated, [{ topic: 'Loop + List', topics: ['Loop', 'List'], scope: 'community' }]);
  assert.deepEqual(taken, [], 'a combination never comes from the one-topic pool');

  const single = await (await post('g', { topics: ['Math'] })).json();
  assert.equal(single.source, 'pool');
  assert.deepEqual(taken, ['Math']);
});

test('a problem for several topics asks the model to use every one of them', async () => {
  let instruction = '';
  const result = await generateChallenge({ topic: 'List + Loop', topics: ['List', 'Loop'], scope: 'community' }, {
    ask: async (request) => { instruction = request.instruction; return draft(); },
  });
  assert.match(instruction, /"List"/);
  assert.match(instruction, /"Loop"/);
  assert.match(instruction, /every one/);
  assert.equal(result.topic, 'List + Loop');
});
