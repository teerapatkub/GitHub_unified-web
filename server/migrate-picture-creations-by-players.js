// Pictures painted by players (docs/superpowers/specs/2026-12-11-picture-creations-design.md,
// "ผู้เล่นสร้างภาพ"): new ids come from a sequence (the four samples took 1-4 by
// hand), and a player may publish one picture per Bangkok day. The limit is a
// unique index, so two requests at the same moment cannot both get through.
async function migratePictureCreationsByPlayers(db) {
  await db.query('CREATE SEQUENCE IF NOT EXISTS picture_creations_id_seq START 1001 OWNED BY picture_creations.creation_id');
  await db.query("ALTER TABLE picture_creations ALTER COLUMN creation_id SET DEFAULT nextval('picture_creations_id_seq')");
  await db.query('REVOKE ALL ON SEQUENCE picture_creations_id_seq FROM PUBLIC');
  await db.query('ALTER TABLE picture_creations ADD COLUMN IF NOT EXISTS created_day DATE');
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS picture_creations_one_a_day
    ON picture_creations (creator_user_id, created_day) WHERE creator_user_id IS NOT NULL`);
}

module.exports = { migratePictureCreationsByPlayers };
