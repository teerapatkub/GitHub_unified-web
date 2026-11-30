const { msg } = require('./i18n/messages');
const express = require('express');
const { randomInt } = require('node:crypto');
const { enSelect } = require('./contentEnColumns');

// Fisher–Yates on a copy.
const shuffled = (items) => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = randomInt(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
};

// Signup placement: the last survey question asks about prior experience, and
// the answer either starts a new account at level 1 or opens a short placement
// test that can start it higher.
//
// This used to be decided in the browser. GET /api/advanced-validation sent
// `correct_answer` with every question, FriendLogin graded locally, then posted
// the level it wanted to POST /api/user/update-level - which wrote any level the
// body named. POST /api/assessment/submit trusted a client-reported score.
// Either one let a player give themselves level 10 and unlock Competitive and
// Arcade (server/auth/index.js gates both at 10).
//
// Now, like promotionExamRoutes.js: the answer key stays here, the session
// (`req.player`) decides who is acting, the level a pass grants comes from the
// survey option row, and only this file moves the level. Placement is a signup
// step: it only applies to an account still at level 0, which is the level
// auth/index.js creates accounts with and the state FriendLogin shows the
// survey for. After that, levels move through lessons and promotion exams.

const SIGNUP_LEVEL = 0;
const BEGINNER_LEVEL = 1;

// The short test for "a little, in another language" (survey option_key
// 'some', which places at level 5). The ten questions in advanced_validation
// were written for someone who already knows Python, so a learner who had only
// seen another language failed them and had to start from chapter 1. These five
// ask only what a little programming anywhere teaches, and 3 of 5 passes.
// The key stays here with the questions, like promotionExamRoutes.js.
const choice = (th, en = null) => ({ th, en });
const BASIC_PLACEMENT = Object.freeze({
    optionKey: 'some',
    passScore: 3,
    questions: [
        {
            id: 'basic-1',
            th: 'print("Hello") แสดงผลอะไร?',
            en: 'What does print("Hello") display?',
            choices: [choice('Hello'), choice('"Hello"'), choice('print Hello'), choice('Error')],
            answer: 'Hello',
        },
        {
            id: 'basic-2',
            th: 'x = 5 แล้ว print(x + 3) แสดงผลอะไร?',
            en: 'With x = 5, what does print(x + 3) display?',
            choices: [choice('8'), choice('53'), choice('x + 3'), choice('Error')],
            answer: '8',
        },
        {
            id: 'basic-3',
            th: 'ข้อใดคือการเขียนคอมเมนต์ใน Python?',
            en: 'Which of these is a comment in Python?',
            choices: [
                choice('# คอมเมนต์', '# comment'),
                choice('// คอมเมนต์', '// comment'),
                choice('/* คอมเมนต์ */', '/* comment */'),
                choice('<!-- คอมเมนต์ -->', '<!-- comment -->'),
            ],
            answer: '# คอมเมนต์',
        },
        {
            id: 'basic-4',
            th: '"Py" + "thon" ได้ผลลัพธ์อะไร?',
            en: 'What is "Py" + "thon"?',
            choices: [choice('Python'), choice('Py thon'), choice('PyPy'), choice('Error')],
            answer: 'Python',
        },
        {
            id: 'basic-5',
            th: 'age = 20 แล้ว if age >= 18: print("adult") แสดงผลอะไร?',
            en: 'With age = 20, what does if age >= 18: print("adult") display?',
            choices: [choice('adult'), choice('ไม่แสดงอะไรเลย', 'Nothing'), choice('18'), choice('Error')],
            answer: 'adult',
        },
    ],
});

// FriendLogin passed at `score >= questions / 1.5`; kept as integer arithmetic.
const passScoreFor = (total) => Math.ceil((total * 2) / 3);

// `answers` is keyed by question id. Unanswered questions score zero.
const gradePlacement = (questions, answers, passScore = passScoreFor(questions.length)) => {
    const score = questions.reduce(
        (sum, q) => sum + (answers[String(q.id)] === q.correct_answer ? 1 : 0),
        0,
    );
    return { score, totalQuestions: questions.length, passScore, passed: score >= passScore };
};

function createPlacementRouter(db, { evaluateAchievements = async () => [] } = {}) {
    const router = express.Router();

    const loadPlayer = async (req, res) => {
        const playerId = Number(req.player?.user_id);
        if (!playerId) {
            res.status(401).json({ error: msg(req, 'common.signInAgain') });
            return null;
        }
        const [rows] = await db.execute(
            'SELECT user_id, username, level, xp, virtual_currency FROM users WHERE user_id = ? LIMIT 1',
            [playerId],
        );
        if (rows.length === 0) {
            res.status(404).json({ error: msg(req, 'common.userNotFound') });
            return null;
        }
        return rows[0];
    };

    const publicUser = (player, level) => ({
        user_id: player.user_id,
        username: player.username,
        level,
        xp: Number(player.xp || 0),
        virtual_currency: Number(player.virtual_currency || 0),
    });

    // Conditional on level 0: a second submit, or a player who already left
    // signup, changes nothing.
    // A placement pass also opens every lesson (`lessons_unlocked`): the
    // learner showed they know the basics, so the learning page stops holding
    // chapters behind a level or behind the lesson before.
    const placeAt = async (player, level, { unlockLessons = false } = {}) => {
        const [update] = await db.execute(
            'UPDATE users SET level = ?, lessons_unlocked = ? WHERE user_id = ? AND level = ?',
            [level, unlockLessons ? 1 : 0, player.user_id, SIGNUP_LEVEL],
        );
        return Boolean(update?.affectedRows);
    };

    // The experience option a placement is for, or null when the id is not one.
    const experienceOption = async (optionId) => {
        if (!Number.isInteger(optionId) || optionId < 1) return null;
        const [options] = await db.execute(
            `SELECT o.level_value, o.option_key FROM survey_options o
               JOIN survey_questions q ON q.id = o.question_id
              WHERE o.id = ? AND q.question_key = 'experience' AND q.is_active = 1`,
            [optionId],
        );
        return options[0] || null;
    };
    const isBasicOption = (option) => option?.option_key === BASIC_PLACEMENT.optionKey;

    // Prompts and choices only - never `correct_answer`. Shuffled on every load:
    // the seed stores each right answer as the first choice, so a fixed order
    // let "tap the first option ten times" pass. Grading compares choice text,
    // so the order never affects the verdict.
    //
    // `?option_id=` picks the test: the short one for option 'some', the
    // advanced_validation one for anything else.
    router.get('/advanced-validation', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try {
            if (req.query.option_id != null && isBasicOption(await experienceOption(Number(req.query.option_id)))) {
                return res.json(shuffled(BASIC_PLACEMENT.questions.map(q => ({
                    id: q.id,
                    question_text: q.th,
                    question_text_en: q.en,
                    choices: shuffled(q.choices.map(c => ({ choice_text: c.th, choice_text_en: c.en }))),
                }))));
            }
            const questionEn = await enSelect(db, 'advanced_validation', ['question_text_en']);
            const choiceEn = await enSelect(db, 'advanced_validation_choices', ['choice_text_en']);
            const [questions] = await db.execute(`SELECT id, question_text${questionEn} FROM advanced_validation ORDER BY id`);
            const [choices] = await db.execute(
                `SELECT question_id, choice_text${choiceEn} FROM advanced_validation_choices ORDER BY question_id, id`,
            );
            // A choice is an object so the English can ride beside the Thai
            // `choice_text`. The answer a player submits, and the one graded,
            // is still the Thai `choice_text`.
            res.json(shuffled(questions.map(q => ({
                id: q.id,
                question_text: q.question_text,
                question_text_en: q.question_text_en ?? null,
                choices: shuffled(choices.filter(c => Number(c.question_id) === Number(q.id)).map(c => ({
                    choice_text: c.choice_text,
                    choice_text_en: c.choice_text_en ?? null,
                }))),
            }))));
        } catch (err) {
            console.error('❌ GET /api/advanced-validation error:', err?.message || err);
            res.status(500).json({ error: msg(req, 'placement.loadFailed') });
        }
    });

    // "Never programmed before": leave signup at level 1, no test.
    router.post('/assessment/beginner', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try {
            const player = await loadPlayer(req, res);
            if (!player) return;
            const current = Number(player.level ?? SIGNUP_LEVEL);
            if (current !== SIGNUP_LEVEL) return res.json({ user: publicUser(player, current) });
            const placed = await placeAt(player, BEGINNER_LEVEL);
            res.json({ user: publicUser(player, placed ? BEGINNER_LEVEL : current) });
        } catch (err) {
            console.error('❌ POST /api/assessment/beginner error:', err?.message || err);
            res.status(500).json({ error: msg(req, 'placement.saveBeginnerFailed') });
        }
    });

    // Body: { option_id, answers: { [question_id]: choice } }. Nothing else the
    // client sends - score, total, level - is read.
    router.post('/assessment/submit', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try {
            const optionId = Number(req.body?.option_id);
            const answers = req.body?.answers;
            if (!optionId || !answers || typeof answers !== 'object' || Array.isArray(answers)) {
                return res.status(400).json({ error: msg(req, 'placement.needAnswers') });
            }
            const player = await loadPlayer(req, res);
            if (!player) return;
            if (Number(player.level ?? SIGNUP_LEVEL) !== SIGNUP_LEVEL) {
                return res.status(409).json({ error: msg(req, 'placement.signupOnly') });
            }

            const option = await experienceOption(optionId);
            const targetLevel = Number(option?.level_value);
            if (!Number.isInteger(targetLevel) || targetLevel <= BEGINNER_LEVEL) {
                return res.status(400).json({ error: msg(req, 'placement.optionNoTest') });
            }

            let result;
            if (isBasicOption(option)) {
                const questions = BASIC_PLACEMENT.questions.map(q => ({ id: q.id, correct_answer: q.answer }));
                result = gradePlacement(questions, answers, BASIC_PLACEMENT.passScore);
            } else {
                const [questions] = await db.execute('SELECT id, correct_answer FROM advanced_validation ORDER BY id');
                if (questions.length === 0) {
                    return res.status(503).json({ error: msg(req, 'placement.noTest') });
                }
                result = gradePlacement(questions, answers);
            }
            if (!result.passed) {
                return res.json({
                    ...result,
                    message: msg(req, 'placement.failedScore', { score: result.score, total: result.totalQuestions, pass: result.passScore }),
                });
            }

            if (!await placeAt(player, targetLevel, { unlockLessons: true })) {
                return res.status(409).json({ error: msg(req, 'placement.levelChanged') });
            }
            await evaluateAchievements(player.user_id);
            res.json({ ...result, message: msg(req, 'placement.passed', { level: targetLevel }), user: publicUser(player, targetLevel) });
        } catch (err) {
            console.error('❌ POST /api/assessment/submit error:', err?.message || err);
            res.status(500).json({ error: msg(req, 'placement.submitFailed') });
        }
    });

    return router;
}

module.exports = { createPlacementRouter, gradePlacement, passScoreFor, BASIC_PLACEMENT };
