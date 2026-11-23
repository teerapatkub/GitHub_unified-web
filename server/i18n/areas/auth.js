// Learner-facing server messages: auth.*, both languages side by side.
// Merged into MESSAGES by ../messages.js. {name} is replaced from the vars given to msg().
module.exports = {
  'auth.emailDeliveryFailed': {
    th: 'บันทึกบัญชีแล้ว แต่ส่งอีเมลไม่สำเร็จ กรุณาขอส่งใหม่หรือติดต่อผู้ดูแล',
    en: 'Your account was saved, but the email could not be sent. Please request it again or contact an administrator.',
  },
  'auth.unavailable': {
    th: 'ยังดำเนินการไม่ได้ กรุณาลองอีกครั้งหรือติดต่อผู้ดูแล',
    en: 'We cannot complete this right now. Please try again or contact an administrator.',
  },
  'auth.originBlocked': { th: 'ไม่อนุญาตเว็บไซต์ต้นทางนี้', en: 'This website is not allowed.' },
  'auth.tooManyShort': {
    th: 'ลองหลายครั้งเกินไป กรุณารอสักครู่',
    en: 'Too many attempts. Please wait a moment.',
  },
  'auth.signUpInvalid': {
    th: 'ตรวจชื่อผู้ใช้ อีเมล และรหัสผ่านให้ครบตามเงื่อนไข',
    en: 'Check your username, email and password against the requirements.',
  },
  'auth.waitBeforeEmail': {
    th: 'กรุณารอก่อนขออีเมลอีกครั้ง',
    en: 'Please wait before requesting another email.',
  },
  'auth.signUpResent': {
    th: 'บัญชีถูกสร้างแล้วและส่งอีเมลยืนยันให้อีกครั้ง ข้อมูลผู้เล่นเดิมยังอยู่ครบ',
    en: 'Your account already exists and the confirmation email has been sent again. Your player data is intact.',
  },
  'auth.alreadyRegistered': {
    th: 'ชื่อผู้ใช้หรืออีเมลนี้มีบัญชีแล้ว กรุณาเข้าสู่ระบบหรือลืมรหัสผ่าน',
    en: 'An account with this username or email already exists. Please sign in or reset your password.',
  },
  'auth.cannotCreate': {
    th: 'สร้างบัญชีไม่ได้ หากเคยสมัครแล้วให้เข้าสู่ระบบหรือติดต่อผู้ดูแล',
    en: 'Could not create the account. If you already signed up, sign in or contact an administrator.',
  },
  'auth.confirmationSent': {
    th: 'ส่งอีเมลยืนยันแล้ว กรุณาเปิดลิงก์ก่อนเข้าสู่ระบบ',
    en: 'Confirmation email sent. Please open the link before signing in.',
  },
  'auth.signInNeedsFields': {
    th: 'กรอกอีเมลหรือชื่อผู้ใช้และรหัสผ่าน',
    en: 'Enter your email or username and your password.',
  },
  'auth.tooMany15': {
    th: 'ลองหลายครั้งเกินไป กรุณารอ 15 นาที',
    en: 'Too many attempts. Please wait 15 minutes.',
  },
  'auth.signInUnavailable': {
    th: 'เข้าสู่ระบบไม่ได้ กรุณาตรวจข้อมูลหรือสถานะบัญชี',
    en: 'Could not sign in. Please check your details or account status.',
  },
  'auth.badCredentials': {
    th: 'อีเมล ชื่อผู้ใช้ หรือรหัสผ่านไม่ถูกต้อง',
    en: 'Incorrect email, username or password.',
  },
  'auth.legacyNeedsEmail': {
    th: 'ยืนยันรหัสผ่านเดิมแล้ว กรุณาระบุอีเมลที่รับข้อความได้เพื่อเชื่อมบัญชี',
    en: 'Your old password is confirmed. Enter an email address you can receive mail at, to link your account.',
  },
  'auth.legacyEmailTaken': {
    th: 'อีเมลซ้ำกับบัญชีอื่น กรุณาติดต่อผู้ดูแลเพื่อเชื่อมบัญชีโดยไม่สูญเสียข้อมูล',
    en: 'This email is already used by another account. Please contact an administrator to link accounts without losing data.',
  },
  'auth.legacyLinkFailed': {
    th: 'เชื่อมบัญชีไม่ได้ กรุณาติดต่อผู้ดูแล ไม่ต้องสมัครผู้เล่นใหม่',
    en: 'Could not link the account. Please contact an administrator. You do not need to register a new player.',
  },
  'auth.legacyLinked': {
    th: 'เชื่อมบัญชีเดิมแล้ว กรุณายืนยันอีเมลหนึ่งครั้ง ข้อมูลเกมและรหัสผ่านเดิมยังอยู่ครบ',
    en: 'Your old account is linked. Please confirm your email once. Your game data and old password are intact.',
  },
  'auth.confirmEmailFirst': {
    th: 'กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ หากไม่พบอีเมลสามารถขอส่งใหม่ได้',
    en: 'Please confirm your email before signing in. If you cannot find it, you can request it again.',
  },
  'auth.emailInvalid': { th: 'กรุณากรอกอีเมลให้ถูกต้อง', en: 'Please enter a valid email address.' },
  'auth.resendSent': {
    th: 'หากมีบัญชีที่รอยืนยัน ระบบจะส่งอีเมลให้ กรุณาตรวจกล่องจดหมายและสแปม',
    en: 'If an account is waiting for confirmation, we will send the email. Please check your inbox and spam folder.',
  },
  'auth.forgotSent': {
    th: 'ถ้ามีบัญชีที่ใช้อีเมลนี้ เราส่งลิงก์ตั้งรหัสผ่านใหม่ไปให้แล้ว กรุณาเช็กกล่องจดหมาย (และโฟลเดอร์สแปม) ถ้าไม่ได้รับภายใน 10 นาที ให้ติดต่อผู้ดูแล',
    en: 'If an account uses this email, we have sent a password reset link. Please check your inbox (and spam folder). If you do not receive it within 10 minutes, contact an administrator.',
  },
  'auth.badRequest': { th: 'คำขอไม่ถูกต้อง', en: 'Invalid request.' },
  'auth.googleSignInAgain': {
    th: 'กรุณาเข้าสู่ระบบด้วย Google อีกครั้ง',
    en: 'Please sign in with Google again.',
  },
  'auth.accountUnavailable': {
    th: 'บัญชีนี้ไม่พร้อมใช้งาน กรุณาติดต่อผู้ดูแล',
    en: 'This account is not available. Please contact an administrator.',
  },
  'auth.emailPasswordOnly': {
    th: 'บัญชีนี้ต้องเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน',
    en: 'This account must sign in with email and password.',
  },
  'auth.emailDuplicated': {
    th: 'อีเมลนี้ซ้ำกับหลายบัญชี กรุณาติดต่อผู้ดูแล',
    en: 'This email belongs to more than one account. Please contact an administrator.',
  },
  'auth.alreadyLinked': {
    th: 'บัญชีนี้เชื่อมกับการเข้าสู่ระบบอื่นแล้ว กรุณาเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน',
    en: 'This account is linked to a different sign-in. Please sign in with email and password.',
  },
  'auth.loginChanged': {
    th: 'ระบบเข้าสู่ระบบเปลี่ยนแล้ว กรุณารีเฟรชและใช้หน้าเข้าสู่ระบบปัจจุบัน',
    en: 'The sign-in system has changed. Please refresh and use the current sign-in page.',
  },
  'auth.competitiveLocked': {
    th: 'โหมดแข่งขันปลดล็อกที่เลเวล 10',
    en: 'Competitive mode unlocks at level 10.',
  },
  'auth.adminRequired': { th: 'ต้องใช้สิทธิ์ผู้ดูแล', en: 'Administrator permission is required.' },
  'auth.verifyFailed': {
    th: 'ตรวจสอบการเข้าสู่ระบบไม่ได้ กรุณาลองอีกครั้ง',
    en: 'Could not verify your sign-in. Please try again.',
  },
  'auth.pwMin8': { th: 'ต้องมีอย่างน้อย 8 ตัวอักษร', en: 'Must be at least 8 characters.' },
  'auth.pwUpper': { th: 'ต้องมีตัวพิมพ์ใหญ่ (A-Z)', en: 'Must include an uppercase letter (A-Z).' },
  'auth.pwLower': { th: 'ต้องมีตัวพิมพ์เล็ก (a-z)', en: 'Must include a lowercase letter (a-z).' },
  'auth.pwDigit': { th: 'ต้องมีตัวเลข (0-9)', en: 'Must include a digit (0-9).' },
  'auth.pwSpecial': { th: 'ต้องมีอักขระพิเศษ', en: 'Must include a special character.' },
  'auth.pwForgotSent': {
    th: 'ถ้าอีเมลนี้มีบัญชีอยู่ในระบบ เราจะส่งลิงก์สำหรับเปลี่ยนรหัสผ่านให้ทันที',
    en: 'If an account exists for this email, we will send a password reset link right away.',
  },
  'auth.pwEmailFailed': {
    th: 'ไม่สามารถส่งอีเมลเปลี่ยนรหัสผ่านได้',
    en: 'Could not send the password reset email.',
  },
  'auth.resetLinkInvalid': {
    th: 'ลิงก์เปลี่ยนรหัสผ่านไม่ถูกต้องหรือหมดอายุแล้ว',
    en: 'This password reset link is invalid or has expired.',
  },
  'auth.resetCheckFailed': { th: 'ตรวจสอบลิงก์ไม่สำเร็จ', en: 'Could not check the link.' },
  'auth.resetIncomplete': { th: 'ข้อมูลไม่ครบถ้วน', en: 'Some information is missing.' },
  'auth.pwRejected': {
    th: 'รหัสผ่านไม่ผ่านเกณฑ์: {errors}',
    en: 'Your password does not meet the requirements: {errors}',
  },
  'auth.resetDone': {
    th: 'เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่',
    en: 'Password changed. Please sign in with your new password.',
  },
  'auth.resetFailed': { th: 'เปลี่ยนรหัสผ่านไม่สำเร็จ', en: 'Could not change the password.' },
};
