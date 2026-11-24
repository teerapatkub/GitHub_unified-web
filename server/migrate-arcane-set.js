// The legendary Arcane Realm set (เซ็ตโลกเวทมนต์), 2026-11-23.
//
// The first set made with pixelfx (https://github.com/patch-gg/pixelfx): the
// theme art, the frame and the profile picture are pixel art drawn in code and
// exported to server/seed-assets (arcane-theme.png, frame-arcane.svg - an
// animated strip - and avatar-shop-arcane.png), and the click effect is a
// pixelfx effect the site plays live (client/src/fx/pixelfx). The theme's
// moving scene and its colours are picked on the client by the word "arcane"
// in the art's file name, like every other theme (fx/ambientScenes.js,
// themes/shopPalette.js).
//
// Four pieces where the other sets have three: the profile picture is the
// legendary extra. Prices follow the legendary row of the price table the
// cosmetics refresh set up, and the set costs the pieces less 20%, the same
// rule. Keyed by set_key and (set_key, item_type), so running it again, or on
// a database where an administrator already made this set, adds nothing.

const SET = {
  set_key: 'arcane',
  name_th: 'เซ็ตโลกเวทมนต์',
  name_en: 'Arcane Realm Set',
  description_th: 'ระดับตำนาน: ธีมโลกเวทมนต์ยามสนธยา กรอบวงแหวนอักขระที่มีประกายวิ่งรอบ รูปพ่อมดฝึกหัด และเอฟเฟกต์คลิกวงเวทเปล่งแสง วาดเป็นพิกเซลอาร์ตทั้งชุด',
  description_en: 'Legendary: a magic world at dusk, a rune ring frame with a glint running round it, an apprentice wizard picture and a glowing sigil on every click, all pixel art.',
};

const PRICES = { THEME: 10000, PROFILE_FRAME: 5000, PROFILE_PICTURE: 8000, MOUSE_EFFECT: 4000 };
const SET_DISCOUNT = 0.8;

const ITEMS = [
  {
    item_type: 'THEME',
    name: 'ธีมโลกเวทมนต์', name_en: 'Arcane Realm Theme',
    description: 'ฟ้ายามสนธยา เกาะลอยฟ้ากับหอคอยพ่อมด ปราสาทไกลๆ และทะเลสาบคริสตัล มีละอองเวทลอยขึ้นตลอดเวลา และดวงไฟวิญญาณล่องผ่านเป็นระยะ',
    description_en: 'A dusk sky, floating islands with a wizard tower, a far castle and a crystal lake. Magic motes rise all the time and wisps drift past now and then.',
    asset_url: '/uploads/arcane-theme.png', effects: null,
  },
  {
    item_type: 'PROFILE_FRAME',
    name: 'กรอบวงแหวนอักขระ', name_en: 'Rune Ring Frame',
    description: 'วงแหวนทองที่มีประกายวิ่งรอบ อักขระเวทหมุนช้าๆ อัญมณีชมพูสี่เม็ด และคริสตัลประดับด้านบน',
    description_en: 'A gold ring with a glint running round it, slowly turning runes, four pink gems and a crystal crest.',
    asset_url: '/uploads/frame-arcane.svg', effects: null,
  },
  {
    item_type: 'PROFILE_PICTURE',
    name: 'พ่อมดฝึกหัด', name_en: 'Apprentice Wizard',
    description: 'พ่อมดตัวน้อยในหมวกแหลมลายดาว ถือลูกแก้วเรืองแสง',
    description_en: 'A young wizard in a tall starry hat holding a glowing orb.',
    asset_url: '/uploads/avatar-shop-arcane.png', effects: null,
  },
  {
    item_type: 'MOUSE_EFFECT',
    name: 'วงเวทเปล่งแสง', name_en: 'Arcane Sigil',
    description: 'ทุกคลิกจะมีวงเวทสีทองวาดตัวเองขึ้นรอบจุดที่คลิก อักขระทั้งหกสว่างทีละตัวแล้วแตกเป็นประกาย ดับเบิลคลิกได้วงเวทสามวง',
    description_en: 'Every click draws a gold sigil round the spot; its six runes light in turn and burst into sparks. Double-click for three.',
    asset_url: '',
    // `fx` is drawn by the client (fx/clickBursts.js -> fx/pixelfx/play.js);
    // `visual` is the shop icon and what an older client shows instead.
    effects: [
      { trigger: 'click', fx: 'arcane-sigil', visual: '🔮', color: '#6d28d9', size: 64, duration: 1050 },
      { trigger: 'dblclick', fx: 'arcane-sigil-triad', visual: '✨', color: '#f0b424', size: 56, duration: 1300 },
    ],
  },
];

async function migrateArcaneSet(db) {
  const [existingSet] = await db.query('SELECT set_key FROM shop_sets WHERE set_key = ?', [SET.set_key]);
  if (existingSet.length === 0) {
    await db.query(
      `INSERT INTO shop_sets (set_key, name_th, name_en, description_th, description_en, price)
       VALUES (?, ?, ?, ?, ?, 0)`,
      [SET.set_key, SET.name_th, SET.name_en, SET.description_th, SET.description_en],
    );
  }
  for (const item of ITEMS) {
    const [existing] = await db.query(
      'SELECT item_id FROM shop_items WHERE set_key = ? AND item_type = ? LIMIT 1',
      [SET.set_key, item.item_type],
    );
    if (existing.length > 0) continue;
    await db.query(
      `INSERT INTO shop_items
          (name, name_en, description, description_en, type, item_type, rarity, price, asset_url, effects,
           is_active, is_available, set_key)
       VALUES (?, ?, ?, ?, ?, ?, 'LEGENDARY', ?, ?, ?, 1, 1, ?)`,
      [item.name, item.name_en, item.description, item.description_en, item.item_type, item.item_type,
        PRICES[item.item_type], item.asset_url, item.effects ? JSON.stringify(item.effects) : null, SET.set_key],
    );
  }
  const [rows] = await db.query(
    'SELECT COALESCE(SUM(price), 0) AS total FROM shop_items WHERE set_key = ? AND is_active = 1',
    [SET.set_key],
  );
  const total = Number(rows[0]?.total || 0);
  if (total > 0) {
    await db.query('UPDATE shop_sets SET price = ? WHERE set_key = ?', [Math.round(total * SET_DISCOUNT), SET.set_key]);
  }
}

module.exports = { migrateArcaneSet, ARCANE_SET: SET, ARCANE_ITEMS: ITEMS };
