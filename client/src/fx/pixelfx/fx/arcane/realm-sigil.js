// PyArena "Arcane Realm" click effect. The gather and release follow mana-burst's choreography
// (itself adapted from Sprite Fusion's open-source energy charge, https://www.spritefusion.com/pixel-art-vfx/energy,
// MIT License, Copyright (c) 2026 Hugo Duprez).
//
// Drawn for a light page as much as a dark one: every bright line sits on a deep violet edge, the gold uses its
// middle steps, and the host plays it with low glow (light ~0.35) so the additive light does not whiten the page.
import { Particles, Lights, P, Rng, PAL, fit, flare, sparkle, clamp, ease, TAU, WHITE } from "../../core/index.js";
import { sigil } from "./_lib.js";

const GATHER = 0.1, DRAW = 0.2, HOLD = 0.36, FADE = 0.28, R0 = 17, RR = 22, N = 6;

export const meta = {
  name: "Realm sigil",
  desc: "Motes gather to a white flash; a gold ring draws itself round a turning hexagram, six runes light in turn and pop into sparks as the ring dithers away.",
  tags: ["arcane", "click", "sigil", "rune", "ui", "one-shot"],
  size: [96, 88],
  origin: [48, 44],
  duration: 1.05,
  loop: false,
  fps: 30,
  bg: "light",
  options: { palette: PAL.arcane, gold: PAL.gold, seed: 3 },
};

export function create(o) {
  const C = fit(o.palette, 8), G = fit(o.gold, 8), R = new Rng(o.seed);
  const ps = new Particles({ rng: R, ground: () => 999, sparks: [WHITE, G[5], G[4], C[4]] }), lights = new Lights();
  const runes = Array.from({ length: N }, (_, i) => ({ i, a: -Math.PI / 2 + (i / N) * TAU, pop: GATHER + DRAW + 0.2 + i * 0.045 }));
  const pops = [];
  let t = 0, released = false;

  return {
    update(dt) {
      t += dt;
      // the gather: streaks rush in to the click
      if (t < GATHER - 0.02)
        for (let i = 0; i < 2; i++) {
          const a = R.range(0, TAU), D = R.range(16, 30), T = R.range(0.07, 0.1), v = (D * 3) / (Math.exp(3 * T) - 1);
          ps.spawn(P.STREAK, Math.cos(a) * D, Math.sin(a) * D, -Math.cos(a) * v, -Math.sin(a) * v, T, R.chance(0.5) ? C[5] : G[4]);
        }
      // the release: light, sparks, and a scatter of motes and stars
      if (t >= GATHER && !released) {
        released = true;
        lights.add(0, 0, 36, C[5], 0.8, 0.3);
        lights.add(0, 0, 12, WHITE, 0.9, 0.08);
        for (let i = 0; i < 16; i++) {
          const a = R.range(0, TAU), sp = R.range(90, 170);
          ps.spawn(P.SPARK, 0, 0, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.3));
        }
        for (let i = 0; i < 14; i++) {
          const a = R.range(0, TAU), sp = R.range(30, 80);
          ps.spawn(R.chance(0.5) ? P.STAR : P.MOTE, 0, 0, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.28, 0.5), R.pick([C[5], C[4], G[4]]), R.range(0.8, 1.4));
        }
      }
      // each rune pops in its turn: a flare, a ring, sparks thrown outward
      for (const r of runes) {
        if (r.popped || t < r.pop) continue;
        r.popped = true;
        const x = Math.cos(r.a) * RR, y = Math.sin(r.a) * RR;
        pops.push({ t, x, y });
        lights.add(x, y, 14, G[5], 0.7, 0.16);
        for (let i = 0; i < 6; i++) {
          const a = r.a + R.range(-0.9, 0.9), sp = R.range(50, 120);
          ps.spawn(P.SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.12, 0.26));
        }
        ps.spawn(P.STAR, x, y, Math.cos(r.a) * 25, Math.sin(r.a) * 25 - 10, R.range(0.22, 0.32), G[4], 1.3);
      }
      ps.update(dt);
      lights.update(dt);
    },
    draw(p) {
      if (t < GATHER) {
        // the point it gathers into
        const k = t / GATHER, r = 1 + 2.5 * k * k;
        p.circle(0, 0, r + 1, C[3]);
        p.circle(0, 0, r, C[6]);
        p.glow(0, 0, 8 + 10 * k, C[5], 0.5 * k);
      } else {
        const since = t - GATHER;
        // a two-frame white hero flash and a quick flare
        if (since < 0.06) {
          p.circle(0, 0, 7, C[3]);
          p.circle(0, 0, 5.5, WHITE);
        }
        if (since < 0.18) flare(p, 0, 0, 18 * (1 - since / 0.18) + 3, 1 - since / 0.18, C);
        // the ring draws itself clockwise from the top, holds, then dithers away
        const sweep = ease.outQuart(clamp(since / DRAW)), fade = clamp(1 - (t - (GATHER + DRAW + HOLD)) / FADE);
        if (fade > 0) {
          const a0 = -Math.PI / 2, a1 = a0 + sweep * TAU;
          p.arc(0, 0, R0 + 1.5, 4, a0, a1, C[2], fade);
          p.arc(0, 0, R0 + 1, 2, a0, a1, G[4], fade);
          p.arc(0, 0, R0 + 0.5, 1, a0, a1, G[5], fade);
          // a hexagram turning slowly inside, each stroke appearing as the sweep gets round
          const spin = t * 1.4, hr = R0 - 5;
          for (let i = 0; i < N; i++) {
            if (sweep < 0.45 + i / (2 * N)) continue;
            const a = spin + (i / N) * TAU, b = a + (2 / N) * TAU;
            p.line(Math.cos(a) * hr, Math.sin(a) * hr, Math.cos(b) * hr, Math.sin(b) * hr, i % 2 ? C[4] : C[5], fade);
          }
          p.glow(0, 0, 20, C[5], 0.2 * fade);
          // the runes light as the sweep passes them and burn until they pop
          for (const r of runes) {
            if (r.popped) continue;
            if (((r.a + Math.PI / 2 + TAU) % TAU) / TAU > sweep) continue;
            const x = Math.cos(r.a) * RR, y = Math.sin(r.a) * RR, hot = r.pop - t < 0.05;
            sigil(p, r.i, x, y, hot ? WHITE : G[4], 1, C[2]);
            p.glow(x, y, 6, G[5], hot ? 0.5 : 0.2);
            if (hot) sparkle(p, x, y, 4, WHITE, G[4], 0.5);
          }
        }
      }
      for (const q of pops) {
        const k = (t - q.t) / 0.2;
        if (k >= 1) continue;
        if (k < 0.4) flare(p, q.x, q.y, 8 * (1 - k / 0.4) + 2, 1 - k / 0.4, G);
        p.ring(q.x, q.y, 2 + 5 * ease.outCubic(k), 1, k < 0.3 ? WHITE : G[4], 1.1 - k);
      }
      ps.draw(p);
      lights.draw(p);
    },
  };
}
