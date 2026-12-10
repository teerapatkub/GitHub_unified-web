async function migrateLessonSlideFilesEn(db) {
  await db.query('ALTER TABLE lesson_slides ADD COLUMN IF NOT EXISTS slide_files_en JSONB');
}

module.exports = { migrateLessonSlideFilesEn };
