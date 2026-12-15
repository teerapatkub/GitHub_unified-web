# Handoff → Person 2: ข้อความในหน้า Competitive ย้ายเข้าไฟล์แปลแล้ว

**ผู้แก้:** Person 3 · **วันที่:** 2026-12-14
**ไฟล์:**
- `client/src/pages/CompetitiveArena.jsx`
- `client/src/components/CompetitiveGenerator.jsx`
- `client/src/components/CompetitiveLessonTopics.jsx`
- `client/public/locales/{th,en}/translation.json`

## ทำไมต้องแก้

งานวันที่ 2026-12-12 (`deb6893` + merge `cefac6a`) ใช้ไฟล์ทั้งสามจากฐานเดือนตุลาคม ทำให้ข้อความที่เคยย้ายเข้าไฟล์แปลไปแล้วกลับมาเขียนตรงในโค้ด
เทส `client/src/i18n/hardcodedText.test.mjs` จึงไม่ผ่าน 2 ข้อ:
- มีข้อความไทยนอก comment และนอกไฟล์แปล
- มีข้อความอังกฤษเปล่าๆ ใน JSX

ผลที่ผู้เล่นเห็นคือ:
- ภาษาปนกัน
- console ตอนรันเทสและส่งคำตอบเป็นภาษาอังกฤษล้วนแม้เลือกภาษาไทย
- หัวข้อบทเรียนและฟอร์มโพสต์โจทย์เป็นภาษาไทยแม้เลือกภาษาอังกฤษ

## แก้อะไร

**แก้แค่เรื่องภาษาเท่านั้น** ไม่ได้แตะฝั่ง server หรือการเรียก Gemini / LLM
การทำงานของหน้าเหมือนเดิมทุกอย่าง ต่างแค่ข้อความมาจาก `t()`

- **ใช้ key ที่มีอยู่แล้วเป็นหลัก:**
  - `competitiveArena.console.*`, `time.*`, `card.*`, `overlay.*`, `rubric.*`, `scope.*`, `testChallenge.*`, `mail.*`
  - ช่องในฟอร์มโพสต์โจทย์
  - `competitiveGenerator.*`
- **ตัวช่วยแปลชื่อโจทย์ทดสอบและจดหมายผลการประลอง:** กลับไปใช้แบบเดียวกับ main (`testChallengeTitle` + `t()`)
  - ข้อความไทยที่ใช้จับข้อความจาก server มี comment `i18n-ignore` กำกับ เพราะเป็นตัวเทียบ ไม่ได้แสดงผล
- **`buildScoreLine`, `buildAiReviewLine`, `formatRemainingTime`, `formatChallengeTimeLimit`:** รับ `t` เป็นพารามิเตอร์ตัวที่สอง
- **`challengeScopeMeta`:** เปลี่ยนจาก `th` / `en` เป็น `labelKey`
- **key ใหม่:**
  - `competitiveArena.lessonTopics.*`: label, hint, hintAdmin, empty, loadFailed, retry, loading, chapter, pick
  - `competitiveArena.needOneCase`
  - `competitiveArena.leaderboardCard.{stats,total}`
  - `competitiveGenerator.changed`
- **effect ที่โหลดหัวข้อบทเรียน:** ใช้ `translate` ของ react-i18next ซึ่งไม่เปลี่ยนทุก render และใส่ไว้ใน dependency
  - lint จึงมี warning เท่าเดิม (2)

## ยังเหลือ (ฝั่ง server)

**ชื่อบทและคำอธิบายจาก `GET /api/competitive/challenges/topics` เป็นภาษาไทยอย่างเดียว**
- ตอนเลือกภาษาอังกฤษ ปุ่มจึงแสดง "Chapter 1 · เริ่มต้นรู้จักกับภาษาไพธอน"
- ถ้าจะให้เป็นอังกฤษ endpoint ต้องส่ง `title_en` / `guide_en` มาด้วย
