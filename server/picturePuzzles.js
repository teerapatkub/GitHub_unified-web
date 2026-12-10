// The picture mini game's shared rules: the colours a square may be, and how a
// target picture becomes the grader's test cases. A puzzle is an ordinary
// `function` problem graded by problemGrader.js - one case per square.

const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black', 'white'];
// One letter per colour, so a stored picture is a few short strings.
const LETTER = { red: 'r', orange: 'o', yellow: 'y', green: 'g', blue: 'b', purple: 'p', black: 'k', white: 'w' };
const COLOR_OF = Object.fromEntries(Object.entries(LETTER).map(([c, l]) => [l, c]));

// rows: ['rrww', ...], top row first. Cases go row by row, left to right.
function casesFromGrid(rows) {
  const cases = [];
  rows.forEach((row, y) => [...row].forEach((letter, x) => {
    const expected = COLOR_OF[letter];
    if (!expected) throw new Error(`Unknown colour letter "${letter}" at (${x}, ${y})`);
    cases.push({ args: [x, y], expected });
  }));
  return cases;
}

function gridFromColors(colors, width) {
  const rows = [];
  for (let i = 0; i < colors.length; i += width) {
    rows.push(colors.slice(i, i + width).map((c) => LETTER[c] || '?').join(''));
  }
  return rows;
}

module.exports = { COLORS, LETTER, COLOR_OF, casesFromGrid, gridFromColors };
