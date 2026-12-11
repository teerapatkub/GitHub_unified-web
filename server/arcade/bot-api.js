const { msg } = require('../i18n/messages');
const { randomInt, randomUUID } = require('node:crypto');
const profiles = require('../../shared/arcadeBotProfiles.json');
const { publicParticipants } = require('./room-api');
const { rematchRoster } = require('./match-api');

function installArcadeBots(app, db) {
  // A later account registration must not acquire control of an existing bot.
  // Numeric room ids only, in the path itself: server.js validates every :id
  // with app.param, and Express runs that for middleware paths too, so a
  // '/api/arcade/rooms/:id' prefix here would answer /rooms/create and
  // /rooms/join with a 400 whenever this ran before those routes.
  app.use(/^\/api\/arcade\/rooms\/(?<id>[0-9]+)(?=\/|$)/, async (req, res, next) => {
    try {
      const [[actor]] = await db.query('SELECT participant_kind FROM arcade_participants WHERE room_id = ? AND user_name = ?', [req.params.id, req.player.username]);
      if (actor?.participant_kind === 'bot') return res.status(403).json({ error: msg(req, 'arcade.humansOnly') });
      next();
    } catch (error) { next(error); }
  });
  app.post('/api/arcade/rooms/:id/add-bot', async (req, res) => {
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
      const [participants] = await connection.query('SELECT * FROM arcade_participants WHERE room_id = ?', [room.room_id]);
      if (room.status !== 'WAITING' || room.phase !== 'LOBBY') return await reject(409, msg(req, 'arcade.addBotBeforeStart'));
      const [[previousMatch]] = room.current_match_id
        ? await connection.query('SELECT ended_at FROM arcade_matches WHERE match_id = ?', [room.current_match_id])
        : [[null]];
      const active = rematchRoster(room, previousMatch, participants);
      if (room.host_name !== req.player.username || !active.some(p => p.user_name === req.player.username && p.participant_kind === 'human')) return await reject(403, msg(req, 'arcade.hostOnly'));
      if (active.length >= room.max_players) return await reject(409, msg(req, 'arcade.roomFull'));
      // Prefer a persona nobody in the room has yet, so a full room shows
      // the different play styles instead of three copies of one.
      const used = new Set(active.map(p => p.bot_profile).filter(Boolean));
      const unused = profiles.filter(p => !used.has(p.id));
      const pool = unused.length ? unused : profiles;
      const profile = pool[randomInt(pool.length)];
      let name = profile.name;
      for (;;) {
        const [accounts] = await connection.query('SELECT user_id FROM users WHERE username = ?', [name]);
        if (!accounts.length && !participants.some(p => p.user_name === name)) break;
        name = `${profile.name}_${randomUUID().slice(0, 8)}`;
      }
      await connection.query("INSERT INTO arcade_participants (room_id, user_name, participant_kind, bot_profile) VALUES (?, ?, 'bot', ?)", [room.room_id, name, profile.id]);
      const [updated] = await connection.query('SELECT * FROM arcade_participants WHERE room_id = ? ORDER BY joined_at, id', [room.room_id]);
      await connection.commit();
      res.json({ success: true, bot_name: name, participants: publicParticipants(rematchRoster(room, previousMatch, updated)) });
    } catch (error) {
      if (connection) await connection.rollback();
      console.error('Arcade add bot failed:', error.message);
      res.status(500).json({ error: msg(req, 'arcade.addBotFailed') });
    } finally {
      if (connection) connection.release();
    }
  });
}
module.exports = { installArcadeBots };
