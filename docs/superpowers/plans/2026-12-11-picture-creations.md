# Picture Creations (โจทย์สร้างเอง) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "โจทย์สร้างเอง" section to the picture mini game with four sample puzzles, one each at 8×8, 10×10, 16×16 and 32×32, drawn with 16 named colours. They are stored in their own table, ready for player-made puzzles later.

**Architecture:**
- **Storage.** A new table `picture_creations` and a per-player table `picture_creation_progress`. Both are seeded by a new migration from a JSON file. That file is built by running each sample's answer in real Python, the same pattern as the 24 puzzles.
- **API.** A new route file grades with the existing `gradeSubmission` by building a `function` problem from the stored picture. Exact or approximate pass rules come from the row.
- **Client.** The existing play page becomes source-agnostic so the same editor, try-run and submit serve both sections. Pictures 16×16 and up draw on a `<canvas>`.

**Tech Stack:** Node/Express + `pg` (via the mysql2-style `db` wrapper, `?` placeholders), `node:test`, React 19 + Vite, Pyodide, react-i18next.

**Spec:** `docs/superpowers/specs/2026-12-11-picture-creations-design.md`

## Global Constraints

**The 24 official puzzles:**
- They must not change behaviour: same 8-colour palette on their page, same grading, same rewards.
- `server/picture-puzzles/puzzles.json` and migration `202612100001` stay untouched.

**Sizes and colours:**
- Sizes: exactly `8, 10, 16, 32`. Pictures are square.
- The 16 colour names, in this order: `red orange yellow green blue purple black white pink brown gray skin sky navy lime darkgreen`.
- Storage letters: the existing `r o y g b p k w` stay. New ones are `i`=pink, `n`=brown, `a`=gray, `s`=skin, `c`=sky, `v`=navy, `l`=lime, `d`=darkgreen.

**Pass rules:**

| Size | Rule | Pass at |
|---|---|---|
| 8, 10, 16 | `exact` | `pass_percent` 100 |
| 32 | `approx` | `pass_percent` 85 |

- Percent = `passed / total` of the grader's results.
- A whole-program error or timeout never passes.

**Stars:**
- `exact`: existing `starsFor(tokens, par)`.
- `approx`:
  - 3★ if percent ≥ 95 and tokens ≤ par
  - 2★ if percent ≥ 90 and tokens ≤ floor(par × 1.5)
  - otherwise 1★

**First-clear rewards (XP / coins):**

| Size | XP | Coins |
|---|---|---|
| 8 | 15 | 5 |
| 10 | 15 | 5 |
| 16 | 25 | 10 |
| 32 | 40 | 15 |

- Guests get none.
- A replay only raises stars and best percent.

**Grading and safety:**
- Never send `solution_code` from any endpoint.
- Grading only through `server/problemGrader.js` `gradeSubmission`. No new grader. Don't edit `problemGrader.js` or `pythonRunner.js`.
- Submit limits same as `server/pictureRoutes.js`: code ≤ 5000 chars, one check at a time per player, 1500 ms cooldown, grade timeout 5000 ms.

**Code and database rules:**
- Parameterized SQL with `?` only.
- Schema changes only through a migration registered in `server/server.js`.

**Sample puzzles:**
- Each is built from its own `solution`, which must be the first top-level `def color`.
- Drawn with conditions and maths, not a coordinate table.
- Original pictures: no existing characters.

**Text, docs and checks:**
- All new UI text goes in `client/public/locales/{th,en}/translation.json`, written with Python `json.dumps(indent=2, ensure_ascii=False)` and LF endings, as before.
- Before commit: `npm run lint` in `client/`. `npm run test:grader` and `npm run test:submit` in `server/`.
- Write a work log in `project_logs/2026-12-11/HHMM-*.md`.

## Review Focus

1. **A 24-puzzle answer that returns a new colour** such as `"pink"` must still be "not matching" on the server, and "not a colour" in the 24-puzzle try-run. Test in Task 1 (client) and Task 4 (server).
2. **A 32×32 answer at exactly 85%** passes; 84.9% fails. Percent is computed from integers (`passed * 100 >= pass_percent * total`), not rounded floats. Test in Task 2.
3. **An answer that errors on some squares only** counts those squares as wrong but can still pass a 32×32 at ≥ 85%. An answer that never reaches the harness (syntax error, endless loop) fails with the usual message. Test in Task 4.
4. **`/mini-game/creations/:id` with a bad id** (`abc`, `0`, `999`) shows the load error state, not a blank page. The `/mini-game/:lessonId` story redirect must not swallow `/mini-game/creations/...`. Test in Task 6 (route order) and Task 4 (API 404).
5. **The 32×32 try-run in Pyodide** (1024 calls) finishes inside the 3-second preview limit for every sample answer, and the canvas shows wrong squares when "show differences" is on. Check in Task 7's dev-server step.

---

### Task 1: 16 colours in the shared colour rules (server + client)

**Files:**
- Modify: `server/picturePuzzles.js`
- Modify: `client/src/components/picture/pictureGrid.js`
- Test: `client/src/components/picture/pictureGrid.test.js`, `server/tests/picture-creations.test.js` (create)

**Interfaces:**
- Produces (server, `picturePuzzles.js`):
  - `COLORS` stays the 8 names.
  - New `CREATION_COLORS` lists the 16 names in the constraint order.
  - `LETTER` / `COLOR_OF` cover all 16.
  - `casesFromGrid` and `gridFromColors` accept all 16.
- Produces (client, `pictureGrid.js`):
  - `COLORS` stays 8.
  - New `CREATION_COLORS` (16).
  - `COLOR_HEX` gains the 8 new hex values: pink `#FF8DC7`, brown `#8D5A3B`, gray `#8B8D98`, skin `#F6C9A8`, sky `#7CD0FF`, navy `#1E2A78`, lime `#A6E05A`, darkgreen `#1D5E3A`.
  - `colorsFromGrid` reads all 16 letters.
  - `parsePreviewOutput(stdout, allowed = COLORS)` treats a name outside `allowed` as `unknown`.

- [ ] **Step 1: Write failing tests**

Client test `16 colours: unique names, letters and hex; the 24-puzzle preview still rejects new ones`:
```js
assert.equal(CREATION_COLORS.length, 16);
assert.equal(new Set(CREATION_COLORS).size, 16);
assert.deepEqual(CREATION_COLORS.slice(0, 8), COLORS);
assert.ok(CREATION_COLORS.every((c) => /^#[0-9A-F]{6}$/i.test(COLOR_HEX[c])));
assert.deepEqual(colorsFromGrid(['ia', 'dc']), ['pink', 'gray', 'darkgreen', 'sky']);
const out = '__PYSIM_PICTURE__["pink", "red"]';
assert.equal(parsePreviewOutput(out).cells[0].unknown, 'pink');
assert.equal(parsePreviewOutput(out, CREATION_COLORS).cells[0].color, 'pink');
```

Server test in the new `server/tests/picture-creations.test.js`, `the 16 colours round-trip through a stored picture`:
```js
assert.equal(CREATION_COLORS.length, 16);
assert.equal(COLORS.length, 8);
const grid = gridFromColors(CREATION_COLORS, 4);
assert.deepEqual(casesFromGrid(grid).map((c) => c.expected), CREATION_COLORS);
```

Add `tests/picture-creations.test.js` to the end of the `test` script in `server/package.json`.

Each client colour needs a Thai name too. Add `picture.colorName.{pink,brown,gray,skin,sky,navy,lime,darkgreen}` to both locale files:

| name | ไทย |
|---|---|
| pink | ชมพู |
| brown | น้ำตาล |
| gray | เทา |
| skin | สีผิว |
| sky | ฟ้าอ่อน |
| navy | น้ำเงินเข้ม |
| lime | เขียวอ่อน |
| darkgreen | เขียวเข้ม |

English names are the names themselves, capitalised.

- [ ] **Step 2: Run tests, expect FAIL**

- `cd client && node --test src/components/picture/*.test.js` → fails (`CREATION_COLORS` is not exported)
- `cd server && node --test tests/picture-creations.test.js` → fails

- [ ] **Step 3: Implement the exports above**

- [ ] **Step 4: Run tests, expect PASS**

Run both test commands from Step 2, plus `cd server && node --test tests/picture-puzzle.test.js`. Expected: all pass. The 24 puzzles are unaffected.

- [ ] **Step 5: Commit** `feat: 16 named colours for picture creations`

---

### Task 2: Approximate stars and the pass rule

**Files:**
- Modify: `server/pictureStars.js`
- Test: `server/tests/picture-creations.test.js`

**Interfaces:**
- Produces:
  - `passesRule(passed, total, passPercent) -> boolean`: integer comparison `passed * 100 >= passPercent * total`, and false when `total` is 0.
  - `starsForRule(rule, tokens, par, passed, total) -> 1|2|3`: `'exact'` delegates to `starsFor`; `'approx'` applies the constraint table.

- [ ] **Step 1: Write the failing test `pass rule and stars for approx pictures`**

```js
assert.equal(passesRule(870, 1024, 85), false);  // 84.96%
assert.equal(passesRule(871, 1024, 85), true);   // 85.06%
assert.equal(passesRule(63, 64, 100), false);
assert.equal(passesRule(0, 0, 85), false);
assert.equal(starsForRule('approx', 50, 50, 973, 1024), 3);  // 95.0%
assert.equal(starsForRule('approx', 50, 50, 972, 1024), 2);  // 94.9%
assert.equal(starsForRule('approx', 75, 50, 1000, 1024), 2);
assert.equal(starsForRule('approx', 76, 50, 1024, 1024), 1);
assert.equal(starsForRule('approx', 10, 50, 900, 1024), 1);  // 87.9%
assert.equal(starsForRule('exact', 10, 10, 64, 64), 3);
```

- [ ] **Step 2: Run `cd server && node --test tests/picture-creations.test.js`, expect FAIL**
- [ ] **Step 3: Implement both functions in `pictureStars.js` and export them**
- [ ] **Step 4: Run again, expect PASS**
- [ ] **Step 5: Commit** `feat: pass rule and stars for approximate pictures`

---

### Task 3: Sample puzzles, build script, migration

**Files:**
- Create: `server/pictureBuild.js`
- Create: `server/picture-creations/source.js`
- Create: `server/picture-creations/creations.json` (generated)
- Create: `server/scripts/build-picture-creations.js`
- Create: `server/migrate-picture-creations.js`
- Modify:
  - `server/scripts/build-picture-puzzles.js`: use the shared `drawPicture`
  - `server/migrations/versions.js`: add `PICTURE_CREATIONS_VERSION = '202612110001'`
  - `server/migrations/definitions.js`: add `createPictureCreationsMigration`, name `'picture_creations'`
  - `server/server.js`: register it after the picture puzzles migration, same `readFileSync` checksum pattern
- Test: `server/tests/picture-creations.test.js`

**Interfaces:**
- Produces:
  - `drawPicture(solution, size, allowed) -> Promise<string[]>`: colour names row by row, moved from `build-picture-puzzles.js`. Throws if a square errors or is not in `allowed`. The 24-puzzle script passes `COLORS`.
  - `creations.json`: array of entries with these fields:
    - `creation_id`, `theme`, `size`
    - `title_th`, `title_en`, `desc_th`, `desc_en`
    - `starter_code`, `solution_code`
    - `grid`, `par`, `match_rule`, `pass_percent`, `xp_reward`, `coin_reward`
  - Tables:
    - `picture_creations` (columns as the spec's table; `size` CHECK in (8,10,16,32); `match_rule` CHECK in ('exact','approx'); `grid` JSONB; `status` TEXT default 'published')
    - `picture_creation_progress(user_id, creation_id, best_tokens, best_percent SMALLINT, stars SMALLINT, first_cleared_at, updated_at, PK(user_id, creation_id))`
    - RLS enabled and `REVOKE ALL … FROM PUBLIC` on both, as in `migrate-picture-puzzles.js`
  - Seeding inserts rows with explicit `creation_id` 1–4, skipping ids that exist.
  - `creator_user_id` is nullable and references `users(user_id) ON DELETE SET NULL`.

**`source.js`:**
- Exports `CREATIONS` and `STARTER` (`'def color(x, y):\n    return "white"\n'`).
- One entry per size, in this order:

| id | size | theme | title_th / title_en | picture |
|---|---|---|---|---|
| 1 | 8 | food | แตงโม / Watermelon | a triangular slice: darkgreen rind, lime inner rind, red flesh, black seeds, white background |
| 2 | 10 | weather | สายรุ้งหลังฝน / After the Rain | half-circle rainbow bands over sky, a white cloud |
| 3 | 16 | animal | แมวส้ม / Orange Cat | cat face: orange head with triangle ears, pink inner ears and nose, black eyes, white muzzle, sky background |
| 4 | 32 | landscape | ทะเลสาบยามเย็น / Sunset Lake | layered navy/purple/gray mountains, a yellow-orange sun, pink sky bands, a lake with reflected stripes |

- Rules come from size (constraints table).
- `desc_*` says what to draw in one or two sentences and must not give the code.
- No hints.

**Build script:** `scripts/build-picture-creations.js [--check]`:
- Mirrors `build-picture-puzzles.js`: `drawPicture(solution, size, CREATION_COLORS)`, `gridFromColors`, `countTokens` for par.
- Writes JSON with a trailing newline.
- `--check` exits 1 when stale.

- [ ] **Step 1: Write the failing tests**

`creations.json is what source.js builds` (execs the build script with `--check`, as `picture-puzzle.test.js` does).

`every creation: one per size, bilingual, square, its rule, def color first`:
```js
assert.deepEqual(CREATIONS.map((c) => c.size), [8, 10, 16, 32]);
assert.equal(new Set(CREATIONS.map((c) => c.theme)).size, 4);
for (const c of CREATIONS) {
  for (const k of ['title_th', 'title_en', 'desc_th', 'desc_en']) assert.ok(c[k]?.trim());
  assert.equal(c.grid.length, c.size);
  assert.ok(c.grid.every((row) => row.length === c.size));
  assert.equal(c.match_rule, c.size === 32 ? 'approx' : 'exact');
  assert.equal(c.pass_percent, c.size === 32 ? 85 : 100);
  assert.equal(targetFunctionName(c.solution_code), 'color');
  assert.ok(new Set(c.grid.join('')).size >= 3, 'more than a flat picture');
}
```

`every answer matches its own picture with 3 stars; the starter does not pass` (timeout 300_000): for each creation, grade the solution and expect `allPassed` and `starsForRule(...) === 3`. The starter must fail `passesRule`.

- [ ] **Step 2: Run, expect FAIL** (missing files)
- [ ] **Step 3: Implement**
  - Move `drawPicture` into `pictureBuild.js`.
  - Write `source.js` and the build script.
  - Run `node scripts/build-picture-creations.js` to generate the JSON.
  - Write the migration and register it.
- [ ] **Step 4: Run tests, expect PASS**

Run:
```
cd server && node --test tests/picture-creations.test.js tests/picture-puzzle.test.js tests/migrations-startup.test.js
```
Expected: all pass.

- [ ] **Step 5: Commit** `feat: four sample picture creations and their tables`

---

### Task 4: Creations API

**Files:**
- Create: `server/pictureShared.js`
- Create: `server/pictureCreationRoutes.js`
- Modify:
  - `server/pictureRoutes.js`: import the shared pieces instead of defining them
  - `server/server.js`: register next to `registerPictureRoutes` with the same dependencies
- Test: `server/tests/picture-creations.test.js`

**Interfaces:**
- Produces in `pictureShared.js`:
  - `asObject`
  - `cellsFrom(results)`
  - `failureMessage(req, verdict)`
  - `createSubmitGate()`, which returns `{ tryStart(key) -> boolean, finish(key) }`. It holds the current busy-until Map logic with 1500 ms cooldown and the 5000-entry sweep.
  - `MAX_CODE_CHARS = 5000`
  - `GRADE_TIMEOUT_MS = 5000`
- Produces `registerPictureCreationRoutes(app, { db, applyXpRewardToUser, evaluateAchievements, isGuestUserId, logRouteError })`.
- Endpoints:
  - **`GET /api/picture-creations?size=`**
    - `size` is optional. Anything other than 8/10/16/32 → 400.
    - Returns `{ creations: [...] }`, ordered by `size, creation_id`, `status = 'published'` only.
    - Each item has:
      - `id`, `title_th`, `title_en`, `theme`, `size`
      - `grid`, `match_rule`, `pass_percent`, `par`
      - `xp_reward`, `coin_reward`
      - the player's `stars`, `best_percent`, `cleared`
  - **`GET /api/picture-creations/:id`**
    - Returns `{ creation: {...the list fields, desc_th, desc_en, starter_code} }`.
    - Non-integer or unknown id → 404 with `msg(req, 'picture.notFound')`.
  - **`POST /api/picture-creations/:id/submit`**
    - Same 401/400/429 handling as puzzles.
    - Grades with `gradeSubmission({ problem: { test_kind: 'function', test_cases: casesFromGrid(grid), solution_code }, code, lang, timeoutMs: GRADE_TIMEOUT_MS })`.
    - `percent = Math.floor(passed * 100 / total)`.
    - `matched = !verdict.error && passesRule(passed, total, pass_percent)`.
    - Not matched → same shape as puzzles plus `percent`, `pass_percent`.
    - Matched → `{ matched, percent, pass_percent, passed, total, cells, tokens, par, stars, firstClear, xp_reward, currency_reward, best: { stars, tokens, percent }, user, new_achievements }`.
    - Pays inside a transaction exactly like `pictureRoutes.js`, with `INSERT … ON CONFLICT (user_id, creation_id) DO NOTHING`.
    - On replay: `stars = GREATEST`, `best_percent = GREATEST`, `best_tokens = LEAST` (when tokens > 0).

- [ ] **Step 1: Write the failing test `creations API: lists, never sends answers, grades by rule, pays once`**

It uses `createTestDatabase`/`startServer` like `picture-puzzle.test.js`. Timeout 600_000. Assertions:
```js
const list = await server.call('/api/picture-creations', { method: 'GET' });
assert.equal(list.body.creations.length, 4);
assert.doesNotMatch(JSON.stringify(list.body), /solution|def color/);
assert.equal((await server.call('/api/picture-creations?size=16', { method: 'GET' })).body.creations.length, 1);
assert.equal((await server.call('/api/picture-creations?size=64', { method: 'GET' })).status, 400);
for (const bad of ['abc', '0', '999']) assert.equal((await server.call(`/api/picture-creations/${bad}`, { method: 'GET' })).status, 404);
assert.equal((await server.call('/api/picture-creations/1', { method: 'GET' })).body.creation.solution_code, undefined);
```

**Exact 8×8 (id 1):**
- An answer wrong on one square → `matched false`, `passed === 63`.
- The solution → `matched true`, `firstClear true`, coins +5.
- Resubmit → `firstClear false`, coins unchanged.

**Approx 32×32 (id 4):** build answers from the solution by wrapping it:
```
def color(x, y):
    if (x, y) in WRONG: return "<a colour different from the target at that square>"
    return _real(x, y)
```
- `WRONG` is chosen in the test from the stored grid.
- `WRONG` of 153 squares → `percent 85` and `matched true`.
- `WRONG` of 154 squares → `matched false`. (870/1024 → `Math.floor` gives 84.)
- An answer raising `ZeroDivisionError` on exactly 100 squares and correct elsewhere → `matched true`, with those cells `ok: false`.
- `def color(x+1, y)` → `matched false` with a `Line 1`/`บรรทัด 1` message.

**24-puzzle check:** `POST /api/picture-puzzles/1/submit` with `return "pink"` → `matched false` and `passed 0`.

Wait 1600 ms between submits, as the existing test does.

- [ ] **Step 2: Run `cd server && node --test tests/picture-creations.test.js`, expect FAIL** (404s)
- [ ] **Step 3: Implement**
  - Extract `pictureShared.js` first.
  - Re-run `node --test tests/picture-puzzle.test.js` to confirm the refactor changed nothing.
  - Then add the routes.
- [ ] **Step 4: Run both picture test files, `npm run test:grader`, `npm run test:submit`, expect PASS**
- [ ] **Step 5: Commit** `feat: picture creations API`

---

### Task 5: Canvas picture for large grids

**Files:**
- Create: `client/src/components/picture/PictureView.jsx`
- Create: `client/src/components/picture/canvasPaint.js`
- Test: `client/src/components/picture/canvasPaint.test.js`

**Interfaces:**
- Produces:
  - `paintCells(colors, width, wrong, showWrong) -> Array<{ i, fill, overlay }>`. A pure function:
    - `fill` is `COLOR_HEX[name]`, or `null` for an empty square (drawn hatched).
    - `overlay` is true when `showWrong` and `i` is in `wrong`.
  - `PictureView({ colors, width, height, wrong, showWrong = true, label, className })`:
    - Renders `PixelGrid` when `width <= 10`.
    - Otherwise renders a `<canvas>` with `role="img"`, `aria-label={label}`, `style={{ imageRendering: 'pixelated', aspectRatio }}`, and CSS width 100%.
    - The canvas backing size is `width × 8` px, square cells. It is drawn in a `useEffect` from `paintCells`.
    - Overlay squares get a translucent red fill (`rgba(229,72,77,0.65)`) over the colour.
    - Empty squares get a light gray `#e2e8f0` with a darker diagonal.

- [ ] **Step 1: Failing test `paintCells maps names to hex and marks wrong squares only when asked`**

```js
const cells = paintCells(['red', null, 'pink', 'sky'], 2, [1, 3], true);
assert.deepEqual(cells.map((c) => c.fill), [COLOR_HEX.red, null, COLOR_HEX.pink, COLOR_HEX.sky]);
assert.deepEqual(cells.map((c) => c.overlay), [false, true, false, true]);
assert.ok(paintCells(['red'], 1, [0], false).every((c) => !c.overlay));
```

- [ ] **Step 2: Run `cd client && node --test src/components/picture/*.test.js`, expect FAIL**
- [ ] **Step 3: Implement both files**
- [ ] **Step 4: Run again plus `npx eslint src/components/picture`, expect PASS / clean**
- [ ] **Step 5: Commit** `feat: canvas view for large pictures`

---

### Task 6: Creations section on the list page and a shared play page

**Files:**
- Modify:
  - `client/src/pages/PicturePuzzlePage.jsx`
  - `client/src/App.jsx`: add `<Route path="/mini-game/creations/:creationId">` **before** `/mini-game/:lessonId`, rendering `PicturePuzzlePage` with a `kind="creation"` prop
  - `client/public/locales/{th,en}/translation.json`

**Interfaces:**
- Consumes:
  - the Task 4 endpoints
  - `PictureView` (Task 5)
  - `CREATION_COLORS`, `parsePreviewOutput(stdout, allowed)` (Task 1)
- Produces:
  - **`PicturePuzzlePage({ user, onUserRefresh, kind = 'puzzle' })`**
    - With no id param it shows the list.
    - With `puzzleId` or `creationId` it shows `PuzzlePlay` with a source object.
  - **A `SOURCES` map in the page:**
    - `puzzle: { api: '/api/picture-puzzles', key: 'puzzle', listKey: 'puzzles', playPath: (id) => \`/mini-game/play/${id}\`, colors: COLORS, codeKey: 'picture-puzzle-code' }`
    - `creation: { api: '/api/picture-creations', key: 'creation', listKey: 'creations', playPath: (id) => \`/mini-game/creations/${id}\`, colors: CREATION_COLORS, codeKey: 'picture-creation-code' }`
    - `PuzzlePlay` reads everything source-specific from it.
  - **`PuzzlePlay` changes:**
    - The picture size is `puzzle.width/height`, or `creation.size` for both.
    - The metadata line shows chapter + difficulty for puzzles, and size + rule label for creations.
    - The hint button only shows when a hint exists.
    - The palette block lists only the colours used in the target, each with its Thai/English name from `picture.colorName.*` and the name to type.
    - Both pictures use `PictureView`.
    - For size > 10:
      - a "แสดงจุดที่ต่าง / Show differences" toggle (default on) controls `showWrong`
      - the note shows `t('picture.percentMatch', { percent, need })`
    - The try-run uses `source.colors`. For approx creations it reports the percent against `pass_percent`.
    - The success panel shows `percent` for approx.
    - "Next" moves within the same source's list.
  - **List page:** below the 24-box grid, a section `t('picture.creations.title')` with:
    - filter buttons `t('picture.creations.all')` / `8×8` / `10×10` / `16×16` / `32×32`. These filter client-side from one `GET /api/picture-creations`.
    - a grid of cards: `PictureView` thumbnail, title, size badge, rule badge (`t('picture.creations.exact')` or `t('picture.creations.approx', { n: 85 })`), and stars.

**New locale keys:**
- `picture.creations.{title,intro,all,exact,approx,size,empty}`
- `picture.showDifferences`
- `picture.percentMatch`

Thai copy:

| key | Thai |
|---|---|
| title | "โจทย์สร้างเอง" |
| intro | "ภาพหลายขนาดที่ใช้ได้ 16 สี ภาพ 32×32 ผ่านเมื่อตรงตั้งแต่ 85%" |
| exact | "ตรงทุกช่อง" |
| approx | "ใกล้เคียง {{n}}%" |
| percentMatch | "ตรง {{percent}}% (ต้องการ {{need}}%)" |
| showDifferences | "แสดงจุดที่ต่าง" |
| empty | "ยังไม่มีโจทย์ขนาดนี้" |

English: natural equivalents.

- [ ] **Step 1: Make the changes**

The 24-puzzle page must look and behave exactly as before, apart from the new section below the grid.

- [ ] **Step 2: Check the code**

Run `cd client && npm run lint` (only the 11 pre-existing team errors may remain; none in the touched files) and `node --test src/components/picture/*.test.js`.

- [ ] **Step 3: Commit** `feat: creations section and shared play page`

---

### Task 7: Verify in the real app, docs, work log

**Files:**
- Modify: `CONTEXT.md`. Add "โจทย์สร้างเอง": picture puzzles outside the 24 practice levels, any of four sizes, 16 colours, made by the system now and by players later.
- Create: `project_logs/2026-12-11/HHMM-picture-creations.md` (the CLAUDE.md headings)

- [ ] **Step 1: Check on the dev servers** (preview "server" :3001, "client" :5174, signed-in user)

1. `/mini-game` shows the 24 boxes unchanged and the new section with 4 cards. Each filter shows one card.
2. For each creation:
   - The try-run with the sample answer matches. The 32×32 one shows its percent and finishes within the 3-second preview limit.
   - Submitting pays once.
   - Check `picture_creation_progress` and the user's coins in the DB.
   - A second submit pays nothing.
3. On 32×32, change one condition so about 10% of squares go wrong:
   - Toggling "show differences" shows red squares on the canvas.
   - Submitting reports the percent.
4. `/mini-game/creations/999` shows the load error.
5. `/mini-game/1` still redirects to the story stage.
6. At 375 px the 32×32 picture and the editor fit with no horizontal overflow.
7. Switch to English and recheck one creation's text.

- [ ] **Step 2: Run the full checks**

- `cd server && npm test`: the existing `lesson-quiz-secrecy` failure from the team is the only allowed failure
- `npm run test:grader`
- `npm run test:submit`
- `cd client && npm test`

- [ ] **Step 3: Write `CONTEXT.md` and the work log, listing what was tested**

- [ ] **Step 4: Commit** `docs: picture creations glossary and work log`
