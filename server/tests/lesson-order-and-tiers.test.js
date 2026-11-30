// Bug report 2026-11-29, M1 and M2, against the real server on a disposable
// database.
//
// M1: lessons.order_index restarts at 1 in every chapter, so lists sorted on it
// alone interleaved the chapters and "currently studying" pointed at lesson 5
// after lesson 1.
// M2: every level from 3 up was "Advanced", which also took the promotion exams
// away from everyone past level 2.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');
const levels = require('../levels');

test('tiers follow the course and promotion opens on the last level of a tier', () => {
  const tiers = [1, 2, 3, 4, 5, 9, 10, 50, 100].map((n) => levels.tierForLevel(n));
  assert.deepEqual(tiers, ['Beginner', 'Beginner', 'Beginner', 'Beginner', 'Intermediate', 'Intermediate', 'Advanced', 'Advanced', 'Advanced']);
  assert.deepEqual([1, 3, 4, 5, 8, 9, 10, 99].filter(levels.isPromotionLevel), [4, 9]);
});

test('lessons come in chapter order and tiers match the level', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_lessonorder');
  const server = await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  const { rows: moduleRows } = await db.query('SELECT module_id, order_index FROM modules');
  const moduleOrder = new Map(moduleRows.map((m) => [Number(m.module_id), Number(m.order_index)]));
  const inCourseOrder = (list) => list.every((l, i) => {
    if (i === 0) return true;
    const prev = list[i - 1];
    const a = moduleOrder.get(Number(prev.module_id));
    const b = moduleOrder.get(Number(l.module_id));
    return a < b || (a === b && Number(prev.order_index) <= Number(l.order_index));
  });
  const setLevel = (level) => db.query('UPDATE users SET level = $1, xp = 0 WHERE user_id = $2', [level, server.userId]);

  await t.test('M1: the profile lists lessons chapter by chapter', async () => {
    const profile = await server.call(`/api/profile/${server.userId}`, { method: 'GET' });
    assert.equal(profile.status, 200);
    const lessons = profile.body.learning.lessons;
    assert.ok(lessons.length > 10);
    assert.ok(inCourseOrder(lessons), lessons.map((l) => `${l.module_id}.${l.order_index}`).join(' '));
    assert.equal(lessons[0].module_id, lessons[1].module_id, 'the second lesson is in chapter 1');
  });

  await t.test('M1: the mini-game lesson list is in chapter order', async () => {
    const res = await server.call('/api/mini-game/modules', { method: 'GET' });
    assert.equal(res.status, 200);
    const { rows } = await db.query('SELECT lesson_id, module_id, order_index FROM lessons');
    const byId = new Map(rows.map((r) => [Number(r.lesson_id), r]));
    assert.ok(inCourseOrder(res.body.map((l) => byId.get(Number(l.lesson_id)))));
  });

  await t.test('M2: level 3 is Beginner, 5 Intermediate, 10 Advanced', async () => {
    for (const [level, tier] of [[3, 'Beginner'], [5, 'Intermediate'], [10, 'Advanced']]) {
      await setLevel(level);
      const profile = await server.call(`/api/profile/${server.userId}`, { method: 'GET' });
      assert.equal(profile.body.progression.skill_tier, tier, `level ${level}`);
    }
  });

  await t.test('M2: the learning page is told when the promotion exam is open', async () => {
    for (const [level, eligible, stage] of [
      [3, false, 'beginner_to_intermediate'],
      [4, true, 'beginner_to_intermediate'],
      [9, true, 'intermediate_to_advanced'],
      [10, false, null],
    ]) {
      await setLevel(level);
      const res = await server.call(`/api/user/profile/${server.userId}`, { method: 'GET' });
      assert.equal(res.status, 200);
      assert.equal(res.body.progression.promotionExamEligible, eligible, `level ${level}`);
      assert.equal(res.body.progression.promotionStage, stage, `level ${level}`);
    }
  });

  await t.test('M2: a level-9 player gets the Intermediate exam, not "already at the top"', async () => {
    await setLevel(9);
    const res = await server.call('/api/learning/promotion-exam', { method: 'GET' });
    assert.equal(res.status, 200);
    assert.equal(res.body.exam.stage, 'intermediate_to_advanced');
    await setLevel(10);
    assert.equal((await server.call('/api/learning/promotion-exam', { method: 'GET' })).status, 409);
  });
});
