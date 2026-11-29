# 2026-11-29 23:23: ปิดช่องโค้ดผู้เรียนอ่านรหัสลับของ server (บั๊ก C1)

## สิ่งที่แก้
- `server/pythonRunner.js`
  - เพิ่ม `learnerEnvironment()`: Python ของผู้เรียนได้ env แค่ตาม allow-list ไม่ใช่ `process.env` ทั้งก้อน
  - `pythonCommand()` รับ `sandboxUser`, `sudoPath`, `env` และ `timeoutMs`
  - บน Linux ที่ตั้ง `PYTHON_SANDBOX_USER` จะรันผ่าน `sudo -n -u <user> -- env -i ... timeout -s KILL <วินาที> prlimit ... python`
  - ตอน sandbox: chmod โฟลเดอร์ชั่วคราวเป็น 777 ให้ผู้ใช้ sandbox อ่านโค้ดและเขียนไฟล์ได้
- `Dockerfile`
  - ติดตั้ง `sudo` และสร้างผู้ใช้ `pyrunner`
  - เพิ่ม `/etc/sudoers.d/pysim-runner` (`node ALL=(pyrunner) NOPASSWD: ALL` พร้อม `!use_pty`, umask 0) แล้วตรวจด้วย `visudo -cf`
  - ตั้ง `ENV PYTHON_SANDBOX_USER=pyrunner`
- `server/tests/python-runner-sandbox.test.js` (ใหม่, 5 เทส) และเพิ่มเข้า `pretest` ใน `server/package.json`
- `server/tests/python-runner-limits.test.js`: ปักค่า `sandboxUser: ''` ในเทส prlimit เพราะใน container ค่าเริ่มต้นเปิด sandbox

## เหตุผล
ตรวจบั๊ก (`docs/bug-reports/2026-11-29-bug-hunt.md` ข้อ C1) พบว่า submission ที่พิมพ์คำตอบเฉพาะเมื่อ `'DATABASE_URL' in os.environ`
ได้คะแนนผ่าน แปลว่าโค้ดผู้เรียนเห็นรหัสฐานข้อมูลและคีย์ทั้งหมด ล้าง env อย่างเดียวไม่พอบน Linux
เพราะผู้ใช้เดียวกับ server อ่าน `/proc/1/environ` ได้ จึงต้องรันเป็นผู้ใช้อื่นด้วย

## ทดสอบจริง
- **Windows (เครื่อง dev):** `node --test` เทส runner ทั้ง 3 ไฟล์ผ่าน 8 ข้อ (ข้าม 1 ข้อที่เป็น Linux only)
  - ในเทส: ตั้ง `DATABASE_URL`/`SUPABASE_SECRET_KEY`/`AUTH_SMTP_PASS` ใน process แล้วโค้ดผู้เรียนมองไม่เห็นสักตัว
- **Linux:** สร้าง image เล็กจาก `node:22-bookworm-slim` ใช้ขั้นตอน sudo และ pyrunner เดียวกับ `Dockerfile` แล้วรันเป็น `node`
  - ใส่ `DATABASE_URL` จริงเข้า container แล้วโค้ดผู้เรียนเห็น `[]`
  - อ่าน `/proc/1/environ` ได้ `PermissionError`
  - รันเป็น `pyrunner` (uid 999)
  - ภาษาไทยและ `input()` ทำงาน
  - `while True: pass` ถูกหยุดที่ 2 วินาที ไม่มี python/timeout/sudo ค้าง
  - เขียนไฟล์ในโฟลเดอร์ย่อยแล้วโฟลเดอร์ชั่วคราวถูกลบหมด
  - ลิสต์โตไม่หยุดได้ MemoryError ภาษาไทย
  - เทส runner 3 ไฟล์ใน container ผ่าน 9/9
- **ชุดเทส server:** ดูผลใน commit (`npm test`, `test:submit`, `test:grader`)

## ผลกระทบ
- ตัวตรวจทุกตัวเรียก API เดิม ไม่ต้องแก้ตาม
- รันเป็น `sudo` เพิ่มเวลาเริ่มโปรแกรมเล็กน้อยต่อครั้ง (ยังไม่ได้วัดบนเครื่อง มข.)
- matplotlib จะสร้าง cache ฟอนต์ใหม่ใน `/home/pyrunner` ครั้งแรก

## ยังไม่เสร็จ
- **ยังไม่ได้ build image เต็มและทดสอบบนเครื่อง มข.** ต้อง rebuild ตอน deploy รอบหน้าแล้วลองส่งคำตอบจริง
- **ยังไม่ตัดเครือข่ายของ Python ผู้เรียน:** ต้องเพิ่มสิทธิ์ให้ container
- **โปรแกรมของผู้เรียนหลายคนรันเป็น `pyrunner` คนเดียวกัน:** ในทางทฤษฎีจึงอ่านโฟลเดอร์ชั่วคราวของกันและกันได้ระหว่างรัน (ไม่มีความลับ แค่โค้ดคำตอบ)
