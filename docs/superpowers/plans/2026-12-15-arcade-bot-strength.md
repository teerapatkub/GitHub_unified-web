# Arcade bots: strength per level, real item use, visible debuffs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bots differ clearly by room level, buy and use items against whoever threatens them (players included), and a debuff on any opponent is visible on its card.

**Architecture:**
- Per-level numbers live in `shared/arcadeConfig.json`.
- Bot decisions stay in `server/arcade/bot-ticker.js`, and typing stays in `server/arcade/bot-coder.js`.
- The shop poll already returns each opponent's active effects (`shop-api.js` → `opponents[].effects`). The client stores them as `opponent.serverEffects`, so the card change is client-only.
- `scripts/arcade-tests/bot-balance-sim.js` measures the result against fixed reference players.

**Tech Stack:** Node/Express, `node --test`, React 19, PostgreSQL test DB via `arcadeFixture`.

**Spec:** `docs/superpowers/specs/2026-12-15-arcade-bot-strength-design.md`

## Global Constraints

**Levels and config**
- Levels are `easy`, `medium`, `hard` only.
- A room still stored as `default` uses the `easy` values.
- Remove `botSkillByDifficulty.default`.
- No hardcoded numbers in code. Per-level values go in `shared/arcadeConfig.json`, each with a `_…Comment` key like the existing ones.

**Targeting and items**
- Players get no extra targeting weight for being human.
- Keep the existing rules:
  - no attacking someone who already submitted;
  - no attacking someone already under a debuff;
  - revenge on whoever hit the bot;
  - bots never buy AI Helper;
  - `maxInventory`.
- The card shows the effect type and seconds left only. Never another player's code.

**Text and process**
- Visible text goes through `translations.js` (th + en). No Thai outside translation files (`hardcodedText.test.mjs`).
- Before finishing, run:
  - `npm run test:arcade` and `npm run test:arcade-state` in `server/` (TEST_DATABASE_URL = `pyarena_arcadefix_test`);
  - `npm run sim:bots`;
  - client `npm run lint` and `npm test`.

## Review Focus

1. **A bot's target leaves mid-tick** (eliminated, submitted or already debuffed): the bot skips its turn. It does not throw and does not pick an invalid target.
   - Covered by the Task 3 test "no typing opponent means no target".
2. **The leader has no one above it, and the last player has no one below:** the direction falls back to the other side.
   - Covered by Task 3.
3. **A bot has cash below its reserve or a full bag:** the purchase guarantee buys nothing.
   - Covered by Task 4.
4. **Under Backspace Lock a bot finishes while a typo is still in:** it sends the draft as is (existing behaviour, graded on what it typed).
   - Covered by Task 2.
5. **A debuff on an opponent expires between polls:** the badge disappears without a new poll, because `expiresAt` is local time.
   - Covered by Task 1's helper test.

---

### Task 1: Debuff badge on opponent cards

**Files:**
- Create: `client/src/pages/Arcade/opponentDebuffs.js`, `client/src/pages/Arcade/opponent-debuffs.test.js`
- Modify: `client/src/pages/Arcade/widgets/BattleRoyaleGameplayView.jsx` (opponent card, around the progress bar)
- Modify: `client/src/pages/Arcade/translations.js`

**Interfaces:**
- Produces: `activeDebuffs(serverEffects, now) -> [{ type, secondsLeft }]`
  - Keeps effects with `expiresAt > now`.
  - Excludes self buffs: `shield`, `scoreMultiplier`, `aiHelper`.
  - `secondsLeft = Math.ceil((expiresAt - now) / 1000)`.
  - Sorted by `secondsLeft` descending.

- [ ] **Step 1: Write the test**
  - `activeDebuffs([{type:'capsLockLock',expiresAt:5600}], 1000)` returns `[{type:'capsLockLock',secondsLeft:5}]`.
  - An expired effect (`expiresAt <= now`) is dropped.
  - `shield` is dropped.
  - `undefined` input returns `[]`.
- [ ] **Step 2: Run and see it fail**
  - Run: `node --test src/pages/Arcade/opponent-debuffs.test.js` in `client/`.
  - Expected: module not found.
- [ ] **Step 3: Implement the helper**
- [ ] **Step 4: Render the badge on the card**
  - On the opponent card, under the name, render one badge per active debuff: the item's existing display name, then `{{seconds}}s`. Add translation key `debuffSecondsLeft` with the text "{{name}} {{seconds}} วิ" (th) and "{{name}} {{seconds}}s" (en).
  - Item display names: use the same source `SpectatorPanel.jsx`'s `debuffName` uses.
  - While a stopping or typing debuff is active, the bot's progress bar uses `bg-pysim-warning-strong` instead of `bg-pysim-accent-strong`.
  - Badge styling: the existing `bg-pysim-accent-container text-pysim-accent-strong` badge from `SpectatorPanel`.
  - The card must re-render every second. If the view does not already tick, reuse the round timer prop.
- [ ] **Step 5: Run the test, `npm run lint` and `npm test` in `client/`.** Expected: the new test passes, and the only failure is the pre-existing `CompetitiveLessonTopics.jsx` Thai-text check.

### Task 2: Backspace Lock bites bots

**Files:**
- Modify: `server/arcade/bot-coder.js` (`typingStep`)
- Modify: `server/arcade/bot-ticker.js` (`SLOWS_TYPING`)
- Test: `server/tests/arcade-bot-coder.test.js`

- [ ] **Step 1: Write test** "under Backspace Lock a bot makes more typos and keeps them until the lock ends"
  - Seeded random, accuracy 0.9, a 40-character plan.
  - Type 30 steps with `backspaceLock`. Expect `plan.text !== plan.insert.slice(0, plan.text.length)`, meaning at least one typo is kept.
  - Then type without effects until `'done'`. Expect `draftOf(plan)` to equal the intended answer.
- [ ] **Step 2: Run and see it fail**
  - Run: `node --test tests/arcade-bot-coder.test.js`.
  - Expected: the first assertion fails, because with no typo nothing is kept.
- [ ] **Step 3: Implement**
  - In `typingStep`, the typo chance for a letter is `(1 - accuracy)` while `backspaceLock` is active, instead of `(1 - accuracy) * 0.3`.
  - Add `backspaceLock` to `SLOWS_TYPING`, so a bot types carefully at half speed.
- [ ] **Step 4: Run** `tests/arcade-bot-coder.test.js` and `tests/arcade-bots.test.js`. Expected: all pass.

### Task 3: Bots target by the elimination line

**Files:**
- Modify: `server/arcade/bot-ticker.js` (`pickTarget`, and its call in `useForBot`)
- Modify: `server/arcade/phase-finalizer.js` (export `ARCADE_ELIMINATE_COUNT`)
- Test: `server/tests/arcade-bot-targeting.test.js` (new, pure unit test; export `pickTarget` for it)

**Interfaces:**
- `pickTarget(player, opponents, memory, profile, now, phase, cut)`
  - `opponents` are the alive others: rows with `score`, `id`, `user_name`, `has_submitted`, `participant_kind`, `bot_state`, `attack_effects`.
  - `cut` is this round's `ARCADE_ELIMINATE_COUNT[round]`, clamped to `alive - 1`.
  - Returns an opponent row or `null`.

**Algorithm:**
1. Rank every alive player, the bot included, by score descending, then by id. `line = alive.length - cut`, so ranks `< line` are safe.
2. Find the eligible opponents with the existing "typing" filter.
3. Score each eligible opponent:
   - closeness: `1 / rankDistance`;
   - plus `0.5` if it is on the preferred side. A bot at rank `>= line` prefers opponents above it. A safe bot prefers opponents below it.
   - plus `profile.vengeance` if it is `memory.revengeTarget`.
4. Highest score wins; ties go to the lower id.
5. If `cut` is 0 (round 1, or no cut), the preferred side is "above".

- [ ] **Step 1: Write tests**
  - **A safe bot hits its chaser.** Four alive, `cut = 2`. Scores: bot 300, A 400, human 250, B 100. The bot (rank 1, safe) picks the human (rank 2, just below). It does not pick A.
  - **A bot under the line hits the last safe player.** Same table. Bot B (rank 3) picks the human (rank 2, the last safe), not A.
  - **No preference for humans.** Swap the human for a bot with the same score. The pick is the same seat.
  - **Revenge.** With `revengeTarget = 'A'` and vengeance 1, the safe bot picks A.
  - **No typing opponent means no target.** Everyone has submitted, so the result is `null`.
  - **Edge ranks.** The leader with nobody below that is typing picks someone above, and vice versa.
- [ ] **Step 2: Run and see it fail**
  - Run: `node --test tests/arcade-bot-targeting.test.js`.
  - Expected: fails (wrong picks, or the export is missing).
- [ ] **Step 3: Implement and pass `cut` from `useForBot`.** It reads the round from `room.phase`.
- [ ] **Step 4: Run** the new test and `tests/arcade-bots.test.js`. Expected: all pass. If an existing test such as "a saved revenge target outranks the score leader" encodes the old score-gap rule, update its expectation to the new rule and say so in the work log.

### Task 4: Bots buy items when they have cash

**Files:**
- Modify: `server/arcade/bot-ticker.js` (`buyForBot`)
- Modify: `shared/arcadeConfig.json` (`botItemsByDifficulty`)
- Test: `server/tests/arcade-bot-targeting.test.js` (same pure-unit file; export `buyForBot`)

**Interfaces:**
- `config.botItemsByDifficulty = { easy: { buyChance, aggressionScale }, medium: {...}, hard: {...} }`
  - Starting values: easy `{0.5, 0.6}`, medium `{1, 1}`, hard `{1, 1.3}`. Task 5 tunes them.
- `buyForBot(player, state, profile, random, { participants, memory, phase, difficulty })`

**Rules:**
- **Scaling:** `offerValue` uses `profile.aggression * aggressionScale`. `useForBot`'s use gate uses the same scaled value.
- **Purchase guarantee:** once per shop phase, roll `random() < buyChance` and store the result as `memory.buyRoll = { phase, yes }`.
  - It applies only when that roll is yes, nothing has been bought yet this phase (`memory.boughtPhase !== phase`), and no option clears the 0.25 threshold.
  - Then the bot buys the highest-valued affordable item with value `> 0`, after the reserve.
- **Recording:** set `memory.boughtPhase = phase` on every purchase.

- [ ] **Step 1: Write tests**
  - **A shy bot buys in a medium room.** SyntaxPro profile (aggression 0.3), cash 500, `SHOP_1`, medium. Over 8 calls with a seeded random, it buys exactly one item, and that item is not `aiHelper`.
  - **Not when it can't afford it.** Cash 100 means no purchase.
  - **Not when the bag is full.** A full inventory means no purchase.
  - **Easy buys less often than hard.** Over 200 seeded shop phases for the same profile, easy buys fewer than hard.
- [ ] **Step 2: Run and see it fail**
- [ ] **Step 3: Implement.** Pass `difficulty: room.difficulty` at the `buyForBot` call site. A legacy `default` room maps to `easy`.
- [ ] **Step 4: Run** the unit file and `tests/arcade-bots.test.js` (especially "a cautious leader buys a shield and no bot ever buys AI Helper"). Expected: pass.

### Task 5: Strength per level, with the sim as evidence

**Files:**
- Modify: `shared/arcadeConfig.json`
  - Add `botSpeedByDifficulty`, a keystroke-time multiplier. Starting values: easy 1.3, medium 1, hard 0.75.
  - Tune `botSkillByDifficulty` and delete its `default` row.
- Modify: `server/arcade/bot-ticker.js`
  - `answerKeystrokeMs` multiplies by `botSpeedByDifficulty[level]`.
  - `decideChoice` think time multiplies by the same value.
  - Each `|| config.botSkillByDifficulty.default` fallback becomes `.easy`.
- Modify: `server/arcade/phase-finalizer.js` (the same fallback in `synthesizeBotRound`)
- Modify: `server/scripts/arcade-tests/bot-balance-sim.js`
  - Drop the `default` rows from `BEFORE` and `POOLS`.
  - Apply the speed multiplier in `keystrokeMs`.
  - Add a beat-rate table that fails the run when it misses its targets.
- Test: `server/tests/arcade-bot-skill.test.js` (the existing "easy room lower than hard"; add: "a legacy default room plays bots at easy strength")

**Reference players.** One round's score, using the human formula `pass*100 + quality + pass*time*100`, where time is the share of the round left:

| Name | Pass | Quality | Sends at |
|---|---|---|---|
| idle | 0 | 0 | never |
| half | 0.5 | 60 | 45 s |
| correctSlow | 1 | 80 | 50 s |
| correctFast | 1 | 95 | 20 s |

**Targets.** Each row draws 4 bots from different personas per simulated round:

| Level | Measure | Target |
|---|---|---|
| easy | share of bots that beat **half** | ≤ 35% |
| easy | share of rounds where at least one bot beats **idle** | ≥ 95% |
| medium | share of bots that beat **correctSlow** | 40–60% |
| hard | share of rounds where the best of 4 bots beats **correctFast** | 25–50% |

- [ ] **Step 1: Write the new test**
  - A room with `difficulty = 'default'` yields the same skill object as `easy`. Assert through the exported fallback helper `skillFor(difficulty)`, which replaces the three inline fallbacks.
- [ ] **Step 2: Run and see it fail**
- [ ] **Step 3: Implement**
  - Add `skillFor(difficulty)` and `speedFor(difficulty)` to `bot-coder.js` (exported), and use them at every call site.
  - Add the sim table.
- [ ] **Step 4: Tune**
  - Run `npm run sim:bots`.
  - Adjust `botSkillByDifficulty`, `botSpeedByDifficulty` and `botItemsByDifficulty` until every target row passes.
  - The existing round-kind table must stay within its 15% band.
  - Record the final table in the work log.
- [ ] **Step 5: Run** `tests/arcade-bot-skill.test.js`, `tests/arcade-bots.test.js`, `npm run test:arcade-state` and `npm run test:arcade`. Expected: all pass.

### Task 6: Live check and work log

- [ ] **Start the servers** with `preview_start` `arcade-audit` and `client`.
- [ ] **Full medium match**, played as `arc_tester_c` in the browser with 3 bots and no phase skipping. Check:
  - **A badge appears** on a bot's card after using an item on it, and its bar turns the warning colour.
  - **Bots buy in every shop.** Every bot with cash above its reserve buys something, checked in `arcade_shop_states` or `fullmatch.cjs` logging.
  - **A bot hits the player.** While the player sits next to the line and has not submitted, a bot hits the player at least once.
- [ ] **Stop the servers** and write `project_logs/2026-12-15/HHMM-บอท-arcade-เก่งตามระดับ-ใช้ไอเทม.md`, with the sim table and the scenarios above.
