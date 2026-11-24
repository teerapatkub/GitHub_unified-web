# i18n รอบ 2 — ข้อความจาก server ที่ผู้เรียนเห็นตามภาษาของคำขอ (Task 12)

วันที่และเวลา: 2026-11-24 04:10

## สรุปสิ่งที่แก้
- `server/i18n/messages.js` ยังเป็นทางเข้าเดียว (`MESSAGES`, `msg`) แต่ข้อความย้ายไปอยู่ใน `server/i18n/areas/<area>.js`
  แยกตามหมวด (`auth`, `lesson`, `exercise`, `arcade`, `competitive`, `mailbox`, `shop`, `profile`, ...) แล้ว merge กลับ
  - เพิ่ม `rejection(status, key, vars)` และ `errorText(req, error)` สำหรับ error ที่ถูก throw ลึกในกติกา Arcade
    (`arcade/attacks.js`, `arcade/use-item.js`) ไกลจากคำขอ: `message` ยังเป็นไทยเหมือนเดิม (log/บอท) ส่วน route ที่ตอบผู้เล่นเรียก `errorText(req, error)`
- route ผู้เรียนใน `server/server.js`, `lessonContentRoutes.js`, `placementRoutes.js`, `promotionExamRoutes.js`,
  `auth/index.js`, `tutorials.js`, `competitiveAi.js` และ `arcade/*-api.js` ตอบ `error` / `message` ผ่าน `msg(req, key)`
  - รูป JSON ของคำตอบไม่เปลี่ยน ข้อความไทยโหมดไทยเหมือนเดิมทุกไบต์
  - ข้อความอังกฤษที่ฝังไว้ (`'User not found'`, `'Failed to ...'` ฯลฯ) ได้คู่ภาษาไทยแล้ว ภาษาอังกฤษคงข้อความเดิม
  - handler ที่ตอบ `err.message` ดิบ (Competitive, mailbox, leaderboard, สถิติ, แชท Arcade) ตอบ `common.serverError` แทน (ยัง log ไว้เหมือนเดิม)
- `gradeSubmission` ที่เกิดจากคำขอผู้เรียนส่ง `lang: requestLang(req)`: `judgeLearnerSubmission`, `publicFailureFeedback`,
  `runCompetitivePythonTests`, `gradeMiniGameSubmission`, ปุ่มขอคำแนะนำของ Arcade (`arcade/room-api.js`)
  - บอท งานเบื้องหลัง และ `debugLab.js` ไม่ส่ง `lang` จึงยังเป็นไทย
- `success_message` ของด่านมินิเกมมาจากค่าคงที่ใน SQL ตอนนี้แทนด้วย `msg(req, 'minigame.exercisePassed')`
- เทสใหม่ `server/tests/server-messages-lang.test.js` (อยู่ใน `npm test`) บูต server จริง

## เหตุผล
spec ข้อ 2 ของ `docs/superpowers/specs/2026-11-23-one-language-design.md`: เลือกภาษาไหนต้องเห็นภาษานั้นล้วน
และ client ส่ง `X-PyArena-Lang` มากับทุกคำขอแล้ว

## ผลกระทบ
- ไม่กระทบ schema ไม่แตะคะแนน รางวัล เทสเคส หรือผลการตัดสิน
- คำขอไม่มี header ได้ไทยเหมือนเดิม ยกเว้นข้อความที่เคยเป็นอังกฤษล้วนซึ่งตอนนี้ได้ไทย (ตามที่กำหนดในงาน)
- ข้อความที่ client จับคู่ (เมลของ Competitive `ผลการประลองโจทย์:` `ขอแสดงความยินดี!` ฯลฯ และชื่อโจทย์ทดสอบ) ไม่ได้แตะ

## ที่ตั้งใจไม่แปลง (เหตุผลอยู่ในรายงาน task-12-report.md)
- route แอดมิน (`/api/admin/*`, `/api/dashboard/*`, `force-summary`, `admin/overview`, upload, theme, lesson-admin, student-progress)
- route เก่าที่ middleware ตอบ 410 ก่อนถึง handler (`/register`, `/login`, `/api/register`, `/api/login`, `/user/update`, `/rooms*`, `/music/tracks`, `/api/verify-email`)
- ข้อความที่เก็บลงฐานแล้วผู้เล่นอ่านทีหลัง: เมล Competitive, `feedback`/`reason` ของคะแนน, `code-metrics`, `phase-finalizer` (งาน Task 14)
- Lumi `/api/ai/chat` (งาน Task 13) และข้อความโจทย์/ตัวเลือกของ Promotion exam (ทั้งชุดยังเป็นไทย)

## ต้องทดสอบเพิ่ม
- เล่นผ่านหน้าเว็บจริงในโหมด EN ว่า toast ของ Arcade/ร้านค้า/โปรไฟล์ไม่เหลือไทย
