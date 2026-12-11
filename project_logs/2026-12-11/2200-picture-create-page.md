# 2026-12-11 22:00 — หน้าสร้างภาพ (วันละ 1 ภาพ)

## สรุป
ผู้เล่นวาดภาพเองได้ที่ `/mini-game/picture/create` แล้วเผยแพร่ลงหน้าเล่นออนไลน์ทันที
ตามที่ผู้ใช้เลือก: วาดด้วยมืออย่างเดียว, เผยแพร่ทันทีแต่ผู้ดูแลซ่อนได้, วันละ 1 ภาพ
รายละเอียดและการตัดสินใจที่ผมทำเองอยู่ใน spec หัวข้อ "ผู้เล่นสร้างภาพ"

## ไฟล์ที่แก้/เพิ่ม
- `server/migrate-picture-creations-by-players.js` (ใหม่) + `migrations/versions.js`, `migrations/definitions.js`, `server.js`:
  migration `202612110002` เพิ่ม sequence ของ id (เริ่ม 1001), คอลัมน์ `created_day`, unique index วันละภาพ
- `server/pictureCreationRoutes.js`: `GET /quota`, `POST /api/picture-creations`, `POST /:id/hide` (ผู้ดูแล),
  `creator_name`/`mine` ในรายการ, ผู้สร้างเล่นภาพตัวเองไม่ได้รางวัล (`own`)
- `server/i18n/areas/picture.js`: ข้อความ error ใหม่สองภาษา
- `server/tests/picture-creations.test.js`: เทสใหม่ 1 ตัว (ข้อมูลผิด, วันละภาพรวมส่งพร้อมกัน, ไม่ได้รางวัลภาพตัวเอง, เพื่อนได้รางวัล, ซ่อนได้เฉพาะผู้ดูแล)
- `client/src/pages/PixelthonCreate.jsx`: หน้าวาดจริงแทนหน้า "เร็วๆ นี้"
- `client/src/components/picture/pictureGrid.js` (+test): `gridFromColors`
- `client/src/pages/PicturePuzzlePage.jsx`: "โดย ชื่อ"/"ภาพของคุณ" บนการ์ดและหน้าเล่น, ปุ่มซ่อนของผู้ดูแล, ข้อความเมื่อเล่นภาพตัวเอง
- `client/public/locales/{th,en}/translation.json`: `picture.create.*` และคำใหม่ใน `picture.creations.*` ลบ `miniGameHub.pixelthon.comingSoon`
- `docs/superpowers/specs/2026-12-11-picture-creations-design.md`

## ผลกระทบ
- schema: migration ใหม่บน `picture_creations` (ไม่แตะตาราง `arcade_*` หรือคลังโจทย์กลาง)
- ภาพของผู้เล่นไม่อยู่ใน `problems` จึงไม่กระทบ `test:problems` / `test:bilingual`

## ทดสอบแล้ว
- server: `migrations-startup`, `server-messages-lang`, `picture-puzzle`, `picture-creations` บน DB ทดสอบ 34/34 (เทสใหม่ fail ก่อนเขียน route แล้ว pass)
- client: lint 0 error, `npm test` 158/161 (3 ตัวที่ fail มีมาก่อน)
- dev server จริง: วาดด้วยการคลิกและลาก (เจอบั๊กลากเร็วแล้วช่องขาด แก้ด้วยการระบายตามเส้นระหว่างจุด แล้วลองซ้ำผ่าน),
  ไม่มีชื่อแล้วกดเผยแพร่ขึ้นเตือน, ใส่ชื่อแล้วขึ้นขั้นยืนยัน (กดยกเลิก), เปลี่ยนขนาดแล้วภาพร่างเดิมไม่หาย,
  จอ 375px ไม่ล้น, เส้นตารางเห็นครบทุกช่อง (แก้จากเส้น 1px ที่หายเมื่อย่อผืนภาพ)

- เผยแพร่จริงบนหน้าเว็บ (ผู้ใช้อนุญาต): วาดกากบาทแดง 8×8 ชื่อ "กากบาทแดง (ภาพทดสอบ)" ได้ id 1001 ใน dev DB
  พาไปหน้าเล่นที่ขึ้น "ภาพของคุณ" ส่งคำตอบถูกแล้วขึ้น "นี่คือภาพของคุณ จึงไม่มีรางวัล" เหรียญคงที่ 13,859
  การ์ดขึ้นในหน้าเล่นออนไลน์ และกลับไปหน้าสร้างแล้วขึ้น "วันนี้คุณสร้างภาพไปแล้ว"

## ยังไม่ได้ทดสอบ
- ปุ่มซ่อนของผู้ดูแลยังไม่ได้ลองบนหน้าเว็บ (บัญชีที่เปิดอยู่ไม่ใช่ผู้ดูแล) เทสอัตโนมัติครอบไว้แล้ว
- ภาพทดสอบ 1001 ยังอยู่ใน dev DB ผู้ดูแลกดซ่อนได้

## เพิ่มเติม: บัญชีทดสอบสร้างภาพได้ไม่จำกัด
- ตัวแปร `PICTURE_UNLIMITED_EMAILS` (อีเมลคั่นด้วยจุลภาค) ใน `server/pictureCreationRoutes.js`
  บัญชีที่อยู่ในรายการ: quota ตอบ `canCreate: true` เสมอ และภาพถูกบันทึกโดยไม่มี `created_day`
  ดัชนีวันละภาพจึงไม่นับภาพเหล่านี้ บัญชีอื่นยังวันละ 1 ภาพเหมือนเดิม
- อีเมลจริงอยู่ใน `server/.env` (git ไม่เก็บ) ไม่ได้อยู่ในโค้ด จดตัวแปรไว้ใน `docs/deploy.md`
- เทส "an account listed in PICTURE_UNLIMITED_EMAILS ..." สร้างได้ 5 ภาพรวมการส่งพร้อมกัน 2 ภาพ
  ส่วนบัญชีที่ไม่อยู่ในรายการโดน 429 ตอนภาพที่สอง picture-creations ผ่าน 10/10
- ผลกระทบ: ถ้าเอาอีเมลออกจากรายการ ภาพที่สร้างไว้ตอนไม่จำกัดจะไม่นับเป็นภาพของวันนั้น
