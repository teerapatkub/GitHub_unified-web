// Room polling and membership responses contain public gameplay state only.
const { msg } = require('../i18n/messages');
const { requestLang } = require('../i18n/lang');
const arcadeConfig = require('../../shared/arcadeConfig.json');
const { rematchRoster } = require('./match-api');
const { gradeSubmission } = require('../problemGrader');
const { arcadeCodeJudge } = require('./code-judge');
const { summarise } = require('./code-metrics');
const { loadArcadeProblem } = require('./round-problem');
const { roundKindOf, publicRoundView } = require('./round-kinds');
function publicParticipants(rows) {
  const fields = ['id', 'room_id', 'match_id', 'user_name', 'is_host', 'score', 'cash',
    'participant_kind', 'bot_profile', 'is_eliminated', 'joined_at', 'last_seen', 'has_submitted', 'coins_awarded'];
  return rows.map(row => ({ ...Object.fromEntries(fields.filter(key => key in row).map(key => [key, row[key]])),
    ...(row.participant_kind === 'bot' ? { bot_progress: row.bot_state?.progress || 0 } : {}) }));
}

// The match draws all four problems at start, but a round's problem is only
// shown when that round begins: ROUND_n, SUMMARY_n and SHOP_n show rounds 1..n,
// and the whole line-up once the match is over. Sending all four from round 1
// let anyone, even outside the room, look rounds 2-4 up in /api/arcade/tasks
// and prepare the answers (audit 2026-12-15).
function revealedRoundTaskIds(room) {
  const ids = room.round_task_ids;
  if (!Array.isArray(ids) || room.phase === 'RESULT' || room.phase === 'LOBBY') return ids;
  const round = Number(/_(\d+)$/.exec(room.phase || '')?.[1]);
  return Number.isInteger(round) ? ids.slice(0, round) : [];
}

function installArcadeRoomReads(app, db) {
  // New players receive a zeroed career record for the lobby stats card.
  app.get('/api/arcade/players/:user_name/stats', async (req, res) => {
    try {
      const userName = req.params.user_name;
      const [rows] = await db.query(
        `SELECT user_name, matches_played, wins, best_rank, total_score, total_cash_earned
         FROM arcade_player_stats WHERE user_name = ?`,
        [userName]
      );
      const stats = rows?.[0] || {
        user_name: userName, matches_played: 0, wins: 0,
        best_rank: null, total_score: 0, total_cash_earned: 0
      };
      res.json({ success: true, stats });
    } catch (err) {
      console.error('❌ GET /api/arcade/players/:user_name/stats error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Get specific room state & participants. Polled every ~2s by every
  // connected client for the whole lobby+match lifetime, so it also doubles as
  // the presence heartbeat consumed by the stale-connection sweep below.
  app.get('/api/arcade/rooms/:id', async (req, res) => {
    try {
      const roomId = req.params.id;
      const userName = req.player.username;
      if (userName) {
        await db.query(
          `UPDATE arcade_participants SET last_seen = CURRENT_TIMESTAMP WHERE room_id = ? AND user_name = ? AND participant_kind = 'human'`,
          [roomId, userName]
        );
      }
      const [rooms] = await db.query(`SELECT r.*, m.final_standings, m.ended_at AS previous_match_ended_at, clock_timestamp() AS server_now FROM arcade_rooms r
        LEFT JOIN arcade_matches m ON m.match_id = r.current_match_id WHERE r.room_id = ?`, [roomId]);
      if (!rooms || rooms.length === 0) {
        return res.status(404).json({ error: msg(req, 'arcade.matchRoomNotFound') });
      }
      const [participants] = await db.query(
        `SELECT * FROM arcade_participants WHERE room_id = ? ORDER BY joined_at ASC`,
        [roomId]
      );
      const { password: storedPassword, server_now: serverNow, previous_match_ended_at: previousMatchEndedAt, ...roomSafe } = rooms[0];
      roomSafe.is_password_protected = Boolean(storedPassword);
      roomSafe.round_task_ids = revealedRoundTaskIds(roomSafe);
      const lobbyParticipants = roomSafe.status === 'WAITING' && roomSafe.phase === 'LOBBY'
        ? rematchRoster(roomSafe, { ended_at: previousMatchEndedAt }, participants)
        : participants;
      const viewer = participants.find(participant => participant.user_name === userName && participant.participant_kind === 'human');
      const viewerPendingChoice = roomSafe.status === 'WAITING' && roomSafe.phase === 'LOBBY'
        && Boolean(previousMatchEndedAt) && viewer?.match_id === roomSafe.current_match_id;
      // The viewer's own payout for the match on screen: match coins plus what
      // the achievement check paid (null until that check has run).
      let viewerReward = null;
      if (userName && roomSafe.current_match_id) {
        const [[receipt]] = await db.query(
          'SELECT coins, guess_coins, achievement_rewards FROM arcade_reward_receipts WHERE match_id = ? AND user_name = ?',
          [roomSafe.current_match_id, userName]
        );
        if (receipt) viewerReward = { coins: receipt.coins, guess_coins: receipt.guess_coins || 0, achievements: receipt.achievement_rewards ?? null };
      }
      res.json({
        success: true, room: roomSafe, serverNow: new Date(serverNow).getTime(),
        viewer_reward: viewerReward,
        participants: publicParticipants(lobbyParticipants),
        viewer_pending_choice: viewerPendingChoice,
        viewer_participant: viewerPendingChoice ? publicParticipants([viewer])[0] : null
      });
    } catch (err) {
      console.error('❌ GET /api/arcade/rooms/:id error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // What the current round asks of the player beyond its problem: in a fix
  // round, the AI's answer the editor opens on and how many tests it passes
  // (round-kinds.js). Only players of the match may read it, and only while
  // its round is being played.
  app.get('/api/arcade/rooms/:id/round', async (req, res) => {
    try {
      const [[room]] = await db.query('SELECT * FROM arcade_rooms WHERE room_id = ?', [req.params.id]);
      if (!room) return res.status(404).json({ error: msg(req, 'arcade.roomNotFound') });
      const [[viewer]] = await db.query(
        `SELECT match_id FROM arcade_participants WHERE room_id = ? AND user_name = ? AND participant_kind = 'human'`,
        [room.room_id, req.player.username]
      );
      if (!viewer || viewer.match_id !== room.current_match_id) return res.status(403).json({ error: msg(req, 'arcade.matchPlayersOnly') });
      const match = /^ROUND_([1-4])$/.exec(room.phase || '');
      if (room.status !== 'PLAYING' || !match) return res.status(409).json({ error: msg(req, 'arcade.notInRound') });
      const roundNum = Number(match[1]);
      const kind = roundKindOf(room, roundNum);
      const taskId = Array.isArray(room.round_task_ids) ? room.round_task_ids[roundNum - 1] : undefined;
      const problem = kind === 'write' || taskId === undefined ? null : await loadArcadeProblem(db, taskId);
      res.json({ success: true, match_id: room.current_match_id, round_num: roundNum, task_id: taskId ?? null,
        ...publicRoundView(kind, problem, `${room.current_match_id}:${req.player.username}`) });
    } catch (err) {
      console.error('❌ GET /api/arcade/rooms/:id/round error:', err.message);
      res.status(500).json({ error: msg(req, 'arcade.roundLoadFailed') });
    }
  });

  // Read another player's code during a match - the spectator view.
  //
  // The permission rule is the whole point: only a viewer who has already
  // submitted this round, or who is out of the match, may look. Anyone still able
  // to edit their own answer would simply be copying, so they are refused even
  // when the player they want to watch has finished. A viewer may always read
  // their own row back, which is what makes this double as reconnect recovery.
  //
  // Bots type real answers (ADR 0005), so their draft is served the same way.
  app.get('/api/arcade/rooms/:id/code/:user_name', async (req, res) => {
    try {
      const roomId = req.params.id;
      const target = req.params.user_name;
      const viewer = req.player.username;
      if (!viewer) return res.status(400).json({ error: msg(req, 'arcade.needViewer') });

      const [rows] = await db.query(
        `SELECT p.participant_kind, p.user_name, p.draft_code, p.submitted_code, p.has_submitted,
           p.is_eliminated, p.draft_updated_at, p.draft_revision, r.current_match_id AS match_id, r.phase
         FROM arcade_participants p JOIN arcade_rooms r ON r.room_id = p.room_id
         WHERE p.room_id = ? AND p.user_name IN (?, ?)`,
        [roomId, viewer, target]
      );
      const viewerRow = rows.find((r) => r.user_name === viewer);
      const targetRow = rows.find((r) => r.user_name === target);
      if (!viewerRow || viewerRow.participant_kind !== 'human') return res.status(404).json({ error: msg(req, 'arcade.viewerNotFound') });
      if (!targetRow) return res.status(404).json({ error: msg(req, 'arcade.playerNotInRoom') });

      const lookingAtSelf = viewer === target;
      const mayWatch = lookingAtSelf
        || Number(viewerRow.has_submitted) === 1
        || Number(viewerRow.is_eliminated) === 1;
      if (!mayWatch) {
        return res.status(403).json({ error: msg(req, 'arcade.codeAfterSubmit') });
      }

      const submitted = Number(targetRow.has_submitted) === 1;
      res.json({
        user_name: target,
        is_bot: targetRow.participant_kind === 'bot',
        match_id: targetRow.match_id,
        phase: targetRow.phase,
        has_saved_code: submitted ? targetRow.submitted_code !== null : targetRow.draft_code !== null,
        draft_revision: targetRow.draft_revision,
        is_eliminated: Boolean(targetRow.is_eliminated),
        has_submitted: submitted,
        code: (submitted ? targetRow.submitted_code : targetRow.draft_code) || '',
        updated_at: targetRow.draft_updated_at,
      });
    } catch (err) {
      console.error('❌ GET /api/arcade/rooms/:id/code/:user_name error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/arcade/players/:user_name/history', async (req, res) => {
    try {
      const userName = req.player.username;
      if (req.params.user_name !== userName) return res.status(403).json({ error: msg(req, 'arcade.historyOwnOnly') });
      const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
      const before = parseInt(req.query.before, 10);

      // Paged by match in SQL (Spec 0005 #10): pick this page's match ids
      // first, then load only their rounds. This used to fetch every round the
      // player ever played and slice in JavaScript. Filters are whitelisted
      // against shared/arcadeConfig.json; anything else is ignored.
      const where = ['h.user_name = ?', 'h.match_ended_at IS NOT NULL'];
      const args = [userName];
      if (arcadeConfig.difficulties.includes(req.query.difficulty)) {
        where.push('h.difficulty = ?');
        args.push(req.query.difficulty);
      }
      if (arcadeConfig.roundDurationModes.includes(req.query.round_duration_mode)) {
        where.push('h.round_duration_mode = ?');
        args.push(req.query.round_duration_mode);
      }
      const [[{ total }]] = await db.query(
        `SELECT COUNT(DISTINCT h.match_id) AS total FROM arcade_round_history h WHERE ${where.join(' AND ')}`,
        args
      );
      const pageWhere = Number.isFinite(before) ? [...where, 'h.match_id < ?'] : where;
      const pageArgs = Number.isFinite(before) ? [...args, before] : args;
      const [idRows] = await db.query(
        `SELECT DISTINCT h.match_id FROM arcade_round_history h WHERE ${pageWhere.join(' AND ')}
         ORDER BY h.match_id DESC LIMIT ?`,
        [...pageArgs, limit + 1]
      );
      const pageIds = idRows.slice(0, limit).map(row => row.match_id);
      const nextBefore = idRows.length > limit ? pageIds[pageIds.length - 1] : null;

      const [rows] = pageIds.length === 0 ? [[]] : await db.query(
        `SELECT h.id AS history_id, h.match_id, h.room_id, h.room_code, h.room_name, h.difficulty, h.round_duration_mode,
            h.round_num, h.code, h.pass_count, h.total_count, h.quality_score, h.time_used_seconds,
            h.score_multiplier, h.round_score, h.match_ended_at,
            h.quality_rubric, h.quality_reason, h.quality_feedback, h.quality_feedback_en, h.quality_source,
            rr.final_rank, COALESCE(rr.coins, 0) AS coins_awarded, m.round_format, m.round_kinds
        FROM arcade_round_history h
        LEFT JOIN arcade_reward_receipts rr ON rr.match_id = h.match_id AND rr.user_name = h.user_name
        LEFT JOIN arcade_matches m ON m.match_id = h.match_id
        WHERE h.user_name = ? AND h.match_id IN (${pageIds.map(() => '?').join(', ')})
        ORDER BY h.match_id DESC, h.round_num ASC`,
        [userName, ...pageIds]
      );

      // Group flat rows into matches, preserving the newest-first ordering
      // the query already established.
      const byMatch = new Map();
      for (const row of rows || []) {
        if (!byMatch.has(row.match_id)) {
          byMatch.set(row.match_id, {
            match_id: row.match_id,
            room_id: row.room_id,
            room_code: row.room_code,
            room_name: row.room_name,
            // What the match was actually played at. Needed to judge a
            // result at all: "2 of 4 rounds finished" means something
            // different in a 30-second room than a 60-second one.
            difficulty: row.difficulty,
            round_duration_mode: row.round_duration_mode,
            // Matches from before round kinds were all classic.
            round_format: row.round_format || 'classic',
            ended_at: row.match_ended_at,
            final_rank: row.final_rank,
            coins_awarded: row.coins_awarded,
            total_score: 0,
            rounds: []
          });
        }
        const match = byMatch.get(row.match_id);
        match.total_score += row.round_score || 0;
        match.rounds.push({
          history_id: row.history_id, round_num: row.round_num, round_kind: roundKindOf(row, row.round_num), code: row.code,
          pass_count: row.pass_count, total_count: row.total_count,
          quality_score: row.quality_score, time_used_seconds: row.time_used_seconds,
          score_multiplier: row.score_multiplier,
          round_score: row.round_score,
          quality_rubric: row.quality_rubric, quality_reason: row.quality_reason,
          quality_feedback: row.quality_feedback, quality_feedback_en: row.quality_feedback_en, quality_source: row.quality_source
        });
      }

      res.json({ success: true, matches: Array.from(byMatch.values()), next_before: nextBefore, total_matches: Number(total) || 0 });
    } catch (err) {
      console.error('❌ GET /api/arcade/players/:user_name/history error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/arcade/rooms/:id/round-history', async (req, res) => {
    try {
      const roomId = req.params.id;
      const userName = req.player.username;
      if (!userName) return res.status(400).json({ error: msg(req, 'arcade.needPlayerName') });

      const [rows] = await db.query(
        `SELECT h.id AS history_id, h.round_num, h.code, h.pass_count, h.total_count, h.quality_score, h.time_used_seconds,
          h.score_multiplier, h.round_score, h.match_ended_at,
          h.quality_rubric, h.quality_reason, h.quality_feedback, h.quality_feedback_en, h.quality_source, m.round_kinds
        FROM arcade_round_history h LEFT JOIN arcade_matches m ON m.match_id = h.match_id
        WHERE h.room_id = ? AND h.user_name = ?
         AND h.match_id = COALESCE(?, (SELECT current_match_id FROM arcade_rooms WHERE room_id = ?))
        ORDER BY h.round_num ASC`,
        [roomId, userName, req.query.match_id || null, roomId]
      );
      res.json({ success: true, history: (rows || []).map(({ round_kinds: _kinds, ...row }) => ({
        ...row, round_kind: roundKindOf({ round_kinds: _kinds }, row.round_num),
      })) });
    } catch (err) {
      console.error('❌ GET /api/arcade/rooms/:id/round-history error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // A few sentences of advice on one finished round (ADR 0007). Written by
  // the local model once and kept in quality_feedback; it never changes a score. Only
  // the round's own player may ask, and only after the match is over, so the
  // advice cannot coach anyone mid-match. Without a model, or when it fails,
  // the answer is the measured findings and nothing is stored, so it can be
  // tried again later.
  // One model call per round even when the panel asks twice at once.
  const adviceInFlight = new Map();
  app.post('/api/arcade/history/:historyId/advice', async (req, res) => {
    const historyId = Number(req.params.historyId);
    if (!Number.isSafeInteger(historyId) || historyId <= 0) return res.status(400).json({ error: msg(req, 'arcade.badRoundId') });
    try {
      const [[row]] = await db.query(
        `SELECT h.id, h.user_name, h.round_num, h.code, h.match_ended_at, h.quality_rubric, h.quality_reason,
            h.quality_feedback, h.quality_feedback_en, h.quality_source, m.round_task_ids
         FROM arcade_round_history h LEFT JOIN arcade_matches m ON m.match_id = h.match_id
         WHERE h.id = ?`, [historyId]);
      // Someone else's round and no round look the same: ids are not a way to
      // find out who played what.
      if (!row || row.user_name !== req.player.username) return res.status(404).json({ error: msg(req, 'arcade.roundNotFound') });
      if (!row.match_ended_at) return res.status(409).json({ error: msg(req, 'arcade.adviceAfterMatch') });
      // Only rows scored by measurement (or by the model judge before it,
      // ADR 0006) ever get model-written text here; an untouched starter, a
      // flagged answer or a fallback keeps the server's own fixed message.
      const lang = requestLang(req);
      const en = lang === 'en';
      // Advice is kept once per language: Thai in quality_feedback, English in
      // quality_feedback_en. A row holding only the other language is asked
      // for again in this one (the model, or the measured findings).
      const stored = en ? row.quality_feedback_en : row.quality_feedback;
      const storedSource = ['metrics', 'ai'].includes(row.quality_source) ? 'ai' : 'metrics';
      if (stored) return res.json({ advice: stored, source: storedSource });
      // A fixed message the server wrote itself (untouched starter, flagged
      // answer) is not model advice: it is shown in whichever language exists
      // rather than being sent to the model.
      if (row.quality_feedback && !['metrics', 'ai'].includes(row.quality_source)) {
        return res.json({ advice: row.quality_feedback, source: 'metrics' });
      }

      const findings = row.quality_rubric?.findings || [];
      const summary = summarise(findings, lang);
      const judged = { rubric: row.quality_rubric, reason: en ? summary.reason : row.quality_reason, feedback: summary.feedback };
      if (!row.quality_rubric) return res.json({ advice: judged.feedback || judged.reason || '', source: 'metrics' });
      const taskId = Array.isArray(row.round_task_ids) ? row.round_task_ids[row.round_num - 1] : undefined;
      const problem = await loadArcadeProblem(db, taskId);

      // A match from before round_task_ids was kept has no problem to show the
      // model; the code and the findings still say enough.
      // One call per round and language.
      const flightKey = `${historyId}:${lang}`;
      if (!adviceInFlight.has(flightKey)) {
        adviceInFlight.set(flightKey, (async () => {
          const verdict = problem ? await gradeSubmission({ problem, code: row.code || '', lang }) : null;
          const advice = await arcadeCodeJudge().advise({ problem, code: row.code || '', verdict, judged, lang });
          if (advice.source === 'ai') {
            if (en) {
              await db.query('UPDATE arcade_round_history SET quality_feedback_en = ? WHERE id = ? AND quality_feedback_en IS NULL', [advice.text, historyId]);
            } else {
              await db.query('UPDATE arcade_round_history SET quality_feedback = ? WHERE id = ? AND quality_feedback IS NULL', [advice.text, historyId]);
            }
          }
          return advice;
        })().finally(() => adviceInFlight.delete(flightKey)));
      }
      const advice = await adviceInFlight.get(flightKey);
      res.json({ advice: advice.text, source: advice.source });
    } catch (err) {
      console.error('❌ POST /api/arcade/history/:id/advice error:', err.message);
      res.status(500).json({ error: msg(req, 'arcade.adviceLoadFailed') });
    }
  });
}
module.exports = { installArcadeRoomReads, publicParticipants };
