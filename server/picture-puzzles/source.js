// The mini game's puzzles, as written (design:
// docs/superpowers/specs/2026-12-10-picture-minigame-design.md).
//
// A puzzle is an ordinary `function` problem: the player writes
// `def color(x, y)` returning a colour name for one square, and the grader
// calls it once per square. `def color` must be the solution's FIRST top-level
// def - the grader calls the first one it finds (problemGrader.targetFunctionName).
//
// The target picture and the star par are NOT typed by hand. Run
//   node scripts/build-picture-puzzles.js
// after editing this file: it runs every solution in real Python and writes
// picture-puzzles/puzzles.json, which is what the migration seeds and what
// tests/picture-puzzle.test.js checks against this file.
//
// x counts squares left to right and y top to bottom, both from 0.
// Text the player reads must not give the answer away; hints nudge.

const STARTER = 'def color(x, y):\n    return "white"\n';

const PUZZLES = [
  {
    chapter: 1, difficulty: 'easy', size: [8, 8],
    title_th: 'ท้องฟ้าสีคราม', title_en: 'Clear Sky',
    desc_th: 'ระบายทุกช่องให้เป็นสีฟ้า',
    desc_en: 'Paint every square blue.',
    hint_th: 'ฟังก์ชันคืนค่าอะไรก็ได้ที่เป็นชื่อสี ลองเปลี่ยนสีในบรรทัด return',
    hint_en: 'The function returns a colour name. Try changing the colour after return.',
    solution: 'def color(x, y):\n    return "blue"\n',
  },
  {
    chapter: 1, difficulty: 'easy', size: [8, 8],
    title_th: 'ธงสองสี', title_en: 'Two-Colour Flag',
    desc_th: 'ครึ่งซ้ายเป็นสีแดง ครึ่งขวาเป็นสีขาว',
    desc_en: 'The left half is red and the right half is white.',
    hint_th: 'x บอกว่าช่องอยู่คอลัมน์ไหน ใช้ if เทียบ x กับครึ่งหนึ่งของความกว้าง',
    hint_en: 'x tells you the column. Use if to compare x with half the width.',
    solution: 'def color(x, y):\n    if x < 4:\n        return "red"\n    return "white"\n',
  },
  {
    chapter: 2, difficulty: 'easy', size: [8, 8],
    title_th: 'ทุ่งหญ้า', title_en: 'Meadow',
    desc_th: 'ท้องฟ้าสีฟ้าอยู่ด้านบน ทุ่งหญ้าสีเขียวอยู่ด้านล่าง ลองเก็บชื่อสีไว้ในตัวแปร',
    desc_en: 'Blue sky on top, green grass below. Try keeping the colour names in variables.',
    hint_th: 'y บอกว่าช่องอยู่แถวไหน นับจากบนลงล่าง ดูภาพว่าหญ้าเริ่มที่แถวไหน',
    hint_en: 'y is the row, counted from the top. Check the picture for the row where the grass starts.',
    solution: 'def color(x, y):\n    sky = "blue"\n    grass = "green"\n    if y < 5:\n        return sky\n    return grass\n',
  },
  {
    chapter: 2, difficulty: 'medium', size: [8, 8],
    title_th: 'แถบรุ้ง', title_en: 'Rainbow Rows',
    desc_th: 'แต่ละแถวมีสีของตัวเอง เรียงตามภาพ ลองเก็บสีทั้งหมดไว้ในลิสต์',
    desc_en: 'Each row has its own colour, in the order shown. Try keeping all the colours in a list.',
    hint_th: 'ลิสต์เข้าถึงด้วยตำแหน่งได้ เช่น colors[0] คือตัวแรก แล้วแถวที่ y ควรใช้ตำแหน่งไหน',
    hint_en: 'A list is read by position, like colors[0] for the first item. Which position does row y need?',
    solution: 'def color(x, y):\n    colors = ["red", "orange", "yellow", "green", "blue", "purple", "red", "orange"]\n    return colors[y]\n',
  },
  {
    chapter: 3, difficulty: 'easy', size: [8, 8],
    title_th: 'ม่านลายทาง', title_en: 'Striped Curtain',
    desc_th: 'แถบแนวตั้งสลับสีดำกับสีขาว',
    desc_en: 'Vertical stripes, alternating black and white.',
    hint_th: 'ตัวดำเนินการ % ให้เศษของการหาร เลขคู่หารด้วย 2 แล้วเหลือเศษเท่าไร',
    hint_en: 'The % operator gives the remainder. What is left when an even number is divided by 2?',
    solution: 'def color(x, y):\n    if x % 2 == 0:\n        return "black"\n    return "white"\n',
  },
  {
    chapter: 3, difficulty: 'easy', size: [8, 8],
    title_th: 'กระดานหมากรุก', title_en: 'Checkerboard',
    desc_th: 'ช่องสลับสีดำกับสีขาวทั้งแนวนอนและแนวตั้ง',
    desc_en: 'Squares alternate black and white across and down.',
    hint_th: 'ช่องที่อยู่ติดกันทุกทิศมีสีต่างกัน ลองดูว่า x + y ของช่องสีดำมีอะไรเหมือนกัน',
    hint_en: 'Neighbouring squares always differ. What do the black squares have in common in x + y?',
    solution: 'def color(x, y):\n    if (x + y) % 2 == 0:\n        return "black"\n    return "white"\n',
  },
  {
    chapter: 3, difficulty: 'easy', size: [8, 8],
    title_th: 'เส้นทแยง', title_en: 'Diagonal',
    desc_th: 'เส้นสีแดงลากจากมุมซ้ายบนไปมุมขวาล่าง พื้นสีขาว',
    desc_en: 'A red line runs from the top-left corner to the bottom-right. The rest is white.',
    hint_th: 'ช่องบนเส้นนี้มี x กับ y สัมพันธ์กันแบบไหน',
    hint_en: 'How are x and y related for the squares on that line?',
    solution: 'def color(x, y):\n    if x == y:\n        return "red"\n    return "white"\n',
  },
  {
    chapter: 3, difficulty: 'medium', size: [8, 8],
    title_th: 'แถบกว้าง', title_en: 'Wide Stripes',
    desc_th: 'แถบแนวตั้งกว้างสองช่อง สลับสีฟ้ากับสีเหลือง',
    desc_en: 'Vertical stripes two squares wide, alternating blue and yellow.',
    hint_th: 'การหารปัดเศษทิ้ง // ทำให้สองคอลัมน์ติดกันได้เลขเดียวกัน',
    hint_en: 'Floor division // can give two neighbouring columns the same number.',
    solution: 'def color(x, y):\n    if (x // 2) % 2 == 0:\n        return "blue"\n    return "yellow"\n',
  },
  {
    chapter: 3, difficulty: 'medium', size: [8, 8],
    title_th: 'รุ้งเฉียง', title_en: 'Slanted Rainbow',
    desc_th: 'สีรุ้งหกสีไล่เป็นแนวเฉียง แล้ววนกลับมาเริ่มใหม่',
    desc_en: 'Six rainbow colours run in diagonal bands and then start over.',
    hint_th: 'ช่องบนแนวเฉียงเดียวกันมี x + y เท่ากัน และ % ช่วยให้นับวนได้',
    hint_en: 'Squares on the same slanted band share x + y, and % lets you count in a loop.',
    solution: 'def color(x, y):\n    colors = ["red", "orange", "yellow", "green", "blue", "purple"]\n    return colors[(x + y) % 6]\n',
  },
  {
    chapter: 4, difficulty: 'easy', size: [8, 8],
    title_th: 'กรอบรูป', title_en: 'Picture Frame',
    desc_th: 'ขอบรอบนอกเป็นสีดำ ข้างในเป็นสีเหลือง',
    desc_en: 'The outer edge is black and the inside is yellow.',
    hint_th: 'ช่องขอบคือช่องที่อยู่แถวแรก แถวสุดท้าย คอลัมน์แรก หรือคอลัมน์สุดท้าย ใช้ or รวมเงื่อนไข',
    hint_en: 'An edge square is in the first or last row or column. Join the conditions with or.',
    solution: 'def color(x, y):\n    if x == 0 or y == 0 or x == 7 or y == 7:\n        return "black"\n    return "yellow"\n',
  },
  {
    chapter: 4, difficulty: 'easy', size: [8, 8],
    title_th: 'กากบาทสีแดง', title_en: 'Red Cross',
    desc_th: 'กากบาทสีแดงหนาสองช่องอยู่กลางภาพ พื้นสีขาว',
    desc_en: 'A red cross two squares thick sits in the middle. The rest is white.',
    hint_th: 'แยกคิดเป็นแถบตั้งกับแถบนอน แล้วรวมกัน',
    hint_en: 'Think of it as a vertical band and a horizontal band, then combine them.',
    solution: 'def color(x, y):\n    if x in (3, 4) or y in (3, 4):\n        return "red"\n    return "white"\n',
  },
  {
    chapter: 4, difficulty: 'easy', size: [8, 8],
    title_th: 'ภูเขา', title_en: 'Mountain Slope',
    desc_th: 'ครึ่งล่างซ้ายเป็นภูเขาสีเขียว ครึ่งบนขวาเป็นท้องฟ้าสีฟ้า แบ่งด้วยเส้นทแยง',
    desc_en: 'A green mountain fills the lower-left half and blue sky the upper-right, split along the diagonal.',
    hint_th: 'ช่องบนเส้นทแยงเป็นสีเขียวด้วย ลองเทียบ x กับ y ด้วย <=',
    hint_en: 'The diagonal itself is green too. Try comparing x and y with <=.',
    solution: 'def color(x, y):\n    if x <= y:\n        return "green"\n    return "blue"\n',
  },
  {
    chapter: 4, difficulty: 'medium', size: [8, 8],
    title_th: 'ตัว X', title_en: 'Big X',
    desc_th: 'เส้นทแยงสีม่วงสองเส้นไขว้กันเป็นตัว X พื้นสีขาว',
    desc_en: 'Two purple diagonals cross to make an X. The rest is white.',
    hint_th: 'เส้นหนึ่งคือ x == y อีกเส้นวิ่งสวนทาง ผลรวมของ x กับ y บนเส้นนั้นเป็นเท่าไร',
    hint_en: 'One line is x == y. The other runs the opposite way: what do x and y add up to on it?',
    solution: 'def color(x, y):\n    if x == y or x + y == 7:\n        return "purple"\n    return "white"\n',
  },
  {
    chapter: 4, difficulty: 'medium', size: [8, 8],
    title_th: 'เป้ายิงธนู', title_en: 'Bullseye Squares',
    desc_th: 'กรอบสี่เหลี่ยมซ้อนกันสี่ชั้น จากนอกเข้าใน: แดง ขาว แดง เหลือง',
    desc_en: 'Four nested square rings, from the outside in: red, white, red, yellow.',
    hint_th: 'หาว่าช่องห่างจากขอบที่ใกล้ที่สุดกี่ช่อง min() รับหลายค่าได้ แล้วใช้ if/elif เลือกสี',
    hint_en: 'Work out how far a square is from its nearest edge (min() takes several values), then pick with if/elif.',
    solution: 'def color(x, y):\n    ring = min(x, y, 7 - x, 7 - y)\n    if ring == 0:\n        return "red"\n    elif ring == 1:\n        return "white"\n    elif ring == 2:\n        return "red"\n    return "yellow"\n',
  },
  {
    chapter: 4, difficulty: 'hard', size: [8, 8],
    title_th: 'หน้ายิ้ม', title_en: 'Smiley',
    desc_th: 'หน้ายิ้มสีเหลืองบนพื้นฟ้า มีตาสองข้างกับปากสีดำ',
    desc_en: 'A yellow smiley face on a blue background, with two black eyes and a black mouth.',
    hint_th: 'เก็บตำแหน่งช่องสีดำเป็น tuple (x, y) ไว้ในเซต แล้วถามว่า (x, y) in ... หรือไม่',
    hint_en: 'Keep the black squares as (x, y) tuples in a set, then ask whether (x, y) is in it.',
    solution: 'def color(x, y):\n    black = {(2, 2), (5, 2), (2, 5), (3, 6), (4, 6), (5, 5)}\n    if (x, y) in black:\n        return "black"\n    if 1 <= x <= 6 and 1 <= y <= 6:\n        return "yellow"\n    return "blue"\n',
  },
  {
    chapter: 5, difficulty: 'medium', size: [10, 10],
    title_th: 'หน้าต่าง', title_en: 'Window',
    desc_th: 'หน้าต่างสีขาวสี่บาน กรอบและเส้นกลางเป็นสีดำ ลองเขียนฟังก์ชันช่วยที่บอกว่าช่องเป็นเส้นหรือไม่',
    desc_en: 'Four white panes. The frame and the middle bars are black. Try a helper function that says whether a square is part of a line.',
    hint_th: 'def is_line(n): ... ใช้ได้ทั้งกับ x และ y เพราะเส้นตั้งกับเส้นนอนอยู่ตำแหน่งเดียวกัน',
    hint_en: 'A helper like def is_line(n) works for both x and y, since the bars sit at the same positions.',
    solution: 'def color(x, y):\n    if is_line(x) or is_line(y):\n        return "black"\n    return "white"\n\n\ndef is_line(n):\n    return n in (0, 9) or n in (4, 5)\n',
  },
  {
    chapter: 5, difficulty: 'medium', size: [9, 9],
    title_th: 'เพชร', title_en: 'Diamond',
    desc_th: 'รูปเพชรสีส้มอยู่กลางภาพ พื้นสีม่วง',
    desc_en: 'An orange diamond in the middle on a purple background.',
    hint_th: 'ระยะเดินแบบตาราง |dx| + |dy| จากช่องกลาง (4, 4) ใช้ abs() แล้วลองเขียนเป็นฟังก์ชันชื่อ distance',
    hint_en: 'Grid walking distance |dx| + |dy| from the centre (4, 4). Use abs(), maybe in a helper called distance.',
    solution: 'def color(x, y):\n    if distance(x, y) <= 3:\n        return "orange"\n    return "purple"\n\n\ndef distance(x, y):\n    return abs(x - 4) + abs(y - 4)\n',
  },
  {
    chapter: 5, difficulty: 'medium', size: [9, 9],
    title_th: 'ตาราง', title_en: 'Grid Paper',
    desc_th: 'เส้นตารางสีฟ้าทุก ๆ สามช่อง พื้นสีขาว',
    desc_en: 'Blue grid lines every third square on a white background.',
    hint_th: 'เงื่อนไขของเส้นตั้งกับเส้นนอนเหมือนกัน เขียนเป็นฟังก์ชันเดียวแล้วเรียกสองครั้ง',
    hint_en: 'The rule is the same for both directions. Write it once as a function and call it twice.',
    solution: 'def color(x, y):\n    if on_line(x) or on_line(y):\n        return "blue"\n    return "white"\n\n\ndef on_line(n):\n    return n % 3 == 0\n',
  },
  {
    chapter: 6, difficulty: 'medium', size: [10, 10],
    title_th: 'ดวงอาทิตย์', title_en: 'Sun',
    desc_th: 'ดวงอาทิตย์กลมสีเหลืองกลางท้องฟ้าสีฟ้า',
    desc_en: 'A round yellow sun in the middle of a blue sky.',
    hint_th: 'import math แล้วใช้ math.dist((x, y), จุดกลาง) วัดระยะ จุดกลางของตาราง 10×10 คือ (4.5, 4.5)',
    hint_en: 'import math and measure with math.dist((x, y), centre). The centre of a 10×10 grid is (4.5, 4.5).',
    solution: 'import math\n\n\ndef color(x, y):\n    if math.dist((x, y), (4.5, 4.5)) <= 3.6:\n        return "yellow"\n    return "blue"\n',
  },
  {
    chapter: 6, difficulty: 'hard', size: [10, 8],
    title_th: 'คลื่นทะเล', title_en: 'Sea Wave',
    desc_th: 'เส้นคลื่นสีขาวบนทะเลสีฟ้า ใต้คลื่นเป็นสีฟ้า เหนือคลื่นเป็นสีดำ',
    desc_en: 'A white wave line across the sea: blue below it and black above it.',
    hint_th: 'ความสูงของคลื่นในคอลัมน์ x คือ round(3.5 + 3 * math.sin(x * 0.7))',
    hint_en: 'The wave height in column x is round(3.5 + 3 * math.sin(x * 0.7)).',
    solution: 'import math\n\n\ndef color(x, y):\n    wave = round(3.5 + 3 * math.sin(x * 0.7))\n    if y == wave:\n        return "white"\n    elif y > wave:\n        return "blue"\n    return "black"\n',
  },
  {
    chapter: 7, difficulty: 'medium', size: [8, 8],
    title_th: 'เขตอันตราย', title_en: 'Danger Zone',
    desc_th: 'แต่ละช่องคำนวณ n = 12 // (x - y) ถ้า n เป็นเลขคู่ใช้สีเขียว เลขคี่ใช้สีขาว ช่องที่คำนวณไม่ได้เป็นสีดำ',
    desc_en: 'Each square works out n = 12 // (x - y). Even n is green and odd n is white. Squares where it cannot be worked out are black.',
    hint_th: 'การหารด้วยศูนย์ทำให้เกิด ZeroDivisionError ใช้ try / except ดักไว้แล้วคืนสีดำ',
    hint_en: 'Dividing by zero raises ZeroDivisionError. Catch it with try / except and return black.',
    starter: 'def color(x, y):\n    n = 12 // (x - y)\n    return "white"\n',
    solution: 'def color(x, y):\n    try:\n        n = 12 // (x - y)\n    except ZeroDivisionError:\n        return "black"\n    if n % 2 == 0:\n        return "green"\n    return "white"\n',
  },
  {
    chapter: 7, difficulty: 'hard', size: [8, 8],
    title_th: 'จานสีหาย', title_en: 'Missing Paint',
    desc_th: 'จานสีมีแค่ 0 แดง 1 ฟ้า 2 เขียว แต่ละช่องใช้เลข (x * y) % 5 เลขที่ไม่มีในจานให้เป็นสีขาว',
    desc_en: 'The palette has only 0 red, 1 blue and 2 green. Each square uses the number (x * y) % 5, and a number missing from the palette is white.',
    hint_th: 'อ่านคีย์ที่ไม่มีจาก dict จะเกิด KeyError ลองดักด้วย except KeyError',
    hint_en: 'Reading a missing key from a dict raises KeyError. Try catching it with except KeyError.',
    starter: 'def color(x, y):\n    palette = {0: "red", 1: "blue", 2: "green"}\n    return "white"\n',
    solution: 'def color(x, y):\n    palette = {0: "red", 1: "blue", 2: "green"}\n    try:\n        return palette[(x * y) % 5]\n    except KeyError:\n        return "white"\n',
  },
  {
    chapter: 9, difficulty: 'medium', size: [8, 8],
    title_th: 'กระเบื้องสองสี', title_en: 'Two-Tone Tiles',
    desc_th: 'กระเบื้องขนาด 2×2 สลับสีแดงกับสีเหลือง ลองสร้างคลาส Palette ที่เก็บสองสีและมีเมธอด pick(n)',
    desc_en: 'Tiles 2×2 squares big, alternating red and yellow. Try a Palette class that holds two colours with a pick(n) method.',
    hint_th: 'สร้างอ็อบเจ็กต์ครั้งเดียวนอกฟังก์ชัน แล้วให้ color เรียก pick ด้วยเลขของกระเบื้อง (x // 2 + y // 2)',
    hint_en: 'Create the object once outside the function, then have color call pick with the tile number (x // 2 + y // 2).',
    solution: 'def color(x, y):\n    return tiles.pick(x // 2 + y // 2)\n\n\nclass Palette:\n    def __init__(self, first, second):\n        self.first = first\n        self.second = second\n\n    def pick(self, n):\n        if n % 2 == 0:\n            return self.first\n        return self.second\n\n\ntiles = Palette("red", "yellow")\n',
  },
  {
    chapter: 9, difficulty: 'hard', size: [8, 8],
    title_th: 'สองโซน', title_en: 'Two Zones',
    desc_th: 'ครึ่งบนเป็นกระดานหมากรุกสีดำ-ขาว ครึ่งล่างเป็นกระดานหมากรุกสีฟ้า-เขียว ลองใช้คลาสเดียวสร้างอ็อบเจ็กต์สองตัว',
    desc_en: 'The top half is a black and white checkerboard and the bottom half a blue and green one. Try one class with two objects.',
    hint_th: 'คลาสที่รับสองสีตอนสร้าง แล้วเลือกอ็อบเจ็กต์ตาม y ก่อนเรียกเมธอด',
    hint_en: 'A class that takes two colours when made. Choose the object by y, then call its method.',
    solution: 'def color(x, y):\n    board = top if y < 4 else bottom\n    return board.pick(x + y)\n\n\nclass Checker:\n    def __init__(self, even, odd):\n        self.even = even\n        self.odd = odd\n\n    def pick(self, n):\n        return self.even if n % 2 == 0 else self.odd\n\n\ntop = Checker("black", "white")\nbottom = Checker("blue", "green")\n',
  },
];

const REWARDS = {
  easy: { xp: 15, coins: 5 },
  medium: { xp: 25, coins: 10 },
  hard: { xp: 40, coins: 15 },
};

module.exports = { PUZZLES, REWARDS, STARTER };
