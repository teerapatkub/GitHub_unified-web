// English text for the lesson, quiz, placement, survey and mini-game content
// (one-language, spec section 7). Two jobs:
//
//   1. add the nullable `_en` columns next to the Thai ones;
//   2. fill them from the files in server/content-en/ (format: README.md there).
//
// Rows are matched by a stable key, never by a serial id, so the same files give
// the same result on a database whose ids differ. Only a column that is still
// NULL is written: an administrator's English, or an earlier run, is never
// overwritten. A file that does not exist is skipped, so the loader can ship
// before every translation does.
//
// Nothing the grader compares is touched: correct_answer, choice_text and the
// Thai columns stay as they are. English is display text only.
//
// This is not registered in applicationMigrations by itself. A migration runs
// once per database, so it is registered (Task 17) only after the translation
// files are complete; later additions need a new migration that calls this
// function again, which is safe because filled cells are skipped.
const fs = require('node:fs');
const path = require('node:path');

const COLUMNS = [
  ['lessons', 'content_en', 'TEXT'],
  ['lesson_slides', 'slide_title_en', 'VARCHAR(255)'],
  ['lesson_slides', 'slide_content_en', 'TEXT'],
  ['quiz_questions', 'question_text_en', 'TEXT'],
  ['question_choices', 'choice_text_en', 'VARCHAR(255)'],
  ['advanced_validation', 'question_text_en', 'TEXT'],
  ['advanced_validation_choices', 'choice_text_en', 'VARCHAR(500)'],
  ['survey_questions', 'title_en', 'TEXT'],
  ['survey_questions', 'description_en', 'TEXT'],
  ['survey_options', 'option_text_en', 'VARCHAR(100)'],
  ['survey_options', 'option_description_en', 'TEXT'],
  ['mini_game_dialogues', 'dialogue_text_en', 'TEXT'],
  ['mini_game_choices', 'choice_text_en', 'TEXT'],
  ['mini_game_locations', 'name_en', 'VARCHAR(100)'],
  ['mini_game_locations', 'description_en', 'TEXT'],
  ['mini_game_npcs', 'name_en', 'VARCHAR(100)'],
  ['mini_game_npcs', 'description_en', 'TEXT'],
];

const text = (value) => (typeof value === 'string' && value.trim() !== '' ? value : null);

const readJson = (dir, name) => {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`content-en/${name} is not valid JSON: ${error.message}`);
  }
};

// quiz ids of one lesson's quiz of one type, by the lesson's Thai title.
const QUIZ_IDS = `SELECT lq.quiz_id FROM lesson_quizzes lq
    JOIN lessons l ON l.lesson_id = lq.lesson_id
   WHERE l.title = ? AND lq.quiz_type = ?`;
const LESSON_IDS = 'SELECT lesson_id FROM lessons WHERE title = ?';

async function fillLesson(db, file) {
  const title = text(file.lesson_title_th);
  if (!title) return;

  const content = text(file.content);
  if (content) {
    await db.query('UPDATE lessons SET content_en = ? WHERE title = ? AND content_en IS NULL', [content, title]);
  }

  for (const slide of file.slides || []) {
    const order = Number(slide.order);
    if (!Number.isInteger(order)) continue;
    const slideTitle = text(slide.title);
    if (slideTitle) {
      await db.query(
        `UPDATE lesson_slides SET slide_title_en = ?
          WHERE slide_order = ? AND slide_title_en IS NULL AND lesson_id IN (${LESSON_IDS})`,
        [slideTitle, order, title],
      );
    }
    const slideContent = text(slide.content);
    if (slideContent) {
      await db.query(
        `UPDATE lesson_slides SET slide_content_en = ?
          WHERE slide_order = ? AND slide_content_en IS NULL AND lesson_id IN (${LESSON_IDS})`,
        [slideContent, order, title],
      );
    }
  }

  for (const question of file.questions || []) {
    const order = Number(question.order);
    const quizType = text(question.quiz_type);
    if (!Number.isInteger(order) || !quizType) continue;
    const questionText = text(question.text);
    if (questionText) {
      await db.query(
        `UPDATE quiz_questions SET question_text_en = ?
          WHERE question_order = ? AND question_text_en IS NULL AND quiz_id IN (${QUIZ_IDS})`,
        [questionText, order, title, quizType],
      );
    }
    for (const [thai, english] of Object.entries(question.choices || {})) {
      if (!text(english)) continue;
      await db.query(
        `UPDATE question_choices SET choice_text_en = ?
          WHERE choice_text = ? AND choice_text_en IS NULL
            AND question_id IN (SELECT question_id FROM quiz_questions
                                 WHERE question_order = ? AND quiz_id IN (${QUIZ_IDS}))`,
        [english, thai, order, title, quizType],
      );
    }
  }

  // dialogue_order restarts at 0 in every exercise, so (order, branch, phase)
  // alone names several rows; `exercise_order` ('1A', 'START', ...) tells them apart.
  for (const line of file.dialogues || []) {
    const order = Number(line.order);
    const english = text(line.text);
    if (!Number.isInteger(order) || !english) continue;
    const params = [english, order, line.branch_key || 'default', line.phase || 'pre_submit', title];
    // A story line (`story: true`) has no exercise behind it; any other line
    // belongs to one. The two kinds can share (exercise_order, order, branch,
    // phase) with different Thai text, so the kind is part of the key.
    let exercise = line.story === true ? 'AND exercise_id IS NULL' : 'AND exercise_id IS NOT NULL';
    if (line.exercise_order != null) {
      exercise += ' AND exercise_order = ?';
      params.push(String(line.exercise_order));
    }
    await db.query(
      `UPDATE mini_game_dialogues SET dialogue_text_en = ?
        WHERE dialogue_order = ? AND branch_key = ? AND dialogue_phase = ?
          AND dialogue_text_en IS NULL AND lesson_id IN (${LESSON_IDS}) ${exercise}`,
      params,
    );
    // Branch buttons of this dialogue, by `choice_order`. Same dialogue key.
    for (const choice of line.choices || []) {
      const choiceOrder = Number(choice.order);
      const choiceText = text(choice.text);
      if (!Number.isInteger(choiceOrder) || !choiceText) continue;
      await db.query(
        `UPDATE mini_game_choices SET choice_text_en = ?
          WHERE choice_order = ? AND choice_text_en IS NULL
            AND dialogue_id IN (SELECT dialogue_id FROM mini_game_dialogues
                                 WHERE dialogue_order = ? AND branch_key = ? AND dialogue_phase = ?
                                   AND lesson_id IN (${LESSON_IDS}) ${exercise})`,
        [choiceText, choiceOrder, ...params.slice(1)],
      );
    }
  }
}

async function fillPlacement(db, file) {
  for (const question of file.questions || []) {
    const thai = text(question.question_text_th);
    if (!thai) continue;
    const english = text(question.text);
    if (english) {
      await db.query(
        'UPDATE advanced_validation SET question_text_en = ? WHERE question_text = ? AND question_text_en IS NULL',
        [english, thai],
      );
    }
    for (const [thaiChoice, englishChoice] of Object.entries(question.choices || {})) {
      if (!text(englishChoice)) continue;
      await db.query(
        `UPDATE advanced_validation_choices SET choice_text_en = ?
          WHERE choice_text = ? AND choice_text_en IS NULL
            AND question_id IN (SELECT id FROM advanced_validation WHERE question_text = ?)`,
        [englishChoice, thaiChoice, thai],
      );
    }
  }
}

async function fillSurvey(db, file) {
  for (const question of file.questions || []) {
    const key = text(question.question_key);
    if (!key) continue;
    if (text(question.title)) {
      await db.query(
        'UPDATE survey_questions SET title_en = ? WHERE question_key = ? AND title_en IS NULL',
        [question.title, key],
      );
    }
    if (text(question.description)) {
      await db.query(
        'UPDATE survey_questions SET description_en = ? WHERE question_key = ? AND description_en IS NULL',
        [question.description, key],
      );
    }
    for (const option of question.options || []) {
      const optionKey = text(option.option_key);
      if (!optionKey) continue;
      for (const [column, value] of [
        ['option_text_en', option.option_text],
        ['option_description_en', option.option_description],
      ]) {
        if (!text(value)) continue;
        // `column` comes from the two literals above.
        await db.query(
          `UPDATE survey_options SET ${column} = ?
            WHERE option_key = ? AND ${column} IS NULL
              AND question_id IN (SELECT id FROM survey_questions WHERE question_key = ?)`,
          [value, optionKey, key],
        );
      }
    }
  }
}

async function fillWorld(db, file) {
  for (const [list, table, keyColumn, keyName] of [
    [file.locations, 'mini_game_locations', 'location_key', 'location_key'],
    [file.npcs, 'mini_game_npcs', 'npc_key', 'npc_key'],
  ]) {
    for (const row of list || []) {
      const key = text(row[keyName]);
      if (!key) continue;
      for (const column of ['name', 'description']) {
        if (!text(row[column])) continue;
        // table, key column and `column` are the literals above.
        await db.query(
          `UPDATE ${table} SET ${column}_en = ? WHERE ${keyColumn} = ? AND ${column}_en IS NULL`,
          [row[column], key],
        );
      }
    }
  }
}

async function migrateContentEn(db, dir = path.join(__dirname, 'content-en')) {
  // Table and column names come from the constant list above, never from input.
  for (const [table, column, type] of COLUMNS) {
    await db.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type}`);
  }
  if (!fs.existsSync(dir)) return;

  const lessonFiles = fs.readdirSync(dir).filter((name) => /^lesson-\d+-\d+\.json$/.test(name)).sort();
  for (const name of lessonFiles) await fillLesson(db, readJson(dir, name));

  const placement = readJson(dir, 'placement.json');
  if (placement) await fillPlacement(db, placement);
  const survey = readJson(dir, 'survey.json');
  if (survey) await fillSurvey(db, survey);
  const world = readJson(dir, 'mini-game-world.json');
  if (world) await fillWorld(db, world);
}

module.exports = { migrateContentEn, COLUMNS };
