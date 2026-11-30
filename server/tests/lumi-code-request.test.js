// Lumi's "write the code for me" answer (lumiCodeRequest.js): a bugged program
// for the learner's own task that says nothing about the bug.
const test = require('node:test');
const assert = require('node:assert/strict');
const { isCodeRequest, buggyCodeReply } = require('../lumiCodeRequest');
const { gradeSubmission } = require('../problemGrader');

test('asking for the code is told apart from asking about my code', () => {
  for (const text of ['ช่วยเขียนโค้ดโจทย์ข้อนี้ให้หน่อยครับ', 'ขอโค้ดหน่อย', 'เขียนโค้ดให้ที', 'เฉลยหน่อยครับ', 'ช่วยทำโจทย์ข้อนี้ให้หน่อยครับ', 'แก้โค้ดให้หน่อย', 'ทำให้หน่อยนะ', 'do this for me', 'Can you write the code for me?', 'give me the solution', 'just solve it']) {
    assert.equal(isCodeRequest(text), true, text);
  }
  for (const text of ['โค้ดผิดตรงไหนครับ', 'ทำไมได้ 10', 'print() ใช้ทำอะไร', 'ทำไมโค้ดนี้ไม่ให้ผลที่ถูก', 'โจทย์ข้อนี้ให้ทำอะไร', 'Why is my output wrong?', 'what does range do']) {
    assert.equal(isCodeRequest(text), false, text);
  }
});

const fakeDb = (task, problem) => ({
  execute: async (sql, args) => {
    if (sql.startsWith('SELECT problem_id, test_cases_json, ai_payload FROM learning_ai_tasks')) {
      return [task && Number(args[0]) === task.task_id && Number(args[1]) === task.user_id ? [task] : []];
    }
    if (sql.startsWith('SELECT solution_code FROM problems')) return [problem ? [problem] : []];
    throw new Error(`unexpected SQL ${sql}`);
  },
});

const sumTask = {
  task_id: 7, user_id: 1, problem_id: 3, ai_payload: '{}',
  test_cases_json: JSON.stringify([{ input: '5', expected: '15' }, { input: '3', expected: '6' }, { input: '1', expected: '1' }]),
};
const sumSolution = { solution_code: 'n = int(input())\ntotal = 0\nfor i in range(1, n + 1):\n    total += i\nprint(total)' };

test('the reply is a whole program that runs but fails the task, and never mentions a bug', { timeout: 60_000 }, async () => {
  const reply = await buggyCodeReply(fakeDb(sumTask, sumSolution), { userId: 1, taskId: 7, lang: 'th' });
  assert.ok(reply, 'a reply was written');
  const code = /```python\n([\s\S]*?)\n```/.exec(reply)?.[1];
  assert.ok(code, reply);
  const verdict = await gradeSubmission({ problem: { test_kind: 'stdio', test_cases: JSON.parse(sumTask.test_cases_json) }, code });
  assert.ok(!verdict.error && verdict.results.every((r) => !r.error), 'it runs cleanly');
  assert.equal(verdict.allPassed, false, 'it fails the task');
  assert.doesNotMatch(reply.replace(/```[\s\S]*```/, ''), /บั๊ก|บัค|bug|ผิด|error/i);
  assert.doesNotMatch(code, /#/);
});

test('English asks in English; a generated task uses its own solution', async () => {
  const generated = { ...sumTask, problem_id: null, ai_payload: JSON.stringify({ solutionCode: sumSolution.solution_code }) };
  let planted;
  const reply = await buggyCodeReply(fakeDb(generated, null), {
    userId: 1, taskId: 7, lang: 'en', plant: async (args) => { planted = args; return { code: 'print(1)' }; },
  });
  assert.equal(planted.solution, sumSolution.solution_code);
  assert.match(reply, /^Here you go!/);
  assert.match(reply, /```python\nprint\(1\)\n```/);
});

test('someone else\'s task, no task, no solution or no bug: no reply, the model answers instead', async () => {
  const plant = async () => ({ code: 'print(1)' });
  assert.equal(await buggyCodeReply(fakeDb(sumTask, sumSolution), { userId: 2, taskId: 7, plant }), null);
  assert.equal(await buggyCodeReply(fakeDb(sumTask, sumSolution), { userId: 1, taskId: null, plant }), null);
  assert.equal(await buggyCodeReply(fakeDb({ ...sumTask, problem_id: null }, null), { userId: 1, taskId: 7, plant }), null);
  assert.equal(await buggyCodeReply(fakeDb(sumTask, sumSolution), { userId: 1, taskId: 7, plant: async () => null }), null);
});
