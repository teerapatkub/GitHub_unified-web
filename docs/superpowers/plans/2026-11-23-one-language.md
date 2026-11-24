# One Language Across the Site — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เลือกไทยแล้วทั้งเว็บฝั่งผู้เรียนเป็นไทย เลือกอังกฤษแล้วเป็นอังกฤษ ครอบคลุมปุ่ม ป้าย terminal ข้อความจาก server Lumi เนื้อหาบทเรียน แบบทดสอบ แบบวัดระดับ แบบสำรวจ และเนื้อเรื่องมินิเกม

**Architecture:**
- **Client:** ข้อความทั้งหมดผ่าน `t()` ของ react-i18next ยกเว้น Arcade ที่ใช้ `pages/Arcade/translations.js` ของตัวเอง และมีเทสสแกนกันข้อความหลุด
- **Server:** รู้ภาษาจาก header `X-PyArena-Lang` ผ่าน `requestLang(req)` แล้วตอบด้วยแค็ตตาล็อก `server/i18n/messages.js`
- **เนื้อหาในฐาน:** ได้คอลัมน์ `_en` จาก migration แบบ versioned ที่อ่านไฟล์คำแปลใน `server/content-en/` และ client เลือกภาษาตอน render

**Tech Stack:** React 19 + Vite, react-i18next, Node/Express, PostgreSQL (`pg` ผ่าน wrapper `?`), `node:test`

**Spec:** `docs/superpowers/specs/2026-11-23-one-language-design.md`

## Global Constraints
- **ภาษา:** ภาษาที่รองรับคือ `'th'` และ `'en'` เท่านั้น ค่าอื่นหรือไม่มีค่าให้เป็น `'th'`
- **หน้าแอดมิน:** `client/src/admin/*` คงเป็นไทย ไม่แปลง และ route ของแอดมินฝั่ง server ก็คงไทย
- **สิ่งที่ห้ามแปล:**
  - `starter_code`, `solution_code`, `test_cases`, `correct_answer`
  - string literal ในโค้ด และข้อความที่โปรแกรมต้องพิมพ์ออกมา
- **ข้อความดิบของ Python:** คงเป็นอังกฤษทั้งสองโหมด
- **Fallback:** ไม่มีคำแปลให้แสดงอีกภาษา ไม่ใช่ช่องว่าง (`pickLocalized` ใน `client/src/utils/problemText.js`)
- **คำที่ไม่แปล:** Lumi, PySim, PyArena, Debug Lab, Arcade, Competitive, Competitive Arena, Challenge, ชื่อฟังก์ชันและคีย์เวิร์ด Python
- **Schema:** แก้ผ่าน migration ใหม่ที่ลงทะเบียนใน `server/migrations/versions.js` + `definitions.js` + รายการ `applicationMigrations` ใน `server/server.js`
  - ห้ามแก้ migration ที่ apply แล้ว และห้ามแก้ `seed-content.sql`
- **Query:** ทุกตัวใช้ `?` placeholder
- **ไฟล์:** ไฟล์ใน repo เป็น CRLF ให้แก้ด้วย Edit/Write ไม่ใช้ heredoc ของ shell กับข้อความที่มี backslash
- **API:** ฟิลด์ไทยเดิมของทุก API คงชื่อและค่าเดิม ฟิลด์อังกฤษเพิ่มเป็น `<field>_en`
- **ไฟล์ของ Person 1 / Person 2 ที่แตะ:** ต้องบันทึกใน `docs/handoff-to-person-1.md`
  - Person 1: บทเรียน แบบฝึกหัด Pyodide มินิเกม
  - Person 2: Competitive, mailbox
- **ทุกรอบ:**
  - มี work log `project_logs/2026-11-2x/HHMM-*.md`
  - ผ่าน `npm run lint` + `npm test` ใน `client/`
  - ผ่าน `npm test` ใน `server/` ด้วย `TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/postgres` (container `pyarena-test-db`)

## Review Focus
1. **สลับภาษากลางหน้า:** ขณะอยู่ในหน้าบทเรียนหรือหน้าเขียนโค้ด ข้อความต้องเปลี่ยนทันทีโดยไม่ต้องโหลดใหม่ และโค้ดหรือแชทที่พิมพ์ไว้ต้องไม่หาย
   - ทดสอบใน Task 17 (browser)
2. **ตอบแบบทดสอบถูกในโหมด EN:** ต้องได้คะแนน ทั้งแบบเลือกตอบและแบบเติมคำที่คำตอบเป็นไทย
   - ทดสอบใน Task 16 (`english-quiz-grades` test) และ Task 17
3. **ภาษาของคำแนะนำ Arcade ที่ cache ไว้:** ผู้เล่น EN ขอคำแนะนำของรอบที่ผู้เล่น TH ขอไปก่อนแล้ว ต้องได้ภาษาอังกฤษ ไม่ใช่ของที่ cache ไว้เป็นไทย
   - ทดสอบใน Task 14
4. **คำขอที่ไม่มี header ภาษา:** client เก่าที่ cache ไว้ หรือคำขอจาก bot / งานเบื้องหลัง ต้องได้ไทยเหมือนเดิม และไม่ error
   - ทดสอบใน Task 10
5. **เนื้อหาที่แอดมินเพิ่มหลัง migration:** ไม่มี `_en` ในโหมด EN ต้องแสดงไทย ไม่ใช่ช่องว่าง
   - ทดสอบใน Task 15 (`contentText` fallback) และ Task 16 (migration ไม่ทับค่าที่มี)

---

## รอบ 1 — ข้อความ UI และ terminal ฝั่ง client

### Task 1: เทสกันข้อความหลุด + รายการคำที่ไม่แปล

**Files:**
- Create: `client/src/i18n/hardcodedText.test.mjs`
- Create: `client/src/i18n/pendingFiles.js` (รายการไฟล์ที่ยังไม่ได้แปลง จะลดลงทุก task)
- Create: `client/src/i18n/keyParity.test.mjs`
- Modify: `CONTEXT.md` (หัวข้อใหม่ "คำที่ไม่แปล")

**Interfaces:**
- Produces:
  - `PENDING_FILES: string[]` (path เทียบกับ `client/src`) ใน `pendingFiles.js`
  - กติกาว่าไฟล์จะออกจากรายการนี้ได้ ต้องสแกนผ่าน
  - คอมเมนต์ `// i18n-ignore` ท้ายบรรทัด ยกเว้นบรรทัดนั้นได้ เช่น คำค้นธีมใน `fx/ambientScenes.js` และ `themes/shopPalette.js` ที่ใช้จับคู่ชื่อไทย ไม่ได้แสดงผล

- [ ] **Step 1: Write the failing tests**
  - `hardcodedText.test.mjs`:
    - เดินทุก `.js`/`.jsx` ใน `client/src` ยกเว้น `admin/`, `*.test.mjs`, `pages/Arcade/translations.js`, `fx/pixelfx/` และไฟล์ใน `PENDING_FILES`
    - `test('no Thai text outside comments and translation files')`: assert ว่าไม่มีบรรทัดที่ไม่ใช่คอมเมนต์และมี `/[฀-๿]/` ยกเว้นบรรทัดที่มี `i18n-ignore`
    - `test('no bare English text nodes in JSX')`: regex `/>\s*[A-Za-z][A-Za-z ,.'!?…-]{2,}\s*</` บนบรรทัดของ `.jsx` ยกเว้นคำในรายการไม่แปล (export `KEEP_ENGLISH` จากไฟล์เทส)
    - `test('pending list only names files that still need work')`: ทุกไฟล์ใน `PENDING_FILES` ต้องยังมีบรรทัดที่สแกนเจอ กันรายการค้างหลังแปลงเสร็จ
  - `keyParity.test.mjs`: flatten key ของ `public/locales/th/translation.json` กับ `en/translation.json` แล้ว `assert.deepEqual(sorted(th), sorted(en))`
- [ ] **Step 2:** ตั้ง `PENDING_FILES` เป็นทุกไฟล์ที่สแกนเจอวันนี้ (63 ไฟล์ข้อความไทย + ไฟล์ที่มี text node อังกฤษ) แล้วรัน `cd client; node --test src/i18n/` ต้อง PASS ทั้งหมด
  - ถ้า keyParity fail แปลว่าไฟล์แปลขาด key อยู่แล้ว ให้เติม key ที่ขาด
- [ ] **Step 3:** เขียนหัวข้อ "คำที่ไม่แปล" ใน `CONTEXT.md` ตาม Global Constraints เป็นรายการศัพท์ ไม่ใส่รายละเอียด implementation
- [ ] **Step 4:** Commit `test(i18n): guard against hardcoded text, list words kept in English`

### Task 2–8: แปลงไฟล์ผู้เรียนเข้า `t()` (หนึ่ง task ต่อกลุ่ม)

ทุก task ในกลุ่มนี้ทำตามรูปแบบเดียวกัน:

- [ ] **Step 1:** เอาไฟล์ของกลุ่มออกจาก `PENDING_FILES` แล้วรัน `node --test src/i18n/` ต้อง FAIL และชี้บรรทัดของไฟล์เหล่านั้น
- [ ] **Step 2: ย้ายข้อความทุกบรรทัดที่เทสชี้เข้า `translation.json` ทั้งสองภาษา**
  - ตั้ง key ใต้ namespace ของหน้า เช่น `exercise.*`, `login.*` ตามที่ไฟล์ใช้อยู่
  - dictionary ในไฟล์แบบ `WORDS = { th, en }` (เช่น `CodingWorkspace.jsx`) และ ternary `lang === 'th' ? … : …` ให้ย้ายเข้า `t()` ด้วย
  - ฟังก์ชันที่รับตัวเลข ใช้ interpolation ของ i18next (`{{n}}`)
  - ข้อความอังกฤษเดิมที่เขียนตรงๆ ให้คิดข้อความไทยคู่ให้
  - คำศัพท์ตาม "คำที่ไม่แปล"
- [ ] **Step 3:** รัน `node --test src/i18n/` และ `npm test` ต้อง PASS แล้วรัน `npm run lint` ต้องได้ error 0
- [ ] **Step 4:** Commit `i18n(<กลุ่ม>): all text through t()`

| Task | กลุ่ม | ไฟล์ |
|---|---|---|
| 2 | โครงหลัก | `App.jsx`, `components/ModeEntryHeader.jsx`, `config/routeTitles.js`, `pages/GameModeLocked.jsx`, `components/workbench/*`, `hooks/usePyodide.js`, `components/AchievementUnlockPopup.jsx`, `pages/Achievements.jsx`, `components/tour/*` |
| 3 | เข้าสู่ระบบ/สมัคร | `pages/FriendLogin.jsx`, `pages/Login.jsx`, `auth/session.js` (เฉพาะข้อความที่ผู้ใช้เห็น) |
| 4 | บทเรียน | `pages/LearningPage.jsx`, `pages/LessonPage.jsx`, `pages/PromotionExamPage.jsx`, `utils/codeSlide.js` |
| 5 | หน้าเขียนโค้ด | `pages/ExercisePage.jsx`, `components/learning/CodingWorkspace.jsx`, `components/learning/AiTaskPage.jsx`, `utils/lumiChat.js` |
| 6 | มินิเกมและทัวร์ | `pages/MiNi_Game.jsx`, `data/webTutorials.js`, `data/appTour.js` |
| 7 | Competitive | `pages/CompetitiveArena.jsx` (รวม `challengeTemplates.guide`), `components/CompetitiveGenerator.jsx` |
| 8 | ร้านค้าและโปรไฟล์ | `pages/ShopPage.jsx`, `pages/AppearancePage.jsx`, `pages/ProfilePage.jsx`, `pages/LeaderboardPage.jsx`, `pages/leaderboard-data.js`, `components/shop/*` |

**Interfaces (Task 2–8):**
- Consumes: `PENDING_FILES` จาก Task 1
- Produces: key ใหม่ใน `translation.json` ไม่มี API อื่น

**หมายเหตุเฉพาะ task:**
- **Task 5:** terminal ของหน้าเขียนโค้ด ("กำลังตรวจกับตัวอย่าง…", "✓ ผ่านตัวอย่างที่ n", "Expected/Got") ต้องมาจาก `t()`
  - ทุกที่ที่เรียก `friendlyPyError(raw)` ให้ส่ง `i18n.resolvedLanguage` เป็นอาร์กิวเมนต์ที่สอง ซึ่งจะทำงานจริงหลัง Task 11
  - ก่อนหน้านั้นอาร์กิวเมนต์นี้ถูกเมิน
- **Task 6:** `webTutorials.js` / `appTour.js` เป็นข้อมูล ให้เปลี่ยนค่าข้อความเป็น key แล้วเรียก `t(key)` ตอน render ในคอมโพเนนต์ทัวร์
- **Task 3:** แบบสำรวจและแบบวัดระดับที่มาจากฐานยังเป็นไทย จะได้คำแปลใน Task 15–16 task นี้แปลงเฉพาะข้อความในไฟล์

### Task 9: Arcade ที่เหลือ + ปิดรายการค้าง

**Files:**
- Modify: `pages/Arcade/hooks/useRoomLifecycle.js`, `hooks/useRoundJudging.js`, `bot/botProfiles.js`, `bot/botManager.js`, `widgets/BattleRoyaleGameplayView.jsx`, `ArcadeBattleRoyale.jsx`
- Modify: `pages/Arcade/translations.js`
- Modify: `fx/ambientScenes.js`, `themes/shopPalette.js` (ติด `// i18n-ignore`)
- Modify: `client/src/i18n/pendingFiles.js` → เหลือ `[]`

- [ ] **Step 1:** เอาไฟล์ Arcade ออกจาก `PENDING_FILES` แล้วรันเทส ต้อง FAIL
- [ ] **Step 2:** ย้ายข้อความเข้า `translations.js` ของ Arcade ทั้ง `th` และ `en` ใช้ helper ที่ไฟล์นั้น export อยู่แล้ว
- [ ] **Step 3:** ทุกไฟล์ที่เหลือในรายการ ต้องแปลงหรือติด `i18n-ignore` พร้อมเหตุผลในคอมเมนต์ จน `PENDING_FILES = []`
- [ ] **Step 4:** รัน `npm test`, `npm run lint` ใน client และ `npm run test:arcade` ใน server ต้อง PASS
- [ ] **Step 5:** Commit + work log รอบ 1 + บันทึก handoff

---

## รอบ 2 — ภาษาของคำขอ ข้อความ server ตัวแปล error และ Lumi

### Task 10: header ภาษาและ `requestLang`

**Files:**
- Modify: `client/src/auth/session.js` (ทั้ง `window.fetch` wrapper และ axios interceptor)
- Create: `server/i18n/lang.js`
- Create: `server/i18n/messages.js`
- Test: `client/src/auth/session.test.mjs` (เพิ่มเคส), `server/tests/request-lang.test.js` (ใหม่ ใส่ใน `npm test`)

**Interfaces:**
- Produces:
  - `requestLang(req) -> 'th' | 'en'`: อ่าน `req.get('X-PyArena-Lang')` ค่าอื่นเป็น `'th'`
  - `msg(langOrReq, key, vars = {}) -> string`: รับ `req` หรือ `'th'|'en'`
    - key ที่ไม่มีให้ throw ในเทส และคืน key ใน production
    - interpolation `{name}`
  - `MESSAGES: Record<string, { th: string, en: string }>`
  - Client ส่ง header `X-PyArena-Lang` = `i18n.resolvedLanguage` (`'en'` ถ้าขึ้นต้นด้วย en ไม่งั้น `'th'`) กับทุกคำขอ `/api`

- [ ] **Step 1: Write failing tests**
  - `requestLang`:
    - `'en'` → `'en'`
    - `'th'` → `'th'`
    - `'EN-us'`, `'fr'`, ไม่มี header, `'<script>'` → `'th'`
  - `msg(req,'lesson.badId')` คืนไทย/อังกฤษตาม header
  - `test('every message has th and en')` วนทั้ง `MESSAGES`
  - client: ตั้งภาษาเป็น en แล้ว fetch `/api/x` ต้องได้ header `X-PyArena-Lang: en` และ URL ที่ไม่ใช่ API ต้องไม่ได้ header นี้
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** รันแล้วต้อง PASS แล้ว commit

### Task 11: ตัวแปล error สองภาษา

**Files:**
- Modify: `server/pythonErrorMessages.mjs`
- Modify: `client/src/utils/friendlyPyError.js`
- Modify: `server/problemGrader.js`
- Test: `server/scripts/error-messages-test.js` (`npm run test:errors`), `server/scripts/grader-test.js`

**Interfaces:**
- Produces:
  - `explainPythonError(raw, lang = 'th') -> { kind, message, line, raw }`
  - RULE ทุกตัวมี `message: { th: (last) => string, en: (last) => string }`
  - fallback ก็มีสองภาษา
  - `friendlyPyError(raw, lang = 'th')`
  - `gradeSubmission({ problem, code, timeoutMs, files, lang = 'th' })` ส่ง `lang` ต่อไปให้ `hint` ของทุกผลลัพธ์
  - error ของ grader เอง ("โค้ดรันไม่จบ") มาจาก `msg(lang, …)`

- [ ] **Step 1: Write failing tests** ใน `error-messages-test.js`
  - `NameError: name 'x' is not defined` กับ `'en'` ต้องได้ประโยคที่มี `` `x` `` และไม่มีตัวไทย
  - ทุก RULE กับ `'en'` ไม่มีตัวไทย และกับ `'th'` ได้ข้อความเดิมตรงทุกตัวอักษร
  - ไม่ส่ง lang ต้องได้ไทย
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** รัน `npm run test:errors`, `npm run test:grader`, `npm run test:submit` ต้อง PASS แล้ว commit

### Task 12: ข้อความจาก server ที่ผู้เรียนเห็น

**Files:**
- Modify: `server/server.js` (route ผู้เรียน)
- Modify: `server/lessonContentRoutes.js`, `server/placementRoutes.js`, `server/promotionExamRoutes.js`
- Modify: `server/arcade/room-api.js` (และไฟล์ route Arcade อื่นที่ตอบ `error`)
- Modify: route ของ Competitive, mailbox, password reset
- Modify: `server/i18n/messages.js`
- Test: `server/tests/server-messages-lang.test.js` (ใหม่ ใส่ใน `npm test`)

**Interfaces:**
- Consumes: `requestLang`, `msg` (Task 10), `gradeSubmission({…, lang})` (Task 11)

- [ ] **Step 1: Write failing test** (บูต server จริงแบบ `english-names.test.js`)
  - `GET /api/lessons/abc` กับ header `en` ต้องได้ `{ error }` ที่ไม่มีตัวไทย และกับ `th` ต้องได้ `'รหัสบทเรียนไม่ถูกต้อง'`
  - ส่งคำตอบผิดไป `POST /api/exercises/:id/submit` ด้วย `en` แล้ว `hint` ของผลต้องเป็นภาษาอังกฤษ
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3: แทน string ของ `error` / `message` ใน route ที่ผู้เรียนเรียกด้วย `msg(req, key)`**
  - ทุกที่ที่เรียก `gradeSubmission` จากคำขอของผู้เรียน ส่ง `lang: requestLang(req)`
  - route แอดมิน (`requireAdmin` หรือ `/api/admin/*`) ไม่แตะ
  - log ไม่แตะ
- [ ] **Step 4:** รัน `npm test`, `test:submit`, `test:arcade` ต้อง PASS แล้ว commit

### Task 13: Lumi และโจทย์ AI ตามภาษา

**Files:**
- Modify: `server/server.js:750-760` (`LUMI_LENGTH_RULE`, `LUMI_RULES`, `withLumiLengthRule`)
- Modify: ตัวสร้างโจทย์ AI Task (`createLearningTaskRecord`)
- Modify: `server/competitiveAi.js` (คำแนะนำคำตอบที่ไม่ผ่าน)
- Create: migration `server/migrate-ai-task-lang.js` (เพิ่ม `learning_ai_tasks.lang varchar(2) NOT NULL DEFAULT 'th'`) ลงทะเบียน versioned
- Test: `server/tests/local-llm-chat.test.js`, `server/tests/local-llm-practice-tasks.test.js` (เพิ่มเคส)

**Interfaces:**
- Produces: `lumiRules(lang) -> string`
  - `th`: ข้อความเดิมตรงตัว
  - `en`: `'Answer in English, short and to the point, at most 5 lines; code examples at most 5 lines.'` + persona แปลเป็นอังกฤษ

- [ ] **Step 1: Write failing tests** ด้วย fake-ollama ที่มีอยู่ ส่ง `/api/ai/chat` ด้วย `en` แล้ว system message ที่ fake ได้รับต้องมี `Answer in English`
  - และโจทย์ AI Task ที่ขอด้วย `en` ต้องบันทึก `lang = 'en'` และ prompt ขอให้เขียนเป็นภาษาอังกฤษ
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3:** implement
  - โจทย์ที่เตรียมไว้ล่วงหน้าให้เลือก `lang` ที่ตรงก่อน
  - prewarm ใน `App.jsx` ส่งภาษาของผู้ใช้
- [ ] **Step 4:** รันแล้วต้อง PASS แล้ว commit

### Task 14: ผลวัดคุณภาพและคำแนะนำ Arcade ตามภาษา + จดหมายระบบ

**Files:**
- Modify: `server/arcade/code-metrics.js` (`summarise(findings, lang = 'th')` เลือกตัวที่ 0/1 ของคู่ `[th, en]` ที่มีอยู่แล้ว)
- Modify: `server/arcade/room-api.js:298-336` (route advice)
- Modify: `server/arcade/code-judge.js` (`advise({…, lang})`)
- Modify: ที่ส่ง `user_mailbox` แบบอัตโนมัติ
- Create: migration `server/migrate-bilingual-feedback.js` ลงทะเบียน versioned เพิ่ม
  - `arcade_round_history.quality_feedback_en text`
  - `user_mailbox.title_en text`, `user_mailbox.content_en text`
- Test: `server/tests/arcade-history.test.js`, `server/tests/local-llm-arcade-advice.test.js` (เพิ่มเคส)

**Interfaces:**
- Consumes: `requestLang` (Task 10)
- Produces:
  - route advice อ่าน/เขียน `quality_feedback` เมื่อ `th` และ `quality_feedback_en` เมื่อ `en`
  - `in-flight` key เป็น `${historyId}:${lang}`
  - API ของ mailbox ส่ง `title_en`/`content_en` และ client เลือกด้วย `pickLocalized`

- [ ] **Step 1: Write failing test**
  - รอบที่ขอ advice ด้วย `th` แล้ว (cache ไทย) ขอซ้ำด้วย `en` ต้องได้ข้อความที่ไม่มีตัวไทย
  - ขอ `th` ซ้ำต้องได้ของเดิม
  - `summarise(findings,'en').feedback` ไม่มีตัวไทย
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3:** implement
  - หน้าประวัติแมตช์ฝั่ง client แสดง findings ตามภาษา ถ้า API ส่ง findings ดิบให้เลือกคู่ตอน render
- [ ] **Step 4:** รัน `npm test`, `npm run test:arcade` ต้อง PASS
- [ ] **Step 5:** Commit + work log รอบ 2 + บันทึก handoff

---

## รอบ 3 — เนื้อหาในฐานข้อมูล

### Task 15: client แสดงเนื้อหา `_en`

**Files:**
- Modify: `client/src/utils/contentText.js`: เพิ่ม `slideTitle`, `slideContent`, `questionText`, `choiceText`, `surveyText`, `dialogueText` บน `pickLocalized`
- Modify: `pages/LessonPage.jsx` (สไลด์, แบบทดสอบ), `pages/FriendLogin.jsx` (survey + placement), `pages/MiNi_Game.jsx` (บทพูด สถานที่ NPC)
- Test: `client/src/utils/contentText.test.mjs`

**Interfaces:**
- Produces: แบบทดสอบแบบเลือกตอบ **แสดง** `choiceText(choice, lang)` แต่ค่าที่ส่งไป `POST /api/lessons/:id/quiz-results` คือ `choice.choice_text` เดิม และแบบวัดระดับก็เช่นเดียวกัน
  - survey ส่ง `option_key`/id ตามเดิม

- [ ] **Step 1: Write failing test**
  - `choiceText({choice_text:'ก', choice_text_en:'A'}, 'en') === 'A'`
  - `choiceText({choice_text:'ก'}, 'en') === 'ก'`
  - `slideContent` ทำงานเหมือนกัน
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3:** implement และใช้ในสามหน้า เลือกภาษาตอน render
- [ ] **Step 4:** รันแล้วต้อง PASS แล้ว commit

### Task 16: migration คอลัมน์ `_en` + ตัวโหลดคำแปล + API

**Files:**
- Create: `server/migrate-content-en.js` (ลงทะเบียน versioned)
- Create: `server/content-en/README.md` (รูปแบบไฟล์ และกติกาจับคู่)
- Modify: `server/lessonContentRoutes.js` (`/lessons/:id`, `/slides`, `/quizzes`), `server/placementRoutes.js` (`/advanced-validation`), `server/server.js` (`/api/survey`, `/api/mini-game/modules/:moduleId`)
- Test: `server/tests/content-en.test.js` (ใหม่ ใส่ใน `npm test`)

**Interfaces:**
- **คอลัมน์ใหม่ (nullable):**
  - `lessons.content_en`
  - `lesson_slides.slide_title_en`, `slide_content_en`
  - `quiz_questions.question_text_en`
  - `question_choices.choice_text_en`
  - `advanced_validation.question_text_en`, `advanced_validation_choices.<ข้อความ>_en`
  - `survey_questions.title_en`, `description_en`
  - `survey_options.option_text_en`, `option_description_en`
  - `mini_game_dialogues.dialogue_text_en`
  - `mini_game_locations.name_en`, `description_en`
  - `mini_game_npcs.name_en`, `description_en`
- **ไฟล์คำแปล:** `server/content-en/lesson-<ลำดับหมวด>-<ลำดับบท>.json`

  ```json
  { "lesson_title_th": "…", "content": "…",
    "slides": [{ "order": 1, "title": "…", "content": "…" }],
    "questions": [{ "order": 1, "quiz_type": "pre", "text": "…", "choices": { "<ข้อความไทย>": "<อังกฤษ>" } }],
    "dialogues": [{ "order": 1, "branch_key": "default", "phase": "pre_submit", "text": "…" }] }
  ```

  - **ไฟล์อื่น:** `placement.json`, `survey.json` (key ด้วย `question_key`/`option_key`), `mini-game-world.json` (key ด้วย `location_key`/`npc_key`)
- **`migrateContentEn(db, dir = path.join(__dirname, 'content-en'))`:** โหลดทุกไฟล์ จับคู่ตามที่ระบุ และ `UPDATE … SET x_en = ? WHERE <match> AND x_en IS NULL`
  - ไฟล์ที่ยังไม่มีให้ข้าม
  - **migration รันครั้งเดียวต่อฐาน:** คำแปลที่เพิ่มหลังจากนั้นต้องใช้ migration ตัวใหม่ที่เรียก `migrateContentEn` ซ้ำ
    จึงลงทะเบียนใน Task 17 หลังจากไฟล์คำแปลครบทุกบทแล้วเท่านั้น
- **API:** ส่งฟิลด์ `_en` ข้างฟิลด์ไทยเดิม

- [ ] **Step 1: Write failing tests** ด้วยไฟล์ fixture เล็กใน `server/tests/fixtures/content-en/`
  - **`fills only empty English`:** ค่าที่มีอยู่ไม่ถูกทับ
  - **`matches by Thai title and order, not serial id`:** ฐานที่ id ต่างกันก็ได้ผลเท่ากัน
  - **`api returns _en fields`:** ทุก route ข้างบนส่ง `_en` และฟิลด์ไทยเดิมไม่เปลี่ยน
  - **`english-quiz-grades`:** ส่ง `choice_text` ไทยที่ถูกจากหน้าโหมด EN แล้วได้คะแนนเต็ม
- [ ] **Step 2:** รันแล้วต้อง FAIL
- [ ] **Step 3:** implement โดยยังไม่ลงทะเบียนใน `applicationMigrations` (Task 17 ทำ) ให้เทสเรียก `migrateContentEn(db, dir)` ตรงๆ
- [ ] **Step 4:** รันแล้วต้อง PASS แล้ว commit

### Task 17: แปลเนื้อหาและเปิดใช้

**Files:**
- Create: `server/content-en/*.json` (24 บท + placement + survey + mini-game-world)
- Create: `server/scripts/content-en-check.js` + script `"test:content-en"` ใน `server/package.json`
- Modify: `server/migrations/versions.js`, `definitions.js`, `server/server.js` (ลงทะเบียน `migrate-content-en.js`)

**Interfaces:**
- Consumes: รูปแบบไฟล์และ `migrateContentEn` (Task 16)

- [ ] **Step 1: Write failing check `content-en-check.js`** อ่าน `seed-content.sql` ผ่านฐานทดสอบที่ seed ใหม่ และไฟล์คำแปล แล้ว fail เมื่อเจอข้อใดข้อหนึ่ง
  1. แถว seed ที่ไม่มีคำแปล
  2. **สไลด์ `code`:** เมื่อตัดบรรทัดคอมเมนต์ (`#…`) ออกแล้ว ต้องเหมือนฉบับไทยทุกไบต์
  3. **คำถาม `fill`:** ถ้า `correct_answer` มีตัวไทย คำถามฉบับ EN ต้องมีสตริงนั้นตรงตัว
  4. **ข้อความ EN:** มีตัวไทยได้เฉพาะในโค้ดหรือในสตริงที่ข้อ 2–3 บังคับ
  5. **ตัวเลือก:** ทุก key ใน `choices` ต้องตรงกับ `choice_text` ไทยของคำถามนั้น
- [ ] **Step 2:** รันแล้วต้อง FAIL เพราะยังไม่มีคำแปล
- [ ] **Step 3: แปลทีละหมวด (8 หมวด) ให้ subagent แปลขนานกันได้ หมวดละหนึ่ง subagent**
  - ทุก subagent ได้ Global Constraints + "คำที่ไม่แปล" + รูปแบบไฟล์ชุดเดียวกัน
  - เสร็จแต่ละหมวดรัน check เฉพาะบทของหมวดนั้น
  - ไฟล์ `placement.json`, `survey.json`, `mini-game-world.json` แปลเป็นชุดสุดท้าย
- [ ] **Step 4:** ลงทะเบียน migration (version ถัดจากตัวล่าสุดใน `versions.js`)
  - รัน `npm run test:content-en` ต้อง PASS ครบ
  - รัน `npm test` ต้อง PASS
  - รัน `test:problems`, `test:bilingual` ต้อง PASS
- [ ] **Step 5: ทดสอบจริงในเบราว์เซอร์** (preview `ui-check` + `client`, บัญชี probe)
  - **EN:** เปิดบทเรียนที่ 1 และ 9 อ่านสไลด์ ทำแบบทดสอบให้ถูกทุกข้อแล้วได้คะแนนเต็ม
  - **Debug Lab:** รันโค้ดที่ NameError แล้ว terminal ต้องเป็นอังกฤษ
  - **Lumi:** ถามแล้วต้องตอบอังกฤษ
  - **มินิเกม:** บทพูดต้องเป็นอังกฤษ
  - **หน้าสมัคร:** แบบสำรวจต้องเป็นอังกฤษ
  - **สลับเป็น TH กลางหน้าบทเรียนและหน้า Debug Lab:** ข้อความต้องเปลี่ยนทันที และโค้ดที่พิมพ์ไว้ต้องไม่หาย
  - **TH:** ทุกหน้าข้างบนต้องไม่มีป้ายอังกฤษนอกรายการคำที่ไม่แปล
  - เก็บภาพหน้าจอเป็นหลักฐาน
- [ ] **Step 6:** Commit + work log รอบ 3 + บันทึก handoff
  - อัปเดต `สิ่งที่ต้องแก้ไข.md` ข้อ 9 เป็นทำแล้ว พร้อมรายการ scenario ที่ทดสอบจริงตามกฎ CLAUDE.md
