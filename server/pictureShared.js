// What the picture mini game's two APIs share: the 24 practice puzzles
// (pictureRoutes.js) and the picture creations (pictureCreationRoutes.js).
const { msg } = require('./i18n/messages');
const { requestLang } = require('./i18n/lang');
const { explainPythonError } = require('./pythonErrorMessages.mjs');

const MAX_CODE_CHARS = 5000;
// A 32x32 picture is 1024 calls of a short function, well under a second; this
// only bounds a loop that never ends.
const GRADE_TIMEOUT_MS = 5000;
// One check at a time per player, and not more often than this: every check
// starts a Python process, and a loop that never ends holds one for the whole
// timeout, so a stream of them would starve everyone else's runs.
const SUBMIT_COOLDOWN_MS = 1500;

const asObject = (value) => {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(String(value || '{}')); } catch { return {}; }
};

// What the learner's color() returned for each square, row by row. The grader
// reports return values as Python repr(); a colour comes back as 'blue'.
const cellsFrom = (results) => results.map((r) => ({
  color: /^'[a-z]+'$/.test(String(r.actual || '')) ? r.actual.slice(1, -1) : null,
  ok: Boolean(r.passed),
  error: r.error ? String(r.error).split('\n').pop().slice(0, 200) : '',
}));

// What to tell the player when the picture could not be checked at all: why,
// in words, never the runner's own text (that once showed the server's temp
// folder) - a loop that never ends gets its own sentence.
function failureMessage(req, verdict) {
  if (verdict.timedOut) {
    return /timed out/i.test(String(verdict.error || '')) ? msg(req, 'picture.timedOut') : String(verdict.error);
  }
  const explained = explainPythonError(verdict.error, requestLang(req));
  if (!explained.message) return msg(req, 'picture.notMatched', { passed: verdict.passed, total: verdict.total });
  return explained.line ? msg(req, 'picture.atLine', { line: explained.line, message: explained.message }) : explained.message;
}

// One check at a time per player, then a cooldown. Both APIs use the one gate
// below, so a player cannot run a puzzle and a creation check side by side.
function createSubmitGate(cooldownMs = SUBMIT_COOLDOWN_MS) {
  const busyUntil = new Map(); // player key -> time the next check may start
  return {
    tryStart(key) {
      if ((busyUntil.get(key) || 0) > Date.now()) return false;
      busyUntil.set(key, Infinity); // held until this check finishes
      return true;
    },
    finish(key) {
      busyUntil.set(key, Date.now() + cooldownMs);
      if (busyUntil.size > 5000) {
        for (const [k, until] of busyUntil) if (until < Date.now()) busyUntil.delete(k);
      }
    },
  };
}

const submitGate = createSubmitGate();

module.exports = {
  MAX_CODE_CHARS, GRADE_TIMEOUT_MS, SUBMIT_COOLDOWN_MS,
  asObject, cellsFrom, failureMessage, createSubmitGate, submitGate,
};
