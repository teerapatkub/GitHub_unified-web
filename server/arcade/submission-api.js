// Both writes use the authenticated player and the same room/participant locks.
// Grading is still performed by the server when the round closes.
const { msg } = require('../i18n/messages');
const { verifiedMultiplier } = require('./self-effects');
const { arcadeCodeJudge } = require('./code-judge');
const { loadArcadeProblem, roundTaskIdOf } = require('./round-problem');
const { roundKindOf, isChoiceKind, choiceOptions } = require('./round-kinds');

// Measure an answer's quality the moment it is sent, outside every
// transaction, so the verdict is cached before the round closes (ADR 0007).
// Best effort: if this fails, the round finalizer measures it itself.
function startJudging(db, room, roundNum, code) {
  const taskId = roundTaskIdOf(room, roundNum);
  if (taskId === undefined) return;
  (async () => {
    const problem = await loadArcadeProblem(db, taskId);
    if (!problem) return;
    await arcadeCodeJudge().judge({ taskId, problem, code: code.slice(0, 4000) });
  })().catch(error => console.error('Arcade early judging failed:', error.message));
}
function installArcadeSubmissions(app, db) {
  for (const action of ['submit-round', 'code-draft']) {
    app.post(`/api/arcade/rooms/:id/${action}`, async (req, res) => {
      const { match_id: matchId, round_num: roundNum, code: sentCode, choice } = req.body || {};
      // Code for a write or fix round, an option id for a choice round
      // (round-kinds.js); which one is checked once the room's round is known.
      if (!Number.isSafeInteger(matchId) || matchId <= 0
        || !Number.isInteger(roundNum) || roundNum < 1 || roundNum > 4
        || (sentCode !== undefined && (typeof sentCode !== 'string' || sentCode.length > 20000))
        || (choice !== undefined && (typeof choice !== 'string' || choice.length > 8))) {
        return res.status(400).json({ error: msg(req, 'arcade.badSubmission') });
      }
      let code = sentCode;
      let connection;
      try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const reject = async (status, error) => {
          await connection.rollback();
          return res.status(status).json({ error });
        };
        const [[room]] = await connection.query('SELECT * FROM arcade_rooms WHERE room_id = ? FOR UPDATE', [req.params.id]);
        if (!room) return await reject(404, msg(req, 'arcade.roomNotFound'));
        const [[player]] = await connection.query(
          'SELECT * FROM arcade_participants WHERE room_id = ? AND user_name = ? FOR UPDATE',
          [room.room_id, req.player.username]
        );
        if (!player || player.participant_kind !== 'human') return await reject(403, msg(req, 'arcade.roomPlayersOnly'));
        if (room.current_match_id !== matchId || player.match_id !== matchId
          || room.status !== 'PLAYING' || room.phase !== `ROUND_${roundNum}`) {
          return await reject(409, msg(req, 'arcade.roundChanged'));
        }
        if (player.is_eliminated) return await reject(403, msg(req, 'arcade.eliminated'));
        const kind = roundKindOf(room, roundNum);
        if (isChoiceKind(kind)) {
          if (action === 'code-draft') return await reject(409, msg(req, 'arcade.choiceNoDraft'));
          const options = choiceOptions(kind, await loadArcadeProblem(connection, roundTaskIdOf(room, roundNum)));
          if (!options?.some(option => option.id === choice)) return await reject(400, msg(req, 'arcade.pickOption'));
          code = choice;
        } else if (typeof code !== 'string') {
          return await reject(400, msg(req, 'arcade.badSubmission'));
        }
        const revision = req.body.draft_revision;
        const submitting = action === 'submit-round';
        if (player.has_submitted) {
          // A lost response can be retried, but a different answer cannot replace it.
          if (!submitting || player.submitted_code !== code) {
            return await reject(409, msg(req, 'arcade.submittedRound'));
          }
          await connection.commit();
          return res.json({ success: true, match_id: matchId, round_num: roundNum });
        }
        if (!submitting && revision !== undefined) {
          if (!Number.isSafeInteger(revision) || revision < 0) return await reject(400, msg(req, 'arcade.badDraftRevision'));
          if (revision !== player.draft_revision) {
            if (revision + 1 === player.draft_revision && code === player.draft_code) {
              await connection.commit();
              return res.json({ success: true, match_id: matchId, round_num: roundNum, draft_revision: player.draft_revision });
            }
            return await reject(409, msg(req, 'arcade.draftChanged'));
          }
        }
        // Read the actual database clock AFTER acquiring locks. CURRENT_TIMESTAMP
        // is frozen at BEGIN and could admit a request that waited past the deadline.
        const [[timing]] = await connection.query(
          `SELECT clock_timestamp() AS received_at, phase_deadline > clock_timestamp() AS is_open
           FROM arcade_rooms WHERE room_id = ?`, [room.room_id]
        );
        if (!timing.is_open) return await reject(409, msg(req, 'arcade.submitClosed'));
        if (submitting) {
          const multiplierActive = await verifiedMultiplier(connection, matchId, player.user_name, room.phase, timing.received_at);
          await connection.query(
            `UPDATE arcade_participants SET submitted_code = ?, submitted_at = ?, has_submitted = 1,
             score_multiplier_active = ? WHERE id = ? AND has_submitted = 0`,
            [code, timing.received_at, multiplierActive, player.id]
          );
        } else {
          await connection.query(
            'UPDATE arcade_participants SET draft_code = ?, draft_updated_at = ?, draft_revision = draft_revision + 1 WHERE id = ?',
            [code, timing.received_at, player.id]
          );
        }
        await connection.commit();
        res.json({ success: true, match_id: matchId, round_num: roundNum, ...(!submitting ? { draft_revision: player.draft_revision + 1 } : {}) });
        if (submitting && !isChoiceKind(kind)) startJudging(db, room, roundNum, code);
      } catch (error) {
        if (connection) await connection.rollback();
        console.error('Arcade answer write failed:', error.message);
        res.status(500).json({ error: msg(req, 'arcade.answerSaveFailed') });
      } finally {
        if (connection) connection.release();
      }
    });
  }
}
module.exports = { installArcadeSubmissions };
