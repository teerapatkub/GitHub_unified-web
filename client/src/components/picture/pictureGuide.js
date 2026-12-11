// The drawing guide of the picture mini game: one short pattern per idea
// (split in half, a line, a point, an area...), each with the Python that draws
// it and a picture of what that code paints. It shows how to write a condition,
// not how to solve a puzzle, so the colours and positions are deliberately not
// any puzzle's own. The player combines and adjusts them.
//
// The words of each pattern are in the translation files, under
// picture.guide.patterns.<id> (title, text, more): Thai written in this file
// bypassed i18n and failed hardcodedText.test.mjs.
//
// `paint(x, y)` must paint exactly what `code` paints: pictureGuide.test.js runs
// every `code` in real Python and compares the two.
export const GUIDE_SIZE = 8;

export const GUIDE_PATTERNS = [
  {
    id: 'half',
    code: 'def color(x, y):\n    if x < 4:\n        return "green"\n    return "yellow"',
    paint: (x) => (x < 4 ? 'green' : 'yellow'),
  },
  {
    id: 'vertical',
    code: 'def color(x, y):\n    if x == 2:\n        return "blue"\n    return "white"',
    paint: (x) => (x === 2 ? 'blue' : 'white'),
  },
  {
    id: 'horizontal',
    code: 'def color(x, y):\n    if y == 5:\n        return "orange"\n    return "white"',
    paint: (x, y) => (y === 5 ? 'orange' : 'white'),
  },
  {
    id: 'diagonal',
    code: 'def color(x, y):\n    if x == y:\n        return "purple"\n    return "white"',
    paint: (x, y) => (x === y ? 'purple' : 'white'),
  },
  {
    id: 'point',
    code: 'def color(x, y):\n    if x == 5 and y == 2:\n        return "red"\n    return "white"',
    paint: (x, y) => (x === 5 && y === 2 ? 'red' : 'white'),
  },
  {
    id: 'points',
    code: 'def color(x, y):\n    if (x, y) in [(1, 1), (6, 2), (3, 5)]:\n        return "black"\n    return "white"',
    paint: (x, y) => ([[1, 1], [6, 2], [3, 5]].some(([px, py]) => px === x && py === y) ? 'black' : 'white'),
  },
  {
    id: 'area',
    code: 'def color(x, y):\n    if 2 <= x <= 5 and 1 <= y <= 3:\n        return "green"\n    return "blue"',
    paint: (x, y) => (x >= 2 && x <= 5 && y >= 1 && y <= 3 ? 'green' : 'blue'),
  },
  {
    id: 'triangle',
    code: 'def color(x, y):\n    if x < y:\n        return "yellow"\n    return "blue"',
    paint: (x, y) => (x < y ? 'yellow' : 'blue'),
  },
  {
    id: 'stripes',
    code: 'def color(x, y):\n    if y % 3 == 0:\n        return "red"\n    return "white"',
    paint: (x, y) => (y % 3 === 0 ? 'red' : 'white'),
  },
  {
    id: 'edges',
    code: 'def color(x, y):\n    if x == 0 or y == 0:\n        return "black"\n    return "white"',
    paint: (x, y) => (x === 0 || y === 0 ? 'black' : 'white'),
  },
  {
    id: 'layers',
    code: 'def color(x, y):\n    if y < 2:\n        return "red"\n    elif y < 5:\n        return "yellow"\n    else:\n        return "blue"',
    paint: (x, y) => (y < 2 ? 'red' : y < 5 ? 'yellow' : 'blue'),
  },
  {
    id: 'circle',
    code: 'def color(x, y):\n    if (x - 3) ** 2 + (y - 3) ** 2 <= 6:\n        return "orange"\n    return "white"',
    paint: (x, y) => ((x - 3) ** 2 + (y - 3) ** 2 <= 6 ? 'orange' : 'white'),
  },
];

// The picture a pattern paints, row by row, in the shape PixelGrid takes.
export const guidePicture = (pattern, size = GUIDE_SIZE) => Array.from(
  { length: size * size },
  (_, i) => pattern.paint(i % size, Math.floor(i / size)),
);
