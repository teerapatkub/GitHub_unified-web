// Learner-facing server messages, both languages side by side so a missing
// translation is one failing test instead of a Thai sentence on an English
// screen. Keys are grouped by area ('lesson.badId').
const { requestLang } = require('./lang');

// A key defined in two area files is a mistake: a plain object spread would let
// the later file silently replace the earlier one, so the wrong sentence could
// reach a learner with no error anywhere. Merging throws at load instead.
function mergeAreas(areas) {
  const merged = {};
  for (const area of areas) {
    for (const [key, value] of Object.entries(area)) {
      if (Object.hasOwn(merged, key)) throw new Error(`Duplicate message key: ${key}`);
      merged[key] = value;
    }
  }
  return merged;
}

const MESSAGES = mergeAreas([
  require('./areas/achievement'),
  require('./areas/arcade'),
  require('./areas/auth'),
  require('./areas/chat'),
  require('./areas/common'),
  require('./areas/competitive'),
  require('./areas/exercise'),
  require('./areas/grader'),
  require('./areas/learning'),
  require('./areas/lesson'),
  require('./areas/lumi'),
  require('./areas/mailbox'),
  require('./areas/minigame'),
  require('./areas/picture'),
  require('./areas/placement'),
  require('./areas/profile'),
  require('./areas/promotion'),
  require('./areas/shop'),
  require('./areas/stats'),
  require('./areas/survey'),
  require('./areas/tutorial'),
]);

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

// A refusal raised deep in the Arcade rules, far from any request. Its message is
// Thai (what a log, a bot or a caller without a request sees, exactly as before);
// the route that turns it into a response asks errorText() for the player's own
// language.
function rejection(status, key, vars = {}) {
  return Object.assign(new Error(msg('th', key, vars)), { status, i18n: { key, vars } });
}

// What to tell the player about `error`: its catalogued text in their language,
// or its own message when it was not raised with rejection().
function errorText(req, error) {
  return error?.i18n ? msg(req, error.i18n.key, error.i18n.vars) : error?.message;
}

module.exports = { MESSAGES, mergeAreas, msg, rejection, errorText };
