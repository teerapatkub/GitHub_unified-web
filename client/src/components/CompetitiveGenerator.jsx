import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { API_BASE } from '../config/api';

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
  const flight = useRef(false);
  const generate = async () => {
    if (flight.current) return;
    flight.current = true; setBusy(true); setError(null);
    const requested = { topic, scope };
    const body = { topics, scope };
    try {
      const response = await fetch(`${API_BASE}/api/competitive/challenges/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        const serverMessage = data?.error || data?.message;
        throw Object.assign(new Error(serverMessage || 'generate failed'), { descriptor: serverMessage ? { raw: serverMessage } : { k: 'competitiveGenerator.failed', o: { status: response.status } } });
      }
      setDraft({ ...data, ...requested });
    } catch (e) { setError(e.descriptor || { raw: e.message }); }
    finally { flight.current = false; setBusy(false); }
  };
  const cases = Array.isArray(draft?.testCases) ? draft.testCases : [];
  const otherTopic = draft && (draft.topic !== topic || draft.scope !== scope);
  return <section className="space-y-3 rounded-2xl border border-blue-100 bg-blue-50/50 p-4" aria-busy={busy}>
    <button type="button" disabled={busy || disabled} onClick={generate} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"><Sparkles size={18} />{busy ? t('competitiveGenerator.busy') : t('competitiveGenerator.generate')}</button>
    <p className="text-sm text-slate-600">{t('competitiveGenerator.intro', { topic, scope: scopeLabel(scope) })}{topics.length > 1 ? t('competitiveGenerator.introMulti') : ''}</p>
    {busy && <p role="status" className="text-sm text-slate-600">{t('competitiveGenerator.checking')}</p>}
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
