// Arcade feedback and system mail in both languages (one-language work,
// Task 14). The measured findings were already stored as {th, en} pairs, but
// the post-match advice and the mailbox text were stored as one piece of Thai
// that every viewer got. A second nullable column beside each lets the same
// row be read in either language.
//
// Existing rows keep the Thai they have and the new columns stay NULL for
// them; the client falls back to the other language rather than showing a
// blank. Nothing here is read by scoring, bots or room management.

async function migrateBilingualFeedback(db) {
  await db.query('ALTER TABLE arcade_round_history ADD COLUMN IF NOT EXISTS quality_feedback_en text');
  await db.query('ALTER TABLE user_mailbox ADD COLUMN IF NOT EXISTS title_en text');
  await db.query('ALTER TABLE user_mailbox ADD COLUMN IF NOT EXISTS content_en text');
}

module.exports = { migrateBilingualFeedback };
