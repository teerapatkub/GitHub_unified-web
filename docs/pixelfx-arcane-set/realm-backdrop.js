// PyArena "Arcane Realm" theme art: a magic world at dusk, drawn as a still (t is ignored).
// Light on purpose - the site's pages sit on it - with the busy detail at the sides and along the bottom
// so the middle, where the page's cards go, stays calm.
import { Rng, TAU, hex, clamp } from "../../core/index.js";

const W = 480, H = 270;

export const meta = {
  name: "Realm backdrop",
  desc: "A magic world at dusk: banded lavender sky, a rune-ringed moon, floating crystal islands, a wizard tower, a crystal lake.",
  tags: ["arcane", "backdrop", "scene", "still"],
  size: [W, H],
  origin: [0, 0],
  duration: 1,
  loop: true,
  fps: 1,
  bg: "none",
  options: { seed: 7 },
};

const SKY = ["#b8a5ea", "#c4b0ef", "#d2bbf2", "#e2c5f0", "#efcfe9", "#f8d9e3", "#ffe4da"].map(hex);
const C = Object.fromEntries(Object.entries({
  far: "#ad97dc", farLit: "#c9b8ef", mid: "#9480cc", midLit: "#b19fe0", near: "#7a66b6", nearDark: "#5d4b98",
  rock: "#6f5aa8", rockTop: "#8f7bd0", rockDark: "#4b3a80", grass: "#7fd9cf", grassLit: "#bdf3ec",
  crystal: "#a77bf0", crystalLit: "#dcc4ff", wall: "#6a55a2", wallLit: "#8d78c8", wallDark: "#4a3a7e",
  roof: "#3f2f70", roofLit: "#5a4496", gold: "#f0b424", goldLit: "#ffe066", win: "#ffd860",
  moon: "#fff7ea", moonShade: "#f3e4f4", rune: "#ffffff", lake: "#c8b6f0", lakeLit: "#e8dcff",
  mush: "#ff8fc7", mushLit: "#ffd1ea", cap2: "#7fe3ff", stem: "#f6e7ff", star: "#ffffff", tree: "#54438e",
}).map(([k, v]) => [k, hex(v)]));

// a hard-stepped sky: bands with a two-row dither between them
function sky(p) {
  p.shade(0, 0, W, H, (x, y) => {
    const v = clamp(y / 190) * (SKY.length - 1), i = Math.floor(v), f = v - i;
    const dither = ((x + y * 2) & 3) / 4;
    return SKY[Math.min(SKY.length - 1, i + (f > 0.78 + dither * 0.22 ? 1 : 0))];
  });
}

function ridge(p, base, amp, seed, freq, c, lit) {
  const R = new Rng(seed), ph = [R.range(0, TAU), R.range(0, TAU), R.range(0, TAU)];
  for (let x = 0; x < W; x++) {
    const h = base - amp * (0.55 * Math.sin(x * freq + ph[0]) + 0.3 * Math.sin(x * freq * 2.3 + ph[1]) + 0.15 * Math.sin(x * freq * 5.1 + ph[2]));
    const top = Math.round(h);
    p.rect(x, top, 1, H - top, c);
    p.px(x, top, lit);
    if (x % 2 === 0) p.px(x, top + 1, lit);
  }
}

function island(p, cx, cy, w, R, { tower = false, crystals = 3 } = {}) {
  // the rock: a lens with a jagged underside that hangs down to a point
  const depth = w * 0.55;
  for (let x = -w; x <= w; x++) {
    const u = x / w, under = depth * Math.pow(1 - u * u, 0.8) * (0.9 + 0.06 * Math.sin(x * 0.35 + cx) + 0.04 * Math.sin(x * 1.7 + cx));
    const y0 = cy - 2, y1 = cy + Math.max(2, under);
    for (let y = Math.round(y0); y <= Math.round(y1); y++) {
      const d = (y - y0) / Math.max(1, y1 - y0);
      const c = d < 0.28 ? (x > w * 0.55 ? C.rock : C.rockTop) : d < 0.62 ? (x > w * 0.45 ? C.rockDark : C.rock) : C.rockDark;
      p.px(cx + x, y, c);
    }
    p.px(cx + x, Math.round(y0), C.grassLit);
    p.px(cx + x, Math.round(y0) + 1, C.grass);
    p.px(cx + x, Math.round(y0) + 2, C.rockTop);
  }
  // roots and drips under the rock
  for (let i = 0; i < 4; i++) {
    const x = cx + R.range(-w * 0.6, w * 0.6), len = R.range(3, 8);
    p.line(x, cy + depth * 0.5, x + R.range(-1, 1), cy + depth * 0.5 + len, C.rockDark);
  }
  for (let i = 0; i < crystals; i++) {
    const x = cx + R.range(-w * 0.7, w * 0.7), h = R.range(4, 9);
    crystal(p, x, cy - 2, h);
  }
  if (tower) wizardTower(p, cx - 2, cy - 2);
}

function crystal(p, x, base, h) {
  const X = Math.round(x);
  p.tri(X - 2, base, X + 2, base, X, base - h, C.crystal);
  p.line(X, base - h, X, base - 1, C.crystalLit);
  p.line(X - 1, base - 1, X - 1, base - h * 0.4, C.crystalLit);
  p.px(X, base - h, C.star);
  p.glow(X, base - h * 0.5, 7, C.crystalLit, 0.35);
}

function wizardTower(p, x, base) {
  const w = 10, h = 34;
  p.rect(x - w / 2, base - h, w, h, C.wall);
  p.rect(x - w / 2, base - h, 2, h, C.wallLit);
  p.rect(x + w / 2 - 2, base - h, 2, h, C.wallDark);
  // brick hints
  for (let y = base - h + 4; y < base - 2; y += 5) p.line(x - w / 2 + 2, y, x + w / 2 - 3, y, C.wallDark, 0.5);
  // a balcony ring and the cone roof
  p.rect(x - w / 2 - 2, base - h, w + 4, 2, C.roofLit);
  p.tri(x - w / 2 - 3, base - h, x + w / 2 + 3, base - h, x + 1, base - h - 22, C.roof);
  p.line(x - w / 2 - 2, base - h - 1, x, base - h - 21, C.roofLit);
  p.px(x + 1, base - h - 23, C.goldLit);
  p.px(x + 1, base - h - 24, C.gold);
  p.glow(x + 1, base - h - 23, 8, C.goldLit, 0.6);
  // lit windows
  for (const [wx, wy] of [[x - 1, base - h + 7], [x - 1, base - h + 17], [x + 1, base - 9]]) {
    p.rect(wx, wy, 2, 3, C.win);
    p.glow(wx + 1, wy + 1, 9, C.win, 0.55);
  }
  p.rect(x - 1, base - 5, 3, 5, C.roofLit);
}

function moon(p, cx, cy, r, t) {
  p.glow(cx, cy, r * 3.2, C.moon, 0.45);
  p.circle(cx, cy, r, C.moonShade);
  p.circle(cx - 1, cy - 1, r - 1, C.moon);
  // craters
  p.circle(cx + 5, cy + 3, 3, C.moonShade);
  p.circle(cx - 6, cy + 6, 2, C.moonShade);
  // a ring of rune ticks round it
  const rr = r + 7;
  p.ring(cx, cy, rr, 1, C.rune, 0.7);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + t, x = cx + Math.cos(a) * (rr + 3), y = cy + Math.sin(a) * (rr + 3);
    if (i % 3 === 0) p.sprite([".X.", "XXX", ".X."], { X: C.rune }, x - 1, y - 1);
    else p.px(x, y, C.rune);
  }
  p.ring(cx, cy, rr + 7, 1, C.rune, 0.35);
}

function mushroom(p, x, base, h, cap, lit) {
  p.rect(x - 1, base - h, 2, h, C.stem);
  p.ellipse(x, base - h, 4, 2.5, cap);
  p.px(x - 2, base - h - 1, lit);
  p.px(x - 1, base - h - 2, lit);
  p.px(x + 2, base - h, C.star);
  p.glow(x, base - h, 10, cap, 0.5);
}

function tree(p, x, base, h, R) {
  p.rect(x - 1, base - h, 3, h, C.tree);
  for (let i = 0; i < 4; i++) p.circle(x + R.range(-6, 6), base - h + R.range(-4, 6), R.range(4, 7), C.tree);
}

// a soft ribbon of light across the upper sky, drawn as translucent bands
function aurora(p) {
  for (let x = 0; x < W; x++) {
    const y = 34 + 14 * Math.sin(x * 0.012 + 0.6) + 6 * Math.sin(x * 0.037);
    const k = 0.5 + 0.5 * Math.sin(x * 0.02 + 1.2);
    for (let d = 0; d < 16; d++) {
      const a = (1 - d / 16) * 0.34 * k;
      p.blend(x, y + d, d < 3 ? C.grassLit : C.crystalLit, a);
    }
    p.light(x, y + 2, C.grassLit, 0.05 * k);
  }
}

// a small far castle on the ridge: towers, spires, one lit window each
function castle(p, x, base) {
  const c = C.mid, lit = C.midLit;
  p.rect(x - 14, base - 10, 28, 10, c);
  for (const [dx, h] of [[-14, 18], [-5, 26], [5, 21], [13, 15]]) {
    p.rect(x + dx - 2, base - h, 5, h, c);
    p.tri(x + dx - 3, base - h, x + dx + 3, base - h, x + dx, base - h - 7, c);
    p.px(x + dx, base - h - 8, lit);
    p.px(x + dx, base - h + 4, C.win);
    p.glow(x + dx, base - h + 4, 5, C.win, 0.4);
  }
  for (let i = -12; i <= 12; i += 3) p.px(x + i, base - 11, c);
}

export function draw(p, t, o) {
  const R = new Rng(o.seed);
  sky(p);
  // stars only in the upper sky, a few bright ones with crosses
  for (let i = 0; i < 70; i++) {
    const x = R.range(0, W), y = R.range(0, 95) * R.range(0.4, 1);
    if (x > 150 && x < 330 && y > 30 && y < 120) continue;
    if (R.chance(0.15)) p.sprite([".X.", "XXX", ".X."], { X: C.star }, x - 1, y - 1, { a: 0.9 });
    else p.px(x, y, C.star);
  }
  aurora(p);
  moon(p, 392, 52, 17, 0);
  // far range and mid hills
  ridge(p, 200, 22, 11, 0.018, C.far, C.farLit);
  castle(p, 246, 186);
  ridge(p, 222, 16, 23, 0.031, C.mid, C.midLit);
  // floating islands: big ones at the sides, small ones drifting near the top of the middle
  island(p, 70, 120, 38, new Rng(1), { tower: true, crystals: 2 });
  island(p, 418, 140, 32, new Rng(2), { crystals: 5 });
  island(p, 190, 62, 12, new Rng(3), { crystals: 1 });
  island(p, 300, 84, 9, new Rng(4), { crystals: 1 });
  // the lake: bands that catch the light
  for (let y = 236; y < H; y++) {
    const band = (y - 236) % 6 < 1;
    p.rect(0, y, W, 1, band ? C.lakeLit : C.lake);
  }
  for (let i = 0; i < 24; i++) {
    const x = R.range(110, 370), y = R.range(240, 266), l = R.range(3, 10);
    p.line(x, y, x + l, y, C.lakeLit);
  }
  // the near shore at both sides with trees and glowing mushrooms
  const shore = (x0, x1, dir) => {
    for (let x = x0; x <= x1; x++) {
      const u = dir > 0 ? (x - x0) / (x1 - x0) : (x1 - x) / (x1 - x0);
      const top = Math.round(228 + 34 * u * u);
      p.rect(x, top, 1, H - top, C.near);
      p.px(x, top, C.grass);
    }
  };
  shore(0, 120, 1);
  shore(360, W - 1, -1);
  const TR = new Rng(9);
  tree(p, 14, 236, 22, TR);
  tree(p, 40, 238, 16, TR);
  tree(p, 462, 236, 24, TR);
  tree(p, 440, 240, 15, TR);
  mushroom(p, 64, 244, 7, C.mush, C.mushLit);
  mushroom(p, 76, 248, 5, C.cap2, C.grassLit);
  mushroom(p, 98, 256, 4, C.mush, C.mushLit);
  mushroom(p, 404, 246, 6, C.cap2, C.grassLit);
  mushroom(p, 386, 254, 4, C.mush, C.mushLit);
  for (const [x, y] of [[52, 246], [88, 252], [112, 262], [420, 252], [396, 258], [372, 264], [8, 250], [474, 248]]) {
    p.px(x, y, C.grassLit);
    p.px(x - 1, y + 1, C.grass);
    p.px(x + 1, y + 1, C.grass);
  }
  mushroom(p, 30, 262, 3, C.cap2, C.grassLit);
  mushroom(p, 456, 262, 3, C.mush, C.mushLit);
  crystal(p, 30, 252, 10);
  crystal(p, 452, 254, 12);
  // a few motes hanging in the air near the shore
  for (let i = 0; i < 18; i++) {
    const x = R.chance(0.5) ? R.range(8, 130) : R.range(350, 472), y = R.range(150, 230);
    p.px(x, y, C.goldLit);
    p.glow(x, y, 4, C.goldLit, 0.4);
  }
  void t;
}
