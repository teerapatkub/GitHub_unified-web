// Which language a practice task (Hard Challenge / Debug Lab) was written in
// (one-language work, Task 13). A task is stored with its title and
// instructions already in words, so a learner who switches language needs to be
// handed a task in the new language; this column is how the server tells.
//
// Rows that exist were all written before the language switch existed, in Thai.
// Only 'th' and 'en' are ever stored. Grading never reads this column: the
// starter code, tests and expected output do not depend on language.

async function migrateAiTaskLang(db) {
  await db.query(
    "ALTER TABLE learning_ai_tasks ADD COLUMN IF NOT EXISTS lang varchar(2) NOT NULL DEFAULT 'th'",
  );
}

module.exports = { migrateAiTaskLang };
