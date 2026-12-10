// Draws a picture by running its reference answer in real Python, for the
// build scripts of the picture mini game (scripts/build-picture-puzzles.js,
// scripts/build-picture-creations.js). A target picture is never typed by
// hand: it is whatever the answer draws.
const { gradeSubmission } = require('./problemGrader');

// The colour name of every square, row by row. Throws when a square raises or
// is not one of `allowed`.
async function drawPicture(solution, [width, height], allowed) {
  const cases = [];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) cases.push({ args: [x, y], expected: null });
  const verdict = await gradeSubmission({ problem: { test_kind: 'function', test_cases: cases, solution_code: solution }, code: solution, timeoutMs: 10000 });
  if (verdict.error) throw new Error(verdict.error);
  return verdict.results.map((r, i) => {
    if (r.error) throw new Error(`square ${JSON.stringify(cases[i].args)}: ${r.error}`);
    const colour = r.actual.replace(/^'(.*)'$/, '$1');
    if (!allowed.includes(colour)) throw new Error(`square ${JSON.stringify(cases[i].args)} is ${r.actual}, not a known colour`);
    return colour;
  });
}

module.exports = { drawPicture };
