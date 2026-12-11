// Picture creations (docs/superpowers/specs/2026-12-11-picture-creations-design.md):
// pictures outside the 24 practice puzzles, in four sizes and 16 colours.
const assert = require('node:assert/strict');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { gradeSubmission, targetFunctionName } = require('../problemGrader');
const { casesFromGrid, gridFromColors, COLORS, CREATION_COLORS } = require('../picturePuzzles');
const { countTokens, passesRule } = require('../pictureStars');
const CREATIONS = require('../picture-creations/creations.json');
const { RULES } = require('../picture-creations/source');

const asProblem = (c) => ({ test_kind: 'function', test_cases: casesFromGrid(c.grid), solution_code: c.solution_code });

test('the 16 colours round-trip through a stored picture', () => {
  assert.equal(CREATION_COLORS.length, 16);
  assert.equal(COLORS.length, 8);
  assert.deepEqual(CREATION_COLORS.slice(0, 8), COLORS);
  const grid = gridFromColors(CREATION_COLORS, 4);
  assert.deepEqual(casesFromGrid(grid).map((c) => c.expected), CREATION_COLORS);
});

test('pass rule for approx pictures', () => {
  assert.equal(passesRule(870, 1024, 85), false); // 84.96%
  assert.equal(passesRule(871, 1024, 85), true); // 85.06%
  assert.equal(passesRule(63, 64, 100), false);
  assert.equal(passesRule(64, 64, 100), true);
  assert.equal(passesRule(0, 0, 85), false);
});

// Online pictures are pass or fail, no stars; the reward is coins only, set by
// the picture's size (user's decision 2026-12-11).
test('online picture rewards: coins by size, no XP', () => {
  const coinsBySize = Object.fromEntries(Object.entries(RULES).map(([size, r]) => [size, r.coin_reward]));
  assert.deepEqual(coinsBySize, { 8: 10, 10: 30, 16: 50, 32: 100 });
  assert.ok(Object.values(RULES).every((r) => r.xp_reward === 0));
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

test('every answer matches its own picture; the starter does not pass', { timeout: 300_000 }, async () => {
  for (const c of CREATIONS) {
    const right = await gradeSubmission({ problem: asProblem(c), code: c.solution_code });
    assert.equal(right.allPassed, true, `${c.title_en}: ${right.error}`);
    const starter = await gradeSubmission({ problem: asProblem(c), code: c.starter_code });
    assert.equal(passesRule(starter.passed, starter.total, c.pass_percent), false, `${c.title_en}: the starter already passes`);
  }
});

// Stars belong to the 24 practice puzzles only. A picture pasted in as one long
// string literal must not count as a single token there.
test('a long string literal costs one token per character', async () => {
  const picture = 'r'.repeat(64);
  const pasted = `def color(x, y):\n    return "${picture}"[y * 8 + x]\n`;
  assert.ok(await countTokens(pasted) > 64);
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
  // An id that cannot be one is refused before the lookup (pentest finding B);
  // a well-formed id with no creation behind it is not found.
  for (const bad of ['abc', '0']) assert.equal((await server.call(`/api/picture-creations/${bad}`, { method: 'GET' })).status, 400, bad);
  assert.equal((await server.call('/api/picture-creations/999', { method: 'GET' })).status, 404);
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
  const xp = async () => Number((await pool.query('SELECT xp FROM users WHERE user_id = $1', [server.userId])).rows[0].xp);
  const before = await coins();
  const xpBefore = await xp();
  const first = await submit(1, melon.solution_code);
  assert.equal(first.body.matched, true, first.body.message);
  assert.equal(first.body.firstClear, true);
  assert.equal(first.body.stars, undefined);
  assert.equal(first.body.tokens, undefined);
  assert.equal(first.body.currency_reward, 10);
  assert.equal(first.body.xp_reward, 0);
  assert.equal(await coins(), before + 10);
  assert.equal(await xp(), xpBefore);
  const again = await submit(1, melon.solution_code);
  assert.equal(again.body.firstClear, false);
  assert.equal(await coins(), before + 10);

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
  assert.equal(melonAfter.stars, undefined);
  assert.equal(melonAfter.best_percent, 100);
  assert.deepEqual(after.body.creations.map((c) => [c.size, c.coin_reward, c.xp_reward]), [[8, 10, 0], [10, 30, 0], [16, 50, 0], [32, 100, 0]]);
  assert.equal(after.body.creations.find((c) => c.id === 2).cleared, false);
});

// Players paint their own pictures (user's decisions 2026-12-11): painted by
// hand, published at once, one a day per player, an admin can hide one, and a
// player earns nothing from their own picture.
test('players create pictures: one a day, nothing for your own, admin hides', { timeout: 600_000 }, async (t) => {
  const { Pool } = require('pg');
  const { createTestDatabase, startServer } = require('./helpers/start-server');
  const url = await createTestDatabase(t, 'pyarena_create_pictures');
  const server = await startServer(t, { url, players: ['friend'], env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const friend = server.players.friend;
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const coins = async (id) => Number((await pool.query('SELECT virtual_currency FROM users WHERE user_id = $1', [id])).rows[0].virtual_currency);
  const cooldown = () => new Promise((resolve) => setTimeout(resolve, 1600));

  // An 8x8 heart: red on white.
  const heart = ['wwwwwwww', 'wrrwwrrw', 'rrrrrrrr', 'rrrrrrrr', 'wrrrrrrw', 'wwrrrrww', 'wwwrrwww', 'wwwwwwww'];
  const make = (body, as = server) => as.call('/api/picture-creations', { body });

  // Bad input is refused and does not use up the day's picture.
  assert.equal((await server.anonymous('/api/picture-creations', { body: { title: 'x', size: 8, grid: heart } })).status, 401);
  for (const bad of [
    { title: '', size: 8, grid: heart },
    { title: 'x'.repeat(41), size: 8, grid: heart },
    { title: 'Heart', size: 12, grid: heart },
    { title: 'Heart', size: 10, grid: heart },
    { title: 'Heart', size: 8, grid: heart.slice(1) },
    { title: 'Heart', size: 8, grid: [...heart.slice(1), 'wwwwwwwz'] },
    { title: 'Heart', size: 8, grid: 'not a grid' },
    { title: 'Heart', size: 8, grid: heart, description: 'x'.repeat(201) },
  ]) assert.equal((await make(bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  assert.equal((await server.call('/api/picture-creations/quota', { method: 'GET' })).body.canCreate, true);

  const made = await make({ title: '  Heart\u0007 ', description: 'A red heart', size: 8, grid: heart });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.creation.id;
  assert.ok(id > 4);
  assert.equal(made.body.creation.title_th, 'Heart');
  assert.equal(made.body.creation.title_en, 'Heart');
  assert.equal(made.body.creation.match_rule, 'exact');
  assert.equal(made.body.creation.coin_reward, 10);
  assert.equal(made.body.creation.mine, true);
  assert.equal(made.body.creation.solution_code, undefined);

  // One a day: the second is refused, even at the same moment.
  const again = await make({ title: 'Heart 2', size: 8, grid: heart });
  assert.equal(again.status, 429);
  assert.equal((await server.call('/api/picture-creations/quota', { method: 'GET' })).body.canCreate, false);
  const both = await Promise.all([make({ title: 'A', size: 8, grid: heart }, friend), make({ title: 'B', size: 8, grid: heart }, friend)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 429]);

  // It is in the online list with its maker's name, and the answer is never sent.
  const list = await server.call('/api/picture-creations', { method: 'GET' });
  const listed = list.body.creations.find((c) => c.id === id);
  assert.equal(listed.creator_name, server.username);
  assert.equal(listed.mine, true);
  assert.doesNotMatch(JSON.stringify(list.body), /def color/);
  assert.equal((await friend.call('/api/picture-creations', { method: 'GET' })).body.creations.find((c) => c.id === id).mine, false);

  // Anyone can draw it; the maker earns nothing, a friend earns the size's coins once.
  const answer = `def color(x, y):\n    heart = ${JSON.stringify(heart)}\n    return "red" if heart[y][x] == "r" else "white"\n`;
  const makerBefore = await coins(server.userId);
  const own = await server.call(`/api/picture-creations/${id}/submit`, { body: { code: answer } });
  assert.equal(own.body.matched, true, own.body.message);
  assert.equal(own.body.own, true);
  assert.equal(own.body.currency_reward, 0);
  assert.equal(await coins(server.userId), makerBefore);
  const friendBefore = await coins(friend.userId);
  const theirs = await friend.call(`/api/picture-creations/${id}/submit`, { body: { code: answer } });
  assert.equal(theirs.body.matched, true, theirs.body.message);
  assert.equal(theirs.body.firstClear, true);
  assert.equal(await coins(friend.userId), friendBefore + 10);

  // Only an admin can hide it; a hidden picture leaves the list and cannot be played.
  assert.equal((await friend.call(`/api/picture-creations/${id}/hide`)).status, 403);
  await pool.query("UPDATE users SET role = 'admin' WHERE user_id = $1", [friend.userId]);
  assert.equal((await friend.call(`/api/picture-creations/${id}/hide`)).status, 200);
  assert.equal((await server.call('/api/picture-creations', { method: 'GET' })).body.creations.some((c) => c.id === id), false);
  assert.equal((await server.call(`/api/picture-creations/${id}`, { method: 'GET' })).status, 404);
  await cooldown();
  assert.equal((await server.call(`/api/picture-creations/${id}/submit`, { body: { code: answer } })).status, 404);
  // A hidden picture still counts as the day's picture.
  assert.equal((await server.call('/api/picture-creations/quota', { method: 'GET' })).body.canCreate, false);
});

test('an account listed in PICTURE_UNLIMITED_EMAILS can create more than one picture a day', { timeout: 600_000 }, async (t) => {
  const { createTestDatabase, startServer } = require('./helpers/start-server');
  const url = await createTestDatabase(t, 'pyarena_unlimited_pictures');
  // Matched without regard to case or spaces; the probe player is not listed.
  const server = await startServer(t, {
    url, players: ['friend'],
    env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '', PICTURE_UNLIMITED_EMAILS: ' other@example.test, Friend@Example.TEST ' },
  });
  const friend = server.players.friend;
  const heart = ['wwwwwwww', 'wrrwwrrw', 'rrrrrrrr', 'rrrrrrrr', 'wrrrrrrw', 'wwrrrrww', 'wwwrrwww', 'wwwwwwww'];
  const make = (as, title) => as.call('/api/picture-creations', { body: { title, size: 8, grid: heart } });
  const quota = async (as) => (await as.call('/api/picture-creations/quota', { method: 'GET' })).body;

  for (const title of ['One', 'Two', 'Three']) assert.equal((await make(friend, title)).status, 201, title);
  assert.deepEqual(await quota(friend), { canCreate: true, signedIn: true });
  const [both] = await Promise.all([Promise.all([make(friend, 'Four'), make(friend, 'Five')])]);
  assert.deepEqual(both.map((r) => r.status), [201, 201]);

  // Everyone else keeps the one-a-day limit.
  assert.equal((await make(server, 'Mine')).status, 201);
  assert.equal((await make(server, 'Mine again')).status, 429);
  assert.equal((await quota(server)).canCreate, false);
});
