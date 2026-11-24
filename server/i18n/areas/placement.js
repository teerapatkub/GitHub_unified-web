// Learner-facing server messages: placement.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'placement.loadFailed': { th: 'โหลดแบบวัดระดับไม่สำเร็จ', en: 'Could not load the placement test.' },
  'placement.saveBeginnerFailed': {
    th: 'บันทึกระดับเริ่มต้นไม่สำเร็จ',
    en: 'Could not save your starting level.',
  },
  'placement.needAnswers': {
    th: 'ต้องส่งตัวเลือกระดับและคำตอบมาด้วย',
    en: 'Send the level option and your answers.',
  },
  'placement.signupOnly': {
    th: 'แบบวัดระดับใช้ได้เฉพาะตอนสมัครบัญชีใหม่',
    en: 'The placement test is only available when you sign up for a new account.',
  },
  'placement.optionNoTest': {
    th: 'ตัวเลือกนี้ไม่ต้องทำแบบวัดระดับ',
    en: 'This option does not need a placement test.',
  },
  'placement.noTest': { th: 'ยังไม่มีแบบวัดระดับในระบบ', en: 'There is no placement test yet.' },
  'placement.failedScore': {
    th: 'ได้ {score} จาก {total} ข้อ ต้องได้อย่างน้อย {pass} ข้อจึงจะผ่าน',
    en: 'You got {score} of {total} correct. You need at least {pass} to pass.',
  },
  'placement.levelChanged': {
    th: 'ระดับของคุณเปลี่ยนไประหว่างทำแบบวัดระดับ กรุณาโหลดหน้าใหม่',
    en: 'Your level changed while you were taking the placement test. Please reload the page.',
  },
  'placement.passed': { th: 'ผ่าน! เริ่มที่เลเวล {level}', en: 'Passed! You start at level {level}.' },
  'placement.submitFailed': { th: 'ส่งคำตอบไม่สำเร็จ', en: 'Could not submit your answers.' },
};
