// The picture mini game (docs/superpowers/specs/2026-12-10-picture-minigame-design.md):
// every puzzle's answer draws its own target, stars follow code length in
// tokens, and the server pays once per puzzle however it is submitted.
const assert = require('node:assert/strict');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { Pool } = require('pg');
const { gradeSubmission, targetFunctionName } = require('../problemGrader');
const { countTokens, starsFor } = require('../pictureStars');
const { casesFromGrid, COLORS } = require('../picturePuzzles');
const PUZZLES = require('../picture-puzzles/puzzles.json');

const asProblem = (p) => ({ test_kind: 'function', test_cases: casesFromGrid(p.grid), solution_code: p.solution_code });

test('puzzles.json is what source.js builds', () => {
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-picture-puzzles.js'), '--check'], { stdio: 'pipe' });
});

test('every puzzle: bilingual, a known size, colours from the palette, and def color first', () => {
  assert.equal(PUZZLES.length, 24);
  for (const p of PUZZLES) {
    for (const key of ['title_th', 'title_en', 'desc_th', 'desc_en', 'hint_th', 'hint_en']) assert.ok(p[key]?.trim(), `${p.title_en} ${key}`);
    assert.match(p.title_th + p.desc_th, /[ก-๙]/, p.title_en);
    assert.equal(p.grid.length, p.height, p.title_en);
    assert.ok(p.grid.every((row) => row.length === p.width), p.title_en);
    assert.ok(casesFromGrid(p.grid).every((c) => COLORS.includes(c.expected)));
    assert.equal(targetFunctionName(p.solution_code), 'color', p.title_en);
    assert.ok(p.chapter >= 1 && p.chapter <= 9);
  }
});

test('every answer matches its picture with three stars, and no starter already does', { timeout: 300_000 }, async () => {
  for (const p of PUZZLES) {
    const right = await gradeSubmission({ problem: asProblem(p), code: p.solution_code });
    assert.equal(right.allPassed, true, `${p.title_en}: ${right.error}`);
    assert.equal(starsFor(await countTokens(p.solution_code), p.par), 3, p.title_en);
    const starter = await gradeSubmission({ problem: asProblem(p), code: p.starter_code });
    assert.equal(starter.allPassed, false, `${p.title_en}: the starter code is already the answer`);
  }
});

test('one wrong square fails the picture', async () => {
  const flag = PUZZLES.find((p) => p.title_en === 'Two-Colour Flag');
  const code = 'def color(x, y):\n    if x < 4 or (x, y) == (7, 7):\n        return "red"\n    return "white"\n';
  const verdict = await gradeSubmission({ problem: asProblem(flag), code });
  assert.equal(verdict.allPassed, false);
  assert.equal(verdict.passed, verdict.total - 1);
});

test('tokens ignore comments, blank lines and indentation; stars by par', async () => {
  const plain = 'def color(x, y):\n    return "blue"\n';
  const noisy = '# sky\n\ndef color(x, y):\n\n    # all of it\n    return "blue"  # done\n';
  assert.equal(await countTokens(plain), 10);
  assert.equal(await countTokens(noisy), 10);
  assert.equal(await countTokens('def color(:\n  "'), null);
  assert.deepEqual([10, 15, 16, 99].map((n) => starsFor(n, 10)), [3, 2, 1, 1]);
  assert.equal(starsFor(null, 10), 1);
});

test('the API never sends an answer and pays each puzzle once', { timeout: 600_000 }, async (t) => {
  const { createTestDatabase, startServer } = require('./helpers/start-server');
  const url = await createTestDatabase(t, 'pyarena_picture');
  const server = await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const wallet = async () => (await pool.query('SELECT xp, virtual_currency FROM users WHERE user_id = $1', [server.userId])).rows[0];

  const list = await server.call('/api/picture-puzzles', { method: 'GET' });
  assert.equal(list.status, 200);
  assert.equal(list.body.puzzles.length, 24);
  assert.doesNotMatch(JSON.stringify(list.body), /solution|def color/);
  const one = await server.call('/api/picture-puzzles/2', { method: 'GET' });
  assert.equal(one.status, 200);
  assert.equal(one.body.puzzle.title_en, 'Two-Colour Flag');
  assert.equal(one.body.puzzle.solution_code, undefined);
  assert.equal((await server.call('/api/picture-puzzles/999', { method: 'GET' })).status, 404);

  assert.equal((await server.anonymous('/api/picture-puzzles/2/submit', { body: { code: 'x' } })).status, 401);

  // One check at a time per player, then a short cooldown (pictureRoutes.js).
  const cooldown = () => new Promise((resolve) => setTimeout(resolve, 1600));

  const wrong = await server.call('/api/picture-puzzles/2/submit', { body: { code: 'def color(x, y):\n    return "red"\n' } });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.body.matched, false);
  assert.equal(wrong.body.cells.length, 64);
  assert.equal(wrong.body.cells[0].color, 'red');
  assert.equal(wrong.body.passed, 32);

  // An object that says it equals everything is not a colour.
  await cooldown();
  const cheat = await server.call('/api/picture-puzzles/2/submit', {
    body: { code: 'class Any:\n    def __eq__(self, other):\n        return True\ndef color(x, y):\n    return Any()\n' },
  });
  assert.equal(cheat.body.matched, false);
  assert.equal(cheat.body.passed, 0);
  // An endless loop is stopped and explained.
  await cooldown();
  const loop = await server.call('/api/picture-puzzles/2/submit', { body: { code: 'def color(x, y):\n    while True:\n        pass\n' } });
  assert.equal(loop.body.matched, false);
  assert.match(loop.body.message, /ลูป|loop/);
  // A syntax error names the line, never the server's folders.
  await cooldown();
  const broken = await server.call('/api/picture-puzzles/2/submit', { body: { code: 'def color(x+1, y):\n    return "red"\n' } });
  assert.match(broken.body.message, /^(บรรทัด|Line) 1/);
  assert.doesNotMatch(broken.body.message, /pysim-run|[\\/]tmp[\\/]|[A-Za-z]:\\/);

  await cooldown();
  const before = await wallet();
  const long = 'def color(x, y):\n    left = x < 4\n    if left == True:\n        return "red"\n    else:\n        return "white"\n';
  const short = 'def color(x, y):\n    if x < 4:\n        return "red"\n    return "white"\n';
  // Two first answers at the same moment: one is checked, the other is told
  // to wait, and the reward is paid once. (Behind that, INSERT ... ON CONFLICT
  // still pays once if two checks ever do run together.)
  const [a, b] = await Promise.all([
    server.call('/api/picture-puzzles/2/submit', { body: { code: long } }),
    server.call('/api/picture-puzzles/2/submit', { body: { code: long } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 429]);
  assert.equal([a, b].filter((r) => r.body.firstClear).length, 1);
  const paid = await wallet();
  assert.equal(paid.virtual_currency - before.virtual_currency, 5);
  assert.ok(paid.xp > before.xp);

  await cooldown();
  const better = await server.call('/api/picture-puzzles/2/submit', { body: { code: short } });
  assert.equal(better.body.firstClear, false);
  assert.equal(better.body.stars, 3);
  assert.equal(better.body.currency_reward, 0);
  await cooldown();
  const worse = await server.call('/api/picture-puzzles/2/submit', { body: { code: long } });
  assert.equal(worse.body.best.stars, 3, 'stars never go down');
  assert.deepEqual(await wallet(), paid);

  const after = await server.call('/api/picture-puzzles', { method: 'GET' });
  const flag = after.body.puzzles.find((p) => p.id === 2);
  assert.equal(flag.cleared, true);
  assert.equal(flag.stars, 3);
});
