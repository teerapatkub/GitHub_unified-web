// The picture creations API (docs/superpowers/specs/2026-12-11-picture-creations-design.md).
//
// A creation is a picture in picture_creations, outside the shared problem
// bank. It is graded by the same grader as everything else: the stored picture
// becomes one `function` test case per square. An 'exact' creation passes on
// every square; an 'approx' one on at least pass_percent of them. There are no
// stars: a creation is passed or not. The reward is coins only, set by the
// picture's size (RULES in picture-creations/source.js), paid once per player
// per creation, guarded the same way as the 24 puzzles.
//
// Players paint pictures by hand and publish them at once, one per Bangkok day
// (a unique index, migrate-picture-creations-by-players.js). A player earns
// nothing from their own picture, and an admin can hide one.

const { gradeSubmission } = require('./problemGrader');
const { passesRule } = require('./pictureStars');
const { RULES, STARTER } = require('./picture-creations/source');
const { casesFromGrid, COLOR_OF } = require('./picturePuzzles');
const { msg } = require('./i18n/messages');
const { requestLang } = require('./i18n/lang');
const {
  MAX_CODE_CHARS, GRADE_TIMEOUT_MS, cellsFrom, failureMessage, submitGate,
} = require('./pictureShared');

const SIZES = [8, 10, 16, 32];

const COLUMNS = `c.creation_id, c.title_th, c.title_en, c.theme, c.size, c.grid, c.match_rule,
       c.pass_percent, c.creator_user_id, u.username AS creator_name, g.user_id AS cleared_by, g.best_percent`;

const MAX_TITLE = 40;
const MAX_DESC = 200;
// Control characters out, ends trimmed (CLAUDE.md: validate every player input).
const cleanText = (raw) => String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

// A painted picture: `size` rows of `size` colour letters each (COLOR_OF).
function validGrid(grid, size) {
  return Array.isArray(grid) && grid.length === size
    && grid.every((row) => typeof row === 'string' && row.length === size && [...row].every((l) => COLOR_OF[l]));
}

// A reference answer for a painted picture, kept so every creation has a
// solution_code that draws it (the grader reads the function's name from it).
function answerFor(grid) {
  const used = [...new Set(grid.join(''))].sort();
  const names = used.map((l) => `"${l}": "${COLOR_OF[l]}"`).join(', ');
  const rows = grid.map((row) => `        "${row}",`).join('\n');
  return `def color(x, y):\n    rows = [\n${rows}\n    ]\n    names = {${names}}\n    return names[rows[y][x]]\n`;
}

// The first-clear reward of a picture this size. Its row's own xp_reward and
// coin_reward columns are not read (see RULES).
const rewardFor = (size) => ({ xp: RULES[size]?.xp_reward ?? 0, coins: RULES[size]?.coin_reward ?? 0 });

const gridOf = (value) => (Array.isArray(value) ? value : JSON.parse(String(value || '[]')));

// Never the solution: it is the answer.
function publicCreation(row, userId = null) {
  return {
    id: Number(row.creation_id),
    title_th: row.title_th,
    title_en: row.title_en,
    theme: row.theme,
    size: Number(row.size),
    grid: gridOf(row.grid),
    match_rule: row.match_rule,
    pass_percent: Number(row.pass_percent),
    xp_reward: rewardFor(Number(row.size)).xp,
    coin_reward: rewardFor(Number(row.size)).coins,
    best_percent: row.best_percent == null ? null : Number(row.best_percent),
    cleared: row.cleared_by != null,
    creator_name: row.creator_name || null,
    mine: userId != null && row.creator_user_id != null && Number(row.creator_user_id) === userId,
  };
}

function registerPictureCreationRoutes(app, { db, applyXpRewardToUser, evaluateAchievements, isGuestUserId, logRouteError }) {
  const playerId = (req) => {
    const id = req.player?.user_id;
    return id && !isGuestUserId(id) ? Number(id) : null;
  };
  const progressJoin = `LEFT JOIN users u ON u.user_id = c.creator_user_id
    LEFT JOIN picture_creation_progress g ON g.creation_id = c.creation_id AND g.user_id = ?`;
  const isAdmin = (req) => req.player?.role === 'admin';
  // Test accounts (PICTURE_UNLIMITED_EMAILS, comma-separated, read per request so
  // a change to .env applies on restart) skip the one-a-day limit. Their pictures
  // are stored with no created_day, so the one-a-day index never sees them.
  const unlimited = (req) => {
    const email = String(req.player?.email || '').trim().toLowerCase();
    if (!email) return false;
    return String(process.env.PICTURE_UNLIMITED_EMAILS || '')
      .split(',').map((e) => e.trim().toLowerCase()).includes(email);
  };
  const createdToday = async (userId) => {
    const [rows] = await db.query(
      `SELECT 1 FROM picture_creations
        WHERE creator_user_id = ? AND created_day = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date`,
      [userId],
    );
    return rows.length > 0;
  };

  // Registered before /:id so "quota" is not read as an id.
  app.get('/api/picture-creations/quota', async (req, res) => {
    const userId = playerId(req);
    if (!userId) return res.json({ canCreate: false, signedIn: false });
    try {
      res.json({ canCreate: unlimited(req) || !(await createdToday(userId)), signedIn: true });
    } catch (error) {
      logRouteError('Picture creation quota error:', error);
      res.status(500).json({ error: msg(req, 'picture.loadFailed') });
    }
  });

  app.post('/api/picture-creations', async (req, res) => {
    const userId = playerId(req);
    if (!userId) return res.status(401).json({ error: msg(req, 'common.signInRequired') });
    const body = req.body || {};
    const size = Number(body.size);
    const title = cleanText(body.title);
    const description = cleanText(body.description);
    if (!SIZES.includes(size)) return res.status(400).json({ error: msg(req, 'picture.badSize', { sizes: SIZES.join(', ') }) });
    if (!title || title.length > MAX_TITLE) return res.status(400).json({ error: msg(req, 'picture.badTitle', { max: MAX_TITLE }) });
    if (description.length > MAX_DESC) return res.status(400).json({ error: msg(req, 'picture.badDescription', { max: MAX_DESC }) });
    if (!validGrid(body.grid, size)) return res.status(400).json({ error: msg(req, 'picture.badGrid') });

    const rule = RULES[size];
    try {
      const [result] = await db.query(
        `INSERT INTO picture_creations (creator_user_id, title_th, title_en, desc_th, desc_en, theme, size, grid,
                                        starter_code, solution_code, par, match_rule, pass_percent,
                                        xp_reward, coin_reward, status, created_day)
         VALUES (?, ?, ?, ?, ?, '', ?, ?::jsonb, ?, ?, 0, ?, ?, ?, ?, 'published',
                 CASE WHEN ? THEN NULL ELSE (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Bangkok')::date END)
         RETURNING creation_id`,
        [userId, title, title, description, description, size, JSON.stringify(body.grid),
         STARTER, answerFor(body.grid), rule.match_rule, rule.pass_percent, rule.xp_reward, rule.coin_reward, unlimited(req)],
      );
      const created = Array.isArray(result) ? result[0] : result.rows?.[0];
      const [rows] = await db.query(
        `SELECT ${COLUMNS} FROM picture_creations c ${progressJoin} WHERE c.creation_id = ?`,
        [userId, created.creation_id],
      );
      res.status(201).json({ creation: publicCreation(rows[0], userId) });
    } catch (error) {
      // picture_creations_one_a_day: this player already made today's picture.
      if (error?.code === '23505') return res.status(429).json({ error: msg(req, 'picture.onePerDay') });
      logRouteError('Picture creation create error:', error);
      res.status(500).json({ error: msg(req, 'picture.createFailed') });
    }
  });

  app.post('/api/picture-creations/:id/hide', async (req, res) => {
    if (!req.player) return res.status(401).json({ error: msg(req, 'common.signInRequired') });
    if (!isAdmin(req)) return res.status(403).json({ error: msg(req, 'picture.adminOnly') });
    const id = Number(req.params.id);
    if (!/^\d+$/.test(String(req.params.id)) || !Number.isInteger(id) || id <= 0) {
      return res.status(404).json({ error: msg(req, 'picture.notFound') });
    }
    try {
      const [result] = await db.query(
        "UPDATE picture_creations SET status = 'hidden' WHERE creation_id = ? AND status = 'published' RETURNING creation_id",
        [id],
      );
      const hidden = Array.isArray(result) ? result.length : (result.rows?.length ?? result.rowCount);
      if (!hidden) return res.status(404).json({ error: msg(req, 'picture.notFound') });
      res.json({ hidden: true });
    } catch (error) {
      logRouteError('Picture creation hide error:', error);
      res.status(500).json({ error: msg(req, 'picture.saveFailed') });
    }
  });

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
      res.json({ creations: rows.map((row) => publicCreation(row, playerId(req))) });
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
          ...publicCreation(row, playerId(req)),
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

      const userId = playerId(req);
      const reward = rewardFor(Number(row.size));
      const result = { matched: true, percent, pass_percent: passPercent, passed, total, cells };

      // A guest, or the picture's own maker: no reward (nobody farms their own picture).
      const own = userId != null && Number(row.creator_user_id) === userId;
      if (!userId || own) {
        return res.json({ ...result, own, firstClear: false, xp_reward: 0, currency_reward: 0, best: { percent } });
      }

      const connection = await db.getConnection();
      let firstClear = false;
      let best;
      let updatedUser = null;
      try {
        await connection.beginTransaction();
        // best_tokens and stars are NOT NULL columns from before creations lost
        // their stars; they are written as 0 and never read.
        const [inserted] = await connection.query(
          `INSERT INTO picture_creation_progress (user_id, creation_id, best_tokens, best_percent, stars)
           VALUES (?, ?, 0, ?, 0) ON CONFLICT (user_id, creation_id) DO NOTHING`,
          [userId, row.creation_id, percent],
        );
        firstClear = inserted.rowCount === 1;
        if (firstClear) {
          updatedUser = await applyXpRewardToUser(connection, userId, reward.xp, reward.coins);
          best = { percent };
        } else {
          const [rows] = await connection.query(
            `UPDATE picture_creation_progress
                SET best_percent = GREATEST(best_percent, ?),
                    updated_at = CURRENT_TIMESTAMP
              WHERE user_id = ? AND creation_id = ?
              RETURNING best_percent`,
            [percent, userId, row.creation_id],
          );
          const saved = rows.rows?.[0] || {};
          best = { percent: saved.best_percent == null ? percent : Number(saved.best_percent) };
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
        xp_reward: firstClear ? reward.xp : 0,
        currency_reward: firstClear ? reward.coins : 0,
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
