# ดึงงานของเพื่อนจาก pyarena เข้า main

**วันที่:** 2026-12-15 23:28

## สิ่งที่ทำ

`main` ยังไม่มีงานที่เพื่อนทำบน pyarena เมื่อ 2026-12-12 (Competitive Arena, หัวข้อบทเรียน, migration ลำดับแบบสำรวจ)
รวมถึงการแก้ i18n ของ 3 ไฟล์ Competitive ที่ทำบน pyarena เมื่อ 2026-12-14 ครั้งนี้ดึงทั้งหมดเข้า `main` แล้ว

ที่มาของงาน (บน pyarena):
- `deb6893` และ `cefac6a`: งานของ teerapatkub วันที่ 2026-12-12
- `95c1a32`: ย้ายข้อความ Competitive เข้าไฟล์แปล

วิธีทำ:
- ใช้ `git diff e136b82 deploy/main` แล้ว `git apply --index` ลงบน `main`
- ประวัติของสอง repo ไม่เกี่ยวกัน จึง merge ตรงๆ ไม่ได้
- ก่อนดึง ได้ตรวจแล้วว่า diff นี้ตรงกับ `c5a0f45..95c1a32` ทุกบรรทัด ต่างกันแค่ตำแหน่งบรรทัด
  จึงเพิ่มเฉพาะงานของเพื่อน ไม่ได้ย้อนอะไรของ `main`
- หลังดึง tree ของ `main` ตรงกับ pyarena main `8153eb1` ทุกไฟล์

ไฟล์ที่เปลี่ยน (18 ไฟล์):

| ส่วน | ไฟล์ |
|---|---|
| Client | `CompetitiveArena.jsx`, `CompetitiveGenerator.jsx`, `CompetitiveLessonTopics.jsx` (ใหม่), `admin/pages/CompetitiveChallengePage.jsx`, `locales/{th,en}/translation.json` |
| Server | `competitiveAi.js`, `lessonQuizAi.js`, `db.js`, `server.js` |
| Migration | `migrations/{definitions,index,versions}.js` |
| เทส | `tests/competitive-ai.test.js`, `tests/lesson-quiz-ai.test.js`, `tests/migrations-startup.test.js` |
| เอกสาร | `docs/handoff-to-person-2-competitive-i18n.md`, work log ของ 2026-12-14 |

ไฟล์ `client/src/components/CompetitiveLessonTopics.jsx` ที่เคยอยู่ในเครื่องแบบ untracked เป็นรุ่นก่อนแก้ i18n
จึงแทนด้วยรุ่นจาก pyarena แล้ว ส่วนรุ่นเดิมสำรองไว้ใน scratchpad ของ session

## การทดสอบ

| ชุดทดสอบ | ผล |
|---|---|
| `npm run lint` (client) | ผ่าน |
| `npm test` (client) | 175/175 |
| `competitive-ai`, `lesson-quiz-ai`, `migrations-startup` | ผ่านทั้งหมด |
| `migrations-postgres` บนฐานทดสอบว่างที่สร้างแล้วลบทิ้ง | ผ่าน |

ส่วน Arcade (bot unit/integration, migration) ทดสอบผ่านไปแล้วบน tree เดียวกันนี้ ตอน push pyarena `8153eb1`

## ผลกระทบ

- **Migration ใหม่ของเพื่อน:** `survey_order_compatibility` และ `survey_options_order_compatibility`
  เข้ามาพร้อมกัน เซิร์ฟเวอร์จะรันเองตอนบูต
- **sync กับ pyarena:** ตอนนี้ `main` = pyarena แล้ว รอบหน้ากลับไป sync แบบ tree ได้ตามเดิม
  (ต้องเช็ค commit ใหม่ของเพื่อนบน pyarena ก่อนทุกครั้ง)

## สิ่งที่ยังค้าง

- **Gemini กลับมาที่ `competitiveAi.js` และ `lessonQuizAi.js`:**
  - ใช้ `GEMINI_COMPETITIVE_*` และ `GEMINI_LESSON_*`
  - ขัดกับตาราง AI Models ใน `CLAUDE.md` ที่บอกว่า Competitive ใช้โมเดลในเครื่อง
  - ผู้ใช้เคยบอกว่าน่าจะแค่ทดสอบ เรื่องนี้ยังไม่ได้ตัดสิน
- **ชื่อโมเดล hardcode:** `lessonQuizAi.js` ใช้ `'gemini-3.5-flash-lite'` เป็นค่าสำรองเมื่อไม่ได้ตั้ง `GEMINI_LESSON_MODEL`
  ขัดกฎ "ห้าม hardcode ชื่อโมเดลเป็น fallback" ใน `CLAUDE.md` ยังไม่ได้แก้ เพราะเป็นงานของเพื่อน
- **ยังไม่ได้ push:** commit นี้ยังไม่ได้ขึ้น origin
