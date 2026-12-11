# ย้าย translate-problems.js ไปใช้ Ollama — 2026-12-11 23:23

## สาเหตุ
- `npm run translate:problems` ยังเรียก NVIDIA ผ่าน `NVIDIA_API_KEY` ซึ่งโปรเจคเลิกใช้แล้ว
- ทุกงาน AI อื่นใช้ Ollama ในเครื่องผ่าน `server/ai/llm.js` แล้ว (Spec 0004)
- สคริปต์นี้จึงใช้งานไม่ได้เลย

## สิ่งที่แก้
- **`server/scripts/translate-problems.js`**
  - เรียกโมเดลผ่าน `createLlmCaller` ชื่องาน `translate` ใช้คิวและการปิดโหมด thinking แบบเดียวกับงานอื่น
  - **การตั้งค่า**: ชื่อโมเดลของตัวเองคือ `LLM_TRANSLATE_MODEL` ไม่ยืมชื่อโมเดลของงานอื่น ถ้าว่างจะหยุดและบอกชื่อตัวแปรที่ต้องตั้ง
  - **ชื่อโมเดลซ้ำ**: ถ้าเป็นชื่อเดียวกับโมเดลตรวจหรือโมเดลคำแนะนำ จะเตือนให้รันตอนไม่มีใครเล่น
  - **เวลารอ**: `LLM_TRANSLATE_TIMEOUT_MS` ค่าเริ่มต้น 5 นาที เพราะโมเดล 4B บนเครื่องแปลช้ากว่าแชทมาก
  - **ฐานข้อมูล**: ใช้ `DATABASE_URL` ก่อนเหมือน `db.js` ของเดิมต่อ `PGHOST` เท่านั้น ซึ่งอาจเป็นคนละฐานกับที่ server ใช้
  - **รูปแบบคำตอบ**: ขอเป็น JSON object `{"items":[...]}` เพราะ json mode ของ Ollama ต้องเป็น object แต่ยังรับ array เปล่าได้
  - **ขนาด batch**: ค่าเริ่มต้นเปลี่ยนจาก 5 เป็น 1
  - **โครงไฟล์**: export ฟังก์ชันออกมา และรัน `main()` เฉพาะตอนเรียกจาก command line เพื่อให้เทส require ได้
  - **ที่คงไว้**:
    - การตรวจสตริงไทยที่ต้องพิมพ์ (`MUST_PRINT`)
    - การปฏิเสธคำแปลที่ยังมีไทยค้าง
    - การไม่แตะ `starter_code`, `solution_code`, `test_cases`
- **`server/tests/translate-problems.test.js`** (ใหม่ อยู่ใน `npm test`)
  - รันสคริปต์จริงเป็น child process กับฐานทดสอบ โดยใช้ Ollama ปลอม
  - ไม่ได้ตั้งโมเดลแปล: หยุด ไม่พูดถึง NVIDIA และไม่ยิง request
  - คำแปลดี: เขียนลงฐาน ส่งชื่อ `LLM_TRANSLATE_MODEL` ไปกับ request และ code/test case ไม่เปลี่ยน
  - คำแปลที่แปลสตริงไทยของข้อ 151 ทิ้ง: ถูกปฏิเสธ ไม่เขียนอะไรลงฐาน
  - `--dry`: ถามโมเดลแต่ไม่เขียนลงฐาน
- **เอกสาร**:
  - `CLAUDE.md`: หัวข้อสองภาษา
  - `docs/deploy.md`: ตารางตัวแปร
  - `server/ai/llm.js`: comment หัวไฟล์
  - `docs/handoff-to-person-1.md`

## ทดสอบแล้ว
- เทสใหม่ล้มก่อนแก้ (`pinnedStrings is not a function`) และผ่าน 4/4 หลังแก้
- รวมกับ `llm-queue.test.js` ผ่าน 11/11

## ทดสอบกับโมเดลจริง (หลัง commit `f084f42`)
- เปิด container `pyarena-ollama-local` (`ollama/ollama:0.30.0`, พอร์ต 127.0.0.1:11434, ใช้ GPU)
  - ในนั้นมีโมเดล `scb10x/typhoon2.5-qwen3-4b` อยู่แล้ว
- คำสั่งที่รัน: `LLM_TRANSLATE_MODEL=scb10x/typhoon2.5-qwen3-4b node scripts/translate-problems.js --dry --force --ids 151,152,60`
  - `--dry` ไม่เขียนอะไรลงฐาน
  - `--force` บังคับแปลข้อที่มีภาษาอังกฤษอยู่แล้ว เพราะตอนนี้ไม่มีข้อไหนขาดคำแปล
- ผล: ใช้เวลารวม 2 นาที (ข้อละราว 40 วินาที)
  - #60 "Handle Multiple Errors" ผ่าน
  - #152 "Check Temperature" ผ่าน
  - #151 ถูกปฏิเสธครบ 3 รอบ โมเดลแปลหรือสลับคำของสตริงที่โปรแกรมต้องพิมพ์ `ไม่มีเลขคู่` เช่นเขียนเป็น `เลขคู่ไม่มี`
    - การตรวจ `MUST_PRINT` จับได้ และไม่เขียนคำแปลผิดลงฐาน
    - ข้อแบบนี้ควรแปลด้วยมือใน migration ต่อไป เหมือนที่ทำไว้ใน `migrate-problem-english.js`
- เปิด container ทิ้งไว้ ปิดได้ด้วย `docker stop pyarena-ollama-local`
