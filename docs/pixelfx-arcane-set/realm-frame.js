// PyArena "Arcane Realm" profile frame: a gold ring with a band of turning runes, a crystal crest on top and
// stars twinkling at the diagonals. The centre (r < 25 of 32) stays empty for the profile picture.
// Solid pixels only (no glow), so it survives a GIF's one-bit transparency.
import { PAL, fit, TAU, hex } from "../../core/index.js";

const S = 64, CX = 31.5, CY = 31.5, HOLE = 25, N = 8;

export const meta = {
  name: "Realm frame",
  desc: "A profile frame: a gold ring with a glint running round it, a violet band of turning runes, four pink gems and a crystal crest.",
  tags: ["arcane", "frame", "ui", "loop"],
  size: [S, S],
  origin: [0, 0],
  duration: 2.4,
  loop: true,
  fps: 12,
  bg: "light",
  options: { palette: PAL.arcane, gold: PAL.gold },
};

const DARK = hex("#24104a"), BAND = hex("#4a2390"), BAND_LIT = hex("#6b38c4"), GEM = hex("#8ee8ff"), GEM_LIT = hex("#e6fbff"), GEM_DARK = hex("#3a8fd8"), PINK = hex("#ff5fd2"), PINK_LIT = hex("#ffc2ef"), PINK_DARK = hex("#a3247f");

export function draw(p, t, o) {
  const C = fit(o.palette, 8), G = fit(o.gold, 8), ph = t / meta.duration;
  // the rings, shaded per pixel: light from the top left, and a white glint running round the gold
  const glint = -Math.PI / 2 + ph * TAU;
  p.shade(0, 0, S, S, (x, y) => {
    const dx = x - CX, dy = y - CY, r = Math.hypot(dx, dy), lit = (-dx - dy) / (r || 1);
    if (r > 31.4 || r < HOLE) return undefined;
    if (r > 30.4) return DARK;
    if (r > 28.6) {
      const off = Math.abs(((Math.atan2(dy, dx) - glint + 3 * Math.PI) % TAU) - Math.PI);
      if (off < 0.09) return C[7];
      if (off < 0.2) return G[7];
      return lit > 0.35 ? G[6] : lit > -0.4 ? G[5] : G[3];
    }
    if (r > 27.8) return DARK;
    if (r > 25.8) return lit > 0.5 ? BAND_LIT : BAND;
    return DARK;
  });
  // tiny 3x3 runes riding the band, turning one slot per loop so the loop is seamless
  const GLYPHS = [["X.X", ".X.", "X.X"], [".X.", "XXX", ".X."], ["XX.", ".X.", ".XX"], ["X..", "XXX", "..X"], [".XX", "X..", ".XX"], ["XXX", ".X.", "X.X"]];
  for (let i = 0; i < N * 2; i++) {
    const a = -Math.PI / 2 + ((i + ph * 2) / (N * 2)) * TAU, x = CX + Math.cos(a) * 26.8, y = CY + Math.sin(a) * 26.8;
    if (Math.sin(a) < -0.93) continue; // keep the crest clear
    p.sprite(GLYPHS[i % GLYPHS.length], { X: i % 4 === 0 ? G[7] : G[5] }, Math.round(x) - 1, Math.round(y) - 1);
  }
  // four violet gems at the diagonals, set into the gold
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * TAU, x = Math.round(CX + Math.cos(a) * 29.5), y = Math.round(CY + Math.sin(a) * 29.5);
    p.poly([[x - 3, y], [x, y - 3], [x + 3, y], [x, y + 3]], DARK);
    p.poly([[x - 2, y], [x, y - 2], [x + 2, y], [x, y + 2]], PINK_DARK);
    p.poly([[x - 2, y], [x, y - 2], [x, y + 2]], PINK);
    p.px(x - 1, y - 1, PINK_LIT);
  }
  // the crest: a faceted crystal standing on the top of the ring
  const gx = 32, gy = 0;
  // the crest crystal, taller, with a dark outline and a lit left face
  p.poly([[gx - 6, gy + 6], [gx, gy - 1], [gx + 6, gy + 6], [gx, gy + 12]], DARK);
  p.poly([[gx - 5, gy + 6], [gx, gy], [gx + 5, gy + 6], [gx, gy + 11]], GEM_DARK);
  p.poly([[gx - 5, gy + 6], [gx, gy], [gx, gy + 11]], GEM);
  p.line(gx - 3, gy + 6, gx - 1, gy + 2, GEM_LIT);
  p.line(gx - 5, gy + 6, gx + 5, gy + 6, GEM_DARK);
  if (ph < 0.2) {
    p.px(gx - 2, gy + 4, GEM_LIT);
    p.px(gx - 3, gy + 4, C[7]);
    p.px(gx - 2, gy + 3, C[7]);
  }
  // a sparkle where the glint is
  const sx = Math.round(CX + Math.cos(glint) * 29.5), sy = Math.round(CY + Math.sin(glint) * 29.5);
  for (let d = 1; d <= 2; d++) {
    p.px(sx + d, sy, d === 1 ? C[7] : C[6]);
    p.px(sx - d, sy, d === 1 ? C[7] : C[6]);
    p.px(sx, sy + d, d === 1 ? C[7] : C[6]);
    p.px(sx, sy - d, d === 1 ? C[7] : C[6]);
  }
}
