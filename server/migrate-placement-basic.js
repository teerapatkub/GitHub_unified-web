// Signup placement for "a little, in another language" (2026-11-30).
//
// That survey option (id 13, option_key 'some') used to share the ten-question
// test written for people who already know Python and placed at level 10. It
// now has its own five-question test (placementRoutes.js BASIC_PLACEMENT) and
// places at level 5. Passing either placement test also opens every lesson,
// recorded in users.lessons_unlocked and read by GET /api/course-content.
//
// A migration of its own because db.js's survey seed is part of the core
// migration's checksum: editing it would stop every migrated database from
// booting. The level is changed only while it is still the old 10, so a value
// an administrator set stays as it is.

async function migratePlacementBasic(db) {
  await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS lessons_unlocked SMALLINT NOT NULL DEFAULT 0');
  await db.query(
    `UPDATE survey_options SET level_value = ?
      WHERE option_key = 'some' AND level_value = ?
        AND question_id IN (SELECT id FROM survey_questions WHERE question_key = 'experience')`,
    [5, 10],
  );
}

module.exports = { migratePlacementBasic };
