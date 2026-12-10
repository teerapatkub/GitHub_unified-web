# บันทึกการทำงาน

- วันที่และเวลา: 2026-10-28 16:17 (+07:00)
- สรุปการแก้ไข:
  - `server/migrations/index.js`: เพิ่มตัวตรวจสถานะที่รายงาน migration version ซึ่งไม่รู้จักหรือยัง pending
  - `server/server.js`: ใช้ตัวตรวจเดียวกันทั้ง readiness check และ startup preparation แทนข้อความ error ทั่วไป
  - `server/tests/migrations-startup.test.js`: เพิ่ม regression tests สำหรับข้อความของ migration ที่ไม่รู้จักและ migration ที่ยัง pending
- เหตุผล: startup ล้มด้วยข้อความ `Database migrations are incomplete` ซึ่งไม่เผยสาเหตุ แม้ migration status มี version ที่ช่วยวินิจฉัยได้
- ผลกระทบ: ไม่มีการเปลี่ยน schema หรือข้อมูลฐานข้อมูล; log startup จะระบุ version ที่ผิดปกติชัดเจนขึ้น
- ผลตรวจสอบ: `node --test tests\migrations-startup.test.js` ผ่าน 15/15; `npm run lint` ผ่านโดยไม่มี error และมี warning เดิม 30 รายการ
- ตรวจ metadata ด้วยคำสั่ง `SELECT` แบบอ่านอย่างเดียว: DB มี migration `202610260001`–`202610270001` ที่ไม่มีใน source ปัจจุบัน ได้แก่ `arcade_receipt_achievement_rewards`, `achievements_easy_difficulty`, `arcade_round_kinds`, `arcade_spectator_guesses`, `arcade_guess_payouts`; ไม่มีการแก้ไขฐานข้อมูล
- สิ่งที่ยังไม่เสร็จ/ต้องทดสอบเพิ่มเติม: ต้อง deploy source ที่มี migration เหล่านี้และ schema/โค้ดที่เข้าคู่กัน หรือประสานผู้ดูแล source ที่ apply migration เหล่านี้ก่อน; ห้ามลบ migration rows หรือข้าม readiness guard โดยไม่ตรวจ compatibility

## ติดตามผล 16:35 (+07:00)

- เพิ่ม log หลัง HTTP listener bind สำเร็จ แต่ก่อน prepare dependency/migrations เพื่อบอกว่า process ยังเริ่มต้นและ application traffic ยังถูก gate
- เพิ่ม regression test ยืนยัน callback สถานะ listening ทำงานระหว่าง preparation
- เหตุผล: ก่อนหน้านี้ server แสดงข้อความสำเร็จหลัง prepare เท่านั้น ทำให้ช่วงรอ dependency ดูเหมือนคำสั่ง `node server.js` เงียบ
- ผลตรวจสอบ: ทดสอบ targeted และ lint หลังแก้
