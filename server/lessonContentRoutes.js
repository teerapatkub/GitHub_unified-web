const { msg } = require('./i18n/messages');
const { randomInt } = require('node:crypto');
const express = require('express');
const { loadCourse, refuseLockedLesson } = require('./lessonAccess');
const { enSelect } = require('./contentEnColumns');
const { createAntiHackGuard } = require('./security/anti-hack');

// Shared production reader used by the learner UI and publishing integration tests.
function createLessonContentRouter(db, {
  ensureQuizSchema = async () => {},
  evaluateAchievements = async () => [],
  protectLearningWrites = createAntiHackGuard(),
} = {}) {
  const router = express.Router();
  const shuffle = (items) => {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index--) {
      const next = randomInt(index + 1);
      [result[index], result[next]] = [result[next], result[index]];
    }
    return result;
  };
  const parseSnapshot = (value) => {
    try {
      const parsed = typeof value === 'string' ? JSON.parse(value) : value;
      if (Array.isArray(parsed)) return { question_ids: parsed.map(Number), choices_by_question: {} };
      return {
        question_ids: Array.isArray(parsed?.question_ids) ? parsed.question_ids.map(Number) : [],
        choices_by_question: parsed?.choices_by_question && typeof parsed.choices_by_question === 'object'
          ? parsed.choices_by_question : {},
      };
    } catch { return { question_ids: [], choices_by_question: {} }; }
  };
  const quizQuestions = async (lessonId, questionIds) => {
    if (!Array.isArray(questionIds) || !questionIds.length) return [];
    const placeholders = questionIds.map(() => '?').join(', ');
    const [rows] = await db.execute(
      `SELECT q.question_id, q.correct_answer
         FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
        WHERE lq.lesson_id = ? AND q.question_id IN (${placeholders})`,
      [lessonId, ...questionIds]
    );
    const byId = new Map(rows.map(row => [Number(row.question_id), row]));
    return questionIds.map(id => byId.get(Number(id))).filter(Boolean);
  };
  const quizReviewQuestions = async (lessonId, snapshot, answers) => {
    const questionIds = snapshot.question_ids || [];
    if (!questionIds.length) return [];
    const placeholders = questionIds.map(() => '?').join(', ');
    const questionEn = await enSelect(db, 'quiz_questions', ['question_text_en']);
    const choiceEn = await enSelect(db, 'question_choices', ['choice_text_en']);
    const [[questions], [choices]] = await Promise.all([
      db.execute(`SELECT q.question_id, q.question_text${questionEn}, q.question_type
        FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
        WHERE lq.lesson_id = ? AND q.question_id IN (${placeholders})`, [lessonId, ...questionIds]),
      db.execute(`SELECT question_id, choice_id, choice_text${choiceEn}
        FROM question_choices WHERE question_id IN (${placeholders})`, questionIds),
    ]);
    const questionById = new Map(questions.map(question => [Number(question.question_id), question]));
    const choiceById = new Map(choices.map(choice => [Number(choice.choice_id), choice]));
    const choicesByQuestion = new Map();
    for (const choice of choices) {
      const questionId = Number(choice.question_id);
      if (!choicesByQuestion.has(questionId)) choicesByQuestion.set(questionId, []);
      choicesByQuestion.get(questionId).push(choice);
    }
    return questionIds.map((id, index) => {
      const question = questionById.get(Number(id));
      if (!question) return null;
      const storedChoiceIds = snapshot.choices_by_question?.[String(id)] || [];
      const questionChoices = storedChoiceIds.length
        ? storedChoiceIds.map(choiceId => choiceById.get(Number(choiceId))).filter(Boolean)
        : (choicesByQuestion.get(Number(id)) || []).sort((a, b) => Number(a.choice_id) - Number(b.choice_id));
      return {
        question_id: Number(id),
        question_text: question.question_text,
        ...(question.question_text_en !== undefined ? { question_text_en: question.question_text_en } : {}),
        question_type: question.question_type,
        choices: questionChoices.map(choice => ({
          choice_text: choice.choice_text,
          ...(choice.choice_text_en !== undefined ? { choice_text_en: choice.choice_text_en } : {}),
        })),
        selected_answer: String(answers?.[index] ?? ''),
      };
    }).filter(Boolean);
  };
  const pickQuestions = async (lessonId, previousSnapshot) => {
    const questionEn = await enSelect(db, 'quiz_questions', ['question_text_en']);
    const [rows] = await db.execute(
      `SELECT q.question_id, q.question_text${questionEn}, q.question_type
         FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
        WHERE lq.lesson_id = ? ORDER BY q.question_id`, [lessonId]);
    const questionCount = Math.min(5, rows.length);
    const previousIds = new Set(previousSnapshot?.question_ids || []);
    let selected = shuffle(rows).slice(0, questionCount);
    if (previousIds.size && rows.length > questionCount) {
      const outsideCount = rows.filter(question => !previousIds.has(Number(question.question_id))).length;
      const minimumOverlap = Math.max(0, questionCount - outsideCount);
      const maximumOverlap = Math.max(minimumOverlap, Math.floor(questionCount / 2));
      // Keep a fresh draw visibly different: when the bank allows it, no more
      // than half of the prior questions are reused in the next draw.
      for (let attempt = 0; attempt < 40; attempt++) {
        const candidate = shuffle(rows).slice(0, questionCount);
        const overlap = candidate.filter(question => previousIds.has(Number(question.question_id))).length;
        if (overlap <= maximumOverlap) {
          selected = candidate;
          break;
        }
      }
    }
    const choiceEn = await enSelect(db, 'question_choices', ['choice_text_en']);
    for (const question of selected) {
      if (question.question_type === 'choice') {
        const [choices] = await db.execute(`SELECT choice_id, choice_text${choiceEn} FROM question_choices WHERE question_id = ?`, [question.question_id]);
        question.choices = shuffle(choices);
        const previousChoiceIds = previousSnapshot?.choices_by_question?.[String(question.question_id)] || [];
        const sameChoiceOrder = question.choices.length === previousChoiceIds.length
          && question.choices.every((choice, index) => Number(choice.choice_id) === Number(previousChoiceIds[index]));
        if (sameChoiceOrder && question.choices.length > 1) question.choices.push(question.choices.shift());
      } else question.choices = [];
    }
    return selected;
  };
  const gradeAnswers = (questions, answers) => questions.map((question, index) => {
    const answer = String(answers?.[index] ?? '').trim().replace(/\s+/g, ' ');
    const expected = String(question.correct_answer ?? '').trim().replace(/\s+/g, ' ');
    return Boolean(answer && expected && answer === expected);
  });
  router.param('lessonId', (req, res, next, value) => {
    const id = Number(value);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(400).json({ error: msg(req, 'lesson.badId') });
    next();
  });
  router.get('/course-content', async (req, res) => {
    try {
      const currentLevel = Number(req.query.user_level || req.query.userLevel || 0);
      const userId = req.query.user_id || req.query.userId || 0;
      // One read of the course, shared with the server-side lesson lock
      // (lessonAccess.js), so what the page shows locked and what the server
      // refuses cannot drift apart.
      const { placementUnlocked, modules: moduleRows } = await loadCourse(db, userId);

      const data = moduleRows.map((m) => ({
        module_id: m.module_id,
        title: m.title,
        // English when it exists; the client falls back to Thai (problemText.js).
        title_en: m.title_en || null,
        order_index: m.order_index,
        required_level: m.required_level || 0,
        is_locked: !placementUnlocked && currentLevel < Number(m.required_level || 0),
        placement_unlocked: placementUnlocked,
        lessons: m.lessons
          .map(l => {
            const { kinds, progress } = l;
            return {
              lesson_id: l.lesson_id,
              id: l.lesson_id,
              title: l.title,
              title_en: l.title_en || null,
              order_index: l.order_index,
              required_level: l.required_level || 0,
              is_locked: !placementUnlocked && currentLevel < Number(l.required_level || 0),
              placement_unlocked: placementUnlocked,
              completed_count: progress.exercisesPassed,
              total_count: progress.exercisesTotal,
              attempted_count: progress.exercisesAttempted,
              has_pre_quiz: kinds.has('pre'),
              has_post_quiz: kinds.has('post'),
              pre_quiz_completed: progress.preTaken,
              post_quiz_completed: progress.postPassed,
              // What the page actually renders: the badge reads
              // `status`, and the next sub-lesson opens on `opens_next`.
              status: progress.status,
              percent: progress.percent,
              is_started: progress.started,
              is_completed: progress.completed,
              opens_next: progress.opensNext,
            };
          })
      }));

      res.json(data);
    } catch (err) {
      console.error('Course content failed:', err.code || err.name);
      const message = msg(req, 'lesson.listFailed');
      res.status(500).json({ error: message });
    }
  });

  router.get('/lessons/:lessonId', async (req, res) => {
    try {
      if (await refuseLockedLesson(db, req, res, req.params.lessonId)) return;
      const en = await enSelect(db, 'lessons', ['content_en']);
      const [rows] = await db.execute(`SELECT lesson_id, module_id, title, description, title_en, description_en, order_index, required_level, content${en} FROM lessons WHERE lesson_id = ?`, [req.params.lessonId]);
      if (!rows.length) return res.status(404).json({ error: msg(req, 'lesson.notFound') });
      res.json(rows[0]);
    } catch (error) { res.status(500).json({ error: msg(req, 'lesson.loadFailed') }); }
  });

  router.get('/lessons/:lessonId/slides', async (req, res) => {
    try {
      if (await refuseLockedLesson(db, req, res, req.params.lessonId)) return;
      const en = await enSelect(db, 'lesson_slides', ['slide_title_en', 'slide_content_en']);
      const [rows] = await db.execute(
        `SELECT slide_id, slide_order, slide_title AS title, slide_content, slide_src, slide_type, slide_files, slide_files_en, allow_file_creation${en} FROM lesson_slides WHERE lesson_id = ? ORDER BY slide_order, slide_id`,
        [req.params.lessonId]
      );
      // The slides API serves slide_title under the alias `title`, so the
      // English title is offered under `title_en` as well as `slide_title_en`.
      res.json(rows.map((row) => (row.slide_title_en !== undefined ? { ...row, title_en: row.slide_title_en } : row)));
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // --- Lesson Quizzes ---
  router.get('/lessons/:lessonId/quizzes', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (await refuseLockedLesson(db, req, res, req.params.lessonId)) return;
      const quizzes = [];
      for (const quizType of ['pre', 'post']) {
        let previousSnapshot = { question_ids: [], choices_by_question: {} };
        if (req.player?.user_id) {
          const [sessions] = await db.execute('SELECT question_ids_json FROM lesson_quiz_sessions WHERE lesson_id = ? AND user_id = ? AND quiz_type = ? LIMIT 1', [req.params.lessonId, req.player.user_id, quizType]);
          previousSnapshot = parseSnapshot(sessions[0]?.question_ids_json);
          if (!previousSnapshot.question_ids.length) {
            const [attempts] = await db.execute('SELECT answers_json FROM lesson_quiz_attempts WHERE lesson_id = ? AND user_id = ? AND quiz_type = ? LIMIT 1', [req.params.lessonId, req.player.user_id, quizType]);
            previousSnapshot = parseSnapshot(attempts[0]?.answers_json);
          }
        }
        const questions = await pickQuestions(req.params.lessonId, previousSnapshot);
        const snapshot = { question_ids: [], choices_by_question: {} };
        if (questions.length) {
          snapshot.question_ids = questions.map(question => Number(question.question_id));
          snapshot.choices_by_question = Object.fromEntries(questions.filter(question => question.question_type === 'choice')
            .map(question => [String(question.question_id), question.choices.map(choice => Number(choice.choice_id))]));
        }
        if (req.player?.user_id && questions.length) {
          await db.execute(`INSERT INTO lesson_quiz_sessions (user_id, lesson_id, quiz_type, question_ids_json)
            VALUES (?, ?, ?, ?) ON CONFLICT (user_id, lesson_id, quiz_type) DO UPDATE SET question_ids_json = EXCLUDED.question_ids_json, updated_at = CURRENT_TIMESTAMP`,
            [req.player.user_id, req.params.lessonId, quizType, JSON.stringify(snapshot)]);
        }
        if (questions.length) quizzes.push({ quiz_type: quizType, question_ids: questions.map(q => Number(q.question_id)), questions: questions.map(q => ({
          question_id: q.question_id,
          question_text: q.question_text,
          ...(q.question_text_en !== undefined ? { question_text_en: q.question_text_en } : {}),
          question_type: q.question_type,
          choices: q.choices,
        })) });
      }
      res.json(quizzes);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });
  router.post('/lessons/:lessonId/quiz-results', protectLearningWrites, async (req, res) => {
    try {
      await ensureQuizSchema();
      const userId = Number(req.player?.user_id);
      const quizType = String(req.body?.quiz_type || '').trim().toLowerCase();
      const answers = req.body?.answers;
      const questionIds = req.body?.question_ids;
      if (!userId || !['pre', 'post'].includes(quizType) || !Array.isArray(questionIds)
        || !questionIds.length || questionIds.length > 5 || questionIds.some(id => !Number.isInteger(Number(id)) || Number(id) < 1)
        || new Set(questionIds.map(Number)).size !== questionIds.length
        || !answers || typeof answers !== 'object' || Array.isArray(answers)) {
        return res.status(400).json({ error: msg(req, 'lesson.quizBadPayload') });
      }
      // A passed post-test opens the next lesson and counts for achievements.
      if (await refuseLockedLesson(db, req, res, req.params.lessonId)) return;
      const questions = await quizQuestions(req.params.lessonId, questionIds.map(Number));
      if (!questions.length || questions.length > 100 || Object.keys(answers).length !== questions.length
        || questions.some((_, index) => !Object.hasOwn(answers, index))) {
        return res.status(400).json({ error: msg(req, 'lesson.quizBadAnswers') });
      }
      const [sessions] = await db.execute('SELECT question_ids_json FROM lesson_quiz_sessions WHERE user_id = ? AND lesson_id = ? AND quiz_type = ? LIMIT 1', [userId, req.params.lessonId, quizType]);
      const activeSnapshot = parseSnapshot(sessions[0]?.question_ids_json);
      const activeIds = activeSnapshot.question_ids;
      if (activeIds.length !== questionIds.length || activeIds.some((id, index) => id !== Number(questionIds[index]))) {
        return res.status(409).json({ error: msg(req, 'lesson.quizBadAnswers') });
      }
      const correct = gradeAnswers(questions, answers);
      const score = correct.filter(Boolean).length;
      const totalQuestions = questions.length;
      const passed = quizType !== 'post' || score >= Math.ceil(totalQuestions * 0.6);
      if (passed) {
        await db.execute(
          `INSERT INTO lesson_quiz_attempts (user_id, lesson_id, quiz_type, score, total_questions, answers_json)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, lesson_id, quiz_type) DO UPDATE SET
             score = EXCLUDED.score, total_questions = EXCLUDED.total_questions,
             answers_json = EXCLUDED.answers_json, completed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP`,
           [userId, req.params.lessonId, quizType, score, totalQuestions, JSON.stringify({ answers, ...activeSnapshot })]
        );
      }
      if (passed) await db.execute('DELETE FROM lesson_quiz_sessions WHERE user_id = ? AND lesson_id = ? AND quiz_type = ?', [userId, req.params.lessonId, quizType]);
      const newAchievements = passed ? await evaluateAchievements(userId) : [];
      res.json({ success: true, lesson_id: Number(req.params.lessonId), user_id: userId,
        quiz_type: quizType, score, total_questions: totalQuestions, passed,
        new_achievements: newAchievements });
    } catch (err) {
      console.error('Quiz grading failed:', err.code || err.name);
      res.status(500).json({ error: msg(req, 'lesson.quizSaveFailed') });
    }
  });
  router.get('/lessons/:lessonId/quiz-results/:userId', async (req, res) => {
    try {
      if (Number(req.params.userId) !== Number(req.player?.user_id)) return res.status(403).json({ error: msg(req, 'common.ownAccountOnly') });
      await ensureQuizSchema();
      const [rows] = await db.execute(
        `SELECT quiz_type, score, total_questions, answers_json, completed_at, updated_at
           FROM lesson_quiz_attempts WHERE lesson_id = ? AND user_id = ? ORDER BY quiz_type`,
        [req.params.lessonId, req.player.user_id]
      );
      const result = [];
      for (const row of rows) {
        let answers = {};
        try {
          const payload = typeof row.answers_json === 'string' ? JSON.parse(row.answers_json) : row.answers_json || {};
          answers = payload.answers && typeof payload.answers === 'object' ? payload.answers : payload;
        } catch {}
        const snapshot = parseSnapshot(row.answers_json);
        const questions = await quizReviewQuestions(req.params.lessonId, snapshot, answers);
        result.push({ quiz_type: row.quiz_type, score: Number(row.score || 0),
          question_ids: snapshot.question_ids, choices_by_question: snapshot.choices_by_question,
          total_questions: Number(row.total_questions || 0), answers, questions,
          completed_at: row.completed_at, updated_at: row.updated_at });
      }
      res.json(result);
    } catch (err) {
      console.error('Quiz results failed:', err.code || err.name);
      res.status(500).json({ error: msg(req, 'lesson.quizLoadFailed') });
    }
  });
  return router;
}

module.exports = { createLessonContentRouter };
