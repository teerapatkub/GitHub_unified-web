# 2026-12-03 20:45 — หน้า 404 ไม่มีแถบเมนู

## สิ่งที่แก้
- **`client/src/App.jsx`**
  - state ใหม่ `notFoundShown` รวมเข้ากับ `hideNavbar` และ `usePauseThemeScene`
  - import `NotFoundPage` แบบปกติแทน lazy
- **`client/src/pages/NotFoundPage.jsx`:** รับ `onShown` แล้วเรียก `onShown(true)` ใน `useLayoutEffect` และ `onShown(false)` ตอนออกจากหน้า
- **`NotFoundPage.css`:** หน้าเต็มความสูงจอ (`100dvh`)

## เหตุผล
ผู้ใช้ขอให้หน้า 404 มีแค่ข้อความแจ้ง ไม่มีแถบเมนู
- ฉากเคลื่อนไหวของธีมลอยทับ terminal จึงหยุดไว้เหมือนหน้าที่มีโค้ด (เช่น บทเรียน แบบฝึกหัด)
- ที่ไม่ lazy เพราะระหว่างรอโหลด แถบเมนูจะโผล่ขึ้นมาแวบหนึ่ง

## ทดสอบจริง (dev server)
- `/nope-404`: ไม่มี `<header>` และไม่มีลิงก์เมนู ไม่มีฉากธีมทับ terminal
- กดปุ่มกลับหน้าบทเรียนแล้วไป `/learn` และแถบเมนูกลับมา
- **`client: npm run lint`:** 0 error
- **`client: npm test`:** 144/144
