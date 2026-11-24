// Learner-facing server messages: achievement.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'achievement.loadFailed': { th: 'โหลดความสำเร็จไม่สำเร็จ', en: 'Failed to fetch achievements' },
  'achievement.unlockLoadFailed': {
    th: 'โหลดการปลดล็อกความสำเร็จไม่สำเร็จ',
    en: 'Failed to load achievement unlocks',
  },
  'achievement.markSeenFailed': {
    th: 'บันทึกว่าดูความสำเร็จแล้วไม่สำเร็จ',
    en: 'Failed to mark achievements seen',
  },
};
