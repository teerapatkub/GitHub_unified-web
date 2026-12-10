// Combine legacy pre/post question sets into one lesson question bank. Keep
// attempts intact so existing scores remain available for historical reports.
async function migrateRandomizedLessonQuiz(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS lesson_quiz_sessions (
    user_id integer NOT NULL,
    lesson_id integer NOT NULL,
    question_ids_json text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, lesson_id)
  )`);
  const [lessons] = await db.query('SELECT lesson_id FROM lesson_quizzes GROUP BY lesson_id ORDER BY lesson_id');
  for (const { lesson_id: lessonId } of lessons) {
    const [postRows] = await db.query("SELECT quiz_id FROM lesson_quizzes WHERE lesson_id = ? AND quiz_type = 'post' ORDER BY quiz_id LIMIT 1", [lessonId]);
    const [preRows] = await db.query("SELECT quiz_id FROM lesson_quizzes WHERE lesson_id = ? AND quiz_type = 'pre' ORDER BY quiz_id", [lessonId]);
    let targetQuizId = postRows[0]?.quiz_id;
    if (!targetQuizId && preRows.length) {
      await db.query("UPDATE lesson_quizzes SET quiz_type = 'post' WHERE quiz_id = ?", [preRows[0].quiz_id]);
      targetQuizId = preRows[0].quiz_id;
      preRows.shift();
    }
    if (!targetQuizId) continue;
    const [maxRows] = await db.query('SELECT COALESCE(MAX(question_order), 0) AS max_order FROM quiz_questions WHERE quiz_id = ?', [targetQuizId]);
    let order = Number(maxRows[0]?.max_order || 0);
    for (const row of preRows) {
      const [questions] = await db.query('SELECT question_id FROM quiz_questions WHERE quiz_id = ? ORDER BY question_order, question_id', [row.quiz_id]);
      for (const question of questions) await db.query('UPDATE quiz_questions SET quiz_id = ?, question_order = ? WHERE question_id = ?', [targetQuizId, ++order, question.question_id]);
      await db.query('DELETE FROM lesson_quizzes WHERE quiz_id = ?', [row.quiz_id]);
    }
    await db.query("DELETE FROM lesson_quizzes WHERE lesson_id = ? AND quiz_type = 'pre'", [lessonId]);
  }
}

module.exports = { migrateRandomizedLessonQuiz };
