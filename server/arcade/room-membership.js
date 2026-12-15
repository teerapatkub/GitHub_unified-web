const { msg } = require('../i18n/messages');
async function removeMemberLocked(connection, room, userName) {
  const [[member]] = await connection.query(
    `SELECT id, user_name, participant_kind FROM arcade_participants
     WHERE room_id = ? AND user_name = ? FOR UPDATE`,
    [room.room_id, userName]
  );
  if (!member) return { removed: false, roomDeleted: false, nextHost: room.host_name };

  await connection.query('DELETE FROM arcade_participants WHERE id = ?', [member.id]);
  const activeLobby = room.status === 'WAITING' && room.phase === 'LOBBY' && room.current_match_id;
  const [humans] = await connection.query(
    `SELECT id, user_name, match_id FROM arcade_participants
     WHERE room_id = ? AND participant_kind = 'human'
     ORDER BY joined_at ASC, id ASC FOR UPDATE`,
    [room.room_id]
  );

  if (!humans.length) {
    await connection.query('DELETE FROM arcade_rooms WHERE room_id = ?', [room.room_id]);
    return { removed: true, roomDeleted: true, nextHost: null };
  }

  const eligibleHosts = activeLobby ? humans.filter(participant => participant.match_id == null) : humans;
  const candidates = eligibleHosts.length ? eligibleHosts : humans;
  const currentHostStillPresent = candidates.some((participant) => participant.user_name === room.host_name);
  const nextHost = currentHostStillPresent ? room.host_name : candidates[0].user_name;
  await connection.query('UPDATE arcade_rooms SET host_name = ?, updated_at = CURRENT_TIMESTAMP WHERE room_id = ?', [nextHost, room.room_id]);
  await connection.query(
    `UPDATE arcade_participants
     SET is_host = CASE WHEN participant_kind = 'human' AND user_name = ? THEN 1 ELSE 0 END
     WHERE room_id = ?`,
    [nextHost, room.room_id]
  );
  return { removed: true, roomDeleted: false, nextHost };
}

async function leaveArcadeRoom(db, roomId, userName) {
  let connection;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [[room]] = await connection.query('SELECT * FROM arcade_rooms WHERE room_id = ? FOR UPDATE', [roomId]);
    if (!room) {
      await connection.rollback();
      return { removed: false, roomDeleted: true, nextHost: null };
    }
    const result = await removeMemberLocked(connection, room, userName);
    await connection.commit();
    return result;
  } catch (error) {
    if (connection) await connection.rollback();
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

function installArcadeRoomMembership(app, db) {
  app.post('/api/arcade/rooms/:id/transfer-host', async (req, res) => {
    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      const [[room]] = await connection.query('SELECT * FROM arcade_rooms WHERE room_id = ? FOR UPDATE', [req.params.id]);
      if (!room) {
        await connection.rollback();
        return res.status(404).json({ error: msg(req, 'arcade.roomNotFound') });
      }
      const [participants] = await connection.query(
        'SELECT id, user_name, participant_kind, match_id FROM arcade_participants WHERE room_id = ? ORDER BY id FOR UPDATE',
        [room.room_id]
      );
      const actor = participants.find((participant) => participant.user_name === req.player.username);
      if (!actor || actor.participant_kind !== 'human' || room.host_name !== actor.user_name) {
        await connection.rollback();
        return res.status(403).json({ error: msg(req, 'arcade.hostOnly') });
      }
      const target = participants.find((participant) => participant.user_name === req.body.target_user_name);
      const rematchLobby = room.status === 'WAITING' && room.phase === 'LOBBY' && room.current_match_id;
      if (!target || target.participant_kind !== 'human' || (rematchLobby && target.match_id != null)) {
        await connection.rollback();
        return res.status(400).json({ error: msg(req, 'arcade.transferHumansOnly') });
      }

      await connection.query('UPDATE arcade_rooms SET host_name = ?, updated_at = CURRENT_TIMESTAMP WHERE room_id = ?', [target.user_name, room.room_id]);
      await connection.query(
        `UPDATE arcade_participants
         SET is_host = CASE WHEN participant_kind = 'human' AND user_name = ? THEN 1 ELSE 0 END
         WHERE room_id = ?`,
        [target.user_name, room.room_id]
      );
      await connection.commit();
      res.json({ success: true, message: msg(req, 'arcade.hostTransferred', { name: target.user_name }) });
    } catch (error) {
      if (connection) await connection.rollback();
      console.error('Arcade host transfer failed:', error.message);
      res.status(500).json({ error: msg(req, 'arcade.actionFailed') });
    } finally {
      if (connection) connection.release();
    }
  });

  app.post('/api/arcade/rooms/:id/kick', async (req, res) => {
    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      const [[room]] = await connection.query('SELECT * FROM arcade_rooms WHERE room_id = ? FOR UPDATE', [req.params.id]);
      if (!room) {
        await connection.rollback();
        return res.status(404).json({ error: msg(req, 'arcade.roomNotFound') });
      }
      const [[actor]] = await connection.query(
        "SELECT id FROM arcade_participants WHERE room_id = ? AND user_name = ? AND participant_kind = 'human' FOR UPDATE",
        [room.room_id, req.player.username]
      );
      if (!actor || room.host_name !== req.player.username) {
        await connection.rollback();
        return res.status(403).json({ error: msg(req, 'arcade.hostOnly') });
      }
      // Only between matches. A kick mid-match removes the player from the
      // standings and their coins, so a host could kick whoever was beating
      // them (audit 2026-12-15). Someone who stops playing is swept as stale.
      if (room.phase !== 'LOBBY' && room.phase !== 'RESULT') {
        await connection.rollback();
        return res.status(409).json({ error: msg(req, 'arcade.kickDuringMatch') });
      }
      const targetName = req.body.target_user_name;
      if (!targetName || targetName === req.player.username) {
        await connection.rollback();
        return res.status(400).json({ error: msg(req, 'arcade.hostUseLeave') });
      }
      const result = await removeMemberLocked(connection, room, targetName);
      if (!result.removed) {
        await connection.rollback();
        return res.status(404).json({ error: msg(req, 'arcade.kickNotFound') });
      }
      await connection.commit();
      res.json({ success: true, message: msg(req, 'arcade.kicked', { name: targetName }) });
    } catch (error) {
      if (connection) await connection.rollback();
      console.error('Arcade kick failed:', error.message);
      res.status(500).json({ error: msg(req, 'arcade.actionFailed') });
    } finally {
      if (connection) connection.release();
    }
  });

  app.post('/api/arcade/rooms/:id/leave', async (req, res) => {
    try {
      const result = await leaveArcadeRoom(db, req.params.id, req.player.username);
      res.json({ success: true, ...result, message: msg(req, 'arcade.left') });
    } catch (error) {
      console.error('Arcade leave failed:', error.message);
      res.status(500).json({ error: msg(req, 'arcade.actionFailed') });
    }
  });

  app.post('/api/arcade/rooms/:id/finish-choice', async (req, res) => {
    const choice = req.body.choice;
    if (!['LEAVE', 'REMAIN'].includes(choice)) return res.status(400).json({ error: msg(req, 'arcade.badFinishChoice') });

    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      const [[room]] = await connection.query('SELECT * FROM arcade_rooms WHERE room_id = ? FOR UPDATE', [req.params.id]);
      if (!room) {
        await connection.rollback();
        return res.status(404).json({ error: msg(req, 'arcade.roomNotFound') });
      }
      const [[member]] = await connection.query(
        "SELECT * FROM arcade_participants WHERE room_id = ? AND user_name = ? AND participant_kind = 'human' FOR UPDATE",
        [room.room_id, req.player.username]
      );
      if (!member) {
        await connection.rollback();
        return res.status(403).json({ error: msg(req, 'arcade.roomPlayersOnly') });
      }
      const [[match]] = await connection.query('SELECT ended_at FROM arcade_matches WHERE match_id = ?', [room.current_match_id]);
      const alreadyReopened = room.status === 'WAITING' && room.phase === 'LOBBY';
      if (!match?.ended_at || (room.phase !== 'RESULT' && !alreadyReopened)) {
        await connection.rollback();
        return res.status(409).json({ error: msg(req, 'arcade.matchNotOver') });
      }

      if (choice === 'LEAVE') {
        const result = await removeMemberLocked(connection, room, member.user_name);
        await connection.commit();
        return res.json({ success: true, choice, ...result });
      }

      if (member.match_id != null) {
        const [[capacity]] = await connection.query(
          `SELECT COUNT(*) AS occupied FROM arcade_participants
           WHERE room_id = ? AND (participant_kind = 'bot' OR match_id IS NULL)`,
          [room.room_id]
        );
        if (Number(capacity.occupied) >= Number(room.max_players)) {
          await connection.rollback();
          return res.status(409).json({ error: msg(req, 'arcade.stayRoomFull') });
        }
      }

      await connection.query(
        `UPDATE arcade_participants SET match_id = NULL, score = 0, cash = 0, is_eliminated = 0, has_submitted = 0,
         pending_round_score = NULL, submitted_code = NULL, submitted_at = NULL, score_multiplier_active = 0,
         draft_code = NULL, draft_updated_at = NULL WHERE id = ?`,
        [member.id]
      );
      const [[activeHost]] = await connection.query(
        `SELECT id FROM arcade_participants
         WHERE room_id = ? AND user_name = ? AND participant_kind = 'human' AND match_id IS NULL`,
        [room.room_id, room.host_name]
      );
      if (!activeHost) {
        await connection.query(
          'UPDATE arcade_rooms SET host_name = ?, updated_at = CURRENT_TIMESTAMP WHERE room_id = ?',
          [member.user_name, room.room_id]
        );
        await connection.query(
          `UPDATE arcade_participants
           SET is_host = CASE WHEN participant_kind = 'human' AND user_name = ? THEN 1 ELSE 0 END
           WHERE room_id = ?`,
          [member.user_name, room.room_id]
        );
      }
      if (!alreadyReopened) {
        await connection.query(
          `UPDATE arcade_rooms SET status = 'WAITING', current_round = 0, phase = 'LOBBY', phase_deadline = NULL,
           last_round_summary = NULL, updated_at = CURRENT_TIMESTAMP WHERE room_id = ?`,
          [room.room_id]
        );
      }
      await connection.commit();
      res.json({ success: true, choice });
    } catch (error) {
      if (connection) await connection.rollback();
      console.error('Arcade finish choice failed:', error.message);
      res.status(500).json({ error: msg(req, 'arcade.actionFailed') });
    } finally {
      if (connection) connection.release();
    }
  });
}

module.exports = { installArcadeRoomMembership, leaveArcadeRoom };
