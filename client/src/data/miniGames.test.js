import assert from 'node:assert/strict';
import test from 'node:test';
import { MINI_GAMES } from './miniGames.js';

test('Pixelthon is listed at /mini-game/picture', () => {
  const game = MINI_GAMES.find((g) => g.id === 'pixelthon');
  assert.ok(game);
  assert.equal(game.path, '/mini-game/picture');
});

test('every game has its own id and a path the story redirect cannot take', () => {
  assert.equal(new Set(MINI_GAMES.map((g) => g.id)).size, MINI_GAMES.length);
  for (const g of MINI_GAMES) {
    assert.match(g.path, /^\/mini-game\/[^/]+$/);
    // /mini-game/:lessonId with a number still goes to the story stage.
    assert.doesNotMatch(g.path.split('/')[2], /^\d+$/);
    assert.ok(g.icon && g.nameKey, g.id);
  }
});
