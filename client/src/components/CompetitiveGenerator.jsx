import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Sparkles } from 'lucide-react';
import { API_BASE } from '../config/api';
import { nextPercent, parseEvents } from './generatorProgress';

const scopeKey = (scope) => (scope === 'weekly' ? 'weekly' : scope === 'daily' ? 'daily' : 'community');

// The draft keeps the topic and scope it was generated for. Generating on the
// local model can take minutes, and a poster who switched topic meanwhile used
// to find the "use this problem" button locked with no way forward (fix list
// item 6). The topic only steers generation - it is not posted - so the draft
// stays usable and simply says which topic it was made from.
//
// topics: one or more lesson topics (fix list item 5); with several the
// problem uses all of them. Shown and compared as "List + Loop".
export default function CompetitiveGenerator({ topics = ['Python'], scope = 'community', onApply, disabled = false }) {
  const { t } = useTranslation();
  const scopeLabel = (value) => t(`competitiveGenerator.scope.${scopeKey(value)}`);
  const topic = topics.join(' + ');
  const [busy, setBusy] = useState(false);
  // { raw } is a message from the server, { k, o } is one of ours; both are drawn at render.
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(null);
  // The progress bar (2026-11-30): the stage the server last reported and the
  // percent drawn for it (generatorProgress.js). `waitUntil` is set while the
  // 60-second gap between generations counts down; the bar then shows that
  // wait and the generation starts by itself when it is over.
  const [progress, setProgress] = useState(null); // { stage, attempt, percent, waitUntil, waitMs }
  const [now, setNow] = useState(() => Date.now());
  const flight = useRef(false);
  const retryTimer = useRef(null);
  useEffect(() => () => clearTimeout(retryTimer.current), []);
  useEffect(() => {
    if (!progress) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      setProgress((p) => (p && !p.waitUntil ? { ...p, percent: nextPercent(p.percent, p.stage, p.attempt) } : p));
    }, 250);
    return () => clearInterval(timer);
  }, [progress === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const generate = async () => {
    if (flight.current) return;
    clearTimeout(retryTimer.current);
    flight.current = true; setBusy(true); setError(null);
    setProgress({ stage: 'queued', attempt: 1, percent: 0 });
    const requested = { topic, scope };
    const body = { topics, scope };
    let waitMs = 0;
    try {
      const response = await fetch(`${API_BASE}/api/competitive/challenges/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body),
      });
      if (response.status === 429) {
        const data = await response.json().catch(() => null);
        waitMs = Math.max(1000, Number(data?.retryAfterMs) || 5000);
        return;
      }
      const isStream = (response.headers.get('content-type') || '').includes('text/event-stream') && response.body;
      let data = null;
      let streamError = null;
      if (response.ok && isStream) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const cut = buffer.lastIndexOf('\n\n');
          if (cut < 0) continue;
          for (const event of parseEvents(buffer.slice(0, cut + 2))) {
            if (event.stage) setProgress((p) => ({ stage: event.stage, attempt: event.attempt || 1, percent: p?.percent || 0 }));
            if (event.done) data = event.draft;
            if (event.error) streamError = event.error;
          }
          buffer = buffer.slice(cut + 2);
        }
      } else {
        data = await response.json().catch(() => null);
      }
      if (!response.ok || streamError || !data || data.error) {
        const serverMessage = streamError || data?.error || data?.message;
        throw Object.assign(new Error(serverMessage || 'generate failed'), { descriptor: serverMessage ? { raw: serverMessage } : { k: 'competitiveGenerator.failed', o: { status: response.status } } });
      }
      setProgress((p) => (p ? { ...p, percent: 100 } : p));
      setDraft({ ...data, ...requested });
    } catch (e) { setError(e.descriptor || { raw: e.message }); }
    finally {
      flight.current = false;
      if (waitMs) {
        // Too soon after the last one: count the wait down, then start.
        setProgress({ stage: 'waiting', attempt: 1, percent: 0, waitUntil: Date.now() + waitMs, waitMs });
        retryTimer.current = setTimeout(generate, waitMs);
      } else {
        setBusy(false);
        setProgress(null);
      }
    }
  };
  const waitLeftMs = progress?.waitUntil ? Math.max(0, progress.waitUntil - now) : 0;
  const shownPercent = progress?.waitUntil
    ? Math.round(100 * (1 - waitLeftMs / progress.waitMs))
    : Math.round(progress?.percent || 0);
  const stageText = !progress ? ''
    : progress.waitUntil ? t('competitiveGenerator.stage.waiting', { s: Math.ceil(waitLeftMs / 1000) })
    : progress.stage === 'writing' && progress.attempt > 1 ? t('competitiveGenerator.stage.rewriting', { n: progress.attempt })
    : t(`competitiveGenerator.stage.${progress.stage}`);
  const cases = Array.isArray(draft?.testCases) ? draft.testCases : [];
  const otherTopic = draft && (draft.topic !== topic || draft.scope !== scope);
  return <section className="space-y-3 rounded-2xl border border-blue-100 bg-blue-50/50 p-4" aria-busy={busy}>
    <button type="button" disabled={busy || disabled} onClick={generate} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"><Sparkles size={18} />{busy ? t('competitiveGenerator.busy') : t('competitiveGenerator.generate')}</button>
    <p className="text-sm text-slate-600">{t('competitiveGenerator.intro', { topic, scope: scopeLabel(scope) })}{topics.length > 1 ? t('competitiveGenerator.introMulti') : ''}</p>
    {busy && progress && <div role="status" aria-live="polite" className="space-y-2 rounded-xl border border-blue-100 bg-white p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-700">
          <Loader2 size={16} className="shrink-0 animate-spin text-blue-600" aria-hidden="true" />
          <span className="truncate">{stageText}</span>
        </span>
        <span className="shrink-0 font-mono text-sm font-bold tabular-nums text-blue-700">{shownPercent}%</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-blue-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shownPercent} aria-label={stageText}>
        <div className="relative h-full overflow-hidden rounded-full bg-blue-600 transition-[width] duration-300 ease-out" style={{ width: `${shownPercent}%` }}>
          <div className="absolute inset-0 animate-pulse bg-white/25" />
        </div>
      </div>
      <p className="text-xs text-slate-500">{t('competitiveGenerator.checking')}</p>
    </div>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error.raw ?? t(error.k, error.o)}</p>}
    {draft && <div className="space-y-3 rounded-xl bg-white p-4">
      <p className="text-xs font-bold text-blue-700">{t('competitiveGenerator.from', { topic: draft.topic, scope: scopeLabel(draft.scope) })}</p>
      <h3 className="break-words font-bold">{draft.title}</h3>
      <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{draft.description}</p>
      {cases.length > 0 && <div className="space-y-2">
        <p className="text-sm font-bold text-slate-700">{t('competitiveGenerator.cases', { n: cases.length })}</p>
        <ol className="grid gap-2 sm:grid-cols-2">
          {cases.map((testCase, index) => <li key={index} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
            <p className="font-bold text-slate-500">{t('competitiveGenerator.caseN', { n: index + 1 })}</p>
            <p className="text-slate-500">{t('competitiveGenerator.input')}</p>
            <pre className="whitespace-pre-wrap break-words font-mono text-slate-800">{testCase.input || t('competitiveGenerator.none')}</pre>
            <p className="text-slate-500">{t('competitiveGenerator.output')}</p>
            <pre className="whitespace-pre-wrap break-words font-mono text-slate-800">{testCase.expected}</pre>
          </li>)}
        </ol>
      </div>}
      <p className="text-sm text-emerald-700">{t('competitiveGenerator.verified', { n: draft.verifiedCases })}</p>
      {otherTopic && <p className="text-sm text-amber-800">{t('competitiveGenerator.otherTopic', { topic: draft.topic })}</p>}
      <button type="button" disabled={disabled || busy} onClick={() => { onApply(draft); setDraft(null); }} className="rounded-xl border border-blue-300 px-4 py-2 text-sm font-bold text-blue-700 disabled:opacity-50">{t('competitiveGenerator.apply')}</button>
    </div>}
  </section>;
}
