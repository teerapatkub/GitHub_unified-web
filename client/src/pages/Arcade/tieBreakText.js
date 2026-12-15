// One line saying how the elimination line was decided when the totals were
// level (server/arcade/standings.js). Empty when the total alone decided it.
export function tieBreakText(tieBreak, t) {
  if (!tieBreak?.rule) return '';
  if (tieBreak.rule === 'no_score') return t('tieBreakNoScore');
  return t('tieBreakDecided', {
    out: tieBreak.out, safe: tieBreak.safe, rule: t(`tieBreakRule_${tieBreak.rule}`),
  });
}
