// The drawing guide of the picture mini game: one short pattern per idea
// (split in half, a line, a point, an area...), each with the Python that draws
// it and a picture of what that code paints. It shows how to write a condition,
// not how to solve a puzzle, so the colours and positions are deliberately not
// any puzzle's own. The player combines and adjusts them.
//
// `paint(x, y)` must paint exactly what `code` paints: pictureGuide.test.js runs
// every `code` in real Python and compares the two.
export const GUIDE_SIZE = 8;

export const GUIDE_PATTERNS = [
  {
    id: 'half',
    th: { title: 'แบ่งครึ่ง', text: 'ช่องที่ x น้อยกว่า 4 คือครึ่งซ้าย ที่เหลือคือครึ่งขวา', more: 'ใช้ y แทน x เพื่อแบ่งบน-ล่าง เปลี่ยนเลข 4 เพื่อเลื่อนเส้นแบ่ง' },
    en: { title: 'Split in half', text: 'Squares with x below 4 are the left half; the rest are the right half.', more: 'Use y instead of x to split top and bottom. Change the 4 to move the split.' },
    code: 'def color(x, y):\n    if x < 4:\n        return "green"\n    return "yellow"',
    paint: (x) => (x < 4 ? 'green' : 'yellow'),
  },
  {
    id: 'vertical',
    th: { title: 'เส้นตั้ง', text: 'ทุกช่องในคอลัมน์เดียวกันมี x เท่ากัน', more: 'เส้นหนาขึ้น: x == 2 or x == 3 หรือเขียนสั้นๆ ว่า 2 <= x <= 3' },
    en: { title: 'Vertical line', text: 'Every square in one column has the same x.', more: 'A thicker line: x == 2 or x == 3, or in short 2 <= x <= 3.' },
    code: 'def color(x, y):\n    if x == 2:\n        return "blue"\n    return "white"',
    paint: (x) => (x === 2 ? 'blue' : 'white'),
  },
  {
    id: 'horizontal',
    th: { title: 'เส้นนอน', text: 'ทุกช่องในแถวเดียวกันมี y เท่ากัน', more: 'y นับจากบนลงล่าง แถวบนสุดคือ y == 0' },
    en: { title: 'Horizontal line', text: 'Every square in one row has the same y.', more: 'y counts from the top down: the top row is y == 0.' },
    code: 'def color(x, y):\n    if y == 5:\n        return "orange"\n    return "white"',
    paint: (x, y) => (y === 5 ? 'orange' : 'white'),
  },
  {
    id: 'diagonal',
    th: { title: 'เส้นเฉียง', text: 'ช่องที่ x กับ y เท่ากันเรียงเป็นเส้นเฉียงจากมุมบนซ้ายลงมุมล่างขวา', more: 'เฉียงอีกทางใช้ x + y == 7 (7 คือขนาดตารางลบ 1) เลื่อนเส้นออกข้างใช้ x == y + 2' },
    en: { title: 'Diagonal line', text: 'Squares where x equals y form a line from the top-left corner to the bottom-right.', more: 'For the other direction use x + y == 7 (7 is the grid size minus 1). To shift the line, use x == y + 2.' },
    code: 'def color(x, y):\n    if x == y:\n        return "purple"\n    return "white"',
    paint: (x, y) => (x === y ? 'purple' : 'white'),
  },
  {
    id: 'point',
    th: { title: 'จุดเดียว', text: 'ระบุทั้ง x และ y แล้วเชื่อมด้วย and ซึ่งต้องจริงทั้งสองอย่าง', more: 'นับช่องจาก 0 ช่องนี้จึงอยู่คอลัมน์ที่ 6 แถวที่ 3' },
    en: { title: 'One point', text: 'Give both x and y, joined by and: both must be true.', more: 'Squares count from 0, so this one is in the 6th column and the 3rd row.' },
    code: 'def color(x, y):\n    if x == 5 and y == 2:\n        return "red"\n    return "white"',
    paint: (x, y) => (x === 5 && y === 2 ? 'red' : 'white'),
  },
  {
    id: 'points',
    th: { title: 'หลายจุด', text: 'เก็บพิกัด (x, y) ไว้ในรายการ แล้วถามว่าช่องนี้อยู่ในรายการไหม', more: 'เหมาะกับภาพที่ไม่มีรูปแบบ เพิ่มพิกัดได้เรื่อยๆ แต่ยิ่งยาวยิ่งได้ดาวน้อย' },
    en: { title: 'Several points', text: 'Keep the (x, y) positions in a list, then ask whether this square is in it.', more: 'Good for pictures without a pattern. Add as many as you like, but longer code earns fewer stars.' },
    code: 'def color(x, y):\n    if (x, y) in [(1, 1), (6, 2), (3, 5)]:\n        return "black"\n    return "white"',
    paint: (x, y) => ([[1, 1], [6, 2], [3, 5]].some(([px, py]) => px === x && py === y) ? 'black' : 'white'),
  },
  {
    id: 'area',
    th: { title: 'สี่เหลี่ยม', text: 'บอกช่วงของ x และช่วงของ y ช่องที่อยู่ในทั้งสองช่วงจะเป็นพื้นที่สี่เหลี่ยม', more: 'ตัวเลขสี่ตัวคือขอบซ้าย ขวา บน และล่าง' },
    en: { title: 'Rectangle', text: 'Give a range of x and a range of y. Squares inside both form a rectangle.', more: 'The four numbers are the left, right, top and bottom edges.' },
    code: 'def color(x, y):\n    if 2 <= x <= 5 and 1 <= y <= 3:\n        return "green"\n    return "blue"',
    paint: (x, y) => (x >= 2 && x <= 5 && y >= 1 && y <= 3 ? 'green' : 'blue'),
  },
  {
    id: 'triangle',
    th: { title: 'ครึ่งเฉียง (สามเหลี่ยม)', text: 'เทียบ x กับ y เพื่อแบ่งตารางตามแนวเฉียง', more: 'ใช้ <= เพื่อรวมเส้นเฉียงเข้าไปด้วย ใช้ > เพื่อได้อีกฝั่ง' },
    en: { title: 'Half on a slant (triangle)', text: 'Compare x with y to split the grid along the diagonal.', more: 'Use <= to include the diagonal itself, or > for the other side.' },
    code: 'def color(x, y):\n    if x < y:\n        return "yellow"\n    return "blue"',
    paint: (x, y) => (x < y ? 'yellow' : 'blue'),
  },
  {
    id: 'stripes',
    th: { title: 'ลายซ้ำ', text: '% คือเศษจากการหาร เศษวนซ้ำเป็นรอบ ลายจึงซ้ำตามไปด้วย', more: 'y % 3 == 0 ได้ทุก 3 แถว ลองใช้ x แทน หรือเปลี่ยนเลข 3 แล้วดูว่าลายเปลี่ยนอย่างไร' },
    en: { title: 'Repeating stripes', text: '% is the remainder of a division. Remainders repeat, so the pattern repeats too.', more: 'y % 3 == 0 picks every third row. Try x instead, or another number than 3.' },
    code: 'def color(x, y):\n    if y % 3 == 0:\n        return "red"\n    return "white"',
    paint: (x, y) => (y % 3 === 0 ? 'red' : 'white'),
  },
  {
    id: 'edges',
    th: { title: 'ขอบ', text: 'or ใช้เมื่อจริงอย่างใดอย่างหนึ่งก็พอ ตัวอย่างนี้ระบายขอบซ้ายกับขอบบน', more: 'ขอบขวาคือ x == 7 ขอบล่างคือ y == 7 เพิ่มเข้าไปด้วย or' },
    en: { title: 'Edges', text: 'or means either one being true is enough. This paints the left and top edges.', more: 'The right edge is x == 7 and the bottom is y == 7. Add them with or.' },
    code: 'def color(x, y):\n    if x == 0 or y == 0:\n        return "black"\n    return "white"',
    paint: (x, y) => (x === 0 || y === 0 ? 'black' : 'white'),
  },
  {
    id: 'layers',
    th: { title: 'หลายสี', text: 'Python เช็คจากบนลงล่าง เจอเงื่อนไขแรกที่จริงก็ใช้สีนั้นแล้วหยุด', more: 'วางเงื่อนไขที่แคบกว่าไว้ก่อน ไม่อย่างนั้นเงื่อนไขกว้างจะชนะทุกช่อง' },
    en: { title: 'Several colours', text: 'Python checks from the top down and stops at the first condition that is true.', more: 'Put the narrower condition first, or the wider one wins every square.' },
    code: 'def color(x, y):\n    if y < 2:\n        return "red"\n    elif y < 5:\n        return "yellow"\n    else:\n        return "blue"',
    paint: (x, y) => (y < 2 ? 'red' : y < 5 ? 'yellow' : 'blue'),
  },
  {
    id: 'circle',
    th: { title: 'วงกลม', text: 'ช่องที่ห่างจากจุดศูนย์กลางไม่เกินระยะที่กำหนดจะเป็นวงกลม', more: '(3, 3) คือจุดศูนย์กลาง เลข 6 คือรัศมียกกำลังสอง เพิ่มเลขเพื่อขยายวง' },
    en: { title: 'Circle', text: 'Squares no further than some distance from a centre make a circle.', more: '(3, 3) is the centre and 6 is the radius squared. A bigger number makes a bigger circle.' },
    code: 'def color(x, y):\n    if (x - 3) ** 2 + (y - 3) ** 2 <= 6:\n        return "orange"\n    return "white"',
    paint: (x, y) => ((x - 3) ** 2 + (y - 3) ** 2 <= 6 ? 'orange' : 'white'),
  },
];

// The picture a pattern paints, row by row, in the shape PixelGrid takes.
export const guidePicture = (pattern, size = GUIDE_SIZE) => Array.from(
  { length: size * size },
  (_, i) => pattern.paint(i % size, Math.floor(i / size)),
);
