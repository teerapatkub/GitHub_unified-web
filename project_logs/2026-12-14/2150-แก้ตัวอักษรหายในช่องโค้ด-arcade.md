# แก้ตัวอักษรหายในช่องเขียนโค้ด Arcade เมื่อพิมพ์เร็ว

- **วันที่:** 2026-12-14 ราว 21:20–21:50 น.
- **ต่อจาก:** `2115-ทดสอบไอเทม-arcade-ครบ15ชิ้น.md` (ปัญหาข้อ 1)

## ปัญหา

พิมพ์ `value = hello world` ด้วยความเร็ว 40 ms ต่อตัว ได้ผลเป็น `valu heo wold` แม้จะไม่มีไอเทมทำงานอยู่ ถ้าโดน Caps Lock Trap ตัวอักษรหายตั้งแต่ 80 ms ต่อตัว ส่วน Monaco เปล่าบนหน้าเดียวกันไม่เป็น

## สาเหตุ

- ช่องโค้ดเป็นแบบ controlled คือส่ง `<Editor value={playerState.code}>` เข้าไป
- `@monaco-editor/react` เขียนค่า `value` กลับเข้า editor ใน effect หลัง render ทุกครั้งที่ค่าไม่ตรงกับข้อความใน editor
- effect ทำงานหลังวาดจอ ถ้าผู้เล่นกดแป้นถัดไปก่อนที่ effect จะทำงาน `value` จะช้ากว่า editor ไปหนึ่งตัว ข้อความในจอจึงถูกเขียนทับด้วยค่าเก่า ตัวที่เพิ่งพิมพ์หายไป
- ตอนโดน debuff การพิมพ์ยิ่งแย่ เพราะ `applyTypingDebuffs` เทียบกับ `playerState.code` ที่อาจยังไม่ได้อัปเดต

## สิ่งที่แก้

| ไฟล์ | แก้อะไร |
|---|---|
| `client/src/pages/Arcade/editor-sync.js` (ใหม่) | `createEditorSync()` จำค่าที่ editor สร้างเอง และไม่ยอมให้ค่าเหล่านั้นถูกเขียนกลับ ส่วน `changedRange()` หาช่วงที่ต่างกันระหว่างสองข้อความ |
| `client/src/pages/Arcade/editor-sync.test.js` (ใหม่) | เทส 8 ข้อ เขียนก่อนแก้และเห็นมัน fail ก่อน |
| `client/src/pages/Arcade/widgets/BattleRoyaleGameplayView.jsx` | ดูรายละเอียดด้านล่าง |
| `client/src/pages/Arcade/hooks/useCombat.js` | `handleCodeChange(value, previous)` รับข้อความก่อนแก้จาก editor และคืนโค้ดที่รับไว้ (หรือ `null` ถ้าไม่รับ) |

**รายละเอียดของ `BattleRoyaleGameplayView.jsx`**
- ใช้ `defaultValue` แทน `value` ให้ editor เป็นเจ้าของข้อความระหว่างที่ผู้เล่นพิมพ์
- เขียนโค้ดลง editor เฉพาะค่าที่ editor ไม่ได้สร้างเอง เช่น โค้ดตั้งต้นของรอบใหม่ หรือฉบับร่างที่กู้คืนจาก server
- ตอนที่ debuff เปลี่ยนตัวที่พิมพ์ จะแก้ใน editor ทันทีด้วย microtask ก่อนแป้นถัดไปเข้ามา ไม่รอ render
- เขียนเฉพาะช่วงที่ต่างกันผ่าน `model.pushEditOperations` ทำให้ cursor ไม่กระโดด และยังเขียนได้ตอน editor ถูกล็อก

## ทดสอบแล้ว

- **เทส client:** `npm test` ผ่าน 169/169 ข้อ และ `npm run lint` ไม่มี error
- **เล่นจริงผ่าน dev server:** ใช้ฐานทดสอบในเครื่องตัวเดิม ห้อง 5 คน (บัญชีทดสอบ 2 + บอท 3) ผลเป็นดังนี้

| สถานการณ์ | ก่อนแก้ | หลังแก้ |
|---|---|---|
| ไม่มีเอฟเฟกต์ 40 ms/ตัว | `valu heo wold` | `value = hello world` |
| ไม่มีเอฟเฟกต์ 25 และ 15 ms/ตัว | (ไม่ได้วัด) | ครบทุกตัว |
| Caps Lock Trap 40 ms/ตัว | `VALE= HELLO ORLD` (ที่ 80 ms) | `VALUE = HELLO WORLD` |
| Caps Lock Trap 25 ms/ตัว | (ไม่ได้วัด) | `TOTAL = PRICE * COUNT` |
| Caps Lock Trap พิมพ์ต้นบรรทัด 1 | เขียนทับทั้งไฟล์ cursor ไปท้ายไฟล์ | `ABdef average(nums):` และ cursor อยู่หลัง `AB` |
| Key Scrambler 40 ms/ตัว | ถูกที่ 150 ms | `tyfpyf = dfqfyd` ถูก |
| รีโหลดหน้าระหว่างรอบ | | ฉบับร่างที่กู้คืนตรงกับใน editor ทุกตัว |
| เข้ารอบ 2 | | โค้ดตั้งต้นของรอบใหม่ขึ้น ไม่มีโค้ดรอบ 1 ค้าง |
| console | | ไม่มี error |

ภาพหน้าจอ: `project_logs/2026-12-14/arcade-items/70-fix-capslock-fast-typing-A.png`

## ผลกระทบ

- **ไม่แตะ:** server, schema, Bot AI และรูปแบบการบันทึกฉบับร่าง (`useRoundDraft`) ยังอ่าน `playerState.code` เหมือนเดิม
- **ยังเหมือนเดิม:** Time Freeze และ EMP Strike ยังล็อก editor ด้วย `readOnly` และ `handleCodeChange` ยังไม่รับการแก้ไขระหว่างนั้น
- **ข้อควรรู้:** ถ้ามีโค้ดส่วนอื่นอยากเปลี่ยนข้อความใน editor ให้เปลี่ยนที่ `playerState.code` ระบบจะเขียนเข้า editor ให้เอง ห้ามเรียก `editor.setValue` ตรงๆ

## ยังไม่ได้ทำ

- ยังไม่ได้ commit
- ยังไม่ได้ทดสอบ Typo Generator ที่ความเร็วสูงหลังแก้ (ใช้เส้นทางเดียวกับ Caps Lock)
- ยังไม่ได้ทดสอบบนมือถือ
