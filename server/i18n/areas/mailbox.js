// Learner-facing server messages: mailbox.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'mailbox.needIds': { th: 'ต้องระบุ mailId และ user_id', en: 'mailId and user_id are required' },
  'mailbox.notFound': { th: 'ไม่พบข้อความในกล่องจดหมาย', en: 'Mail message not found' },
  'mailbox.alreadyClaimed': {
    th: 'รับเหรียญจากข้อความนี้ไปแล้ว',
    en: 'Coins already claimed from this message.',
  },
};
