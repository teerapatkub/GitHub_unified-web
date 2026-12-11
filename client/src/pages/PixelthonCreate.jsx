// /mini-game/picture/create: a player paints a picture square by square and
// publishes it to the online list, where others write def color(x, y) to draw
// it (docs/superpowers/specs/2026-12-11-picture-creations-design.md). One
// picture a day per player; the server holds that limit
// (server/pictureCreationRoutes.js), this page only says so up front.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eraser, PaintBucket, Send } from 'lucide-react';
import { API_BASE } from '../config/api.js';
import { COLOR_HEX, CREATION_COLORS, gridFromColors } from '../components/picture/pictureGrid.js';

const SIZES = [8, 10, 16, 32];
const MAX_TITLE = 40;
const MAX_DESC = 200;
// The same rules as RULES in server/picture-creations/source.js.
const RULE_OF = {
  8: { approx: false, coins: 10 },
  10: { approx: false, coins: 30 },
  16: { approx: false, coins: 50 },
  32: { approx: true, percent: 85, coins: 100 },
};
const DRAFT_KEY = 'picture-create-draft';
const CANVAS_PX = 512;

const blank = (size) => Array(size * size).fill('white');

// Each size keeps its own drawing, so switching size loses nothing.
function loadDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (saved && SIZES.includes(saved.size)) return saved;
  } catch { /* a broken draft starts fresh */ }
  return null;
}

export default function PixelthonCreate() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const saved = useMemo(loadDraft, []);
  const [size, setSize] = useState(saved?.size ?? 8);
  const [drawings, setDrawings] = useState(() => {
    const out = {};
    for (const n of SIZES) {
      const d = saved?.drawings?.[n];
      out[n] = Array.isArray(d) && d.length === n * n ? d : blank(n);
    }
    return out;
  });
  const [brush, setBrush] = useState('red');
  const [title, setTitle] = useState(saved?.title ?? '');
  const [description, setDescription] = useState(saved?.description ?? '');
  const [quota, setQuota] = useState(null); // { canCreate, signedIn }
  const [confirming, setConfirming] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const canvasRef = useRef(null);
  const lastCell = useRef(null); // the square the pointer last painted, while held down

  const colors = drawings[size];
  const rule = RULE_OF[size];

  useEffect(() => {
    let live = true;
    axios.get(`${API_BASE}/api/picture-creations/quota`)
      .then(({ data }) => { if (live) setQuota(data); })
      .catch(() => { if (live) setQuota({ canCreate: true, signedIn: true }); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ size, drawings, title, description }));
  }, [size, drawings, title, description]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const cell = CANVAS_PX / size;
    colors.forEach((c, i) => {
      ctx.fillStyle = COLOR_HEX[c] || COLOR_HEX.white;
      ctx.fillRect((i % size) * cell, Math.floor(i / size) * cell, cell, cell);
    });
    // Grid lines, so a square is easy to aim at. Two pixels wide: the canvas is
    // shrunk to fit a phone, and one-pixel lines vanish on every other square.
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 1; k < size; k += 1) {
      const at = Math.round(k * cell);
      ctx.moveTo(at, 0); ctx.lineTo(at, CANVAS_PX);
      ctx.moveTo(0, at); ctx.lineTo(CANVAS_PX, at);
    }
    ctx.stroke();
  }, [colors, size]);

  const cellAt = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const clamp = (v) => Math.min(size - 1, Math.max(0, v));
    return {
      x: clamp(Math.floor(((event.clientX - rect.left) / rect.width) * size)),
      y: clamp(Math.floor(((event.clientY - rect.top) / rect.height) * size)),
    };
  };
  // Paints every square on the line from `from` to `to`: pointer events come
  // further apart than one square when the mouse moves fast.
  const paintLine = (from, to) => {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    setDrawings((d) => {
      const next = d[size].slice();
      for (let k = 0; k <= steps; k += 1) {
        const x = Math.round(from.x + ((to.x - from.x) * k) / (steps || 1));
        const y = Math.round(from.y + ((to.y - from.y) * k) / (steps || 1));
        next[y * size + x] = brush;
      }
      return { ...d, [size]: next };
    });
  };
  const onPointerDown = (event) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const cell = cellAt(event);
    lastCell.current = cell;
    paintLine(cell, cell);
  };
  const onPointerMove = (event) => {
    if (!lastCell.current) return;
    const cell = cellAt(event);
    if (cell.x === lastCell.current.x && cell.y === lastCell.current.y) return;
    paintLine(lastCell.current, cell);
    lastCell.current = cell;
  };
  const stopPainting = () => { lastCell.current = null; };

  const fillAll = () => setDrawings((d) => ({ ...d, [size]: Array(size * size).fill(brush) }));
  const clear = () => setDrawings((d) => ({ ...d, [size]: blank(size) }));

  const publish = async () => {
    setPublishing(true);
    setError('');
    try {
      const { data } = await axios.post(`${API_BASE}/api/picture-creations`, {
        title, description, size, grid: gridFromColors(colors, size),
      });
      localStorage.removeItem(DRAFT_KEY);
      navigate(`/mini-game/creations/${data.creation.id}`);
    } catch (err) {
      if (err?.response?.status === 429) setQuota({ canCreate: false, signedIn: true });
      setError(err?.response?.data?.error || t('picture.create.failed'));
      setConfirming(false);
    } finally {
      setPublishing(false);
    }
  };

  const tryPublish = () => {
    if (!title.trim()) {
      setError(t('picture.create.needName'));
      return;
    }
    setError('');
    setConfirming(true);
  };

  const back = (
    <Link to="/mini-game/picture/online" className="on-art inline-flex items-center gap-1 text-sm font-semibold text-pysim-primary hover:underline">
      <ArrowLeft size={16} aria-hidden="true" /> {t('miniGameHub.pixelthon.online')}
    </Link>
  );

  if (quota && (!quota.signedIn || !quota.canCreate)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        {back}
        <div className="mt-8 flex flex-col items-center gap-3 rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {quota.signedIn ? t('picture.create.doneToday') : t('miniGameHub.pixelthon.createTitle')}
          </h1>
          <p className="max-w-md text-sm text-slate-600">
            {quota.signedIn ? t('picture.create.doneTodayHint') : t('picture.create.signIn')}
          </p>
          <Link to="/mini-game/picture/online" className="mt-2 rounded-lg bg-pysim-primary px-4 py-2 text-sm font-bold text-white hover:opacity-90">
            {t('picture.create.playOthers')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      {back}
      <div className="on-art on-art-block mt-3">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('miniGameHub.pixelthon.createTitle')}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-700">{t('picture.create.intro')}</p>
      </div>

      <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-start">
        <section className="flex w-full flex-col gap-3 lg:max-w-[512px]">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('picture.create.size')}>
            {SIZES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setSize(n)}
                aria-pressed={size === n}
                className={`min-h-11 rounded-full border px-4 py-1 text-sm font-semibold transition ${size === n
                  ? 'border-pysim-primary bg-pysim-primary text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-pysim-primary/60'}`}
              >
                {n}×{n}
              </button>
            ))}
          </div>
          <canvas
            ref={canvasRef}
            width={CANVAS_PX}
            height={CANVAS_PX}
            role="img"
            aria-label={t('picture.create.canvasLabel', { size })}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={stopPainting}
            onPointerCancel={stopPainting}
            className="block aspect-square w-full cursor-crosshair touch-none rounded-xl border-2 border-slate-300 bg-white shadow-sm"
            style={{ imageRendering: 'pixelated' }}
          />
          <p className="on-art w-fit text-xs text-slate-600">{t('picture.create.sizeNote')}</p>
        </section>

        <section className="flex min-w-0 flex-1 flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <p className="text-sm font-bold text-slate-900">{t('picture.create.palette')}</p>
            <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-4">
              {CREATION_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBrush(c)}
                  aria-pressed={brush === c}
                  title={t(`picture.colorName.${c}`)}
                  className={`flex flex-col items-center gap-1 rounded-lg border-2 p-1.5 text-xs font-semibold text-slate-700 transition ${brush === c
                    ? 'border-pysim-primary bg-pysim-primary/10'
                    : 'border-transparent hover:border-slate-300'}`}
                >
                  <span className="h-7 w-7 rounded-md border border-slate-300" style={{ backgroundColor: COLOR_HEX[c] }} aria-hidden="true" />
                  {t(`picture.colorName.${c}`)}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={fillAll} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <PaintBucket size={14} aria-hidden="true" /> {t('picture.create.fillAll')}
              </button>
              <button type="button" onClick={clear} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <Eraser size={14} aria-hidden="true" /> {t('picture.create.clear')}
              </button>
            </div>
          </div>

          <label className="flex flex-col gap-1 text-sm font-bold text-slate-900">
            <span className="flex items-baseline justify-between">
              {t('picture.create.name')}
              <span className="text-xs font-normal text-slate-500">{title.length}/{MAX_TITLE}</span>
            </span>
            <input
              value={title}
              maxLength={MAX_TITLE}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('picture.create.namePlaceholder')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:border-pysim-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold text-slate-900">
            <span className="flex items-baseline justify-between">
              {t('picture.create.description')}
              <span className="text-xs font-normal text-slate-500">{description.length}/{MAX_DESC}</span>
            </span>
            <textarea
              value={description}
              maxLength={MAX_DESC}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('picture.create.descriptionPlaceholder')}
              className="resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:border-pysim-primary focus:outline-none"
            />
          </label>

          <ul className="flex flex-col gap-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <li>{rule.approx ? t('picture.create.ruleApprox', { n: rule.percent }) : t('picture.create.ruleExact')}</li>
            <li>{t('picture.create.reward', { coins: rule.coins })}</li>
            <li>{t('picture.create.oneADay')}</li>
          </ul>

          {error ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p> : null}

          {confirming ? (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-sm font-semibold text-amber-900">{t('picture.create.confirm')}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={publish}
                  disabled={publishing}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-pysim-primary px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60"
                >
                  <Send size={15} aria-hidden="true" /> {publishing ? t('picture.create.publishing') : t('picture.create.confirmYes')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={publishing}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {t('picture.create.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={tryPublish}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-pysim-primary px-4 py-2.5 text-sm font-bold text-white hover:opacity-90"
            >
              <Send size={15} aria-hidden="true" /> {t('picture.create.publish')}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
