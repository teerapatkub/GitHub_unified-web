const arcadeConfig = require('../../shared/arcadeConfig.json');
const { finalOrder } = require('./standings');

// The caller owns the room/participant locks and commits this with RESULT.
async function settleArcadeRewards(connection, room) {
  const [seats] = await connection.query(
    'SELECT * FROM arcade_participants WHERE room_id = ? AND match_id = ? ORDER BY id',
    [room.room_id, room.current_match_id]
  );
  // Survivors first, then by how late a player went out, then those who lost
  // for never scoring (one shared last rank). Level totals follow the same
  // rules as the elimination itself (standings.js), never joining order.
  const ordered = finalOrder(seats.map(p => ({
    ...p, name: p.user_name, total: p.score || 0, marks: Array.isArray(p.round_marks) ? p.round_marks : [],
    eliminated: Boolean(p.is_eliminated), eliminatedRound: p.eliminated_round, noScore: Boolean(p.eliminated_no_score),
  })));
  const standings = ordered.map(entry => entry.player);
  const rankOf = new Map(ordered.map(entry => [entry.player.user_name, entry.rank]));
  // Lock accounts in a consistent order, even when the same people finish
  // different rooms concurrently. Bots/unregistered names have no wallet.
  // Spectators who guessed and then left the room are locked with the rest.
  const [accounts] = await connection.query(`SELECT u.user_id, u.username FROM users u
    WHERE u.username IN (SELECT user_name FROM arcade_participants
        WHERE room_id = ? AND match_id = ? AND participant_kind = 'human')
      OR u.username IN (SELECT user_name FROM arcade_spectator_guesses WHERE match_id = ?)
    ORDER BY u.user_id FOR UPDATE OF u`,
  [room.room_id, room.current_match_id, room.current_match_id]);
  // A spectator who named the winner gets a small fixed reward (Spec 0005 #24).
  // Paid with the receipt below, which is written once per match, so a settle
  // that runs twice cannot pay it twice. It changes no player's score or cash.
  // No survivor (everyone lost for never scoring) means no winner to guess.
  const winner = standings[0] && !standings[0].eliminated ? standings[0].user_name : null;
  const [guesses] = await connection.query('SELECT user_name, guessed_name FROM arcade_spectator_guesses WHERE match_id = ?',
    [room.current_match_id]);
  const guessedRight = new Set(guesses.filter(guess => guess.guessed_name === winner).map(guess => guess.user_name));
  const guessReward = Number(arcadeConfig.spectatorGuessReward) || 0;
  for (const account of accounts) {
    const index = standings.findIndex(p => p.user_name === account.username);
    if (index < 0) {
      // Left the room after guessing: no seat, so no rank and no receipt. The
      // guess row records the payout, set once, so it pays once.
      if (!guessedRight.has(account.username) || !guessReward) continue;
      const [paid] = await connection.query(
        'UPDATE arcade_spectator_guesses SET paid_coins = ? WHERE match_id = ? AND user_name = ? AND paid_coins IS NULL',
        [guessReward, room.current_match_id, account.username]
      );
      if (paid.affectedRows) {
        await connection.query('UPDATE users SET virtual_currency = COALESCE(virtual_currency, 0) + ? WHERE user_id = ?', [guessReward, account.user_id]);
      }
      continue;
    }
    const player = standings[index];
    const rank = rankOf.get(player.user_name);
    const won = player.user_name === winner;
    // Losing for never scoring pays nothing (design 2026-12-15).
    const coins = player.noScore ? 0
      : Number(arcadeConfig.coinRewardByRank[String(rank)] ?? arcadeConfig.coinRewardParticipation ?? 0);
    const guessCoins = guessedRight.has(account.username) ? guessReward : 0;
    const [inserted] = await connection.query(`INSERT INTO arcade_reward_receipts
      (match_id, user_id, user_name, final_rank, score, cash, coins, guess_coins)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (match_id, user_id) DO NOTHING`,
    [room.current_match_id, account.user_id, account.username, rank, player.score || 0, player.cash || 0, coins, guessCoins]);
    if (!inserted.affectedRows) continue;
    // This mode grants coins only. Increment the shared wallet without rewriting XP/level.
    await connection.query('UPDATE users SET virtual_currency = COALESCE(virtual_currency, 0) + ? WHERE user_id = ?', [coins + guessCoins, account.user_id]);
    await connection.query(`INSERT INTO arcade_player_stats
      (user_name, matches_played, wins, best_rank, total_score, total_cash_earned, updated_at)
      VALUES (?, 1, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT (user_name) DO UPDATE SET
        matches_played = arcade_player_stats.matches_played + 1,
        wins = arcade_player_stats.wins + EXCLUDED.wins,
        best_rank = LEAST(COALESCE(arcade_player_stats.best_rank, EXCLUDED.best_rank), EXCLUDED.best_rank),
        total_score = arcade_player_stats.total_score + EXCLUDED.total_score,
        total_cash_earned = arcade_player_stats.total_cash_earned + EXCLUDED.total_cash_earned,
        updated_at = CURRENT_TIMESTAMP`,
    [account.username, won ? 1 : 0, player.noScore ? null : rank, player.score || 0, player.cash || 0]);
    await connection.query('UPDATE arcade_participants SET coins_awarded = ? WHERE id = ? AND match_id = ?', [coins, player.id, room.current_match_id]);
    player.coins_awarded = coins;
  }
  const finalStandings = standings.map(player => ({
    name: player.user_name, rank: rankOf.get(player.user_name), score: player.score || 0,
    eliminated: Boolean(player.is_eliminated), coins: player.coins_awarded || 0,
    ...(player.noScore ? { noScore: true } : {}),
  }));
  await connection.query('UPDATE arcade_matches SET ended_at = CURRENT_TIMESTAMP, final_standings = ? WHERE match_id = ? AND ended_at IS NULL', [JSON.stringify(finalStandings), room.current_match_id]);
  await connection.query('UPDATE arcade_round_history SET match_ended_at = CURRENT_TIMESTAMP WHERE match_id = ? AND match_ended_at IS NULL', [room.current_match_id]);
}

// Stores what the post-match achievement check paid, beside the match coins,
// so the result screen can show the whole amount the account received (A10).
// Only the first check for a match is kept: achievements unlock once, so a
// retried tick would otherwise overwrite the real list with [].
async function recordArcadeAchievementRewards(db, matchId, userId, unlocked) {
  const rewards = (unlocked || []).map(({ code, name, reward }) => ({ code, name, reward: Number(reward) || 0 }));
  await db.query(
    'UPDATE arcade_reward_receipts SET achievement_rewards = ? WHERE match_id = ? AND user_id = ? AND achievement_rewards IS NULL',
    [JSON.stringify(rewards), matchId, userId]
  );
}

module.exports = { settleArcadeRewards, recordArcadeAchievementRewards };
