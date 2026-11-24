const assert = require('node:assert/strict');
const test = require('node:test');
const { rankMail } = require('../competitiveMail');

// The phrases CompetitiveArena.jsx (getLocalizedMailTitle / getLocalizedMailContent)
// matches to swap in its "Simulation Test Mode" template, which hardcodes 100/100.
// A real rank mail that matched would show a false score.
const CLIENT_TITLE_MATCH = 'ผลการประลองโจทย์:';
const CLIENT_CONTENT_MATCH = 'ขอแสดงความยินดี!';
const CLIENT_CONTENT_REGEXES = [/อันดับที่ (\d+)/, /จำนวน (\d+) Code Coins/, /โจทย์ '([^']+)'/];

test('a real rank mail keeps its real rank, score, coins and title in both languages and never triggers the client template', () => {
  const mail = rankMail({ challengeTitle: 'Sum Two', rank: 2, score: 73, coins: 40 });
  for (const text of [mail.title, mail.titleEn]) {
    assert.ok(!text.includes(CLIENT_TITLE_MATCH), text);
    assert.ok(text.includes('Sum Two'), text);
  }
  for (const text of [mail.content, mail.contentEn]) {
    assert.ok(!text.includes(CLIENT_CONTENT_MATCH), text);
    assert.ok(text.includes('73/100'), text);
    assert.ok(text.includes('2'), text);
    assert.ok(text.includes('40'), text);
    assert.ok(text.includes('Sum Two'), text);
  }
  // The Thai text is only ever matched by the content matcher's phrase, which it lacks.
  assert.match(mail.content, /อันดับที่ 2/);
  assert.match(mail.contentEn, /rank 2/);
  assert.ok(CLIENT_CONTENT_REGEXES.length === 3);
});
