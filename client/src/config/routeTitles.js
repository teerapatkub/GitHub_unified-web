// Browser-tab titles per route (Spec 0005 ticket 11, audit P2 #9). Every page
// used to be "Python Coder Game", the project's old name, so tabs, history and
// screen readers could not tell pages apart. Longest prefix wins.
// Each entry is [route prefix, key under routeTitles.* in the translation files].
const TITLES = [
  ['/matchmaking/history', 'arcadeHistory'],
  ['/matchmaking', 'arcade'],
  ['/competitive-arena', 'competitiveArena'],
  ['/online', 'competitiveArena'],
  ['/learn', 'learn'],
  ['/lesson', 'lesson'],
  ['/exercise', 'exercise'],
  ['/story', 'story'],
  ['/mini-game', 'miniGame'],
  ['/debug', 'debug'],
  ['/challenge', 'challenge'],
  ['/promotion-exam', 'promotionExam'],
  ['/profile', 'profile'],
  ['/achievements', 'achievements'],
  ['/leaderboard', 'leaderboard'],
  ['/shop', 'shop'],
  ['/login', 'login'],
  ['/admin', 'admin']
];

export const SITE_NAME = 'PyArena';

// t: the translate function of the language to show (useTranslation's t)
export function titleForPath(pathname, t) {
  const path = String(pathname || '/');
  const match = TITLES
    .filter(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))
    .sort((a, b) => b[0].length - a[0].length)[0];
  if (!match) return SITE_NAME;
  return `${t(`routeTitles.${match[1]}`)} · ${SITE_NAME}`;
}
