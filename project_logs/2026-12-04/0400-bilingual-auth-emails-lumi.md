# อีเมลสมัครและลืมรหัสผ่านแบบใหม่ (ไทย+อังกฤษ มี Lumi)

**วันที่:** 2026-12-04 04:00

## สิ่งที่แก้

เดิมทั้งสองโปรเจคใช้อีเมลค่าเริ่มต้นของ Supabase เป็นภาษาอังกฤษล้วน มีแค่หัวข้อกับลิงก์

ผู้ใช้เลือกแบบ B จากตัวอย่าง 4 แบบ (`docs/mockups/email/`) และให้เปลี่ยนแมวเป็น Lumi

| ไฟล์ | ทำอะไร |
|---|---|
| `server/auth/authEmails.js` (ใหม่) | สร้างหัวเรื่องและ HTML ของอีเมลสมัคร (`confirmation`) และลืมรหัสผ่าน (`recovery`) จาก layout เดียว |
| `server/auth/productionSettings.js` | ส่ง template ไปพร้อมค่าอื่นตอน `--apply` และตรวจว่าบันทึกตรง |
| `server/scripts/configure-supabase-auth.js` | เพิ่ม `--apply-templates` ส่งเฉพาะ template ไปโปรเจคที่ `PYARENA_ENV_FILE` ชี้ |
| `client/public/email/lumi-smile.png`, `lumi-happy.png` (ใหม่) | รูปหน้า Lumi 192px ตัดจาก `NPC_lumi` |
| `server/tests/auth-emails.test.js` (ใหม่) + `package.json` | เทส template |

รายละเอียดของอีเมล:
- หัวเรื่อง: "ตั้งรหัสผ่านใหม่ · Reset your password" และ "ยืนยันอีเมลของคุณ · Confirm your email"
- ลิงก์อยู่ทั้งในปุ่มและเป็นข้อความให้คัดลอก
- บอกอายุลิงก์ 1 ชั่วโมง ค่าเดียวกับ `mailer_otp_exp` ที่ส่งไปพร้อมกัน ข้อความจึงตรงกับอายุจริงเสมอ
- เขียนเป็นตาราง + inline style เพราะแอปเมลตัด CSS ส่วนใหญ่ทิ้ง

## ใช้กับโปรเจคไหนแล้ว

- **test project (`qfsrpupgxwsofdrzbwdw`):** ตั้งแล้วด้วย
  `PYARENA_ENV_FILE=server/.env EMAIL_ASSET_BASE_URL=https://pyarena.tail45e95d.ts.net node scripts/configure-supabase-auth.js --apply-templates`
  อ่านกลับมาตรงกับที่ส่ง
- **production:** ยังไม่ได้ตั้ง

## การทดสอบ

- `node --test tests/auth-emails.test.js tests/production-auth-settings.test.js tests/auth.test.js`: 33/33
- `configure-supabase-auth.js --check` บน production ยังผ่าน
- ขอลืมรหัสผ่านผ่าน dev server: `auth.users.recovery_sent_at` เปลี่ยนภายใน 9 วินาที
  ยังไม่ได้ดูอีเมลจริงในกล่องจดหมาย

## ผลกระทบ

- รูป Lumi ชี้ไปที่ `https://pyarena.tail45e95d.ts.net/email/...`
  - ตอนนี้เว็บจริงยังไม่มีไฟล์นี้ (ตอบหน้า index.html) อีเมลทดสอบจะยังไม่เห็นรูปจนกว่าจะ deploy
- `--apply` บน production จะส่ง template ไปด้วยเสมอ
- ไม่กระทบ schema, Bot AI, Arcade

## ยังต้องทำ

1. ~~ผู้ใช้ดูอีเมลทดสอบในกล่องจดหมาย~~ ผู้ใช้ยืนยันว่าดูดี (2026-12-04)
2. deploy เว็บให้มี `client/public/email/` แล้วตรวจว่ารูปขึ้น
3. รัน `node scripts/configure-supabase-auth.js --apply` บน production
