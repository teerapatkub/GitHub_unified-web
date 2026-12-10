async function migrateTwoStageRandomQuiz(db) {
  const [attempts] = await db.query('SELECT attempt_id, lesson_id, quiz_type, answers_json FROM lesson_quiz_attempts ORDER BY attempt_id');
  for (const attempt of attempts) {
    let payload;
    try { payload = typeof attempt.answers_json === 'string' ? JSON.parse(attempt.answers_json) : attempt.answers_json; } catch { continue; }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Array.isArray(payload.question_ids)) continue;
    const firstOrder = attempt.quiz_type === 'pre' ? 6 : attempt.quiz_type === 'post' ? 1 : null;
    if (firstOrder == null) continue;
    const [questions] = await db.query(`SELECT q.question_id FROM quiz_questions q
      JOIN lesson_quizzes lq ON lq.quiz_id = q.quiz_id
      WHERE lq.lesson_id = ? AND q.question_order BETWEEN ? AND ? ORDER BY q.question_order, q.question_id`,
      [attempt.lesson_id, firstOrder, firstOrder + 4]);
    if (questions.length !== 5) continue;
    const answers = payload.answers && typeof payload.answers === 'object' ? payload.answers : payload;
    await db.query('UPDATE lesson_quiz_attempts SET answers_json = ? WHERE attempt_id = ?',
      [JSON.stringify({ answers, question_ids: questions.map(row => Number(row.question_id)) }), attempt.attempt_id]);
  }
  await db.query('ALTER TABLE lesson_quiz_sessions ADD COLUMN IF NOT EXISTS quiz_type varchar(10) NOT NULL DEFAULT \'post\'');
  await db.query('ALTER TABLE lesson_quiz_sessions DROP CONSTRAINT IF EXISTS lesson_quiz_sessions_pkey');
  await db.query('ALTER TABLE lesson_quiz_sessions ADD PRIMARY KEY (user_id, lesson_id, quiz_type)');
}

module.exports = { migrateTwoStageRandomQuiz };
