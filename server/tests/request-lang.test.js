const assert = require('node:assert/strict');
const test = require('node:test');
const { requestLang } = require('../i18n/lang');
const { MESSAGES, mergeAreas, msg } =require('../i18n/messages');

const reqWith = (value) => ({ get: (name) => (name.toLowerCase() === 'x-pyarena-lang' ? value : undefined) });

test('requestLang accepts only en and th', () => {
  assert.equal(requestLang(reqWith('en')), 'en');
  assert.equal(requestLang(reqWith('th')), 'th');
  for (const value of ['EN-us', 'fr', undefined, '', '<script>', 'en,th']) {
    assert.equal(requestLang(reqWith(value)), 'th', String(value));
  }
  assert.equal(requestLang({}), 'th');
});

test('msg follows the request language', () => {
  assert.equal(msg(reqWith('en'), 'lesson.badId'), 'Invalid lesson id.');
  assert.equal(msg(reqWith(undefined), 'lesson.badId'), 'รหัสบทเรียนไม่ถูกต้อง');
  assert.equal(msg('en', 'lesson.badId'), 'Invalid lesson id.');
  assert.equal(msg('xx', 'lesson.badId'), 'รหัสบทเรียนไม่ถูกต้อง');
});

test('msg fills {name} and throws on an unknown key under test', () => {
  MESSAGES['test.hello'] = { th: 'สวัสดี {name}', en: 'Hello {name} {missing}' };
  try {
    assert.equal(msg('en', 'test.hello', { name: 'Mai' }), 'Hello Mai {missing}');
    assert.equal(msg('th', 'test.hello', { name: 'Mai' }), 'สวัสดี Mai');
  } finally {
    delete MESSAGES['test.hello'];
  }
  assert.throws(() => msg('th', 'no.such.key'), /Unknown message key/);
  assert.throws(() => msg('th', 'toString'), /Unknown message key/);
});

test('every message has th and en', () => {
  for (const [key, value] of Object.entries(MESSAGES)) {
    assert.ok(value.th?.trim(), `${key} th`);
    assert.ok(value.en?.trim(), `${key} en`);
    assert.doesNotMatch(value.en, /[฀-๿]/, `${key} en contains Thai characters`);
  }
});

test('a key defined in two area files throws at load instead of being overwritten', () => {
  const entry = { th: 'ก', en: 'a' };
  assert.deepEqual(mergeAreas([{ 'x.one': entry }, { 'x.two': entry }]), { 'x.one': entry, 'x.two': entry });
  assert.throws(
    () => mergeAreas([{ 'x.one': entry }, { 'x.one': { th: 'ข', en: 'b' } }]),
    /Duplicate message key: x\.one/,
  );
});
