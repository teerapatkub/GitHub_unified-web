// Mini-game starter code that is not already the answer (bug report H2,
// 2026-11-29). 13 levels opened with the finished solution in the editor, so a
// learner could press submit without writing anything and still be paid XP,
// coins and an achievement.
//
// Each starter keeps the parts a learner should not have to retype (input(),
// given values) and leaves the step the level teaches as a TODO. Every starter
// here fails its own tests: scripts/grader-test.js checks that for every
// auto-graded problem.
//
// Keyed by the mini-game's entry_id, which never changes (CLAUDE.md). A starter
// is replaced only while it is still the solution, or still the old starter
// listed here, so one an administrator rewrote stays as it is. Stored code may
// have CRLF line endings, so both sides are compared with LF.
//
// The branch levels (entry 2-7) are left alone: their starter is print("") and
// the learner has to type the route name.

const MINI_GAME_STARTERS = {
  1: {
    starter: [
      'price = float(input("ซื้อสินค้าราคา: "))',
      '',
      '# คำนวณราคารวมภาษี',
      'vat_total = price * 1.07',
      '',
      '# TODO: แสดงผลในรูปแบบ  ราคารวมทั้งหมดคือ: <ราคารวม>',
      '',
    ].join('\n'),
  },
  8: {
    old: '# เขียนคำอธิบายโค้ดตรงนี้\nprint("อ่านโค้ดง่ายขึ้น")',
    starter: [
      '# TODO: เขียน comment อธิบายโค้ด 1 บรรทัด',
      '# แล้วแสดงข้อความ อ่านโค้ดง่ายขึ้น',
      '',
    ].join('\n'),
  },
  9: {
    starter: [
      '# TODO: ใช้ # ปิดบรรทัดที่พิมพ์ debug',
      'print("debug")',
      'print("พร้อมส่งงาน")',
      '',
    ].join('\n'),
  },
  10: {
    starter: [
      '# TODO: เขียน comment บอกขั้นตอนสั้น ๆ',
      '# แล้วแสดงข้อความ โค้ดนี้มีคำอธิบาย',
      '',
    ].join('\n'),
  },
  11: {
    starter: [
      'course = ""  # TODO: เก็บคำว่า Python',
      '',
      '# TODO: แสดงค่าตัวแปร course',
      '',
    ].join('\n'),
  },
  12: {
    starter: [
      'score = 40',
      '# TODO: เพิ่มค่า score อีก 10',
      '',
      'print(score)',
      '',
    ].join('\n'),
  },
  13: {
    starter: [
      'first = "Lumi"',
      'last = ""  # TODO: เก็บคำว่า Python',
      '',
      '# TODO: แสดง first และ last คั่นด้วยช่องว่าง',
      '',
    ].join('\n'),
  },
  14: {
    starter: '# TODO: แสดงข้อความ พร้อมเรียน Try-Except\n',
  },
  15: {
    starter: [
      'status = ""  # TODO: เก็บคำว่า เข้าใจแล้ว',
      '',
      '# TODO: แสดงค่าตัวแปร status',
      '',
    ].join('\n'),
  },
  16: {
    starter: '# TODO: แสดงข้อความ ผ่านมินิเกมแล้ว\n',
  },
  17: {
    starter: [
      'name = input("ชื่อของคุณ: ")',
      '',
      '# TODO: แสดงคำว่า สวัสดี ตามด้วยชื่อ',
      '',
    ].join('\n'),
  },
  18: {
    starter: [
      'food = input("อาหารที่ชอบ: ")',
      '',
      '# TODO: แสดงคำว่า ฉันชอบ ตามด้วยชื่ออาหาร',
      '',
    ].join('\n'),
  },
  19: {
    starter: [
      'number = input("เลือกเลข: ")',
      '',
      '# TODO: แสดงคำว่า เลขที่เลือกคือ ตามด้วยตัวเลข',
      '',
    ].join('\n'),
  },
};

async function migrateMiniGameStarters(db) {
  for (const [entryId, { starter, old = null }] of Object.entries(MINI_GAME_STARTERS)) {
    await db.query(
      `UPDATE problems
          SET starter_code = ?
        WHERE problem_id = (SELECT problem_id FROM problem_modes WHERE mode = 'minigame' AND entry_id = ?)
          AND (replace(starter_code, chr(13), '') = replace(solution_code, chr(13), '')
               OR replace(starter_code, chr(13), '') = ?)`,
      [starter, Number(entryId), old],
    );
  }
}

module.exports = { migrateMiniGameStarters, MINI_GAME_STARTERS };
