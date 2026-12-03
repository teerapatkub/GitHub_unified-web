// A locked lesson's exercises can be neither opened nor paid for (bug M3,
// docs/bug-reports/2026-11-29-bug-hunt.md). The learning page always hid them,
// but /exercise/24 typed into the address bar opened the last chapter for a
// level-1 learner, and the server graded and paid.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { lessonLock } = require('../lessonAccess');
const { createTestDatabase, startServer } = require('./helpers/start-server');

const lesson = (lesson_id, required_level, opensNext) => ({ lesson_id, required_level, progress: { opensNext } });
const course = (placementUnlocked = false) => ({
  placementUnlocked,
  modules: [
    { module_id: 1, required_level: 0, lessons: [lesson(1, 0, true), lesson(2, 0, false), lesson(3, 0, false)] },
    { module_id: 2, required_level: 3, lessons: [lesson(4, 3, false), lesson(5, 3, false)] },
  ],
});

test('the rule is the learning page\'s: chapter and lesson level, then the lesson before', () => {
  assert.equal(lessonLock(course(), 1, 1), null, 'the first lesson is open');
  assert.equal(lessonLock(course(), 2, 1), null, 'lesson 1 opens_next, so lesson 2 is open');
  assert.deepEqual(lessonLock(course(), 3, 1), { reason: 'previous', previousLessonId: 2 });
  assert.deepEqual(lessonLock(course(), 4, 2), { reason: 'level', requiredLevel: 3 });
  assert.equal(lessonLock(course(), 4, 3), null, 'a chapter\'s first lesson needs only the level');
  assert.deepEqual(lessonLock(course(), 5, 9), { reason: 'previous', previousLessonId: 4 });
  for (const id of [1, 2, 3, 4, 5]) assert.equal(lessonLock(course(true), id, 0), null, 'placement opens everything');
  assert.equal(lessonLock(course(), 999, 1), null, 'an unknown lesson is left to the caller\'s not-found');
});

test('a locked lesson\'s exercises are refused on every endpoint and pay nothing', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_lessonlock');
  const server = await startServer(t, { url });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  const userId = server.userId;
  const setLevel = (level) => db.query('UPDATE users SET level = $2, xp = $3, lessons_unlocked = 0 WHERE user_id = $1',
    [userId, level, require('../levels').xpForLevel(level)]);
  const wallet = async () => {
    const { rows: [u] } = await db.query('SELECT xp, virtual_currency FROM users WHERE user_id = $1', [userId]);
    return { xp: Number(u.xp), coins: Number(u.virtual_currency) };
  };
  // The last lesson of the course, a lesson-2 of the first chapter, and a
  // gradable exercise with its solution in each.
  const exerciseOf = async (lessonId) => (await db.query(`
    SELECT e.exercise_id, p.solution_code FROM exercises e
      JOIN problem_modes m ON m.mode = 'lesson' AND m.entry_id = e.exercise_id
      JOIN problems p ON p.problem_id = m.problem_id
     WHERE e.lesson_id = $1 AND p.is_auto_gradable = 1 ORDER BY e.exercise_id LIMIT 1`, [lessonId])).rows[0];
  const { rows: ordered } = await db.query(`
    SELECT l.lesson_id, m.module_id, l.order_index FROM lessons l JOIN modules m ON m.module_id = l.module_id
     ORDER BY m.order_index, l.order_index, l.lesson_id`);
  const lastLesson = ordered.at(-1).lesson_id;
  const firstModule = ordered[0].module_id;
  const [firstLesson, secondLesson] = ordered.filter((row) => row.module_id === firstModule).map((row) => row.lesson_id);

  await setLevel(1);
  const endpoints = (lessonId) => [`/api/exercises/list/${lessonId}`, `/api/exercises/${lessonId}`, `/api/lessons/${lessonId}/exercise`];

  await t.test('below the level: every way of loading the exercises is refused', async () => {
    for (const path of endpoints(lastLesson)) {
      const res = await server.call(path, { method: 'GET' });
      assert.equal(res.status, 403, `${path} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 'lesson_locked');
      assert.equal(res.body.reason, 'level');
    }
  });

  await t.test('below the level: a correct answer is not graded and not paid', async () => {
    const ex = await exerciseOf(lastLesson);
    const before = await wallet();
    const res = await server.call(`/api/exercises/${ex.exercise_id}/submit`, { body: { user_id: userId, submitted_code: ex.solution_code } });
    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.equal(res.body.code, 'lesson_locked');
    assert.deepEqual(await wallet(), before);
    const { rows: [r] } = await db.query('SELECT count(*)::int AS n FROM exercise_submissions WHERE user_id = $1 AND exercise_id = $2', [userId, ex.exercise_id]);
    assert.equal(r.n, 0, 'nothing is recorded');
  });

  await t.test('below the level: the lesson page, its quizzes and its mini-game are refused too', async () => {
    for (const path of [`/api/lessons/${lastLesson}`, `/api/lessons/${lastLesson}/slides`, `/api/lessons/${lastLesson}/quizzes`]) {
      const res = await server.call(path, { method: 'GET' });
      assert.equal(res.status, 403, `${path} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 'lesson_locked');
    }

    // A passed post-test would open the next lesson: answering it is refused.
    const { rows: questions } = await db.query(`
      SELECT q.correct_answer FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
       WHERE lq.lesson_id = $1 AND lq.quiz_type = 'post' ORDER BY lq.quiz_id, q.question_order, q.question_id`, [lastLesson]);
    if (questions.length) {
      const answers = Object.fromEntries(questions.map((q, i) => [i, q.correct_answer]));
      const res = await server.call(`/api/lessons/${lastLesson}/quiz-results`, { body: { quiz_type: 'post', answers } });
      assert.equal(res.status, 403, JSON.stringify(res.body));
      const { rows: [r] } = await db.query('SELECT count(*)::int AS n FROM lesson_quiz_attempts WHERE user_id = $1 AND lesson_id = $2', [userId, lastLesson]);
      assert.equal(r.n, 0, 'no attempt is recorded');
    }

    // The mini-game pays XP and coins.
    const { rows: [game] } = await db.query(`
      SELECT g.exercise_id, g.lesson_id, g.solution_code FROM mini_game_exercises g
        JOIN lessons l ON l.lesson_id = g.lesson_id JOIN modules m ON m.module_id = l.module_id
       WHERE g.is_active = 1 ORDER BY m.order_index DESC, l.order_index DESC LIMIT 1`);
    assert.ok(game, 'some lesson has a mini-game');
    assert.equal((await server.call(`/api/mini-game/modules/${game.lesson_id}`, { method: 'GET' })).status, 403);
    const before = await wallet();
    const res = await server.call(`/api/mini-game/modules/${game.lesson_id}/progress`, {
      body: { mini_game_module_id: game.exercise_id, user_id: userId, submitted_code: game.solution_code || 'print(1)' },
    });
    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.deepEqual(await wallet(), before);
  });

  await t.test('an open lesson\'s page and mini-game still load', async () => {
    assert.equal((await server.call(`/api/lessons/${firstLesson}`, { method: 'GET' })).status, 200);
    assert.equal((await server.call(`/api/lessons/${firstLesson}/quizzes`, { method: 'GET' })).status, 200);
    const { rows: [game] } = await db.query('SELECT lesson_id FROM mini_game_exercises WHERE is_active = 1 AND lesson_id = $1 LIMIT 1', [firstLesson]);
    if (game) assert.equal((await server.call(`/api/mini-game/modules/${firstLesson}`, { method: 'GET' })).status, 200);
  });

  await t.test('lesson 2 waits for lesson 1, then opens', async () => {
    const res = await server.call(`/api/exercises/list/${secondLesson}`, { method: 'GET' });
    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.equal(res.body.reason, 'previous');
    assert.equal((await server.call(`/api/exercises/list/${firstLesson}`, { method: 'GET' })).status, 200);

    // Pass lesson 1's post-test, which is what opens the next lesson.
    const { rows: [quiz] } = await db.query("SELECT 1 FROM lesson_quizzes WHERE lesson_id = $1 AND quiz_type = 'post'", [firstLesson]);
    assert.ok(quiz, 'the first lesson has a post-test');
    await db.query("INSERT INTO lesson_quiz_attempts (user_id, lesson_id, quiz_type, score, total_questions) VALUES ($1, $2, 'post', 5, 5)", [userId, firstLesson]);
    assert.equal((await server.call(`/api/exercises/list/${secondLesson}`, { method: 'GET' })).status, 200);
  });

  await t.test('the placement test opens everything, and pays as usual', async () => {
    await db.query('UPDATE users SET lessons_unlocked = 1 WHERE user_id = $1', [userId]);
    assert.equal((await server.call(`/api/exercises/list/${lastLesson}`, { method: 'GET' })).status, 200);
    const ex = await exerciseOf(lastLesson);
    const before = await wallet();
    const res = await server.call(`/api/exercises/${ex.exercise_id}/submit`, { body: { user_id: userId, submitted_code: ex.solution_code } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok((await wallet()).xp > before.xp);
  });
});
