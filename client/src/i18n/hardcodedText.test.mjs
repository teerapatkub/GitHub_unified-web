// Guard against text that bypasses translation: Thai literals in code and bare
// English text nodes in JSX. Files listed in PENDING_FILES are still waiting to
// be converted; each conversion task removes its files from that list.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PENDING_FILES } from './pendingFiles.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THAI = /[฀-๿]/;

// Words and phrases that stay in English in both languages. Python function
// names and keywords are matched separately (see PYTHON_WORD).
export const KEEP_ENGLISH = [
  'Competitive Arena',
  'Competitive',
  'Debug Lab',
  'PyArena',
  'PySim',
  'Arcade',
  'Challenge',
  'Lumi',
];

// Python keywords and builtins that appear as literal code samples in JSX.
const PYTHON_WORD = /\b(print|input|len|range|int|str|float|list|dict|set|tuple|def|return|import|from|for|while|if|elif|else|class|True|False|None|and|or|not|in|is)\b/g;

// Starting point from the brief: `>\s*[A-Za-z][A-Za-z ,.'!?…-]{2,}\s*<`.
// Tuning, found by running it over client/src:
//  1. The `>` must close a tag, so it has to follow a word character, quote,
//     `}`, `)`, `]` or `/`. That drops `a > b && c < d` comparisons and `=>`.
//  2. KEEP_ENGLISH terms and Python words are removed from the match, and the
//     line only counts if three or more letters remain.
//  3. A match must not contain a brace, since `{...}` is an expression.
//  4. English written alone on a line (multi-line JSX text) is caught by
//     TEXT_ONLY_LINE.
const JSX_TEXT = /[\w"')\]}/]>\s*([A-Za-z][A-Za-z ,.'!?…-]{2,}?)\s*</g;

// A line holding only a capitalised phrase of two or more words. One word is
// not enough, it would match import lists and enum members.
const TEXT_ONLY_LINE = /^\s*([A-Z][A-Za-z,.'!?…-]*(?: [A-Za-z,.'!?…-]+)+)\s*$/;

export function listSourceFiles(dir = SRC) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(SRC, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (rel === 'admin' || rel === 'fx/pixelfx') continue;
      out.push(...listSourceFiles(full));
    } else if (/\.jsx?$/.test(entry.name) && rel !== 'pages/Arcade/translations.js' && !/\.test\.jsx?$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out.sort();
}

// Returns the source as lines with comments removed (line numbers preserved),
// paired with the raw line so an i18n-ignore marker can be honoured. A small
// tokenizer decides what is a comment: `/*` and `//` inside a string, template
// literal or regex literal (path="/x/*", 'http://x') are code, not comments.
// A ' or " string ends at the line end, so an apostrophe in JSX text ("Don't")
// cannot swallow the rest of the file.
export function codeLines(source) {
  const raws = source.split(/\r?\n/);
  const text = raws.join('\n');
  const codes = [];
  let code = '';
  let mode = 'code'; // code | line | block | ' | " | ` | regex
  let inClass = false; // inside [...] of a regex literal
  let lastSignificant = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '\n') {
      codes.push(code);
      code = '';
      if (mode === 'line' || mode === "'" || mode === '"' || mode === 'regex') mode = 'code';
      continue;
    }
    if (mode === 'line') continue;
    if (mode === 'block') {
      if (c === '*' && next === '/') { i++; mode = 'code'; }
      continue;
    }
    if (mode === "'" || mode === '"' || mode === '`') {
      code += c;
      if (c === '\\' && next !== undefined && next !== '\n') { code += next; i++; }
      else if (c === mode) { mode = 'code'; lastSignificant = c; }
      continue;
    }
    if (mode === 'regex') {
      code += c;
      if (c === '\\' && next !== undefined && next !== '\n') { code += next; i++; }
      else if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) { mode = 'code'; lastSignificant = ')'; }
      continue;
    }
    // mode === 'code'
    if (c === '/' && next === '/') { mode = 'line'; i++; continue; }
    if (c === '/' && next === '*') { mode = 'block'; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { mode = c; code += c; continue; }
    // A / after an operator or opening bracket starts a regex literal.
    if (c === '/' && (lastSignificant === '' || '(,=:[!&|?{};+-*%<>~^'.includes(lastSignificant))) {
      mode = 'regex';
      inClass = false;
      code += c;
      continue;
    }
    code += c;
    if (!/\s/.test(c)) lastSignificant = c;
  }
  codes.push(code);
  return raws.map((raw, i) => ({ raw, code: codes[i] ?? '' }));
}

// Returns [{ line, text }] for every line of code (comments removed) that has
// Thai text, unless the line carries an i18n-ignore marker.
export function findThaiLines(source) {
  const hits = [];
  codeLines(source).forEach(({ raw, code }, i) => {
    if (THAI.test(code) && !raw.includes('i18n-ignore')) hits.push({ line: i + 1, text: raw.trim() });
  });
  return hits;
}

function stripKept(text) {
  let t = text;
  for (const word of KEEP_ENGLISH) t = t.split(word).join(' ');
  return t.replace(PYTHON_WORD, ' ');
}

// Returns [{ line, text }] for JSX lines that hold a bare English text node.
export function findEnglishTextNodes(source) {
  const hits = [];
  codeLines(source).forEach(({ raw, code }, i) => {
    if (raw.includes('i18n-ignore')) return;
    const countsAsText = (text) => !/[{}]/.test(text) && (stripKept(text).match(/[A-Za-z]/g) || []).length >= 3;
    for (const m of code.matchAll(JSX_TEXT)) {
      if (countsAsText(m[1])) { hits.push({ line: i + 1, text: m[1].trim() }); return; }
    }
    // Text on a line of its own (multi-line JSX text), e.g. "Time is up".
    const alone = TEXT_ONLY_LINE.exec(code);
    // Import lists ("Terminal as TerminalIcon," or "BookOpen, Target") also look
    // like this, so a prose phrase needs a lowercase-initial word and no " as ".
    if (alone && /(^| )[a-z]/.test(alone[1]) && !/,$|\sas\s/.test(alone[1]) && countsAsText(alone[1])) hits.push({ line: i + 1, text: alone[1].trim() });
  });
  return hits;
}

const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const pending = new Set(PENDING_FILES);
const scanned = listSourceFiles().filter((f) => !pending.has(f));

function report(findings) {
  return findings
    .map(({ file, hits }) => `${file}\n${hits.slice(0, 5).map((h) => `  ${h.line}: ${h.text}`).join('\n')}`)
    .join('\n');
}

test('no Thai text outside comments and translation files', () => {
  const findings = scanned
    .map((file) => ({ file, hits: findThaiLines(read(file)) }))
    .filter((f) => f.hits.length);
  assert.equal(findings.length, 0, `Thai text found:\n${report(findings)}`);
});

test('no bare English text nodes in JSX', () => {
  const findings = scanned
    .filter((f) => f.endsWith('.jsx'))
    .map((file) => ({ file, hits: findEnglishTextNodes(read(file)) }))
    .filter((f) => f.hits.length);
  assert.equal(findings.length, 0, `English text nodes found:\n${report(findings)}`);
});

test('pending list only names files that still need work', () => {
  const stale = PENDING_FILES.filter((file) => {
    if (!fs.existsSync(path.join(SRC, file))) return true;
    const source = read(file);
    const thai = findThaiLines(source).length > 0;
    const english = file.endsWith('.jsx') && findEnglishTextNodes(source).length > 0;
    return !thai && !english;
  });
  assert.deepEqual(stale, [], 'Remove these files from PENDING_FILES, they now pass the scan');
});

test('scanner is not fooled by comment markers inside strings', () => {
  const afterGlob = ['<Route path="/admin/add-lesson/*" />', 'const a = "ไทย";'].join('\n');
  assert.deepEqual(findThaiLines(afterGlob).map((h) => h.line), [2]);

  const afterUrl = ["const u = 'http://x';", "const b = 'ไทย';"].join('\n');
  assert.deepEqual(findThaiLines(afterUrl).map((h) => h.line), [2]);

  assert.deepEqual(findThaiLines("const x = 'x'; // ไทย"), []);
  assert.deepEqual(findThaiLines("const x = 'x';// ไทย"), []);
  assert.deepEqual(findThaiLines('/* ไทย\n ไทย */\nconst y = 1;'), []);
  assert.deepEqual(findThaiLines('{/* ไทย */}'), []);
  assert.deepEqual(findThaiLines("<p>Don't</p>\nconst z = 'ไทย';").map((h) => h.line), [2]);
  assert.deepEqual(findThaiLines('const r = /[ก-ฮ]*\\//;').map((h) => h.line), [1]);
});
