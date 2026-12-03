// The free double-click heart cursor was seeded with the English word "Heart"
// as its Thai name and no description, so the Thai shop showed an English name
// on a 0-coin item with a "ซื้อ" button (bug report L12). The shop now says
// "รับฟรี" for free items; this gives the cursor a Thai name and a description
// in both languages.
//
// Its own migration because seed-content.sql and migrate-english-names.js are
// applied and their source is their checksum. Rows are matched by type + the
// seeded name, and a description is only filled in while empty, so anything an
// administrator wrote stays.

const SEEDED_NAME = 'Heart';
const NAME_TH = 'หัวใจ';
const DESCRIPTION_TH = 'ดับเบิลคลิกแล้วมีหัวใจสีชมพูเด้งขึ้นมา';
const DESCRIPTION_EN = 'Double-click to pop up a pink heart';
const blank = (column) => `(${column} IS NULL OR ${column} = '')`;

async function migrateHeartCursorName(db) {
  await db.query(
    `UPDATE shop_items SET name_en = ? WHERE item_type = 'MOUSE_EFFECT' AND name = ? AND ${blank('name_en')}`,
    [SEEDED_NAME, SEEDED_NAME],
  );
  await db.query(
    `UPDATE shop_items SET description = ? WHERE item_type = 'MOUSE_EFFECT' AND name = ? AND ${blank('description')}`,
    [DESCRIPTION_TH, SEEDED_NAME],
  );
  await db.query(
    `UPDATE shop_items SET description_en = ? WHERE item_type = 'MOUSE_EFFECT' AND name = ? AND ${blank('description_en')}`,
    [DESCRIPTION_EN, SEEDED_NAME],
  );
  await db.query(
    `UPDATE shop_items SET name = ? WHERE item_type = 'MOUSE_EFFECT' AND name = ?`,
    [NAME_TH, SEEDED_NAME],
  );
}

module.exports = { migrateHeartCursorName, NAME_TH, DESCRIPTION_TH, DESCRIPTION_EN };
