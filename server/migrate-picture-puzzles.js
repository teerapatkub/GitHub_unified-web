// The picture mini game (docs/superpowers/specs/2026-12-10-picture-minigame-design.md):
// its 24 puzzles in the shared problem bank under mode 'picture', and one row
// per player per puzzle for stars and the one-time reward.
//
// The puzzles come from picture-puzzles/puzzles.json, built from
// picture-puzzles/source.js by running each answer (scripts/build-picture-puzzles.js).
// Only this file is in the checksum, like migrate-content-en.js: this runs once
// per database, so a later edit to a puzzle ships as a new migration.
const { casesFromGrid } = require('./picturePuzzles');

async function migratePicturePuzzles(db, puzzles = require('./picture-puzzles/puzzles.json')) {
  await db.query(`CREATE TABLE IF NOT EXISTS picture_puzzle_progress (
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    problem_id BIGINT NOT NULL REFERENCES problems(problem_id) ON DELETE CASCADE,
    best_tokens INTEGER NOT NULL,
    stars SMALLINT NOT NULL,
    first_cleared_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, problem_id)
  )`);
  await db.query('ALTER TABLE picture_puzzle_progress ENABLE ROW LEVEL SECURITY');
  await db.query('REVOKE ALL ON picture_puzzle_progress FROM PUBLIC');

  for (const p of puzzles) {
    const [existing] = await db.query(
      "SELECT 1 FROM problem_modes WHERE mode = 'picture' AND entry_id = ?",
      [p.entry_id],
    );
    if (existing.length) continue;
    const [inserted] = await db.query(
      `INSERT INTO problems (title_th, title_en, desc_th, desc_en, hint_th, hint_en,
                             starter_code, solution_code, test_kind, test_cases)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'function', ?::jsonb) RETURNING problem_id`,
      [p.title_th, p.title_en, p.desc_th, p.desc_en, p.hint_th, p.hint_en,
       p.starter_code, p.solution_code, JSON.stringify(casesFromGrid(p.grid))],
    );
    const problemId = inserted.insertId;
    await db.query(
      `INSERT INTO problem_modes (mode, entry_id, problem_id, order_index, difficulty,
                                  xp_reward, coin_reward, extra, is_active)
       VALUES ('picture', ?, ?, ?, ?, ?, ?, ?::jsonb, 1)`,
      [p.entry_id, problemId, String(p.entry_id), p.difficulty, p.xp_reward, p.coin_reward,
       JSON.stringify({ chapter: p.chapter, width: p.width, height: p.height, grid: p.grid, par: p.par })],
    );
  }
}

module.exports = { migratePicturePuzzles };
