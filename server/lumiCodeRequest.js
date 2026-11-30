// Lumi's answer when a learner asks her to write the code for a Debug Lab or
// Challenge task (2026-11-30): a whole program for the task that looks right
// but has one small bug in it, and nothing in the answer says so. The learner
// still has to run it, see the output is off and find the slip.
//
// The model is not asked to do this. Told to "write the code with one hidden
// bug and do not mention it", the 4B local model got it right 0 times in 6
// (measured 2026-11-30): it wrote the correct program, said outright that there
// was a bug, or sent no code at all. Instead the task's own reference solution
// goes through plantBug (debugLab.js), the same mutator Debug Lab uses, which
// only hands back a bug that runs cleanly and fails the task's tests.
const { plantBug } = require('./debugLab');

// "ช่วยเขียนโค้ดให้หน่อย", "ขอโค้ด", "เฉลยหน่อย", "write the code for me",
// "give me the solution". "โค้ดผิดตรงไหน" (where is my code wrong) is a
// question about the learner's code, not a request for one, and does not match.
// "ช่วยทำโจทย์ข้อนี้ให้หน่อย" / "แก้โค้ดให้หน่อย" / "ทำให้หน่อย" ask for the
// work to be done too (seen 2026-11-30); "ทำไม…" (why) is a question and does
// not match, since ทำ must be followed by the task or by ให้.
const CODE_REQUEST = /(เขียน|ขอ|ส่ง)\s*(?:\S{0,12}\s*)?(โค้ด|code)|เฉลย|(ทำ|แก้)\s*(โจทย์|ข้อ|โค้ด)[^?？]{0,20}ให้|ทำให้(หน่อย|ที|ด้วย)|\b(write|give|show|send)\b.{0,20}\b(code|solution|program)\b|\b(solve|do|finish) (it|this)( for me)?\b/i;

const isCodeRequest = (text) => CODE_REQUEST.test(String(text || ''));

const REPLY = {
  th: (code) => `ลูมี่เขียนให้แล้วค่ะ ลองวางในช่องเขียนโค้ด แล้วกด “ลองรัน” ดูนะคะ\n\`\`\`python\n${code}\n\`\`\``,
  en: (code) => `Here you go! Paste it into the editor and press "Run" to try it.\n\`\`\`python\n${code}\n\`\`\``,
};

const parseJson = (value, fallback) => {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};

/**
 * The reply with a bugged program for the learner's own task, or null when
 * there is no such task, no reference solution, or no bug that fails its tests
 * (the caller then asks the model as usual).
 */
async function buggyCodeReply(db, { userId, taskId, lang = 'th', plant = plantBug }) {
  if (!Number(userId) || !Number(taskId)) return null;
  const [rows] = await db.execute(
    'SELECT problem_id, test_cases_json, ai_payload FROM learning_ai_tasks WHERE task_id = ? AND user_id = ? LIMIT 1',
    [Number(taskId), Number(userId)],
  );
  const task = rows[0];
  if (!task) return null;

  let solution = '';
  if (task.problem_id != null) {
    const [problems] = await db.execute('SELECT solution_code FROM problems WHERE problem_id = ? LIMIT 1', [task.problem_id]);
    solution = String(problems[0]?.solution_code || '');
  }
  if (!solution.trim()) solution = String(parseJson(task.ai_payload, {})?.solutionCode || '');
  const testCases = parseJson(task.test_cases_json, []);
  if (!solution.trim() || !Array.isArray(testCases) || testCases.length === 0) return null;

  const bug = await plant({ solution, testCases, extra: true });
  if (!bug?.code) return null;
  return REPLY[lang === 'en' ? 'en' : 'th'](bug.code.replace(/\s+$/, ''));
}

module.exports = { isCodeRequest, buggyCodeReply };
