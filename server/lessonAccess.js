// Which lessons a learner may open, decided on the server.
//
// The learning page has always locked lessons, but only on screen: typing
// /exercise/24 opened the last chapter's exercises for a level-1 learner, and
// the server graded and paid for them (docs/bug-reports/2026-11-29-bug-hunt.md,
// M3). The rule lives here now, and both the page (through /api/course-content)
// and every exercise endpoint read it from the same place.
//
// The rule, as LearningPage.jsx has always drawn it:
//   - passing the signup placement test (users.lessons_unlocked) opens everything;
//   - otherwise a lesson is closed below its chapter's or its own required level;
//   - and inside a chapter, a lesson opens once the one before it `opens_next`
//     (post-test passed, or its exercises done when it has no post-test -
//     lessonProgress.js). The first lesson of a chapter needs only the level.
const { evaluateLesson } = require('./lessonProgress');
const { msg } = require('./i18n/messages');

/**
 * Every chapter and lesson with this learner's progress, in course order.
 * Four reads, sent together (the database is a round trip away).
 */
async function loadCourse(db, userId) {
  const learner = Number(userId) || 0;
  const [[modules], [lessons], [quizAttempts], [quizKindRows], [learnerRows]] = await Promise.all([
    db.execute('SELECT module_id, title, title_en, order_index, required_level FROM modules ORDER BY order_index, module_id'),
    // COUNT(DISTINCT ...) on both sides, not COUNT(*): the join fans out one
    // row per submission, so a learner who submits the same exercise twice
    // would otherwise be shown "ภาคปฏิบัติ 2/9" for a lesson that has five.
    db.execute(`
      SELECT
        l.lesson_id,
        l.module_id,
        l.title,
        l.title_en,
        l.order_index,
        l.required_level,
        COUNT(DISTINCT e.exercise_id) as total_count,
        COUNT(DISTINCT CASE WHEN es.is_passed = 1 THEN es.exercise_id END) as completed_count,
        COUNT(DISTINCT es.exercise_id) as attempted_count
      FROM lessons l
      LEFT JOIN exercises e ON l.lesson_id = e.lesson_id
      LEFT JOIN exercise_submissions es ON e.exercise_id = es.exercise_id AND es.user_id = ?
      GROUP BY l.lesson_id, l.module_id, l.title, l.title_en, l.order_index, l.required_level
      ORDER BY l.order_index, l.lesson_id
    `, [learner]),
    db.execute('SELECT lesson_id, quiz_type, score, total_questions FROM lesson_quiz_attempts WHERE user_id = ?', [learner]),
    db.execute('SELECT lesson_id, quiz_type FROM lesson_quizzes'),
    db.execute('SELECT lessons_unlocked FROM users WHERE user_id = ? LIMIT 1', [learner]),
  ]);
  const placementUnlocked = Number(learnerRows?.[0]?.lessons_unlocked || 0) === 1;

  const attemptByLesson = new Map();
  for (const a of quizAttempts) {
    const key = Number(a.lesson_id);
    if (!attemptByLesson.has(key)) attemptByLesson.set(key, {});
    attemptByLesson.get(key)[String(a.quiz_type).toLowerCase()] = a;
  }
  const quizKinds = new Map();
  for (const row of quizKindRows) {
    const key = Number(row.lesson_id);
    if (!quizKinds.has(key)) quizKinds.set(key, new Set());
    // Each lesson's quiz rows hold one shared question bank. Learners receive
    // independent randomized pre and post draws from that bank.
    quizKinds.get(key).add('pre');
    quizKinds.get(key).add('post');
  }

  const lessonRows = Array.isArray(lessons) ? lessons : [];
  return {
    placementUnlocked,
    modules: (Array.isArray(modules) ? modules : []).map((module) => ({
      ...module,
      lessons: lessonRows
        .filter((lesson) => lesson.module_id === module.module_id)
        .map((lesson) => {
          const id = Number(lesson.lesson_id);
          const attempts = attemptByLesson.get(id) || {};
          const kinds = quizKinds.get(id) || new Set();
          return {
            ...lesson,
            kinds,
            progress: evaluateLesson({
              pre: attempts.pre || null,
              post: attempts.post || null,
              hasPreQuiz: kinds.has('pre'),
              hasPostQuiz: kinds.has('post'),
              exercisesTotal: Number(lesson.total_count || 0),
              exercisesPassed: Number(lesson.completed_count || 0),
              exercisesAttempted: Number(lesson.attempted_count || 0),
            }),
          };
        }),
    })),
  };
}

/**
 * Why `lessonId` is closed to a learner at `level`, or null when it is open.
 * { reason: 'level', requiredLevel } or { reason: 'previous', previousLessonId }.
 * A lesson the course does not contain is null: there is nothing to lock, and
 * the caller's own "not found" answers it.
 */
function lessonLock(course, lessonId, level) {
  if (course.placementUnlocked) return null;
  const id = Number(lessonId);
  const myLevel = Number(level) || 0;
  for (const module of course.modules) {
    const index = module.lessons.findIndex((lesson) => Number(lesson.lesson_id) === id);
    if (index < 0) continue;
    const lesson = module.lessons[index];
    const requiredLevel = Math.max(Number(module.required_level || 0), Number(lesson.required_level || 0));
    if (myLevel < requiredLevel) return { reason: 'level', requiredLevel };
    const previous = index > 0 ? module.lessons[index - 1] : null;
    if (previous && !previous.progress.opensNext) {
      return { reason: 'previous', previousLessonId: Number(previous.lesson_id) };
    }
    return null;
  }
  return null;
}

/** lessonLock for one learner, reading the course. Admins are never locked out. */
async function lessonLockFor(db, { player, lessonId }) {
  if (player?.role === 'admin') return null;
  const course = await loadCourse(db, player?.user_id);
  return lessonLock(course, lessonId, player?.level);
}

/**
 * Answers 403 `lesson_locked` and returns true when `lessonId` is closed to
 * the learner making `req`; returns false (and answers nothing) when it is open.
 * Every endpoint that shows or pays for a lesson's content calls this first:
 * the exercises, the lesson page and its quizzes, and the mini-game.
 */
async function refuseLockedLesson(db, req, res, lessonId) {
  const lock = await lessonLockFor(db, { player: req.player, lessonId });
  if (!lock) return false;
  const message = lock.reason === 'level'
    ? msg(req, 'lesson.lockedLevel', { n: lock.requiredLevel })
    : msg(req, 'lesson.lockedPrevious');
  res.status(403).json({ error: message, code: 'lesson_locked', ...lock });
  return true;
}

module.exports = { loadCourse, lessonLock, lessonLockFor, refuseLockedLesson };
