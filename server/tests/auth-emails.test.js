// The sign-up and reset emails (design B with Lumi): Thai and English in one
// message, the link in both the button and the copy-me fallback, and Lumi's
// picture from the public site, never localhost.
const assert = require('node:assert/strict');
const test = require('node:test');
const { buildAuthEmailTemplates, matchesAppliedEmailTemplates, LINK_LIFETIME_SECONDS } = require('../auth/authEmails');
const { buildProductionAuthSettings, matchesAppliedAuthSettings } = require('../auth/productionSettings');

const SITE = 'https://play.example.com';

test('each email is bilingual and carries the link twice and the address', () => {
  const t = buildAuthEmailTemplates(SITE);
  assert.equal(t.mailer_subjects_recovery, 'ตั้งรหัสผ่านใหม่ · Reset your password');
  assert.equal(t.mailer_subjects_confirmation, 'ยืนยันอีเมลของคุณ · Confirm your email');
  for (const kind of ['recovery', 'confirmation']) {
    const html = t[`mailer_templates_${kind}_content`];
    assert.equal(html.split('href="{{ .ConfirmationURL }}"').length - 1, 2, kind);
    assert.match(html, /\{\{ \.Email \}\}/);
    assert.match(html, /[ก-๙]/, 'Thai text');
    assert.match(html, /English/);
    assert.match(html, /1 ชั่วโมง/);
    assert.match(html, /expires in 1 hour\./);
    assert.doesNotMatch(html, /\{email\}|undefined|\.\.\//);
  }
  assert.match(t.mailer_templates_recovery_content, /src="https:\/\/play\.example\.com\/email\/lumi-smile\.png"/);
  assert.match(t.mailer_templates_confirmation_content, /src="https:\/\/play\.example\.com\/email\/lumi-happy\.png"/);
});

test('the text about the link lifetime matches the lifetime Supabase is given', () => {
  const t = buildAuthEmailTemplates(SITE);
  assert.equal(t.mailer_otp_exp, LINK_LIFETIME_SECONDS);
  assert.equal(LINK_LIFETIME_SECONDS, 3600);
});

test('the picture origin must be public HTTPS', () => {
  for (const bad of ['', 'http://play.example.com', 'https://localhost:5174', 'https://127.0.0.1', 'https://play.example.com/sub', 'nonsense']) {
    assert.throws(() => buildAuthEmailTemplates(bad), /public HTTPS origin/, bad);
  }
  assert.ok(buildAuthEmailTemplates('https://play.example.com/'));
});

test('production settings send the templates and check they were saved', () => {
  const settings = buildProductionAuthSettings({
    SUPABASE_URL: 'https://project.supabase.co', PUBLIC_BASE_URL: SITE, CLIENT_URL: SITE, AUTH_ALLOWED_ORIGINS: SITE,
    AUTH_SMTP_HOST: 'smtp.example.com', AUTH_SMTP_PORT: '465', AUTH_SMTP_USER: 'u', AUTH_SMTP_PASS: 'p', AUTH_SMTP_SENDER: 'no-reply@example.com',
  });
  const templates = buildAuthEmailTemplates(SITE);
  for (const [key, value] of Object.entries(templates)) assert.equal(settings.patch[key], value, key);
  const saved = { ...settings.patch, uri_allow_list: settings.redirectUrls.join(','), external_email_enabled: true };
  assert.equal(matchesAppliedAuthSettings(saved, settings), true);
  assert.equal(matchesAppliedAuthSettings({ ...saved, mailer_subjects_recovery: 'Reset your password' }, settings), false);
  assert.equal(matchesAppliedEmailTemplates({ ...templates, mailer_otp_exp: 600 }, templates), false);
});
