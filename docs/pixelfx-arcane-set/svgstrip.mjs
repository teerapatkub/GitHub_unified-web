// A looping effect as one animated SVG: every frame in a PNG strip, stepped through with SMIL, drawn with hard
// pixels. For web pages that show the art as an <img> and cannot run the effect's code (an animated GIF would lose
// the alpha, and ffmpeg is not needed).
//   node tools/svgstrip.mjs <id> <out.svg> [--size 512] [--title "..."]
import { writeFileSync } from "node:fs";
import { loadEffect } from "./lib/fxlib.mjs";
import { encodePNG } from "./lib/png.mjs";
import { createFrame, clearFrame, createFx, composite } from "../src/core/index.js";

const [id, out, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : dflt;
};
const fx = await loadEffect(id);
const { meta } = fx, [W, H] = meta.size, [OX, OY] = meta.origin;
if (!meta.loop) throw new Error(`${id} is not a loop`);
const n = Math.round(meta.duration * meta.fps);
const frame = createFrame(W, H);
const inst = createFx(fx.mod, { x: OX, y: OY });
const strip = new Uint8ClampedArray(W * n * H * 4);
for (let i = 0; i < n; i++) {
  if (i > 0) inst.update(1 / meta.fps);
  clearFrame(frame);
  inst.draw(frame);
  const rgba = composite(frame, new Uint8ClampedArray(W * H * 4), null, 0);
  for (let y = 0; y < H; y++) strip.set(rgba.subarray(y * W * 4, (y + 1) * W * 4), (y * W * n + i * W) * 4);
}
const png = Buffer.from(encodePNG(W * n, H, strip)).toString("base64");
const size = +flag("size", 512), title = flag("title", meta.name);
const values = Array.from({ length: n }, (_, i) => -i * W).join(";");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${size}" height="${Math.round((size * H) / W)}" role="img" aria-label="${title}">
  <title>${title}</title>
  <!-- ${n} frames of pixel art made with pixelfx (${id}), stepped at ${meta.fps} fps -->
  <image href="data:image/png;base64,${png}" x="0" y="0" width="${W * n}" height="${H}" style="image-rendering:pixelated" preserveAspectRatio="none">
    <animate attributeName="x" values="${values}" dur="${meta.duration}s" calcMode="discrete" repeatCount="indefinite"/>
  </image>
</svg>
`;
writeFileSync(out, svg);
console.log(`${id}: ${n} frames -> ${out} (${Math.round(svg.length / 1024)} KB)`);
