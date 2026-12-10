// Builds picture-creations/creations.json from picture-creations/source.js by
// running every solution in real Python: the target picture is whatever the
// answer draws, and the star par is the answer's token count.
//
//   node scripts/build-picture-creations.js          write the JSON
//   node scripts/build-picture-creations.js --check  exit 1 if the JSON is stale
//
// The JSON is seeded once per database by migrate-picture-creations.js; after
// that, an edit here ships as a NEW migration.
const fs = require('node:fs');
const path = require('node:path');
const { CREATIONS, RULES, STARTER } = require('../picture-creations/source');
const { CREATION_COLORS, gridFromColors } = require('../picturePuzzles');
const { targetFunctionName } = require('../problemGrader');
const { drawPicture } = require('../pictureBuild');
const { countTokens } = require('../pictureStars');

const OUT = path.join(__dirname, '..', 'picture-creations', 'creations.json');

async function build() {
  const out = [];
  for (const [index, c] of CREATIONS.entries()) {
    if (targetFunctionName(c.solution) !== 'color') throw new Error(`${c.title_en}: def color must be the first top-level def`);
    if (!RULES[c.size]) throw new Error(`${c.title_en}: size ${c.size} is not one of ${Object.keys(RULES).join(', ')}`);
    const grid = gridFromColors(await drawPicture(c.solution, [c.size, c.size], CREATION_COLORS), c.size);
    const par = await countTokens(c.solution);
    if (!par) throw new Error(`${c.title_en}: cannot count tokens`);
    out.push({
      creation_id: index + 1,
      theme: c.theme,
      size: c.size,
      title_th: c.title_th, title_en: c.title_en,
      desc_th: c.desc_th, desc_en: c.desc_en,
      starter_code: STARTER,
      solution_code: c.solution,
      grid,
      par,
      ...RULES[c.size],
    });
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

build().then((text) => {
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') === text;
    console.log(same ? 'picture-creations/creations.json is up to date' : 'picture-creations/creations.json is stale: run node scripts/build-picture-creations.js');
    process.exitCode = same ? 0 : 1;
    return;
  }
  fs.writeFileSync(OUT, text);
  console.log(`Wrote ${JSON.parse(text).length} creations to ${path.relative(process.cwd(), OUT)}`);
}).catch((e) => { console.error(e.message); process.exitCode = 1; });
