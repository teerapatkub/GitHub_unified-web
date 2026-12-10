// The mini games shown as covers on /mini-game (docs/superpowers/specs/2026-12-11-mini-game-hub-design.md).
// To add a game, add an entry: its home page path, its square cover image in
// client/public (no text in the image; the name comes from the translations),
// and the translation key of its name. coverScale enlarges an image that has
// its own margin around a rounded tile, so the tile fills the cover.
export const MINI_GAMES = [
  {
    id: 'pixelthon',
    path: '/mini-game/picture',
    icon: '/mini-games/pixelthon.webp',
    coverScale: 1.25,
    nameKey: 'miniGameHub.pixelthon.name',
  },
];
