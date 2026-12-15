import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { requestJson } from '../config/api-client.js';

export default function CompetitiveLessonTopics({ selected, onChange, disabled = false }) {
  const { t } = useTranslation();
  const [topics, setTopics] = useState([]);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    requestJson('/api/competitive/challenges/topics').then(data => {
      if (cancelled) return;
      setTopics(data);
      onChange(current => data.find(topic => topic.moduleId === current?.moduleId) || data[0] || null);
      if (!data.length) setError(t('competitiveArena.lessonTopics.empty'));
    }).catch(() => {
      if (!cancelled) setError(t('competitiveArena.lessonTopics.loadFailed'));
    });
    return () => { cancelled = true; };
  }, [reload, onChange, t]);

  return <section className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-sm font-bold text-blue-600">{t('competitiveArena.lessonTopics.label')}</h2>
        <p className="mt-1 text-xs text-slate-600">{t('competitiveArena.lessonTopics.hintAdmin')}</p>
      </div>
      <span className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-blue-600">{selected?.title}</span>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error} <button type="button" disabled={disabled} onClick={() => { setError(''); setReload(value => value + 1); }} className="underline">{t('competitiveArena.lessonTopics.retry')}</button></p>}
    {!error && !topics.length && <p role="status">{t('competitiveArena.lessonTopics.loading')}</p>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {topics.map(topic => <button key={topic.moduleId} type="button" disabled={disabled}
        aria-pressed={selected?.moduleId === topic.moduleId} onClick={() => onChange(topic)}
        className={`rounded-xl border px-3 py-2 text-left text-xs font-bold leading-relaxed disabled:opacity-50 ${selected?.moduleId === topic.moduleId ? 'border-blue-500 bg-blue-600 text-white' : 'border-blue-100 bg-white text-slate-600 hover:border-blue-300'}`}>
        {t('competitiveArena.lessonTopics.chapter', { n: topic.number, title: topic.title })}
      </button>)}
    </div>
    {selected?.guide && <p className="mt-3 rounded-xl bg-white/80 px-3 py-2 text-xs leading-relaxed text-slate-600">{selected.guide}</p>}
  </section>;
}
