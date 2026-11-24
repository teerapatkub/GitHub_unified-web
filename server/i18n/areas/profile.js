// Learner-facing server messages: profile.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'profile.userNotFound': { th: 'ไม่พบผู้ใช้', en: 'User not found' },
  'profile.loadUserFailed': { th: 'โหลดข้อมูลผู้ใช้ไม่สำเร็จ', en: 'Failed to load user profile' },
  'profile.loadFailed': { th: 'โหลดโปรไฟล์ไม่สำเร็จ', en: 'Failed to load profile' },
  'profile.showcaseRequired': {
    th: 'ต้องระบุ userId และ achievement_ids',
    en: 'userId and achievement_ids are required',
  },
  'profile.showcaseMax': { th: 'เลือกได้สูงสุด {max} รายการ', en: 'You can pick at most {max} items.' },
  'profile.showcaseUnlockedOnly': {
    th: 'เลือกได้เฉพาะความสำเร็จที่ปลดล็อกแล้ว',
    en: 'You can only pick achievements you have unlocked.',
  },
  'profile.showcaseSaveFailed': {
    th: 'บันทึกความสำเร็จที่เลือกไม่สำเร็จ',
    en: 'Could not save the selected achievements.',
  },
  'profile.avatarUploadGone': {
    th: 'ไม่รองรับการอัปโหลดรูปโปรไฟล์แล้ว เลือกรูปจากร้านค้า รางวัล หรือรูปจาก Google แทน',
    en: 'Profile picture uploads are no longer supported. Pick a picture from the shop, a reward, or your Google photo instead.',
  },
  'profile.avatarResetFailed': {
    th: 'รีเซ็ตรูปโปรไฟล์ไม่สำเร็จ',
    en: 'Could not reset your profile picture.',
  },
  'profile.avatarNoSource': {
    th: 'ยังไม่มีรูปจากแหล่งนี้',
    en: 'You do not have a picture from this source yet.',
  },
  'profile.avatarNotOwned': { th: 'คุณไม่มีรูปนี้', en: 'You do not own this picture.' },
  'profile.avatarBadSource': { th: 'แหล่งรูปไม่ถูกต้อง', en: 'That picture source is not valid.' },
  'profile.avatarSelectFailed': { th: 'เลือกรูปไม่สำเร็จ', en: 'Could not select the picture.' },
};
