// The skeleton writer (scripts/content-en-dump.js): every key the check wants is
// there, the English is empty, and the Thai reference field (`th`) is read by
// neither the check nor the loader. Synthetic rows, no database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { checkContent } = require('../scripts/content-en-check');
const { buildDump } = require('../scripts/content-en-dump');
const { migrateContentEn } = require('../migrate-content-en');

const TITLE = 'บทที่หนึ่ง';
const rows = () => ({
  lessons: [
    { lesson_id: 1, title: TITLE, content: 'เนื้อหาบท', file: 'lesson-1-1.json' },
    { lesson_id: 2, title: 'บทที่สอง', content: null, file: 'lesson-1-2.json' },
  ],
  slides: [
    { lesson_id: 1, order: 1, title: 'สไลด์โค้ด', content: 'อธิบายตัวอย่างนี้\nตัวอย่างโค้ด:\nname = "สมชาย"\nprint(name)\nผลลัพธ์:\nสมชาย', type: 'code' },
    { lesson_id: 1, order: 2, title: 'สไลด์ข้อความ', content: 'ข้อความธรรมดา', type: 'text' },
    { lesson_id: 1, order: 2, title: 'สไลด์ข้อความ', content: 'ข้อความธรรมดา', type: 'text' },
  ],
  questions: [
    { lesson_id: 1, quiz_type: 'pre', order: 1, text: 'เลือกคำตอบ', type: 'choice', correct_answer: 'ถูก', choices: ['ถูก', 'ผิด', '3'] },
    { lesson_id: 1, quiz_type: 'pre', order: 2, text: 'พิมพ์ข้อความ', type: 'fill', correct_answer: 'ราคารวม: 200 บาท', choices: [] },
  ],
  dialogues: [
    { lesson_id: 1, story: true, exercise_order: '1A', order: 0, branch_key: 'default', phase: 'pre_submit', text: 'สวัสดีครับ', buttons: [{ order: 1, text: 'ต่อไป' }, { order: 2, text: '7' }] },
    { lesson_id: 1, story: false, exercise_order: '1A', order: 0, branch_key: 'default', phase: 'pre_submit', text: 'โจทย์ที่ 1', buttons: [] },
  ],
  placement: [{ text: 'คำถามวัดระดับ', choices: ['ตัวเลือกหนึ่ง', '{}'] }],
  survey: [{ key: 'goal', title: 'เป้าหมาย', description: null, options: [{ key: 'web', text: 'เว็บ', description: 'สร้างเว็บ' }] }],
  locations: [{ key: 'lab', name: 'ห้องเรียน', description: null }],
  npcs: [{ key: 'sys', name: 'System', description: 'ระบบ' }],
});

let splitCodeSlide;
test.before(async () => {
  ({ splitCodeSlide } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'codeSlide.js')).href));
});

// Every empty-string English field gets a plain English word. `th` is left alone.
const fillEnglish = (value, key = '') => {
  if (Array.isArray(value)) return value.map((v) => fillEnglish(v, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'th' ? v : fillEnglish(v, k)]));
  }
  return value === '' ? 'English.' : value;
};
const thaiValues = (value, out = []) => {
  if (typeof value === 'string') { if (/[฀-๿]/.test(value)) out.push(value); }
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => thaiValues(v, out));
  return out;
};
const dump = (options) => buildDump(rows(), options);
const asFiles = (files) => files.map((f) => ({ name: f.name, json: f.json }));
const check = (files, only = null) => checkContent({ rows: rows(), files, splitCodeSlide, only }).problems;

test('the skeleton has every key and only coverage problems while the English is empty', () => {
  const files = dump({ world: true });
  assert.deepEqual(files.map((f) => f.name), ['lesson-1-1.json', 'lesson-1-2.json', 'placement.json', 'survey.json', 'mini-game-world.json']);
  const problems = check(asFiles(files));
  assert.deepEqual([...new Set(problems.map((p) => p.check))], ['coverage']);
});

test('the Thai sits in `th`, code-only choices and buttons are left out, the story flag is carried', () => {
  const [lesson] = dump();
  const json = lesson.json;
  assert.equal(json.th.content, 'เนื้อหาบท');
  assert.equal(json.slides.length, 2, 'identical duplicate slides are one entry');
  assert.equal(json.slides[0].th.slide_type, 'code');
  assert.deepEqual(Object.keys(json.questions[0].choices), ['ถูก', 'ผิด']);
  assert.equal(json.questions[0].th.correct_answer, 'ถูก');
  assert.equal(json.questions[1].th.correct_answer, 'ราคารวม: 200 บาท');
  assert.equal(json.dialogues[0].story, true);
  assert.equal(json.dialogues[1].story, undefined);
  assert.deepEqual(json.dialogues[0].choices, [{ order: 1, text: '', th: 'ต่อไป' }]);
});

test('a filled skeleton, `th` still in it, passes the check with 0 problems', () => {
  const filled = fillEnglish(dump({ world: true }).map((f) => ({ name: f.name, json: f.json })));
  // The check wants real English where the Thai has a code slide, a fill answer and a story line.
  const lesson = filled[0].json;
  lesson.slides[0].content = 'Explain this example.\nExample code:\nname = "สมชาย"\nprint(name)\nOutput:\nสมชาย';
  lesson.questions[1].text = 'Type exactly ราคารวม: 200 บาท to continue';
  assert.deepEqual(check(filled), []);
});

test('the loader ignores `th`: nothing Thai from it reaches a query', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'content-en-dump-test-'));
  try {
    const filled = fillEnglish(dump({ world: true }).map((f) => ({ name: f.name, json: f.json })));
    for (const f of filled) fs.writeFileSync(path.join(dir, f.name), JSON.stringify(f.json), 'utf8');
    const queries = [];
    const db = { query: async (sql, params = []) => { queries.push({ sql, params }); return [[]]; } };
    await migrateContentEn(db, dir);
    const writes = queries.filter((q) => /^\s*UPDATE/i.test(q.sql));
    assert.ok(writes.length > 10);
    // The only Thai a query may carry is a key (a title, a choice_text, a question text).
    const keys = new Set([TITLE, 'ถูก', 'ผิด', 'ต่อไป', 'คำถามวัดระดับ', 'ตัวเลือกหนึ่ง']);
    const sent = writes.flatMap((q) => q.params).filter((p) => typeof p === 'string' && /[฀-๿]/.test(p));
    for (const p of sent) assert.ok(keys.has(p) || p === 'บทที่สอง', `unexpected Thai parameter ${p}`);
    // `th` carried the Thai text of these; none of them is ever a written value.
    const theirs = thaiValues(filled.map((f) => f.json)).filter((v) => !keys.has(v));
    assert.ok(theirs.length > 5);
    for (const v of theirs) assert.ok(!sent.includes(v), `a Thai reference text was sent: ${v}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
