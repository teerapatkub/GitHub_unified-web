// The Arcane Realm set's description, after its theme art became the owner's
// painted artwork (migrate-arcane-artwork.js, 2026-11-23). It said the whole
// set was pixel art; only the frame, the picture and the click effect are now.
//
// Its own migration because the two before it are applied and their source is
// their checksum. Changed only while it still reads as first written, so a
// description an administrator edited stays.

const { ARCANE_SET } = require('./migrate-arcane-set');

const DESCRIPTION_TH = 'ระดับตำนาน: ธีมโลกเวทมนต์ยามสนธยา กรอบวงแหวนอักขระที่มีประกายวิ่งรอบ รูปพ่อมดฝึกหัด และเอฟเฟกต์คลิกวงเวทเปล่งแสงแบบพิกเซลอาร์ต';
const DESCRIPTION_EN = 'Legendary: a magic world at dusk, a rune ring frame with a glint running round it, an apprentice wizard picture and a glowing pixel art sigil on every click.';

async function migrateArcaneDescription(db) {
  await db.query(
    `UPDATE shop_sets SET description_th = ? WHERE set_key = 'arcane' AND description_th = ?`,
    [DESCRIPTION_TH, ARCANE_SET.description_th],
  );
  await db.query(
    `UPDATE shop_sets SET description_en = ? WHERE set_key = 'arcane' AND description_en = ?`,
    [DESCRIPTION_EN, ARCANE_SET.description_en],
  );
}

module.exports = { migrateArcaneDescription, DESCRIPTION_TH };
