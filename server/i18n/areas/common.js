// Learner-facing server messages: common.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'common.ownAccountOnly': {
    th: 'ดำเนินการได้เฉพาะบัญชีของคุณ',
    en: 'You can only do this on your own account.',
  },
  'common.signInAgain': { th: 'กรุณาเข้าสู่ระบบอีกครั้ง', en: 'Please sign in again.' },
  'common.userNotFound': { th: 'ไม่พบผู้ใช้', en: 'User not found.' },
  'common.userIdRequired': { th: 'ต้องระบุ userId', en: 'userId is required' },
  'common.signInRequired': { th: 'กรุณาเข้าสู่ระบบ', en: 'Please sign in.' },
  'common.signOutAndIn': {
    th: 'กรุณาออกจากระบบแล้วเข้าสู่ระบบใหม่อีกครั้ง',
    en: 'Please sign out and sign in again.',
  },
  'common.snakeUserIdRequired': { th: 'ต้องระบุ user_id', en: 'user_id is required' },
  'common.badId': { th: 'รหัสในลิงก์ไม่ถูกต้อง', en: 'The id in this link is not valid.' },
  'common.serverError': {
    th: 'เซิร์ฟเวอร์ขัดข้อง กรุณาลองอีกครั้ง',
    en: 'Something went wrong on the server. Please try again.',
  },
};
