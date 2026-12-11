# แก้เทส lesson-quiz-secrecy ให้ตรงกับแบบทดสอบสุ่มข้อ — 2026-12-11 21:27

## สาเหตุ
- `tests/lesson-quiz-secrecy.test.js` เขียนไว้ก่อนแบบทดสอบท้ายบทจะเปลี่ยนเป็นสุ่มข้อ (commit `c0dcc73`)
- โค้ดใหม่ใน `lessonContentRoutes.js` ทำงานแบบนี้:
  - `GET /quizzes` บันทึกชุดข้อที่สุ่มได้ลง `lesson_quiz_sessions`
  - `POST /quiz-results` ต้องส่ง `question_ids` ที่ตรงกับชุดนั้น
- db ปลอมในเทสไม่รู้จักตาราง session จึง throw และ GET ตอบ 500 ออกมา
- โค้ดถูกต้องตามที่ตั้งใจ ที่ล้าสมัยคือเทส

## สิ่งที่แก้
เขียน `server/tests/lesson-quiz-secrecy.test.js` ใหม่ตามขั้นตอนปัจจุบัน
- db ปลอมเก็บ session ไว้จริง ทั้งตอน INSERT, SELECT และ DELETE
- สิ่งที่เทสเดิมรับประกันยังอยู่ครบ:
  - ไม่ส่ง `correct_answer` ออกไปที่ browser
  - คะแนนตัดสินที่ server ไม่ใช้ `score` ที่ส่งมาใน body
  - บันทึกผลให้ผู้เล่นที่ล็อกอินอยู่ ไม่ใช่ `user_id` ใน body
  - ตอบผิดแล้วไม่บันทึกผล
- เพิ่มกรณีใหม่: ส่ง `question_ids` ที่ไม่ใช่ชุดที่สุ่มให้ จะถูกปฏิเสธ
- ไม่ได้แก้โค้ดของแอป

## ทดสอบแล้ว
- `node --test tests/lesson-quiz-secrecy.test.js` ผ่าน
- `npm test` ฝั่ง server ส่วนแรกผ่าน 127/128 (ข้าม 1) ไม่มีข้อไหนไม่ผ่าน

## พบเพิ่ม (มีอยู่ก่อนแล้ว ยังไม่ได้แก้)
- รอบนี้ `npm test` รันจนจบเป็นครั้งแรก (ใช้เวลาราว 9 นาที) รอบก่อนๆ หมดเวลาก่อนถึง `content-en.test.js`
- `content-en.test.js` ไม่ผ่าน 3 subtest ทั้งหมดเกี่ยวกับคำแปลอังกฤษของแบบทดสอบบทที่ 1 ที่อ้างถึงข้อเดิม เช่นตัวเลือก `print()` ในข้อ 1 ของ pre-test:
  - "quiz type and question order keep identical Thai choices apart"
  - "api returns _en fields and the Thai ones unchanged"
  - "english-quiz-grades: Thai choice_text from English mode scores in full"
- น่าจะมาจาก migration แบบทดสอบสุ่มข้อที่เปลี่ยนคลังคำถาม ต้องเทียบคลังใหม่กับไฟล์คำแปลใน `server/content-en/` ซึ่งเป็นงานของ Person 1

---

# ต่อ: แก้ `content-en.test.js` 3 subtest (2026-12-11 ช่วงหลัง 21:27)

## สาเหตุ
- `migrate-randomized-lesson-quiz.js` รวมคำถาม pre-test เข้าไปใน post-test ของแต่ละบท แล้วลบ quiz ชนิด `pre` ทิ้ง
- บทที่ 1 จึงเหลือ `post` ชุดเดียว 10 ข้อ คำถาม pre-test เดิมกลายเป็นข้อ 6–10 (`print()` คือข้อ 6)
- เทสยังเขียนตามรูปแบบเก่า:
  - fixture อ้าง `pre` ข้อ 1
  - คาดว่า `/quizzes` คืนคำถามตามลำดับ แต่ตอนนี้สุ่ม 5 ข้อจาก 10
  - ส่งผลโดยไม่มี `question_ids`
- ฐานจริงได้คำแปลครบ เพราะ migration ตัวโหลดคำแปล (`202611240003`) รันก่อน migration รวมข้อ
  - ตรวจบนฐานใหม่แล้ว: คำถามทั้ง 190 ข้อมี `question_text_en`

## สิ่งที่แก้ (เฉพาะเทส ไม่แตะโค้ดแอปหรือ loader)
- `server/tests/fixtures/content-en/lesson-1-1.json`: เปลี่ยนจาก `pre` ข้อ 1 เป็น `post` ข้อ 6 ซึ่งเป็นรูปแบบที่ migration คำแปลตัวถัดไปจะเจอจริง
- `server/tests/content-en.test.js`:
  - "question order keeps a choice to its own question" แทนข้อเดิมที่แยก pre/post
  - "api returns _en fields": สุ่มดึงจนเจอข้อ `print()` แล้วตรวจคำแปล
  - "english-quiz-grades": ส่งคำตอบถูกพร้อม `question_ids` ของชุดที่สุ่มได้ แล้วต้องได้คะแนนเต็ม

## ทดสอบแล้ว
- `node --test tests/content-en.test.js`: 16/16 ผ่าน
