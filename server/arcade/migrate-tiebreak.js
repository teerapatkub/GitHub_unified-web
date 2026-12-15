// Per-round results and how a player went out, for settling level totals by
// play instead of by joining order (arcade/standings.js, 2026-12-15).
//   round_marks          [{ round, score, pass, quality, elapsed }] this match
//   eliminated_round     the round a player was cut in
//   eliminated_no_score  cut because nobody on the line had ever scored
async function migrateArcadeTiebreak(db) {
  await db.query(`ALTER TABLE arcade_participants
    ADD COLUMN IF NOT EXISTS round_marks JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS eliminated_round SMALLINT,
    ADD COLUMN IF NOT EXISTS eliminated_no_score BOOLEAN NOT NULL DEFAULT FALSE`);
}

module.exports = { migrateArcadeTiebreak };
