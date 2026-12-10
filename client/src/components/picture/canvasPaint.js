import { COLOR_HEX } from './pictureGrid.js';

// What to paint for each square of a picture drawn on a canvas (PictureView):
// its colour (null for a square with no colour, drawn hatched) and whether to
// lay the "this square differs" red over it.
export function paintCells(colors, width, wrong, showWrong) {
  const wrongSet = wrong instanceof Set ? wrong : new Set(wrong || []);
  return (colors || []).map((name, i) => ({
    i,
    x: i % width,
    y: Math.floor(i / width),
    fill: COLOR_HEX[name] || null,
    overlay: Boolean(showWrong) && wrongSet.has(i),
  }));
}
