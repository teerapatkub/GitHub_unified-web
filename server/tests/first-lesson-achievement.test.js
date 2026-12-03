// The "บทแรกผ่านแล้ว" achievement describes the rule that unlocks it (bug
// report M4): passing the first lesson's post-test, not every exercise too.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');
const { migrateFirstLessonAchievement, DESCRIPTION_TH, DESCRIPTION_EN } = require('../migrate-first-lesson-achievement');
const { evaluateLesson } = require('../lessonProgress');

test('the rule it describes: a passed post-test finishes the lesson with exercises 0/5', () => {
  const progress = evaluateLesson({
    pre: { score: 2, total_questions: 5 },
    post: { score: 5, total_questions: 5 },
    hasPreQuiz: true,
    hasPostQuiz: true,
    exercisesTotal: 5,
    exercisesPassed: 0,
    exercisesAttempted: 0,
  });
  assert.equal(progress.completed, true);
});

test('a fresh database describes the first-lesson achievement as it unlocks', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_firstlesson');
  await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const read = async () => (await pool.query(
    "SELECT description, description_en FROM achievements WHERE code = 'first_lesson'")).rows[0];

  assert.deepEqual(await read(), { description: DESCRIPTION_TH, description_en: DESCRIPTION_EN });
  assert.doesNotMatch(DESCRIPTION_TH, /แบบฝึกหัด/);
  assert.doesNotMatch(DESCRIPTION_EN, /exercise/i);

  // A description an administrator wrote is left alone when it runs again.
  await pool.query("UPDATE achievements SET description = 'ของแอดมิน', description_en = 'Admin text' WHERE code = 'first_lesson'");
  let n = 0;
  const db = { query: (sql, params) => pool.query(sql.replace(/\?/g, () => `$${++n}`), params).finally(() => { n = 0; }) };
  await migrateFirstLessonAchievement(db);
  assert.deepEqual(await read(), { description: 'ของแอดมิน', description_en: 'Admin text' });
});
