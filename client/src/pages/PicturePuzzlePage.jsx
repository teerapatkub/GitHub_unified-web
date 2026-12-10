// The picture mini game (docs/superpowers/specs/2026-12-10-picture-minigame-design.md):
// the player writes color(x, y) and the squares it paints must match a target
// picture. /mini-game lists the puzzles; /mini-game/play/:puzzleId plays one.
//
// "Try it" runs the code in the browser (Pyodide) to paint a preview at once.
// Only "Submit" counts: the server grades the code, counts its tokens for the
// stars and pays the first clear (server/pictureRoutes.js).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import Editor from '@monaco-editor/react';
import { ArrowLeft, ArrowRight, Lightbulb, Play, RotateCcw, Send, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE } from '../config/api.js';
import { EDITOR_FONT_FAMILY } from '../utils/editorFont.js';
import { pickLocalized } from '../utils/problemText.js';
import friendlyPyError from '../utils/friendlyPyError';
import usePyodide from '../hooks/usePyodide';
import SkeletonLoading from '../components/ui/Skeleton.jsx';
import PixelGrid from '../components/picture/PixelGrid.jsx';
import PictureGuide from '../components/picture/PictureGuide.jsx';
import {
  COLORS, COLOR_HEX, PREVIEW_SECONDS, buildPreviewProgram, colorsFromGrid, compareCells, firstError, firstUnknown, parsePreviewOutput,
} from '../components/picture/pictureGrid.js';

const codeKey = (id) => `picture-puzzle-code:${id}`;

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

function LoadState({ error, onRetry }) {
  const { t } = useTranslation();
  if (!error) return <SkeletonLoading variant="cards" label={t('picture.loading')} className="mx-auto max-w-6xl p-6" />;
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <p className="font-bold text-slate-900">{t('picture.loadFailed')}</p>
      <p className="mt-2 text-sm text-slate-600">{error}</p>
      <button type="button" onClick={onRetry} className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">
        {t('picture.retry')}
      </button>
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
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-pysim-primary">{t('picture.listTitle')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-pysim-on-surface-variant">{t('picture.listIntro')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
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
                  <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-pysim-primary px-2 py-0.5 text-[10px] font-bold leading-none text-white" aria-hidden="true">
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

function PuzzlePlay({ puzzleId, user, onUserRefresh }) {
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

  const [attempt, setAttempt] = useState(0);

  // The page is keyed by puzzleId, so a new puzzle starts from fresh state.
  useEffect(() => {
    let live = true;
    Promise.all([
      axios.get(`${API_BASE}/api/picture-puzzles/${puzzleId}`),
      axios.get(`${API_BASE}/api/picture-puzzles`).catch(() => null),
    ]).then(([{ data }, list]) => {
      if (!live) return;
      const p = data.puzzle;
      setPuzzle(p);
      setCode(localStorage.getItem(codeKey(p.id)) || p.starter_code);
      const ids = (list?.data?.puzzles || []).map((x) => x.id);
      setNextId(ids[ids.indexOf(p.id) + 1] ?? null);
    }).catch((err) => {
      if (live) setError(err?.response?.data?.error || t('picture.loadFailed'));
    });
    return () => { live = false; };
  }, [puzzleId, attempt, t]);
  const retry = () => { setError(''); setAttempt((n) => n + 1); };

  const target = useMemo(() => (puzzle ? colorsFromGrid(puzzle.grid) : []), [puzzle]);

  const changeCode = (value) => {
    const next = value || '';
    setCode(next);
    setResult(null);
    if (puzzle) localStorage.setItem(codeKey(puzzle.id), next);
  };

  const tryRun = async () => {
    if (!puzzle) return;
    let stdout = '';
    let stderr = '';
    const run = await runCode(buildPreviewProgram(code, puzzle.width, puzzle.height), [], {
      onStdout: (text) => { stdout += text; },
      onStderr: (text) => { stderr += text; },
    });
    const parsed = parsePreviewOutput(stdout);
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
    const raised = firstError(parsed.cells, puzzle.width);
    const unknown = firstUnknown(parsed.cells, puzzle.width);
    if (raised) setNote({ tone: 'error', text: t('picture.cellError', { ...raised, error: friendlyPyError(raised.error, lang).message }) });
    else if (unknown) setNote({ tone: 'error', text: t('picture.unknownColor', unknown) });
    else if (matched === total) setNote({ tone: 'ok', text: t('picture.previewMatch') });
    else setNote({ tone: 'info', text: `${t('picture.matchCount', { matched, total })} · ${t('picture.wrongMarker')}` });
  };

  const submit = async () => {
    if (!puzzle || submitting) return;
    setSubmitting(true);
    setResult(null);
    try {
      const { data } = await axios.post(`${API_BASE}/api/picture-puzzles/${puzzle.id}/submit`, { code });
      const colors = (data.cells || []).map((c) => c.color);
      const wrong = (data.cells || []).flatMap((c, i) => (c.ok ? [] : [i]));
      setPainted({ colors, wrong });
      if (!data.matched) {
        setNote({ tone: 'error', text: [data.message, data.hint].filter(Boolean).join(' ') });
        return;
      }
      setNote(null);
      setResult(data);
      setPuzzle((p) => ({ ...p, cleared: true, stars: Math.max(p.stars, data.best?.stars || data.stars) }));
      if (data.firstClear) onUserRefresh?.();
    } catch (err) {
      const status = err?.response?.status;
      setNote({ tone: 'error', text: status === 401 ? t('picture.signInToSubmit') : (err?.response?.data?.error || t('picture.submitFailed')) });
    } finally {
      setSubmitting(false);
    }
  };

  const resetCode = () => {
    if (!puzzle || !window.confirm(t('picture.resetConfirm'))) return;
    localStorage.removeItem(codeKey(puzzle.id));
    setCode(puzzle.starter_code);
    setPainted(null);
    setNote(null);
    setResult(null);
  };

  if (!puzzle) return <LoadState error={error} onRetry={retry} />;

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
        <div>
          <Link to="/mini-game" className="inline-flex items-center gap-1 text-sm font-semibold text-pysim-primary hover:underline">
            <ArrowLeft size={16} aria-hidden="true" /> {t('picture.back')}
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
            {puzzle.cleared ? <Stars n={puzzle.stars} /> : null}
          </div>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            {t('picture.chapter', { n: puzzle.chapter })} · {t(`picture.difficulty.${puzzle.difficulty}`)} · {t('picture.reward', { xp: puzzle.xp_reward, coins: puzzle.coin_reward })}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">{pickLocalized(lang, puzzle.desc_en, puzzle.desc_th)}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <figure className="min-w-0">
            <figcaption className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{t('picture.target')}</figcaption>
            <PixelGrid colors={target} width={puzzle.width} height={puzzle.height} label={`${t('picture.target')}: ${title}`} />
          </figure>
          <figure className="min-w-0">
            <figcaption className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{t('picture.yours')}</figcaption>
            {painted ? (
              <PixelGrid colors={painted.colors} width={puzzle.width} height={puzzle.height} wrong={painted.wrong} label={t('picture.yours')} />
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

        {note ? (
          <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${noteTone[note.tone]}`}>{note.text}</p>
        ) : null}

        {result ? (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-bold text-emerald-900">{t('picture.solvedTitle')}</p>
              <Stars n={result.stars} size={22} />
            </div>
            <p className="mt-1 text-sm text-emerald-900">{t('picture.tokens', { tokens: result.tokens, par: result.par })}</p>
            <p className="mt-1 text-xs text-emerald-800">{t('picture.tokenHelp')}</p>
            <p className="mt-2 text-sm font-semibold text-emerald-900">
              {result.firstClear
                ? t('picture.firstClearReward', { xp: result.xp_reward, coins: result.currency_reward })
                : `${t('picture.replayNote')} ${t('picture.bestStars', { n: result.best?.stars ?? result.stars })}`}
            </p>
            {nextId ? (
              <button
                type="button"
                onClick={() => navigate(`/mini-game/play/${nextId}`)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
              >
                {t('picture.nextPuzzle')} <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-500">{t('picture.palette')}</p>
            <PictureGuide />
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {COLORS.map((c) => (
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
        <div className="flex flex-wrap items-center justify-between gap-2">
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

export default function PicturePuzzlePage({ user, onUserRefresh }) {
  const { puzzleId } = useParams();
  return puzzleId
    ? <PuzzlePlay key={puzzleId} puzzleId={puzzleId} user={user} onUserRefresh={onUserRefresh} />
    : <PuzzleList />;
}
