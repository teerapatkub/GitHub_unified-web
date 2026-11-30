const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createPlacementRouter, passScoreFor, BASIC_PLACEMENT } = require('../placementRoutes');

// Same rows db.js seeds: option 12 starts at level 1, 13 opens the short test
// (level 5), 14 the full one (level 10).
const OPTIONS = { 12: [1, 'none'], 13: [5, 'some'], 14: [10, 'python'], 1: [null, 'web'] };
const QUESTIONS = [
  { id: 1, question_text: 'len([1, 2, 3])?', correct_answer: '3', choices: ['2', '3', '4'] },
  { id: 2, question_text: 'empty dict?', correct_answer: '{}', choices: ['[]', '{}', '()'] },
  { id: 3, question_text: '"Hello"[1]?', correct_answer: 'e', choices: ['H', 'e', 'l'] },
];

const startApp = async (t, { level = 0, playerId = 42 } = {}) => {
  const state = { level, updates: [] };
  const db = {
    execute: async (sql, args = []) => {
      if (sql.startsWith('SELECT user_id, username, level, xp, virtual_currency FROM users')) {
        return [[{ user_id: args[0], username: 'newbie', level: state.level, xp: 0, virtual_currency: 0 }]];
      }
      if (sql.startsWith('UPDATE users SET level = ?, lessons_unlocked = ? WHERE user_id = ? AND level = ?')) {
        state.updates.push(args);
        if (Number(args[2]) !== playerId || Number(args[3]) !== state.level) return [{ affectedRows: 0 }];
        state.level = args[0];
        state.lessonsUnlocked = args[1];
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('SELECT o.level_value, o.option_key FROM survey_options o')) {
        const row = OPTIONS[args[0]];
        return [row ? [{ level_value: row[0], option_key: row[1] }] : []];
      }
      if (sql.startsWith('SELECT id, question_text FROM advanced_validation')) {
        return [QUESTIONS.map(({ id, question_text }) => ({ id, question_text }))];
      }
      if (sql.startsWith('SELECT id, correct_answer FROM advanced_validation')) {
        return [QUESTIONS.map(({ id, correct_answer }) => ({ id, correct_answer }))];
      }
      if (sql.startsWith('SELECT question_id, choice_text FROM advanced_validation_choices')) {
        return [QUESTIONS.flatMap(q => q.choices.map(choice_text => ({ question_id: q.id, choice_text })))];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.player = { user_id: playerId, role: 'user' }; next(); });
  app.use('/api', createPlacementRouter(db));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = (route, body) => fetch(`${base}${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { base, post, state };
};

const answerSheet = (correctCount) => Object.fromEntries(QUESTIONS.map((q, i) => [
  String(q.id),
  i < correctCount ? q.correct_answer : q.choices.find(choice => choice !== q.correct_answer),
]));

test('server.js mounts the placement router and no longer serves update-level', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(source, /app\.use\('\/api', createPlacementRouter\(db,/);
  assert.doesNotMatch(source, /app\.post\('\/api\/user\/update-level'/);
  assert.doesNotMatch(source, /app\.post\('\/api\/assessment\/submit'/);
  assert.doesNotMatch(source, /SELECT \* FROM advanced_validation/);
});

test('placement questions never carry the answer key to the browser', async t => {
  const { base } = await startApp(t);
  const response = await fetch(`${base}/advanced-validation`);
  assert.equal(response.status, 200);
  const questions = await response.json();
  assert.equal(questions.length, QUESTIONS.length);
  for (const q of questions) assert.deepEqual(Object.keys(q).sort(), ['choices', 'id', 'question_text', 'question_text_en']);
  // A choice is an object so the English can sit beside the Thai text, which
  // stays the value a player submits.
  for (const q of questions) for (const c of q.choices) assert.deepEqual(Object.keys(c).sort(), ['choice_text', 'choice_text_en']);
  assert.deepEqual(questions.find(q => q.id === 1).choices.map(c => c.choice_text).sort(), ['2', '3', '4']);
  assert.doesNotMatch(JSON.stringify(questions), /correct_answer/);
});

// Spec 0005 ticket 03: the seeded test stores every correct answer as the first
// choice, so "always tap the first one" used to pass and unlock Arcade.
test('choices and questions come back in a fresh order each load', async t => {
  const { base, post } = await startApp(t);
  const firstPicks = [];
  const questionOrders = new Set();
  for (let i = 0; i < 20; i += 1) {
    const questions = await (await fetch(`${base}/advanced-validation`)).json();
    questionOrders.add(questions.map(q => q.id).join(','));
    for (const q of questions) {
      const seeded = QUESTIONS.find(s => s.id === q.id);
      assert.deepEqual(q.choices.map(c => c.choice_text).sort(), [...seeded.choices].sort());
    }
    firstPicks.push(questions);
  }
  assert.ok(questionOrders.size > 1, 'question order never changed in 20 loads');

  const sheets = firstPicks.map(questions => Object.fromEntries(questions.map(q => [String(q.id), q.choices[0].choice_text])));
  const allFirstAreCorrect = sheets.filter(sheet => QUESTIONS.every(q => sheet[q.id] === q.correct_answer));
  assert.ok(allFirstAreCorrect.length < sheets.length, 'the first choice was the right one on every load');

  const wrongSheet = sheets.find(sheet => !QUESTIONS.every(q => sheet[q.id] === q.correct_answer));
  const graded = await (await post('/assessment/submit', { option_id: 14, answers: wrongSheet })).json();
  assert.ok(graded.score < QUESTIONS.length);
});

test('a client-reported score, total or level is ignored', async t => {
  const { post, state } = await startApp(t);
  const response = await post('/assessment/submit', {
    user_id: 42, option_id: 14, answers: answerSheet(0),
    score: 99, total_questions: 1, selected_level: 10, level: 10,
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.equal(state.level, 0);
  assert.deepEqual(state.updates, []);
});

test('passing on the server places the new account at the survey option level', async t => {
  const { post, state } = await startApp(t);
  const passScore = passScoreFor(QUESTIONS.length);
  const response = await post('/assessment/submit', { option_id: 14, answers: answerSheet(passScore) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.passed, true);
  assert.equal(result.score, passScore);
  assert.equal(result.user.level, 10);
  assert.equal(state.level, 10);
  assert.deepEqual(state.updates, [[10, 1, 42, 0]]);
  assert.equal(state.lessonsUnlocked, 1);
});

test('one short of the pass score does not move the level', async t => {
  const { post, state } = await startApp(t);
  const result = await (await post('/assessment/submit', {
    option_id: 14, answers: answerSheet(passScoreFor(QUESTIONS.length) - 1),
  })).json();
  assert.equal(result.passed, false);
  assert.equal(state.level, 0);
});

test('placement only applies during signup: a player past level 0 cannot use it to level up', async t => {
  const { post, state } = await startApp(t, { level: 3 });
  const response = await post('/assessment/submit', { option_id: 14, answers: answerSheet(QUESTIONS.length) });
  assert.equal(response.status, 409);
  assert.equal(state.level, 3);
  assert.deepEqual(state.updates, []);
});

test('only an experience option above level 1 opens the test', async t => {
  const { post, state } = await startApp(t);
  for (const option_id of [12, 1, 999, 'abc']) {
    const response = await post('/assessment/submit', { option_id, answers: answerSheet(QUESTIONS.length) });
    assert.equal(response.status, 400, String(option_id));
  }
  assert.equal(state.level, 0);
});

test('beginner path moves level 0 to 1 and nothing else', async t => {
  const fresh = await startApp(t);
  const placed = await (await fresh.post('/assessment/beginner', { level: 10 })).json();
  assert.equal(placed.user.level, 1);
  assert.equal(fresh.state.level, 1);
  assert.equal(fresh.state.lessonsUnlocked, 0);

  const veteran = await startApp(t, { level: 5 });
  const kept = await (await veteran.post('/assessment/beginner', { level: 10 })).json();
  assert.equal(kept.user.level, 5);
  assert.deepEqual(veteran.state.updates, []);
});

// "A little, in another language" (option 13): a short test of its own, 3 of 5
// to pass, placing at level 5 with every lesson open.
const basicSheet = (correctCount) => Object.fromEntries(BASIC_PLACEMENT.questions.map((q, i) => [
  q.id,
  i < correctCount ? q.answer : q.choices.find(c => c.th !== q.answer).th,
]));

test('option 13 serves the five-question basic test without its answer key', async t => {
  const { base } = await startApp(t);
  const questions = await (await fetch(`${base}/advanced-validation?option_id=13`)).json();
  assert.equal(questions.length, 5);
  assert.deepEqual(questions.map(q => q.id).sort(), BASIC_PLACEMENT.questions.map(q => q.id).sort());
  for (const q of questions) {
    assert.ok(q.question_text && q.question_text_en);
    assert.equal(q.choices.length, 4);
  }
  assert.doesNotMatch(JSON.stringify(questions), /"answer"/);
  // Every other option, and no option, still gets the full test.
  for (const query of ['?option_id=14', '?option_id=', '']) {
    const full = await (await fetch(`${base}/advanced-validation${query}`)).json();
    assert.equal(full.length, QUESTIONS.length, query);
  }
});

test('every basic question has exactly one choice that is its answer', () => {
  assert.equal(BASIC_PLACEMENT.questions.length, 5);
  assert.equal(BASIC_PLACEMENT.passScore, 3);
  for (const q of BASIC_PLACEMENT.questions) {
    assert.equal(q.choices.filter(c => c.th === q.answer).length, 1, q.id);
    assert.equal(new Set(q.choices.map(c => c.th)).size, q.choices.length, q.id);
  }
});

test('3 of 5 on the basic test places the account at level 5 and opens every lesson', async t => {
  const { post, state } = await startApp(t);
  const result = await (await post('/assessment/submit', { option_id: 13, answers: basicSheet(3) })).json();
  assert.equal(result.passed, true);
  assert.equal(result.score, 3);
  assert.equal(result.totalQuestions, 5);
  assert.equal(result.passScore, 3);
  assert.equal(result.user.level, 5);
  assert.deepEqual(state.updates, [[5, 1, 42, 0]]);
});

test('2 of 5 on the basic test does not move the level', async t => {
  const { post, state } = await startApp(t);
  const result = await (await post('/assessment/submit', { option_id: 13, answers: basicSheet(2) })).json();
  assert.equal(result.passed, false);
  assert.equal(result.score, 2);
  assert.equal(state.level, 0);
  assert.deepEqual(state.updates, []);
});

test('answers to the full test do not count on the basic one', async t => {
  const { post, state } = await startApp(t);
  const result = await (await post('/assessment/submit', { option_id: 13, answers: answerSheet(QUESTIONS.length) })).json();
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.equal(state.level, 0);
});
