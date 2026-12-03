// Learner-facing server messages: lesson.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'lesson.badId': { th: 'รหัสบทเรียนไม่ถูกต้อง', en: 'Invalid lesson id.' },
  'lesson.listFailed': { th: 'โหลดรายการบทเรียนไม่สำเร็จ', en: 'Could not load the lesson list.' },
  'lesson.notFound': { th: 'ไม่พบบทเรียนนี้', en: 'Lesson not found.' },
  // An exercise of a lesson the learning page shows locked (lessonAccess.js).
  'lesson.lockedLevel': { th: 'บทนี้ยังล็อกอยู่ ต้องถึงเลเวล {n} ก่อน', en: 'This lesson is locked until level {n}.' },
  'lesson.lockedPrevious': { th: 'บทนี้ยังล็อกอยู่ ทำบทก่อนหน้าให้ผ่านก่อนนะ', en: 'This lesson is locked. Finish the lesson before it first.' },
  'lesson.loadFailed': { th: 'โหลดข้อมูลบทเรียนไม่สำเร็จ', en: 'Could not load the lesson.' },
  'lesson.quizBadPayload': { th: 'ข้อมูลผลแบบทดสอบไม่ถูกต้อง', en: 'Invalid quiz result payload' },
  'lesson.quizBadAnswers': { th: 'คำตอบแบบทดสอบไม่ถูกต้อง', en: 'Invalid quiz answers' },
  'lesson.quizSaveFailed': { th: 'บันทึกผลแบบทดสอบไม่สำเร็จ', en: 'Could not save the quiz result.' },
  'lesson.quizLoadFailed': { th: 'โหลดผลแบบทดสอบไม่สำเร็จ', en: 'Could not load the quiz results.' },
};
