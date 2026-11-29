// Learner-facing server messages: competitive.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'competitive.historyLoadFailed': {
    th: 'โหลดประวัติ Competitive ไม่สำเร็จ',
    en: 'Could not load your Competitive history.',
  },
  'competitive.needTitleDesc': {
    th: 'ต้องระบุชื่อและคำอธิบายโจทย์',
    en: 'title and description are required',
  },
  'competitive.adminOnlySpecial': {
    th: 'เฉพาะแอดมินสร้างโจทย์พิเศษได้',
    en: 'Only admins can create special problems.',
  },
  'competitive.needTwoCases': {
    th: 'ต้องมี test case อย่างน้อย 2 ข้อที่ input ต่างกัน ไม่อย่างนั้นแค่พิมพ์คำตอบไว้ตรงๆ ก็ผ่านได้',
    en: 'You need at least 2 test cases with different inputs, otherwise simply printing the answer would pass.',
  },
  'competitive.created': { th: 'สร้างโจทย์สำเร็จ', en: 'Challenge created successfully' },
  'competitive.rewardOutOfRange': {
    th: 'เหรียญรางวัลต้องเป็นจำนวนเต็มตั้งแต่ {min} ถึง {max}',
    en: 'The coin reward must be a whole number from {min} to {max}.',
  },
  'competitive.timeLimitOutOfRange': {
    th: 'เวลาทำโจทย์ต้องเป็นจำนวนเต็มตั้งแต่ {min} ถึง {max} วินาที',
    en: 'The time limit must be a whole number of seconds from {min} to {max}.',
  },
  'competitive.dailyPostLimit': {
    th: 'โพสต์โจทย์ได้วันละ {n} ครั้ง วันนี้ครบแล้ว ลองใหม่พรุ่งนี้นะ',
    en: 'You can post {n} challenges a day and have used them all today. Try again tomorrow.',
  },
  'competitive.ownChallenge': {
    th: 'ทำโจทย์ที่ตัวเองโพสต์ไม่ได้ ให้ผู้เล่นคนอื่นลองแทนนะ',
    en: 'You cannot take a challenge you posted yourself. Let other players try it.',
  },
  'competitive.needIds': {
    th: 'ต้องระบุ challengeId และ user_id',
    en: 'challengeId and user_id are required',
  },
  'competitive.notFound': { th: 'ไม่พบโจทย์', en: 'challenge not found' },
  'competitive.unavailable': { th: 'โจทย์นี้ไม่เปิดให้ทำแล้ว', en: 'challenge is no longer available' },
  'competitive.alreadyAccepted': { th: 'รับโจทย์นี้ไปแล้ว', en: 'Already accepted' },
  'competitive.expired': { th: 'โจทย์ข้อนี้หมดอายุแล้ว', en: 'This problem has expired.' },
  'competitive.accepted': { th: 'รับโจทย์สำเร็จ', en: 'Challenge accepted successfully' },
  'competitive.needChallengeId': { th: 'ต้องระบุ challengeId', en: 'challengeId is required' },
  'competitive.challengeNotFound': { th: 'ไม่พบโจทย์', en: 'Challenge not found' },
  'competitive.timeLimitLost': {
    th: 'หมดเวลาแล้ว โจทย์นี้ถือว่าแพ้',
    en: 'Time limit exceeded. This challenge is lost.',
  },
  'competitive.noRunnableTests': {
    th: 'โจทย์นี้ไม่มีเทสเคสที่รันได้',
    en: 'This challenge has no runnable test cases.',
  },
  'competitive.runnerUnavailable': {
    th: 'ระบบรัน Python ไม่พร้อม กรุณาลองส่งอีกครั้ง',
    en: 'The Python runner is not ready. Please submit again.',
  },
  'competitive.noTests': {
    th: 'โจทย์นี้ยังไม่มี test cases สำหรับตรวจคำตอบ',
    en: 'This problem has no test cases to check answers against yet.',
  },
  'competitive.aiDraftIncomplete': {
    th: 'โจทย์หรือ test cases จาก AI ไม่ครบถ้วน กรุณาสร้างใหม่',
    en: 'The problem or test cases from the AI are incomplete. Please generate again.',
  },
  'competitive.aiReferenceFailed': {
    th: 'โค้ดเฉลยของ AI ยังรันไม่ผ่านทุก input จึงไม่นำโจทย์นี้มาใช้ กรุณาสร้างใหม่',
    en: 'The AI\'s reference solution did not run on every input, so this problem was not used. Please generate again.',
  },
  'competitive.badTopics': {
    th: 'หมวดหรือประเภทโจทย์ไม่ถูกต้อง (เลือกได้ 1-{max} หมวด)',
    en: 'The topic or problem type is not valid (pick 1-{max} topics).',
  },
  'competitive.generateWait': {
    th: 'กรุณารอ 60 วินาทีก่อนสร้างโจทย์ใหม่ หรือรอคิวที่กำลังทำงาน',
    en: 'Please wait 60 seconds before generating another problem, or wait for the queue that is running.',
  },
  'competitive.generateFailed': {
    th: 'สร้างโจทย์ไม่สำเร็จ กรุณาลองใหม่',
    en: 'Could not generate the problem. Please try again.',
  },
};
