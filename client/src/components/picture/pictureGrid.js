// The picture mini game's shared rules on the client: the eight colours, how a
// stored target picture (one letter per square, top row first) becomes colours,
// and the try-run harness that asks the player's color(x, y) for every square
// in Pyodide. Only the server decides whether a picture matches; this is the
// preview. Server twin: server/picturePuzzles.js.

export const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black', 'white'];
// Picture creations may use eight more; the 24 practice puzzles stay at eight.
export const CREATION_COLORS = [...COLORS, 'pink', 'brown', 'gray', 'skin', 'sky', 'navy', 'lime', 'darkgreen'];

export const COLOR_HEX = {
  red: '#E5484D',
  orange: '#F76B15',
  yellow: '#FFD23F',
  green: '#30A46C',
  blue: '#0090FF',
  purple: '#8E4EC6',
  black: '#1C2024',
  white: '#FFFFFF',
  pink: '#FF8DC7',
  brown: '#8D5A3B',
  gray: '#8B8D98',
  skin: '#F6C9A8',
  sky: '#7CD0FF',
  navy: '#1E2A78',
  lime: '#A6E05A',
  darkgreen: '#1D5E3A',
};

const COLOR_OF = {
  r: 'red', o: 'orange', y: 'yellow', g: 'green', b: 'blue', p: 'purple', k: 'black', w: 'white',
  i: 'pink', n: 'brown', a: 'gray', s: 'skin', c: 'sky', v: 'navy', l: 'lime', d: 'darkgreen',
};

// ['rrww', ...] -> ['red', 'red', 'white', ...], row by row.
export const colorsFromGrid = (rows = []) => rows.flatMap((row) => [...String(row)].map((l) => COLOR_OF[l] || null));

const LETTER_OF = Object.fromEntries(Object.entries(COLOR_OF).map(([l, c]) => [c, l]));

// The other way, for a picture painted on the create page: colours row by row
// -> ['rrww', ...]. An unpainted square is stored as white.
export function gridFromColors(colors, size) {
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    let row = '';
    for (let x = 0; x < size; x += 1) row += LETTER_OF[colors[y * size + x]] || 'w';
    rows.push(row);
  }
  return rows;
}

const MARKER = '__PYSIM_PICTURE__';

// The player's code, then a loop over every square. Each answer is the colour
// name, or {error} for a square whose call raised; a missing color() is one error.
// A loop inside color() that never ends is stopped here, in Python, after this
// long: a trace function checks the clock on every line. The page-wide
// watchdog in usePyodide (10-14 s) still catches what this cannot - a loop at
// the top level of the code, or one inside a single slow built-in call.
export const PREVIEW_SECONDS = 3;

export function buildPreviewProgram(code, width, height) {
  return `${code}

import json as __pysim_json, sys as __pysim_sys, time as __pysim_time
class __PysimTimeUp(BaseException):
    pass
__pysim_deadline = __pysim_time.monotonic() + ${PREVIEW_SECONDS}
def __pysim_trace(frame, event, arg):
    if __pysim_time.monotonic() > __pysim_deadline:
        raise __PysimTimeUp()
    return __pysim_trace
__pysim_cells = []
if not callable(globals().get("color")):
    __pysim_cells = {"missing": True}
else:
    __pysim_sys.settrace(__pysim_trace)
    try:
        for __pysim_y in range(${Number(height)}):
            for __pysim_x in range(${Number(width)}):
                try:
                    __pysim_v = color(__pysim_x, __pysim_y)
                    __pysim_cells.append(__pysim_v if isinstance(__pysim_v, str) else repr(__pysim_v))
                except Exception as __pysim_e:
                    __pysim_cells.append({"error": type(__pysim_e).__name__ + ": " + str(__pysim_e)})
    except __PysimTimeUp:
        __pysim_cells = {"timeout": True}
    finally:
        __pysim_sys.settrace(None)
print("${MARKER}" + __pysim_json.dumps(__pysim_cells))
`;
}

// The harness's line out of everything the program printed, or null when the
// program never got that far (a syntax error, an infinite loop that was stopped).
// `allowed` is the palette of the picture being played: a name outside it is
// not a colour there.
export function parsePreviewOutput(stdout, allowed = COLORS) {
  const line = String(stdout || '').split('\n').reverse().find((l) => l.startsWith(MARKER));
  if (!line) return null;
  try {
    const parsed = JSON.parse(line.slice(MARKER.length));
    if (parsed && parsed.missing) return { missing: true, cells: [] };
    if (parsed && parsed.timeout) return { missing: false, timeout: true, cells: [] };
    return { missing: false, cells: parsed.map((answer) => cellFromAnswer(answer, allowed)) };
  } catch {
    return null;
  }
}

function cellFromAnswer(answer, allowed) {
  if (answer && typeof answer === 'object') return { color: null, error: String(answer.error || '') };
  // Exactly as the server compares: "Blue" or "blue " is not a colour.
  const name = String(answer);
  return allowed.includes(name) ? { color: name, error: '' } : { color: null, error: '', unknown: String(answer) };
}

// How many squares match, and which do not (indexes, row by row).
export function compareCells(cells, target) {
  const wrong = [];
  target.forEach((want, i) => { if (cells[i]?.color !== want) wrong.push(i); });
  return { matched: target.length - wrong.length, total: target.length, wrong };
}

// The first square whose call raised, as {x, y, error}, for the message under the picture.
export function firstError(cells, width) {
  const i = cells.findIndex((c) => c?.error);
  return i < 0 ? null : { x: i % width, y: Math.floor(i / width), error: cells[i].error };
}

// The first square whose answer is not one of the eight colour names.
export function firstUnknown(cells, width) {
  const i = cells.findIndex((c) => c?.unknown !== undefined);
  return i < 0 ? null : { x: i % width, y: Math.floor(i / width), value: cells[i].unknown };
}

// What the try-run should say. An approx picture (32×32) passes on its percent,
// so the percent comes first and a square that raised or a misspelt colour is
// shown after it: the server passes such an answer, and the try-run must not
// call it a failure. Exact pictures keep the first problem first.
export function previewVerdict({ matched, total, raised, unknown, rule, passPercent }) {
  const problem = raised ? { kind: 'cellError', ...raised } : unknown ? { kind: 'unknownColor', ...unknown } : null;
  if (matched === total && !problem) return { kind: 'match' };
  if (rule === 'approx') {
    return {
      kind: 'percent',
      percent: Math.floor((matched * 100) / total),
      enough: matched * 100 >= passPercent * total,
      problem,
    };
  }
  return problem || { kind: 'count' };
}
