// Row-level security on every public table, on every kind of host.
//
// The Data API migration (security/data-api-security.js) turned RLS on for the
// tables that existed when it ran. db.lockDownPublicSchema() repeats that on
// every boot, but only against a remote host, so on a local PostgreSQL four
// tables created later never got it: achievement_reward_items,
// competitive_generated_pool, lesson_quiz_sessions and mini_game_choices
// (tests/migrations-postgres.test.js, 2026-12-11). Hosted Supabase databases
// already had it on and are unchanged by this.
//
// RLS with no policy shuts out the Data API roles; the server connects as the
// tables' owner, which RLS does not apply to, so nothing the app does changes.
//
// Only tables this role owns are touched, like lockDownPublicSchema; a table
// owned by someone else is reported, not altered. A new table should enable RLS
// in its own migration (see migrate-picture-puzzles.js).
async function migrateRlsEveryTable(db) {
  const [tables] = await db.query(
    `SELECT c.relname AS name,
            pg_get_userbyid(c.relowner) = current_user AS owned
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
      ORDER BY c.relname`,
  );
  for (const table of tables.filter((t) => t.owned)) {
    // An identifier, not a value, so it cannot be a bind parameter. It comes
    // from pg_class on this connection and is quoted, never from input.
    await db.query(`ALTER TABLE public."${String(table.name).replaceAll('"', '""')}" ENABLE ROW LEVEL SECURITY`);
  }
  const notMine = tables.filter((t) => !t.owned).map((t) => t.name);
  if (notMine.length > 0) {
    console.warn(`⚠️ ตารางที่เปิด RLS ให้ไม่ได้เพราะไม่ใช่เจ้าของ: ${notMine.join(', ')}`);
  }
}

module.exports = { migrateRlsEveryTable };
