import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPreviewProgram, colorsFromGrid, gridFromColors, compareCells, firstError, firstUnknown, parsePreviewOutput, previewVerdict, COLORS, CREATION_COLORS, COLOR_HEX } from './pictureGrid.js';

test('a stored picture becomes colours row by row', () => {
  assert.deepEqual(colorsFromGrid(['rw', 'kb']), ['red', 'white', 'black', 'blue']);
});

test('a painted picture becomes the stored rows and back', () => {
  const painted = ['red', 'white', 'darkgreen', 'pink', 'skin', 'navy', 'sky', 'lime', 'black'];
  assert.deepEqual(gridFromColors(painted, 3), ['rwd', 'isv', 'clk']);
  assert.deepEqual(colorsFromGrid(gridFromColors(painted, 3)), painted);
  assert.equal(new Set(gridFromColors(CREATION_COLORS, 4).join('')).size, 16);
  // An unpainted square is stored as white.
  assert.deepEqual(gridFromColors([null, 'red', undefined, 'blue'], 2), ['wr', 'wb']);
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

test('16 colours: unique names, letters and hex; the 24-puzzle preview still rejects new ones', () => {
  assert.equal(CREATION_COLORS.length, 16);
  assert.equal(new Set(CREATION_COLORS).size, 16);
  assert.deepEqual(CREATION_COLORS.slice(0, 8), COLORS);
  assert.ok(CREATION_COLORS.every((c) => /^#[0-9A-F]{6}$/i.test(COLOR_HEX[c])));
  assert.equal(new Set(CREATION_COLORS.map((c) => COLOR_HEX[c].toUpperCase())).size, 16);
  assert.deepEqual(colorsFromGrid(['ia', 'dc']), ['pink', 'gray', 'darkgreen', 'sky']);
  const out = '__PYSIM_PICTURE__["pink", "red"]';
  assert.equal(parsePreviewOutput(out).cells[0].unknown, 'pink');
  assert.equal(parsePreviewOutput(out, CREATION_COLORS).cells[0].color, 'pink');
});

// Final review finding 2: an approx picture with a few squares that raise was
// reported as a failure, though the server passes it.
test('the try-run verdict puts the percent first on an approx picture', () => {
  const raised = { x: 1, y: 2, error: 'ZeroDivisionError' };
  assert.deepEqual(
    previewVerdict({ matched: 974, total: 1024, raised, unknown: null, rule: 'approx', passPercent: 85 }),
    { kind: 'percent', percent: 95, enough: true, problem: { kind: 'cellError', ...raised } });
  assert.deepEqual(
    previewVerdict({ matched: 800, total: 1024, raised: null, unknown: null, rule: 'approx', passPercent: 85 }),
    { kind: 'percent', percent: 78, enough: false, problem: null });
  assert.deepEqual(
    previewVerdict({ matched: 1024, total: 1024, raised: null, unknown: null, rule: 'approx', passPercent: 85 }),
    { kind: 'match' });
  // Exact pictures keep the old order: an error first, then a wrong colour name.
  assert.deepEqual(
    previewVerdict({ matched: 60, total: 64, raised, unknown: { x: 0, y: 0, color: 'Pink' }, rule: 'exact', passPercent: 100 }),
    { kind: 'cellError', ...raised });
  assert.deepEqual(
    previewVerdict({ matched: 60, total: 64, raised: null, unknown: { x: 0, y: 0, color: 'Pink' }, rule: 'exact', passPercent: 100 }),
    { kind: 'unknownColor', x: 0, y: 0, color: 'Pink' });
  assert.deepEqual(
    previewVerdict({ matched: 60, total: 64, raised: null, unknown: null, rule: 'exact', passPercent: 100 }),
    { kind: 'count' });
});
