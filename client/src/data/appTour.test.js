import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { appTours, resolveTour, shouldAutoStartTour } from './appTour.js';

// A t() that reads the real locale files, so the test sees what a player sees.
const locale = (lng) => JSON.parse(fs.readFileSync(new URL(`../../public/locales/${lng}/translation.json`, import.meta.url), 'utf8'));
const makeT = (lng) => {
  const dict = locale(lng);
  return (key, values = {}) => {
    const text = key.split('.').reduce((node, part) => node?.[part], dict);
    return typeof text === 'string' ? text.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]) : key;
  };
};
const thT = makeT('th');
const enT = makeT('en');

const learner = (level, seen = []) => ({ user_id: 1, role: 'user', level, tutorials_seen: seen });

test('a locked beginner hears the game modes are locked; an unlocked player is told to go in', () => {
  const locked = resolveTour('app-overview', learner(1), thT).find((s) => s.id === 'game-modes');
  const open = resolveTour('app-overview', learner(10), thT).find((s) => s.id === 'game-modes');
  assert.match(locked.body, /ปลดล็อกที่ LV\. 10/);
  assert.doesNotMatch(open.body, /ปลดล็อก/);
  assert.match(open.body, /กดเข้าไปดู/);
});

test('every step of every tour has text in both languages', () => {
  for (const id of Object.keys(appTours)) {
    for (const [user, t] of [[learner(1), thT], [learner(10), enT], [learner(1), enT], [learner(10), thT]]) {
      for (const step of resolveTour(id, user, t)) {
        assert.ok(step.title && step.body, `${id}/${step.id}`);
        assert.ok(!step.title.startsWith('tours.') && !step.body.startsWith('tours.'), `missing key ${id}/${step.id}`);
      }
    }
  }
});

test('the tour opens by itself only for a learner who finished the survey and has not seen it', () => {
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: learner(1) }), true);
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: learner(10, ['app-overview']) }), false);
  assert.equal(shouldAutoStartTour({ tourId: 'arcade-lobby', user: learner(10, ['app-overview']) }), true);
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: learner(0) }), false, 'survey still running');
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: { ...learner(5), role: 'admin' } }), false);
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: { user_id: 1, role: 'user', level: 3 } }), false,
    'profile not loaded yet');
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: null }), false);
});

test('a guest is remembered by this browser instead of the account', () => {
  const guest = { isGuest: true, level: 1 };
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: guest, seenLocally: [] }), true);
  assert.equal(shouldAutoStartTour({ tourId: 'app-overview', user: guest, seenLocally: ['app-overview'] }), false);
});
