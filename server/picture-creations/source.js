// The sample picture creations, as written (design:
// docs/superpowers/specs/2026-12-11-picture-creations-design.md). One per size,
// each a different theme. Like picture-puzzles/source.js, the target picture
// and the star par are NOT typed by hand: run
//   node scripts/build-picture-creations.js
// after editing this file. It runs every solution in real Python and writes
// picture-creations/creations.json, which the migration seeds.
//
// `def color` must be the solution's FIRST top-level def, and descriptions
// say what to draw, never how.

const STARTER = 'def color(x, y):\n    return "white"\n';

// Pass rule and first-clear reward follow from the size, for every picture
// creation (these samples and, later, the ones players make). Online pictures
// are pass or fail with no stars, and pay coins only (user's decision
// 2026-12-11). pictureCreationRoutes.js reads the reward from here, not from
// the picture's own row: rows seeded before that decision still hold the old
// xp_reward / coin_reward.
const RULES = {
  8: { match_rule: 'exact', pass_percent: 100, xp_reward: 0, coin_reward: 10 },
  10: { match_rule: 'exact', pass_percent: 100, xp_reward: 0, coin_reward: 30 },
  16: { match_rule: 'exact', pass_percent: 100, xp_reward: 0, coin_reward: 50 },
  32: { match_rule: 'approx', pass_percent: 85, xp_reward: 0, coin_reward: 100 },
};

const CREATIONS = [
  {
    size: 8,
    theme: 'food',
    title_th: 'แตงโม',
    title_en: 'Watermelon',
    desc_th: 'แตงโมชิ้นสามเหลี่ยมบนพื้นขาว: เนื้อแดงมีเมล็ดดำ เปลือกเขียวอ่อนและเขียวเข้มอยู่ด้านล่าง',
    desc_en: 'A triangular slice of watermelon on white: red flesh with black seeds, a lime and dark green rind along the bottom.',
    solution: `def color(x, y):
    half = abs(x - 3.5)
    if half > y / 2 + 0.5:
        return "white"
    if y == 7:
        return "darkgreen"
    if y == 6:
        return "lime"
    if (x + y) % 3 == 0 and 2 <= y <= 4:
        return "black"
    return "red"
`,
  },
  {
    size: 10,
    theme: 'weather',
    title_th: 'สายรุ้งหลังฝน',
    title_en: 'After the Rain',
    desc_th: 'สายรุ้งโค้งหกสีบนฟ้าอ่อน มีก้อนเมฆสีขาวบังมุมล่างขวา',
    desc_en: 'A six-colour rainbow arching over a pale sky, with a white cloud covering the bottom right.',
    solution: `def color(x, y):
    if (x - 7) ** 2 + 3 * (y - 8) ** 2 <= 7 or (x - 5) ** 2 + 3 * (y - 9) ** 2 <= 5:
        return "white"
    d = ((x - 4.5) ** 2 + (y - 10) ** 2) ** 0.5
    bands = ["purple", "blue", "green", "yellow", "orange", "red"]
    ring = int(d - 3)
    if 0 <= ring < len(bands):
        return bands[ring]
    return "sky"
`,
  },
  {
    size: 16,
    theme: 'animal',
    title_th: 'แมวส้ม',
    title_en: 'Orange Cat',
    desc_th: 'หน้าแมวส้มบนฟ้าอ่อน: หูสามเหลี่ยมด้านในสีชมพู ตาดำ ปากสีขาว จมูกชมพู และหนวดสีดำ',
    desc_en: 'An orange cat face on a pale sky: triangle ears with pink insides, black eyes, a white muzzle, a pink nose and black whiskers.',
    solution: `def color(x, y):
    if (x, y) in [(5, 8), (10, 8), (5, 9), (10, 9)]:
        return "black"
    if y == 11 and x in (7, 8):
        return "pink"
    if (x - 7.5) ** 2 + 2 * (y - 12.5) ** 2 <= 8:
        return "white"
    if (x - 7.5) ** 2 + (y - 9.5) ** 2 <= 36:
        return "orange"
    if y in (11, 13) and (x <= 2 or x >= 13):
        return "black"
    for tip in (3, 12):
        if 1 <= y <= 5 and in_ear(x, y, tip):
            if y >= 3 and abs(x - tip) <= (y - 3) * 0.6:
                return "pink"
            return "orange"
    return "sky"


def in_ear(x, y, tip):
    # An ear is a triangle: one square wide at row 1, wider each row down.
    return abs(x - tip) <= (y - 1) * 0.6
`,
  },
  {
    size: 32,
    theme: 'landscape',
    title_th: 'ทะเลสาบยามเย็น',
    title_en: 'Sunset Lake',
    desc_th: 'ดวงอาทิตย์ตกระหว่างภูเขาสีเทากับเนินเขาสีเขียวเข้ม ท้องฟ้าไล่สีเป็นชั้น และแสงอาทิตย์สะท้อนเป็นแถบบนทะเลสาบ ภาพนี้ไม่ต้องตรงทุกช่อง',
    desc_en: 'The sun setting between a gray mountain and a dark green hill, a sky in bands of colour, and the sun reflected in stripes on the lake. This picture does not have to match every square.',
    solution: `HORIZON = 20


def color(x, y):
    if y >= HORIZON:
        depth = y - HORIZON
        # The sun on the water: a column of light that narrows toward us.
        if abs(x - 16) <= 5 - depth / 3 and y % 2 == 0:
            return "yellow"
        if y % 3 == 0:
            return "blue"
        return "navy"
    if y > 12 + abs(x - 6) * 0.9:
        return "gray"
    if y > 14 + abs(x - 26) * 0.7:
        return "darkgreen"
    sun = (x - 16) ** 2 + (y - 15) ** 2
    if sun <= 9:
        return "white"
    if sun <= 30:
        return "yellow"
    return sky(y)


def sky(y):
    if y < 4:
        return "navy"
    if y < 9:
        return "purple"
    if y < 14:
        return "pink"
    return "orange"
`,
  },
];

module.exports = { CREATIONS, RULES, STARTER };
