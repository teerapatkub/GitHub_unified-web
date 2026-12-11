// English text for the 81 problems that were still Thai-only
// (migrate-problem-english.js). The real server is booted on a disposable
// database so the check covers what the seed and every migration leave behind.
const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');
const { createTestDatabase, startServer } = require('./helpers/start-server');
const { migrateProblemEnglish } = require('../migrate-problem-english');

const THAI = /[฀-๿]/;
const blank = (v) => !String(v ?? '').trim();

test('every problem has English, and existing English is kept', { timeout: 600_000 }, async (t) => {
  const url = await createTestDatabase(t, 'pyarena_problemenglish');
  await startServer(t, { url, env: { LLM_BASE_URL: '', LLM_CHAT_MODEL: '' } });
  const db = new Pool({ connectionString: url, ssl: false });
  db.on('error', () => {});
  t.after(() => db.end());
  // The server's db wrapper takes ? placeholders; a bare pg pool takes $1.
  const wrapper = {
    query: async (sql, params = []) => {
      let n = 0;
      const result = await db.query(sql.replace(/\?/g, () => `$${++n}`), params);
      return [result.rows];
    },
  };

  await t.test('no problem is missing a title, description or hint in English', async () => {
    const { rows } = await db.query(
      'SELECT problem_id, title_en, desc_en, hint_th, hint_en FROM problems ORDER BY problem_id');
    const missing = rows.filter((r) => blank(r.title_en) || blank(r.desc_en)
      || (!blank(r.hint_th) && blank(r.hint_en))).map((r) => Number(r.problem_id));
    assert.deepEqual(missing, []);
  });

  await t.test('English titles carry no Thai', async () => {
    const { rows } = await db.query('SELECT problem_id, title_en FROM problems');
    assert.deepEqual(rows.filter((r) => THAI.test(r.title_en)).map((r) => Number(r.problem_id)), []);
  });

  await t.test('Thai words a program must print stay in the English description', async () => {
    const { rows } = await db.query('SELECT problem_id, desc_en FROM problems WHERE problem_id IN (151, 152)');
    const byId = Object.fromEntries(rows.map((r) => [Number(r.problem_id), r.desc_en]));
    assert.ok(byId[151].includes('ไม่มีเลขคู่'), byId[151]);
    for (const word of ['หนาว', 'ปกติ', 'ร้อน']) assert.ok(byId[152].includes(word), byId[152]);
  });

  await t.test('a second run leaves English someone already wrote alone', async () => {
    await db.query("UPDATE problems SET desc_en = 'Edited by an admin' WHERE problem_id = 51");
    await migrateProblemEnglish(wrapper);
    const { rows } = await db.query('SELECT desc_en FROM problems WHERE problem_id = 51');
    assert.equal(rows[0].desc_en, 'Edited by an admin');
  });

  await t.test('a row whose Thai title differs is not written', async () => {
    await db.query("UPDATE problems SET title_en = NULL, title_th = 'โจทย์อื่น' WHERE problem_id = 52");
    await migrateProblemEnglish(wrapper);
    const { rows } = await db.query('SELECT title_en FROM problems WHERE problem_id = 52');
    assert.equal(rows[0].title_en, null);
  });
});
