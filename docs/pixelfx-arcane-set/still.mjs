// One still frame of an effect as a PNG, scaled up with hard pixels, on transparency.
//   node tools/still.mjs <id> <out.png> [--t 0] [--scale 4] [--opts JSON]
// For artwork drawn with the painter (backdrops, frames, portraits) rather than animated effects.
import { loadEffect, upscale, save } from "./lib/fxlib.mjs";
import { encodePNG } from "./lib/png.mjs";
import { createFrame, clearFrame, createFx, composite } from "../src/core/index.js";

const [id, out, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : dflt;
};
const t = +flag("t", 0), k = +flag("scale", 4), opts = JSON.parse(flag("opts", "{}"));
const fx = await loadEffect(id);
const [W, H] = fx.meta.size, [OX, OY] = fx.meta.origin;
const frame = createFrame(W, H);
const inst = createFx(fx.mod, { x: OX, y: OY, ...opts });
if (t > 0) inst.update(t);
clearFrame(frame);
inst.draw(frame, "back");
inst.draw(frame, "front");
const rgba = composite(frame, new Uint8ClampedArray(W * H * 4), null, opts.light ?? 1);
save(out, encodePNG(W * k, H * k, upscale(rgba, W, H, k)));
console.log(`${id} t=${t} ${W}x${H} x${k} -> ${out}`);
