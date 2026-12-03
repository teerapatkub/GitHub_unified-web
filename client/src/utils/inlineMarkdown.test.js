import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInlineMarkdown } from './inlineMarkdown.js';

test('bold and code become their own pieces (bug report L2)', () => {
  assert.deepEqual(parseInlineMarkdown('ข้อใด**ไม่ใช่** การใช้ `print()`'), [
    { type: 'text', text: 'ข้อใด' },
    { type: 'bold', text: 'ไม่ใช่' },
    { type: 'text', text: ' การใช้ ' },
    { type: 'code', text: 'print()' },
  ]);
});

test('plain text, lone symbols and empty input stay as typed', () => {
  assert.deepEqual(parseInlineMarkdown('2 * 3 = 6'), [{ type: 'text', text: '2 * 3 = 6' }]);
  assert.deepEqual(parseInlineMarkdown('a ` b'), [{ type: 'text', text: 'a ` b' }]);
  assert.deepEqual(parseInlineMarkdown(null), []);
});
