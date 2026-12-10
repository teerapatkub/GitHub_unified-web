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
