import { useId, useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Dialog from '../ui/Dialog.jsx';
import PixelGrid from './PixelGrid.jsx';
import { GUIDE_PATTERNS, GUIDE_SIZE, guidePicture } from './pictureGuide.js';

// The "how do I draw..." guide: a button that opens a window of short patterns
// (pictureGuide.js). Each shows the code and what it paints, plus one line on
// how to take it further. It teaches the condition, not a puzzle's answer.
export default function PictureGuide({ className = '' }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const titleId = useId();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-pysim-primary/30 bg-white px-3 py-1.5 text-sm font-semibold text-pysim-primary hover:bg-pysim-primary/5 ${className}`}
      >
        <BookOpen size={16} aria-hidden="true" /> {t('picture.guide.open')}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        titleId={titleId}
        panelClassName="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-bold text-slate-900">{t('picture.guide.title')}</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{t('picture.guide.intro')}</p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t('picture.guide.close')}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <ul className="grid gap-3 overflow-y-auto p-5 sm:grid-cols-2">
          {GUIDE_PATTERNS.map((p) => {
            const text = {
              title: t(`picture.guide.patterns.${p.id}.title`),
              text: t(`picture.guide.patterns.${p.id}.text`),
              more: t(`picture.guide.patterns.${p.id}.more`),
            };
            return (
              <li key={p.id} className="flex min-w-0 gap-3 rounded-xl border border-slate-200 p-3">
                <PixelGrid
                  colors={guidePicture(p)}
                  width={GUIDE_SIZE}
                  height={GUIDE_SIZE}
                  label={t('picture.guide.pictureOf', { title: text.title })}
                  className="w-20 shrink-0 self-start sm:w-24"
                />
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-slate-900">{text.title}</h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{text.text}</p>
                  <pre className="mt-2 overflow-x-auto rounded-md bg-slate-900 px-2.5 py-2 font-mono text-xs leading-snug text-slate-100"><code>{p.code}</code></pre>
                  <p className="mt-1.5 text-xs leading-relaxed text-pysim-primary">
                    <span className="font-bold">{t('picture.guide.more')}</span> {text.more}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </Dialog>
    </>
  );
}
