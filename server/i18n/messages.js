// Learner-facing server messages, both languages side by side so a missing
// translation is one failing test instead of a Thai sentence on an English
// screen. Keys are grouped by area ('lesson.badId').
const { requestLang } = require('./lang');

const MESSAGES = {
  'lesson.badId': { th: 'รหัสบทเรียนไม่ถูกต้อง', en: 'Invalid lesson id.' },
};

// An unknown key is a programming error. Tests must fail on it; production must
// still answer the player, so it returns the key. node --test sets
// NODE_TEST_CONTEXT in every test process, and NODE_ENV=test covers other runners.
// A production process is never strict, whatever else is set.
const strict = () => process.env.NODE_ENV !== 'production'
  && (process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT));

// langOrReq is 'th' | 'en' or an Express request. {name} is replaced from vars;
// a placeholder with no value is left as written.
function msg(langOrReq, key, vars = {}) {
  const entry = Object.hasOwn(MESSAGES, key) ? MESSAGES[key] : undefined;
  if (!entry) {
    if (strict()) throw new Error(`Unknown message key: ${key}`);
    return key;
  }
  const lang = typeof langOrReq === 'string' ? (langOrReq === 'en' ? 'en' : 'th') : requestLang(langOrReq);
  return entry[lang].replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole));
}

module.exports = { MESSAGES, msg };
