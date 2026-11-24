# i18n รอบ 1: ข้อความหน้าจอทั้งหมดผ่านระบบแปล (Task 1–9)

## วันที่และเวลา
2026-11-24 03:23 (branch `worktree-one-language`)

## สรุปสิ่งที่แก้ไข/เพิ่มเข้ามา

### 1. ตัวป้องกัน (guard test)
- `client/src/i18n/hardcodedText.test.mjs` สแกนทุกไฟล์ใน `client/src` (ยกเว้น `admin/`, `fx/pixelfx`, `pages/Arcade/translations.js`)
  หาตัวอักษรไทยในโค้ด (ไม่นับคอมเมนต์) และข้อความอังกฤษเปล่าๆ ใน JSX
- บรรทัดที่ไม่ใช่ข้อความแสดงผลติด `// i18n-ignore: เหตุผล` ได้ ใน JSX เขียนเป็น `{/* i18n-ignore: … */}`
- `client/src/i18n/pendingFiles.js` เคยเป็นรายการไฟล์ที่ยังไม่แปลง ตอนนี้เป็น `[]` และเทสข้อ
  "pending list only names files that still need work" ยังผ่าน
- `keyParity.test.mjs` ตรวจว่าคีย์ `en` กับ `th` ใน `translation.json` ตรงกัน

### 2. ไฟล์ที่แปลงแล้ว (Task 1–9)
ทุกหน้าที่ผู้เรียนเห็น: บทเรียน, แบบฝึกหัด, สอบเลื่อนขั้น, AI task, พื้นที่เขียนโค้ด (workbench, Lumi), มินิเกม,
ร้านค้า, โปรไฟล์, ลีดเดอร์บอร์ด, ความสำเร็จ, Login, ทัวร์/บทช่วยสอน, Competitive Arena และตัวสร้างโจทย์
Task 9 (รอบนี้):
- Arcade: `ArcadeBattleRoyale.jsx`, `hooks/useRoomLifecycle.js`, `hooks/useRoundJudging.js`,
  `widgets/BattleRoyaleGameplayView.jsx`, `widgets/PublicRoomBrowser.jsx`, `bot/botProfiles.js`, `bot/botAI.js`,
  `bot/botManager.js`, `constants.js`, `translations.js` (เพิ่ม 46 คีย์ ทั้ง `th` และ `en`)
- ทั่วไป: `components/SettingsModal.jsx`, `components/ui/Skeleton.jsx`, `main.jsx`,
  `components/learning/ProgressCelebration.jsx` (+ ผู้เรียก 3 ไฟล์), `fx/clickBursts.js`, `fx/ambientScenes.js`,
  `themes/themes.js`, `utils/gameModeAccess.js`, `pages/ShopPage.jsx` (ป้ายระดับความหายาก)
- `translations.js` ของ Arcade: เพิ่ม `translateWith(lang, key, params)` และให้ `makeTranslator` รับ params ได้
  (`{{name}}`) ทำให้ `t(key, params)` ของ Arcade ใช้ได้ทั้งใน React และในคลาสบอท

### 3. รูปแบบ `i18n:` (คีย์ใน state)
state และ error เก็บ "คีย์" ไม่ใช่ข้อความ เช่น `'i18n:promotion.loginAgain'` แล้วแปลตอน render ด้วย
`authMessage(t, msg)` จาก `auth/session.js` ข้อความจึงเปลี่ยนตามภาษาทันทีโดยไม่ต้อง reload
- `ProgressCelebration` รับ `title`/`subtitle` เป็น string หรือ `{ key, params }` ค่าใน params ที่ขึ้นต้นด้วย
  `i18n:` จะถูกแปลเป็นคีย์ด้วย (ใช้กับระดับถัดไปของการสอบเลื่อนขั้น) celebration ที่เปิดอยู่จึงตามภาษาที่สลับ
- ตารางข้อมูลเก็บคีย์ (เช่น `descriptionKey` ของบอท, `nameKey` ของไอเทม) แปลตอนแสดง
- ที่ไม่มี hook ให้แปลตอนใช้งานจริง ไม่ใช่ตอนโหลดโมดูล (`fx/clickBursts.js` เรียก `i18n.t` ตอนพูด,
  `bot/botManager.js` อ่าน `i18n.language` ตอนแจ้งเตือน)

### 4. รูปแบบรีเซ็ตที่รอดจากการสลับภาษา
ห้องและแมตช์ Arcade ห้ามรีเซ็ตเมื่อสลับภาษา จึง **ไม่ใส่ `lang` หรือ `t` ใน effect ที่รีเซ็ต state**
ใน Arcade `t` ถูก memo ด้วย `useCallback([lang])` และส่งเข้า effect ที่ poll อยู่แล้ว (เดิมเป็นแบบนี้) ข้อความ
ที่แสดงในหน้าจะแปลตอน render ส่วน `notify(t(...))` แปลตอนเรียก ณ ขณะนั้น

## เหตุผลของการเปลี่ยนแปลง
เป้าหมายคือ "หนึ่งภาษาทั่วทั้งแอป": เลือกไทยเห็นไทยล้วน เลือกอังกฤษเห็นอังกฤษล้วน ก่อนหน้านี้มีข้อความไทยค้างใน
โหมด EN และมีภาษาอังกฤษปนในโหมด TH (เช่น "Level Promotion", "Coins", ป้าย rarity ดิบ `RARE`)
ตัวป้องกันทำให้ข้อความใหม่ที่หลุดเข้ามาถูกจับได้ตอนรัน `npm test`

รายการที่ตั้งใจไม่แปล (ติด `i18n-ignore` พร้อมเหตุผล):
- `fx/ambientScenes.js`: คีย์เวิร์ดไทยที่ใช้จับคู่ชื่อธีม ไม่ใช่ข้อความแสดงผล (ห้ามเปลี่ยนการจับคู่)
- `themes/themes.js`: ฟิลด์ `description` ของธีมในตัว ไม่มีหน้าไหนแสดง
- `utils/gameModeAccess.js`: `GAME_MODE_RANK_TH` เป็นตารางภาษาหนึ่งในสองตารางที่ `GameModeLocked` เลือก
- `components/SettingsModal.jsx`: ชื่อภาษา "ภาษาไทย" เขียนเป็นภาษานั้นเองทั้งสองโหมด
- `pages/Arcade/constants.js`: `title_th`/`desc_th` ของโจทย์สำรอง เป็นครึ่งภาษาไทยของระเบียนสองภาษา

## ผลกระทบที่อาจมีต่อส่วนอื่นของระบบ
- **บอท:** `BotAIEngine.receiveAttack()` คืน `{ blocked, msgKey, msgParams }` แทน `msg` (ข้อความ) `botManager` เป็นผู้แปล
  สคริปต์ `bot-progress-test` และ `bot-targeting-test` โหลด `botAI.js` ผ่านตัวโหลดที่เขียนซ้ำ import แบบ `./x.js`
  เท่านั้น จึง **ห้ามให้ `botAI.js`/`botProfiles.js` import ไฟล์นอกโฟลเดอร์ `bot/`** (รันทั้งคู่ผ่านแล้ว)
- `botProfiles.js`: ฟิลด์ `description` (ไม่มีใครอ่าน) เปลี่ยนเป็น `descriptionKey`
- `gameModeLockMessage(user, t, lang)` เปลี่ยน signature (ไม่มีผู้เรียกในโค้ดตอนนี้)
- `SkeletonLoading` รับ `labelKey` เพิ่ม และใช้ `useTranslation` แบบ `useSuspense: false` เพราะเป็น fallback ของ
  Suspense เอง ช่วงก่อนไฟล์แปลโหลดเสร็จ aria-label จะเป็น "Loading..."
- คีย์ใหม่ใน `translation.json`: `celebration.*`, `skeleton.*`, `fx.*`, `shop.rarity.*`, `gameLocked.lockMessage`
- ไม่กระทบ schema ฐานข้อมูล ไม่กระทบ server
- `useRoundJudging.js` ส่ง `lang` เป็นอาร์กิวเมนต์ที่สองของ `friendlyPyError` (มีผลเมื่อทำ Task 11)

## สิ่งที่ยังไม่เสร็จหรือต้องทดสอบเพิ่มเติม
- **รอบ 2:** ภาษาของคำขอ (request language), ข้อความจาก server, ตัวแปล error (`friendlyPyError`) และ Lumi
- **รอบ 3:** ยังไม่ได้กำหนด (ตรวจรอบสุดท้ายและเก็บตก)
- ข้อความจาก server (`data.error`) ใน Arcade ยังเป็นภาษาที่ server ส่งมา แก้ในรอบ 2
- `rarityColors` ใน `ShopPage.jsx` ใช้คีย์ตัวพิมพ์เล็ก แต่ server ส่ง `RARE` ตัวพิมพ์ใหญ่ สีจึงตกไปที่ `common` เสมอ
  (บั๊กเดิม ไม่ได้แก้ในรอบนี้)
- ยังไม่ได้ทดสอบสลับภาษากลางแมตช์ Arcade ผ่านเบราว์เซอร์กับห้องจริง
- ชุด `test:arcade` ที่ต้องใช้ `TEST_DATABASE_URL` (`test:score`, `test:draw`, `test:spectator`, `test:bots`,
  `test:round-kinds`) ไม่ได้รัน เพราะไม่มีฐานข้อมูลทดสอบในเครื่องนี้ รันแล้วผ่าน: `test:tasks`, `test:bot-progress`,
  `test:targeting`, `test:trialrun`

## การทดสอบที่รัน (2026-11-24)
- `npm test` (client): 117 ผ่าน 0 ล้มเหลว (รวม guard, keyParity)
- `npm run lint` (client): 0 errors, 7 warnings (เดิม)
- `npx vite build`: สำเร็จ
- `test:tasks` 458 assertions ผ่าน, `test:bot-progress` 18/0, `test:targeting` 10/0, `test:trialrun` 9/0
- RED ก่อนแก้: เมื่อตั้ง `PENDING_FILES = []` guard พบไฟล์ 17 ไฟล์ ข้อความไทยค้าง ทดสอบล้มเหลว 17 !== 0
