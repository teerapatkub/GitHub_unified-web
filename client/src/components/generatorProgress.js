// How far along a Competitive generation is, for the progress bar
// (CompetitiveGenerator.jsx, 2026-11-30).
//
// The server reports the stage each part of the work starts (competitiveAi.js):
// queued, then writing / testing for attempt 1, 2 or 3. One local-model
// attempt takes 16-57 s and nothing reports progress inside it, so within a
// stage the bar eases toward that stage's ceiling and never past it: it keeps
// moving, never claims a stage is done before the server says so, and never
// goes backwards. 100 comes only with the finished problem.

const CEILING = {
  queued: 5,
  'writing:1': 70,
  'testing:1': 88,
  'writing:2': 92,
  'testing:2': 95,
  'writing:3': 97,
  'testing:3': 98,
};

/** The highest percent the bar may reach before the next stage starts. */
export const stageCeiling = (stage, attempt = 1) => CEILING[stage === 'queued' ? 'queued' : `${stage}:${Math.min(3, Math.max(1, attempt))}`] ?? 98;

// Writing waits on the model (tens of seconds); testing runs the solution (a
// second or two). Per 250 ms tick, the share of the gap to the ceiling covered.
const RATE = { queued: 0.2, writing: 0.02, testing: 0.15 };

/** The next percent, one 250 ms tick later. Never above the ceiling, never down. */
export function nextPercent(percent, stage, attempt) {
  const ceiling = stageCeiling(stage, attempt);
  if (percent >= ceiling) return percent;
  const step = (ceiling - percent) * (RATE[stage] ?? 0.05);
  return Math.min(ceiling, percent + Math.max(step, 0.05));
}

/** Splits a text/event-stream body into the JSON of each `data:` event. */
export function parseEvents(text) {
  const events = [];
  for (const block of text.split('\n\n')) {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
    if (!data) continue;
    try { events.push(JSON.parse(data)); } catch { /* a malformed event is skipped */ }
  }
  return events;
}
