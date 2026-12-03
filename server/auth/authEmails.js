// The sign-up and password-reset emails Supabase Auth sends, in Thai and
// English in one message (design B, docs/mockups/email/b-bands.html).
//
// Supabase fills in {{ .ConfirmationURL }} and {{ .Email }} when it sends.
// Email apps strip most CSS, so the layout is tables with inline styles, and
// Lumi's picture must be an absolute HTTPS URL: Gmail shows no data: images and
// nothing from localhost. The pictures live in client/public/email/.

const LINK_LIFETIME_SECONDS = 3600;

const FONT = "'IBM Plex Sans Thai Looped','Leelawadee UI',Tahoma,Arial,sans-serif";

const EMAILS = {
  recovery: {
    picture: 'lumi-smile.png',
    subject: 'ตั้งรหัสผ่านใหม่ · Reset your password',
    titleTh: 'ตั้งรหัสผ่านใหม่',
    titleEn: 'Reset your password',
    bodyTh: 'มีคำขอตั้งรหัสผ่านใหม่ของบัญชี {email} กดปุ่มด้านล่างเพื่อเลือกรหัสผ่านใหม่',
    bodyEn: 'Someone asked to reset the password for {email}. Use the button above to choose a new one.',
    button: 'ตั้งรหัสผ่านใหม่ · Reset password',
    ignoreTh: 'ไม่ได้ขอใช่ไหม ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้',
    ignoreEn: "Didn't ask for this? Ignore this email. Your password stays the same.",
  },
  confirmation: {
    picture: 'lumi-happy.png',
    subject: 'ยืนยันอีเมลของคุณ · Confirm your email',
    titleTh: 'ยินดีต้อนรับสู่ PyArena',
    titleEn: 'Welcome to PyArena',
    bodyTh: 'อีกขั้นเดียวก็เริ่มเรียน Python ได้แล้ว กดปุ่มด้านล่างเพื่อยืนยันว่า {email} เป็นอีเมลของคุณ',
    bodyEn: 'One more step and you can start learning Python. Use the button above to confirm that {email} is your email address.',
    button: 'ยืนยันอีเมล · Confirm email',
    ignoreTh: 'ไม่ได้สมัครใช่ไหม ไม่ต้องทำอะไร จะไม่มีบัญชีถูกสร้างด้วยอีเมลนี้',
    ignoreEn: "Didn't sign up? Ignore this email. No account will be made with it.",
  },
};

function lifetimeText(seconds) {
  const hours = seconds / 3600;
  if (!Number.isInteger(hours) || hours < 1) throw new Error('The link lifetime must be whole hours');
  return { th: `ลิงก์ใช้ได้ ${hours} ชั่วโมงและใช้ได้ครั้งเดียว`, en: `The link works once and expires in ${hours} hour${hours === 1 ? '' : 's'}.` };
}

function render(email, assetBase, lifetime) {
  const strong = (color) => `<strong style="color:${color};">{{ .Email }}</strong>`;
  const bodyTh = email.bodyTh.replace('{email}', strong('#191C1D'));
  const bodyEn = email.bodyEn.replace('{email}', strong('#191C1D'));
  return `<!DOCTYPE html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${email.subject}</title></head>
<body style="margin:0;padding:0;background:#E8EEF4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E8EEF4;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:14px;overflow:hidden;font-family:${FONT};color:#191C1D;">
<tr><td style="background:#145D91;padding:28px 32px 24px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="vertical-align:bottom;">
      <p style="margin:0 0 6px;font-size:14px;font-weight:600;letter-spacing:1px;color:#FED33A;">PYARENA</p>
      <h1 style="margin:0;font-size:26px;line-height:1.3;color:#FFFFFF;">${email.titleTh}</h1>
      <p style="margin:4px 0 0;font-size:15px;color:#CFE5FF;">${email.titleEn}</p>
    </td>
    <td width="102" style="vertical-align:bottom;text-align:right;"><img src="${assetBase}/email/${email.picture}" width="96" height="96" alt="Lumi" style="display:block;background:#FFFFFF;border-radius:48px;border:3px solid #FED33A;"></td>
  </tr></table>
</td></tr>
<tr><td style="background:#FED33A;height:6px;line-height:6px;font-size:0;">&nbsp;</td></tr>
<tr><td style="padding:28px 32px 8px;">
  <p style="margin:0 0 24px;font-size:16px;line-height:1.7;color:#41474F;">${bodyTh} ${lifetime.th}</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#FED33A;border-bottom:3px solid #C9A21C;">
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:15px 36px;font-size:17px;font-weight:700;color:#3B2F00;text-decoration:none;font-family:${FONT};">${email.button}</a>
    </td></tr></table>
  </td></tr></table>
</td></tr>
<tr><td style="padding:20px 32px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF5FC;border-radius:10px;"><tr><td style="padding:16px 18px;">
    <p style="margin:0;font-size:14px;line-height:1.6;color:#41474F;"><strong style="color:#145D91;">English</strong> · ${bodyEn} ${lifetime.en}</p>
  </td></tr></table>
</td></tr>
<tr><td style="padding:20px 32px 0;">
  <p style="margin:0;font-size:14px;line-height:1.6;color:#717880;">${email.ignoreTh}<br>${email.ignoreEn}</p>
</td></tr>
<tr><td style="padding:20px 32px 28px;">
  <p style="margin:0 0 4px;font-size:12px;color:#717880;">กดปุ่มไม่ได้? คัดลอกลิงก์นี้ · Button not working? Copy this link:</p>
  <p style="margin:0;font-size:12px;word-break:break-all;"><a href="{{ .ConfirmationURL }}" style="color:#145D91;">{{ .ConfirmationURL }}</a></p>
</td></tr>
</table>
</td></tr></table></body></html>`;
}

// assetBase: the public HTTPS origin that serves client/public/email/.
function buildAuthEmailTemplates(assetBase) {
  let base;
  try { base = new URL(String(assetBase || '').trim()); } catch { base = null; }
  if (!base || base.protocol !== 'https:' || base.pathname !== '/' || /^(localhost|127\.|\[::1\])/.test(base.host)) {
    throw new Error('The email picture origin must be a public HTTPS origin');
  }
  const lifetime = lifetimeText(LINK_LIFETIME_SECONDS);
  const patch = { mailer_otp_exp: LINK_LIFETIME_SECONDS };
  for (const [kind, email] of Object.entries(EMAILS)) {
    patch[`mailer_subjects_${kind}`] = email.subject;
    patch[`mailer_templates_${kind}_content`] = render(email, base.origin, lifetime);
  }
  return patch;
}

function matchesAppliedEmailTemplates(actual, expected) {
  return Object.entries(expected).every(([key, value]) => actual[key] === value);
}

module.exports = { buildAuthEmailTemplates, matchesAppliedEmailTemplates, LINK_LIFETIME_SECONDS };
