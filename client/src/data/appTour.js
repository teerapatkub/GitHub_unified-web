// First-run tours led by Lumi (components/tour/GuidedTour.jsx).
//
// Each step points at elements marked `data-tour="..."`; a step whose element
// is not on screen is skipped. Titles and bodies are translation keys (under
// `tours` in public/locales/{th,en}/translation.json); resolveTour() runs t()
// on them when the tour opens, so a tour shows in the language the player is
// using. A body can also be a function of the player that picks the key, so a
// step can say something different to a locked beginner and to a player who
// is already allowed into the competitive modes.
//
// Whether a tour has been seen lives on the account (server/tutorials.js).
import { GAME_MODE_MIN_LEVEL, canEnterGameModes } from '../utils/gameModeAccess.js';

const sel = (name) => `[data-tour="${name}"]`;

export const appTours = {
  'app-overview': {
    steps: [
      {
        id: 'welcome',
        lumi: 'happy',
        title: 'tours.appOverview.welcome.title',
        body: 'tours.appOverview.welcome.body',
      },
      {
        id: 'learn',
        target: [sel('nav-brand'), sel('nav-learn')],
        lumi: 'smile',
        title: 'tours.appOverview.learn.title',
        body: 'tours.appOverview.learn.body',
      },
      {
        id: 'game-modes',
        target: [sel('nav-competitive'), sel('nav-arcade')],
        lumi: (user) => (canEnterGameModes(user) ? 'happy' : 'neutral'),
        title: 'tours.appOverview.gameModes.title',
        body: (user) => (canEnterGameModes(user) ? 'tours.appOverview.gameModes.body' : 'tours.appOverview.gameModes.bodyLocked'),
      },
      {
        id: 'coins',
        target: sel('coins'),
        lumi: 'smile',
        title: 'tours.appOverview.coins.title',
        body: 'tours.appOverview.coins.body',
      },
      {
        // Phones only: the header folds language, shop, leaderboard and help
        // into this menu, so their own steps are skipped there.
        id: 'more-menu',
        target: sel('more-menu'),
        lumi: 'smile',
        title: 'tours.appOverview.moreMenu.title',
        body: 'tours.appOverview.moreMenu.body',
      },
      {
        // Phones only: the header folds language, shop, leaderboard and help
        // into this menu, so their own steps are skipped there.
        id: 'more-menu',
        target: sel('more-menu'),
        lumi: 'smile',
        title: { th: 'เมนูเพิ่มเติม', en: 'More' },
        body: {
          th: 'ปุ่มนี้รวมการเปลี่ยนภาษา ร้านค้าของตกแต่ง ตารางอันดับ และวิธีใช้งานหน้านี้ไว้ด้วยกัน',
          en: 'Language, the cosmetic shop, the leaderboard and help for this page are all in here.',
        },
      },
      {
        id: 'shop',
        target: sel('shop'),
        lumi: 'happy',
        title: 'tours.appOverview.shop.title',
        body: 'tours.appOverview.shop.body',
      },
      {
        id: 'leaderboard',
        target: sel('leaderboard'),
        lumi: 'smile',
        title: 'tours.appOverview.leaderboard.title',
        body: 'tours.appOverview.leaderboard.body',
      },
      {
        id: 'profile',
        target: sel('profile'),
        lumi: 'neutral',
        title: 'tours.appOverview.profile.title',
        body: 'tours.appOverview.profile.body',
      },
      {
        id: 'language',
        target: sel('language'),
        lumi: 'smile',
        title: 'tours.appOverview.language.title',
        body: 'tours.appOverview.language.body',
      },
      {
        id: 'help',
        target: sel('tour-help'),
        lumi: 'happy',
        title: 'tours.appOverview.help.title',
        body: 'tours.appOverview.help.body',
      },
    ],
  },

  'arcade-lobby': {
    steps: [
      {
        id: 'welcome',
        lumi: 'happy',
        title: 'tours.arcadeLobby.welcome.title',
        body: 'tours.arcadeLobby.welcome.body',
      },
      {
        id: 'search',
        target: sel('arcade-search'),
        lumi: 'smile',
        title: 'tours.arcadeLobby.search.title',
        body: 'tours.arcadeLobby.search.body',
      },
      {
        id: 'create',
        target: sel('arcade-create'),
        lumi: 'happy',
        title: 'tours.arcadeLobby.create.title',
        body: 'tours.arcadeLobby.create.body',
      },
      {
        id: 'rooms',
        target: sel('arcade-rooms'),
        lumi: 'smile',
        title: 'tours.arcadeLobby.rooms.title',
        body: 'tours.arcadeLobby.rooms.body',
      },
      {
        id: 'stats',
        target: sel('arcade-stats'),
        lumi: 'neutral',
        title: 'tours.arcadeLobby.stats.title',
        body: 'tours.arcadeLobby.stats.body',
      },
      {
        id: 'glossary',
        target: sel('arcade-glossary'),
        lumi: 'shock',
        title: 'tours.arcadeLobby.glossary.title',
        body: 'tours.arcadeLobby.glossary.body',
      },
    ],
  },

  'competitive-feed': {
    steps: [
      {
        id: 'welcome',
        target: sel('competitive-intro'),
        lumi: 'happy',
        title: 'tours.competitiveFeed.welcome.title',
        body: 'tours.competitiveFeed.welcome.body',
      },
      {
        id: 'scoring',
        target: sel('competitive-scoring'),
        lumi: 'neutral',
        title: 'tours.competitiveFeed.scoring.title',
        body: 'tours.competitiveFeed.scoring.body',
      },
      {
        id: 'post',
        target: sel('competitive-post'),
        lumi: 'smile',
        title: 'tours.competitiveFeed.post.title',
        body: 'tours.competitiveFeed.post.body',
      },
      {
        id: 'card',
        target: sel('competitive-card'),
        lumi: 'happy',
        title: 'tours.competitiveFeed.card.title',
        body: 'tours.competitiveFeed.card.body',
      },
      {
        id: 'mailbox',
        target: sel('competitive-mailbox'),
        lumi: 'smile',
        title: 'tours.competitiveFeed.mailbox.title',
        body: 'tours.competitiveFeed.mailbox.body',
      },
    ],
  },
};

const pick = (value, user) => (typeof value === 'function' ? value(user) : value);

// The tour as this player should see it, translated with `t` (react-i18next).
// `level` fills the "unlocks at LV." line.
export function resolveTour(tourId, user, t) {
  const tour = appTours[tourId];
  if (!tour) return [];
  const values = { level: GAME_MODE_MIN_LEVEL };
  return tour.steps.map((step) => ({
    id: step.id,
    target: step.target,
    lumi: pick(step.lumi, user) || 'smile',
    title: t(pick(step.title, user), values),
    body: t(pick(step.body, user), values),
  }));
}

// Who gets a tour opened for them without asking: a signed-in learner who has
// finished the sign-up survey (level 0 means it is still running) and has
// not seen this tour on any device. Guests keep a per-browser record instead.
export function shouldAutoStartTour({ tourId, user, seenLocally = [] }) {
  if (!user || String(user.role || '').toLowerCase() === 'admin') return false;
  if (Number(user.level) <= 0) return false;
  const seen = user.isGuest ? seenLocally : (Array.isArray(user.tutorials_seen) ? user.tutorials_seen : null);
  // An account whose profile has not loaded yet has an unknown record: wait.
  if (!seen) return false;
  return !seen.includes(tourId);
}
