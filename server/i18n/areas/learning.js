// Learner-facing server messages: learning.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'learning.aiTaskPrepareFailed': { th: 'เตรียมโจทย์ AI ไม่สำเร็จ', en: 'Failed to prepare AI task' },
  'learning.noTaskToReroll': { th: 'ไม่มีโจทย์ที่กำลังทำอยู่ให้สุ่มใหม่', en: 'No active task to reroll' },
  'learning.rerollLimit': { th: 'ใช้สิทธิ์สุ่มใหม่ครบแล้ว', en: 'Reroll limit reached' },
  'learning.rerollFailed': { th: 'สุ่มโจทย์ใหม่ไม่สำเร็จ', en: 'Failed to reroll AI task' },
  'learning.needUserAndTask': { th: 'ต้องระบุ userId และ taskId', en: 'userId and taskId are required' },
  'learning.needCode': { th: 'ต้องส่งโค้ดมาให้ตรวจก่อน', en: 'You need to send your code to be checked.' },
  'learning.checkFailed': { th: 'ตรวจคำตอบไม่สำเร็จ กรุณาลองใหม่', en: 'Could not check your answer. Please try again.' },
  'learning.noActiveTask': { th: 'ไม่พบโจทย์ที่กำลังทำอยู่', en: 'Active task not found' },
  'learning.challengeRewarded': {
    th: 'ผ่าน Challenge และได้รับรางวัลแล้ว',
    en: 'You passed the Challenge and received your reward.',
  },
  'learning.taskRewarded': {
    th: 'แก้โจทย์สำเร็จและได้รับรางวัลแล้ว',
    en: 'You solved the problem and received your reward.',
  },
  'learning.submitFailed': { th: 'ส่งโจทย์ไม่สำเร็จ', en: 'Failed to submit learning task' },
};
