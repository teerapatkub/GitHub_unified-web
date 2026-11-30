# แบบวัดระดับ 5 ข้อสำหรับคนที่เคยเขียนโปรแกรมมาบ้าง + Arcade เหลือ 3 ระดับความยาก

**วันที่:** 2026-11-30 ประมาณ 11:00

## สิ่งที่แก้

### 1. สมัครบัญชี: ตัวเลือก "เคยเขียนภาษาอื่นมาบ้าง"
- `server/placementRoutes.js`: เพิ่ม `BASIC_PLACEMENT` โจทย์ 5 ข้อ (สองภาษา) ผ่านที่ 3/5
  - `GET /api/advanced-validation?option_id=13` ได้ชุดนี้ ตัวเลือกอื่นหรือไม่ส่งได้ชุด 10 ข้อเดิม
  - `POST /api/assessment/submit` ตรวจด้วยชุดของตัวเลือกนั้น เฉลยยังอยู่ฝั่ง server
  - ผ่านแล้วตั้ง `lessons_unlocked = 1` พร้อมเลเวล ในคำสั่ง UPDATE เดียวกัน (ยังมีเงื่อนไข `level = 0`)
- migration ใหม่ `202611300002` (`server/migrate-placement-basic.js` ลงทะเบียนใน `migrations/versions.js`,
  `migrations/definitions.js`, `server.js`): เพิ่มคอลัมน์ `users.lessons_unlocked SMALLINT NOT NULL DEFAULT 0`
  และเปลี่ยน `level_value` ของตัวเลือก `some` จาก 10 เป็น 5 (เฉพาะถ้ายังเป็น 10)
  - **ไม่แก้ `db.js`**: ตอนแรกแก้ seed แบบสำรวจใน `db.js` แล้ว `migrations-startup.test.js` ล้ม เพราะ `db.js` เป็นส่วนหนึ่งของ
    checksum ของ core migration ที่ฐานจริงรันไปแล้ว ถ้า deploy ไปแบบนั้น server จะไม่ยอมบูต จึงย้อนกลับแล้วทำเป็น migration ใหม่
  - seed ใน `db.js` ยังเขียน 10 ไว้ แต่มันรันแค่ครั้งแรกที่สร้างฐาน migration ใหม่รันต่อจากนั้นเสมอ
- `server/lessonContentRoutes.js`: อ่าน `lessons_unlocked` แล้วส่ง `placement_unlocked` ทุกบท/บทย่อย
- `client/src/pages/LearningPage.jsx`: ข้ามล็อคเลเวลและล็อคลำดับเมื่อ `placement_unlocked`
- `client/src/pages/FriendLogin.jsx`: ส่ง `option_id` ตอนโหลดแบบทดสอบ

### 2. Arcade: ระดับความยากเหลือ ง่าย / ปานกลาง / ยาก
- `shared/arcadeConfig.json`: เพิ่ม `roomDifficulties` (`easy`, `medium`, `hard`)
  `default` ยังอยู่ใน `difficulties` เพื่อให้ห้องและประวัติแมตช์เก่าอ่านและกรองได้
- `server/arcade/lobby-api.js`: ห้องใหม่รับแค่สามระดับนั้น ค่าอื่น (รวม `default`) เป็น `easy`
- `CreateRoomModal.jsx`: เอาปุ่ม "ผสมง่าย-กลาง" ออก; `roomForms.js` ค่าเริ่มต้น `easy`; แก้ข้อความอธิบายทั้งสองภาษา

## เหตุผล
- แบบวัดระดับเดิมเขียนไว้สำหรับคนที่รู้ Python แล้ว คนที่เคยเขียนภาษาอื่นมาบ้างทำไม่ผ่านแล้วต้องเริ่มบทแรก
- ผู้ใช้ขอให้ Arcade เลือกได้แค่ ง่าย ปานกลาง ยาก

## ผลกระทบ
- schema: คอลัมน์ใหม่ใน `users` สร้างเองตอนบูต ไม่แตะตาราง `arcade_*`
- บอท: `botSkillByDifficulty` มีค่าของทั้งสามระดับอยู่แล้ว ห้อง `default` เก่ายังใช้ค่าเดิม
- คนที่ผ่าน "เขียน Python ได้แล้ว" (เลเวล 10) ก็ได้ `lessons_unlocked` ด้วย บทย่อยไม่ถูกล็อคตามลำดับอีก
- บัญชีที่ผ่านแบบวัดระดับไปก่อนหน้านี้ยังเป็น 0 (ไม่ได้ย้อนตั้งค่าให้)

## ทดสอบแล้ว
- `node --test tests/placement.test.js` 14/14 (เพิ่ม 5 เทสของชุด 5 ข้อ: ไม่ส่งเฉลย, 3/5 ผ่านได้เลเวล 5 + ปลดล็อค,
  2/5 ไม่ผ่าน, คำตอบของชุด 10 ข้อใช้กับชุด 5 ข้อไม่ได้, ทุกข้อมีคำตอบถูกข้อเดียว)
- `placement-http.test.js` (PostgreSQL จริง + Auth จริง) ผ่าน รวมเคสผู้ใช้ใหม่ผ่าน 3/5 ได้เลเวล 5 และ `lessons_unlocked = 1`
- `arcade-room-settings.test.js` 8/8 (เพิ่มเทส: medium/hard คงไว้, `default`/ว่าง/ค่าแปลก กลายเป็น `easy`)
- `migrations-startup.test.js` 14/14 หลังย้ายไปเป็น migration ใหม่
- server `npm test`: pretest 124/125 ผ่าน (1 ข้าม) ชุดหลัก 407/408 รอบแรก ตัวที่ล้มคือ checksum ข้างบน แก้แล้วรันไฟล์นั้นผ่าน
- `npm run test:arcade` ผ่านทั้งหมด
- client: lint 0 error (8 warning เท่าเดิม), `npm test` 140/140
- dev server จริง (ฐานทดสอบใหม่ `pyarena_bughunt_test`):
  - migration `202611300002` ถูกบันทึก, ตัวเลือก 13 = เลเวล 5
  - บัญชีเลเวล 0 ตอบแบบสำรวจ เลือก "เคยเขียนภาษาอื่นมาบ้าง" ได้แบบทดสอบ "ข้อที่ 1 / 5"
    ตอบถูก 3 ผิด 2 ได้ `{"score":3,"passScore":3,"passed":true,"user":{"level":5}}`
  - หน้าบทเรียน: ทั้ง 9 หมวดเปิดหมด ไม่มีบทไหนขึ้น "ทำบทก่อนหน้า" แม่กุญแจที่เหลือมีแค่ Competitive/Arcade ในเมนู (LV. 10)
  - Arcade: หน้าต่างสร้างห้องมี ง่าย (เลือกไว้) / ปานกลาง / ยาก และข้อความอธิบายใหม่ สร้างห้องระดับยากได้ `difficulty: "hard"`

## ยังไม่ได้ทำ / ต้องรู้
- ยังไม่ได้ commit
- บัญชีที่ผ่านแบบวัดระดับก่อนวันนี้ยังไม่ได้ปลดล็อคบทเรียน (ไม่ได้ย้อนตั้งค่าให้)
- ไม่ได้ลองฝั่งภาษาอังกฤษในเบราว์เซอร์ (ข้อความอังกฤษมีครบใน `BASIC_PLACEMENT` และเทสตรวจว่ามี)
