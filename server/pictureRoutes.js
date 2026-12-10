// The picture mini game's API (docs/superpowers/specs/2026-12-10-picture-minigame-design.md).
//
// A puzzle is a `function` problem registered under mode 'picture'; the grader
// in problemGrader.js decides whether the picture matches, here as everywhere.
// Rewards are paid once per player per puzzle, on the first match, inside one
// transaction whose INSERT ... ON CONFLICT DO NOTHING is what stops two
// simultaneous submissions from both being paid. Replays only raise stars.

const { gradeSubmission } = require('./problemGrader');
const { countTokens, starsFor } = require('./pictureStars');
const { msg } = require('./i18n/messages');
const { requestLang } = require('./i18n/lang');
const { explainPythonError } = require('./pythonErrorMessages.mjs');

const MAX_CODE_CHARS = 5000;
// 64-100 calls of a short function finish in well under a second; this only
// bounds a loop that never ends.
const GRADE_TIMEOUT_MS = 5000;
// One check at a time per player, and not more often than this: every check
// starts a Python process, and a loop that never ends holds one for the whole
// timeout, so a stream of them would starve everyone else's runs.
const SUBMIT_COOLDOWN_MS = 1500;

const PUZZLE_COLUMNS = `m.entry_id, m.problem_id, m.difficulty, m.xp_reward, m.coin_reward, m.extra,
       p.title_th, p.title_en`;

const asObject = (value) => {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(String(value || '{}')); } catch { return {}; }
};

function publicPuzzle(row) {
  const extra = asObject(row.extra);
  return {
    id: Number(row.entry_id),
    title_th: row.title_th,
    title_en: row.title_en,
    chapter: Number(extra.chapter) || null,
    difficulty: row.difficulty,
    width: Number(extra.width),
    height: Number(extra.height),
    grid: Array.isArray(extra.grid) ? extra.grid : [],
    par: Number(extra.par) || null,
    xp_reward: Number(row.xp_reward) || 0,
    coin_reward: Number(row.coin_reward) || 0,
    stars: Number(row.stars) || 0,
    best_tokens: row.best_tokens == null ? null : Number(row.best_tokens),
    cleared: row.stars != null,
  };
}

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

function registerPictureRoutes(app, { db, applyXpRewardToUser, evaluateAchievements, isGuestUserId, logRouteError }) {
  const busyUntil = new Map(); // player key -> time the next check may start
  const playerId = (req) => {
    const id = req.player?.user_id;
    return id && !isGuestUserId(id) ? Number(id) : null;
  };

  const progressJoin = 'LEFT JOIN picture_puzzle_progress g ON g.problem_id = m.problem_id AND g.user_id = ?';

  app.get('/api/picture-puzzles', async (req, res) => {
    try {
      const [rows] = await db.query(
        `SELECT ${PUZZLE_COLUMNS}, g.stars, g.best_tokens
           FROM problem_modes m JOIN problems p ON p.problem_id = m.problem_id
           ${progressJoin}
          WHERE m.mode = 'picture' AND m.is_active = 1
          ORDER BY m.entry_id`,
        [playerId(req) ?? 0],
      );
      res.json({ puzzles: rows.map(publicPuzzle) });
    } catch (error) {
      logRouteError('Picture puzzle list error:', error);
      res.status(500).json({ error: msg(req, 'picture.loadFailed') });
    }
  });

  const loadPuzzle = async (req) => {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) return null;
    const [rows] = await db.query(
      `SELECT ${PUZZLE_COLUMNS}, p.desc_th, p.desc_en, p.hint_th, p.hint_en, p.starter_code,
              p.solution_code, p.test_kind, p.test_cases, g.stars, g.best_tokens
         FROM problem_modes m JOIN problems p ON p.problem_id = m.problem_id
         ${progressJoin}
        WHERE m.mode = 'picture' AND m.is_active = 1 AND m.entry_id = ?`,
      [playerId(req) ?? 0, entryId],
    );
    return rows[0] || null;
  };

  app.get('/api/picture-puzzles/:id', async (req, res) => {
    try {
      const row = await loadPuzzle(req);
      if (!row) return res.status(404).json({ error: msg(req, 'picture.notFound') });
      // Never the solution: it is the answer.
      res.json({
        puzzle: {
          ...publicPuzzle(row),
          desc_th: row.desc_th, desc_en: row.desc_en,
          hint_th: row.hint_th, hint_en: row.hint_en,
          starter_code: row.starter_code,
        },
      });
    } catch (error) {
      logRouteError('Picture puzzle load error:', error);
      res.status(500).json({ error: msg(req, 'picture.loadFailed') });
    }
  });

  app.post('/api/picture-puzzles/:id/submit', async (req, res) => {
    if (!req.player) return res.status(401).json({ error: msg(req, 'common.signInRequired') });
    const code = String(req.body?.code ?? '');
    if (!code.trim()) return res.status(400).json({ error: msg(req, 'picture.noCode') });
    if (code.length > MAX_CODE_CHARS) {
      return res.status(400).json({ error: msg(req, 'picture.codeTooLong', { max: MAX_CODE_CHARS }) });
    }

    const busyKey = String(req.player.user_id);
    const now = Date.now();
    if ((busyUntil.get(busyKey) || 0) > now) {
      return res.status(429).json({ error: msg(req, 'picture.tooFast') });
    }
    busyUntil.set(busyKey, Infinity); // held until this check finishes

    try {
      const row = await loadPuzzle(req);
      if (!row) return res.status(404).json({ error: msg(req, 'picture.notFound') });
      const lang = requestLang(req);
      const verdict = await gradeSubmission({ problem: row, code, lang, timeoutMs: GRADE_TIMEOUT_MS });
      const cells = cellsFrom(verdict.results || []);

      if (!verdict.allPassed) {
        const firstError = (verdict.results || []).find((r) => r.error);
        return res.json({
          matched: false,
          passed: verdict.passed,
          total: verdict.total,
          cells,
          message: verdict.error
            ? failureMessage(req, verdict)
            : msg(req, 'picture.notMatched', { passed: verdict.passed, total: verdict.total }),
          hint: firstError?.hint || '',
          errorLine: firstError?.errorLine ?? null,
        });
      }

      const par = Number(asObject(row.extra).par) || null;
      const tokens = await countTokens(code);
      const stars = starsFor(tokens, par);
      const userId = playerId(req);
      const result = { matched: true, passed: verdict.passed, total: verdict.total, cells, tokens, par, stars };

      if (!userId) return res.json({ ...result, firstClear: false, xp_reward: 0, currency_reward: 0, best: { stars, tokens } });

      const connection = await db.getConnection();
      let firstClear = false;
      let best;
      let updatedUser = null;
      try {
        await connection.beginTransaction();
        const [inserted] = await connection.query(
          `INSERT INTO picture_puzzle_progress (user_id, problem_id, best_tokens, stars)
           VALUES (?, ?, ?, ?) ON CONFLICT (user_id, problem_id) DO NOTHING`,
          [userId, row.problem_id, tokens ?? 0, stars],
        );
        firstClear = inserted.rowCount === 1;
        if (firstClear) {
          updatedUser = await applyXpRewardToUser(connection, userId, Number(row.xp_reward) || 0, Number(row.coin_reward) || 0);
          best = { stars, tokens };
        } else {
          const [rows] = await connection.query(
            `UPDATE picture_puzzle_progress
                SET stars = GREATEST(stars, ?),
                    best_tokens = CASE WHEN ? > 0 THEN LEAST(best_tokens, ?) ELSE best_tokens END,
                    updated_at = CURRENT_TIMESTAMP
              WHERE user_id = ? AND problem_id = ?
              RETURNING stars, best_tokens`,
            [stars, tokens ?? 0, tokens ?? 0, userId, row.problem_id],
          );
          best = { stars: Number(rows.rows?.[0]?.stars) || stars, tokens: rows.rows?.[0]?.best_tokens ?? tokens };
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }

      const newAchievements = firstClear ? await evaluateAchievements(userId) : [];
      res.json({
        ...result,
        firstClear,
        xp_reward: firstClear ? Number(row.xp_reward) || 0 : 0,
        currency_reward: firstClear ? Number(row.coin_reward) || 0 : 0,
        best,
        user: updatedUser,
        new_achievements: newAchievements,
      });
    } catch (error) {
      logRouteError('Picture puzzle submit error:', error);
      res.status(500).json({ error: msg(req, 'picture.saveFailed') });
    } finally {
      busyUntil.set(busyKey, Date.now() + SUBMIT_COOLDOWN_MS);
      if (busyUntil.size > 5000) {
        for (const [key, until] of busyUntil) if (until < Date.now()) busyUntil.delete(key);
      }
    }
  });
}

module.exports = { registerPictureRoutes, MAX_CODE_CHARS };
