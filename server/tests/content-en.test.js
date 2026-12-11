// English content columns, the loader that fills them, and the API fields that
// carry them (one-language, Task 16). The real server is booted on a disposable
// database, so what the routes send is what a browser would get. The loader is
// run directly (it is registered as a startup migration only after every
// translation file exists), against the small files in fixtures/content-en/.
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');
const { migrateContentEn, COLUMNS } = require('../migrate-content-en');
const { PROMOTION_STAGES, publicExam } = require('../promotionExamRoutes');
const { enSelect } = require('../contentEnColumns');

const FIXTURES = path.join(__dirname, 'fixtures', 'content-en');
const STORY_FIXTURES = path.join(__dirname, 'fixtures', 'content-en-story');
const NO_FILES = path.join(__dirname, 'fixtures', 'content-en-none');
const LESSON_1 = 'ทำความรู้จักและโครงสร้างการเขียนโปรแกรมภาษาไพธอน';
const SYNTHETIC = 'บทสังเคราะห์สำหรับการทดสอบ';

// The `?` placeholders the app's own database layer takes, over a plain pool.
const compat = (pool) => {
  const run = async (sql, params = []) => {
    let n = 0;
    const result = await pool.query(sql.replace(/\?/g, () => `$${++n}`), params);
    return [result.rows];
  };
  return { query: run, execute: run };
};

test('English content: columns, loader and API', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_contenten');
  const server = await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '', CONTENT_EN_PROBE_TTL_MS: '0' } });
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const db = compat(pool);
  const get = (route, lang = 'en') => server.call(route, { method: 'GET', lang });
  const one = async (sql, params) => (await pool.query(sql, params)).rows[0];

  const correctAnswers = async () => (await pool.query(
    `SELECT q.question_id, q.correct_answer FROM lesson_quizzes lq
       JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
      WHERE lq.lesson_id = 1 AND lq.quiz_type = 'post' ORDER BY q.question_order, q.question_id`)).rows;
  const answersBefore = await correctAnswers();
  assert.ok(answersBefore.length > 0);

  // Registered as startup migration 202611240003, so a freshly seeded database is
  // English the moment the server has booted. Sampled by what a learner meets first.
  await t.test('a fresh boot has English in the sampled rows', async () => {
    const thai = /[฀-๿]/;
    const samples = {
      'slide 1 of lesson 1': await one(
        'SELECT slide_title_en AS v FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 1'),
      'slide body of lesson 1': await one(
        'SELECT slide_content_en AS v FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 1'),
      'a quiz choice': await one(
        `SELECT c.choice_text_en AS v FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
           JOIN question_choices c ON c.question_id = q.question_id
          WHERE lq.lesson_id = 1 AND lq.quiz_type = 'post' AND c.choice_text_en IS NOT NULL
          ORDER BY q.question_order, c.choice_id LIMIT 1`),
      'a survey option': await one(
        'SELECT option_text_en AS v FROM survey_options WHERE option_text_en IS NOT NULL ORDER BY 1 LIMIT 1'),
      'a placement choice': await one(
        'SELECT choice_text_en AS v FROM advanced_validation_choices WHERE choice_text_en IS NOT NULL ORDER BY 1 LIMIT 1'),
      'a mini-game dialogue line': await one(
        'SELECT dialogue_text_en AS v FROM mini_game_dialogues WHERE lesson_id = 1 AND dialogue_text_en IS NOT NULL ORDER BY dialogue_id LIMIT 1'),
    };
    for (const [what, row] of Object.entries(samples)) {
      assert.ok(row && row.v && row.v.trim(), `${what} has English after boot`);
      assert.doesNotMatch(row.v, thai, `${what} is English, not Thai`);
    }
    // Every seeded slide and survey question of lesson 1 has its English too.
    assert.equal((await one('SELECT count(*)::int AS n FROM lesson_slides WHERE lesson_id = 1 AND slide_title_en IS NULL')).n, 0);
    assert.equal((await one('SELECT count(*)::int AS n FROM survey_questions WHERE question_key IS NOT NULL AND title_en IS NULL')).n, 0);
    // The answer key is the one the seed shipped with.
    assert.deepEqual(await correctAnswers(), answersBefore);
  });

  // The tests below exercise the loader against small fixtures, so they start
  // from the state of a database that has not been migrated: no _en columns.
  for (const [table, column] of COLUMNS) {
    await pool.query(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }

  await t.test('routes still answer on a database without the _en columns', async () => {
    const lesson = await get('/api/lessons/1');
    assert.equal(lesson.status, 200);
    assert.equal(lesson.body.content_en, undefined);
    const slides = await get('/api/lessons/1/slides');
    assert.equal(slides.status, 200);
    assert.ok(slides.body.length > 0);
    assert.equal(slides.body[0].slide_title_en, undefined);
    const quizzes = await get('/api/lessons/1/quizzes');
    assert.equal(quizzes.status, 200);
    assert.equal(quizzes.body[0].questions[0].question_text_en, undefined);
    const survey = await get('/api/survey');
    assert.equal(survey.status, 200);
    assert.ok(survey.body.length > 0);
    assert.equal((await get('/api/advanced-validation')).status, 200);
    assert.equal((await get('/api/mini-game/modules/1')).status, 200);
  });

  await t.test('a loader pointed at no files only adds the columns', async () => {
    await migrateContentEn(db, NO_FILES);
    const { rows } = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_name = 'lessons' AND column_name = 'content_en'");
    assert.equal(rows.length, 1);
    assert.equal((await one('SELECT count(*)::int AS n FROM lesson_slides WHERE slide_title_en IS NOT NULL')).n, 0);
  });

  await t.test('fills only empty English', async () => {
    await pool.query("UPDATE lesson_slides SET slide_title_en = 'Admin wrote this' WHERE lesson_id = 1 AND slide_order = 2");
    await migrateContentEn(db, FIXTURES);
    const slide1 = await one('SELECT slide_title_en, slide_content_en FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 1');
    assert.equal(slide1.slide_title_en, 'Fixture slide one');
    assert.equal(slide1.slide_content_en, 'Fixture slide one body');
    const slide2 = await one('SELECT slide_title_en, slide_content_en FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 2');
    assert.equal(slide2.slide_title_en, 'Admin wrote this', 'an existing English value is never overwritten');
    assert.equal(slide2.slide_content_en, 'Fixture slide two body', 'the empty column beside it is still filled');
    // Running it again changes nothing.
    await pool.query("UPDATE lesson_slides SET slide_content_en = 'Edited later' WHERE lesson_id = 1 AND slide_order = 1");
    await migrateContentEn(db, FIXTURES);
    assert.equal((await one('SELECT slide_content_en FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 1')).slide_content_en, 'Edited later');
    // Thai is untouched.
    assert.match((await one('SELECT slide_title FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 1')).slide_title, /[฀-๿]/);
  });

  await t.test('matches by Thai title and order, not serial id', async () => {
    // A lesson whose ids no seed row shares, found only by its Thai title.
    await pool.query("INSERT INTO lessons (lesson_id, title, order_index) VALUES (9001, $1, 99)", [SYNTHETIC]);
    await pool.query("INSERT INTO lesson_slides (slide_id, lesson_id, slide_order, slide_title, slide_content, slide_type) VALUES (70001, 9001, 1, 'ไทย', 'ไทย', 'text')");
    await pool.query("INSERT INTO lesson_quizzes (quiz_id, lesson_id, quiz_type) VALUES (8001, 9001, 'pre')");
    await pool.query("INSERT INTO quiz_questions (question_id, quiz_id, question_order, question_text, question_type, correct_answer) VALUES (8101, 8001, 1, 'ไทย', 'choice', 'ตัวเลือกสังเคราะห์')");
    await pool.query("INSERT INTO question_choices (choice_id, question_id, choice_text) VALUES (8201, 8101, 'ตัวเลือกสังเคราะห์')");
    await migrateContentEn(db, FIXTURES);
    assert.equal((await one('SELECT content_en FROM lessons WHERE lesson_id = 9001')).content_en, 'Synthetic lesson content');
    assert.equal((await one('SELECT slide_title_en FROM lesson_slides WHERE slide_id = 70001')).slide_title_en, 'Synthetic slide');
    assert.equal((await one('SELECT question_text_en FROM quiz_questions WHERE question_id = 8101')).question_text_en, 'Synthetic question');
    assert.equal((await one('SELECT choice_text_en FROM question_choices WHERE choice_id = 8201')).choice_text_en, 'Synthetic choice');
    // Same slide order in lesson 1 did not receive the synthetic text.
    assert.equal((await one('SELECT slide_title_en FROM lesson_slides WHERE lesson_id = 1 AND slide_order = 1')).slide_title_en, 'Fixture slide one');
  });

  // Since the random quiz (migrate-randomized-lesson-quiz.js) a lesson has one
  // question bank: the old pre-test follows the post-test, so lesson 1's
  // print() question is post question 6. A choice is matched by its question's
  // order, so the same Thai text under another question gets nothing.
  await t.test('question order keeps a choice to its own question', async () => {
    const own = await one(
      `SELECT c.choice_text_en FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
         JOIN question_choices c ON c.question_id = q.question_id
        WHERE lq.lesson_id = 1 AND q.question_order = 6 AND c.choice_text = 'print()'`);
    assert.equal(own.choice_text_en, 'Fixture print choice');
    // "Bill Gates" is listed under question 6 in the fixture but is a choice of
    // question 1, so it is not written.
    const elsewhere = await one(
      `SELECT count(*)::int AS n FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
         JOIN question_choices c ON c.question_id = q.question_id
        WHERE lq.lesson_id = 1 AND q.question_order <> 6
          AND c.choice_text_en IN ('Fixture print choice', 'Fixture Gates')`);
    assert.equal(elsewhere.n, 0);
  });

  await t.test('dialogues are told apart by exercise, branch and phase', async () => {
    const start = await one("SELECT dialogue_text_en FROM mini_game_dialogues WHERE lesson_id = 1 AND exercise_order = 'START' AND dialogue_order = 0 AND branch_key = 'default'");
    assert.equal(start.dialogue_text_en, 'Fixture start line zero');
    const oneA = await one("SELECT dialogue_text_en FROM mini_game_dialogues WHERE lesson_id = 1 AND exercise_order = '1A' AND dialogue_order = 0 AND branch_key = 'default'");
    assert.equal(oneA.dialogue_text_en, 'Fixture 1A line zero');
  });

  await t.test('mini-game branch buttons get English by dialogue key and choice order', async () => {
    const d = await one("SELECT dialogue_id FROM mini_game_dialogues WHERE lesson_id = 1 AND exercise_order = 'START' AND dialogue_order = 0 AND branch_key = 'default'");
    const other = await one("SELECT dialogue_id FROM mini_game_dialogues WHERE lesson_id = 1 AND exercise_order = '1A' AND dialogue_order = 0 AND branch_key = 'default'");
    await pool.query("INSERT INTO mini_game_choices (choice_id, dialogue_id, choice_text, choice_order) VALUES (95001, $1, 'ตัวเลือกหนึ่ง', 1), (95002, $1, 'ตัวเลือกสอง', 2), (95003, $2, 'ตัวเลือกอื่น', 1)", [d.dialogue_id, other.dialogue_id]);
    await migrateContentEn(db, FIXTURES);
    const rows = (await pool.query('SELECT choice_id, choice_text, choice_text_en FROM mini_game_choices WHERE choice_id IN (95001, 95002, 95003) ORDER BY choice_id')).rows;
    assert.deepEqual(rows.map((r) => r.choice_text_en), ['Fixture choice one', null, 'Fixture other exercise choice']);
    assert.equal(rows[0].choice_text, 'ตัวเลือกหนึ่ง');
    await new Promise((resolve) => setTimeout(resolve, 2100)); // module cache
    const mini = await get('/api/mini-game/modules/1');
    const served = mini.body.subtopics.flatMap((s) => s.dialogue_choices).find((c) => c.choice_id === 95001);
    assert.equal(served.choice_text_en, 'Fixture choice one');
    assert.equal(served.choice_text, 'ตัวเลือกหนึ่ง');
  });

  await t.test('a story line and an exercise line with the same key each get their own English', async () => {
    const lineOf = (isStory) => one(
      `SELECT dialogue_id, dialogue_text, dialogue_text_en FROM mini_game_dialogues
        WHERE lesson_id = 2 AND exercise_order = '1' AND dialogue_order = 0 AND branch_key = 'default'
          AND dialogue_phase = 'pre_submit' AND exercise_id IS ${isStory ? '' : 'NOT '}NULL`);
    const story = await lineOf(true);
    const exercise = await lineOf(false);
    assert.notEqual(story.dialogue_text, exercise.dialogue_text, 'seed has two different Thai lines under one key');
    assert.equal(story.dialogue_text_en, null);
    assert.equal(exercise.dialogue_text_en, null);
    await pool.query("INSERT INTO mini_game_choices (choice_id, dialogue_id, choice_text, choice_order) VALUES (95011, $1, 'ต่อไป', 1), (95012, $2, 'ต่อไป', 1)", [story.dialogue_id, exercise.dialogue_id]);

    await migrateContentEn(db, STORY_FIXTURES);
    assert.equal((await lineOf(true)).dialogue_text_en, 'Story line one zero');
    assert.equal((await lineOf(false)).dialogue_text_en, 'Exercise line one zero');
    // Thai untouched, and a second run with other English overwrites nothing.
    assert.equal((await lineOf(true)).dialogue_text, story.dialogue_text);
    assert.equal((await lineOf(false)).dialogue_text, exercise.dialogue_text);
    await migrateContentEn(db, path.join(STORY_FIXTURES, 'second'));
    assert.equal((await lineOf(true)).dialogue_text_en, 'Story line one zero');
    assert.equal((await lineOf(false)).dialogue_text_en, 'Exercise line one zero');
  });

  await t.test('branch buttons follow the story / exercise kind of their dialogue', async () => {
    // 95011 hangs off the story line, 95012 off the exercise line.
    await migrateContentEn(db, path.join(STORY_FIXTURES, 'buttons'));
    const rows = (await pool.query('SELECT choice_id, choice_text_en FROM mini_game_choices WHERE choice_id IN (95011, 95012) ORDER BY choice_id')).rows;
    assert.deepEqual(rows.map((r) => r.choice_text_en), ['Story button', 'Exercise button']);
  });

  await t.test('api returns _en fields and the Thai ones unchanged', async () => {
    const lesson = await get('/api/lessons/1');
    assert.equal(lesson.body.content_en, 'Fixture lesson content');
    assert.equal(lesson.body.title, LESSON_1);

    const slides = await get('/api/lessons/1/slides');
    assert.equal(slides.body[0].slide_title_en, 'Fixture slide one');
    assert.equal(slides.body[0].title_en, 'Fixture slide one', 'the aliased title carries it too');
    assert.equal(slides.body[0].slide_content_en, 'Edited later');
    assert.match(slides.body[0].title, /[฀-๿]/);
    assert.match(slides.body[0].slide_content, /Python/);

    // Questions are drawn at random, five of the ten, so draw until the
    // print() question (post 6) comes up.
    let printQuestion;
    let quizBody;
    for (let draw = 0; draw < 40 && !printQuestion; draw++) {
      quizBody = (await get('/api/lessons/1/quizzes')).body;
      printQuestion = quizBody.flatMap((q) => q.questions).find((q) => q.question_text_en === 'Fixture print question');
    }
    assert.ok(printQuestion, 'the print() question was drawn');
    assert.match(printQuestion.question_text, /[฀-๿]/);
    const printChoice = printQuestion.choices.find((c) => c.choice_text === 'print()');
    assert.equal(printChoice.choice_text_en, 'Fixture print choice');
    assert.ok(printQuestion.choices.every((c) => typeof c.choice_text === 'string' && c.choice_text.length > 0));
    assert.doesNotMatch(JSON.stringify(quizBody), /correct_answer/);

    const survey = await get('/api/survey');
    const goal = survey.body.find((q) => q.key === 'goal');
    assert.equal(goal.title_en, 'Fixture survey title');
    assert.equal(goal.description_en, 'Fixture survey description');
    assert.match(goal.title, /[฀-๿]/);
    const web = goal.options.find((o) => o.option_key === 'web');
    assert.equal(web.option_text_en, 'Fixture web');
    assert.equal(web.option_description_en, 'Fixture web description');
    assert.match(web.label, /[฀-๿]/);

    // The module response is cached for two seconds; the first test above
    // read it before the English existed.
    await new Promise((resolve) => setTimeout(resolve, 2100));
    const mini = await get('/api/mini-game/modules/1');
    const lines = mini.body.subtopics.flatMap((s) => s.dialogues);
    const startLine = lines.find((d) => d.dialogue_text_en === 'Fixture start line zero');
    assert.ok(startLine, 'a dialogue carries dialogue_text_en');
    assert.match(startLine.dialogue_text, /[฀-๿]/);
    assert.equal(startLine.location_name_en, 'Fixture classroom');
    assert.equal(startLine.location_description_en, 'Fixture classroom description');
    assert.equal(startLine.npc_name_en, 'Fixture Lumi');
    assert.equal(startLine.npc_description_en, 'Fixture Lumi description');
    assert.equal(startLine.location_name, 'ห้องเรียน');
  });

  await t.test('placement sends choice objects and keeps the Thai text as the answer', async () => {
    const placement = await get('/api/advanced-validation');
    assert.equal(placement.status, 200);
    const question = placement.body.find((q) => q.id === 1);
    assert.equal(question.question_text_en, 'Fixture placement question');
    assert.deepEqual(Object.keys(question).sort(), ['choices', 'id', 'question_text', 'question_text_en']);
    for (const choice of question.choices) {
      assert.deepEqual(Object.keys(choice).sort(), ['choice_text', 'choice_text_en']);
    }
    assert.equal(question.choices.find((c) => c.choice_text === '3').choice_text_en, 'Fixture three');
    assert.doesNotMatch(JSON.stringify(placement.body), /correct_answer/);
  });

  await t.test('english-quiz-grades: Thai choice_text from English mode scores in full', async () => {
    const shown = await get('/api/lessons/1/quizzes', 'en');
    const post = shown.body.find((q) => q.quiz_type === 'post');
    const answerOf = new Map((await correctAnswers()).map((a) => [Number(a.question_id), a.correct_answer]));
    assert.equal(post.questions.length, Math.min(5, answerOf.size));
    // Every correct answer is the Thai `choice_text` of one of the displayed choices.
    for (const question of post.questions) {
      const right = answerOf.get(Number(question.question_id));
      if (question.question_type === 'choice') assert.ok(question.choices.some((c) => c.choice_text === right));
    }
    const body = {
      quiz_type: 'post',
      question_ids: post.question_ids,
      answers: Object.fromEntries(post.question_ids.map((id, i) => [i, answerOf.get(Number(id))])),
    };
    const graded = await server.call('/api/lessons/1/quiz-results', { method: 'POST', body, lang: 'en' });
    assert.equal(graded.status, 200, JSON.stringify(graded.body));
    assert.equal(graded.body.score, post.questions.length);
    assert.equal(graded.body.total_questions, post.questions.length);
    assert.equal(graded.body.passed, true);
    // The loader left the answer key exactly as it was.
    assert.deepEqual(await correctAnswers(), answersBefore);
  });

  await t.test('promotion exam carries prompt_en and aligned choices_en, grading key unchanged', async () => {
    for (const [stage, { questions }] of Object.entries(PROMOTION_STAGES)) {
      const exam = publicExam(stage);
      assert.ok(exam.title_en);
      assert.equal(exam.questions.length, questions.length);
      exam.questions.forEach((q, i) => {
        assert.ok(q.prompt_en && !/[฀-๿]/.test(q.prompt_en), `${stage} #${i + 1} prompt_en`);
        assert.equal(q.choices_en.length, q.choices.length, `${stage} #${i + 1} choices_en aligned`);
        assert.ok(q.choices_en.every((c) => c && !/[฀-๿]/.test(c)), `${stage} #${i + 1} English choices`);
        assert.equal(q.prompt, questions[i].prompt);
        assert.deepEqual(q.choices, questions[i].choices);
      });
      assert.doesNotMatch(JSON.stringify(exam), /"answer"/);
    }
    const served = await get('/api/learning/promotion-exam?userId=' + server.userId);
    assert.equal(served.status, 200);
    assert.ok(served.body.exam.questions[0].prompt_en);
    assert.equal(served.body.exam.questions[0].choices_en.length, served.body.exam.questions[0].choices.length);
  });
});

// A database that has not been migrated is probed once a minute, not once per request.
test('a missing _en column is probed once within the TTL', async () => {
  let probes = 0;
  const db = { execute: async () => { probes += 1; return [[{ column_name: 'title' }]]; } };
  assert.equal(await enSelect(db, 'ttl_table', ['content_en']), '');
  assert.equal(await enSelect(db, 'ttl_table', ['content_en']), '');
  assert.equal(probes, 1);
  await enSelect(db, 'ttl_other', ['content_en']); // another table is probed on its own
  assert.equal(probes, 2);
  // A column that exists is never probed again.
  const migrated = { execute: async () => { probes += 1; return [[{ column_name: 'content_en' }]]; } };
  assert.equal(await enSelect(migrated, 't', ['content_en'], 'x'), ', x.content_en');
  const before = probes;
  await enSelect(migrated, 't', ['content_en']);
  assert.equal(probes, before);
});
