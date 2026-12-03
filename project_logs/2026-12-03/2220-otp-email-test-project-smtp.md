# อีเมลยืนยันและลืมรหัสผ่านไม่ส่งในโหมด dev

**วันที่:** 2026-12-03 22:20

## อาการ

- อีเมลยืนยันตอนสมัคร บางครั้งไม่มาถึง
- อีเมลลืมรหัสผ่าน ไม่มาถึงเลย

## สิ่งที่พบ

ทั้งสองอย่างส่งผ่าน Supabase Auth และส่งเป็นลิงก์ ไม่ใช่รหัส 6 หลัก

- สมัคร: `auth.resend`
- ลืมรหัสผ่าน: `resetPasswordForEmail` ใน `server/auth/index.js`

**1. test project (`qfsrpupgxwsofdrzbwdw`) ไม่มี SMTP ของตัวเอง**
- `smtp_host = null` จึงใช้เมลของ Supabase เอง ซึ่งส่งได้แค่ 2 ฉบับต่อชั่วโมงทั้งโปรเจค
- สมัครกับลืมรหัสผ่านใช้โควตาเดียวกัน
- นี่คือเหตุที่ dev "บางครั้งไม่ส่ง"

**2. รอบที่ทดสอบวันนี้บน localhost ไม่ได้ส่งอะไรเลย**
- server ที่ตอบคือ preview `ui-check` ที่ต่อฐาน docker `pyarena_playtest`
- ฐานนั้นไม่มี `player_auth_identities` ของอีเมลนี้ server จึงข้ามการส่ง
- แต่ยังตอบข้อความ "ถ้ามีบัญชี…" ซึ่งตั้งใจไว้เพื่อกันการไล่เดาอีเมล

**3. production (`lnijkucfutyekbxquliq`) ตั้งค่าถูกแล้ว**
- ใช้ Gmail `smtp.gmail.com:465` ส่งได้ 30 ฉบับต่อชั่วโมง
- callback URL ครบ
- `--verify-smtp` ผ่าน
- บัญชีของผู้ใช้บน production เข้าระบบด้วย Google อย่างเดียว ยังไม่เคยมีการส่งอีเมลรีเซ็ต
  - ตรงกับที่ผู้ใช้ทดสอบบน dev มาตลอด

## สิ่งที่แก้

ตั้ง SMTP ของ test project ผ่าน Management API ให้ใช้ Gmail ตัวเดียวกับ production

| ค่า | ตั้งเป็น |
|---|---|
| `smtp_*` | ตาม `AUTH_SMTP_*` ใน `server/.supabase-management.env` |
| ชื่อผู้ส่ง | "PyArena (test)" |
| `rate_limit_email_sent` | 30 |

**ไม่ได้แก้โค้ด** และไม่มีรหัสผ่านหรือค่าลับใดถูกเขียนลง repo หรือ log

## การทดสอบ

- เรียก `resetPasswordForEmail` กับ test project:
  - ไม่มี error
  - `auth.users.recovery_sent_at` เปลี่ยนเป็น 2026-12-03 15:19:09 UTC ภายใน 2 วินาที
- อ่าน production แบบ read-only หนึ่ง query (ผู้ใช้อนุญาต):
  - ตรวจ binding และสถานะ `auth.users` ของบัญชีผู้ใช้
- Management token เดิมหมดอายุ ผู้ใช้สร้างใหม่แล้ว

## แก้เพิ่ม: server ของ dev บูตไม่ขึ้น (2026-12-04)

หลังผู้ใช้ตั้งรหัสใหม่แล้วล็อกอินไม่ได้ เพราะ server ที่ต่อ test project บูตไม่ผ่านการตรวจ migration
จึงตอบ 500 ทุก endpoint ผู้ใช้อนุญาตให้แก้ฐาน test ทั้งสองข้อ

**1. checksum ของ `202611180002` (english names) ไม่ตรงกับ repo**
- รัน `migrateEnglishNames` ซ้ำ ซึ่งเติมเฉพาะช่อง `*_en` ที่ว่าง
- แล้วอัปเดต checksum เป็นค่าของ repo ปัจจุบัน ใน transaction เดียว (1 แถว)

**2. มีสองแถวใน `app_schema_migrations` ที่ไม่มีใน repo**
- `202611160002` `survey_order_compatibility` และ `202611160003` `survey_options_order_compatibility`
- ลงเมื่อ 2026-11-16 ไม่พบใน branch หรือ log ใดของ repo
- สำรองทั้งตาราง (35 แถว) ไว้ที่ `_archive/test-db-app_schema_migrations-2026-12-04.json` (นอก Git) ก่อนลบ
- ลบเฉพาะสองแถวนี้หลังตรวจชื่อตรง ไม่ได้แตะตาราง survey

**ผล:** server บูตผ่าน `/api/config/google` ตอบ 200 และ `/api/auth/me` ตอบ 401 เมื่อยังไม่ล็อกอิน
ระหว่างบูต migration `202612030001` และ `202612030002` ถูกลงในฐาน test ตามปกติ

## ผลกระทบ

- dev ส่งอีเมลจริงผ่าน Gmail ของโปรเจค นับรวมโควตาส่งต่อวันของ Gmail ร่วมกับ production
- ไม่กระทบ schema, Bot AI หรือ Arcade

## ยังต้องทำ / ทดสอบ

- ~~ผู้ใช้ล็อกอินด้วยรหัสใหม่~~ ผ่านแล้ว (ผู้ใช้ยืนยัน 2026-12-04)
- ถามทีมว่าใครลง migration survey สองตัวนั้น ถ้ายังต้องใช้ ต้องเพิ่มเข้า repo ก่อนถึงจะลงแถวกลับได้

- ผู้ใช้ต้องดูว่าอีเมลที่ส่งเมื่อ 22:19 (เวลาไทย) มาถึงกล่องจดหมาย และกดลิงก์ตั้งรหัสใหม่ได้
- ทดสอบลืมรหัสผ่านบนเว็บจริง `https://pyarena.tail45e95d.ts.net/login`
- ถ้าจะทดสอบผ่าน localhost ต้องใช้ `npm run dev` ของ server ที่อ่าน `server/.env`
  - ห้ามใช้ preview `ui-check` ที่ต่อฐาน docker
- API อ่าน log ของ Supabase (`analytics/endpoints/logs.all`) ตอบ 410 แล้ว
  - ถ้าต้องดู log ให้ดูใน dashboard ที่ Logs → Auth
