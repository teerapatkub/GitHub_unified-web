# เซ็ตโลกเวทมนต์ (Arcane Realm) — ไฟล์ต้นฉบับ pixelfx

เซ็ตของตกแต่งระดับ LEGENDARY ที่ทำด้วย [pixelfx](https://github.com/patch-gg/pixelfx) (MIT) เมื่อ 2026-11-23
ทุกชิ้นวาดเป็นพิกเซลอาร์ตด้วยโค้ด ไฟล์ในโฟลเดอร์นี้คือต้นฉบับ เก็บไว้เพื่อแก้แล้วสร้างรูปใหม่ได้

| ชิ้น | ต้นฉบับ | ผลลัพธ์ที่เว็บใช้ |
|---|---|---|
| ธีม (ภาพพื้นหลัง) | `realm-backdrop.js` (480×270) | เดิม `arcane-theme.png` · **ตั้งแต่ 2026-11-23 ใช้ภาพวาดของเจ้าของ `arcane-theme.webp` แทน** (migration `202611230002`) |
| กรอบโปรไฟล์ (เคลื่อนไหว) | `realm-frame.js` (64×64, วน 2.4 วิ) | `server/seed-assets/frame-arcane.svg` (แถบเฟรม PNG ใน SVG) |
| รูปโปรไฟล์ | `realm-avatar.js` (48×48) | `server/seed-assets/avatar-shop-arcane.png` (×10 = 480×480) |
| เอฟเฟกต์คลิก | `realm-sigil.js` (96×88, 1.05 วิ) | เล่นสดบนหน้าเว็บ: `client/src/fx/pixelfx/fx/arcane/realm-sigil.js` |

ส่วนที่ไม่ได้ทำด้วย pixelfx: ฉากเคลื่อนไหวของธีม (ละอองเวทลอยขึ้น และดวงไฟวิญญาณล่องผ่าน)
เขียนเป็น canvas ในเว็บ `client/src/fx/ambientScenes.js` (`arcaneScene`) และสีของธีมอยู่ใน `client/src/themes/shopPalette.js`
ทั้งสองเลือกจากคำว่า `arcane` ในชื่อไฟล์รูปธีม

## สร้างรูปใหม่

1. Clone pixelfx: `git clone https://github.com/patch-gg/pixelfx` (ทำที่ commit `5294518`)
2. คัดลอก `realm-*.js` ไปที่ `pixelfx/src/fx/arcane/` และ `still.mjs`, `svgstrip.mjs` ไปที่ `pixelfx/tools/`
3. ดูผลระหว่างแก้: `node tools/render.mjs arcane/realm-sigil --bg light --zoom 3 --opts '{"light":0.35}'`
   แล้วเปิด `records/arcane/realm-sigil/contact.png` (พื้นสว่าง เพราะหน้าเว็บเป็นการ์ดสีขาว)
4. ส่งออก:
   ```bash
   node tools/still.mjs arcane/realm-backdrop ../unified-web/server/seed-assets/arcane-theme.png --scale 4 --opts '{"light":0.6}'
   node tools/still.mjs arcane/realm-avatar ../unified-web/server/seed-assets/avatar-shop-arcane.png --scale 10 --opts '{"light":0.7}'
   node tools/svgstrip.mjs arcane/realm-frame ../unified-web/server/seed-assets/frame-arcane.svg --title "กรอบโลกเวทมนต์ — Arcane Realm Frame"
   ```
5. ถ้าแก้ `realm-sigil.js` ให้คัดลอกไปทับ `client/src/fx/pixelfx/fx/arcane/realm-sigil.js` ด้วย
6. `node tools/check.mjs arcane/realm-sigil arcane/realm-frame` ต้องผ่าน

## ข้อจำกัดที่ต้องรู้

- **หน้าเว็บเป็นพื้นสว่าง:** แสงแบบ additive ของ pixelfx จะกลืนกับพื้นขาว เอฟเฟกต์คลิกจึงใช้ขอบม่วงเข้มใต้เส้นสว่างทุกเส้น
  และเว็บเล่นด้วย `light: 0.35`
- **กรอบโปรไฟล์ห้ามวาดเข้าไปในรัศมี 25 จาก 32:** กรอบวางทับรูปโปรไฟล์ ส่วนนั้นจะบังหน้า
- **กรอบเป็น SVG ไม่ใช่ GIF:** GIF ทำได้แค่โปร่งใสหรือไม่โปร่งใส และ pixelfx ต้องใช้ ffmpeg ในการทำ GIF
