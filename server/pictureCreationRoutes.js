// The picture creations API (docs/superpowers/specs/2026-12-11-picture-creations-design.md).
//
// A creation is a picture in picture_creations, outside the shared problem
// bank. It is graded by the same grader as everything else: the stored picture
// becomes one `function` test case per square. An 'exact' creation passes on
// every square; an 'approx' one on at least pass_percent of them. Rewards are
// paid once per player per creation, guarded the same way as the 24 puzzles.

const { gradeSubmission } = require('./problemGrader');
const { countTokens, passesRule, starsForRule } = require('./pictureStars');
const { casesFromGrid } = require('./picturePuzzles');
const { msg } = require('./i18n/messages');
const { requestLang } = require('./i18n/lang');
const {
  MAX_CODE_CHARS, GRADE_TIMEOUT_MS, cellsFrom, failureMessage, submitGate,
} = require('./pictureShared');

const SIZES = [8, 10, 16, 32];

const COLUMNS = `c.creation_id, c.title_th, c.title_en, c.theme, c.size, c.grid, c.match_rule,
       c.pass_percent, c.par, c.xp_reward, c.coin_reward, g.stars, g.best_percent, g.best_tokens`;

const gridOf = (value) => (Array.isArray(value) ? value : JSON.parse(String(value || '[]')));

// Never the solution: it is the answer.
function publicCreation(row) {
  return {
    id: Number(row.creation_id),
    title_th: row.title_th,
    title_en: row.title_en,
    theme: row.theme,
    size: Number(row.size),
    grid: gridOf(row.grid),
    match_rule: row.match_rule,
    pass_percent: Number(row.pass_percent),
    par: Number(row.par) || null,
    xp_reward: Number(row.xp_reward) || 0,
    coin_reward: Number(row.coin_reward) || 0,
    stars: Number(row.stars) || 0,
    best_percent: row.best_percent == null ? null : Number(row.best_percent),
    best_tokens: row.best_tokens == null ? null : Number(row.best_tokens),
    cleared: row.stars != null,
  };
}

function registerPictureCreationRoutes(app, { db, applyXpRewardToUser, evaluateAchievements, isGuestUserId, logRouteError }) {
  const playerId = (req) => {
    const id = req.player?.user_id;
    return id && !isGuestUserId(id) ? Number(id) : null;
  };
  const progressJoin = 'LEFT JOIN picture_creation_progress g ON g.creation_id = c.creation_id AND g.user_id = ?';

  app.get('/api/picture-creations', async (req, res) => {
    const size = req.query.size === undefined ? null : Number(req.query.size);
    if (size !== null && !SIZES.includes(size)) {
      return res.status(400).json({ error: msg(req, 'picture.badSize', { sizes: SIZES.join(', ') }) });
    }
    try {
      const [rows] = await db.query(
        `SELECT ${COLUMNS}
           FROM picture_creations c ${progressJoin}
          WHERE c.status = 'published' ${size === null ? '' : 'AND c.size = ?'}
          ORDER BY c.size, c.creation_id`,
        size === null ? [playerId(req) ?? 0] : [playerId(req) ?? 0, size],
      );
      res.json({ creations: rows.map(publicCreation) });
    } catch (error) {
      logRouteError('Picture creation list error:', error);
      res.status(500).json({ error: msg(req, 'picture.loadFailed') });
    }
  });

  const loadCreation = async (req) => {
    const id = Number(req.params.id);
    if (!/^\d+$/.test(String(req.params.id)) || !Number.isInteger(id) || id <= 0) return null;
    const [rows] = await db.query(
      `SELECT ${COLUMNS}, c.desc_th, c.desc_en, c.starter_code, c.solution_code
         FROM picture_creations c ${progressJoin}
        WHERE c.status = 'published' AND c.creation_id = ?`,
      [playerId(req) ?? 0, id],
    );
    return rows[0] || null;
  };

  app.get('/api/picture-creations/:id', async (req, res) => {
    try {
      const row = await loadCreation(req);
      if (!row) return res.status(404).json({ error: msg(req, 'picture.notFound') });
      res.json({
        creation: {
          ...publicCreation(row),
          desc_th: row.desc_th,
          desc_en: row.desc_en,
          starter_code: row.starter_code,
        },
      });
    } catch (error) {
      logRouteError('Picture creation load error:', error);
      res.status(500).json({ error: msg(req, 'picture.loadFailed') });
    }
  });

  app.post('/api/picture-creations/:id/submit', async (req, res) => {
    if (!req.player) return res.status(401).json({ error: msg(req, 'common.signInRequired') });
    const code = String(req.body?.code ?? '');
    if (!code.trim()) return res.status(400).json({ error: msg(req, 'picture.noCode') });
    if (code.length > MAX_CODE_CHARS) {
      return res.status(400).json({ error: msg(req, 'picture.codeTooLong', { max: MAX_CODE_CHARS }) });
    }

    const busyKey = String(req.player.user_id);
    if (!submitGate.tryStart(busyKey)) return res.status(429).json({ error: msg(req, 'picture.tooFast') });

    try {
      const row = await loadCreation(req);
      if (!row) return res.status(404).json({ error: msg(req, 'picture.notFound') });
      const passPercent = Number(row.pass_percent);
      const problem = { test_kind: 'function', test_cases: casesFromGrid(gridOf(row.grid)), solution_code: row.solution_code };
      const verdict = await gradeSubmission({ problem, code, lang: requestLang(req), timeoutMs: GRADE_TIMEOUT_MS });
      const cells = cellsFrom(verdict.results || []);
      const { passed, total } = verdict;
      const percent = total > 0 ? Math.floor((passed * 100) / total) : 0;

      if (verdict.error || !passesRule(passed, total, passPercent)) {
        const firstError = (verdict.results || []).find((r) => r.error);
        return res.json({
          matched: false,
          percent,
          pass_percent: passPercent,
          passed,
          total,
          cells,
          message: verdict.error
            ? failureMessage(req, verdict)
            : (row.match_rule === 'approx'
              ? msg(req, 'picture.notCloseEnough', { percent, need: passPercent })
              : msg(req, 'picture.notMatched', { passed, total })),
          hint: firstError?.hint || '',
          errorLine: firstError?.errorLine ?? null,
        });
      }

      const par = Number(row.par) || null;
      const tokens = await countTokens(code);
      const stars = starsForRule(row.match_rule, tokens, par, passed, total);
      const userId = playerId(req);
      const result = { matched: true, percent, pass_percent: passPercent, passed, total, cells, tokens, par, stars };

      if (!userId) {
        return res.json({ ...result, firstClear: false, xp_reward: 0, currency_reward: 0, best: { stars, tokens, percent } });
      }

      const connection = await db.getConnection();
      let firstClear = false;
      let best;
      let updatedUser = null;
      try {
        await connection.beginTransaction();
        const [inserted] = await connection.query(
          `INSERT INTO picture_creation_progress (user_id, creation_id, best_tokens, best_percent, stars)
           VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, creation_id) DO NOTHING`,
          [userId, row.creation_id, tokens ?? 0, percent, stars],
        );
        firstClear = inserted.rowCount === 1;
        if (firstClear) {
          updatedUser = await applyXpRewardToUser(connection, userId, Number(row.xp_reward) || 0, Number(row.coin_reward) || 0);
          best = { stars, tokens, percent };
        } else {
          const [rows] = await connection.query(
            `UPDATE picture_creation_progress
                SET stars = GREATEST(stars, ?),
                    best_percent = GREATEST(best_percent, ?),
                    best_tokens = CASE WHEN ? > 0 THEN LEAST(best_tokens, ?) ELSE best_tokens END,
                    updated_at = CURRENT_TIMESTAMP
              WHERE user_id = ? AND creation_id = ?
              RETURNING stars, best_tokens, best_percent`,
            [stars, percent, tokens ?? 0, tokens ?? 0, userId, row.creation_id],
          );
          const saved = rows.rows?.[0] || {};
          best = {
            stars: Number(saved.stars) || stars,
            tokens: saved.best_tokens ?? tokens,
            percent: saved.best_percent == null ? percent : Number(saved.best_percent),
          };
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
      logRouteError('Picture creation submit error:', error);
      res.status(500).json({ error: msg(req, 'picture.saveFailed') });
    } finally {
      submitGate.finish(busyKey);
    }
  });
}

module.exports = { registerPictureCreationRoutes, SIZES };
