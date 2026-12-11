const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createLessonContentRouter } = require('../lessonContentRoutes');

// The quiz is drawn at random (migrate-randomized-lesson-quiz.js): GET saves the
// drawn question ids as the player's session, and a result must name exactly
// those ids. Through all of that, the answers never leave the server, the score
// is the server's own, and the player is the signed-in one, not the body's.
test('lesson quiz HTTP hides answers and grades the signed-in player on the server', async t => {
  const attempts = [];
  const sessions = new Map();
  const sessionKey = (userId, lessonId, quizType) => `${userId}:${lessonId}:${quizType}`;
  const db = {
    execute: async (sql, args = []) => {
      // No _en columns, so the Thai text is served (contentEnColumns.js).
      if (sql.includes('information_schema.columns')) return [[]];
      // The course the lesson lock reads (lessonAccess.js): empty, so lesson 3 is not locked.
      if (sql.includes('FROM modules') || sql.includes('FROM lessons l') || sql.includes('lessons_unlocked')
        || (sql.includes('FROM lesson_quiz_attempts') && !sql.includes('INSERT'))) return [[]];
      if (sql.includes('FROM lesson_quizzes') && !sql.includes('JOIN')) return [[{ quiz_id: 7, quiz_type: 'post' }]];
      if (sql.includes('FROM lesson_quiz_sessions')) {
        // GET reads (lesson, user, type); POST reads (user, lesson, type).
        const [a, b, quizType] = args;
        const key = sql.includes('WHERE lesson_id') ? sessionKey(b, a, quizType) : sessionKey(a, b, quizType);
        return [sessions.has(key) ? [{ question_ids_json: sessions.get(key) }] : []];
      }
      if (sql.includes('INSERT INTO lesson_quiz_sessions')) {
        sessions.set(sessionKey(args[0], args[1], args[2]), args[3]);
        return [{}];
      }
      if (sql.includes('DELETE FROM lesson_quiz_sessions')) {
        sessions.delete(sessionKey(args[0], args[1], args[2]));
        return [{}];
      }
      if (sql.includes('JOIN quiz_questions')) return [[
        { question_id: 11, question_text: 'Two plus two?', question_type: 'fill', correct_answer: '4' },
      ]];
      if (sql.includes('FROM question_choices')) return [[]];
      if (sql.includes('INSERT INTO lesson_quiz_attempts')) { attempts.push(args); return [{}]; }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.player = { user_id: 42, role: 'user' }; next(); });
  app.use('/api', createLessonContentRouter(db, { evaluateAchievements: async () => [] }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const submit = (body) => fetch(`${base}/api/lessons/3/quiz-results`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  const quizzes = await fetch(`${base}/api/lessons/3/quizzes`).then(r => r.json());
  const post = quizzes.find(quiz => quiz.quiz_type === 'post');
  assert.ok(post, JSON.stringify(quizzes));
  assert.equal(post.questions[0].correct_answer, undefined);
  assert.equal(post.questions[0].question_text, 'Two plus two?');
  assert.deepEqual(post.question_ids, [11]);

  // A wrong answer fails and is not recorded, whatever score the body claims.
  const wrong = await submit({ user_id: 7, quiz_type: 'post', score: 999, question_ids: post.question_ids, answers: { 0: '5' } });
  assert.equal(wrong.status, 200);
  const rejected = await wrong.json();
  assert.equal(rejected.passed, false);
  assert.equal(rejected.score, 0);
  assert.equal(rejected.correct, undefined);
  assert.equal(attempts.length, 0);

  // A right answer is graded here and recorded for the signed-in player (42),
  // not for the user_id in the body.
  const right = await submit({ user_id: 7, quiz_type: 'post', score: 999, total_questions: 1, question_ids: post.question_ids, answers: { 0: '4' } });
  assert.equal(right.status, 200);
  const result = await right.json();
  assert.equal(result.score, 1);
  assert.equal(result.passed, true);
  assert.equal(result.user_id, 42);
  assert.equal(result.correct, undefined);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0][0], 42);
  assert.equal(attempts[0][3], 1);

  // Ids other than the ones drawn for this player are refused.
  await fetch(`${base}/api/lessons/3/quizzes`);
  const swapped = await submit({ quiz_type: 'post', question_ids: [12], answers: { 0: '4' } });
  assert.notEqual(swapped.status, 200);
  assert.equal(attempts.length, 1);
});
