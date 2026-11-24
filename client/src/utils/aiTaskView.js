// What the Challenge / Debug Lab page shows, and when the workspace under it
// starts clean.
//
// The server keeps one task per language. When a bank problem is drawn, the
// other-language task is a twin: same problem (same problemId), its own task id.
// Switching language swaps in the twin, and the learner's typed code, chat and
// terminal must survive that. So the workspace resets on `resetKey`, not on the
// task id: a twin inherits the key of the task it replaces.
//
// A model-generated task has no problemId, so its twin is a different problem
// and the workspace starts clean, as it does for a new task or a reroll.

export function nextTaskView(prev, task, lang) {
  const fresh = { task, lang, resetKey: `task-${task.taskId}` };
  if (!prev?.task) return fresh;
  // The same record again (a refetch after the cache): nothing to reset.
  if (prev.task.taskId === task.taskId) return { task, lang, resetKey: prev.resetKey };
  const sameProblem = task.problemId != null && prev.task.problemId === task.problemId;
  if (sameProblem && prev.lang !== lang) return { task, lang, resetKey: prev.resetKey };
  return fresh;
}
