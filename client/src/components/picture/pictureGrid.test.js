import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPreviewProgram, colorsFromGrid, compareCells, firstError, firstUnknown, parsePreviewOutput } from './pictureGrid.js';

test('a stored picture becomes colours row by row', () => {
  assert.deepEqual(colorsFromGrid(['rw', 'kb']), ['red', 'white', 'black', 'blue']);
});

test('the harness asks every square and prints one marked line', () => {
  const program = buildPreviewProgram('def color(x, y):\n    return "red"\n', 3, 2);
  assert.match(program, /range\(2\)[\s\S]*range\(3\)/);
  assert.match(program, /__PYSIM_PICTURE__/);
});

test('reading the run: colours, errors, unknown names, a missing color(), nothing at all', () => {
  const out = 'hello\n__PYSIM_PICTURE__["red", "Blue ", {"error": "ZeroDivisionError: division by zero"}, "pink", "None"]\n';
  const { cells, missing } = parsePreviewOutput(out);
  assert.equal(missing, false);
  assert.deepEqual(cells.map((c) => c.color), ['red', null, null, null, null]);
  assert.deepEqual(firstError(cells, 2), { x: 0, y: 1, error: 'ZeroDivisionError: division by zero' });
  assert.deepEqual(firstUnknown(cells, 2), { x: 1, y: 0, value: 'Blue ' });
  assert.equal(parsePreviewOutput('__PYSIM_PICTURE__{"missing": true}').missing, true);
  assert.equal(parsePreviewOutput('Traceback ...'), null);
});

test('comparing with the target lists the wrong squares', () => {
  const cells = ['red', 'white', 'red'].map((color) => ({ color }));
  assert.deepEqual(compareCells(cells, ['red', 'red', 'red']), { matched: 2, total: 3, wrong: [1] });
});
