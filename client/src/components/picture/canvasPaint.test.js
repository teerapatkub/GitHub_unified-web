import assert from 'node:assert/strict';
import test from 'node:test';
import { COLOR_HEX } from './pictureGrid.js';
import { paintCells } from './canvasPaint.js';

test('paintCells maps names to hex and marks wrong squares only when asked', () => {
  const cells = paintCells(['red', null, 'pink', 'sky'], 2, [1, 3], true);
  assert.deepEqual(cells.map((c) => c.fill), [COLOR_HEX.red, null, COLOR_HEX.pink, COLOR_HEX.sky]);
  assert.deepEqual(cells.map((c) => c.overlay), [false, true, false, true]);
  assert.deepEqual(cells.map((c) => [c.x, c.y]), [[0, 0], [1, 0], [0, 1], [1, 1]]);
  assert.ok(paintCells(['red'], 1, [0], false).every((c) => !c.overlay));
  assert.equal(paintCells(['nope'], 1, [], true)[0].fill, null);
});
