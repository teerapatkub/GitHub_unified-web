// The "บทแรกผ่านแล้ว" achievement said it needs the post-lesson quiz AND every
// exercise, but a lesson counts as finished once its post-test is passed
// (lessonProgress.js: exercises are practice, on the advisor's advice). Learners
// got it with exercises 0/5 and read the description as a bug (bug report M4).
// The description now says what the rule does.
//
// Its own migration because the core schema (db.js, where the achievement is
// seeded) and migrate-english-names.js are applied and their source is their
// checksum. Changed only while it still reads as first written, so a
// description an administrator edited stays.

const OLD_TH = 'เรียนจบบทเรียนแรก ทั้งแบบทดสอบหลังเรียนและแบบฝึกหัดครบ';
const OLD_EN = 'Finish your first lesson, with its post-lesson quiz and all of its exercises';
const DESCRIPTION_TH = 'เรียนจบบทเรียนแรก โดยผ่านแบบทดสอบหลังเรียน';
const DESCRIPTION_EN = 'Finish your first lesson by passing its post-lesson quiz';

async function migrateFirstLessonAchievement(db) {
  await db.query(
    `UPDATE achievements SET description = ? WHERE code = 'first_lesson' AND description = ?`,
    [DESCRIPTION_TH, OLD_TH],
  );
  await db.query(
    `UPDATE achievements SET description_en = ? WHERE code = 'first_lesson' AND description_en = ?`,
    [DESCRIPTION_EN, OLD_EN],
  );
}

module.exports = { migrateFirstLessonAchievement, DESCRIPTION_TH, DESCRIPTION_EN };
