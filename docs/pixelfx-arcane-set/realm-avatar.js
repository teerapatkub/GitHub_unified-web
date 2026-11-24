// PyArena "Arcane Realm" profile picture: a young wizard in a tall starry hat holding a glowing orb, on a night
// sky that fills the square (the site crops pictures to a circle). A still; t only twinkles the stars.
import { Rng, hex, TAU } from "../../core/index.js";

const S = 48;

export const meta = {
  name: "Realm avatar",
  desc: "A profile picture: a young wizard in a tall starry hat holding a glowing orb, on a starry violet sky.",
  tags: ["arcane", "avatar", "portrait", "still"],
  size: [S, S],
  origin: [0, 0],
  duration: 1,
  loop: true,
  fps: 1,
  bg: "none",
  options: { seed: 5 },
};

const K = Object.fromEntries(Object.entries({
  sky0: "#2a1658", sky1: "#3b1f7a", sky2: "#5330a0", sky3: "#7448c4", star: "#fff6c4",
  hat: "#4a2390", hatLit: "#6b38c4", hatDark: "#2c1260", band: "#f0b424", bandLit: "#ffe066",
  skin: "#f7d2b4", skinShade: "#e3a98a", hair: "#7a4a2a", hairLit: "#a26a3e", eye: "#2a1658", blush: "#f49ab3",
  robe: "#5b2db0", robeLit: "#7d4ad6", trim: "#f0b424", orb: "#7fe3ff", orbLit: "#e6fbff", orbDark: "#2f8fd0",
  outline: "#1a0b3a", white: "#ffffff",
}).map(([k, v]) => [k, hex(v)]));

export function draw(p, t, o) {
  const R = new Rng(o.seed);
  // the sky in three soft bands, darker at the top
  p.shade(0, 0, S, S, (x, y) => (y < 16 ? K.sky0 : y < 30 ? K.sky1 : K.sky2));
  p.glow(24, 30, 30, K.sky3, 0.4);
  for (let i = 0; i < 16; i++) {
    const x = R.int(1, S - 2), y = R.int(1, 30), on = Math.sin(t * TAU + i) > -0.3;
    if (on) p.px(x, y, K.star);
  }
  p.sprite([".X.", "XXX", ".X."], { X: K.star }, 6, 6);
  p.sprite([".X.", "XXX", ".X."], { X: K.star }, 39, 12);

  // the robe: shoulders filling the bottom, a gold trim down the middle
  p.poly([[6, 48], [10, 38], [18, 34], [30, 34], [38, 38], [42, 48]], K.outline);
  p.poly([[7, 48], [11, 39], [19, 35], [29, 35], [37, 39], [41, 48]], K.robe);
  p.poly([[7, 48], [11, 39], [19, 35], [22, 35], [18, 48]], K.robeLit);
  p.line(24, 36, 24, 47, K.trim);
  p.line(20, 35, 24, 40, K.trim);
  p.line(28, 35, 24, 40, K.trim);

  // the face
  p.circle(24, 27, 8.5, K.outline);
  p.circle(24, 27, 7.5, K.skin);
  // a solid shadow down the right edge of the face
  for (let y = 22; y <= 33; y++) { const half = Math.sqrt(Math.max(0, 7.5 * 7.5 - (y - 27) ** 2)); p.px(Math.round(24 + half) - 1, y, K.skinShade); }
  // hair under the hat brim
  p.rect(16, 21, 16, 3, K.hair);
  p.rect(16, 21, 3, 7, K.hair);
  p.rect(29, 21, 3, 6, K.hair);
  p.line(17, 22, 22, 22, K.hairLit);
  // eyes, blush, a small smile
  p.rect(20, 26, 2, 3, K.eye);
  p.rect(26, 26, 2, 3, K.eye);
  p.px(20, 26, K.white);
  p.px(26, 26, K.white);
  p.px(19, 30, K.blush);
  p.px(28, 30, K.blush);
  p.line(22, 32, 25, 32, K.skinShade);

  // the hat: a wide brim and a tall cone that bends over at the tip
  p.ellipse(24, 21, 15, 3, K.outline);
  p.ellipse(24, 20.5, 14, 2.4, K.hatDark);
  p.line(11, 20, 36, 20, K.hatLit);
  p.poly([[15, 20], [33, 20], [28, 6], [24, 2], [19, 8]], K.outline);
  p.poly([[16, 19], [32, 19], [27, 7], [24, 3], [20, 8]], K.hat);
  p.poly([[16, 19], [22, 19], [21, 8], [24, 3], [20, 8]], K.hatLit);
  // the tip flops over to the right
  p.poly([[24, 2], [31, 1], [35, 4], [30, 5], [27, 6]], K.outline);
  p.poly([[25, 3], [31, 2], [33, 4], [28, 5]], K.hat);
  p.px(34, 5, K.star);
  // a gold band with a star on it
  p.rect(16, 16, 17, 3, K.band);
  p.line(16, 16, 32, 16, K.bandLit);
  p.sprite([".X.", "XXX", ".X."], { X: K.white }, 22, 10);
  p.px(23, 10, K.bandLit);
  p.px(26, 13, K.star);
  p.px(19, 14, K.star);

  // the orb held up in the near hand, glowing
  p.circle(38, 38, 5.5, K.outline);
  p.circle(38, 38, 4.5, K.orbDark);
  p.circle(37, 37, 3.5, K.orb);
  p.px(36, 35, K.orbLit);
  p.px(35, 36, K.orbLit);
  p.glow(38, 38, 12, K.orb, 0.55);
  p.rect(33, 42, 6, 3, K.outline);
  p.rect(34, 42, 4, 2, K.skin);
}
