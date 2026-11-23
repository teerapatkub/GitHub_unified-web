// Learner-facing server messages: promotion.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'promotion.topLevel': {
    th: 'คุณอยู่ระดับสูงสุดแล้ว ไม่มีด่านเลื่อนขั้นให้สอบ',
    en: 'You are already at the highest level. There is no promotion exam left to take.',
  },
  'promotion.loadFailed': { th: 'โหลดแบบทดสอบเลื่อนขั้นไม่สำเร็จ', en: 'Could not load the promotion exam.' },
  'promotion.needAnswers': { th: 'ต้องส่งคำตอบมาด้วย', en: 'Send your answers.' },
  'promotion.wrongExam': {
    th: 'แบบทดสอบนี้ไม่ตรงกับระดับปัจจุบันของคุณ กรุณาโหลดหน้าใหม่',
    en: 'This exam does not match your current level. Please reload the page.',
  },
  'promotion.failedScore': {
    th: 'ได้ {score} จาก {total} ข้อ ต้องได้อย่างน้อย {pass} ข้อจึงจะผ่าน ลองทบทวนแล้วสอบใหม่ได้',
    en: 'You got {score} of {total} correct. You need at least {pass} to pass. Review and try again.',
  },
  'promotion.levelChanged': {
    th: 'ระดับของคุณเปลี่ยนไประหว่างสอบ กรุณาโหลดหน้าใหม่',
    en: 'Your level changed while you were taking the exam. Please reload the page.',
  },
  'promotion.passed': {
    th: 'ผ่านแล้ว! เลื่อนขั้นเป็น {tier} (เลเวล {level})',
    en: 'You passed! Promoted to {tier} (level {level}).',
  },
  'promotion.submitFailed': { th: 'ส่งคำตอบไม่สำเร็จ', en: 'Could not submit your answers.' },
};
