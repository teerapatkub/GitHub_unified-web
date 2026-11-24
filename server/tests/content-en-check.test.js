// Proves each of the eight checks in scripts/content-en-check.js fires on the
// defect it exists for, and stays quiet on a correct translation. Synthetic rows
// and files, no database: the check functions are pure.
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { checkContent, COLUMN_LIMIT, commentFree, splitComments, parseOnly } = require('../scripts/content-en-check');

const TITLE = 'บทที่หนึ่ง';
const CODE_TH = 'อธิบายตัวอย่างนี้\nตัวอย่างโค้ด:\nname = "สมชาย"\nprint(len(name))\nผลลัพธ์:\n5';
const CODE_EN = 'Here is the example.\nExample code:\nname = "สมชาย"\nprint(len(name))\nOutput:\n5';

const rows = () => ({
  lessons: [{ lesson_id: 1, title: TITLE, content: null, file: 'lesson-1-1.json' }],
  slides: [
    { lesson_id: 1, order: 1, title: 'สไลด์โค้ด', content: CODE_TH, type: 'code' },
    { lesson_id: 1, order: 2, title: 'สไลด์ข้อความ', content: 'ข้อความธรรมดา', type: 'text' },
  ],
  questions: [
    { lesson_id: 1, quiz_type: 'pre', order: 1, text: 'เลือกคำตอบ', type: 'choice', correct_answer: 'ถูก', choices: ['ถูก', 'ผิด', '3'] },
    { lesson_id: 1, quiz_type: 'pre', order: 2, text: 'พิมพ์ข้อความ', type: 'fill', correct_answer: 'ราคารวม: 200 บาท', choices: [] },
  ],
  dialogues: [
    { lesson_id: 1, story: true, exercise_order: '1A', order: 0, branch_key: 'default', phase: 'pre_submit', text: 'สวัสดีครับ', buttons: [{ order: 1, text: 'ต่อไป' }] },
  ],
  placement: [{ text: 'คำถามวัดระดับ', choices: ['ตัวเลือกหนึ่ง', '{}'] }],
  survey: [{ key: 'goal', title: 'เป้าหมาย', description: null, options: [{ key: 'web', text: 'เว็บ', description: null }] }],
  locations: [{ key: 'lab', name: 'ห้องเรียน', description: null }],
  npcs: [{ key: 'sys', name: 'System', description: 'ระบบ' }],
});

// A complete, correct set of English files for rows().
const goodFiles = () => [
  {
    name: 'lesson-1-1.json',
    json: {
      lesson_title_th: TITLE,
      slides: [
        { order: 1, title: 'Code slide', content: CODE_EN },
        { order: 2, title: 'Text slide', content: 'Plain text.' },
      ],
      questions: [
        { order: 1, quiz_type: 'pre', text: 'Pick the answer', choices: { ถูก: 'Right', ผิด: 'Wrong' } },
        { order: 2, quiz_type: 'pre', text: 'Type exactly ราคารวม: 200 บาท to continue' },
      ],
      dialogues: [
        { story: true, exercise_order: '1A', order: 0, text: 'Hello', choices: [{ order: 1, text: 'Next' }] },
      ],
    },
  },
  { name: 'placement.json', json: { questions: [{ question_text_th: 'คำถามวัดระดับ', text: 'Level question', choices: { ตัวเลือกหนึ่ง: 'Option one' } }] } },
  { name: 'survey.json', json: { questions: [{ question_key: 'goal', title: 'Goal', options: [{ option_key: 'web', option_text: 'Web' }] }] } },
  { name: 'mini-game-world.json', json: { locations: [{ location_key: 'lab', name: 'Classroom' }], npcs: [{ npc_key: 'sys', description: 'System' }] } },
];

let splitCodeSlide;
test.before(async () => {
  ({ splitCodeSlide } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'client', 'src', 'utils', 'codeSlide.js')).href));
});

const run = (files, extra = {}) => checkContent({ rows: extra.rows || rows(), files, splitCodeSlide, only: extra.only || null }).problems;
const withLesson = (change) => {
  const files = goodFiles();
  change(files[0].json);
  return files;
};
const checks = (problems) => [...new Set(problems.map((p) => p.check))].sort();

test('a correct translation has no problems', () => {
  assert.deepEqual(run(goodFiles()), []);
});

test('8 length: English longer than its VARCHAR column', () => {
  // The limits come from the loader's own column list, not a copy of it.
  assert.deepEqual(
    [...COLUMN_LIMIT].sort(),
    [
      ['advanced_validation_choices.choice_text_en', 500],
      ['lesson_slides.slide_title_en', 255],
      ['mini_game_locations.name_en', 100],
      ['mini_game_npcs.name_en', 100],
      ['question_choices.choice_text_en', 255],
      ['survey_options.option_text_en', 100],
    ],
  );
  const long = (n) => 'a'.repeat(n);
  const lengthProblems = (files) => run(files).filter((p) => p.check === 'length');

  // At the limit is fine; one over is reported, with the file and where.
  const edit = (change) => {
    const files = goodFiles();
    change(files);
    return lengthProblems(files);
  };
  assert.deepEqual(edit((f) => { f[0].json.slides[0].title = long(255); }), []);
  const slide = edit((f) => { f[0].json.slides[0].title = long(256); });
  assert.equal(slide.length, 1);
  assert.equal(slide[0].file, 'lesson-1-1.json');
  assert.match(slide[0].message, /256 characters.*lesson_slides\.slide_title_en.*255/);
  assert.equal(edit((f) => { f[0].json.questions[0].choices['ถูก'] = long(256); }).length, 1);
  assert.equal(edit((f) => { f[1].json.questions[0].choices['ตัวเลือกหนึ่ง'] = long(501); }).length, 1);
  assert.deepEqual(edit((f) => { f[1].json.questions[0].choices['ตัวเลือกหนึ่ง'] = long(500); }), []);
  assert.equal(edit((f) => { f[2].json.questions[0].options[0].option_text = long(101); }).length, 1);
  assert.equal(edit((f) => { f[3].json.locations[0].name = long(101); }).length, 1);
  // A TEXT column has no limit, and the Thai side of a character count is by character.
  assert.deepEqual(edit((f) => { f[0].json.slides[0].content = `${CODE_EN}\n${long(5000)}`; }).length, 0);
  assert.deepEqual(edit((f) => { f[0].json.slides[0].title = '😀'.repeat(255); }), []);
});

test('1 coverage: a seeded Thai row without English', () => {
  const problems = run(goodFiles().slice(1));
  assert.deepEqual(checks(problems), ['coverage']);
  const text = problems.map((p) => `${p.file} ${p.where}`).join('\n');
  for (const part of ['lesson-1-1.json lesson 1 slide 1', 'lesson 1 question pre|1', 'lesson 1 dialogue story\|1A\|0']) assert.match(text, new RegExp(part));
  // Code-only choices ("3", "{}") need nothing.
  assert.doesNotMatch(text, /"3"|"\{\}"/);
  // Each part of the other files is covered too.
  assert.ok(run([]).some((p) => p.file === 'survey.json'));
  assert.ok(run([]).some((p) => p.file === 'mini-game-world.json'));
  assert.ok(run([]).some((p) => p.file === 'placement.json'));
});

test('1 coverage: a blank string counts as missing', () => {
  const problems = run(withLesson((j) => { j.slides[1].content = '   '; }));
  assert.deepEqual(checks(problems), ['coverage']);
});

test('2 code-slide: changed code', () => {
  const files = withLesson((j) => { j.slides[0].content = CODE_EN.replace('"สมชาย"', '"Somchai"'); });
  const problems = run(files);
  assert.deepEqual(checks(problems), ['code-slide']);
  assert.match(problems[0].message, /code line 1/);
});

test('2 code-slide: translated # comment lines are allowed', () => {
  const rowsWithComments = rows();
  rowsWithComments.slides[0].content = 'อธิบาย\nตัวอย่างโค้ด:\n# พิมพ์ชื่อ\nprint("a")';
  const files = withLesson((j) => { j.slides[0].content = 'Explain this example.\nExample code:\n# print the name\nprint("a")'; });
  assert.deepEqual(run(files, { rows: rowsWithComments }), []);
});

const slideCase = (th, en) => {
  const r = rows();
  r.slides[0].content = `อธิบายตัวอย่างนี้\nตัวอย่างโค้ด:\n${th}`;
  return run(withLesson((j) => { j.slides[0].content = `Here is the example.\nExample code:\n${en}`; }), { rows: r });
};

test('2 code-slide: a translated trailing comment is allowed', () => {
  assert.deepEqual(slideCase('x = 5  # เก็บอายุ\nprint(x)', 'x = 5  # store the age\nprint(x)'), []);
  // The comment may disappear or be added; the code is what counts.
  assert.deepEqual(slideCase('x = 5  # เก็บอายุ', 'x = 5'), []);
});

test('2 code-slide: a # inside a string is code, not a comment', () => {
  assert.equal(commentFree('print("#1")  # แรก'), 'print("#1")');
  assert.equal(commentFree('print(\'a#b\', "it\'s #")  # x'), 'print(\'a#b\', "it\'s #")');
  assert.equal(commentFree('s = f"{x}#"\n# whole line\ny = 1'), 's = f"{x}#"\ny = 1');
  // Changing the string literal still fails.
  const problems = slideCase('print("#1")  # แรก', 'print("#2")  # first');
  assert.deepEqual(checks(problems), ['code-slide']);
});

test('2 code-slide: a # inside a triple-quoted string is code', () => {
  const src = 's = """line one\n# not a comment\nend"""  # หมายเหตุ\nprint(s)';
  assert.equal(commentFree(src), 's = """line one\n# not a comment\nend"""\nprint(s)');
  assert.equal(commentFree("t = '''a # b'''"), "t = '''a # b'''");
  assert.equal(commentFree('u = "a\\"#b"  # c'), 'u = "a\\"#b"');
});

test('2 code-slide: the client shows triple-quoted prose lines as # lines; those may be translated', () => {
  // The Thai docstring text is displayed as "# ..." lines by the client splitter.
  assert.deepEqual(slideCase('"""\nนี่คือ Comment\n"""', '"""\nThis is a comment\n"""'), []);
  assert.equal(commentFree('s = """a\n# b\n"""', { docLines: true }), 's = """a\n"""');
});

test('splitComments: an escaped quote does not end the string, in strict and docLines mode', () => {
  const src = 'u = "a\\"#b"  # note';
  for (const options of [undefined, { docLines: true }]) {
    const { code, comments } = splitComments(src, options);
    assert.equal(code, 'u = "a\\"#b"');
    assert.deepEqual(comments, ['# note']);
  }
});

test('splitComments: a # in an f-string is code, in strict and docLines mode', () => {
  const src = 'print(f"{x} #1")  # count';
  for (const options of [undefined, { docLines: true }]) {
    const { code, comments } = splitComments(src, options);
    assert.equal(code, 'print(f"{x} #1")');
    assert.deepEqual(comments, ['# count']);
  }
});

test('splitComments: a line starting with # inside """...""" is code in strict mode and a comment in docLines mode', () => {
  const src = 's = """a\n# b\nc"""\nprint(s)';
  const strict = splitComments(src);
  assert.equal(strict.code, src);
  assert.deepEqual(strict.comments, []);
  const docLines = splitComments(src, { docLines: true });
  assert.equal(docLines.code, 's = """a\nc"""\nprint(s)');
  assert.deepEqual(docLines.comments, ['# b']);
  // Only a # at the start of a line counts: one after text stays inside the string.
  assert.deepEqual(splitComments('s = """a # b\nc"""', { docLines: true }).comments, []);
});

test('2 code-slide: a translated trailing comment passes while a changed string fails', () => {
  assert.deepEqual(slideCase('print("สวัสดี")  # ทักทาย', 'print("สวัสดี")  # greet'), []);
  const problems = slideCase('print("สวัสดี")  # ทักทาย', 'print("Hello")  # greet');
  assert.deepEqual(checks(problems), ['code-slide']);
});

test('4 stray-thai: Thai left in a trailing comment is stray', () => {
  const problems = slideCase('x = 5  # เก็บอายุ', 'x = 5  # เก็บอายุ');
  assert.deepEqual(checks(problems), ['stray-thai']);
});

test('3 fill-answer: the Thai answer must appear in the English question', () => {
  const files = withLesson((j) => { j.questions[1].text = 'Type the total price'; });
  const problems = run(files);
  assert.deepEqual(checks(problems), ['fill-answer']);
  assert.match(problems[0].message, /ราคารวม: 200 บาท/);
});

test('4 stray-thai: Thai in English text, but not in code or the required string', () => {
  const stray = (change) => checks(run(withLesson(change)));
  assert.deepEqual(stray((j) => { j.slides[1].content = 'Plain ข้อความ text.'; }), ['stray-thai']);
  assert.deepEqual(stray((j) => { j.slides[0].title = 'สไลด์'; }), ['stray-thai']);
  assert.deepEqual(stray((j) => { j.questions[0].choices['ถูก'] = 'ถูก'; }), ['stray-thai']);
  assert.deepEqual(stray((j) => { j.dialogues[0].text = 'Hello สวัสดี'; }), ['stray-thai']);
  assert.deepEqual(stray((j) => { j.dialogues[0].choices[0].text = 'ต่อไป'; }), ['stray-thai']);
  // A comment line in a code slide is prose, so Thai there is stray too.
  assert.deepEqual(stray((j) => { j.slides[0].content = CODE_EN.replace('name =', '# ชื่อ\nname ='); }), ['stray-thai']);
  // Allowed: backticks, fenced code, code lines, output.
  assert.deepEqual(stray((j) => { j.slides[1].content = 'Run `print("สวัสดี")` now.'; }), []);
  assert.deepEqual(stray((j) => { j.slides[1].content = 'Run:\n```\nprint("สวัสดี")\n```'; }), []);
});

test('4 stray-thai: quoted Thai passes only when the Thai source has the same quoted string', () => {
  const sourced = rows();
  sourced.slides[1].content = 'พิมพ์ "สวัสดีชาวโลก" ออกมา';
  sourced.dialogues[0].text = 'พิมพ์ “สวัสดีชาวโลก”';
  const files = (slide, dialogue) => withLesson((j) => { j.slides[1].content = slide; j.dialogues[0].text = dialogue; });
  // The same quoted string is in the source: program output kept as it is.
  assert.deepEqual(run(files('Print "สวัสดีชาวโลก" on screen.', 'Print “สวัสดีชาวโลก” now'), { rows: sourced }), []);
  // A quoted Thai sentence that is not in the source is an untranslated sentence.
  const bad = run(files('Print "ยังไม่ได้แปล" on screen.', 'Print “ยังไม่ได้แปล” now'), { rows: sourced });
  assert.deepEqual(checks(bad), ['stray-thai']);
  assert.equal(bad.length, 2);
  // With the default rows (no such string in the source) quoted Thai also fails.
  assert.deepEqual(checks(run(withLesson((j) => { j.dialogues[0].text = 'Type print("สวัสดี") now'; }))), ['stray-thai']);
  // A fill answer in quotes is allowed by check 3.
  assert.deepEqual(run(withLesson((j) => { j.questions[1].text = 'Type "ราคารวม: 200 บาท" exactly'; })), []);
});

test('5 choice-key: a choices key must be the exact Thai choice_text', () => {
  const files = withLesson((j) => { j.questions[0].choices = { 'ถูก ': 'Right', ผิด: 'Wrong' }; });
  const problems = run(files);
  assert.ok(checks(problems).includes('choice-key'));
  assert.match(problems.find((p) => p.check === 'choice-key').message, /not the Thai choice_text/);
  const placement = goodFiles();
  placement[1].json.questions[0].choices = { ตัวเลือกสอง: 'Option two' };
  assert.ok(run(placement).some((p) => p.check === 'choice-key' && p.file === 'placement.json'));
});

test('6 structure: English prose the client splitter would read as code', () => {
  const structure = (content, thai = CODE_TH) => {
    const rowsX = rows();
    rowsX.slides[0].content = thai;
    return run(withLesson((j) => { j.slides[0].content = content; }), { rows: rowsX }).filter((p) => p.check === 'structure');
  };
  // A sentence naming len() ahead of the code: read as code, intro vanishes.
  const intro = structure(CODE_EN.replace('Here is the example.', 'Here the len() function counts letters.'));
  assert.equal(intro.length, 1);
  assert.match(intro[0].message, /intro\/code\/output = 1\/1\/1 .* 0\/1\/1/);
  // The same inside the code part: a prose line with a double-quoted word.
  const inCode = structure(CODE_EN.replace('print(len(name))', 'print(len(name))\nNote that "name" holds text here'));
  assert.equal(inCode.length, 1);
  assert.match(inCode[0].message, /reads this English line as code/);
  // The Output block must be identical (it is real output).
  const output = structure(CODE_EN.replace('\n5', '\nfive'));
  assert.equal(output.length, 1);
  assert.match(output[0].message, /Output block/);
  // Without the Output label, the structure differs.
  assert.equal(structure(CODE_EN.replace('Output:', 'Result below')).length, 1);
});

test('7 unknown-key: entries that match no seeded row', () => {
  const unknown = (change) => run(withLesson(change)).filter((p) => p.check === 'unknown-key');
  assert.equal(unknown((j) => { j.lesson_title_th = 'ไม่มีบทนี้'; }).length, 1);
  assert.equal(unknown((j) => { j.slides.push({ order: 9, title: 'x', content: 'y' }); }).length, 1);
  assert.equal(unknown((j) => { j.questions.push({ order: 7, quiz_type: 'post', text: 'x' }); }).length, 1);
  assert.equal(unknown((j) => { j.dialogues[0].branch_key = 'typo'; }).length, 1);
  assert.equal(unknown((j) => { j.dialogues[0].choices.push({ order: 4, text: 'Extra' }); }).length, 1);
  assert.equal(unknown((j) => { delete j.dialogues[0].exercise_order; }).length >= 1, true);
  assert.equal(unknown((j) => { j.slides.push({ order: 1, title: 'again', content: 'again' }); }).length, 1);
  const other = goodFiles();
  other[1].json.questions[0].question_text_th = 'พิมพ์ผิด';
  other[2].json.questions[0].question_key = 'gaol';
  other[2].json.questions[0].options.push({ option_key: 'nope', option_text: 'x' });
  other[3].json.locations.push({ location_key: 'moon', name: 'Moon' });
  other[3].json.npcs.push({ npc_key: 'ghost', name: 'Ghost' });
  const files = new Set(run(other).filter((p) => p.check === 'unknown-key').map((p) => p.file));
  assert.deepEqual([...files].sort(), ['mini-game-world.json', 'placement.json', 'survey.json']);
  // A file name the loader would never read.
  const renamed = goodFiles();
  renamed[0].name = 'lesson-1.json';
  assert.ok(run(renamed).some((p) => p.check === 'unknown-key' && p.file === 'lesson-1.json'));
  // Broken JSON is reported, not thrown.
  assert.ok(run([{ name: 'survey.json', json: null, error: 'Unexpected token' }]).some((p) => /not valid JSON/.test(p.message)));
});

test('a story line and an exercise line may share a key; the story flag tells them apart', () => {
  const both = rows();
  both.dialogues.push({ lesson_id: 1, story: false, exercise_order: '1A', order: 0, branch_key: 'default', phase: 'pre_submit', text: 'โจทย์ข้อหนึ่ง', buttons: [] });
  const entry = (j) => j.dialogues.push({ exercise_order: '1A', order: 0, text: 'Exercise line' });
  // Without the exercise entry the exercise row has no English.
  assert.ok(run(goodFiles(), { rows: both }).some((p) => p.check === 'coverage' && /dialogue exercise\|1A/.test(p.where)));
  // With it, both are covered and nothing is ambiguous.
  assert.deepEqual(run(withLesson(entry), { rows: both }), []);
  // A story entry written without "story": true matches no story row's kind.
  const wrong = withLesson((j) => { delete j.dialogues[0].story; });
  assert.ok(run(wrong).some((p) => p.check === 'unknown-key'));
});

test('7 unknown-key: duplicate keys with different text', () => {
  const twinQ = rows();
  twinQ.questions.push({ ...twinQ.questions[0], text: 'คำถามอื่น' });
  assert.ok(run(goodFiles(), { rows: twinQ }).some((p) => /two different questions/.test(p.message)));
  const same = rows();
  same.questions.push({ ...same.questions[0] });
  assert.deepEqual(run(goodFiles(), { rows: same }), []);
  const twinL = rows();
  twinL.lessons.push({ lesson_id: 2, title: TITLE, content: 'เนื้อหา', file: 'lesson-1-2.json' });
  assert.ok(run(goodFiles(), { rows: twinL }).some((p) => /two lessons share this Thai title/.test(p.message)));
});

test('rows that share one key are fine when identical, a problem when they differ', () => {
  const twin = rows();
  twin.slides.push({ ...twin.slides[1] });
  assert.deepEqual(run(goodFiles(), { rows: twin }), []);
  twin.slides[2].content = 'ข้อความอื่น';
  assert.ok(run(goodFiles(), { rows: twin }).some((p) => p.check === 'unknown-key' && /share this slide_order/.test(p.message)));
});

test('--only limits the check to the named lessons and files', () => {
  assert.equal(run([], { only: parseOnly('survey.json') }).every((p) => p.file === 'survey.json'), true);
  assert.equal(run([], { only: parseOnly('lesson-1-*') }).every((p) => p.file === 'lesson-1-1.json'), true);
  assert.equal(run([], { only: parseOnly('1') }).every((p) => p.file === 'lesson-1-1.json'), true);
  assert.equal(run([], { only: parseOnly('lesson-2-*') }).length, 0);
});
