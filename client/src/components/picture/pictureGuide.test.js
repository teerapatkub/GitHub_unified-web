import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { COLORS } from './pictureGrid.js';
import { GUIDE_PATTERNS, GUIDE_SIZE, guidePicture } from './pictureGuide.js';
import fs from 'node:fs';

const DICTS = Object.fromEntries(['th', 'en'].map((lang) => [
  lang,
  JSON.parse(fs.readFileSync(new URL(`../../../public/locales/${lang}/translation.json`, import.meta.url), 'utf8')),
]));

const findPython = () => ['python3', 'python'].find((bin) => spawnSync(bin, ['--version']).status === 0);
const python = findPython();

test('every guide pattern has both languages and paints only the eight colours', () => {
  const ids = new Set();
  for (const p of GUIDE_PATTERNS) {
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    for (const [lang, dict] of Object.entries(DICTS)) {
      for (const field of ['title', 'text', 'more']) {
        assert.ok(dict.picture?.guide?.patterns?.[p.id]?.[field], `${lang}: picture.guide.patterns.${p.id}.${field}`);
      }
    }
    const picture = guidePicture(p);
    assert.equal(picture.length, GUIDE_SIZE * GUIDE_SIZE);
    assert.ok(picture.every((c) => COLORS.includes(c)), p.id);
    assert.ok(new Set(picture).size > 1, `${p.id} paints a single colour`);
  }
});

// The picture beside each snippet must be what the snippet really paints.
test('each picture is what its Python code paints', { skip: !python && 'no Python on this machine' }, () => {
  for (const p of GUIDE_PATTERNS) {
    const program = `${p.code}\nprint(" ".join(color(x, y) for y in range(${GUIDE_SIZE}) for x in range(${GUIDE_SIZE})))\n`;
    const run = spawnSync(python, ['-I', '-c', program], { encoding: 'utf8' });
    assert.equal(run.status, 0, `${p.id}: ${run.stderr}`);
    assert.deepEqual(run.stdout.trim().split(' '), guidePicture(p), p.id);
  }
});
