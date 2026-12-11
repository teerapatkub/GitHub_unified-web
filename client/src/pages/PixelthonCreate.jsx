// /mini-game/picture/create: making a picture is not built yet (the user chose
// to ship the page first, docs/superpowers/specs/2026-12-11-mini-game-hub-design.md).
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Hammer } from 'lucide-react';

export default function PixelthonCreate() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link to="/mini-game/picture/online" className="on-art inline-flex items-center gap-1 text-sm font-semibold text-pysim-primary hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> {t('miniGameHub.pixelthon.online')}
      </Link>
      <div className="mt-8 flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <Hammer size={40} className="text-pysim-primary" aria-hidden="true" />
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('miniGameHub.pixelthon.createTitle')}</h1>
        <p className="max-w-md text-sm text-slate-600">{t('miniGameHub.pixelthon.comingSoon')}</p>
      </div>
    </div>
  );
}
