// Who ranks above whom in an Arcade match, with no ties (2026-12-15).
//
// Elimination and the final standings both use compareStanding, so a player
// is never cut in a round and then ranked above someone who survived it.
// Rules, in order, until one differs:
//   1. total score
//   2. score in the latest round either player scored in
//   3. tests passed in that round
//   4. code quality in that round
//   5. who sent first in that round (never sending counts as last)
// Speed is deliberately last: the score already pays for it, and a fast
// answer is not a good one. Joining the room first decides nothing.
//
// A player's marks are one entry per round played:
//   { round, score, pass, quality, elapsed }  elapsed = seconds into the round
// the answer arrived, measured by the database clock, or null if never sent.

const RULES = ['round_score', 'pass_count', 'quality', 'submit_order'];

const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const sentAt = mark => (mark && mark.elapsed != null && Number.isFinite(Number(mark.elapsed))
  ? Number(mark.elapsed) : Infinity);

// [rule, difference] for one round; difference < 0 means a ranks above b.
function compareRound(a, b) {
  const checks = [
    num(b?.score) - num(a?.score),
    num(b?.pass) - num(a?.pass),
    num(b?.quality) - num(a?.quality),
    sentAt(a) === sentAt(b) ? 0 : (sentAt(a) < sentAt(b) ? -1 : 1),
  ];
  const index = checks.findIndex(diff => diff !== 0);
  return index < 0 ? null : [RULES[index], checks[index]];
}

function marksByRound(player) {
  const byRound = new Map();
  for (const mark of player.marks || []) byRound.set(Number(mark.round), mark);
  return byRound;
}

// [rule, difference] between two players; difference < 0 means a ranks first.
function decide(a, b) {
  const totalDiff = num(b.total) - num(a.total);
  if (totalDiff !== 0) return ['total', totalDiff];
  const aMarks = marksByRound(a);
  const bMarks = marksByRound(b);
  const rounds = [...new Set([...aMarks.keys(), ...bMarks.keys()])].sort((x, y) => y - x);
  for (const round of rounds) {
    const am = aMarks.get(round);
    const bm = bMarks.get(round);
    // Neither scored this round: nothing in it tells them apart.
    if (num(am?.score) === 0 && num(bm?.score) === 0) continue;
    const result = compareRound(am, bm);
    if (result) return result;
  }
  // Only two answers alike in every measure, both unsent, get here. The row
  // order keeps the result fixed; it is not a rule anyone plays to.
  return ['row_order', num(a.id) - num(b.id)];
}

const compareStanding = (a, b) => decide(a, b)[1];
const decidingRule = (a, b) => decide(a, b)[0];

// Cut `count` players at the end of a round. Returns the names that go out,
// whether they went because nobody on the line had ever scored, and the rule
// that separated the last player out from the first one safe, when it was
// anything other than the total.
function cutForRound(players, count) {
  const worstFirst = [...players].sort((a, b) => compareStanding(b, a));
  if (count <= 0 || worstFirst.length === 0) return { eliminated: [], noScore: false, tieBreak: null };
  const lastOut = worstFirst[Math.min(count, worstFirst.length) - 1];
  const firstSafe = worstFirst[count];
  if (firstSafe && num(lastOut.total) === 0 && num(firstSafe.total) === 0) {
    // Nobody on the line has done anything: they all lose, with no replay.
    return {
      eliminated: worstFirst.filter(p => num(p.total) === 0).map(p => p.name),
      noScore: true,
      tieBreak: { rule: 'no_score' },
    };
  }
  const rule = firstSafe ? decidingRule(firstSafe, lastOut) : 'total';
  return {
    eliminated: worstFirst.slice(0, count).map(p => p.name),
    noScore: false,
    tieBreak: rule === 'total' ? null : { rule, out: lastOut.name, safe: firstSafe.name },
  };
}

// The final table. Survivors first, then players by how late they went out,
// then everyone who lost for never scoring, who share the last rank.
// Each entry: { player, rank }.
function finalOrder(players) {
  const survivors = players.filter(p => !p.eliminated).sort(compareStanding);
  const cut = players.filter(p => p.eliminated && !p.noScore).sort((a, b) => (
    num(b.eliminatedRound) - num(a.eliminatedRound) || compareStanding(a, b)
  ));
  const idle = players.filter(p => p.eliminated && p.noScore).sort((a, b) => num(a.id) - num(b.id));
  const ranked = [...survivors, ...cut].map((player, index) => ({ player, rank: index + 1 }));
  const idleRank = ranked.length + 1;
  return [...ranked, ...idle.map(player => ({ player, rank: idleRank }))];
}

module.exports = { compareStanding, decidingRule, cutForRound, finalOrder };
