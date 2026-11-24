# i18n รอบ 2 — สรุปรวม Task 10–14 (ภาษา server, Lumi/AI task, ผลวัด Arcade, จดหมายระบบ)

วันที่และเวลา: 2026-11-24 08:21

## สรุปสิ่งที่แก้/เพิ่ม
- **Task 10 — header ภาษา:** `server/i18n/lang.js` มี `requestLang(req)` คืน `'th'` หรือ `'en'` จาก `X-PyArena-Lang`
  (ไม่มี header หรือค่าอื่น = ไทย เหมือนเดิม) และ `msg(langOrReq, key, vars)` ใน `server/i18n/messages.js`
  ข้อความอยู่ใน `server/i18n/areas/*.js` คีย์ซ้ำ throw ตอนโหลด และใน test คีย์ที่ไม่มีจะ throw
- **Task 11–12 — ข้อความ server ราว 300 คีย์:** route ที่ผู้เรียนเรียกตอบ `error`/`message` ผ่าน `msg(req, key)`
  (รายละเอียดใน `1400-i18n-round2-server-messages.md`) และ **response 500 ที่ผู้เรียนเห็นตอบข้อความกลาง (`common.serverError`)
  แทน `err.message` ดิบ** (ยัง log เหมือนเดิม)
- **ตัวอธิบาย error ของ Python สองภาษา:** `server/pythonErrorMessages.mjs` และ `client/src/utils/friendlyPyError.js`;
  `gradeSubmission({..., lang})` ส่งภาษาไปถึงตัวตรวจ
- **Task 13 — Lumi และโจทย์ AI ตามภาษา:** Lumi (`/api/ai/chat`), โจทย์ฝึก (Hard Challenge / Debug Lab) และคำแนะนำ Competitive
  ตอบตามภาษาที่เลือก; โจทย์ฝึกเก็บภาษาใน `learning_ai_tasks.lang` (migration `202611240001`)
  - กฎ "คู่ภาษา" ของโจทย์ฝึก: ขอภาษาอื่นได้ **โจทย์ข้อเดียวกัน** (เทสเคส รางวัลเท่าเดิม) ที่เขียนเป็นอีกภาษา ไม่สุ่มข้อใหม่
  - **รางวัลจ่ายครั้งเดียวต่อโจทย์** ไม่ว่าส่งผ่านฉบับภาษาไหน และแก้ race ตอน submit (ส่งซ้อนกันไม่จ่ายซ้ำ)
- **Task 14 — ผลวัดคุณภาพและคำแนะนำ Arcade:**
  - `server/arcade/code-metrics.js` `summarise(findings, lang = 'th')` เลือกตัวที่ 0/1 ของคู่ `{th, en}`; ไม่แตะการให้คะแนน
  - `server/arcade/room-api.js` route `POST /api/arcade/history/:id/advice` แคชแยกภาษา: ไทยใน `quality_feedback`,
    อังกฤษใน `quality_feedback_en`; in-flight key เป็น `${historyId}:${lang}`; ข้อความคงที่ของระบบ (โค้ดตั้งต้น/ถูกติดธง) ไม่ส่งให้โมเดล
  - `server/arcade/code-judge.js` `advise({..., lang})` ใช้โมเดลคำแนะนำเดิม (`LLM_ADVICE_MODEL`) เขียนตามภาษา;
    `phase-finalizer.js` เก็บ `quality_feedback_en` ของข้อความคงที่ (โค้ดตั้งต้น, ตัวเลือกที่ไม่ผ่านเทส) ด้วย
  - API ประวัติแมตช์ส่ง `quality_feedback_en` เพิ่ม (findings ดิบ `{th,en}` อยู่ใน `quality_rubric` อยู่แล้ว)
  - client `RoundHistoryPanel.jsx`: คำแนะนำขอใหม่เมื่อสลับภาษา (คีย์คำขอเป็น `${id}:${lang}`) และข้อความสำรองเลือกด้วย `pickLocalized`
  - **จดหมายระบบ** (`server/server.js`): `createCompetitiveMailbox` ใส่ `title_en`/`content_en`; ใช้กับสรุปผลโจทย์ Competitive,
    โบนัสผู้สร้างโจทย์ และจดหมายอันดับตอนปิดโจทย์; จดหมายที่แอดมินเขียนไม่มีคอลัมน์ `_en` แสดงตามที่เขียน
  - client `CompetitiveArena.jsx` เลือกด้วย `pickLocalized(i18n.language, mail.title_en, mail.title)` (สำรองเป็นอีกภาษา ไม่ว่าง)
- **Migration:** `202611240001` (`learning_ai_tasks.lang`) และ `202611240002` (`migrate-bilingual-feedback.js`: เพิ่ม
  `arcade_round_history.quality_feedback_en`, `user_mailbox.title_en`, `user_mailbox.content_en` เป็น text nullable ด้วย
  `ADD COLUMN IF NOT EXISTS`) ลงทะเบียนใน `migrations/versions.js`, `definitions.js`, `applicationMigrations` ของ `server.js`
- เทส: `tests/local-llm-arcade-advice.test.js` (แคชแยกภาษา, สองภาษาพร้อมกัน, สำรองเป็นผลวัด, จดหมาย `_en`),
  `tests/arcade-code-metrics.test.js`, `tests/arcade-history.test.js`; `tests/helpers/arcade-fixture.js` เพิ่มคอลัมน์ใหม่

## เหตุผล
spec ข้อ 4 ของ `docs/superpowers/specs/2026-11-23-one-language-design.md`: เลือกภาษาไหนต้องเห็นภาษานั้นล้วน
ก่อนหน้านี้คำแนะนำถูกแคชเป็นภาษาของคนขอคนแรกตลอดไป และจดหมายระบบเป็นไทยหรืออังกฤษล้วนโดยไม่ตามภาษา

## ผลกระทบ
- **schema:** เพิ่มคอลัมน์ nullable 3 ตัว; ตรวจแล้วว่าไม่มีโค้ดบอท (`client/src/bot`, `arcade/bot-*`) หรือการจัดการห้องอ่านหรือ `SELECT *` เทียบคอลัมน์เหล่านี้ (เพิ่มคอลัมน์ nullable ไม่กระทบ)
- ไม่แตะคะแนน รางวัล หรือผลตัดสิน; ไม่แตะโมเดลตัดสิน/แชท (ADR 0007 ยังเป็นผลวัดในเครื่อง)
- แถวเก่าที่เก็บไทยไว้คงเดิมและแสดงตามนั้น (ขอเป็นอังกฤษจะถูกเขียนใหม่เป็นอังกฤษครั้งเดียวและเก็บใน `_en`)
- **จดหมายอันดับของโจทย์ Competitive** เดิมเก็บ `title`/`content` เป็นอังกฤษล้วน (`Challenge Summary: ...`) ตอนนี้เก็บไทยใน `title`/`content` และอังกฤษใน `_en` (สร้างจาก `server/competitiveMail.js`)
  **ไทยตั้งใจไม่ใช้วลี `ผลการประลองโจทย์:` / `ขอแสดงความยินดี!`** เพราะตัวจับคู่ใน `CompetitiveArena.jsx` จะเอาไปแทนด้วยเทมเพลตโจทย์ทดสอบที่ฮาร์ดโค้ด "100/100"
  ทำให้จดหมายจริงโชว์คะแนนผิด (แก้แล้ว มีเทส `tests/competitive-rank-mail.test.js`); ตัวจับคู่ฝั่ง client ไม่ได้ถูกแก้
  ข้อความไทยของจดหมายอื่น (`สรุปโจทย์...`) ไม่เปลี่ยนไบต์ (ยกเว้นบรรทัด "คำแนะนำ" ที่ตามภาษาของคำขอที่ตรวจ)
- ไม่ได้เปลี่ยนตัวจับคู่ใน `CompetitiveArena.jsx` เป็นสัญญาณอื่น เพราะไม่มีฟิลด์ประเภทจดหมาย (ต้องเพิ่มคอลัมน์ ซึ่งเกินงาน)

## ยังไม่เสร็จ / ต้องทดสอบเพิ่ม
- ทดสอบผ่านหน้าเว็บจริง: สลับภาษาในหน้าประวัติแมตช์ Arcade แล้วคำแนะนำเปลี่ยน; เปิดกล่องจดหมาย Competitive ทั้งสองภาษา
- เส้นทางที่ส่งจดหมายจริง (ส่งโจทย์ Competitive, ปิดโจทย์หมดเวลา) ยังไม่มีเทสอัตโนมัติ ตรวจด้วยการอ่านโค้ดและเทสตาราง `user_mailbox`
- `quality_reason` ที่เก็บตอนจบรอบยังเป็นไทย (client ไม่แสดงฟิลด์นี้; route คำแนะนำสร้างภาษาอังกฤษจาก findings เอง)
