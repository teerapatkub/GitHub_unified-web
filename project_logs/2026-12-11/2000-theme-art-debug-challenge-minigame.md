# 2026-12-11 20:00 — พื้นหลังธีมในหน้า Debug Lab, Challenge และมินิเกม

## ปัญหา
ผู้ใช้ที่ใส่ธีมจากร้านค้าเห็นภาพพื้นหลังของธีมในหน้าเรียนรู้และ Arcade แต่หน้า Debug Lab, Challenge และมินิเกมเป็นพื้นตารางธรรมดา

## สาเหตุ
ภาพธีมถูกวาดด้วยกฎ `html[data-theme^="shop-theme-"] .bg-pysim-surface:is(.min-h-screen, .h-dvh)` ใน `client/src/index.css`
หน้าเรียนรู้และ Arcade มี wrapper เต็มจอที่ตรงกฎนี้ ส่วนสามหน้านี้ไม่มี

## ที่แก้
- `client/src/index.css`: เพิ่ม `.app-theme-art` ให้ใช้กฎเดียวกัน (ภาพเดียวกัน ม่านขาวด้านล่างเดียวกัน ติดกับจอ)
- `client/src/App.jsx`: ใส่ `app-theme-art` ให้ `<main>` เมื่ออยู่ที่ `/debug`, `/challenge`, `/mini-game/*`, `/exercise`, `/story` (สองหน้าหลังเพิ่มตามที่ผู้ใช้ขอรอบสอง)
- `client/src/pages/MiNi_Game.jsx`: เอา `bg-slate-50` ออกจากกรอบนอกของด่านเรื่องราว ไม่งั้นทับภาพธีม (ไม่มีธีมก็ยังเป็นสีเดิม เพราะพื้นหลังของแอปคือ rgb(248,250,252) เท่ากับ slate-50)
  ไม่มีธีมจากร้านค้า = ไม่มีอะไรเปลี่ยน
- หน้า Pixelthon (`MiniGameHub.jsx`, `PixelthonHome.jsx`, `PixelthonCreate.jsx`, `PicturePuzzlePage.jsx`):
  ใส่ `on-art` ให้หัวข้อ ลิงก์ย้อนกลับ คำบรรยายภาพ และป้ายที่วางบนภาพธีมโดยตรง ให้อ่านออก (กติกาเดียวกับ Leaderboard/Achievements)

## ทดสอบแล้ว (dev server จริง ธีมอวกาศ)
- `/mini-game`, `/mini-game/picture`, `/mini-game/picture/levels`, `/mini-game/play/1`, `/debug`, `/challenge` แสดงภาพธีมเหมือน Arcade
- `/exercise/1`, `/story/1` แสดงภาพธีมรอบแผงเนื้อหา
- จอ 375px ทั้ง 9 หน้าไม่ล้นแนวนอน (scrollWidth 375)
- eslint ไฟล์ที่แก้ ไม่มี error

## ผลกระทบ
- ไม่แตะ schema / server / Bot AI
- แตะหน้าของ Person 1 (`/exercise`, `/story`) บันทึกใน `docs/handoff-to-person-1.md` แล้ว
- `/promotion-exam` และ `/lesson` ยังเป็นพื้นธรรมดาเหมือนเดิม
