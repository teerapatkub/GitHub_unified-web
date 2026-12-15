import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tieBreakText } from './tieBreakText.js';
import { makeTranslator } from './translations.js';

// The server says how a level line was decided (server/arcade/standings.js);
// the summary and result screens say it in words.
const th = makeTranslator('th');
const en = makeTranslator('en');

test('a line decided by the total needs no explanation', () => {
  assert.equal(tieBreakText(null, th), '');
  assert.equal(tieBreakText(undefined, en), '');
});

test('each deciding rule names both players and the rule', () => {
  for (const rule of ['round_score', 'pass_count', 'quality', 'submit_order', 'row_order']) {
    const text = tieBreakText({ rule, out: 'alice', safe: 'bob' }, en);
    assert.match(text, /alice/);
    assert.match(text, /bob/);
    assert.doesNotMatch(text, /\{\{|tieBreakRule_/, `${rule}: ${text}`);
    assert.doesNotMatch(tieBreakText({ rule, out: 'alice', safe: 'bob' }, th), /\{\{|tieBreakRule_/);
  }
  assert.match(tieBreakText({ rule: 'submit_order', out: 'alice', safe: 'bob' }, en), /sent first/);
});

test('nobody having scored says everyone on zero is out', () => {
  assert.match(tieBreakText({ rule: 'no_score' }, en), /scored/);
  assert.notEqual(tieBreakText({ rule: 'no_score' }, th), 'tieBreakNoScore');
});
