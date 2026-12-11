// The picture mini game (docs/superpowers/specs/2026-12-10-picture-minigame-design.md):
// the player writes color(x, y) and the squares it paints must match a target
// picture. This is Pixelthon (docs/superpowers/specs/2026-12-11-mini-game-hub-design.md):
// /mini-game/picture/levels lists the 24 puzzles, /mini-game/picture/online the
// picture creations; /mini-game/play/:puzzleId plays one of
// the 24 practice puzzles and /mini-game/creations/:creationId one of the
// picture creations (docs/superpowers/specs/2026-12-11-picture-creations-design.md):
// four sizes, 16 colours, and 32x32 pictures that pass when close enough.
//
// "Try it" runs the code in the browser (Pyodide) to paint a preview at once.
// Only "Submit" counts: the server grades the code, counts its tokens for the
// stars and pays the first clear (server/pictureRoutes.js,
// server/pictureCreationRoutes.js).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import Editor from '@monaco-editor/react';
import { ArrowLeft, ArrowRight, Eye, Plus, EyeOff, Lightbulb, Play, RotateCcw, Send, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE } from '../config/api.js';
import { EDITOR_FONT_FAMILY } from '../utils/editorFont.js';
import { pickLocalized } from '../utils/problemText.js';
import friendlyPyError from '../utils/friendlyPyError';
import usePyodide from '../hooks/usePyodide';
import SkeletonLoading from '../components/ui/Skeleton.jsx';
import PictureView from '../components/picture/PictureView.jsx';
import PictureGuide from '../components/picture/PictureGuide.jsx';
import {
  COLORS, COLOR_HEX, CREATION_COLORS, PREVIEW_SECONDS, buildPreviewProgram, colorsFromGrid, compareCells, firstError, firstUnknown, parsePreviewOutput, previewVerdict,
} from '../components/picture/pictureGrid.js';

// Where each kind of picture comes from. Everything on the play page that
// differs between the 24 practice puzzles and the picture creations is here.
const SOURCES = {
  puzzle: {
    kind: 'puzzle',
    api: '/api/picture-puzzles',
    key: 'puzzle',
    listKey: 'puzzles',
    playPath: (id) => `/mini-game/play/${id}`,
    backPath: '/mini-game/picture/levels',
    backKey: 'miniGameHub.pixelthon.levels',
    colors: COLORS,
    codeKey: (id) => `picture-puzzle-code:${id}`,
  },
  creation: {
    kind: 'creation',
    api: '/api/picture-creations',
    key: 'creation',
    listKey: 'creations',
    playPath: (id) => `/mini-game/creations/${id}`,
    backPath: '/mini-game/picture/online',
    backKey: 'miniGameHub.pixelthon.online',
    colors: CREATION_COLORS,
    codeKey: (id) => `picture-creation-code:${id}`,
  },
};
const CREATION_SIZES = [8, 10, 16, 32];

// A creation is square and says so once; the play page reads width and height.
// Back to the Pixelthon home, above the levels and the online list.
function BackToGame() {
  const { t } = useTranslation();
  return (
    <Link to="/mini-game/picture" className="on-art inline-flex items-center gap-1 text-sm font-semibold text-pysim-primary hover:underline">
      <ArrowLeft size={16} aria-hidden="true" /> {t('miniGameHub.pixelthon.name')}
    </Link>
  );
}

const withDimensions = (p) => (p && p.size ? { ...p, width: p.size, height: p.size } : p);

function Stars({ n, size = 16 }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={t('picture.starsAria', { n })}>
      {[1, 2, 3].map((i) => (
        <Star key={i} size={size} className={i <= n ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} aria-hidden="true" />
      ))}
    </span>
  );
}

// `back` replaces "try again" when retrying cannot help: the puzzle is not
// there, so the same request will fail the same way
// (docs/bug-reports/2026-12-11-pentest.md, finding 8).
function LoadState({ error, onRetry, back = null }) {
  const { t } = useTranslation();
  if (!error) return <SkeletonLoading variant="cards" label={t('picture.loading')} className="mx-auto max-w-6xl p-6" />;
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <p className="font-bold text-slate-900">{t('picture.loadFailed')}</p>
      <p className="mt-2 text-sm text-slate-600">{error}</p>
      {back ? (
        <Link to={back.path} className="mt-4 inline-block rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">
          {back.label}
        </Link>
      ) : (
        <button type="button" onClick={onRetry} className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">
          {t('picture.retry')}
        </button>
      )}
    </div>
  );
}

function PuzzleList() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [puzzles, setPuzzles] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    axios.get(`${API_BASE}/api/picture-puzzles`)
      .then(({ data }) => { if (live) setPuzzles(data.puzzles || []); })
      .catch((err) => { if (live) setError(err?.response?.data?.error || t('picture.loadFailed')); });
    return () => { live = false; };
  }, [attempt, t]);
  const retry = () => { setError(''); setAttempt((n) => n + 1); };

  if (!puzzles) return <LoadState error={error} onRetry={retry} />;
  const done = puzzles.filter((p) => p.cleared).length;
  const stars = puzzles.reduce((sum, p) => sum + p.stars, 0);
  const nextId = puzzles.find((p) => !p.cleared)?.id;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <BackToGame />
      <header className="mb-6 mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="on-art">
          <h1 className="text-2xl font-bold tracking-tight text-pysim-primary">{t('miniGameHub.pixelthon.levels')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-pysim-on-surface-variant">{t('picture.listIntro')}</p>
        </div>
        <div className="on-art flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-pysim-on-surface-variant">
            {t('picture.progress', { done, total: puzzles.length, stars })}
          </p>
          <PictureGuide />
        </div>
      </header>
      {/* A level select: one numbered box per puzzle, stars underneath. The
          name and picture wait on the puzzle's own page; hovering shows the name. */}
      <ol className="grid grid-cols-4 gap-3 sm:grid-cols-6 sm:gap-4">
        {puzzles.map((p, index) => {
          const title = pickLocalized(lang, p.title_en, p.title_th);
          const isNext = p.id === nextId;
          const status = p.cleared
            ? `${t('picture.cleared')}, ${t('picture.starsAria', { n: p.stars })}`
            : (isNext ? t('picture.upNext') : '');
          const tone = p.cleared
            ? 'border-pysim-primary bg-pysim-primary text-white shadow-[0_4px_0_rgb(0_0_0/0.18)]'
            : isNext
              ? 'border-pysim-primary bg-white text-pysim-primary ring-4 ring-pysim-primary/25 shadow-[0_4px_0_rgb(0_0_0/0.10)]'
              : 'border-slate-200 bg-white text-slate-700 shadow-[0_4px_0_rgb(0_0_0/0.08)]';
          return (
            <li key={p.id}>
              <Link
                to={`/mini-game/play/${p.id}`}
                title={title}
                aria-label={[`${index + 1}. ${title}`, status].filter(Boolean).join(' · ')}
                className={`relative flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border-2 transition hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pysim-primary ${tone}`}
              >
                {isNext ? (
                  <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-pysim-primary px-2 py-0.5 text-xs font-bold leading-none text-white" aria-hidden="true">
                    {t('picture.upNext')}
                  </span>
                ) : null}
                <span className="text-2xl font-extrabold tabular-nums leading-none sm:text-3xl" aria-hidden="true">{index + 1}</span>
                <span className="inline-flex gap-px" aria-hidden="true">
                  {[1, 2, 3].map((i) => (
                    <Star
                      key={i}
                      size={13}
                      className={i <= p.stars
                        ? 'fill-amber-300 text-amber-400'
                        : (p.cleared ? 'text-white/45' : 'text-slate-300')}
                    />
                  ))}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Pixelthon online: the pictures people made, and the way to make one.
function OnlineList() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <BackToGame />
      <header className="mb-2 mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="on-art">
          <h1 id="picture-creations-title" className="text-2xl font-bold tracking-tight text-pysim-primary">{t('miniGameHub.pixelthon.online')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-pysim-on-surface-variant">{t('picture.creations.intro')}</p>
        </div>
        <Link
          to="/mini-game/picture/create"
          className="inline-flex items-center gap-1.5 rounded-full bg-pysim-primary px-4 py-2 text-sm font-bold text-white shadow-[0_3px_0_rgb(0_0_0/0.18)] transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pysim-primary"
        >
          <Plus size={16} aria-hidden="true" /> {t('miniGameHub.pixelthon.create')}
        </Link>
      </header>
      <CreationList />
    </div>
  );
}

// The picture creations: one card per picture, filtered by size on the page
// (the list is short).
function CreationList() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [creations, setCreations] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [size, setSize] = useState(null);

  useEffect(() => {
    let live = true;
    axios.get(`${API_BASE}/api/picture-creations`)
      .then(({ data }) => { if (live) setCreations(data.creations || []); })
      .catch((err) => { if (live) setError(err?.response?.data?.error || t('picture.loadFailed')); });
    return () => { live = false; };
  }, [attempt, t]);
  const retry = () => { setError(''); setAttempt((n) => n + 1); };

  const shown = (creations || []).filter((c) => size === null || c.size === size);
  const filters = [null, ...CREATION_SIZES];

  return (
    <section aria-labelledby="picture-creations-title">
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('picture.creations.size')}>
        {filters.map((n) => (
          <button
            key={n ?? 'all'}
            type="button"
            onClick={() => setSize(n)}
            aria-pressed={size === n}
            className={`min-h-11 rounded-full border px-4 py-1 text-sm font-semibold transition ${size === n
              ? 'border-pysim-primary bg-pysim-primary text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:border-pysim-primary/60'}`}
          >
            {n === null ? t('picture.creations.all') : `${n}×${n}`}
          </button>
        ))}
      </div>
      {!creations ? (
        <div className="mt-4"><LoadState error={error} onRetry={retry} /></div>
      ) : shown.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">{t('picture.creations.empty')}</p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {shown.map((c) => {
            const title = pickLocalized(lang, c.title_en, c.title_th);
            const rule = c.match_rule === 'approx' ? t('picture.creations.approx', { n: c.pass_percent }) : t('picture.creations.exact');
            return (
              <li key={c.id}>
                <Link
                  to={SOURCES.creation.playPath(c.id)}
                  className="flex h-full flex-col gap-2 rounded-2xl border-2 border-slate-200 bg-white p-2.5 shadow-[0_4px_0_rgb(0_0_0/0.08)] transition hover:-translate-y-0.5 hover:border-pysim-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pysim-primary"
                >
                  <PictureView colors={colorsFromGrid(c.grid)} width={c.size} height={c.size} label={title} />
                  <span className="text-sm font-bold leading-snug text-slate-900">{title}</span>
                  {c.mine || c.creator_name ? (
                    <span className="-mt-1.5 truncate text-xs text-slate-500">
                      {c.mine ? t('picture.creations.mine') : t('picture.creations.by', { name: c.creator_name })}
                    </span>
                  ) : null}
                  <span className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{c.size}×{c.size}</span>
                    <span className={`rounded px-1.5 py-0.5 ${c.match_rule === 'approx' ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-sky-900'}`}>{rule}</span>
                  </span>
                  <span className="mt-auto flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold">
                    <span className="text-amber-800">{t('picture.creations.reward', { coins: c.coin_reward })}</span>
                    {c.cleared ? <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-900">{t('picture.cleared')}</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PuzzlePlay({ puzzleId, source, user, onUserRefresh }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const navigate = useNavigate();
  const { status: pyStatus, runCode } = usePyodide();
  const [puzzle, setPuzzle] = useState(null);
  const [nextId, setNextId] = useState(null);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [showHint, setShowHint] = useState(false);
  // The picture the player's code painted, from a try-run or from the server.
  const [painted, setPainted] = useState(null);
  const [note, setNote] = useState(null); // { tone: 'info' | 'error' | 'ok', text }
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [hideState, setHideState] = useState('idle'); // idle | confirm | busy | error
  // Big pictures tint the squares that differ; this turns the tint off to see
  // the picture itself.
  const [showWrong, setShowWrong] = useState(true);

  const [attempt, setAttempt] = useState(0);
  const [missing, setMissing] = useState(false);

  // The page is keyed by puzzleId, so a new puzzle starts from fresh state.
  useEffect(() => {
    let live = true;
    Promise.all([
      axios.get(`${API_BASE}${source.api}/${puzzleId}`),
      axios.get(`${API_BASE}${source.api}`).catch(() => null),
    ]).then(([{ data }, list]) => {
      if (!live) return;
      const p = withDimensions(data[source.key]);
      setPuzzle(p);
      setCode(localStorage.getItem(source.codeKey(p.id)) || p.starter_code);
      const ids = (list?.data?.[source.listKey] || []).map((x) => x.id);
      setNextId(ids[ids.indexOf(p.id) + 1] ?? null);
    }).catch((err) => {
      if (!live) return;
      // 404 is "no such puzzle", 400 an id that cannot be one (/play/abc).
      setMissing([400, 404].includes(err?.response?.status));
      setError(err?.response?.data?.error || t('picture.loadFailed'));
    });
    return () => { live = false; };
  }, [puzzleId, source, attempt, t]);
  const retry = () => { setError(''); setMissing(false); setAttempt((n) => n + 1); };

  const target = useMemo(() => (puzzle ? colorsFromGrid(puzzle.grid) : []), [puzzle]);
  // The 24 practice puzzles show all eight colours, as before; a creation shows
  // only the colours its picture uses, out of sixteen.
  const palette = useMemo(
    () => (source.kind === 'creation' ? source.colors.filter((c) => target.includes(c)) : source.colors),
    [source, target],
  );

  const changeCode = (value) => {
    const next = value || '';
    setCode(next);
    setResult(null);
    if (puzzle) localStorage.setItem(source.codeKey(puzzle.id), next);
  };

  const tryRun = async () => {
    if (!puzzle) return;
    let stdout = '';
    let stderr = '';
    const run = await runCode(buildPreviewProgram(code, puzzle.width, puzzle.height), [], {
      onStdout: (text) => { stdout += text; },
      onStderr: (text) => { stderr += text; },
    });
    const parsed = parsePreviewOutput(stdout, source.colors);
    // A loop that never ends: stopped by the preview's own clock, or by the
    // page-wide watchdog when the loop was outside color().
    if (parsed?.timeout || run?.interrupted || run?.error === 'Timeout') {
      setPainted(null);
      setNote({ tone: 'error', text: t('picture.timedOut', { seconds: PREVIEW_SECONDS }) });
      return;
    }
    if (!parsed) {
      setPainted(null);
      const reason = stderr || run?.error || '';
      setNote({ tone: 'error', text: reason ? friendlyPyError(reason, lang).message : t('picture.runFailed') });
      return;
    }
    if (parsed.missing) {
      setPainted(null);
      setNote({ tone: 'error', text: t('picture.missingColor') });
      return;
    }
    const colors = parsed.cells.map((c) => c.color);
    const { matched, total, wrong } = compareCells(parsed.cells, target);
    setPainted({ colors, wrong });
    const verdict = previewVerdict({
      matched, total, rule: puzzle.match_rule, passPercent: puzzle.pass_percent,
      raised: firstError(parsed.cells, puzzle.width),
      unknown: firstUnknown(parsed.cells, puzzle.width),
    });
    const problemText = (p) => (p.kind === 'cellError'
      ? t('picture.cellError', { ...p, error: friendlyPyError(p.error, lang).message })
      : t('picture.unknownColor', p));
    if (verdict.kind === 'match') setNote({ tone: 'ok', text: t('picture.previewMatch') });
    else if (verdict.kind === 'percent') {
      const parts = [t('picture.percentMatch', { percent: verdict.percent, need: puzzle.pass_percent })];
      parts.push(verdict.enough ? t('picture.closeEnough') : t('picture.wrongTint'));
      if (verdict.problem) parts.push(problemText(verdict.problem));
      setNote({ tone: verdict.enough ? 'ok' : 'info', text: parts.join(' · ') });
    } else if (verdict.kind === 'count') {
      setNote({ tone: 'info', text: `${t('picture.matchCount', { matched, total })} · ${puzzle.width > 10 ? t('picture.wrongTint') : t('picture.wrongMarker')}` });
    } else setNote({ tone: 'error', text: problemText(verdict) });
  };

  const submit = async () => {
    if (!puzzle || submitting) return;
    setSubmitting(true);
    setResult(null);
    try {
      const { data } = await axios.post(`${API_BASE}${source.api}/${puzzle.id}/submit`, { code });
      const colors = (data.cells || []).map((c) => c.color);
      const wrong = (data.cells || []).flatMap((c, i) => (c.ok ? [] : [i]));
      setPainted({ colors, wrong });
      if (!data.matched) {
        setNote({ tone: 'error', text: [data.message, data.hint].filter(Boolean).join(' ') });
        return;
      }
      setNote(null);
      setResult(data);
      setPuzzle((p) => (source.kind === 'creation'
        ? { ...p, cleared: true }
        : { ...p, cleared: true, stars: Math.max(p.stars, data.best?.stars || data.stars) }));
      if (data.firstClear) onUserRefresh?.();
    } catch (err) {
      const status = err?.response?.status;
      setNote({ tone: 'error', text: status === 401 ? t('picture.signInToSubmit') : (err?.response?.data?.error || t('picture.submitFailed')) });
    } finally {
      setSubmitting(false);
    }
  };

  const hidePicture = async () => {
    setHideState('busy');
    try {
      await axios.post(`${API_BASE}${source.api}/${puzzle.id}/hide`);
      navigate(source.backPath);
    } catch {
      setHideState('error');
    }
  };

  const resetCode = () => {
    if (!puzzle || !window.confirm(t('picture.resetConfirm'))) return;
    localStorage.removeItem(source.codeKey(puzzle.id));
    setCode(puzzle.starter_code);
    setPainted(null);
    setNote(null);
    setResult(null);
  };

  if (!puzzle) {
    const back = missing ? { path: source.backPath, label: t(source.backKey) } : null;
    return <LoadState error={error} onRetry={retry} back={back} />;
  }

  const title = pickLocalized(lang, puzzle.title_en, puzzle.title_th);
  const hint = pickLocalized(lang, puzzle.hint_en, puzzle.hint_th);
  const running = pyStatus === 'running' || pyStatus === 'loading';
  const noteTone = {
    ok: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    error: 'border-red-200 bg-red-50 text-red-800',
    info: 'border-slate-200 bg-slate-50 text-slate-700',
  };

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row">
      <section className="flex min-w-0 flex-col gap-4 lg:w-[44%]">
        <div className="on-art on-art-block">
          <Link to={source.backPath} className="on-art inline-flex items-center gap-1 text-sm font-semibold text-pysim-primary hover:underline">
            <ArrowLeft size={16} aria-hidden="true" /> {t(source.backKey)}
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
            {puzzle.cleared && source.kind === 'creation'
              ? <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">{t('picture.cleared')}</span>
              : null}
            {puzzle.cleared && source.kind !== 'creation' ? <Stars n={puzzle.stars} /> : null}
          </div>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            {source.kind === 'creation'
              ? `${puzzle.size}×${puzzle.size} · ${puzzle.match_rule === 'approx' ? t('picture.creations.approx', { n: puzzle.pass_percent }) : t('picture.creations.exact')}`
              : `${t('picture.chapter', { n: puzzle.chapter })} · ${t(`picture.difficulty.${puzzle.difficulty}`)}`}
            {' · '}{source.kind === 'creation'
              ? t('picture.creations.reward', { coins: puzzle.coin_reward })
              : t('picture.reward', { xp: puzzle.xp_reward, coins: puzzle.coin_reward })}
          </p>
          {source.kind === 'creation' && (puzzle.mine || puzzle.creator_name) ? (
            <p className="mt-1 text-xs text-slate-500">
              {puzzle.mine ? t('picture.creations.mine') : t('picture.creations.by', { name: puzzle.creator_name })}
            </p>
          ) : null}
          <p className="mt-3 text-sm leading-relaxed text-slate-700">{pickLocalized(lang, puzzle.desc_en, puzzle.desc_th)}</p>
          {source.kind === 'creation' && puzzle.mine ? (
            <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">{t('picture.creations.ownNote')}</p>
          ) : null}
          {source.kind === 'creation' && user?.role === 'admin' ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {hideState === 'confirm' || hideState === 'busy' ? (
                <>
                  <span className="font-semibold text-rose-800">{t('picture.creations.hideConfirm')}</span>
                  <button type="button" onClick={hidePicture} disabled={hideState === 'busy'} className="rounded-md bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-700 disabled:opacity-60">
                    {t('picture.creations.hideYes')}
                  </button>
                  <button type="button" onClick={() => setHideState('idle')} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700">
                    {t('picture.create.cancel')}
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setHideState('confirm')} className="rounded-md border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50">
                  {t('picture.creations.hide')}
                </button>
              )}
              {hideState === 'error' ? <span className="text-rose-700">{t('picture.creations.hideFailed')}</span> : null}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <figure className="min-w-0">
            <figcaption className="on-art mb-1 w-fit text-xs font-bold uppercase tracking-wide text-slate-500">{t('picture.target')}</figcaption>
            <PictureView colors={target} width={puzzle.width} height={puzzle.height} label={`${t('picture.target')}: ${title}`} />
          </figure>
          <figure className="min-w-0">
            <figcaption className="on-art mb-1 w-fit text-xs font-bold uppercase tracking-wide text-slate-500">{t('picture.yours')}</figcaption>
            {painted ? (
              <PictureView colors={painted.colors} width={puzzle.width} height={puzzle.height} wrong={painted.wrong} showWrong={showWrong} label={t('picture.yours')} />
            ) : (
              <div
                className="flex items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-xs text-slate-500"
                style={{ aspectRatio: `${puzzle.width} / ${puzzle.height}` }}
              >
                {t('picture.notRunYet')}
              </div>
            )}
          </figure>
        </div>
        {painted && puzzle.width > 10 ? (
          <button
            type="button"
            onClick={() => setShowWrong((v) => !v)}
            aria-pressed={showWrong}
            className="on-art inline-flex items-center gap-1.5 self-start text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            {showWrong ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
            {t('picture.showDifferences')}
          </button>
        ) : null}

        {note ? (
          <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${noteTone[note.tone]}`}>{note.text}</p>
        ) : null}

        {result ? (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-bold text-emerald-900">{t('picture.solvedTitle')}</p>
              {source.kind === 'creation' ? null : <Stars n={result.stars} size={22} />}
            </div>
            {puzzle.match_rule === 'approx' ? (
              <p className="mt-1 text-sm font-semibold text-emerald-900">{t('picture.percentMatch', { percent: result.percent, need: result.pass_percent })}</p>
            ) : null}
            {source.kind === 'creation' ? (
              <p className="mt-2 text-sm font-semibold text-emerald-900">
                {result.own
                  ? t('picture.creations.ownResult')
                  : result.firstClear
                    ? t('picture.creations.firstClearReward', { coins: result.currency_reward })
                    : t('picture.creations.replayNote')}
              </p>
            ) : (
              <>
                <p className="mt-1 text-sm text-emerald-900">
                  {t('picture.tokens', { tokens: result.tokens, par: result.par })}
                </p>
                <p className="mt-1 text-xs text-emerald-800">{t('picture.tokenHelp')}</p>
                <p className="mt-2 text-sm font-semibold text-emerald-900">
                  {result.firstClear
                    ? t('picture.firstClearReward', { xp: result.xp_reward, coins: result.currency_reward })
                    : `${t('picture.replayNote')} ${t('picture.bestStars', { n: result.best?.stars ?? result.stars })}`}
                </p>
              </>
            )}
            {nextId ? (
              <button
                type="button"
                onClick={() => navigate(source.playPath(nextId))}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
              >
                {t('picture.nextPuzzle')} <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="on-art text-xs font-bold text-slate-500">{t('picture.palette')}</p>
            <PictureGuide />
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {palette.map((c) => (
              <li key={c} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs">
                <span className="h-3.5 w-3.5 rounded-sm border border-slate-300" style={{ backgroundColor: COLOR_HEX[c] }} aria-hidden="true" />
                <code className="font-mono font-semibold text-slate-800">"{c}"</code>
                {lang !== 'en' ? <span className="text-slate-500">{t(`picture.colorName.${c}`)}</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">{t('picture.axes')}</p>
        </div>

        {hint ? (
          <div>
            <button
              type="button"
              onClick={() => setShowHint((v) => !v)}
              aria-expanded={showHint}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-700 hover:underline"
            >
              <Lightbulb size={16} aria-hidden="true" /> {showHint ? t('picture.hideHint') : t('picture.showHint')}
            </button>
            {showHint ? <p className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{hint}</p> : null}
          </div>
        ) : null}
      </section>

      <section className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="on-art flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-700">{t('picture.editorLabel')}</h2>
          <button type="button" onClick={resetCode} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <RotateCcw size={14} aria-hidden="true" /> {t('picture.reset')}
          </button>
        </div>
        <div className="h-[340px] overflow-hidden rounded-xl border border-slate-200 bg-white lg:h-[460px]">
          <Editor
            height="100%"
            defaultLanguage="python"
            theme="light"
            value={code}
            onChange={changeCode}
            options={{
              fontSize: 15,
              fontFamily: EDITOR_FONT_FAMILY,
              minimap: { enabled: false },
              padding: { top: 12 },
              scrollBeyondLastLine: false,
              lineNumbersMinChars: 3,
              tabSize: 4,
              wordWrap: 'on',
              automaticLayout: true,
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={tryRun}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            <Play size={16} aria-hidden="true" />
            {pyStatus === 'loading' ? t('picture.pyLoading') : running ? t('picture.running') : t('picture.run')}
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={submitting || !user || user.isGuest}
            title={!user || user.isGuest ? t('picture.signInToSubmit') : undefined}
            className="inline-flex items-center gap-1.5 rounded-xl bg-pysim-primary px-4 py-2.5 text-sm font-bold text-white hover:bg-pysim-primary/90 disabled:opacity-60"
          >
            <Send size={16} aria-hidden="true" />
            {submitting ? t('picture.submitting') : t('picture.submit')}
          </button>
        </div>
        {!user || user.isGuest ? <p className="text-xs text-slate-500">{t('picture.signInToSubmit')}</p> : null}
      </section>
    </div>
  );
}

export default function PicturePuzzlePage({ user, onUserRefresh, kind = 'puzzle', view = 'levels' }) {
  const { puzzleId, creationId } = useParams();
  const id = kind === 'creation' ? creationId : puzzleId;
  return id
    ? <PuzzlePlay key={`${kind}:${id}`} puzzleId={id} source={SOURCES[kind]} user={user} onUserRefresh={onUserRefresh} />
    : (view === 'online' ? <OnlineList /> : <PuzzleList />);
}
