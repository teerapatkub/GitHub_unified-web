import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLumiPrompt, lumiLanguage } from './lumiPrompt.js';

const THAI = /[฀-๿]/;
const question = { title: 'Greeting', description: ['Print Hello', 'Then the name'], level: 3, code: 'print("hi")', userText: 'Why?' };

test('Thai is the prompt it always was, byte for byte', () => {
  const [system, user] = buildLumiPrompt({ lang: 'th', ...question });
  assert.equal(system.role, 'system');
  assert.equal(system.content, [
    'คุณคือ Lumi ผู้ช่วยสอน Python ของผู้เรียนที่เพิ่งเริ่มต้น ตอบเป็นภาษาไทย สั้น ตรงประเด็น',
    'ตอบเรื่องโจทย์ข้อนี้โดยตรง ถ้าผู้เรียนขอให้เขียนโค้ดให้ อย่าเฉลยทั้งข้อ แต่ให้ชี้บรรทัดในโค้ดของผู้เรียนที่ทำให้ผลลัพธ์ผิด บอกเหตุผลสั้นๆ และบอกแนวทางแก้',
    'โจทย์: Greeting',
    'คำอธิบายโจทย์:\nPrint Hello\nThen the name',
    'ระดับของผู้เรียน: 3',
    'โค้ดล่าสุดของผู้เรียน:\nprint("hi")',
  ].join('\n'));
  assert.deepEqual(user, { role: 'user', content: 'Why?' });
});

test('no language, or any language but English, is Thai', () => {
  for (const lang of [undefined, '', 'th', 'th-TH', 'fr']) {
    assert.match(buildLumiPrompt({ lang, userText: 'x' })[0].content, /ตอบเป็นภาษาไทย/, String(lang));
  }
});

test('English asks for English and carries no Thai instruction', () => {
  for (const lang of ['en', 'en-US']) {
    const [system] = buildLumiPrompt({ lang, ...question });
    assert.match(system.content, /Answer in English/);
    assert.match(system.content, /Problem: Greeting/);
    assert.match(system.content, /Problem description:\nPrint Hello\nThen the name/);
    assert.match(system.content, /Learner's level: 3/);
    assert.match(system.content, /latest code:\nprint\("hi"\)/);
    assert.doesNotMatch(system.content, THAI);
  }
});

test('both languages keep the same shape: history, code limit, no full solution', () => {
  const history = [
    { role: 'user', text: 'a' }, { role: 'ai', text: 'b' }, { role: 'ai', text: 'pending', pending: true },
  ];
  for (const lang of ['th', 'en']) {
    const messages = buildLumiPrompt({ lang, history, code: 'x'.repeat(5000), userText: 'next' });
    assert.deepEqual(messages.slice(1).map((m) => m.role), ['user', 'assistant', 'user']);
    assert.ok(messages[0].content.length < 5000 + 600);
  }
  assert.match(buildLumiPrompt({ lang: 'en', userText: 'x' })[0].content, /don't give the whole solution/);
});

test('lumiLanguage reads locales the way the server header does', () => {
  assert.equal(lumiLanguage('en-GB'), 'en');
  assert.equal(lumiLanguage('th'), 'th');
  assert.equal(lumiLanguage(undefined), 'th');
});

test('the expected output goes in when the page knows it, in either language', () => {
  const [th] = buildLumiPrompt({ lang: 'th', ...question, expected: '43.98' });
  assert.match(th.content, /ผลลัพธ์ที่โจทย์ต้องการ:\n43\.98/);
  const [en] = buildLumiPrompt({ lang: 'en', ...question, expected: '43.98' });
  assert.match(en.content, /The output the problem wants:\n43\.98/);
  assert.doesNotMatch(en.content, THAI);
  assert.doesNotMatch(buildLumiPrompt({ lang: 'th', ...question })[0].content, /ผลลัพธ์ที่โจทย์ต้องการ/);
});
