# pixelfx (vendored)

`core/` and `fx/arcane/_lib.js` are copied unchanged from [pixelfx](https://github.com/patch-gg/pixelfx)
at commit `5294518` (MIT License, Copyright (c) 2026 Patch and Hugo Duprez; see `LICENSE`).
They are excluded from ESLint so they stay byte-for-byte as upstream.

`fx/arcane/realm-sigil.js` is PyArena's own effect, written with pixelfx for the legendary
Arcane Realm cosmetic set (2026-11-23). The same set's theme art, frame and profile picture
were drawn with pixelfx too and live as images in `server/seed-assets`; their
source files and how to re-render them are in `docs/pixelfx-arcane-set/`.

`play.js` is the bridge to the site's effect layer (`../fxLayer.js`): it runs a pixelfx
effect into a small canvas each frame and draws it, scaled up with hard pixels, as one
particle. `../clickBursts.js` imports it lazily, so the code only downloads for players
who wear an effect made with pixelfx.

Updating: copy `src/core/*.js` and `src/fx/arcane/_lib.js` from a newer pixelfx, then
check that `realm-sigil.js` still renders the same.
