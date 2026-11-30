# ลำดับบทเรียนในโปรไฟล์ + ช่วงเลเวลของระดับ (บั๊ก M1, M2)

**วันที่:** 2026-11-30 ประมาณ 12:30

## สิ่งที่แก้
### M1: "กำลังเรียน" ชี้ผิดบท / รายการบทเรียนเรียงสลับหมวด
- `server/server.js` `/api/profile`: เรียงด้วย `modules.order_index` ก่อน แล้วค่อย `lessons.order_index`
- `server/server.js` `/api/mini-game/modules`: บั๊กเดียวกัน แก้แบบเดียวกัน
- ตรวจแล้วว่า `studentProgressRoutes.js` (ตาราง admin) และ `/api/course-content` เรียงถูกอยู่แล้ว

### M2: "ระดับสูง" ตั้งแต่เลเวล 3 และข้อสอบเลื่อนขั้นหาย
- `server/levels.js`: เพิ่ม `TIERS`, `tierForLevel()`, `isPromotionLevel()` — Beginner 1–4, Intermediate 5–9, Advanced 10+
- `server/server.js`: `normalizePlayerLevel(number)` ใช้ `levels.tierForLevel`; `/api/user/profile` ส่ง
  `progression.promotionExamEligible` และ `promotionStage`
- `server/promotionExamRoutes.js`: export `stageForTier`

## เหตุผลที่เลือกช่วงนี้
- เลเวล 5 คือที่แบบวัดระดับ "เคยเขียนภาษาอื่นมาบ้าง" พาไป และเลเวล 10 คือที่ "เขียน Python ได้แล้ว" พาไป
  และเป็นเลเวลที่ Competitive/Arcade เปิด ระดับจึงตรงกับทั้งสองจุดนี้
- ข้อสอบเลื่อนขั้นยังคำนวณเลเวลปลายทางจาก tier function ตัวเดียว จึงไป 5 และ 10 เอง

## ผลกระทบ
- โจทย์ Challenge ที่ AI สร้างใช้ระดับนี้ใน prompt ด้วย เลเวล 3–9 จะได้โจทย์ระดับ Beginner/Intermediate แทน Advanced
- ไม่แตะ schema, ไม่แตะ Arcade/บอท
- การ์ด "ถึงเวลาสอบเลื่อนขั้น" ในหน้าบทเรียนจะเริ่มขึ้นที่เลเวล 4 และ 9 (ก่อนหน้านี้ไม่เคยขึ้นเลย)
- ข้อสอบยังเข้าผ่าน URL `/promotion-exam` ได้ทุกเลเวลในระดับนั้นเหมือนเดิม (ไม่ได้เพิ่มการบังคับ)

## ทดสอบแล้ว
- `tests/lesson-order-and-tiers.test.js` (ใหม่ บูต server จริงบนฐานทดสอบ, เพิ่มใน `npm test`) 7/7
- server `npm test`: pretest 124/125 (1 ข้าม), ชุดหลัก 415/415; `promotion-exam.test.js` 6/6
- client: lint 0 error (8 warning เท่าเดิม), `npm test` 140/140
- dev server จริง (`pyarena_bughunt_test`, ผู้ใช้เลเวล 4 ที่เรียนบท 1 จบแล้ว):
  - หน้าบทเรียน: การ์ด "ถึงเวลาสอบเลื่อนขั้นแล้ว … ระดับเริ่มต้น → ระดับกลาง" ขึ้น
  - หน้าโปรไฟล์: ป้าย "ผู้เริ่มต้น" ที่เลเวล 4, "กำลังเรียน" = บท 2 "ไวยากรณ์พื้นฐาน และคำสั่งแสดงผล print()" (เดิมชี้บท 5)

## ยังไม่ได้ทำ
- ยังไม่ได้ commit
