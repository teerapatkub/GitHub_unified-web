# คำแปลภาษาอังกฤษของโจทย์ 81 ข้อ (migration) — 2026-12-11 20:27

## ที่มา
- ข้อ 2 จากการตรวจ UI: ในโหมดภาษาอังกฤษ Debug Lab กับ Challenge ยังขึ้นภาษาไทย เพราะโจทย์ 81 ข้อไม่มี `title_en`/`desc_en`
- รายงานรอบก่อนผมบอกว่าต้องรอ `NVIDIA_API_KEY` ซึ่งผิด โปรเจคเลิกใช้ NVIDIA ไปแล้ว ส่วน `scripts/translate-problems.js` ยังไม่ถูกย้ายไปใช้ Ollama
- ผู้ใช้เลือกให้แปลเองแล้วส่งเป็น migration

## สิ่งที่แก้
- **`server/migrate-problem-english.js` (ใหม่)**: คำแปลที่เขียนเอง 81 ข้อ
  - ข้อบทเรียน 51–120
  - ข้อ Competitive 145–152 และ 200–202
  - เขียนเฉพาะ `title_en`/`desc_en` ที่ยังว่าง และเฉพาะแถวที่ `title_th` ตรงกับที่แปลไว้
  - ข้อ 151 และ 152 คงคำไทยที่โปรแกรมต้องพิมพ์ไว้ (ไม่มีเลขคู่ / หนาว / ปกติ / ร้อน)
- **ลงทะเบียน migration**:
  - `server/migrations/versions.js`: `PROBLEM_ENGLISH_VERSION = '202612110003'`
  - `server/migrations/definitions.js`: `createProblemEnglishMigration`
  - `server/server.js`: เพิ่มเข้า `applicationMigrations`
- **`server/server.js` `GET /api/learning/ai-task`**: งานที่หยิบจากคลังโจทย์ ดึงชื่อและคำอธิบายจาก `problems` ใหม่ทุกครั้งที่โหลด
  - ถ้าไม่แก้จุดนี้ งาน EN ที่แจกไปก่อนแล้วจะยังเป็นภาษาไทยต่อไป
  - เช่นงานของ pong: ข้อ 80 ใน Debug Lab และข้อ 117 ใน Challenge
- **เทส**:
  - `server/tests/problem-english.test.js` (ใหม่)
  - เพิ่ม subtest ใน `server/tests/local-llm-practice-tasks.test.js`
- **เอกสาร**:
  - `CLAUDE.md` หัวข้อสองภาษา: บอกว่า `translate:problems` ยังใช้ไม่ได้ และโจทย์ใหม่ให้ส่งคำแปลเป็น migration
  - `scripts/translate-problems.js`: ข้อความ error ชี้ไปวิธีใหม่
  - `docs/handoff-to-person-1.md`

## ผลกระทบ
- ไม่แตะ `starter_code`, `solution_code`, `test_cases` ผลตรวจคำตอบจึงไม่เปลี่ยน
- ไม่เปลี่ยน schema และไม่กระทบ Arcade หรือบอท
- production จะได้คำแปลเองตอนบูตครั้งถัดไป เพราะ migration รันอัตโนมัติ
- `GET /api/learning/ai-task` query ฐานเพิ่ม 1 ครั้งเมื่อมีงานค้างอยู่

## ทดสอบแล้ว
- **เทส server**:
  - `tests/problem-english.test.js`: เห็นมันไม่ผ่านก่อนแก้ (ฐานใหม่มี 79 ข้อที่ขาดคำแปล) หลังแก้ผ่าน 6/6
  - `tests/local-llm-practice-tasks.test.js` + `tests/submit-integrity.test.js`: ผ่าน 40/40 (subtest ใหม่ไม่ผ่านก่อนแก้)
  - `npm test` ทั้งชุด: 126/128 ผ่าน
- **ฐาน dev**:
  - migration รันตอน nodemon รีสตาร์ท
  - query ยืนยันว่าไม่มีโจทย์ข้อไหนขาด `title_en`/`desc_en` แล้ว
- **`bilingual-check.js` บนฐาน dev**: 4 ข้อที่เกี่ยวผ่าน
  - ครบ 219 ข้อ
  - hint ครบ
  - คงสตริงไทยที่ต้องพิมพ์ไว้ 11 ข้อ
  - ไม่มีไทยตกค้างในข้อความอังกฤษ
- **หน้าเว็บจริง**: บัญชี pong โหมดภาษาอังกฤษ
  - Debug Lab ขึ้น "Run async code with asyncio.run"
  - Challenge ขึ้น "Test a multiply function"
  - ทั้งสองหน้าไม่มีภาษาไทย ยกเว้น comment ไทยในโค้ดตั้งต้น ซึ่งไม่ได้แปลโดยตั้งใจ

## ที่ไม่ผ่าน (มีอยู่ก่อนแล้ว ไม่ได้มาจากงานนี้)
- **`npm test`**:
  - `lesson-quiz-secrecy.test.js` ไม่ผ่าน (`reading 'questions'`) ใช้ db ปลอมกับ `lessonContentRoutes.js` ที่งานนี้ไม่ได้แตะ
  - `migrations-postgres.test.js` ไม่ผ่าน เพราะ 4 ตารางไม่ได้เปิด row-level security: `achievement_reward_items`, `competitive_generated_pool`, `lesson_quiz_sessions`, `mini_game_choices`
- **`bilingual-check.js` บนฐาน dev**: hash ไม่ตรงกับ baseline 135 ข้อ เพราะโค้ดบนฐาน dev 133 ข้อขึ้นบรรทัดแบบ CRLF
- **`test:problems` บนฐาน dev**: ตาราง `*_pre_merge` ว่าง จึงเทียบไม่ได้ ต้องรันกับฐาน local เดิม (พอร์ต 5432) ซึ่งตอนนี้ไม่ได้เปิด

## ยังเหลือ
- ย้าย `scripts/translate-problems.js` ไปใช้ `server/ai/llm.js` (Ollama) ถ้ายังอยากแปลด้วยโมเดล
- คำอธิบายไทยของข้อ 104–106 ไม่มี backslash ในรูปแบบ regex
