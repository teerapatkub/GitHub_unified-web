async function migrateLessonCodeFiles(db) {
  await db.query('ALTER TABLE lesson_slides ADD COLUMN IF NOT EXISTS slide_files JSONB');
  await db.query('ALTER TABLE lesson_slides ADD COLUMN IF NOT EXISTS allow_file_creation BOOLEAN');
  await db.query("UPDATE lesson_slides SET allow_file_creation = FALSE WHERE slide_type = 'code' AND allow_file_creation IS NULL");
  await db.query("UPDATE lesson_slides SET allow_file_creation = NULL WHERE slide_type IS DISTINCT FROM 'code'");
  await db.query(`DO $$ BEGIN
    ALTER TABLE lesson_slides ADD CONSTRAINT lesson_slides_allow_file_creation_code_only
      CHECK (slide_type = 'code' OR allow_file_creation IS NULL);
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
}

module.exports = { migrateLessonCodeFiles };
