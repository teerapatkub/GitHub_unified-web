# 2026-12-11 19:00 — แก้หน้า Arcade, แบบฝึกหัด และโปรไฟล์ที่โหลดไม่ได้

## สรุป
หน้า Arcade เข้าไม่ได้ และตรวจพบว่าหน้าแบบฝึกหัดกับหน้าโปรไฟล์พังด้วย ทั้งหมดมาจาก commit merge ของทีมใน `deploy/main` (`6b2fd5f`, `a5c0e01`) ที่นำเข้ามาใน `c0dcc73`

## ที่แก้
- `client/src/pages/Arcade/widgets/BattleRoyaleGameplayView.jsx`: คอมเมนต์ JSX บรรทัด 216 ขาด `}` ปิด
- `client/src/pages/Arcade/widgets/PublicRoomBrowser.jsx`: ลบฟอร์มค้นหาห้องที่ซ้ำ (และ `<div>` ที่ไม่ได้ปิด)
- `client/src/pages/ExercisePage.jsx`: คืนเป็น `f8e5f0f` (ฉบับที่พังมีฟังก์ชันซ้ำ, regex ผิด, ตัวแปรที่ไม่มี)
- `client/src/pages/ProfilePage.jsx`: คืนเป็น `f8e5f0f` (ฉบับที่พังมีตัวเลือกรูปชุดเก่าที่ไม่มี state และ API)
- `client/public/locales/{th,en}/translation.json`: เติมคีย์ `codingWorkspace` 11 ตัวของปุ่มเพิ่มไฟล์

## เหตุผล
- ไฟล์ของทีมใน `f8e5f0f` (ก่อน merge) ผ่าน eslint ทั้ง 4 ไฟล์ และสร้างบน `a64c628` ซึ่งตรงกับ main ของเรา จึงใช้เป็นฉบับที่ถูก
- คำแปล `round1Note` / `difficultyDefault` ที่รายงานไปก่อนหน้าว่าหาย จริงๆ อยู่ใน `client/src/pages/Arcade/translations.js` แล้ว ไม่ต้องแก้

## ทดสอบแล้ว
- `npm run lint` (client): 0 error (ก่อนแก้ 11)
- `npm run build` (client): สำเร็จ
- `npm test` (client): 157/160 — 3 ตัวที่ล้มเป็นของเดิม (beginner ถูกล็อก, ข้อความทัวร์สองภาษา, ข้อความไทยใน `pictureGuide.js` / `appTour.js` / `LessonPage.jsx`) ส่วนเทส Arcade room browser 2 ตัวที่เคยล้มเพราะ parse error ผ่านแล้ว
- dev server จริง:
  - `/matchmaking` ขึ้นหน้า Arcade มีช่องรหัสห้องช่องเดียว เปิดกล่องสร้างห้องแล้วเห็นระดับ "ผสมง่าย-กลาง"
  - `/profile` แสดงโปรไฟล์ของ pong ครบ
  - `/exercise/1` เปิดได้ กด "เพิ่มไฟล์" ตั้งชื่อ `my-helper.py` แล้วได้แท็บไฟล์ใหม่

## ผลกระทบ / ยังไม่เสร็จ
- หน้าแบบฝึกหัดเสียความสามารถจาก `e3be7aa` ที่โหลดโค้ดที่ส่งล่าสุดกลับมา (บันทึกใน `docs/handoff-to-person-1.md`)
- ยังไม่ได้แก้ข้ออื่นจากการตรวจโค้ด: post-test เดาคำตอบได้, pre/post ใช้คลังเดียวกัน, `allowNewer: true`, คำใบ้ข้อ 20/23 เฉลย
- ไม่ได้แตะ server, ไม่ได้รัน test ฝั่ง server
