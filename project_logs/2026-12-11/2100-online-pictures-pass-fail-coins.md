# 2026-12-11 21:00 — ภาพออนไลน์: ผ่าน/ไม่ผ่าน และเหรียญตามขนาดภาพ

## สรุป
ผู้ใช้ตัดสินว่าโจทย์สร้างเอง (เล่นออนไลน์) ไม่มีดาว มีแค่ผ่านหรือไม่ผ่าน
รางวัลเป็นเหรียญอย่างเดียว ไม่มี XP ตามขนาดภาพ: 8×8 = 10, 10×10 = 30, 16×16 = 50, 32×32 = 100
และจำกัดการสร้างภาพวันละ 1 ภาพต่อผู้เล่น (ไม่จำกัดจำนวนสี) ซึ่งยังไม่ได้ทำ เพราะหน้าสร้างภาพยังไม่เปิดให้ใช้

## ไฟล์ที่แก้
- `server/picture-creations/source.js`: `RULES` เปลี่ยนรางวัลเป็นเหรียญตามขนาด XP เป็น 0
- `server/picture-creations/creations.json`: สร้างใหม่ด้วย `node scripts/build-picture-creations.js`
- `server/pictureCreationRoutes.js`: เลิกนับโทเคนและให้ดาว อ่านรางวัลจาก `RULES` ไม่ใช่จากแถวในตาราง
  (แถวที่ seed ไปแล้วยังเก็บค่าเก่า และ migration ที่รันแล้วห้ามแก้) API ไม่ส่ง `stars`, `tokens`, `par` แล้ว
- `server/pictureStars.js`: ลบ `starsForRule` (ไม่มีใครใช้แล้ว)
- `server/tests/picture-creations.test.js`: เทสรางวัลตามขนาด, ไม่มี XP, ไม่มีดาว, จ่ายครั้งเดียว
- `client/src/pages/PicturePuzzlePage.jsx`: การ์ดและหน้าเล่นของภาพออนไลน์ไม่แสดงดาวและโทเคน แสดงเหรียญและป้าย "ผ่านแล้ว"
- `client/public/locales/{th,en}/translation.json`: เพิ่ม `picture.creations.reward/firstClearReward/replayNote` แก้ `intro` ลบ `picture.tokensApprox`
- `docs/superpowers/specs/2026-12-11-picture-creations-design.md`, `CONTEXT.md`: บันทึกการตัดสินใจ

## ผลกระทบ
- ไม่แตะ schema: คอลัมน์ `par`, `best_tokens`, `stars`, `xp_reward`, `coin_reward` ยังอยู่ แต่ไม่ถูกอ่าน (`best_tokens`, `stars` เขียน 0)
- 24 ด่านฝึกยังมีดาวและรางวัลเดิมทุกอย่าง

## ทดสอบแล้ว
- `node --test tests/picture-creations.test.js tests/picture-puzzle.test.js` บน DB ทดสอบ: 14/14
  (เทสใหม่ fail ก่อนแก้ แล้ว pass หลังแก้)
- dev server จริง: `/mini-game/picture/online` การ์ดแสดง +10/+30/+50/+100 เหรียญ ไม่มีดาว
  ส่งคำตอบภาพ 32×32 ที่ผ่านไปแล้ว ขึ้น "ภาพตรงแล้ว!" กับข้อความเล่นซ้ำ ไม่มีดาว/โทเคน และเหรียญไม่เพิ่ม
- client: lint 0 error, `npm test` 157/160 (3 ตัวที่ fail มีมาก่อน)

## ยังไม่เสร็จ
- จำกัดการสร้างวันละ 1 ภาพ: ทำพร้อมหน้าสร้างภาพ
- ยังไม่ได้ลองผ่านภาพออนไลน์ครั้งแรกผ่านหน้าเว็บ (เพื่อไม่เพิ่มเหรียญในบัญชีของผู้ใช้) เทสอัตโนมัติครอบการจ่ายครั้งแรกแล้ว
