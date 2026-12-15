// How Arcade orders players when their totals are level (2026-12-15).
// Ties are settled by play: this round's score, tests passed, code quality,
// then who sent first. Players who never scored at all lose together.
const assert = require('node:assert/strict');
const test = require('node:test');
const { compareStanding, decidingRule, cutForRound, finalOrder } = require('../arcade/standings');

// One round's record: score, tests passed, quality, seconds into the round it
// was sent (null = never sent).
const mark = (round, score, pass = 0, quality = 0, elapsed = null) => ({ round, score, pass, quality, elapsed });
const player = (name, id, marks) => ({ name, id, total: marks.reduce((sum, m) => sum + m.score, 0), marks });
const order = players => [...players].sort(compareStanding).map(p => p.name);

test('a higher total always ranks first', () => {
  const a = player('a', 1, [mark(1, 300, 5, 90, 10)]);
  const b = player('b', 2, [mark(1, 200, 5, 99, 5)]);
  assert.deepEqual(order([b, a]), ['a', 'b']);
  assert.equal(decidingRule(a, b), 'total');
});

test('level totals go to the better score in the latest round', () => {
  const a = player('a', 1, [mark(1, 300), mark(2, 100, 3, 50, 40)]);
  const b = player('b', 2, [mark(1, 100), mark(2, 300, 5, 80, 60)]);
  assert.deepEqual(order([a, b]), ['b', 'a']);
  assert.equal(decidingRule(a, b), 'round_score');
});

test('level round scores go to more tests passed, then better quality', () => {
  const morePassed = player('a', 2, [mark(1, 200, 4, 60, 50)]);
  const fewerPassed = player('b', 1, [mark(1, 200, 3, 90, 10)]);
  assert.deepEqual(order([fewerPassed, morePassed]), ['a', 'b']);
  assert.equal(decidingRule(morePassed, fewerPassed), 'pass_count');

  const cleaner = player('c', 2, [mark(1, 200, 4, 80, 50)]);
  const rougher = player('d', 1, [mark(1, 200, 4, 70, 10)]);
  assert.deepEqual(order([rougher, cleaner]), ['c', 'd']);
  assert.equal(decidingRule(cleaner, rougher), 'quality');
});

test('who sent first is the last rule, and not sending counts as last', () => {
  const early = player('a', 2, [mark(1, 200, 4, 80, 12.5)]);
  const late = player('b', 1, [mark(1, 200, 4, 80, 12.75)]);
  assert.deepEqual(order([late, early]), ['a', 'b']);
  assert.equal(decidingRule(early, late), 'submit_order');

  const neverSent = player('c', 1, [mark(1, 200, 4, 80, null)]);
  assert.deepEqual(order([neverSent, late]), ['b', 'c']);
});

test('a round both players scored nothing in is skipped for an earlier one', () => {
  const a = player('a', 1, [mark(1, 150, 3, 60, 30), mark(2, 0)]);
  const b = player('b', 2, [mark(1, 150, 3, 60, 20), mark(2, 0)]);
  assert.deepEqual(order([a, b]), ['b', 'a']);
  assert.equal(decidingRule(a, b), 'submit_order');
});

test('the cut takes the worst players and reports the rule only for a close call', () => {
  const players = [
    player('a', 1, [mark(1, 300)]),
    player('b', 2, [mark(1, 200, 4, 80, 30)]),
    player('c', 3, [mark(1, 200, 4, 80, 20)]),
  ];
  const cut = cutForRound(players, 1);
  assert.deepEqual(cut.eliminated, ['b']);
  assert.equal(cut.noScore, false);
  assert.deepEqual(cut.tieBreak, { rule: 'submit_order', out: 'b', safe: 'c' });

  const clear = cutForRound([player('a', 1, [mark(1, 300)]), player('b', 2, [mark(1, 100)])], 1);
  assert.deepEqual(clear.eliminated, ['b']);
  assert.equal(clear.tieBreak, null);
});

test('when the cut falls between players who never scored, all of them lose', () => {
  const players = [
    player('a', 1, [mark(1, 0), mark(2, 0)]),
    player('b', 2, [mark(1, 0), mark(2, 0)]),
    player('c', 3, [mark(1, 0), mark(2, 0)]),
    player('d', 4, [mark(1, 50, 1, 20, 80), mark(2, 0)]),
  ];
  const cut = cutForRound(players, 1);
  assert.deepEqual([...cut.eliminated].sort(), ['a', 'b', 'c']);
  assert.equal(cut.noScore, true);
  assert.deepEqual(cut.tieBreak, { rule: 'no_score' });
});

test('nobody scoring at all leaves no survivor', () => {
  const cut = cutForRound([player('a', 1, [mark(1, 0)]), player('b', 2, [mark(1, 0)])], 1);
  assert.deepEqual([...cut.eliminated].sort(), ['a', 'b']);
  assert.equal(cut.noScore, true);
});

test('players who never scored but sit below the line are cut as usual', () => {
  const players = [
    player('a', 1, [mark(1, 0)]),
    player('b', 2, [mark(1, 0)]),
    player('c', 3, [mark(1, 90)]),
    player('d', 4, [mark(1, 120)]),
  ];
  const cut = cutForRound(players, 2);
  assert.deepEqual([...cut.eliminated].sort(), ['a', 'b']);
  assert.equal(cut.noScore, false);
});

test('final order: survivors, then the later a player went out the higher, then those who never scored', () => {
  const standings = finalOrder([
    { ...player('outR2', 1, [mark(1, 300), mark(2, 0)]), eliminated: true, eliminatedRound: 2 },
    { ...player('winner', 2, [mark(1, 200), mark(2, 100), mark(3, 50)]), eliminated: false },
    { ...player('outR3', 3, [mark(1, 100), mark(2, 200), mark(3, 0)]), eliminated: true, eliminatedRound: 3 },
    { ...player('idle1', 4, [mark(1, 0)]), eliminated: true, eliminatedRound: 2, noScore: true },
    { ...player('idle2', 5, [mark(1, 0)]), eliminated: true, eliminatedRound: 2, noScore: true },
  ]);
  assert.deepEqual(standings.map(s => [s.player.name, s.rank]),
    [['winner', 1], ['outR3', 2], ['outR2', 3], ['idle1', 4], ['idle2', 4]]);
});

test('final order breaks a tie among players cut in the same round by the same rules', () => {
  const standings = finalOrder([
    { ...player('late', 1, [mark(1, 100, 2, 50, 40)]), eliminated: true, eliminatedRound: 2 },
    { ...player('early', 2, [mark(1, 100, 2, 50, 30)]), eliminated: true, eliminatedRound: 2 },
    { ...player('winner', 3, [mark(1, 400)]), eliminated: false },
  ]);
  assert.deepEqual(standings.map(s => s.player.name), ['winner', 'early', 'late']);
});
