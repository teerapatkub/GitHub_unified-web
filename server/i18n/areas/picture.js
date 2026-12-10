// Learner-facing server messages: picture.* (the picture mini game), both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'picture.notFound': { th: 'ไม่พบโจทย์ภาพนี้', en: 'This picture puzzle was not found.' },
  'picture.loadFailed': { th: 'โหลดโจทย์มินิเกมไม่สำเร็จ', en: 'Could not load the mini game puzzles.' },
  'picture.saveFailed': { th: 'ตรวจคำตอบมินิเกมไม่สำเร็จ ลองอีกครั้ง', en: 'Could not check your mini game answer. Please try again.' },
  'picture.noCode': { th: 'ยังไม่มีโค้ดให้ตรวจ', en: 'There is no code to check yet.' },
  'picture.codeTooLong': { th: 'โค้ดยาวเกิน {max} ตัวอักษร', en: 'The code is longer than {max} characters.' },
  'picture.timedOut': {
    th: 'โค้ดทำงานนานเกินไปจนต้องหยุด อาจมีลูปที่ไม่มีวันจบ ลองตรวจเงื่อนไขของ while ว่าจะเป็นเท็จได้ในสักรอบ',
    en: 'Your code ran too long and was stopped. There may be a loop that never ends: check that the while condition can become false.',
  },
  'picture.atLine': { th: 'บรรทัด {line}: {message}', en: 'Line {line}: {message}' },
  'picture.tooFast': {
    th: 'กำลังตรวจคำตอบก่อนหน้าอยู่ รอสักครู่แล้วส่งใหม่',
    en: 'Your last answer is still being checked. Wait a moment and send it again.',
  },
  'picture.notMatched': {
    th: 'ภาพยังไม่ตรง ตรงแล้ว {passed} จาก {total} ช่อง',
    en: 'Not quite: {passed} of {total} squares match.',
  },
  'picture.notCloseEnough': {
    th: 'ภาพยังไม่ใกล้พอ ตรง {percent}% ต้องได้อย่างน้อย {need}%',
    en: 'Not close enough yet: {percent}% of squares match, and {need}% are needed.',
  },
  'picture.badSize': { th: 'ขนาดภาพต้องเป็น {sizes}', en: 'The picture size must be one of {sizes}.' },
};
