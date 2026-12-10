const express = require('express');
const { requireAdminPrincipal } = require('./auth/admin-principal');
const { fail, readSource, generatePair, signDraft, verifyDraft } = require('./lessonQuizAi');

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const positive = (value) => Number.isInteger(value) && value > 0 && value <= 2147483647;
const mediaUrl = (value) => typeof value === 'string' && value.length <= 255
  && (!value || /^\/(?!\/)[^\\\r\n]*$/.test(value) || /^https?:\/\/[^\s]+$/i.test(value));
const validLessonFiles = (files) => Array.isArray(files) && files.length >= 1 && files.length <= 8
  && files.every((file) => file && typeof file.name === 'string'
    && /^[A-Za-z0-9_-]+\.(py|txt|csv|json)$/i.test(file.name)
    && typeof file.content === 'string' && file.content.length <= 64000
    && (file.contentEn === undefined || (typeof file.contentEn === 'string' && file.contentEn.length <= 64000)))
  && new Set(files.map((file) => file.name.toLowerCase())).size === files.length;

function createLessonAdminRouter(db, { generate = generatePair } = {}) {
  const router = express.Router();
  router.use(requireAdminPrincipal);
  let generating = false;
  let nextGeneration = 0;

  const requireEmptyQuizzes = async (connection, id) => {
    const [rows] = await connection.query('SELECT q.question_id FROM quiz_questions q JOIN lesson_quizzes z ON z.quiz_id = q.quiz_id WHERE z.lesson_id = ? LIMIT 1', [id]);
    if (rows.length) throw fail(409, 'บทเรียนนี้มีข้อสอบแล้ว ระบบจะไม่เขียนทับข้อสอบเดิมเพื่อรักษาผลการเรียน กรุณาใช้บทเรียนใหม่สำหรับชุด AI');
  };

  router.post('/:lessonId/quizzes/generate', async (req, res, next) => {
    const id = Number(req.params.lessonId);
    if (!positive(id)) return res.status(400).json({ error: 'รหัสบทเรียนไม่ถูกต้อง' });
    if (generating || Date.now() < nextGeneration) return res.status(429).json({ error: 'กรุณารออย่างน้อย 15 วินาทีก่อนสร้างข้อสอบอีกครั้ง' });
    generating = true;
    try {
      const { source, fingerprint } = await readSource(db, id);
      await requireEmptyQuizzes(db, id);
      nextGeneration = Date.now() + 15000;
      const { pair, model } = await generate(source);
      const token = signDraft({ lessonId: id, fingerprint, pair, model });
      res.json({ pair, model, token });
    } catch (error) { next(error); }
    finally { generating = false; }
  });

  router.post('/:lessonId/quizzes/publish', async (req, res, next) => {
    const id = Number(req.params.lessonId);
    if (!positive(id)) return res.status(400).json({ error: 'รหัสบทเรียนไม่ถูกต้อง' });
    let conn;
    try {
      const draft = verifyDraft(req.body?.token, id);
      conn = await db.getConnection();
      await conn.beginTransaction();
      await conn.query('SELECT lesson_id FROM lessons WHERE lesson_id = ? FOR UPDATE', [id]);
      const { fingerprint } = await readSource(conn, id);
      if (fingerprint !== draft.fingerprint) throw fail(409, 'เนื้อหาบทเรียนเปลี่ยนแล้ว กรุณาสร้างข้อสอบใหม่ให้ตรงกับเนื้อหาปัจจุบัน');
      await requireEmptyQuizzes(conn, id);
      const [quizzes] = await conn.query("SELECT quiz_id FROM lesson_quizzes WHERE lesson_id = ? AND quiz_type = 'post' ORDER BY quiz_id", [id]);
      let quizId = quizzes[0]?.quiz_id;
      if (!quizId) {
        const [created] = await conn.query("INSERT INTO lesson_quizzes (lesson_id, quiz_type) VALUES (?, 'post') RETURNING quiz_id", [id]);
        quizId = created.rows[0].quiz_id;
      }
      const bank = [...draft.pair.pre, ...draft.pair.post];
      for (const [index, question] of bank.entries()) {
          const [created] = await conn.query('INSERT INTO quiz_questions (quiz_id, question_order, question_text, question_type, correct_answer) VALUES (?, ?, ?, ?, ?) RETURNING question_id',
            [quizId, index + 1, question.question, question.type, question.type === 'fill' ? question.answer : question.options[question.correct]]);
          for (const option of question.type === 'choice' ? question.options : []) await conn.query('INSERT INTO question_choices (question_id, choice_text) VALUES (?, ?)', [created.rows[0].question_id, option]);
      }
      await conn.commit();
      res.status(201).json({ bank: bank.length });
    } catch (error) { if (conn) await conn.rollback(); next(error); }
    finally { conn?.release(); }
  });

  router.get('/', async (_req, res, next) => {
    try {
      const [modules] = await db.query('SELECT module_id, title, required_level FROM modules ORDER BY order_index, module_id');
      const [lessons] = await db.query(`SELECT l.lesson_id, l.module_id, l.title, l.description, l.order_index,
        (SELECT COUNT(*) FROM lesson_slides s WHERE s.lesson_id = l.lesson_id) AS slide_count,
        0 AS pre_count,
        (SELECT COUNT(*) FROM quiz_questions q JOIN lesson_quizzes z ON z.quiz_id = q.quiz_id WHERE z.lesson_id = l.lesson_id) AS post_count
        FROM lessons l ORDER BY l.module_id, l.order_index, l.lesson_id`);
      res.json({ modules, lessons });
    } catch (error) { next(error); }
  });

  router.post('/', async (req, res, next) => {
    const b = req.body || {};
    if (!positive(b.moduleId) || !positive(b.orderIndex) || !text(b.title, 100)
      || typeof b.description !== 'string' || b.description.length > 10000) {
      return res.status(400).json({ error: 'กรุณาเลือกหมวดบทเรียน กรอกลำดับเป็นจำนวนเต็มบวก และชื่อไม่เกิน 100 ตัวอักษร' });
    }
    let conn;
    try {
      conn = await db.getConnection();
      await conn.beginTransaction();
      const [modules] = await conn.query('SELECT module_id, required_level FROM modules WHERE module_id = ? FOR UPDATE', [b.moduleId]);
      if (!modules.length) { await conn.rollback(); return res.status(404).json({ error: 'ไม่พบหมวดบทเรียน' }); }
      const [existing] = await conn.query('SELECT lesson_id FROM lessons WHERE module_id = ? AND order_index = ?', [b.moduleId, b.orderIndex]);
      if (existing.length) { await conn.rollback(); return res.status(409).json({ error: 'ลำดับนี้มีบทเรียนแล้ว กรุณาใช้ลำดับอื่น' }); }
      const [result] = await conn.query('INSERT INTO lessons (module_id, title, description, order_index, required_level) VALUES (?, ?, ?, ?, ?) RETURNING lesson_id',
        [b.moduleId, b.title.trim(), b.description.trim(), b.orderIndex, modules[0].required_level || 1]);
      await conn.commit();
      res.status(201).json(result.rows[0]);
    } catch (error) { if (conn) await conn.rollback(); next(error); }
    finally { conn?.release(); }
  });

  // Append content in one transaction, locking the parent lesson to serialize ordering.
  // Existing slides, questions and student attempts are never replaced or deleted.
  router.post('/:lessonId/:section', async (req, res, next) => {
    const id = Number(req.params.lessonId);
    const section = req.params.section;
    const entries = req.body?.entries;
    if (!positive(id) || !['slides', 'quiz', 'pre', 'post'].includes(section)) return res.status(400).json({ error: 'บทเรียนหรือประเภทเนื้อหาไม่ถูกต้อง' });
    const quizSection = section === 'quiz' || section === 'pre' || section === 'post';
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 100) return res.status(400).json({ error: 'เพิ่มได้ครั้งละ 1–100 รายการ' });
    for (const entry of entries) {
      if (!quizSection) {
        if (!entry || !text(entry.title, 255) || typeof entry.content !== 'string' || entry.content.length > 20000
          || !mediaUrl(entry.mediaUrl) || !['image', 'gif', 'video', 'code'].includes(entry.mediaType)
          || (entry.mediaType !== 'code' && !entry.content.trim() && !entry.mediaUrl)
          || (entry.mediaType === 'code' && (!validLessonFiles(entry.files) || typeof entry.allowFileCreation !== 'boolean'))) {
          return res.status(400).json({ error: entry?.mediaType === 'code'
            ? 'สไลด์โค้ดต้องมีไฟล์ 1–8 ไฟล์ ชื่อไฟล์ต้องลงท้าย .py, .txt, .csv หรือ .json และเนื้อหาแต่ละไฟล์ไม่เกิน 64 KB'
            : 'กรอกหัวข้อสไลด์และเนื้อหาหรือไฟล์สื่อให้ครบทุกสไลด์ (URL ไม่เกิน 255 ตัวอักษร)' });
        }
      } else {
        if (!entry || !text(entry.question, 10000) || !['fill', 'choice'].includes(entry.type)) return res.status(400).json({ error: 'กรอกคำถามและประเภทคำถามให้ถูกต้อง' });
        if (entry.type === 'fill' && !text(entry.answer, 10000)) return res.status(400).json({ error: 'กรอกคำตอบของข้อสอบเติมคำให้ครบ' });
        if (entry.type === 'choice' && (!Array.isArray(entry.options) || entry.options.length !== 4
          || !entry.options.every(option => text(option, 255)) || new Set(entry.options.map(option => option.trim())).size !== 4
          || !Number.isInteger(entry.correct) || entry.correct < 0 || entry.correct > 3)) {
          return res.status(400).json({ error: 'กรอก 4 ตัวเลือกที่ไม่ซ้ำกัน และเลือกคำตอบที่ถูกต้องทุกข้อ' });
        }
      }
    }
    let conn;
    try {
      conn = await db.getConnection();
      await conn.beginTransaction();
      const [lessons] = await conn.query('SELECT lesson_id FROM lessons WHERE lesson_id = ? FOR UPDATE', [id]);
      if (!lessons.length) { await conn.rollback(); return res.status(404).json({ error: 'ไม่พบบทเรียนที่เลือก' }); }
      if (!quizSection) {
        const [rows] = await conn.query('SELECT COALESCE(MAX(slide_order), 0) AS last_order FROM lesson_slides WHERE lesson_id = ?', [id]);
        let order = Number(rows[0].last_order);
        for (const entry of entries) await conn.query('INSERT INTO lesson_slides (lesson_id, slide_order, slide_title, slide_content, slide_src, slide_type, slide_files, slide_files_en, allow_file_creation) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?)',
          [id, ++order, entry.title.trim(), entry.content.trim(), entry.mediaUrl || null, entry.mediaType === 'gif' ? 'image' : entry.mediaType,
            entry.mediaType === 'code' ? JSON.stringify(entry.files.map(({ name, content }) => ({ name, content }))) : null,
            entry.mediaType === 'code' ? JSON.stringify(entry.files.map(({ name, contentEn }) => ({ name, content: contentEn || '' }))) : null,
            entry.mediaType === 'code' ? entry.allowFileCreation : null]);
      } else {
        const [quizzes] = await conn.query("SELECT quiz_id FROM lesson_quizzes WHERE lesson_id = ? AND quiz_type = 'post' ORDER BY quiz_id", [id]);
        let quizId = quizzes[0]?.quiz_id;
        if (!quizId) {
          const [created] = await conn.query("INSERT INTO lesson_quizzes (lesson_id, quiz_type) VALUES (?, 'post') RETURNING quiz_id", [id]);
          quizId = created.rows[0].quiz_id;
        }
        const [rows] = await conn.query('SELECT COALESCE(MAX(question_order), 0) AS last_order FROM quiz_questions WHERE quiz_id = ?', [quizId]);
        let order = Number(rows[0].last_order);
        for (const entry of entries) {
          const answer = entry.type === 'choice' ? entry.options[entry.correct].trim() : entry.answer.trim();
          const [created] = await conn.query('INSERT INTO quiz_questions (quiz_id, question_order, question_text, question_type, correct_answer) VALUES (?, ?, ?, ?, ?) RETURNING question_id',
            [quizId, ++order, entry.question.trim(), entry.type, answer]);
          if (entry.type === 'choice') for (const option of entry.options) {
            await conn.query('INSERT INTO question_choices (question_id, choice_text) VALUES (?, ?)', [created.rows[0].question_id, option.trim()]);
          }
        }
      }
      await conn.commit();
      res.status(201).json({ added: entries.length });
    } catch (error) { if (conn) await conn.rollback(); next(error); }
    finally { conn?.release(); }
  });
  router.use((error, _req, res, _next) => {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Admin lesson request failed:', error.code || error.name);
    res.status(500).json({ error: 'บันทึกบทเรียนไม่สำเร็จ กรุณาลองใหม่' });
  });
  return router;
}

module.exports = { createLessonAdminRouter };
