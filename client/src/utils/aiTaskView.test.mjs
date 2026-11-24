import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextTaskView } from './aiTaskView.js';

const th5 = { taskId: 5, problemId: 40 };
const en9 = { taskId: 9, problemId: 40 };

test('the first task starts a workspace', () => {
  const view = nextTaskView(null, th5, 'th');
  assert.deepEqual(view, { task: th5, lang: 'th', resetKey: 'task-5' });
});

test('a language switch to the twin of the same problem keeps the workspace', () => {
  const first = nextTaskView(null, th5, 'th');
  const english = nextTaskView(first, en9, 'en');
  assert.equal(english.resetKey, first.resetKey);
  assert.equal(english.task, en9);
  // and back again
  const back = nextTaskView(english, th5, 'th');
  assert.equal(back.resetKey, first.resetKey);
});

test('a refetch of the task on screen keeps the workspace', () => {
  const english = nextTaskView(nextTaskView(null, th5, 'th'), en9, 'en');
  assert.equal(nextTaskView(english, { ...en9 }, 'en').resetKey, english.resetKey);
});

test('a new task or a reroll in the same language resets', () => {
  const first = nextTaskView(null, th5, 'th');
  assert.equal(nextTaskView(first, { taskId: 6, problemId: 41 }, 'th').resetKey, 'task-6');
  // same problem drawn again in the same language is still a new task
  assert.equal(nextTaskView(first, { taskId: 7, problemId: 40 }, 'th').resetKey, 'task-7');
});

test('a model-generated twin (no problemId) resets', () => {
  const first = nextTaskView(null, { taskId: 5, problemId: null }, 'th');
  assert.equal(nextTaskView(first, { taskId: 9, problemId: null }, 'en').resetKey, 'task-9');
  assert.equal(nextTaskView(first, { taskId: 9 }, 'en').resetKey, 'task-9');
});

test('a switch to a different problem resets', () => {
  const first = nextTaskView(null, th5, 'th');
  assert.equal(nextTaskView(first, { taskId: 9, problemId: 99 }, 'en').resetKey, 'task-9');
});
