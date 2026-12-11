# RLS ทุกตาราง + view ทำงานด้วยสิทธิ์ผู้เรียก — 2026-12-11 21:20

## ที่มา
`tests/migrations-postgres.test.js` ไม่ผ่านบนฐานใหม่ เพราะมี 4 ตารางที่ไม่ได้เปิด RLS:
- `achievement_reward_items`
- `competitive_generated_pool`
- `lesson_quiz_sessions`
- `mini_game_choices`

**สาเหตุ:**
- migration Data API เปิด RLS ให้เฉพาะตารางที่มีอยู่ตอนที่มันรัน
- `lockDownPublicSchema` เปิดซ้ำให้ทุกครั้งที่บูต แต่เฉพาะฐานที่อยู่บน host อื่น
- ฐาน local จึงไม่ได้ ส่วนฐานบน Supabase ทุกตารางเปิดไว้อยู่แล้ว

พอแก้ตารางแล้ว เทสไปติดข้อถัดไปต่อ: view `mini_game_exercises` ไม่มี `security_invoker`
- บนฐาน dev ที่เป็น Supabase ไม่มีค่านี้ทั้งสี่ view
- สาเหตุคือ migration ที่ rebuild view สร้างใหม่โดยไม่ใส่ค่านี้

## สิ่งที่แก้
- `server/migrate-rls-every-table.js` (migration `202612110004` `rls_on_every_table`)
- `server/migrate-invoker-views.js` (migration `202612110005` `views_run_as_caller`)
- ลงทะเบียนใน `server/migrations/versions.js`, `server/migrations/definitions.js` และ `server/server.js`
- `CLAUDE.md` (Database Rules): ตารางใหม่ต้องเปิด RLS เอง และ migration ที่สร้าง view ต้องตั้ง `security_invoker` เอง
- `docs/handoff-to-person-1.md`

## ทำไมไม่แก้ที่ต้นทาง
- SQL ของ view อยู่ใน checksum ของ core migration
- `lockDownPublicSchema` ก็อยู่ใน checksum ของหลาย migration
- ถ้าแก้สองจุดนี้ ฐานที่มีอยู่ทุกตัวจะบูตไม่ขึ้น ("Applied migration ... differs from the repository")

## ผลกระทบ
- server เชื่อมต่อในฐานะเจ้าของตาราง (ไม่ได้ FORCE RLS) แอปจึงทำงานเหมือนเดิม
- คนที่ถูกกันออกคือ role ของ Data API (`anon`/`authenticated`) เท่านั้น
- `202612110004` รันบนฐาน dev ไปก่อนที่จะแยกส่วน view ออกเป็น migration `0005` จึงไม่ได้แก้ไฟล์ `0004` หลังรันแล้ว

## ทดสอบแล้ว
- `tests/migrations-postgres.test.js` บนฐานใหม่ชื่อ `pyarena_rls_mig_test` (สร้างแล้วลบทิ้ง)
  - ก่อนแก้: ไม่ผ่าน (4 ตาราง แล้วต่อด้วย view)
  - หลังแก้: ผ่าน
- ฐาน dev (Supabase): `202612110004` และ `202612110005` รันแล้ว query ยืนยันว่าไม่เหลือตารางที่ไม่เปิด RLS หรือ view ที่ไม่มี `security_invoker`
- หน้าเว็บจริงหลังแก้: `/debug`, `/challenge`, `/learn`, `/mini-game/picture/levels` โหลดปกติ ไม่มี API ไหนตอบ 4xx/5xx
- `npm test` ฝั่ง server: ผ่าน 126/128 ข้อที่ไม่ผ่านคือ `lesson-quiz-secrecy.test.js` ตัวเดิมที่ไม่ผ่านอยู่ก่อนแล้ว

## ยังเหลือ
- production จะได้ทั้งสอง migration ตอน deploy ครั้งถัดไป
- `lesson-quiz-secrecy.test.js` ยังไม่ผ่านเหมือนเดิม
