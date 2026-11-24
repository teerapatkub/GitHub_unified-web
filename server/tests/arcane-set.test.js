// The legendary Arcane Realm set (migrate-arcane-set.js): four pieces at the
// legendary prices, the set at their sum less 20%, nothing added twice, and
// every piece's art is on disk where /uploads serves it from.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { createTestDatabase } = require('./helpers/start-server');
const { migrateArcaneSet, ARCANE_ITEMS } = require('../migrate-arcane-set');
const { migrateArcaneArtwork, ARCANE_ART } = require('../migrate-arcane-artwork');
const { migrateArcaneDescription, DESCRIPTION_TH } = require('../migrate-arcane-description');

test('the Arcane Realm set is seeded once, legendary, with its art on disk', { timeout: 120_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_arcane');
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  await db.query(`CREATE TABLE shop_sets (set_key varchar(50) PRIMARY KEY, name_th text, name_en text,
    description_th text, description_en text, price integer)`);
  await db.query(`CREATE TABLE shop_items (item_id serial PRIMARY KEY, name text, name_en text, description text,
    description_en text, type text, item_type text, rarity text, price integer, asset_url text, effects jsonb,
    is_active smallint, is_available smallint, set_key varchar(50))`);
  const wrapper = {
    query: async (sql, params = []) => {
      let n = 0;
      const result = await db.query(sql.replace(/\?/g, () => `$${++n}`), params);
      return [result.rows];
    },
  };

  await migrateArcaneSet(wrapper);
  await migrateArcaneSet(wrapper);

  const { rows: items } = await db.query("SELECT * FROM shop_items WHERE set_key = 'arcane' ORDER BY item_id");
  assert.equal(items.length, 4, 'four pieces, not added again on a second run');
  assert.deepEqual(items.map((i) => i.item_type), ['THEME', 'PROFILE_FRAME', 'PROFILE_PICTURE', 'MOUSE_EFFECT']);
  assert.ok(items.every((i) => i.rarity === 'LEGENDARY' && i.is_available === 1 && i.name_en));
  assert.deepEqual(items.map((i) => i.price), [10000, 5000, 8000, 4000]);
  const { rows: [set] } = await db.query("SELECT * FROM shop_sets WHERE set_key = 'arcane'");
  assert.equal(set.price, 21600, '27,000 less 20%');
  assert.ok(set.name_en && set.description_en);

  // the click effects are the names the client draws (client/src/fx/clickBursts.js)
  const effect = items.find((i) => i.item_type === 'MOUSE_EFFECT').effects;
  assert.deepEqual(effect.map((e) => e.fx), ['arcane-sigil', 'arcane-sigil-triad']);
  const clickBursts = fs.readFileSync(path.join(__dirname, '../../client/src/fx/clickBursts.js'), 'utf8');
  for (const e of effect) assert.ok(clickBursts.includes(`'${e.fx}'`), `client knows ${e.fx}`);

  // the art the items point at exists, and its file names carry the word the client picks the theme by
  for (const item of ARCANE_ITEMS.filter((i) => i.asset_url)) {
    const file = path.join(__dirname, '../seed-assets', path.basename(item.asset_url));
    assert.ok(fs.existsSync(file), `${item.asset_url} is in seed-assets`);
    assert.match(item.asset_url, /arcane/);
  }

  // the owner's artwork replaces the first pixel art, and is on disk too
  await migrateArcaneArtwork(wrapper);
  const { rows: [theme] } = await db.query("SELECT asset_url FROM shop_items WHERE set_key = 'arcane' AND item_type = 'THEME'");
  assert.equal(theme.asset_url, ARCANE_ART.to);
  assert.ok(fs.existsSync(path.join(__dirname, '../seed-assets', path.basename(ARCANE_ART.to))));
  await migrateArcaneDescription(wrapper);
  const { rows: [after] } = await db.query("SELECT description_th FROM shop_sets WHERE set_key = 'arcane'");
  assert.equal(after.description_th, DESCRIPTION_TH, 'no longer says the whole set is pixel art');
});
