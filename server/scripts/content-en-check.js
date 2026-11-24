// The bar every English content translation must pass (one-language, Task 17).
//
//   npm run test:content-en                      every file in server/content-en/
//   npm run test:content-en -- --only lesson-3-*   one chapter's files
//   npm run test:content-en -- --only 1,2,3        lessons by lesson_id
//   npm run test:content-en -- --dir <folder>      check another folder
//   npm run test:content-en -- --db <url>          reuse a database that already has
//                                                   the seed (skips the boot, much faster)
//
// What it compares: the seeded Thai rows (a fresh disposable database booted the
// way the tests do, so seed-content.sql plus every startup migration) against the
// JSON files in server/content-en/ (format: README.md there). The loader
// (migrate-content-en.js) skips a key that matches nothing, so without this check
// a typo is English that silently never appears.
//
// The eight checks (each problem is tagged with its name):
//   coverage      a seeded Thai row has no English
//   code-slide    a code slide's code (comment lines removed) differs from the Thai
//   fill-answer   a fill question's Thai answer is not in the English question
//   stray-thai    Thai in English text outside code, quotes and backticks
//   choice-key    a `choices` key is not the exact Thai choice_text
//   structure     client splitter (codeSlide.js) reads the English slide differently
//   unknown-key   a file entry matches no seeded row (or matches several)
//   length        English longer than its VARCHAR column (sizes read from migrate-content-en.js)
//
// The check functions are pure (rows + files in, problems out) so
// tests/content-en-check.test.js can prove each one fires without a database.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { COLUMNS } = require('../migrate-content-en');

const DEFAULT_DIR = path.join(__dirname, '..', 'content-en');
const CODE_SLIDE_MODULE = path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'codeSlide.js');

const THAI = /[฀-๿]/;
const hasText = (value) => typeof value === 'string' && value.trim() !== '';
const needsEnglish = (thai) => typeof thai === 'string' && THAI.test(thai);

// The size of each VARCHAR `_en` column, read from the loader's own column list so
// the two cannot drift. A longer value would make the migration's UPDATE fail on
// a fresh database. PostgreSQL counts characters, not UTF-16 units.
const COLUMN_LIMIT = new Map(COLUMNS.flatMap(([table, column, type]) => {
  const size = /^VARCHAR\((\d+)\)$/i.exec(type);
  return size ? [[`${table}.${column}`, Number(size[1])]] : [];
}));
const tooLong = (table, column, value) => {
  const limit = COLUMN_LIMIT.get(`${table}.${column}`);
  if (limit == null || typeof value !== 'string') return null;
  const length = [...value].length;
  return length > limit ? { limit, length } : null;
};

const LESSON_FILE =/^lesson-\d+-\d+\.json$/;
const FIXED_FILES = ['placement.json', 'survey.json', 'mini-game-world.json'];

// ---------------------------------------------------------------- loading rows

const num = (value) => (value == null ? value : Number(value));

// All seeded Thai rows the English has to cover, read through a pg Pool.
async function loadRows(pool) {
  const q = async (sql) => (await pool.query(sql)).rows;

  const modules = await q('SELECT module_id, order_index FROM modules');
  const moduleOrder = new Map(modules.map((m) => [num(m.module_id), num(m.order_index)]));
  const lessonRows = await q('SELECT lesson_id, module_id, title, content FROM lessons ORDER BY lesson_id');
  const seenInModule = new Map();
  const lessons = lessonRows.map((l) => {
    const moduleId = num(l.module_id);
    const position = (seenInModule.get(moduleId) || 0) + 1;
    seenInModule.set(moduleId, position);
    return {
      lesson_id: num(l.lesson_id),
      title: l.title,
      content: l.content,
      file: `lesson-${moduleOrder.get(moduleId) ?? moduleId}-${position}.json`,
    };
  });

  const slides = (await q(
    'SELECT lesson_id, slide_order, slide_title, slide_content, slide_type FROM lesson_slides ORDER BY lesson_id, slide_order, slide_id',
  )).map((s) => ({
    lesson_id: num(s.lesson_id), order: num(s.slide_order), title: s.slide_title, content: s.slide_content, type: s.slide_type,
  }));

  const choiceRows = await q('SELECT question_id, choice_text FROM question_choices ORDER BY choice_id');
  const choicesOf = new Map();
  for (const c of choiceRows) {
    const id = num(c.question_id);
    if (!choicesOf.has(id)) choicesOf.set(id, []);
    choicesOf.get(id).push(c.choice_text);
  }
  const questions = (await q(
    `SELECT lq.lesson_id, lq.quiz_type, q.question_id, q.question_order, q.question_text, q.question_type, q.correct_answer
       FROM lesson_quizzes lq JOIN quiz_questions q ON q.quiz_id = lq.quiz_id
      ORDER BY lq.lesson_id, lq.quiz_type, q.question_order, q.question_id`,
  )).map((r) => ({
    lesson_id: num(r.lesson_id),
    quiz_type: r.quiz_type,
    order: num(r.question_order),
    text: r.question_text,
    type: r.question_type,
    correct_answer: r.correct_answer,
    choices: choicesOf.get(num(r.question_id)) || [],
  }));

  const buttons = await q('SELECT dialogue_id, choice_order, choice_text FROM mini_game_choices ORDER BY dialogue_id, choice_order');
  const buttonsOf = new Map();
  for (const b of buttons) {
    const id = num(b.dialogue_id);
    if (!buttonsOf.has(id)) buttonsOf.set(id, []);
    buttonsOf.get(id).push({ order: num(b.choice_order), text: b.choice_text });
  }
  const dialogues = (await q(
    `SELECT dialogue_id, lesson_id, exercise_id, exercise_order, dialogue_order, branch_key, dialogue_phase, dialogue_text
       FROM mini_game_dialogues ORDER BY lesson_id, exercise_order, dialogue_order, dialogue_id`,
  )).map((d) => ({
    lesson_id: num(d.lesson_id),
    story: d.exercise_id == null,
    exercise_order: d.exercise_order == null ? '' : String(d.exercise_order),
    order: num(d.dialogue_order),
    branch_key: d.branch_key || 'default',
    phase: d.dialogue_phase || 'pre_submit',
    text: d.dialogue_text,
    buttons: buttonsOf.get(num(d.dialogue_id)) || [],
  }));

  const placementChoices = await q('SELECT question_id, choice_text FROM advanced_validation_choices ORDER BY id');
  const placementChoicesOf = new Map();
  for (const c of placementChoices) {
    const id = num(c.question_id);
    if (!placementChoicesOf.has(id)) placementChoicesOf.set(id, []);
    placementChoicesOf.get(id).push(c.choice_text);
  }
  const placement = (await q('SELECT id, question_text FROM advanced_validation ORDER BY id'))
    .map((p) => ({ text: p.question_text, choices: placementChoicesOf.get(num(p.id)) || [] }));

  const surveyOptions = await q('SELECT question_id, option_key, option_text, option_description FROM survey_options ORDER BY sort_order, id');
  const optionsOf = new Map();
  for (const o of surveyOptions) {
    const id = num(o.question_id);
    if (!optionsOf.has(id)) optionsOf.set(id, []);
    optionsOf.get(id).push({ key: o.option_key, text: o.option_text, description: o.option_description });
  }
  // Only the active questions have a question_key; the rest cannot be matched.
  const survey = (await q('SELECT id, question_key, title, description FROM survey_questions WHERE question_key IS NOT NULL ORDER BY id'))
    .map((s) => ({ key: s.question_key, title: s.title, description: s.description, options: optionsOf.get(num(s.id)) || [] }));

  const locations = (await q('SELECT location_key, name, description FROM mini_game_locations ORDER BY location_id'))
    .map((r) => ({ key: r.location_key, name: r.name, description: r.description }));
  const npcs = (await q('SELECT npc_key, name, description FROM mini_game_npcs ORDER BY npc_id'))
    .map((r) => ({ key: r.npc_key, name: r.name, description: r.description }));

  return { lessons, slides, questions, dialogues, placement, survey, locations, npcs };
}

// A directory of JSON files as [{name, json, error}]. A broken file is a problem
// the check reports; it does not stop the other files from being checked.
function readFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort().map((name) => {
    try {
      return { name, json: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) };
    } catch (error) {
      return { name, json: null, error: error.message };
    }
  });
}

// ------------------------------------------------------------- text helpers

// Thai may appear in English text in two places: inside code (fenced blocks and
// backtick spans) and inside a quoted string that the Thai source text has too
// (program output kept as it is). Any other Thai, quoted or not, is stray.
// (Code slides are handled by the splitter, below.)
const QUOTED = [/"[^"\n]*"/g, /\u201C[^\u201D\n]*\u201D/g, /'[^'\n]*[\u0E00-\u0E7F][^'\n]*'/g];
function withoutAllowed(text, source) {
  let rest = String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');
  const thai = String(source ?? '');
  for (const pattern of QUOTED) {
    rest = rest.replace(pattern, (span) => (THAI.test(span) && !thai.includes(span) ? span : ' '));
  }
  return rest;
}

// The first line of `text` that still has Thai once everything allowed is cut
// out: the strings a fill answer requires, code, and quoted strings that the
// Thai `source` also contains.
function strayThaiLine(text, required = [], source = '') {
  let rest = String(text ?? '');
  for (const keep of required) if (keep) rest = rest.split(keep).join(' ');
  return withoutAllowed(rest, source).split('\n').find((line) => THAI.test(line)) ?? null;
}

// Walks Python source and separates code from `#` comments. A `#` starts a
// comment only outside a string literal, so print("#1") keeps its `#`. Tracks
// ', ", ''' and """ (prefixes such as f/r/b only precede the quote, so they need
// no special case) and backslash escapes. Returns { code, comments }: code is
// the source with every comment removed (and the whitespace before a trailing
// one; a whole-line comment drops its line); comments is the text of each.
// `docLines` is for the client's split output, which shows each prose line of a
// triple-quoted block as a `# ` line: those lines count as whole-line comments.
function splitComments(source, { docLines = false } = {}) {
  const src = String(source);
  let out = '';
  const comments = [];
  let quote = null; // the delimiter of the string we are inside, or null
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const docLine = docLines && quote && quote.length === 3 && ch === '#' && /(^|\n)[ \t]*$/.test(out);
    if (quote && !docLine) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) { out += src[++i]; continue; }
      if (src.startsWith(quote, i)) { out += quote.slice(1); i += quote.length - 1; quote = null; continue; }
      if (ch === '\n' && quote.length === 1) quote = null; // unterminated one-line string
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = src.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      out += quote;
      i += quote.length - 1;
    } else if (ch === '#') {
      let end = src.indexOf('\n', i);
      if (end === -1) end = src.length;
      comments.push(src.slice(i, end));
      out = out.replace(/[ \t]+$/, '');
      if ((out === '' || out.endsWith('\n')) && src[end] === '\n') end += 1; // whole-line comment: drop the line
      i = end - 1;
    } else {
      out += ch;
    }
  }
  return { code: out, comments };
}

const commentFree = (code, options) => splitComments(code, options).code.replace(/^\n+|\n+$/g, '');

const PROSE_LINE = /^[A-Z][a-z]+\s+\S+(\s+\S+)+/;

// ------------------------------------------------------------------- the check

// rows: loadRows() shape. files: readFiles() shape. splitCodeSlide: the client
// splitter. only: { lessonIds: Set, globs: RegExp[] } or null.
function checkContent({ rows, files, splitCodeSlide, only = null }) {
  const problems = [];
  const touched = new Set(); // files that were read, so the summary lists them
  const add = (file, check, where, message) => problems.push({ file, check, where, message });
  const checkLength = (file, where, table, column, value) => {
    const over = tooLong(table, column, value);
    if (over) add(file, 'length', where, `English is ${over.length} characters; ${table}.${column} holds at most ${over.limit}`);
  };

  const globMatch = (name) => !only || only.globs.some((g) => g.test(name));
  const inScopeLesson = (lesson) => !only || only.lessonIds.has(lesson.lesson_id) || globMatch(lesson.file);
  const fixedScope = (name) => !only || globMatch(name);

  // ---- files: parse errors, names the loader would ignore, duplicate lessons
  const byName = new Map(files.map((f) => [f.name, f]));
  const fileJson = (name) => {
    const file = byName.get(name);
    if (!file || file.error || !file.json || typeof file.json !== 'object') return null;
    touched.add(name);
    return file.json;
  };
  const lessonByTitle = new Map();
  for (const l of rows.lessons) {
    const known = lessonByTitle.get(l.title);
    if (!known) lessonByTitle.set(l.title, l);
    else if (known.content !== l.content) add(l.file, 'unknown-key', `lesson ${l.lesson_id}`, 'two lessons share this Thai title; one file cannot tell them apart');
  }
  const entryByTitle = new Map(); // Thai title -> { file, json }
  for (const file of files) {
    const named = LESSON_FILE.test(file.name) || FIXED_FILES.includes(file.name);
    if (!named) {
      if (globMatch(file.name) && !only?.lessonIds.size) add(file.name, 'unknown-key', file.name, 'the loader ignores this file name (expected lesson-<chapter>-<lesson>.json, placement.json, survey.json or mini-game-world.json)');
      continue;
    }
    if (file.error) {
      if (globMatch(file.name)) add(file.name, 'unknown-key', file.name, `not valid JSON: ${file.error}`);
      continue;
    }
    if (!LESSON_FILE.test(file.name) || !file.json) continue;
    const title = file.json.lesson_title_th;
    const lesson = lessonByTitle.get(title);
    const selected = lesson ? inScopeLesson(lesson) || globMatch(file.name) : globMatch(file.name);
    if (!lesson) {
      if (selected) add(file.name, 'unknown-key', 'lesson_title_th', `no lesson has the Thai title ${JSON.stringify(title ?? '')}`);
      continue;
    }
    if (!selected) continue;
    if (entryByTitle.has(title)) {
      add(file.name, 'unknown-key', 'lesson_title_th', `lesson already translated in ${entryByTitle.get(title).file}`);
      continue;
    }
    entryByTitle.set(title, { file: file.name, json: file.json });
  }

  const isNew = (set, key) => (set.has(key) ? false : (set.add(key), true));

  for (const lesson of rows.lessons) {
    if (!inScopeLesson(lesson)) continue;
    const found = entryByTitle.get(lesson.title);
    const fileName = found ? found.file : lesson.file;
    const json = found ? found.json : null;
    if (found) touched.add(fileName);
    const here = (where) => `lesson ${lesson.lesson_id} ${where}`;

    // lesson content
    if (needsEnglish(lesson.content) && !hasText(json?.content)) add(fileName, 'coverage', here('content'), 'lesson content has no English');
    if (hasText(json?.content)) {
      const stray = strayThaiLine(json.content, [], lesson.content);
      if (stray) add(fileName, 'stray-thai', here('content'), `Thai in English text: ${stray.trim().slice(0, 80)}`);
    }

    // slides: rows sharing (lesson, order) are one key; identical copies are fine
    const slideRows = new Map();
    for (const slide of rows.slides.filter((s) => s.lesson_id === lesson.lesson_id)) {
      const known = slideRows.get(slide.order);
      if (!known) slideRows.set(slide.order, slide);
      else if (known.title !== slide.title || known.content !== slide.content) {
        add(fileName, 'unknown-key', here(`slide ${slide.order}`), 'two different slides share this slide_order; one entry cannot translate both');
      }
    }
    const slideEntries = new Map();
    const seenSlide = new Set();
    for (const entry of json?.slides || []) {
      const order = Number(entry.order);
      if (!isNew(seenSlide, order)) add(fileName, 'unknown-key', here(`slide ${order}`), 'slide order appears twice in the file');
      slideEntries.set(order, entry);
      if (!slideRows.has(order)) add(fileName, 'unknown-key', here(`slide ${entry.order}`), 'no slide with this order');
    }
    for (const [order, row] of slideRows) {
      const entry = slideEntries.get(order);
      const where = here(`slide ${order}`);
      if (needsEnglish(row.title) && !hasText(entry?.title)) add(fileName, 'coverage', where, 'slide title has no English');
      if (needsEnglish(row.content) && !hasText(entry?.content)) add(fileName, 'coverage', where, 'slide content has no English');
      if (!entry) continue;
      checkLength(fileName, where, 'lesson_slides', 'slide_title_en', entry.title);
      if (hasText(entry.title)) {
        const stray = strayThaiLine(entry.title, [], row.title);
        if (stray) add(fileName, 'stray-thai', where, `Thai in the English title: ${stray.trim().slice(0, 80)}`);
      }
      if (!hasText(entry.content)) continue;
      if (row.type === 'code' && hasText(row.content)) {
        checkCodeSlide({ fileName, where, th: row.content, en: entry.content, splitCodeSlide, add });
      } else {
        const stray = strayThaiLine(entry.content, [], row.content);
        if (stray) add(fileName, 'stray-thai', where, `Thai in English text: ${stray.trim().slice(0, 80)}`);
      }
    }

    // quiz questions
    const questionRows = new Map();
    for (const q of rows.questions.filter((r) => r.lesson_id === lesson.lesson_id)) {
      const key = `${q.quiz_type}|${q.order}`;
      const known = questionRows.get(key);
      if (!known) questionRows.set(key, q);
      else if (known.text !== q.text || known.choices.join('|') !== q.choices.join('|')) {
        add(fileName, 'unknown-key', here(`question ${key}`), 'two different questions share this quiz_type and order; one entry cannot translate both');
      }
    }
    const seenQuestion = new Set();
    for (const entry of json?.questions || []) {
      const key = `${entry.quiz_type}|${Number(entry.order)}`;
      if (!isNew(seenQuestion, key)) add(fileName, 'unknown-key', here(`question ${key}`), 'question appears twice in the file');
      if (!questionRows.has(key)) add(fileName, 'unknown-key', here(`question ${key}`), 'no question with this quiz_type and order');
    }
    const questionEntries = new Map((json?.questions || []).map((e) => [`${e.quiz_type}|${Number(e.order)}`, e]));
    for (const [key, row] of questionRows) {
      const entry = questionEntries.get(key);
      const where = here(`question ${key}`);
      if (needsEnglish(row.text) && !hasText(entry?.text)) add(fileName, 'coverage', where, 'question text has no English');
      const choices = entry?.choices && typeof entry.choices === 'object' ? entry.choices : {};
      for (const thai of row.choices) {
        if (needsEnglish(thai) && !hasText(choices[thai])) add(fileName, 'coverage', where, `choice ${JSON.stringify(thai)} has no English`);
      }
      for (const [thai, english] of Object.entries(choices)) {
        if (!row.choices.includes(thai)) {
          add(fileName, 'choice-key', where, `key ${JSON.stringify(thai)} is not the Thai choice_text of this question (copy it exactly)`);
        } else if (hasText(english)) {
          checkLength(fileName, where, 'question_choices', 'choice_text_en', english);
          const stray = strayThaiLine(english, [], thai);
          if (stray) add(fileName, 'stray-thai', where, `Thai in the English choice ${JSON.stringify(thai)}: ${stray.trim().slice(0, 60)}`);
        }
      }
      if (!entry || !hasText(entry.text)) continue;
      const required = [];
      if (row.type === 'fill' && needsEnglish(row.correct_answer)) {
        if (entry.text.includes(row.correct_answer)) required.push(row.correct_answer);
        else add(fileName, 'fill-answer', where, `the learner must type ${JSON.stringify(row.correct_answer)}; the English question must contain that exact text`);
      }
      const stray = strayThaiLine(entry.text, required, row.text);
      if (stray) add(fileName, 'stray-thai', where, `Thai in English text: ${stray.trim().slice(0, 80)}`);
    }

    // mini-game dialogues
    const keyOf = (d) => [d.story ? 'story' : 'exercise', d.exercise_order, d.order, d.branch_key || 'default', d.phase || 'pre_submit'].join('|');
    const dialogueRows = new Map();
    for (const d of rows.dialogues.filter((r) => r.lesson_id === lesson.lesson_id)) {
      const key = keyOf(d);
      const known = dialogueRows.get(key);
      if (!known) dialogueRows.set(key, d);
      else if (known.text !== d.text) add(fileName, 'unknown-key', here(`dialogue ${key}`), 'two different dialogue lines of the same kind share this key; one entry cannot translate both');
    }
    const seenDialogue = new Set();
    const dialogueEntries = new Map();
    for (const entry of json?.dialogues || []) {
      const key = keyOf({ story: entry.story === true, exercise_order: entry.exercise_order == null ? '' : String(entry.exercise_order), order: Number(entry.order), branch_key: entry.branch_key, phase: entry.phase });
      if (entry.exercise_order == null) add(fileName, 'unknown-key', here(`dialogue ${key}`), 'exercise_order is missing; the loader would write this line into every exercise');
      if (!isNew(seenDialogue, key)) add(fileName, 'unknown-key', here(`dialogue ${key}`), 'dialogue appears twice in the file');
      dialogueEntries.set(key, entry);
      if (!dialogueRows.has(key)) add(fileName, 'unknown-key', here(`dialogue ${key}`), 'no dialogue with this story flag, exercise_order, order, branch_key and phase (a story line needs "story": true, an exercise line must not have it)');
    }
    for (const [key, row] of dialogueRows) {
      const entry = dialogueEntries.get(key);
      const where = here(`dialogue ${key}`);
      if (needsEnglish(row.text) && !hasText(entry?.text)) add(fileName, 'coverage', where, 'dialogue line has no English');
      if (hasText(entry?.text)) {
        const stray = strayThaiLine(entry.text, [], row.text);
        if (stray) add(fileName, 'stray-thai', where, `Thai in English text: ${stray.trim().slice(0, 80)}`);
      }
      const buttonEntries = new Map((entry?.choices || []).map((c) => [Number(c.order), c]));
      for (const button of row.buttons) {
        if (needsEnglish(button.text) && !hasText(buttonEntries.get(button.order)?.text)) {
          add(fileName, 'coverage', where, `button ${button.order} has no English`);
        }
      }
      for (const [order, button] of buttonEntries) {
        if (!row.buttons.some((b) => b.order === order)) add(fileName, 'unknown-key', where, `no button with choice_order ${order}`);
        else if (hasText(button.text)) {
          const stray = strayThaiLine(button.text, [], row.buttons.find((b) => b.order === order)?.text);
          if (stray) add(fileName, 'stray-thai', where, `Thai in English button ${order}: ${stray.trim().slice(0, 60)}`);
        }
      }
    }
  }

  // ---- placement
  if (fixedScope('placement.json')) {
    const json = fileJson('placement.json');
    const rowsByText = new Map(rows.placement.map((p) => [p.text, p]));
    const entries = new Map();
    for (const entry of json?.questions || []) {
      const thai = entry.question_text_th;
      if (!rowsByText.has(thai)) add('placement.json', 'unknown-key', String(thai ?? '').slice(0, 40), 'no placement question has this Thai question_text');
      else if (entries.has(thai)) add('placement.json', 'unknown-key', String(thai).slice(0, 40), 'question appears twice in the file');
      entries.set(thai, entry);
    }
    for (const [thai, row] of rowsByText) {
      const entry = entries.get(thai);
      const where = `question ${JSON.stringify(thai.slice(0, 40))}`;
      if (needsEnglish(thai) && !hasText(entry?.text)) add('placement.json', 'coverage', where, 'question has no English');
      const choices = entry?.choices && typeof entry.choices === 'object' ? entry.choices : {};
      for (const choice of row.choices) {
        if (needsEnglish(choice) && !hasText(choices[choice])) add('placement.json', 'coverage', where, `choice ${JSON.stringify(choice)} has no English`);
      }
      for (const [key, english] of Object.entries(choices)) {
        if (!row.choices.includes(key)) add('placement.json', 'choice-key', where, `key ${JSON.stringify(key)} is not the Thai choice_text of this question (copy it exactly)`);
        else {
          checkLength('placement.json', where, 'advanced_validation_choices', 'choice_text_en', english);
          if (hasText(english) && strayThaiLine(english, [], key)) add('placement.json', 'stray-thai', where, `Thai in the English choice ${JSON.stringify(key)}`);
        }
      }
      if (hasText(entry?.text)) {
        const stray = strayThaiLine(entry.text, [], thai);
        if (stray) add('placement.json', 'stray-thai', where, `Thai in English text: ${stray.trim().slice(0, 80)}`);
      }
    }
  }

  // ---- survey
  if (fixedScope('survey.json')) {
    const json = fileJson('survey.json');
    const rowsByKey = new Map(rows.survey.map((s) => [s.key, s]));
    const entries = new Map();
    for (const entry of json?.questions || []) {
      if (!rowsByKey.has(entry.question_key)) add('survey.json', 'unknown-key', String(entry.question_key), 'no survey question has this question_key');
      else if (entries.has(entry.question_key)) add('survey.json', 'unknown-key', entry.question_key, 'question appears twice in the file');
      entries.set(entry.question_key, entry);
    }
    const strayIn = (where, label, value, source) => {
      if (hasText(value) && strayThaiLine(value, [], source)) add('survey.json', 'stray-thai', where, `Thai in the English ${label}`);
    };
    for (const [key, row] of rowsByKey) {
      const entry = entries.get(key);
      const where = `question ${key}`;
      if (needsEnglish(row.title) && !hasText(entry?.title)) add('survey.json', 'coverage', where, 'title has no English');
      if (needsEnglish(row.description) && !hasText(entry?.description)) add('survey.json', 'coverage', where, 'description has no English');
      strayIn(where, 'title', entry?.title, row.title);
      strayIn(where, 'description', entry?.description, row.description);
      const optionEntries = new Map((entry?.options || []).map((o) => [o.option_key, o]));
      for (const [optionKey] of optionEntries) {
        if (!row.options.some((o) => o.key === optionKey)) add('survey.json', 'unknown-key', `${where} option ${optionKey}`, 'no option with this option_key');
      }
      for (const option of row.options) {
        const optionEntry = optionEntries.get(option.key);
        const optionWhere = `${where} option ${option.key}`;
        if (needsEnglish(option.text) && !hasText(optionEntry?.option_text)) add('survey.json', 'coverage', optionWhere, 'option text has no English');
        if (needsEnglish(option.description) && !hasText(optionEntry?.option_description)) add('survey.json', 'coverage', optionWhere, 'option description has no English');
        checkLength('survey.json', optionWhere, 'survey_options', 'option_text_en', optionEntry?.option_text);
        strayIn(optionWhere, 'option text', optionEntry?.option_text, option.text);
        strayIn(optionWhere, 'option description', optionEntry?.option_description, option.description);
      }
    }
  }

  // ---- mini-game world
  if (fixedScope('mini-game-world.json')) {
    const json = fileJson('mini-game-world.json');
    for (const [list, rowList, keyName, label] of [
      [json?.locations, rows.locations, 'location_key', 'location'],
      [json?.npcs, rows.npcs, 'npc_key', 'npc'],
    ]) {
      const byKey = new Map(rowList.map((r) => [r.key, r]));
      const entries = new Map();
      for (const entry of list || []) {
        if (!byKey.has(entry[keyName])) add('mini-game-world.json', 'unknown-key', String(entry[keyName]), `no ${label} has this ${keyName}`);
        entries.set(entry[keyName], entry);
      }
      for (const [key, row] of byKey) {
        const entry = entries.get(key);
        for (const column of ['name', 'description']) {
          const where = `${label} ${key} ${column}`;
          if (needsEnglish(row[column]) && !hasText(entry?.[column])) add('mini-game-world.json', 'coverage', where, 'has no English');
          checkLength('mini-game-world.json', where, label === 'location' ? 'mini_game_locations' : 'mini_game_npcs', `${column}_en`, entry?.[column]);
          if (hasText(entry?.[column]) && strayThaiLine(entry[column], [], row[column])) add('mini-game-world.json', 'stray-thai', where, 'Thai in the English text');
        }
      }
    }
  }

  return { problems, touched };
}

// Checks 2, 4 and 6 for one code slide.
function checkCodeSlide({ fileName, where, th, en, splitCodeSlide, add }) {
  const a = splitCodeSlide(th);
  const b = splitCodeSlide(en);
  const shape = (s) => [s.intro, s.code, s.output].map((part) => (String(part).trim() ? 1 : 0)).join('/');

  // 4: Thai may sit in code lines and in the output; everywhere else it is stray.
  const prose = [b.intro, ...splitComments(b.code, { docLines: true }).comments].join('\n');
  const stray = strayThaiLine(prose, [], th);
  if (stray) add(fileName, 'stray-thai', where, `Thai in English text: ${stray.trim().slice(0, 80)}`);

  // 6: the two texts must come apart the same way (intro/code/output present or not).
  if (shape(a) !== shape(b)) {
    add(fileName, 'structure', where, `the client splits the Thai slide as intro/code/output = ${shape(a)} but the English as ${shape(b)}; English prose is probably read as code (see "Slide text" in the README)`);
    return;
  }
  const codeA = commentFree(a.code, { docLines: true });
  const codeB = commentFree(b.code, { docLines: true });
  if (codeA !== codeB) {
    const thaiLines = new Set(codeA.split('\n'));
    const extra = codeB.split('\n').filter((line) => !thaiLines.has(line));
    const misread = extra.find((line) => PROSE_LINE.test(line.trim()));
    if (misread) {
      add(fileName, 'structure', where, `the client reads this English line as code: ${JSON.stringify(misread.trim().slice(0, 70))} (prose must not have an identifier directly before ( or a double quote)`);
    } else {
      const lines = codeA.split('\n');
      const other = codeB.split('\n');
      const at = lines.findIndex((line, i) => line !== other[i]);
      add(fileName, 'code-slide', where, `the code differs from the Thai at code line ${at + 1}: Thai ${JSON.stringify((lines[at] ?? '').slice(0, 50))} vs English ${JSON.stringify((other[at] ?? '').slice(0, 50))}`);
    }
    return;
  }
  if (a.output.trim() !== b.output.trim()) {
    add(fileName, 'structure', where, 'the Output block differs from the Thai (output is real program output and is never translated)');
  }
}

// -------------------------------------------------------------------- the CLI

function parseOnly(value) {
  if (!value) return null;
  const only = { lessonIds: new Set(), globs: [] };
  for (const part of String(value).split(',').map((p) => p.trim()).filter(Boolean)) {
    if (/^\d+$/.test(part)) only.lessonIds.add(Number(part));
    else {
      const source = part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
      only.globs.push(new RegExp(`^${source}$`));
    }
  }
  return only;
}

// Every file the check expects, so the summary can say which are still missing.
function expectedFiles(rows, only) {
  const names = [];
  for (const lesson of rows.lessons) {
    if (!only || only.lessonIds.has(lesson.lesson_id) || only.globs.some((g) => g.test(lesson.file))) names.push(lesson.file);
  }
  for (const name of FIXED_FILES) if (!only || only.globs.some((g) => g.test(name))) names.push(name);
  return [...new Set(names)];
}

function report({ problems, touched }, expected, { all = false, log = console.log } = {}) {
  const byFile = new Map();
  for (const name of [...expected, ...touched]) byFile.set(name, []);
  for (const p of problems) {
    if (!byFile.has(p.file)) byFile.set(p.file, []);
    byFile.get(p.file).push(p);
  }
  for (const [name, list] of [...byFile].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
    const counts = {};
    for (const p of list) counts[p.check] = (counts[p.check] || 0) + 1;
    const tally = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ');
    const state = list.length === 0 ? (touched.has(name) ? 'ok' : 'nothing to translate') : `${list.length} problems (${tally})`;
    log(`${name.padEnd(28)} ${touched.has(name) || list.length === 0 ? '' : '[no file] '}${state}`);
    for (const p of all ? list : list.slice(0, 3)) log(`    [${p.check}] ${p.where}: ${p.message}`);
    if (!all && list.length > 3) log(`    ... ${list.length - 3} more (--all shows every problem)`);
  }
  log(`${problems.length} problems`);
  return problems.length;
}

// The seeded Thai rows. With `dbUrl` it reads a database that already has the
// seed; without, it boots a throwaway database the way the tests do (the whole
// server started on it so seed-content.sql and every migration have run) and
// drops it afterwards. Shared with content-en-dump.js.
async function loadSeededRows(dbUrl) {
  const { Pool } = require('pg');
  const cleanups = [];
  try {
    let url = dbUrl;
    if (!url) {
      if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL server (or pass --db <seeded database url>).');
      const { createTestDatabase, startServer } = require('../tests/helpers/start-server');
      const t = { after: (fn) => cleanups.push(fn) };
      url = await createTestDatabase(t, 'pyarena_contentencheck');
      await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
    }
    const pool = new Pool({ connectionString: url, ssl: false });
    pool.on('error', () => {});
    try {
      return await loadRows(pool);
    } finally {
      await pool.end();
    }
  } finally {
    for (const fn of cleanups.reverse()) {
      try { await fn(); } catch { /* the database is disposable */ }
    }
  }
}

const USAGE = 'usage: content-en-check.js [--only <lesson ids and/or file globs>] [--dir <folder>] [--db <seeded database url>] [--all]';
class UsageError extends Error {}

async function main(argv) {
  const args = { dir: DEFAULT_DIR, only: null, db: null, all: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next == null || next.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      return next;
    };
    if (arg === '--dir') args.dir = path.resolve(value());
    else if (arg === '--only') args.only = value();
    else if (arg === '--db') args.db = value();
    else if (arg === '--all') args.all = true;
    else throw new UsageError(`unknown argument ${arg}`);
  }
  const only = parseOnly(args.only);
  const { splitCodeSlide } = await import(pathToFileURL(CODE_SLIDE_MODULE).href);

  const rows = await loadSeededRows(args.db);
  const result = checkContent({ rows, files: readFiles(args.dir), splitCodeSlide, only });
  return report(result, expectedFiles(rows, only), { all: args.all });
}

module.exports = { checkContent, COLUMN_LIMIT, commentFree, splitComments, loadRows, loadSeededRows, readFiles, parseOnly, expectedFiles, report, LESSON_FILE, FIXED_FILES, needsEnglish };

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (count) => process.exit(count === 0 ? 0 : 1),
    (error) => {
      console.error(error instanceof UsageError ? `${error.message}
${USAGE}` : error.message || error);
      process.exit(2);
    },
  );
}
