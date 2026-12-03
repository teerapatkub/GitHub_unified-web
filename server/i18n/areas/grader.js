// Learner-facing server messages: grader.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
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
  // The output matches, but the task's own steps were not followed: the
  // solution prints {expected} times and the answer {actual} (bug report L15).
  'grader.printCount': {
    th: 'ผลลัพธ์ตรงกับคำตอบ แต่โจทย์ให้ใช้ print {expected} ครั้ง ส่วนโค้ดนี้ใช้ {actual} ครั้ง ลองเขียนตามที่โจทย์บอกดูนะ',
    en: 'The output matches the answer, but the task asks you to use print {expected} times and this code uses it {actual} times. Try following the steps in the task.',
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
  'grader.timedOut': {
    th: 'โค้ดรันไม่จบภายในเวลาที่กำหนด',
    en: 'The code did not finish within the time limit.',
  },
  'grader.runError': { th: 'โค้ดรันแล้วเกิดข้อผิดพลาด', en: 'The code raised an error when it ran.' },
};
