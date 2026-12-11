// What a player sees when the server fails: a plain "something went wrong",
// never the server's insides.
//
// About 25 handlers answered a 500 with describeError(err) or err.message,
// which carries the SQL, the Postgres error code and a file path from this
// machine: POST /api/exercises/abc/submit showed the exercises query and
// Z:\code\...\pg-pool\index.js (docs/bug-reports/2026-12-11-pentest.md,
// finding 4). Fixing each handler leaves the next one written the same way
// open, so the rule lives here, once:
//
// - hideServerErrorDetails: any response sent with status 500 has its text
//   fields replaced by the generic message; the original goes to the log.
// - answerUncaughtErrors: an error no handler caught gets the same JSON answer
//   rather than Express's default page, which prints the stack outside
//   production.
//
// Other statuses are left alone: a 4xx says what the player did wrong, and the
// 503s are deliberate ("storage is not configured").

const { msg } = require('../i18n/messages');

const TEXT_FIELDS = ['error', 'message', 'details', 'detail', 'sql', 'stack'];

const hideServerErrorDetails = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode !== 500 || !body || typeof body !== 'object' || Array.isArray(body)) return json(body);
    const generic = msg(req, 'common.serverError');
    const hidden = {};
    const cleaned = { ...body };
    for (const field of TEXT_FIELDS) {
      if (cleaned[field] === undefined || cleaned[field] === generic) continue;
      hidden[field] = cleaned[field];
      delete cleaned[field];
    }
    if (Object.keys(hidden).length > 0) {
      console.error(`500 ${req.method} ${req.originalUrl}:`, hidden);
    }
    return json({ ...cleaned, error: generic });
  };
  next();
};

// eslint-disable-next-line no-unused-vars -- Express tells an error handler by its four parameters
const answerUncaughtErrors = (err, req, res, next) => {
  console.error(`Uncaught ${req.method} ${req.originalUrl}:`, err?.stack || err);
  if (res.headersSent) return res.end();
  const status = Number(err?.status || err?.statusCode);
  // A client error Express raised itself (a body that is not JSON, one that is
  // too large) keeps its status, but not its message.
  res.status(status >= 400 && status < 500 ? status : 500).json({ error: msg(req, 'common.serverError') });
};

module.exports = { answerUncaughtErrors, hideServerErrorDetails };
