// The free heart cursor has a Thai name and a description in both languages
// (bug report L12: it was "Heart" in the Thai shop, with no description).
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');
const { migrateHeartCursorName, NAME_TH, DESCRIPTION_TH, DESCRIPTION_EN } = require('../migrate-heart-cursor-name');

test('a fresh database names the heart cursor in Thai and describes it', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_heartcursor');
  await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const pool = new Pool({ connectionString: url, ssl: false });
  pool.on('error', () => {});
  t.after(() => pool.end());
  const read = async () => (await pool.query(
    "SELECT name, name_en, description, description_en FROM shop_items WHERE item_type = 'MOUSE_EFFECT' AND name_en = 'Heart'")).rows;

  assert.deepEqual(await read(), [{ name: NAME_TH, name_en: 'Heart', description: DESCRIPTION_TH, description_en: DESCRIPTION_EN }]);

  // Running again changes nothing, and an administrator's text stays.
  await pool.query("UPDATE shop_items SET description = 'ของแอดมิน' WHERE name_en = 'Heart'");
  let n = 0;
  const db = { query: (sql, params) => pool.query(sql.replace(/\?/g, () => `$${++n}`), params).finally(() => { n = 0; }) };
  await migrateHeartCursorName(db);
  const [row] = await read();
  assert.equal(row.description, 'ของแอดมิน');
  assert.equal(row.name, NAME_TH);
});
