// /mini-game: one cover per mini game, name and icon only
// (docs/superpowers/specs/2026-12-11-mini-game-hub-design.md).
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MINI_GAMES } from '../data/miniGames.js';
import GameCover from '../components/miniGames/GameCover.jsx';

export default function MiniGameHub() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="on-art w-fit text-2xl font-bold tracking-tight text-pysim-primary">{t('miniGameHub.title')}</h1>
      <ul className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4">
        {MINI_GAMES.map((game) => (
          <li key={game.id}>
            <Link
              to={game.path}
              className="group flex flex-col items-center gap-3 rounded-3xl p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pysim-primary"
            >
              <span className="w-full transition group-hover:-translate-y-1 group-active:translate-y-0.5">
                <GameCover src={game.icon} scale={game.coverScale} />
              </span>
              <span className="on-art text-center text-base font-bold text-slate-900">{t(game.nameKey)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
