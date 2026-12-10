// Picture creations (docs/superpowers/specs/2026-12-11-picture-creations-design.md):
// pictures outside the 24 practice puzzles, in four sizes and 16 colours.
const assert = require('node:assert/strict');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { gradeSubmission, targetFunctionName } = require('../problemGrader');
const { casesFromGrid, gridFromColors, COLORS, CREATION_COLORS } = require('../picturePuzzles');
const { countTokens, passesRule, starsForRule } = require('../pictureStars');
const CREATIONS = require('../picture-creations/creations.json');

const asProblem = (c) => ({ test_kind: 'function', test_cases: casesFromGrid(c.grid), solution_code: c.solution_code });

test('the 16 colours round-trip through a stored picture', () => {
  assert.equal(CREATION_COLORS.length, 16);
  assert.equal(COLORS.length, 8);
  assert.deepEqual(CREATION_COLORS.slice(0, 8), COLORS);
  const grid = gridFromColors(CREATION_COLORS, 4);
  assert.deepEqual(casesFromGrid(grid).map((c) => c.expected), CREATION_COLORS);
});

test('pass rule and stars for approx pictures', () => {
  assert.equal(passesRule(870, 1024, 85), false); // 84.96%
  assert.equal(passesRule(871, 1024, 85), true); // 85.06%
  assert.equal(passesRule(63, 64, 100), false);
  assert.equal(passesRule(64, 64, 100), true);
  assert.equal(passesRule(0, 0, 85), false);
  assert.equal(starsForRule('approx', 50, 50, 973, 1024), 3); // 95.0%
  assert.equal(starsForRule('approx', 50, 50, 972, 1024), 2); // 94.9%
  assert.equal(starsForRule('approx', 75, 50, 1000, 1024), 2);
  assert.equal(starsForRule('approx', 76, 50, 1024, 1024), 1);
  assert.equal(starsForRule('approx', 10, 50, 900, 1024), 1); // 87.9%
  assert.equal(starsForRule('exact', 10, 10, 64, 64), 3);
  assert.equal(starsForRule('exact', 16, 10, 64, 64), 1);
});

test('creations.json is what source.js builds', () => {
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-picture-creations.js'), '--check'], { stdio: 'pipe' });
});

test('every creation: one per size, its own theme, bilingual, square, its rule, def color first', () => {
  assert.deepEqual(CREATIONS.map((c) => c.size), [8, 10, 16, 32]);
  assert.deepEqual(CREATIONS.map((c) => c.creation_id), [1, 2, 3, 4]);
  assert.equal(new Set(CREATIONS.map((c) => c.theme)).size, 4);
  for (const c of CREATIONS) {
    for (const k of ['title_th', 'title_en', 'desc_th', 'desc_en']) assert.ok(c[k]?.trim(), `${c.title_en} ${k}`);
    assert.match(c.title_th + c.desc_th, /[ก-๙]/, c.title_en);
    assert.equal(c.grid.length, c.size);
    assert.ok(c.grid.every((row) => row.length === c.size));
    assert.ok(casesFromGrid(c.grid).every((k) => CREATION_COLORS.includes(k.expected)));
    assert.equal(c.match_rule, c.size === 32 ? 'approx' : 'exact');
    assert.equal(c.pass_percent, c.size === 32 ? 85 : 100);
    assert.equal(targetFunctionName(c.solution_code), 'color', c.title_en);
    assert.ok(new Set(c.grid.join('')).size >= 3, 'more than a flat picture');
  }
});

test('every answer matches its own picture with 3 stars; the starter does not pass', { timeout: 300_000 }, async () => {
  for (const c of CREATIONS) {
    const right = await gradeSubmission({ problem: asProblem(c), code: c.solution_code });
    assert.equal(right.allPassed, true, `${c.title_en}: ${right.error}`);
    const tokens = await countTokens(c.solution_code);
    assert.equal(tokens, c.par, c.title_en);
    assert.equal(starsForRule(c.match_rule, tokens, c.par, right.passed, right.total), 3, c.title_en);
    const starter = await gradeSubmission({ problem: asProblem(c), code: c.starter_code });
    assert.equal(passesRule(starter.passed, starter.total, c.pass_percent), false, `${c.title_en}: the starter already passes`);
  }
});

// Final review finding 1: the whole target pasted in as one string literal was
// a single token, so it earned 3 stars on the 16×16 and 32×32 pictures.
test('the target pasted in as one long string does not earn 3 stars', { timeout: 120_000 }, async () => {
  const { COLOR_OF } = require('../picturePuzzles');
  for (const c of CREATIONS.filter((x) => x.size >= 16)) {
    const table = Object.entries(COLOR_OF).map(([k, v]) => `'${k}': '${v}'`).join(', ');
    const pasted = `def color(x, y):\n    return {${table}}["${c.grid.join('')}"[y * ${c.size} + x]]\n`;
    const graded = await gradeSubmission({ problem: asProblem(c), code: pasted });
    assert.equal(graded.allPassed, true, `${c.title_en}: ${graded.error}`);
    const tokens = await countTokens(pasted);
    assert.equal(starsForRule(c.match_rule, tokens, c.par, graded.passed, graded.total), 1, `${c.title_en}: ${tokens} tokens`);
  }
  // Short strings such as colour names still count as one token each.
  assert.equal(await countTokens('def color(x, y):\n    return "darkgreen"\n'), 10);
});

test('creations API: lists, never sends answers, grades by rule, pays once', { timeout: 600_000 }, async (t) => {
  const { Pool } = require('pg');
  const { createTestDatabase, startServer } = require('./helpers/start-server');
  const url = await createTestDatabase(t, 'pyarena_creations');
  const server = await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const coins = async () => Number((await pool.query('SELECT virtual_currency FROM users WHERE user_id = $1', [server.userId])).rows[0].virtual_currency);
  const cooldown = () => new Promise((resolve) => setTimeout(resolve, 1600));
  const submit = async (id, code) => { await cooldown(); return server.call(`/api/picture-creations/${id}/submit`, { body: { code } }); };

  const list = await server.call('/api/picture-creations', { method: 'GET' });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.creations.map((c) => c.size), [8, 10, 16, 32]);
  assert.doesNotMatch(JSON.stringify(list.body), /solution|def color/);
  assert.equal((await server.call('/api/picture-creations?size=16', { method: 'GET' })).body.creations.length, 1);
  assert.equal((await server.call('/api/picture-creations?size=64', { method: 'GET' })).status, 400);
  for (const bad of ['abc', '0', '999']) assert.equal((await server.call(`/api/picture-creations/${bad}`, { method: 'GET' })).status, 404, bad);
  const one = await server.call('/api/picture-creations/1', { method: 'GET' });
  assert.equal(one.body.creation.solution_code, undefined);
  assert.match(one.body.creation.starter_code, /def color/);
  assert.equal((await server.anonymous('/api/picture-creations/1/submit', { body: { code: 'x' } })).status, 401);

  // Exact, 8x8: one wrong square fails; the answer pays once.
  const melon = CREATIONS[0];
  const wrapped = (c, extra) => `${c.solution_code.replace('def color(', 'def _real(')}\n\ndef color(x, y):\n${extra}\n    return _real(x, y)\n`;
  // `def color` must be first: put the wrapper ahead of the renamed answer.
  const wrapper = (c, extra) => {
    const body = wrapped(c, extra);
    const at = body.indexOf('\ndef color(');
    return `${body.slice(at + 1)}\n\n${body.slice(0, at)}\n`;
  };
  const oneWrong = await submit(1, wrapper(melon, '    if (x, y) == (0, 0):\n        return "black"'));
  assert.equal(oneWrong.body.matched, false);
  assert.equal(oneWrong.body.passed, 63);
  const before = await coins();
  const first = await submit(1, melon.solution_code);
  assert.equal(first.body.matched, true, first.body.message);
  assert.equal(first.body.firstClear, true);
  assert.equal(first.body.stars, 3);
  assert.equal(await coins(), before + 5);
  const again = await submit(1, melon.solution_code);
  assert.equal(again.body.firstClear, false);
  assert.equal(await coins(), before + 5);

  // Approx, 32x32: 85% of 1024 squares is 870.4, so 871 right passes and 870 does not.
  const lake = CREATIONS[3];
  const target = casesFromGrid(lake.grid);
  const wrongSquares = (n) => target.slice(0, n).map((c) => [c.args, c.expected === 'black' ? 'white' : 'black']);
  const breakSquares = (n) => {
    const wrong = wrongSquares(n).map(([[x, y], colour]) => `(${x}, ${y}): "${colour}"`).join(', ');
    return wrapper(lake, `    wrong = {${wrong}}\n    if (x, y) in wrong:\n        return wrong[(x, y)]`);
  };
  const close = await submit(4, breakSquares(153));
  assert.equal(close.body.percent, 85);
  assert.equal(close.body.matched, true, close.body.message);
  const tooFar = await submit(4, breakSquares(154));
  assert.equal(tooFar.body.percent, 84);
  assert.equal(tooFar.body.matched, false);
  // Squares that raise count as wrong, and the rest can still pass.
  const someRaise = await submit(4, wrapper(lake, '    if y < 3:\n        return 1 / 0'));
  assert.equal(someRaise.body.matched, true, someRaise.body.message);
  assert.equal(someRaise.body.cells.filter((c) => !c.ok).length, 96);
  const broken = await submit(4, 'def color(x+1, y):\n    return "red"\n');
  assert.equal(broken.body.matched, false);
  assert.match(broken.body.message, /^(บรรทัด|Line) 1/);

  // The 24 practice puzzles do not take the new colours.
  await cooldown();
  const pink = await server.call('/api/picture-puzzles/1/submit', { body: { code: 'def color(x, y):\n    return "pink"\n' } });
  assert.equal(pink.body.matched, false);
  assert.equal(pink.body.passed, 0);

  const after = await server.call('/api/picture-creations', { method: 'GET' });
  const melonAfter = after.body.creations.find((c) => c.id === 1);
  assert.equal(melonAfter.cleared, true);
  assert.equal(melonAfter.stars, 3);
  assert.equal(melonAfter.best_percent, 100);
});
