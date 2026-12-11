// Every public view runs with the permissions of whoever queries it.
//
// The Data API migration (security/data-api-security.js) set security_invoker
// on the views that existed then. The four problem-bank views (exercises,
// mini_game_exercises, multiplayer_challenges, arcade_tasks) are dropped and
// created again by later migrations (problemsSchema.js rebuildViews,
// db.ensureMiniGameChoicesSchema), which loses the option: none of the four had
// it on the hosted dev database, and mini_game_exercises lacked it on a fresh
// local install (tests/migrations-postgres.test.js, 2026-12-11).
//
// Without it a view reads its tables as the view's owner, skipping their RLS.
// The server is that owner, so nothing the app does changes.
//
// The view SQL itself is not edited: it is part of the core migration's
// checksum, and changing it would stop every existing database from booting.
// A later migration that rebuilds these views must set the option again.
async function migrateInvokerViews(db) {
  const [views] = await db.query(
    `SELECT c.relname AS name,
            pg_get_userbyid(c.relowner) = current_user AS owned
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'v'
        AND NOT COALESCE(c.reloptions, ARRAY[]::text[]) @> ARRAY['security_invoker=true']
      ORDER BY c.relname`,
  );
  for (const view of views.filter((v) => v.owned)) {
    // An identifier from pg_class on this connection, quoted; never from input.
    await db.query(`ALTER VIEW public."${String(view.name).replaceAll('"', '""')}" SET (security_invoker = true)`);
  }
  const notMine = views.filter((v) => !v.owned).map((v) => v.name);
  if (notMine.length > 0) {
    console.warn(`⚠️ view ที่ตั้ง security_invoker ให้ไม่ได้เพราะไม่ใช่เจ้าของ: ${notMine.join(', ')}`);
  }
}

module.exports = { migrateInvokerViews };
