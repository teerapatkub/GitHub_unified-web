# 2026-12-03 16:00 — โค้ดผู้เรียนต่อเครือข่ายและเรียกโปรแกรมอื่นไม่ได้แล้ว (ปิด C1 ส่วนที่เหลือ)

## สิ่งที่แก้
- **ใหม่ `server/learner-guard.py`**: ตัวเริ่มของโค้ดผู้เรียนทุกครั้ง ปิดทางออกก่อน แล้วค่อยรันไฟล์ผู้เรียนเป็น `__main__`
  - **Linux (Docker): ตัวกรอง seccomp** ให้ kernel ปฏิเสธ (EPERM) สิ่งเหล่านี้:
    - `socket`, `execve`, `execveat`, `ptrace`, `process_vm_writev`, `io_uring_setup`, `tkill`
    - `kill` / `tgkill` ไปหา process อื่นที่ไม่ใช่ตัวเอง
    - syscall ของ ABI อื่น (int 0x80 จะทำให้ process ถูกปิด)
    - รองรับ x86_64 และ aarch64 ถ้าติดตั้งตัวกรองไม่ได้ จะ **ไม่รัน** (fail closed, exit 70)
  - **ทุกแพลตฟอร์ม: audit hook** ปฏิเสธการเปิด socket, ค้น DNS, subprocess, `os.system`, exec, fork, kill
    ด้วย `PermissionError` ข้อความไทย บน Windows (เครื่อง dev) มีแค่ชั้นนี้
    - ยกเว้น `socket.socketpair()` (asyncio ใช้) และ `platform._syscmd_ver` (pandas เรียก `cmd /c ver` บน Windows)
  - **ผลที่ผู้เรียนเห็นเหมือนเดิม:** `__name__`, `sys.argv[0]`, `sys.path[0]`, import ไฟล์ข้างเคียง, ตัด frame ของตัวกันออกจาก traceback
- **`server/pythonRunner.js`**: คำสั่งรันกลายเป็น `python learner-guard.py <ไฟล์>` (ทั้งแบบ sudo/prlimit และแบบตรง)
- **เทส**
  - ใหม่ `server/tests/python-runner-network.test.js`
  - ปรับ `python-runner-sandbox.test.js` และ `python-runner-limits.test.js` ให้ตรงกับคำสั่งใหม่

## เหตุผล
bug report C1: โค้ดผู้เรียนเปิดการเชื่อมต่อไปพอร์ตฐานข้อมูลได้ รหัสลับปิดไปแล้วเมื่อ 2026-11-29
แต่เซิร์ฟเวอร์ยังถูกใช้ยิงออกนอกเครื่อง หรือสแกนเครื่องข้างๆ ในเครือข่าย มข. ได้

## สิ่งที่พลาดระหว่างทาง (เก็บไว้ไม่ให้ทำซ้ำ)
- **บล็อกการ import `_posixsubprocess` / `ctypes`:** `import subprocess` พังทั้งโมดูลบน Linux จึงบล็อกที่การเรียกแทน
- **ห้ามแก้ `__defaults__`/`__code__` เพื่อกันคนปิด hook:** `namedtuple` ตั้ง `__defaults__` เอง ทำให้ logging และ asyncio พัง
  จึงเอาออก ไม่จำเป็นด้วย เพราะ seccomp คือชั้นที่บังคับจริง
- **asyncio และ pandas บน Windows** ใช้ socket/subprocess ภายใน จึงเพิ่มข้อยกเว้นสองจุดข้างบน

## ทดสอบจริง
- **`node --test` ไฟล์ runner 3 ไฟล์:**
  - Windows: ผ่านหมด (ข้ามเทส Linux 1 ข้อ)
  - ใน image `pysim-sandbox-test` (Linux, รันเป็น pyrunner ผ่าน sudo): 16/16
  - ผ่านรวมถึงเทสที่ "เลี่ยง hook ด้วย ctypes เรียก libc ตรง" โดย kernel ปฏิเสธ `socket()`=-1 EPERM,
    `system()` ไม่ได้รัน shell, `kill(1,0)`=-1 EPERM
- **ใน image `pyarena-app` (Linux, มี venv จริง):** asyncio, pandas, numpy, matplotlib รันได้ปกติ ส่วนการต่อ 1.1.1.1:80 ถูกปฏิเสธ
- **`npm run test:grader` (เฉลยทุกข้อที่ตรวจอัตโนมัติได้ 148 ข้อผ่านตัวกัน):**
  - Windows: 20/20
  - Linux: ตก 5 ข้อ คือ tkinter #82–86 ซึ่งตกเหมือนกันโดยไม่มีตัวกัน เพราะ image ไม่มี tkinter (ดูด้านล่าง)
- **เทสของสคริปต์ Python ตัวอื่นที่รันผ่าน runner เดียวกัน**
  (code-metrics, round-kinds, debug-lab, hardcoded-answer, lumi-code-request, mini-game-grader): 37/37

- **`npm test` ทั้งชุด:**
  - ไฟล์ unit 127/128 (ข้าม 1)
  - ไฟล์ที่ใช้ฐานข้อมูล ตก 3 ใน `local-llm-practice-tasks.test.js` ไม่ได้มาจากงานนี้:
    เทสเดิมยังคาดว่า Challenge ได้ starter ของโมเดล แต่ commit `b627f89` (2026-11-30) เปลี่ยนให้ Challenge เริ่มจากช่องว่าง
    ตอนนั้นรันชุดนี้ไม่ได้เพราะ Docker ปิดอยู่ แก้เทสให้ตรงกับพฤติกรรมใหม่แล้ว
  - ไฟล์นั้นกับ `submit-integrity` รันซ้ำ: 39/39

## ผลกระทบ
- **ทุกโหมดที่รัน Python บนเซิร์ฟเวอร์:** โจทย์ที่ต้องใช้เครือข่ายหรือ subprocess จริงต้องเป็น `is_auto_gradable = 0`
  (ตอนนี้ไม่มีข้อที่ตรวจอัตโนมัติข้อไหนใช้)
- **ไม่กระทบ schema, Bot AI หรือ Pyodide ฝั่ง client**
- **บนเครื่อง มข.:** ต้อง rebuild image จึงจะมีผล

## ยังไม่เสร็จ / เจอเพิ่ม
- **ยังไม่ได้ทดสอบบนเครื่อง มข. จริง**
- **พบบั๊กเดิม (ไม่เกี่ยวกับงานนี้):** image Docker ไม่มี tkinter แต่โจทย์ tkinter 5 ข้อ (#82–86) ถูกตั้งเป็นตรวจอัตโนมัติได้
  เพราะ `mark:gradable` รันบน Windows ผลคือบน production ไม่มีใครส่งข้อเหล่านี้ผ่าน
  และถึงติดตั้ง tkinter แล้ว `Tk()` ก็ยังต้องมีจอ (display) ด้วย
