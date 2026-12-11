# ตรวจ id ในพาธ และอัปเดต dependency ฝั่ง server

**วันที่:** 2026-12-12 01:00

## ที่แก้
แก้ข้อ A และ B ของรอบที่ 2 ใน `docs/bug-reports/2026-12-11-pentest.md`

### B: id ผิดรูปแบบได้ 500
- **`server/server.js`**: `app.param` ชุดเดียวกับ `id`, `userId`, `lessonId`, `moduleId`, `roomId`, `mailId`, `historyId`, `exerciseId`
  - id ไม่ใช่จำนวนเต็มบวกในช่วง int ได้ 400 ก่อนถึง query
  - แทน `app.param('exerciseId')` ตัวเดิมที่ทำไว้เมื่อคืน
- **`server/i18n/areas/common.js`**: เพิ่ม `common.badId`
- **`server/arcade/bot-api.js`**: middleware กันบอทเปลี่ยนจาก `'/api/arcade/rooms/:id'` เป็น regex ที่รับเฉพาะ id ตัวเลข
  - ทดสอบกับแอปเล็กๆ แล้วว่า Express เรียก `app.param` กับ path ของ `app.use` ด้วย
  - path เดิมจะทำให้ `/rooms/create` และ `/rooms/join` ได้ 400 ถ้าลำดับการลงทะเบียนเปลี่ยน
- **`server/tests/pentest-2026-12-11.test.js`**: เพิ่ม subtest B
  - ยิง GET 25 route และ POST 8 route ด้วย `abc`, `1.5`, `99999999999`, `-1` ต้องไม่ได้ 500
  - ล้มก่อนแก้ ผ่านหลังแก้

### A: dependency ที่มีช่องโหว่
- **`server/package.json` และ lock**:
  - ลบ `react-router-dom` (server ไม่ได้ใช้)
  - `npm audit fix`: `multer` 2.5.0, `body-parser` 2.4.0, `follow-redirects` 1.16.3, `qs` 6.17.2
  - `nodemailer` 10.6.6 ยังตรึงแบบตรงตัว
- **ผลตรวจ**: `npm audit --omit=dev --audit-level=low` ฝั่ง server ได้ 0

## เหตุผล
- **B**: ลิงก์ที่พิมพ์ผิดทำให้ server log เป็น error ทั้งที่ไม่ใช่ความผิดของระบบ ควรบอกผู้เล่นว่าลิงก์ผิด (400)
- **A**: `multer` และ `body-parser` โดน DoS ได้ และ server เปิดรับอินเทอร์เน็ต
  - CI `repository-safety.yml` ไม่ยอมให้มีช่องโหว่ระดับใดเลยใน production dependency

## ผลกระทบ
- **ชื่อพารามิเตอร์เหล่านี้ต้องเป็นตัวเลขเสมอ**: route ใหม่ที่ใช้ชื่อเหล่านี้กับค่าที่ไม่ใช่ตัวเลขจะได้ 400 ทันที (บันทึกไว้ใน handoff แล้ว)
- **ตรวจแล้วว่าไม่มี route เดิมใช้ชื่อเหล่านี้กับค่าที่ไม่ใช่ตัวเลข**
  - client ไม่เคยส่ง id ที่ไม่ใช่ตัวเลข
  - guest ถูก route ของ userId ปฏิเสธ (403) อยู่แล้ว
- **ไม่แตะ schema**: Bot AI ไม่เปลี่ยนพฤติกรรม เปลี่ยนแค่ path ของ middleware กันบอท
  - เทส arcade-bots ผ่าน 27/27, arcade-room-settings 8/8, arcade-membership 12/12

## ตรวจแล้ว
- server lint ไม่มี error และไม่มีคำเตือนในโค้ดที่เปลี่ยน
- **ชุดเทสเต็มหลังแก้ A–E**: server `npm test` 476/476 (+ pretest 127 ผ่าน 1 ข้าม), `test:submit` 10/10, `test:grader` 23/23, client test 161/161, client lint 0 คำเตือน

## C: dependency ฝั่ง client (ทำต่อในรอบเดียวกัน)
- **`client/package.json` และ lock**:
  - `npm audit fix`: `react-router(-dom)` 7.18.7, `follow-redirects`, `ws`
  - `overrides.dompurify` 3.5.1
  - `i18next` ^27.2.12 และ `react-i18next` ^18.0.3 (ต้องขึ้นพร้อมกัน)
  - `i18next-http-backend` 4.1.3 (ตรึง)
- **เหตุผล**: CI `repository-safety.yml` ไม่ยอมให้มีช่องโหว่ระดับใดเลย (`--audit-level=low`)
- **breaking changes ที่ตรวจกับโค้ดแล้ว**:
  - ไฟล์แปลไม่มีค่าว่าง
  - `fallbackLng` และ `escapeValue` ตั้งไว้เองแล้ว
  - ไม่ได้ใช้ option ที่ถูกลบ
  - `Trans` มี 2 จุด
  - Docker ใช้ Node 22
- **ผลตรวจ**:
  - audit ฝั่ง client ได้ 0
  - client test 161/161, lint ไม่มี error, build และ bundle-size ผ่าน
  - browser: สลับภาษาไปกลับได้ครบ `Trans` ถูกทั้งสองภาษา
- **รีสตาร์ท dev server**: รีสตาร์ท client (Vite) ของ preview ที่ผมรันไว้ เพื่อให้ bundle dependency ใหม่

## D: คำเตือน hooks ฝั่ง client (ทำต่อในรอบเดียวกัน)
- **ผล**: client lint ได้ 0 error, 0 warning (จาก 9 warning) แก้ตามเจตนาของแต่ละ effect ไม่ได้ปิดกฎ (รายละเอียดใน bug report หัวข้อ "การแก้ D")
- **บั๊กจริง**: `CompetitiveArena.jsx` เปลี่ยนบัญชีโดยไม่รีโหลดแล้วฟีดอาจเป็นของคนเดิม
  - และทุกครั้งที่เหรียญหรือ XP อัปเดต ฟีดถูกโหลดใหม่ทั้งหมด
- **ตรวจแล้ว**: client test 161/161 และ browser หน้า Competitive, ร้านค้า, ด่านเรื่องราว, ตารางอันดับ, แบบฝึกหัด ไม่มี console error

## E: ล็อกตอนจ่ายรางวัล
- **`server/server.js`**: เพิ่ม `withPlayerLocked` และใช้ใน `POST /api/exercises/:exerciseId/submit` และ `POST /api/mini-game/modules/:moduleId/progress`
- **`server/tests/pentest-2026-12-11.test.js`**: เทส E ส่งพร้อมกันสองครั้งทุกข้อในบทที่ 1 ต้องจ่าย XP ครั้งเดียว
  - **ผ่านทั้งก่อนและหลังแก้**: rate limit ทำให้ race เกิดยาก
- **`server/tests/picture-creations.test.js`**: id `abc`/`0` คาด 400 แทน 404 ตามข้อ B (ชุดเทสเต็มรอบก่อนจับได้)
- **ผลกระทบ**: สองเส้นนี้ถือ lock แถวผู้เล่นตลอดการเขียน แต่ไม่ล็อกตอนรัน Python
  - การรันโค้ดอยู่ก่อนเปิด transaction จึงไม่ทำให้คำขออื่นของผู้เล่นรอนาน

## ที่ยังไม่ได้ทำ
- ไม่มีข้อค้างจากรายงานนี้แล้ว
