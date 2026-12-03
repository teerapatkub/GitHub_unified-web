# 2026-12-03 17:30 — บทที่ยังล็อก เปิด เรียน หรือรับรางวัลผ่าน URL ไม่ได้แล้ว (bug M3)

## สิ่งที่แก้
- **ใหม่ `server/lessonAccess.js`**
  - `loadCourse(db, userId)`: หมวด บท และความคืบหน้าของผู้เรียน (5 query ส่งพร้อมกัน ย้ายมาจาก `/api/course-content`)
  - `lessonLock(course, lessonId, level)`: คืน `null` หรือ `{reason:'level', requiredLevel}` / `{reason:'previous', previousLessonId}`
  - `lessonLockFor(db, {player, lessonId})`: admin ไม่ล็อก
  - `refuseLockedLesson(db, req, res, lessonId)`: ตอบ 403 `lesson_locked` แล้วคืน true
- **`server/lessonContentRoutes.js`**
  - `/api/course-content` ใช้ `loadCourse` ผลลัพธ์เหมือนเดิมทุกฟิลด์
  - ล็อก `GET /lessons/:id`, `/slides`, `/quizzes` และ `POST /lessons/:id/quiz-results`
    (แบบทดสอบหลังเรียนที่ผ่านจะเปิดบทถัดไปและนับความสำเร็จ)
- **`server/server.js`**: ล็อก endpoint แบบฝึกหัด 4 ตัว และมินิเกม 2 ตัว (`GET /api/mini-game/modules/:id`, `POST .../progress` ที่จ่าย XP/เหรียญ)
- **`server/i18n/areas/lesson.js`**: `lesson.lockedLevel`, `lesson.lockedPrevious`
- **Client**
  - ใหม่ `components/learning/LessonLocked.jsx` (หน้าจอ "บทนี้ยังล็อกอยู่" + เหตุผล + ปุ่มกลับหน้าบทเรียน)
  - ใหม่ `utils/lessonLock.js` (อ่าน 403)
  - ใช้ใน `ExercisePage`, `LessonPage`, `MiNi_Game`
  - locale ส่วนใหม่ `lessonLock.*` ทั้ง th/en
- **เทส**
  - ใหม่ `server/tests/lesson-lock-http.test.js`
  - ปรับ stub ใน `lesson-quiz-secrecy.test.js` ให้ตอบ query ของตัวล็อก

## เหตุผล
หน้าเรียนล็อกบทแค่บนจอ พิมพ์ `/exercise/24` ก็เปิดบทสุดท้ายได้ตั้งแต่เลเวล 1 และ server ตรวจและจ่าย XP/เหรียญให้
หน้าบทเรียนและมินิเกมก็เปิดได้แบบเดียวกัน (มินิเกมจ่ายรางวัล, แบบทดสอบหลังเรียนเปิดบทถัดไป)

## ทดสอบจริง
- **`lesson-lock-http.test.js` (server จริง + ฐานทดสอบ): 8/8**
  - เลเวล 1: แบบฝึกหัด 3 ทาง, หน้าบทเรียน/สไลด์/แบบทดสอบ และมินิเกม ได้ 403
  - ส่งเฉลยที่ถูกของแบบฝึกหัด ส่งคำตอบที่ถูกของแบบทดสอบหลังเรียน และส่งมินิเกม: ได้ 403
    - XP/เหรียญไม่เปลี่ยน
    - ไม่มีแถวใน `exercise_submissions` / `lesson_quiz_attempts`
  - บทแรกยังเปิดได้ บท 2 ได้ 403 จนกว่าบท 1 ผ่าน แล้วได้ 200
  - ผ่าน placement แล้วเปิดได้และได้ XP
- **เปิดในเบราว์เซอร์จริง** (dev server + ฐาน playtest, ผู้เล่นทดสอบเลเวล 1)
  - `/exercise/25` ขึ้น "บทนี้ยังล็อกอยู่ · ต้องถึงเลเวล 7"
  - `/lesson/25` ขึ้นเหมือนกัน
  - `/mini-game/15` ขึ้น "ต้องถึงเลเวล 3"
  - `/lesson/1` เปิดได้ตามปกติ
- **`client: npm run lint`**: 0 error (warning 8 ตัวเดิม)
- **`client: npm test`**: 144/144
- **`server: npm test` ทั้งชุด**: unit 127 ผ่าน (ข้าม 1), ชุดที่ใช้ฐานข้อมูล 418/418

## ผลกระทบ
- ไม่แตะ schema, Bot AI, Arcade
- ผู้เรียนที่เคยทำบทที่ล็อกไปแล้ว ข้อมูลเดิมยังอยู่ แต่เปิดเพิ่มไม่ได้จนกว่าบทจะเปิด
- ทุกหน้าของบทเรียนเรียก `loadCourse` เพิ่ม 1 ครั้งต่อ request (5 query ส่งพร้อมกัน)

## M2
แก้ไปแล้วเมื่อ 2026-11-30 (commit `3bd3723`) เทส `lesson-order-and-tiers` ยังผ่านในรอบนี้
