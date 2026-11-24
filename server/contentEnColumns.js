// Which `_en` content columns exist right now.
//
// The columns are added by migrate-content-en.js. Until that migration has run
// on a database, a route that names them in its SELECT fails outright, which
// would take the lesson, quiz, survey and mini-game pages down for a database
// that is merely one step behind. So a route asks here first and selects only
// the columns that are there; a missing English column simply means the
// learner sees the Thai text (the client falls back to it).
//
// A column that exists is remembered for the life of the process (columns are
// never dropped), so a migrated database pays for one catalog read per table.
// A column that does not exist is looked up again on the next request, which is
// what lets a server that started before the migration pick the columns up
// without a restart.
const present = new WeakMap(); // db -> Map(table -> Set(column))
// A table with columns still missing is not probed again for this long, so a
// database that has not been migrated costs one catalog read a minute, not one
// per request, and the migration is still noticed without a restart.
// CONTENT_EN_PROBE_TTL_MS overrides it (a test that migrates a running server).
const missingTtl = () => {
  // Empty or blank counts as unset: Number('') is 0, which would turn the throttle off.
  const raw = String(process.env.CONTENT_EN_PROBE_TTL_MS ?? '').trim();
  const value = raw === '' ? NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : 60_000;
};
const missingUntil = new WeakMap(); // db -> Map(table -> timestamp)

async function existingColumns(db, table, columns) {
  let perDb = present.get(db);
  if (!perDb) present.set(db, (perDb = new Map()));
  let have = perDb.get(table);
  if (!have) perDb.set(table, (have = new Set()));
  if (columns.every((column) => have.has(column))) return columns;
  let waits = missingUntil.get(db);
  if (!waits) missingUntil.set(db, (waits = new Map()));
  if (Date.now() < (waits.get(table) || 0)) return columns.filter((column) => have.has(column));
  try {
    const [rows] = await db.execute(
      'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?',
      [table],
    );
    for (const row of rows) have.add(row.column_name);
  } catch {
    // A catalog we cannot read is treated as "no English columns yet".
  }
  const found = columns.filter((column) => have.has(column));
  if (found.length < columns.length) waits.set(table, Date.now() + missingTtl());
  return found;
}

/**
 * SQL to append to a SELECT list: ", t.col_en, t.col2_en" for the columns of
 * `table` that exist, "" when none do. `table` and `columns` are constants in
 * the calling route, never request input. `alias` prefixes each column.
 */
async function enSelect(db, table, columns, alias = '') {
  const found = await existingColumns(db, table, columns);
  const prefix = alias ? `${alias}.` : '';
  return found.map((column) => `, ${prefix}${column}`).join('');
}

module.exports = { enSelect, existingColumns };
