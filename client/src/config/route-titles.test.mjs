import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { titleForPath } from './routeTitles.js';

// A translate function backed by the real locale file, like useTranslation's t.
const translator = (lang) => {
  const file = fileURLToPath(new URL(`../../public/locales/${lang}/translation.json`, import.meta.url));
  const dictionary = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (key) => key.split('.').reduce((node, part) => node?.[part], dictionary);
};
const th = translator('th');
const en = translator('en');

test('each page gets its own title ending in PyArena', () => {
  assert.equal(titleForPath('/learn', th), 'บทเรียน · PyArena');
  assert.equal(titleForPath('/shop', en), 'Shop · PyArena');
  assert.notEqual(titleForPath('/leaderboard', th), titleForPath('/achievements', th));
});

test('the most specific route wins', () => {
  assert.equal(titleForPath('/matchmaking/history', th), 'ประวัติการเล่น Arcade · PyArena');
  assert.equal(titleForPath('/matchmaking', th), 'Arcade · PyArena');
  assert.equal(titleForPath('/lesson/3', en), 'Lesson · PyArena');
});

test('a prefix only matches whole path segments, and unknown pages fall back to the site name', () => {
  assert.equal(titleForPath('/learning-extra', th), 'PyArena');
  assert.equal(titleForPath('/', th), 'PyArena');
  assert.doesNotMatch(titleForPath('/learn', th), /Python Coder Game/);
});
