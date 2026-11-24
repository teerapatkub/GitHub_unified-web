// Skeleton files for the English translation (one-language, Task 17b).
//
//   npm run dump:content-en -- --only 1,2,3            lessons by lesson_id
//   npm run dump:content-en -- --only "lesson-2-*"     one chapter (file-name glob)
//   npm run dump:content-en -- --world                 placement, survey, mini-game world
//   npm run dump:content-en -- --out <folder>          where to write (default: a scratch folder)
//   npm run dump:content-en -- --db <url>              reuse a database that already has the seed
//
// It reads the seeded Thai rows the same way content-en-check.js does (same boot,
// same row loading, same --db / TEST_DATABASE_URL) and writes one file per lesson
// with EVERY key the check wants already filled in and the English left empty.
// The Thai sits next to each empty field in a `"th"` object, which neither the
// loader nor the check reads, so a translator fills in the empty strings and
// leaves `th` alone. Nothing is written into server/content-en/ unless you ask
// for that folder with --out; the translator copies over only what is finished.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadSeededRows, parseOnly, needsEnglish } = require('./content-en-check');

const DEFAULT_OUT = path.join(os.tmpdir(), 'content-en-dump');

// ------------------------------------------------------------------ the skeleton

// Only what needs English gets a field (a choice such as "3" has no Thai and
// needs nothing), exactly as the check's coverage rule decides.
function lessonSkeleton(rows, lesson, warn) {
  const out = { lesson_title_th: lesson.title };
  if (needsEnglish(lesson.content)) {
    out.content = '';
    out.th = { content: lesson.content };
  }

  // Rows sharing (lesson, order) are one key; the check wants one entry.
  const slides = new Map();
  for (const s of rows.slides.filter((r) => r.lesson_id === lesson.lesson_id)) {
    const known = slides.get(s.order);
    if (!known) slides.set(s.order, s);
    else if (known.title !== s.title || known.content !== s.content) warn(`${lesson.file}: slide ${s.order} exists twice with different Thai; only the first is dumped`);
  }
  out.slides = [...slides.values()].sort((a, b) => a.order - b.order).map((s) => {
    const entry = { order: s.order };
    const th = {};
    if (s.type) th.slide_type = s.type;
    if (needsEnglish(s.title)) { entry.title = ''; th.title = s.title; }
    if (needsEnglish(s.content)) { entry.content = ''; th.content = s.content; }
    entry.th = th;
    return entry;
  });

  const questions = new Map();
  for (const q of rows.questions.filter((r) => r.lesson_id === lesson.lesson_id)) {
    const key = `${q.quiz_type}|${q.order}`;
    const known = questions.get(key);
    if (!known) questions.set(key, q);
    else if (known.text !== q.text || known.choices.join('|') !== q.choices.join('|')) warn(`${lesson.file}: question ${key} exists twice with different Thai; only the first is dumped`);
  }
  out.questions = [...questions.values()].map((q) => {
    const entry = { order: q.order, quiz_type: q.quiz_type, text: '' };
    const choices = {};
    for (const c of q.choices) if (needsEnglish(c)) choices[c] = '';
    if (Object.keys(choices).length) entry.choices = choices;
    entry.th = { text: q.text, question_type: q.type, correct_answer: q.correct_answer };
    return entry;
  });

  const dialogues = new Map();
  for (const d of rows.dialogues.filter((r) => r.lesson_id === lesson.lesson_id)) {
    const key = [d.story ? 'story' : 'exercise', d.exercise_order, d.order, d.branch_key, d.phase].join('|');
    const known = dialogues.get(key);
    if (!known) dialogues.set(key, d);
    else if (known.text !== d.text) warn(`${lesson.file}: dialogue ${key} exists twice with different Thai; only the first is dumped`);
  }
  out.dialogues = [...dialogues.values()].map((d) => {
    const entry = {};
    if (d.story) entry.story = true;
    entry.exercise_order = d.exercise_order;
    entry.order = d.order;
    entry.branch_key = d.branch_key;
    entry.phase = d.phase;
    entry.text = '';
    const buttons = d.buttons.filter((b) => needsEnglish(b.text));
    if (buttons.length) entry.choices = buttons.map((b) => ({ order: b.order, text: '', th: b.text }));
    entry.th = { text: d.text };
    return entry;
  });
  return out;
}

function placementSkeleton(rows) {
  return {
    questions: rows.placement.map((p) => {
      const entry = { question_text_th: p.text, text: '' };
      const choices = {};
      for (const c of p.choices) if (needsEnglish(c)) choices[c] = '';
      if (Object.keys(choices).length) entry.choices = choices;
      return entry;
    }),
  };
}

function surveySkeleton(rows) {
  return {
    questions: rows.survey.map((s) => ({
      question_key: s.key,
      title: '',
      description: '',
      options: s.options.map((o) => ({
        option_key: o.key,
        option_text: '',
        option_description: '',
        th: { option_text: o.text, option_description: o.description },
      })),
      th: { title: s.title, description: s.description },
    })),
  };
}

function worldSkeleton(rows) {
  const entry = (keyName) => (r) => ({ [keyName]: r.key, name: '', description: '', th: { name: r.name, description: r.description } });
  return { locations: rows.locations.map(entry('location_key')), npcs: rows.npcs.map(entry('npc_key')) };
}

// The files for a run: [{ name, json }]. `only` is parseOnly()'s shape or null.
function buildDump(rows, { only = null, world = false, warn = () => {} } = {}) {
  const files = [];
  const wanted = (lesson) => !only || only.lessonIds.has(lesson.lesson_id) || only.globs.some((g) => g.test(lesson.file));
  // A lesson title shared by two lessons cannot be told apart in one file; the
  // check reports that, and the first one is what the loader would match.
  const seen = new Set();
  for (const lesson of rows.lessons) {
    if (!wanted(lesson) || seen.has(lesson.title)) continue;
    seen.add(lesson.title);
    files.push({ name: lesson.file, json: lessonSkeleton(rows, lesson, warn) });
  }
  if (world) {
    files.push({ name: 'placement.json', json: placementSkeleton(rows) });
    files.push({ name: 'survey.json', json: surveySkeleton(rows) });
    files.push({ name: 'mini-game-world.json', json: worldSkeleton(rows) });
  }
  return files;
}

// -------------------------------------------------------------------- the CLI

const USAGE = 'usage: content-en-dump.js [--only <lesson ids and/or file globs>] [--world] [--out <folder>] [--db <seeded database url>]';
class UsageError extends Error {}

async function main(argv) {
  const args = { out: DEFAULT_OUT, only: null, db: null, world: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next == null || next.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      return next;
    };
    if (arg === '--out') args.out = path.resolve(value());
    else if (arg === '--only') args.only = value();
    else if (arg === '--db') args.db = value();
    else if (arg === '--world') args.world = true;
    else throw new UsageError(`unknown argument ${arg}`);
  }
  // Only --world: just those three files. --only: just those lessons. Neither: every lesson.
  const only = parseOnly(args.only);
  const rows = await loadSeededRows(args.db);
  const files = buildDump(rows, { only: only || (args.world ? { lessonIds: new Set(), globs: [] } : null), world: args.world, warn: (m) => console.error(`warning: ${m}`) });
  if (files.length === 0) throw new UsageError('nothing matched --only');
  fs.mkdirSync(args.out, { recursive: true });
  for (const file of files) {
    fs.writeFileSync(path.join(args.out, file.name), `${JSON.stringify(file.json, null, 2)}\n`, 'utf8');
  }
  console.log(`${files.length} skeleton file(s) written to ${args.out}`);
  for (const file of files) console.log(`  ${file.name}`);
}

module.exports = { buildDump, lessonSkeleton, placementSkeleton, surveySkeleton, worldSkeleton, DEFAULT_OUT };

if (require.main === module) {
  main(process.argv.slice(2)).then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof UsageError ? `${error.message}\n${USAGE}` : error.message || error);
      process.exit(2);
    },
  );
}
