// The owner's own artwork for the Arcane Realm theme (2026-11-23), in place of
// the pixel art the set first shipped with (migrate-arcane-set.js).
//
// Its own migration because that one is applied and its source is its
// checksum, the same way the other themes got their art
// (migrate-theme-artwork.js). The theme moves only while it still points at
// the first art, so art an administrator uploaded in its place stays. The file
// name keeps "arcane", which picks the theme's colours and moving scene on the
// client. The set's frame, picture and click effect stay pixel art.

const FROM = '/uploads/arcane-theme.png';
const TO = '/uploads/arcane-theme.webp';

async function migrateArcaneArtwork(db) {
  await db.query(
    `UPDATE shop_items SET asset_url = ?
      WHERE set_key = 'arcane' AND item_type = 'THEME' AND asset_url = ?`,
    [TO, FROM],
  );
}

module.exports = { migrateArcaneArtwork, ARCANE_ART: { from: FROM, to: TO } };
