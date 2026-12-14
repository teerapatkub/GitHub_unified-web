// Keeps the Arcade code editor and the player's code state in step without
// either one overwriting the other.
//
// While the player types, the editor is the source of truth. Its text reaches
// React state one render later, so a render can still carry the code from a
// keystroke ago. Writing that back into the editor erased what had just been
// typed (playtest 2026-12-14: "value = hello world" became "valu heo wold").
// So only values the editor did not produce itself are written into it: the
// starter code of a new round, a draft restored from the server.

export function createEditorSync(limit = 64) {
  let emitted = [];
  return {
    // The editor produced this value (a keystroke, or a debuff rewrite of one).
    emitted(value) {
      emitted.push(value);
      if (emitted.length > limit) emitted.shift();
    },
    // The value to write into the editor, or null to leave the editor alone.
    incoming(value, editorValue) {
      if (value === editorValue) {
        // State has caught up; anything earlier is no longer in flight.
        emitted = [];
        return null;
      }
      if (emitted.includes(value)) return null;
      emitted = [];
      return value;
    },
  };
}

// The part of `before` that `after` replaces, as offsets into `before`.
export function changedRange(before, after) {
  if (before === after) return null;
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < shortest - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return { start, end: before.length - tail, text: after.slice(start, after.length - tail) };
}
