// Learner-facing server messages, both languages side by side so a missing
// translation is one failing test instead of a Thai sentence on an English
// screen. Keys are grouped by area ('lesson.badId').
const { requestLang } = require('./lang');

const MESSAGES = {
  'lesson.badId': { th: 'รหัสบทเรียนไม่ถูกต้อง', en: 'Invalid lesson id.' },

  // server/problemGrader.js - what the grader itself says, as opposed to the
  // Python error explanations (pythonErrorMessages.mjs).
  'grader.noFunctionName': {
    th: 'ไม่พบชื่อฟังก์ชันของโจทย์ข้อนี้ (โจทย์แบบเรียกฟังก์ชันต้องมี def ในเฉลย)',
    en: 'Could not find the function name for this problem (a function-call problem needs a def in its solution).',
  },
  'grader.noTestCases': { th: 'โจทย์ข้อนี้ยังไม่มี test case', en: 'This problem has no test cases yet.' },
  'grader.didNotFinish': { th: 'โค้ดรันไม่จบ', en: 'The code did not finish running.' },
  'grader.hardcoded': {
    th: 'ผลลัพธ์ตรงกับคำตอบ แต่โค้ดไม่ได้คำนวณจากข้อมูลของโจทย์ (เหมือนพิมพ์คำตอบไว้ตรงๆ) ลองเขียนโค้ดที่ทำตามโจทย์ดูนะ',
    en: 'The output matches the answer, but your code does not work it out from the data in the problem (it looks like the answer is simply printed). Try writing code that follows the problem.',
  },
  'grader.noCode': { th: 'ยังไม่ได้เขียนโค้ด', en: 'No code has been written yet.' },
  'grader.problemNotFound': { th: 'ไม่พบโจทย์', en: 'Problem not found.' },
  'grader.starterUnchanged': {
    th: 'ยังไม่ได้แก้โค้ดตั้งต้นเลย ลองเขียนคำตอบของตัวเองดู',
    en: 'The starter code has not been changed yet. Try writing your own answer.',
  },
  'grader.acceptedWithoutRun': {
    th: 'รับคำตอบไว้โดยไม่ได้รัน เพราะเครื่องนี้ยังไม่มีไลบรารีที่โจทย์ใช้',
    en: 'Your answer was accepted without running it, because this machine does not have the library the problem uses.',
  },
  'grader.syntaxError': { th: 'โค้ดมีข้อผิดพลาดทางไวยากรณ์', en: 'The code has a syntax error.' },
  'grader.timedOut': { th: 'โค้ดรันไม่จบภายในเวลาที่กำหนด', en: 'The code did not finish within the time limit.' },
  'grader.runError': { th: 'โค้ดรันแล้วเกิดข้อผิดพลาด', en: 'The code raised an error when it ran.' },
};

// An unknown key is a programming error. Tests must fail on it; production must
// still answer the player, so it returns the key. node --test sets
// NODE_TEST_CONTEXT in every test process, and NODE_ENV=test covers other runners.
// A production process is never strict, whatever else is set.
const strict = () => process.env.NODE_ENV !== 'production'
  && (process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT));

// langOrReq is 'th' | 'en' or an Express request. {name} is replaced from vars;
// a placeholder with no value is left as written.
function msg(langOrReq, key, vars = {}) {
  const entry = Object.hasOwn(MESSAGES, key) ? MESSAGES[key] : undefined;
  if (!entry) {
    if (strict()) throw new Error(`Unknown message key: ${key}`);
    return key;
  }
  const lang = typeof langOrReq === 'string' ? (langOrReq === 'en' ? 'en' : 'th') : requestLang(langOrReq);
  return entry[lang].replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole));
}

module.exports = { MESSAGES, msg };
