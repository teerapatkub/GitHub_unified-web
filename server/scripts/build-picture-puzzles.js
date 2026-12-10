// Builds picture-puzzles/puzzles.json from picture-puzzles/source.js by running
// every solution in real Python: the target picture is whatever the reference
// answer draws, and the star par is the answer's token count. Nothing in the
// JSON is typed by hand.
//
//   node scripts/build-picture-puzzles.js          write the JSON
//   node scripts/build-picture-puzzles.js --check  exit 1 if the JSON is stale
//
// The JSON is seeded once per database by migrate-picture-puzzles.js. After a
// database has run that migration, an edit here ships as a NEW migration.
const fs = require('node:fs');
const path = require('node:path');
const { PUZZLES, REWARDS, STARTER } = require('../picture-puzzles/source');
const { COLORS, gridFromColors } = require('../picturePuzzles');
const { targetFunctionName } = require('../problemGrader');
const { drawPicture } = require('../pictureBuild');
const { countTokens } = require('../pictureStars');

const OUT = path.join(__dirname, '..', 'picture-puzzles', 'puzzles.json');

async function build() {
  const out = [];
  for (const [index, p] of PUZZLES.entries()) {
    if (targetFunctionName(p.solution) !== 'color') throw new Error(`${p.title_en}: def color must be the first top-level def`);
    const grid = gridFromColors(await drawPicture(p.solution, p.size, COLORS), p.size[0]);
    const par = await countTokens(p.solution);
    if (!par) throw new Error(`${p.title_en}: cannot count tokens`);
    out.push({
      entry_id: index + 1,
      chapter: p.chapter,
      difficulty: p.difficulty,
      xp_reward: REWARDS[p.difficulty].xp,
      coin_reward: REWARDS[p.difficulty].coins,
      title_th: p.title_th, title_en: p.title_en,
      desc_th: p.desc_th, desc_en: p.desc_en,
      hint_th: p.hint_th, hint_en: p.hint_en,
      starter_code: p.starter || STARTER,
      solution_code: p.solution,
      width: p.size[0], height: p.size[1],
      grid,
      par,
    });
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

build().then((text) => {
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') === text;
    console.log(same ? 'picture-puzzles/puzzles.json is up to date' : 'picture-puzzles/puzzles.json is stale: run node scripts/build-picture-puzzles.js');
    process.exitCode = same ? 0 : 1;
    return;
  }
  fs.writeFileSync(OUT, text);
  console.log(`Wrote ${JSON.parse(text).length} puzzles to ${path.relative(process.cwd(), OUT)}`);
}).catch((e) => { console.error(e.message); process.exitCode = 1; });
