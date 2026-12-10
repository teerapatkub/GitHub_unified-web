# Mini Game Hub + Pixelthon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/mini-game` becomes a hub of game covers; the picture game becomes "Pixelthon" with its own home (levels / online), an online page with a create button, and a coming-soon create page.

**Architecture:** Client only. A small registry (`client/src/data/miniGames.js`) lists the games; a `GameCover` component shows a cover image with a built-in fallback. `PicturePuzzlePage.jsx` keeps the list and play code but splits the list into a `levels` view and an `online` view. New routes sit under `/mini-game/picture/*`; play routes keep their URLs.

**Tech Stack:** React 19, React Router, react-i18next, Tailwind, lucide-react, `node --test` for client unit tests.

**Spec:** `docs/superpowers/specs/2026-12-11-mini-game-hub-design.md`

## Global Constraints
- Cover shows icon + name only — no chapter, no progress.
- Name: `Pixelthon` (en) / `พิกเซลทอน` (th), as i18n text, never baked into the image.
- Icon file: `client/public/mini-games/pixelthon.png`; until it exists (or if it fails to load) show the fallback: lucide `Palette` icon on a navy→purple gradient tile.
- Routes: `/mini-game` hub · `/mini-game/picture` home · `/mini-game/picture/levels` · `/mini-game/picture/online` · `/mini-game/picture/create`. `/mini-game/play/:puzzleId` and `/mini-game/creations/:creationId` keep their URLs.
- `/mini-game/:lessonId` (numeric) must still redirect to `/story/:lessonId`.
- The 24 levels look and behave as before; every page scrolls (not in `isCodingWorkspace`).
- All user text through `t()` in both `th` and `en` locales (the client test "no Thai text outside comments and translation files" must not gain new offenders).
- Work on `main`, no commits unless the user asks.

## Review Focus
1. A cover image that 404s must show the fallback, not a broken-image icon — Task 2 test on `coverSrcOrFallback` state via `GameCover` error handler (checked in the browser in Task 3).
2. Back links from play pages go to the page the player came from (levels vs online), not the hub — Task 2 `SOURCES[*].backPath`.
3. New static routes must not be swallowed by `/mini-game/:lessonId` — Task 1 registry test + Task 3 browser check of `/mini-game/1`.
4. English UI on every new page — Task 3 browser check.
5. Mobile 375px: hub, home, online page have no horizontal overflow — Task 3 browser check.

---

### Task 1: Game registry

**Files:**
- Create: `client/src/data/miniGames.js`, `client/src/data/miniGames.test.js`

**Interfaces:**
- Produces: `export const MINI_GAMES = [{ id: 'pixelthon', path: '/mini-game/picture', icon: '/mini-games/pixelthon.png', nameKey: 'miniGames.pixelthon.name' }]`

- [ ] **Step 1: Write the failing test** `miniGames.test.js`:
  - `MINI_GAMES` has an entry with `id === 'pixelthon'` and `path === '/mini-game/picture'`.
  - every `id` is unique; every `path` starts with `/mini-game/` and its second segment is not all digits (`!/^\d+$/`), so it never collides with the story-stage redirect.
- [ ] **Step 2:** `node --test src/data/miniGames.test.js` → FAIL (module missing).
- [ ] **Step 3:** create `miniGames.js` with the value above and a header comment: add a game = add an entry.
- [ ] **Step 4:** same command → PASS.

### Task 2: Pages and the cover component

**Files:**
- Create: `client/src/components/miniGames/GameCover.jsx`, `client/src/pages/MiniGameHub.jsx`, `client/src/pages/PixelthonHome.jsx`, `client/src/pages/PixelthonCreate.jsx`
- Modify: `client/src/pages/PicturePuzzlePage.jsx`, `client/public/locales/{th,en}/translation.json`

**Interfaces:**
- Consumes: `MINI_GAMES` (Task 1).
- Produces: `GameCover({ src, size = 'lg' | 'md' })` — `<img>` with `onError` → fallback tile; `PicturePuzzlePage` prop `view: 'levels' | 'online'` (default `'levels'`); `SOURCES.puzzle.backPath = '/mini-game/picture/levels'`, `SOURCES.creation.backPath = '/mini-game/picture/online'`.

- [ ] **Step 1:** `GameCover` — square rounded tile; `useState(false)` `failed`; render `<img alt="" onError={() => setFailed(true)}>` unless failed, else the fallback (`Palette` icon, `bg-gradient-to-br from-[#1E2A78] to-[#6B2FA8]`). Decorative image (`alt=""`); the name next to it is the label.
- [ ] **Step 2:** `MiniGameHub` — heading `miniGames.title`, grid of `Link` cards from `MINI_GAMES` (cover + `t(nameKey)` only).
- [ ] **Step 3:** `PixelthonHome` — back link to `/mini-game`, big cover, name, `picture.listIntro` text, two large links: `miniGames.pixelthon.levels` → `/mini-game/picture/levels`, `miniGames.pixelthon.online` → `/mini-game/picture/online`, each with a one-line description (`levelsHint`, `onlineHint`).
- [ ] **Step 4:** `PicturePuzzlePage`:
  - `PuzzleList` no longer renders `<CreationList />`; its heading becomes `miniGames.pixelthon.levels` with a back link to `/mini-game/picture`.
  - new `OnlineList`: back link to `/mini-game/picture`, heading `miniGames.pixelthon.online`, a `+ สร้าง` link (`miniGames.pixelthon.create`) to `/mini-game/picture/create`, then the existing `CreationList` body.
  - default export: play page when an id param exists (unchanged), else `view === 'online' ? <OnlineList/> : <PuzzleList/>`.
  - play page back link uses `source.backPath`.
- [ ] **Step 5:** `PixelthonCreate` — back link to `/mini-game/picture/online`, heading `miniGames.pixelthon.createTitle`, text `miniGames.pixelthon.comingSoon`.
- [ ] **Step 6:** locale keys under `miniGames` in both files: `title` (มินิเกม / Mini games), `pixelthon.name` (พิกเซลทอน / Pixelthon), `pixelthon.levels` (เล่นด่าน / Levels), `pixelthon.levelsHint`, `pixelthon.online` (เล่นออนไลน์ / Play online), `pixelthon.onlineHint`, `pixelthon.create` (สร้าง / Create), `pixelthon.createTitle`, `pixelthon.comingSoon`, `back`. Check `miniGames` is not already a key (it is at line ~1161: inspect and nest under a new key `miniGameHub` if it is taken).
- [ ] **Step 7:** `npx eslint` on the touched files → 0 errors.

### Task 3: Routes, docs, browser check

**Files:**
- Modify: `client/src/App.jsx`, `client/src/config/routeTitles.js` (if titles are keyed by path), `CONTEXT.md`

- [ ] **Step 1:** routes (all before `/mini-game/:lessonId`, all `requireStudent`): `/mini-game` → `MiniGameHub`; `/mini-game/picture` → `PixelthonHome`; `/mini-game/picture/levels` → `PicturePuzzlePage view="levels"`; `/mini-game/picture/online` → `PicturePuzzlePage view="online"`; `/mini-game/picture/create` → `PixelthonCreate`.
- [ ] **Step 2:** `CONTEXT.md`: add **Pixelthon / พิกเซลทอน** (the picture mini game; levels = the 24 practice puzzles; online = picture creations) and **หน้ารวมมินิเกม**.
- [ ] **Step 3:** client `npm test` → only the 5 known pre-existing failures; `npm run lint` → no new errors.
- [ ] **Step 4:** dev server: hub shows one cover with fallback icon; home → both buttons; levels shows 24 boxes and scrolls; online shows 4 cards + create button; create page; play page back links; `/mini-game/1` → `/story/1`; 375px no overflow; English text.
- [ ] **Step 5:** work log `project_logs/2026-12-11/HHMM-mini-game-hub.md`.
