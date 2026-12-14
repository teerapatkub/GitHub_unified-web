import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEditorSync, changedRange } from './editor-sync.js';

// Playtest 2026-12-14: typing fast in the Arcade editor lost letters
// ("value = hello world" -> "valu heo wold"). A render that still carried the
// code from one keystroke earlier wrote it back over the editor. Values the
// editor produced itself must never be written back into it.
test('a late render carrying an earlier keystroke is not written back', () => {
  const sync = createEditorSync();
  sync.emitted('v');
  sync.emitted('va');
  assert.equal(sync.incoming('v', 'va'), null);
});

test('a value the editor never produced is written into it', () => {
  const sync = createEditorSync();
  sync.emitted('va');
  assert.equal(sync.incoming('def f(n):\n    pass', 'va'), 'def f(n):\n    pass');
});

test('once the state catches up, an earlier value can be set from outside again', () => {
  const sync = createEditorSync();
  sync.emitted('a');
  sync.emitted('ab');
  assert.equal(sync.incoming('ab', 'ab'), null);
  // e.g. a draft restored from the server that happens to equal an old keystroke
  assert.equal(sync.incoming('a', 'ab'), 'a');
});

test('the same value as the editor is never written', () => {
  const sync = createEditorSync();
  assert.equal(sync.incoming('x = 1', 'x = 1'), null);
});

test('only the most recent values are remembered', () => {
  const sync = createEditorSync(3);
  for (const value of ['a', 'ab', 'abc', 'abcd']) sync.emitted(value);
  assert.equal(sync.incoming('abc', 'abcd'), null);
  assert.equal(sync.incoming('a', 'abcd'), 'a');
});

test('changedRange finds the replaced part of a caps lock rewrite', () => {
  assert.deepEqual(changedRange('ab cd', 'ab CD'), { start: 3, end: 5, text: 'CD' });
});

test('changedRange finds an inserted typo character', () => {
  assert.deepEqual(changedRange('total', 'totzal'), { start: 3, end: 3, text: 'z' });
});

test('changedRange of equal strings is empty', () => {
  assert.equal(changedRange('same', 'same'), null);
});
