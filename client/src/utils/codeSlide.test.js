import test from 'node:test';
import assert from 'node:assert/strict';

import { splitCodeSlide } from './codeSlide.js';

test('plain code stays as code with no explanation', () => {
  const content = '# comment\r\nx = 10  # set x\r\nprint(x)';
  assert.deepEqual(splitCodeSlide(content), {
    intro: '',
    code: '# comment\nx = 10  # set x\nprint(x)',
    output: '',
  });
});

test('explanation, example label and expected output are split apart', () => {
  const content = [
    'ลองมาดูคำสั่งแรกที่เรานิยมเขียนกัน นั่นคือคำสั่งแสดงข้อความออกทางหน้าจอค่ะ',
    '',
    'ตัวอย่างโค้ด:',
    'print("Hello, Python!")',
    '',
    'ผลลัพธ์ที่ได้:',
    'Hello, Python!',
  ].join('\r\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: 'ลองมาดูคำสั่งแรกที่เรานิยมเขียนกัน นั่นคือคำสั่งแสดงข้อความออกทางหน้าจอค่ะ',
    code: 'print("Hello, Python!")',
    output: 'Hello, Python!',
  });
});

test('fenced python blocks are the code and the rest is explanation', () => {
  const content = [
    'หากต้องการเขียนเงื่อนไขอย่างง่าย สามารถใช้โครงสร้าง:',
    '`ค่าเมื่อ True if เงื่อนไข else ค่าเมื่อ False`',
    '',
    'ตัวอย่าง:',
    '```python',
    'age = 20',
    'status = "Adult" if age >= 18 else "Minor"',
    'print(status)  # ผลลัพธ์: Adult',
    '```',
  ].join('\n');
  const parts = splitCodeSlide(content);
  assert.equal(parts.code, 'age = 20\nstatus = "Adult" if age >= 18 else "Minor"\nprint(status)  # ผลลัพธ์: Adult');
  assert.equal(parts.intro, 'หากต้องการเขียนเงื่อนไขอย่างง่าย สามารถใช้โครงสร้าง:\n`ค่าเมื่อ True if เงื่อนไข else ค่าเมื่อ False`\n\nตัวอย่าง:');
  assert.equal(parts.output, '');
});

test('a Thai explanation line before unlabelled code is moved out of the code', () => {
  const content = [
    'Python มี built-in methods สำหรับจัดการ String มากมาย:',
    '',
    'text = "  python  "',
    'print(text.upper())       # แปลงเป็นตัวพิมพ์ใหญ่',
  ].join('\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: 'Python มี built-in methods สำหรับจัดการ String มากมาย:',
    code: 'text = "  python  "\nprint(text.upper())       # แปลงเป็นตัวพิมพ์ใหญ่',
    output: '',
  });
});

test('a Thai label between two code parts becomes a comment', () => {
  const content = [
    'ตัวอย่างที่ถูกต้อง:',
    'my_score = 100',
    '',
    'ตัวอย่างที่ผิด (รันแล้ว Error):',
    '2total = 50       # ผิด',
  ].join('\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: 'ตัวอย่างที่ถูกต้อง:',
    code: 'my_score = 100\n\n# ตัวอย่างที่ผิด (รันแล้ว Error):\n2total = 50       # ผิด',
    output: '',
  });
});

test('Thai text inside a string literal is still code', () => {
  const content = 'name = input("กรุณากรอกชื่อของคุณ: ")\nprint("สวัสดีคุณ", name)';
  assert.equal(splitCodeSlide(content).code, content);
  assert.equal(splitCodeSlide(content).intro, '');
});

// English slides use the labels `Example code:` and `Output...:` (see codeSlide.js).
test('English explanation, example label and expected output are split apart', () => {
  const content = [
    "Let's look at the first command most people write: it shows a message on the screen.",
    '',
    'Example code:',
    'print("Hello, Python!")',
    '',
    'Output:',
    'Hello, Python!',
  ].join('\r\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: "Let's look at the first command most people write: it shows a message on the screen.",
    code: 'print("Hello, Python!")',
    output: 'Hello, Python!',
  });
});

test('English output label may carry a few words before the colon', () => {
  const content = 'Add two numbers.\nExample code:\nprint(1 + 2)\nOutput shown:\n3';
  assert.deepEqual(splitCodeSlide(content), { intro: 'Add two numbers.', code: 'print(1 + 2)', output: '3' });
});

test('an English explanation line before unlabelled code is moved out of the code', () => {
  const content = [
    'Python has many built-in methods for working with strings:',
    '',
    'text = "  python  "',
    'print(text.upper())       # convert to upper case',
  ].join('\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: 'Python has many built-in methods for working with strings:',
    code: 'text = "  python  "\nprint(text.upper())       # convert to upper case',
    output: '',
  });
});

test('an English label between two code parts becomes a comment', () => {
  const content = ['Correct example:', 'my_score = 100', '', 'Wrong example (raises an Error):', '2total = 50  # invalid'].join('\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: 'Correct example:',
    code: 'my_score = 100\n\n# Wrong example (raises an Error):\n2total = 50  # invalid',
    output: '',
  });
});

test('English prose detection does not swallow real Python lines', () => {
  const content = ['for item in items:', '    print(item)', 'if x in y:', '    pass', 'True and False', 'Dog = "a b c"'].join('\n');
  assert.equal(splitCodeSlide(content).intro, '');
  assert.equal(splitCodeSlide(content).code, content);
});

test('capitalised calls stay code; parenthetical and colon lines stay prose', () => {
  for (const line of ['Student("A", 20, "B")', 'Point(1, 2, 3)', 'Counter(a, b, c)', 'print("Hello, world")']) {
    assert.deepEqual(splitCodeSlide(line), { intro: '', code: line, output: '' }, line);
  }
  const prose = splitCodeSlide('Wrong example (raises an Error):\nx = 1');
  assert.equal(prose.intro, 'Wrong example (raises an Error):');
  assert.equal(prose.code, 'x = 1');
  assert.equal(splitCodeSlide('Result:\nx = 1').intro, 'Result:');
});

test('English fenced blocks split like Thai ones', () => {
  const content = ['Use a conditional expression:', '```python', 'age = 20', 'print("Adult" if age >= 18 else "Minor")', '```', 'Output:', 'Adult'].join('\n');
  assert.deepEqual(splitCodeSlide(content), {
    intro: 'Use a conditional expression:',
    code: 'age = 20\nprint("Adult" if age >= 18 else "Minor")',
    output: 'Adult',
  });
});


test('empty content gives empty parts', () => {
  assert.deepEqual(splitCodeSlide(null), { intro: '', code: '', output: '' });
});
