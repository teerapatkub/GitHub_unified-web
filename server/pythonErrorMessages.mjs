// server/pythonErrorMessages.js
//
// Turns a Python traceback into one sentence a person who has never programmed
// can act on.
//
// PySim is for people who have not written a line of code before, and until now
// the only thing they got when their answer failed was Python's own traceback,
// in English, ending in something like `NameError: name 'x' is not defined`.
// That names the fault precisely and tells a beginner nothing about what to do.
//
// Every message here says three things: what happened, where, and what to try.
// The raw traceback is never thrown away - it is returned alongside for anyone
// who wants it, and it is what the AI explanation is built from.
//
// Every message exists in Thai and English (the learner's chosen language), and
// the two follow the same shape: what happened, then what to try. Code
// identifiers stay in backticks in both.
//
// The catalogue is deliberately small. These are the errors beginners actually
// hit in the first chapters of this curriculum, measured by running the kinds of
// mistake the lessons produce. Anything unrecognised falls through to a message
// that still beats a bare traceback.

// Python reports the failing line as `File "solution.py", line N`.
// problemGrader trims the launcher frames first, so the last one named is the
// learner's own.
const findLine = (raw) => {
    const matches = [...String(raw || '').matchAll(/File "solution\.py", line (\d+)/g)];
    if (matches.length) return Number(matches[matches.length - 1][1]);
    // SyntaxError arrives before any frame exists and carries its own position.
    const bare = /line (\d+)/.exec(String(raw || ''));
    return bare ? Number(bare[1]) : null;
};

// The last line of a traceback is the exception itself.
const finalLine = (raw) => String(raw || '').trim().split('\n').filter(Boolean).pop() || '';

const quoted = (text, fallback = '') => {
    const m = /'([^']*)'/.exec(text);
    return m ? m[1] : fallback;
};

const RULES = [
    {
        kind: 'NameError',
        test: (last) => last.startsWith('NameError'),
        message: {
            th: (last) => {
                const name = quoted(last, 'ตัวนี้');
                return `ยังไม่ได้สร้างตัวแปรหรือฟังก์ชันชื่อ \`${name}\` ก่อนเอาไปใช้ — ` +
                    'ตรวจว่าสะกดตรงกับตอนที่สร้างไหม และสร้างไว้ก่อนบรรทัดที่เรียกใช้หรือยัง';
            },
            en: (last) => {
                const name = quoted(last, 'this name');
                return `No variable or function named \`${name}\` has been created before it is used — ` +
                    'check that the spelling matches where you created it, and that it is created before the line that uses it.';
            },
        },
    },
    {
        kind: 'SyntaxError',
        test: (last) => last.includes("expected ':'"),
        message: {
            th: () => 'ลืมใส่เครื่องหมาย `:` ท้ายบรรทัด — คำสั่งอย่าง `if`, `for`, `while` และ `def` ' +
                'ต้องมี `:` ปิดท้ายเสมอ',
            en: () => 'A `:` is missing at the end of the line — statements like `if`, `for`, `while` and `def` ' +
                'must always end with a `:`.',
        },
    },
    {
        kind: 'SyntaxError',
        test: (last) => /was never closed/.test(last),
        message: {
            th: (last) => {
                const bracket = quoted(last, '(');
                return `เปิดวงเล็บ \`${bracket}\` ไว้แล้วยังไม่ได้ปิด — นับวงเล็บเปิดกับปิดให้เท่ากัน`;
            },
            en: (last) => {
                const bracket = quoted(last, '(');
                return `The bracket \`${bracket}\` was opened but never closed — count the opening and closing brackets so they match.`;
            },
        },
    },
    {
        kind: 'IndentationError',
        test: (last) => last.startsWith('IndentationError'),
        message: {
            th: () => 'การย่อหน้าไม่ถูกต้อง — บรรทัดที่อยู่ใต้ `if`, `for` หรือ `def` ' +
                'ต้องเว้นวรรคเข้าไปข้างใน (ปกติใช้ 4 ช่อง) และทุกบรรทัดในกลุ่มเดียวกันต้องเว้นเท่ากัน',
            en: () => 'The indentation is wrong — lines under `if`, `for` or `def` ' +
                'must be indented (usually 4 spaces), and every line in the same block must use the same indent.',
        },
    },
    {
        kind: 'TabError',
        test: (last) => last.startsWith('TabError'),
        message: {
            th: () => 'ใช้ Tab ปนกับการเว้นวรรคในการย่อหน้า — เลือกอย่างใดอย่างหนึ่งให้เหมือนกันทั้งไฟล์',
            en: () => 'Tabs and spaces are mixed in the indentation — pick one and use it the same way throughout the file.',
        },
    },
    {
        kind: 'SyntaxError',
        test: (last) => last.startsWith('SyntaxError'),
        message: {
            th: () => 'เขียนคำสั่งผิดรูปแบบ — ลองดูบรรทัดที่แจ้งและบรรทัดก่อนหน้า ' +
                'ว่าลืมวงเล็บ เครื่องหมายคำพูด หรือ `:` หรือเปล่า',
            en: () => 'The statement is not written in a valid form — look at the reported line and the one before it ' +
                'for a missing bracket, quotation mark or `:`.',
        },
    },
    {
        kind: 'ZeroDivisionError',
        test: (last) => last.startsWith('ZeroDivisionError'),
        message: {
            th: () => 'หารด้วยศูนย์ — ตรวจว่าตัวหารมีโอกาสเป็น 0 ไหม แล้วกันกรณีนั้นไว้ก่อนหาร',
            en: () => 'Division by zero — check whether the divisor can be 0, and guard against that case before dividing.',
        },
    },
    {
        kind: 'IndexError',
        test: (last) => last.startsWith('IndexError'),
        message: {
            th: () => 'เรียกสมาชิกในลิสต์เกินจำนวนที่มีอยู่ — ลิสต์เริ่มนับที่ 0 ' +
                'ตัวสุดท้ายจึงเป็นตำแหน่ง (จำนวนสมาชิก − 1)',
            en: () => 'You asked for a list item beyond the ones that exist — lists count from 0, ' +
                'so the last item is at position (number of items − 1).',
        },
    },
    {
        kind: 'KeyError',
        test: (last) => last.startsWith('KeyError'),
        message: {
            th: (last) => `ไม่มีคีย์ \`${quoted(last, '')}\` อยู่ใน dictionary — ตรวจการสะกด ` +
                'หรือใช้ `.get()` เมื่อไม่แน่ใจว่ามีคีย์นั้น',
            en: (last) => `The key \`${quoted(last, '')}\` is not in the dictionary — check the spelling, ` +
                'or use `.get()` when you are not sure the key exists.',
        },
    },
    {
        kind: 'TypeError',
        test: (last) => /can only concatenate str/.test(last),
        message: {
            th: () => 'เอาข้อความมาบวกกับตัวเลขโดยตรงไม่ได้ — ' +
                'ถ้าต้องการต่อข้อความให้แปลงตัวเลขด้วย `str()` ก่อน เช่น `"อายุ " + str(age)`',
            en: () => 'You cannot add text and a number directly — ' +
                'to join them as text, convert the number with `str()` first, for example `"Age " + str(age)`.',
        },
    },
    {
        kind: 'TypeError',
        test: (last) => last.startsWith('TypeError'),
        message: {
            th: () => 'ใช้ชนิดข้อมูลผิดประเภทในคำสั่งนี้ — ' +
                'ตรวจว่าค่าที่ใช้เป็นตัวเลขหรือข้อความตามที่คำสั่งต้องการไหม (`int()` และ `str()` ใช้แปลงได้)',
            en: () => 'A value of the wrong type was used in this statement — ' +
                'check whether the value is a number or text as the statement needs (`int()` and `str()` can convert).',
        },
    },
    {
        kind: 'ValueError',
        test: (last) => /invalid literal for int/.test(last),
        message: {
            th: (last) => {
                const value = /: '(.*)'$/.exec(last);
                return `แปลงข้อความ${value ? ` \`${value[1]}\` ` : ''}เป็นตัวเลขไม่ได้ — ` +
                    '`int()` ใช้ได้เฉพาะกับข้อความที่เป็นตัวเลขล้วน';
            },
            en: (last) => {
                const value = /: '(.*)'$/.exec(last);
                return `The text${value ? ` \`${value[1]}\`` : ''} cannot be converted to a number — ` +
                    '`int()` only works on text made up of digits.';
            },
        },
    },
    {
        kind: 'ValueError',
        test: (last) => last.startsWith('ValueError'),
        message: {
            th: () => 'ค่าที่ส่งให้คำสั่งนี้ไม่ถูกต้อง — ตรวจว่าค่าที่ใช้อยู่ในรูปแบบที่คำสั่งรับได้',
            en: () => 'The value given to this statement is not valid — check that it is in a form the statement accepts.',
        },
    },
    {
        kind: 'AttributeError',
        test: (last) => last.startsWith('AttributeError'),
        message: {
            th: (last) => {
                const name = quoted(last.split('has no attribute')[1] || '', '');
                return `เรียกใช้คำสั่ง${name ? ` \`${name}\` ` : ''}กับค่าที่ไม่มีคำสั่งนั้น — ` +
                    'ตรวจการสะกด และตรวจว่าตัวแปรเก็บค่าชนิดที่คิดไว้จริงไหม';
            },
            en: (last) => {
                const name = quoted(last.split('has no attribute')[1] || '', '');
                return `You called the method${name ? ` \`${name}\`` : ''} on a value that does not have it — ` +
                    'check the spelling, and check that the variable really holds the type you expect.';
            },
        },
    },
    {
        kind: 'EOFError',
        test: (last) => last.startsWith('EOFError'),
        message: {
            th: () => 'เรียก `input()` มากกว่าจำนวนค่าที่โจทย์ป้อนให้ — ' +
                'นับดูว่าโจทย์ให้กรอกกี่ค่า แล้วเรียก `input()` เท่านั้นครั้ง',
            en: () => 'You called `input()` more times than the problem provides values — ' +
                'count how many values the problem gives, then call `input()` exactly that many times.',
        },
    },
    {
        kind: 'ModuleNotFoundError',
        test: (last) => last.startsWith('ModuleNotFoundError'),
        message: {
            th: (last) => `ไม่มีไลบรารี \`${quoted(last, '')}\` ให้ใช้ — ` +
                'ตรวจการสะกดชื่อ หรือโจทย์ข้อนี้อาจไม่ได้ตั้งใจให้ใช้ไลบรารีนี้',
            en: (last) => `The library \`${quoted(last, '')}\` is not available — ` +
                'check the spelling of the name, or this problem may not be meant to use that library.',
        },
    },
    {
        kind: 'RecursionError',
        test: (last) => last.startsWith('RecursionError'),
        message: {
            th: () => 'ฟังก์ชันเรียกตัวเองไม่รู้จบ — ต้องมีเงื่อนไขที่ทำให้หยุดเรียกตัวเอง',
            en: () => 'The function keeps calling itself without end — it needs a condition that makes it stop.',
        },
    },
];

// The fallback still beats a bare traceback: it names the line and says where
// to look, instead of only naming the exception class.
const FALLBACK = {
    th: () => 'โปรแกรมหยุดทำงานกลางคัน — ดูรายละเอียดด้านล่างประกอบ แล้วตรวจบรรทัดที่แจ้ง',
    en: () => 'The program stopped partway — read the details below, then check the reported line.',
};

// Callers pass i18n.resolvedLanguage ('en', 'en-US', 'th') or nothing. Anything
// that is not English is Thai, the default. Done once, here.
const normalizeLang = (lang) => (String(lang || '').toLowerCase().startsWith('en') ? 'en' : 'th');

/**
 * @param {string} rawError  stderr/traceback as the runner captured it
 * @param {string} [lang]    'th' (default) or 'en'; 'en-US' and the like count as 'en'
 * @returns {{kind: string, message: string, line: number|null, raw: string}}
 */
function explainPythonError(rawError, lang = 'th') {
    const raw = String(rawError || '').trim();
    if (!raw) return { kind: '', message: '', line: null, raw: '' };

    const l = normalizeLang(lang);
    const last = finalLine(raw);
    const line = findLine(raw);
    const rule = RULES.find((r) => r.test(last));

    return {
        kind: rule ? rule.kind : (last.split(':')[0] || 'Error'),
        message: rule ? rule.message[l](last) : FALLBACK[l](last),
        line,
        raw,
    };
}

export { explainPythonError, RULES, FALLBACK };
