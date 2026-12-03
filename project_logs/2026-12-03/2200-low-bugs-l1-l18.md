# แก้บัคระดับต่ำ L1–L18

**วันที่:** 2026-12-03 22:00
**ที่มา:** `docs/bug-reports/2026-11-29-bug-hunt.md` หัวข้อ "ต่ำ"

## สิ่งที่แก้

| # | แก้อะไร | ไฟล์ |
|---|---|---|
| L1 | ตัดบรรทัดโค้ดใต้ frame ภายในของ Pyodide ออกจาก traceback | `client/src/utils/sanitizePyErrorText.js` (+test) |
| L2 | `**ตัวหนา**` และ `` `โค้ด` `` ในสไลด์ คำถาม และตัวเลือก | `client/src/utils/inlineMarkdown.js` (+test), `client/src/components/learning/InlineMarkdown.jsx`, `LessonPage.jsx` |
| L3 | หน้าโหลดบทเรียนไม่สำเร็จแสดงข้อความ ไม่ใช่ JSON | `LessonPage.jsx` |
| L4 | แก้ไปพร้อม M3 แล้ว ตรวจซ้ำว่าขึ้น "บทนี้ยังล็อกอยู่" | — |
| L5 | `/profile/abc` ขึ้น "ไม่พบผู้ใช้คนนี้" | `ProfilePage.jsx` |
| L6 | ส่งผิดแล้วกด "ส่งใหม่" ได้ (server ส่ง `is_solved` มาด้วย) | `server.js`, `CompetitiveArena.jsx` |
| L7 | โจทย์ทดสอบไม่แสดงวันปิดรับ วันที่ต่างปีแสดงปี | `CompetitiveArena.jsx` |
| L8 | จดหมายไทยใช้ชื่อไทยของโจทย์ทดสอบ คำแนะนำ rubric เป็นภาษาของผู้ขอ | `server.js` |
| L9 | ข้อความ "AI ไม่พร้อม" ไม่โชว์ชื่อตัวแปร `.env` | `server/ai/localJson.js` |
| L10 | แก้ไปพร้อม C2 แล้ว | — |
| L11 | ปุ่มซื้อเซ็ตปิดเมื่อเงินไม่พอ dialog ไม่ให้ยืนยันยอดติดลบ | `ShopPage.jsx`, `PurchaseConfirmDialog.jsx` |
| L12 | "Heart" เป็น "หัวใจ" มีคำอธิบาย ของราคา 0 ขึ้น "รับฟรี" | `server/migrate-heart-cursor-name.js` (migration 202612030002), `ShopPage.jsx` |
| L13 | รางวัลเหรียญจริงในประวัติแมตช์เขียน "เหรียญ" แทน 🪙 และป้าย "เงินในแมตช์ที่หาได้" | `Arcade/translations.js`, `MatchHistoryRow.jsx` |
| L14 | โค้ดเป็น `<form onSubmit>` อยู่แล้ว ไม่ได้แก้ | — |
| L15 | print น้อยกว่าที่โจทย์ให้ ได้ข้อความบอกจำนวน print แทน "เหมือนพิมพ์คำตอบไว้ตรงๆ" | `server/problemGrader.js`, `server/i18n/areas/grader.js` |
| L16 | เกิน 99,999 แสดง "99,999+" tooltip บอกจำนวนจริง | `client/src/utils/coins.js` (+test), `ModeEntryHeader.jsx` |
| L17 | โค้ดในแบบฝึกหัดอยู่รอด Back/Forward (sessionStorage) | `ExercisePage.jsx` |
| L18 | `/api/ai/chat` ตอบ 503 เมื่อ AI ไม่พร้อม | `server.js` |

เทสใหม่ฝั่ง server:
- `tests/heart-cursor-name.test.js`
- `tests/competitive-retry-mail.test.js`
- เคสเพิ่มใน `hardcoded-answer.test.js` และ `local-llm-chat.test.js`

แก้ `local-llm-competitive.test.js` ให้คาดคำแนะนำ rubric เป็นภาษาไทยในคำขอภาษาไทย

## เหตุผล

เป็นรายการบัคระดับต่ำที่เหลือจากการตรวจเมื่อ 2026-11-29

ข้อที่ต้องตัดสินเอง:
- **L16:** เพดาน 99,999 เป็นการตัดสินใจของเจ้าของ (fix list item 11) จึงไม่เอาเพดานออก แค่ทำให้เห็นว่าถูกตัด
- **L15:** คำตอบยังถูกตัดสินว่าไม่ผ่านเหมือนเดิม เปลี่ยนแค่ข้อความให้บอกเหตุผลจริง

## ผลกระทบ

- **Schema:** ไม่เปลี่ยน
- **Migration ใหม่:**
  - แตะเฉพาะแถว `shop_items` ที่ `item_type = 'MOUSE_EFFECT'` และ `name = 'Heart'`
  - คำอธิบายเติมเฉพาะช่องที่ว่างอยู่
- **API:** `GET /api/competitive/challenges` มีฟิลด์ใหม่ `is_solved`
- **Rubric feedback ของ Competitive:**
  - เป็นภาษาไทยเมื่อคำขอเป็นไทย
  - คะแนนและรางวัลไม่เปลี่ยน
- **ไม่กระทบ:** Bot AI และระบบ Arcade ที่เกี่ยวกับคะแนน

## การทดสอบ

- **Client:**
  - `npm run lint`: 0 error (warning เดิม 8)
  - `npm test`: 149/149
- **Server:**
  - `npm test` (TEST_DATABASE_URL บน docker test db): 430 เทส ตกแค่ `local-llm-competitive` ซึ่งแก้ assertion แล้ว รันซ้ำผ่าน 8/8
  - `competitive-retry-mail` ผ่าน 3/3 (รันแยก)
  - `npm run test:grader` กับ `pyarena_playtest`: 20/20
- **Dev server (บัญชีทดสอบ เลเวล 1):** L1, L2, L3, L4, L5, L12 (ชื่อ), L16, L17, L18 ดูรายละเอียดในรายงานบัค

## ยังไม่ได้ทดสอบบนหน้าจอ

- **L6, L7, L13, L14:** ต้องเลเวล 10 บัญชีทดสอบยังเข้าไม่ได้
  - L6 กับ L8 ทดสอบผ่าน API ในเทส server แล้ว
- **L11 และป้าย "รับฟรี":** บัญชีทดสอบมีของครบทุกชิ้น
