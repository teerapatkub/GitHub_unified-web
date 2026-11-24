// th and en translation files must define exactly the same keys.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === 'object' && !Array.isArray(value) ? flatten(value, full) : [full];
  });
}

const load = (lang) =>
  JSON.parse(fs.readFileSync(new URL(`../../public/locales/${lang}/translation.json`, import.meta.url), 'utf8'));

test('th and en translation files have the same keys', () => {
  const th = new Set(flatten(load('th')));
  const en = new Set(flatten(load('en')));
  const missingInEn = [...th].filter((k) => !en.has(k)).sort();
  const missingInTh = [...en].filter((k) => !th.has(k)).sort();
  assert.deepEqual({ missingInEn, missingInTh }, { missingInEn: [], missingInTh: [] });
  assert.deepEqual([...th].sort(), [...en].sort());
});
