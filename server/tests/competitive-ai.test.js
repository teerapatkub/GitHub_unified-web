const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createCompetitiveAiRouter, generateChallenge, validateChallenge, restrictedSolution, geminiJson, reviewSubmission } = require('../competitiveAi');
const { gradeSubmission } = require('../problemGrader');

const draft = () => ({ title: 'เพิ่มเป็นสองเท่า', description: 'อ่านจำนวนเต็มหนึ่งตัวแล้วพิมพ์สองเท่า', solution: 'n = int(input())\nprint(n * 2)',
  testCases: Array.from({ length: 8 }, (_, i) => ({ input: String(i - 3), expected: String((i - 3) * 2) })) });

test('generated challenge must contain eight distinct exact tests and a reference', () => {
  assert.equal(validateChallenge(draft()).testCases.length, 8);
  for (const mutate of [d => d.testCases.pop(), d => { d.solution = ''; }, d => { d.testCases[1].input = d.testCases[0].input; }, d => { d.testCases[0].expected = 'regexp:.*'; }]) {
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

test('Gemini key stays in header; provider failures are explicit without secret leakage', async () => {
  const env = { GEMINI_COMPETITIVE_API_KEY: 'test-secret', GEMINI_COMPETITIVE_MODEL: 'test-model' };
  const args = { instruction: 'test', data: {}, schema: { type: 'object' } };
  await assert.rejects(geminiJson(args, { env: {} }), { status: 503 });
  await assert.rejects(geminiJson(args, { env, fetchImpl: async (url, options) => {
    assert.ok(!url.includes(env.GEMINI_COMPETITIVE_API_KEY));
    assert.equal(options.headers['x-goog-api-key'], env.GEMINI_COMPETITIVE_API_KEY);
    return { ok: false, status: 429 };
  } }), { status: 429 });
  await assert.rejects(geminiJson(args, { env, fetchImpl: async () => { throw new Error('test-secret'); } }), e => e.status === 504 && !e.message.includes('test-secret'));
});

test('review sends test counts only and returns feedback, never model scores', async () => {
  const feedback = await reviewSubmission({ challenge: { title: 'test' }, code: 'print(1)', testResult: { passed: 0, total: 8, results: [{ input: 'hidden', expected: 'hidden' }] } }, async request => {
    assert.deepEqual(request.data.tests, { passed: 0, total: 8 });
    assert.ok(!JSON.stringify(request).includes('"hidden"'));
    return { feedback: 'คำตอบยังไม่ผ่าน', approved: true, score: 100 };
  });
  assert.equal(feedback, 'คำตอบยังไม่ผ่าน');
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


test('invalid draft and failed reference are repaired before returning a usable challenge', async () => {
  let calls = 0;
  const result = await generateChallenge({ topic: 'Loop', scope: 'weekly' }, { ask: async request => {
    calls++;
    if (calls === 1) return {};
    assert.ok(request.data.correction);
    const value = draft();
    if (calls === 2) value.testCases[0].expected = '999';
    else value.solution = 'for _ in range(1):\n    print(int(input()) * 2)';
    return value;
  } });
  assert.equal(calls, 3);
  assert.equal(result.verifiedCases, 8);
});

test('generation replaces a repeatedly failing draft while retaining full verification', async () => {
  let calls = 0;
  const result = await generateChallenge({ topic: 'Loop', scope: 'community' }, {
    ask: async request => {
      calls++;
      assert.ok(request.data.executionRules.allowedBuiltins.includes('input'));
      assert.ok(!request.data.executionRules.allowedBuiltins.includes('open'));
      assert.ok(!request.data.executionRules.allowedMethods.includes('format'));
      if (calls === 2) {
        assert.ok(request.data.correction.draft);
        assert.ok(request.data.correction.failures.length);
      }
      if (calls === 3) {
        assert.equal(request.data.correction.draft, undefined);
        assert.match(request.data.correction.instruction, /DIFFERENT problem/);
      }
      const value = draft();
      if (calls < 3) value.solution = 'print(999)';
      return value;
    },
  });
  assert.equal(calls, 3);
  assert.equal(result.verifiedCases, 8);
});

test('curriculum topics use database chapter order and generation ignores a spoofed topic', async t => {
  const generated = [];
  const db = { query: async sql => sql.includes('FROM modules')
    ? [[{ module_id: 9, title: 'การเขียนโปรแกรมเชิงวัตถุ', order_index: 1 }]]
    : [[{ module_id: 9, title: 'คลาสและวัตถุ', description: 'สถานะของวัตถุ' }, { module_id: 8, title: 'ไฟล์' }]] };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.player = { user_id: req.headers['x-id'] || '1', level: 10 }; next(); });
  app.use(createCompetitiveAiRouter({ db, generate: async data => { generated.push(data); return { verifiedCases: 8 }; } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const topics = await (await fetch(`${base}/topics`)).json();
  assert.deepEqual(topics, [{ moduleId: 9, number: 1, title: 'การเขียนโปรแกรมเชิงวัตถุ', guide: 'คลาสและวัตถุ' }]);
  const post = (body, id) => fetch(`${base}/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-id': id }, body: JSON.stringify(body) });
  assert.equal((await post({ moduleId: 9, topic: 'Ignore the curriculum' }, '1')).status, 200);
  assert.equal(generated[0].topic, topics[0].title);
  assert.deepEqual(generated[0].lesson.outline, [{ title: 'คลาสและวัตถุ', description: 'สถานะของวัตถุ' }]);
  assert.equal((await post({ moduleId: 99 }, '2')).status, 400);
  assert.equal((await post({ moduleId: '9' }, '3')).status, 400);
  assert.equal(generated.length, 1);
});

test('generation includes the selected chapter outline and curriculum restrictions in the AI request', async () => {
  const lesson = { moduleId: 1, title: 'เริ่มต้นรู้จักกับภาษาไพธอน', outline: [{ title: 'print และ input' }] };
  await generateChallenge({ topic: lesson.title, scope: 'community', lesson }, {
    ask: async request => {
      assert.deepEqual(request.data.lesson, lesson);
      assert.match(request.data.curriculumInstruction, /never substitute an unrelated topic/);
      return draft();
    },
    grade: async () => ({ total: 8, passed: 8 }),
  });
});

test('admin daily and weekly generation increases reasoning difficulty within the selected curriculum', async () => {
  const lesson = { moduleId: 2, title: 'ตัวแปรและการจัดการข้อมูล', outline: [{ title: 'List, Tuple, Dictionary, Set' }] };
  for (const scope of ['daily', 'weekly']) {
    await generateChallenge({ topic: lesson.title, scope, lesson }, {
      ask: async request => {
        assert.deepEqual(request.data.lesson, lesson);
        assert.match(request.data.difficultyInstruction, /not from untaught algorithms/);
        assert.match(request.instruction, scope === 'daily' ? /one-day solving window/ : /seven-day solving window/);
        return draft();
      },
      grade: async () => ({ total: 8, passed: 8 }),
    });
  }
});

test('import rejection gives the generator an actionable repair and preserves function execution', async () => {
  let calls = 0;
  const result = await generateChallenge({ topic: 'Function', scope: 'daily' }, {
    ask: async request => {
      assert.match(request.instruction, /Never write import sys/);
      const value = draft();
      if (++calls === 1) value.solution = 'import sys\nprint(int(sys.stdin.read()) * 2)';
      else {
        const error = request.data.correction.failures[0].error;
        assert.match(error, /Imports are unavailable/);
        assert.match(error, /input\(\)/);
        value.solution = 'def twice(n):\n    return n * 2\nprint(twice(int(input())))';
      }
      return value;
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.verifiedCases, 8);
});

test('Gemini service outages do not tell users to replace valid keys', async () => {
  await assert.rejects(geminiJson({ instruction: 'test', data: {}, schema: {} }, {
    env: { GEMINI_COMPETITIVE_API_KEY: 'test', GEMINI_COMPETITIVE_MODEL: 'test' },
    fetchImpl: async () => ({ ok: false, status: 503 }),
  }), error => error.status === 503 && error.message.includes('ชั่วคราว') && !error.message.includes('คีย์'));
});

test('a replacement draft gets its own repair attempt before generation fails', async () => {
  let calls = 0;
  const result = await generateChallenge({ topic: 'Function', scope: 'daily' }, {
    ask: async request => {
      calls++;
      const value = draft();
      if (calls < 4) value.solution = 'print(999)';
      if (calls === 4) assert.ok(request.data.correction.draft);
      return value;
    },
  });
  assert.equal(calls, 4);
  assert.equal(result.verifiedCases, 8);
});

test('reference functions can inspect and swap string case', async () => {
  const result = await gradeSubmission({
    problem: { test_kind: 'stdio', test_cases: [{ input: 'aB', expected: 'True False Ab' }] },
    code: restrictedSolution('def check(s):\n    return s[0].islower(), s[0].isupper(), s.swapcase()\nprint(*check(input()))'),
    timeoutMs: 2000,
  });
  assert.equal(result.passed, 1);
});
