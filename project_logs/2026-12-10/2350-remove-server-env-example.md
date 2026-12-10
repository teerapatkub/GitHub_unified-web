# ลบ `server/.env.example` ออกจากทั้งสอง repo

**วันที่:** 2026-12-10 23:50

## สิ่งที่แก้
- ลบ `server/.env.example`
- `docs/deploy.md`: ลิงก์ไปไฟล์นั้นเปลี่ยนเป็นข้อความว่าตารางในหัวข้อ "ตั้งค่าอะไรบ้าง" คือรายการที่ต้องตั้ง
- `server/scripts/llm-benchmark.js`: comment ที่อ้างถึงไฟล์นี้

## เหตุผล
ผู้ใช้ตรวจแล้วว่าค่าในไฟล์ไม่ใช่คีย์ที่ใช้งานได้ และ API ส่วนใหญ่ที่อ้างถึงเลิกใช้แล้ว จึงขอให้ลบไฟล์ทั้งไฟล์ออกจาก GitHub ทั้ง `teerapatkub/GitHub_unified-web` และ `MiKiKung1015/pyarena`

## ผลกระทบ
- ก่อนลบ ตรวจพบว่าโค้ดยังอ่าน 31 จาก 34 ตัวแปรในไฟล์ เช่น `DATABASE_URL`, `SUPABASE_*`, `LLM_*`
- คนที่ตั้ง server ใหม่ต้องดูรายการจากตารางใน `docs/deploy.md` แทน
- ตารางนั้นอาจไม่ครบทุกตัวแปรที่ไฟล์เดิมมี
- ยังมีไฟล์ตัวอย่างอื่นอยู่ครบ: `client/.env.example`, `server/.supabase-management.env.example`, `server/.tailscale.env.example`
- `scripts/security/repository-safety.test.mjs` ยังใช้ชื่อ `server/.env.example` เป็นตัวอย่าง path ที่อนุญาต ซึ่งเป็นการทดสอบชื่อไฟล์ ไม่ได้ต้องการให้ไฟล์มีอยู่

## ยังไม่ได้ทำ
- ไม่ได้ลบไฟล์ออกจากประวัติ git: ค่าเดิมยังอยู่ใน commit เก่าของ pyarena (`e3be7aa`, `6cc46bb`)

## ต่อ: `docs/deploy.md` ครบทุกตัวแปร (ผู้ใช้ขอ)
- หัวข้อ "ตั้งค่าอะไรบ้าง" เขียนใหม่จากตัวแปรที่ server อ่านจริง ได้มาจากการ grep `process.env` / `env.X` ทั้ง `server/` ไม่ได้มาจากไฟล์ตัวอย่างเดิม
- แบ่งเป็นกลุ่ม:
  - ฐานข้อมูล
  - Supabase
  - URL/พอร์ต
  - อีเมล
  - โมเดลภาษาในเครื่อง
  - ตัวรัน Python
  - ใช้เฉพาะสคริปต์และเทส
- ใส่ค่าเริ่มต้นตามโค้ด
- **ตัวแปรที่เพิ่มเข้าตาราง (เดิมไม่มี):**
  - `LLM_*` ทั้งชุด, `PGSSLMODE`, `PGSSLROOTCERT`, `DB_CONNECTION_LIMIT`, `SUPABASE_RLS_LOCKDOWN`
  - `TRUST_PROXY`, `CLIENT_DIST`, `NODE_ENV`, `COMPETITIVE_POOL_PER_TOPIC`
  - `PYTHON_BIN`, `PYTHON_SANDBOX_*`, `PYTHON_MEMORY_LIMIT_MB`
  - ตัวแปรของสคริปต์ และ `POSTGRES_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` ในฐานะตัวสำรอง
- **แก้ของผิด:**
  - เอา `NVIDIA_CODE_JUDGE_*` ออก เพราะไม่มีโค้ดอ่านแล้ว
  - `NVIDIA_*` ย้ายไปกลุ่มสคริปต์ เพราะใช้แค่ `translate:problems` และแชทบอทใช้ `LLM_*` แล้ว
- **ไม่ใส่:**
  - `MYSQL_*`: ใช้แค่ใน `scripts/archive/`
  - `GEMINI_*`: ใช้แค่ใน `server.backup-before-nvidia-ai.js`
  - ตัวแปรระบบ เช่น `PATH`, `TMP`
- **ตรวจแล้ว:** ทุกตัวแปรที่ server อ่าน (นอกเหนือจากกลุ่มที่ไม่ใส่) มีอยู่ใน `docs/deploy.md`
