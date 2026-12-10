// Picture creations (docs/superpowers/specs/2026-12-11-picture-creations-design.md):
// pictures outside the 24 practice puzzles, in their own table so that players
// can publish their own later without the shared problem bank's rules (both
// languages, a locked code baseline). The four samples come from
// picture-creations/creations.json, built by scripts/build-picture-creations.js.
// Only this file is in the checksum: a later edit to a sample ships as a new migration.
async function migratePictureCreations(db, creations = require('./picture-creations/creations.json')) {
  await db.query(`CREATE TABLE IF NOT EXISTS picture_creations (
    creation_id INTEGER PRIMARY KEY,
    creator_user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    title_th TEXT NOT NULL,
    title_en TEXT NOT NULL,
    desc_th TEXT NOT NULL DEFAULT '',
    desc_en TEXT NOT NULL DEFAULT '',
    theme TEXT NOT NULL DEFAULT '',
    size SMALLINT NOT NULL CHECK (size IN (8, 10, 16, 32)),
    grid JSONB NOT NULL,
    starter_code TEXT NOT NULL,
    solution_code TEXT NOT NULL,
    par INTEGER NOT NULL,
    match_rule TEXT NOT NULL CHECK (match_rule IN ('exact', 'approx')),
    pass_percent SMALLINT NOT NULL CHECK (pass_percent BETWEEN 1 AND 100),
    xp_reward INTEGER NOT NULL DEFAULT 0,
    coin_reward INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'published',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS picture_creation_progress (
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    creation_id INTEGER NOT NULL REFERENCES picture_creations(creation_id) ON DELETE CASCADE,
    best_tokens INTEGER NOT NULL,
    best_percent SMALLINT NOT NULL,
    stars SMALLINT NOT NULL,
    first_cleared_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, creation_id)
  )`);
  for (const table of ['picture_creations', 'picture_creation_progress']) {
    await db.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await db.query(`REVOKE ALL ON ${table} FROM PUBLIC`);
  }

  for (const c of creations) {
    await db.query(
      `INSERT INTO picture_creations (creation_id, title_th, title_en, desc_th, desc_en, theme, size, grid,
                                      starter_code, solution_code, par, match_rule, pass_percent,
                                      xp_reward, coin_reward)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (creation_id) DO NOTHING`,
      [c.creation_id, c.title_th, c.title_en, c.desc_th, c.desc_en, c.theme, c.size, JSON.stringify(c.grid),
       c.starter_code, c.solution_code, c.par, c.match_rule, c.pass_percent, c.xp_reward, c.coin_reward],
    );
  }
}

module.exports = { migratePictureCreations };
