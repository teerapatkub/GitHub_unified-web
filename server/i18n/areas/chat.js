// Learner-facing server messages: chat.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'chat.needUserName': { th: 'กรุณาระบุ user_name', en: 'user_name is required' },
  'chat.closedInRound': { th: 'ปิดแชทระหว่างรอบแข่งขัน', en: 'Chat is closed during rounds.' },
  'chat.notInRoom': { th: 'คุณไม่ได้อยู่ในห้องนี้', en: 'You are not in this room.' },
  'chat.empty': { th: 'ข้อความว่างเปล่า', en: 'The message is empty.' },
  'chat.tooFast': { th: 'ส่งข้อความเร็วเกินไป', en: 'You are sending messages too fast.' },
};
