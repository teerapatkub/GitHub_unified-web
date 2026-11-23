// Learner-facing server messages: minigame.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'minigame.checkCommands': {
    th: 'ตรวจดูว่ามีคำสั่งหรือชื่อตัวแปรตามที่โจทย์กำหนดครบหรือไม่',
    en: 'Check that your code has every command or variable name the problem asks for.',
  },
  'minigame.checkTypes': {
    th: 'ตรวจชนิดข้อมูลของตัวแปรตามที่โจทย์กำหนด',
    en: 'Check the data type of the variables the problem asks for.',
  },
  'minigame.badLessonId': { th: 'รหัสบทเรียนไม่ถูกต้อง', en: 'Invalid lessonId' },
  'minigame.lessonNotFound': { th: 'ไม่พบบทเรียนมินิเกม', en: 'MiNi Game lesson not found' },
  'minigame.noExercises': {
    th: 'ไม่พบด่านมินิเกมของบทเรียนนี้',
    en: 'No mini game exercises found for this lesson',
  },
  'minigame.loadFailed': { th: 'โหลดด่านเนื้อเรื่องไม่สำเร็จ', en: 'Could not load the story stages.' },
  'minigame.needFields': {
    th: 'ต้องระบุ lessonId รหัสด่าน และ user_id',
    en: 'lessonId, exercise id and user_id are required',
  },
  'minigame.exerciseNotFound': { th: 'ไม่พบด่านมินิเกม', en: 'MiNi Game exercise not found' },
  'minigame.noCheckConditions': {
    th: 'โจทย์นี้ยังไม่มีเงื่อนไขตรวจคำตอบ',
    en: 'This problem has no answer-checking conditions yet.',
  },
  'minigame.noTestsOrCode': {
    th: 'โจทย์นี้ยังไม่มีเทสเคสที่ตรวจได้ หรือไม่ได้ส่งโค้ด',
    en: 'This problem has no checkable test cases yet, or no code was sent.',
  },
  'minigame.saveFailed': {
    th: 'บันทึกผลด่านเนื้อเรื่องไม่สำเร็จ',
    en: 'Could not save the story stage result.',
  },
  'minigame.badProgressLookup': { th: 'คำขอดูความคืบหน้าไม่ถูกต้อง', en: 'Invalid progress lookup' },
  'minigame.exercisePassed': { th: 'แบบฝึกหัดผ่านแล้ว', en: 'Exercise passed.' },
};
