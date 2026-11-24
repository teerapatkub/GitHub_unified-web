// Plays pixelfx effects on the site's effect layer (README.md here).
//
// A pixelfx effect draws into small pixel buffers in its own coordinates. Each
// one becomes a single particle on the layer: every frame it steps the effect,
// composites the buffers into an offscreen canvas the size of the effect, and
// draws that canvas scaled up with hard pixels, centred on the effect's origin.
import { createFrame, clearFrame, createFx, composite } from './core/index.js';
import * as realmSigil from './fx/arcane/realm-sigil.js';
import { particle } from '../fxLayer.js';

function pixelfxParticle(mod, x, y, { scale = 2, light = 0.35, delay = 0, options = {} } = {}) {
  const [W, H] = mod.meta.size;
  const [OX, OY] = mod.meta.origin;
  const frame = createFrame(W, H);
  const fx = createFx(mod, { x: OX, y: OY, ...options });
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c2 = canvas.getContext('2d');
  const image = c2.createImageData(W, H);
  return particle({
    x, y, delay, life: mod.meta.duration, fadeIn: 0, fadeOut: 0, cull: false,
    onUpdate: (p, dt) => fx.update(dt),
    render: (ctx) => {
      clearFrame(frame);
      fx.draw(frame);
      // light is the glow strength: kept low, since additive light only
      // whitens a light page
      composite(frame, image.data, null, light);
      c2.putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(canvas, -OX * scale, -OY * scale, W * scale, H * scale);
    },
  });
}

let seed = 1;

// Arcane Realm click: one sigil where the click was. A new seed each time, so
// the sparks never fall the same way twice.
export function arcaneSigil(layer, x, y) {
  seed += 1;
  layer.add(pixelfxParticle(realmSigil, x, y, { options: { seed } }));
}

// Arcane Realm double click: three sigils open round the click in turn.
export function arcaneSigilTriad(layer, x, y, { reduced } = {}) {
  if (reduced) {
    arcaneSigil(layer, x, y);
    return;
  }
  [[0, -34, 0], [-38, 22, 0.12], [38, 22, 0.24]].forEach(([dx, dy, delay]) => {
    seed += 1;
    layer.add(pixelfxParticle(realmSigil, x + dx, y + dy, { delay, options: { seed } }));
  });
}
