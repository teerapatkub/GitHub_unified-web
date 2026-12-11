// Learner-facing server messages: exercise.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'exercise.notAllPassed': { th: 'ยังผ่านไม่ครบทุกเทสเคส', en: 'You have not passed every test case yet.' },
  'exercise.passedOf': {
    th: 'ผ่าน {passed} จาก {total} เทสเคส',
    en: 'Passed {passed} of {total} test cases.',
  },
  'exercise.problemNotFound': { th: 'ไม่พบโจทย์ข้อนี้', en: 'Could not find this problem.' },
  'exercise.unverifiedAccepted': {
    th: 'โจทย์ข้อนี้ตรวจอัตโนมัติไม่ได้ จึงรับคำตอบไว้',
    en: 'This problem cannot be checked automatically, so your answer was accepted.',
  },
  'exercise.checkFormat': {
    th: 'ตรวจรูปแบบผลลัพธ์และเงื่อนไขในโจทย์อีกครั้ง',
    en: 'Check the output format and the conditions in the problem again.',
  },
  'exercise.routeNotFound': { th: 'ไม่พบข้อมูล', en: 'not found' },
  'exercise.noneForLesson': {
    th: 'ไม่พบแบบฝึกหัดสำหรับบทเรียนนี้',
    en: 'There is no exercise for this lesson yet.',
  },
  'exercise.listFailed': { th: 'โหลดแบบฝึกหัดไม่สำเร็จ', en: 'Error loading exercises' },
  'exercise.notFound': { th: 'ไม่พบแบบฝึกหัด', en: 'Exercise not found' },
  'exercise.badId': { th: 'รหัสแบบฝึกหัดไม่ถูกต้อง', en: 'Invalid exercise id.' },
};
