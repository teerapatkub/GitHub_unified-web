// /mini-game/picture: Pixelthon's home, where the player picks the 24 levels or
// the pictures people made (docs/superpowers/specs/2026-12-11-mini-game-hub-design.md).
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Globe, LayoutGrid } from 'lucide-react';
import { MINI_GAMES } from '../data/miniGames.js';
import GameCover from '../components/miniGames/GameCover.jsx';
import PictureGuide from '../components/picture/PictureGuide.jsx';

const GAME = MINI_GAMES.find((g) => g.id === 'pixelthon');

export default function PixelthonHome() {
  const { t } = useTranslation();
  const modes = [
    { to: '/mini-game/picture/levels', icon: <LayoutGrid size={24} aria-hidden="true" />, label: t('miniGameHub.pixelthon.levels'), hint: t('miniGameHub.pixelthon.levelsHint') },
    { to: '/mini-game/picture/online', icon: <Globe size={24} aria-hidden="true" />, label: t('miniGameHub.pixelthon.online'), hint: t('miniGameHub.pixelthon.onlineHint') },
  ];
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link to="/mini-game" className="on-art inline-flex items-center gap-1 text-sm font-semibold text-pysim-primary hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> {t('miniGameHub.title')}
      </Link>
      <header className="mt-4 flex flex-col items-center gap-4 text-center">
        <GameCover src={GAME.icon} scale={GAME.coverScale} size="lg" />
        <div className="on-art on-art-block flex flex-col items-center gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight text-pysim-primary">{t(GAME.nameKey)}</h1>
          <p className="max-w-xl text-sm text-pysim-on-surface-variant">{t('picture.listIntro')}</p>
        </div>
        <PictureGuide />
      </header>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {modes.map(({ to, icon, label, hint }) => (
          <li key={to}>
            <Link
              to={to}
              className="flex h-full items-center gap-4 rounded-2xl border-2 border-pysim-primary bg-white p-5 shadow-[0_4px_0_rgb(0_0_0/0.12)] transition hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pysim-primary"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-pysim-primary text-white">
                {icon}
              </span>
              <span className="flex flex-col">
                <span className="text-lg font-bold text-slate-900">{label}</span>
                <span className="text-sm text-slate-600">{hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
