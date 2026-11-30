import assert from 'node:assert/strict';
import test from 'node:test';
import { nextPercent, stageCeiling, parseEvents } from './generatorProgress.js';

const run = (percent, stage, attempt, ticks) => { let p = percent; for (let i = 0; i < ticks; i++) p = nextPercent(p, stage, attempt); return p; };

test('the bar keeps moving inside a stage but never reaches its ceiling early', () => {
  const tenSeconds = run(5, 'writing', 1, 40);
  assert.ok(tenSeconds > 20 && tenSeconds < 70, String(tenSeconds));
  assert.ok(run(5, 'writing', 1, 2000) <= stageCeiling('writing', 1));
});

test('it never goes backwards, a retry continues from where it was, and 100 is never estimated', () => {
  const afterFirst = run(5, 'testing', 1, 200);
  assert.ok(run(afterFirst, 'writing', 2, 1) >= afterFirst);
  assert.equal(nextPercent(90, 'writing', 1), 90);
  assert.ok(run(0, 'testing', 3, 5000) < 100);
});

test('events are read from a stream body, skipping a broken one', () => {
  assert.deepEqual(parseEvents('data: {"stage":"queued"}\n\ndata: nope\n\ndata: {"done":true}\n\n'), [{ stage: 'queued' }, { done: true }]);
});
