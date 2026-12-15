// server.js
// Runtime environment variables supplied by the deploy platform take
// precedence. The local file only fills values that were not provided.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const { msg } = require('./i18n/messages');
const { answerUncaughtErrors, hideServerErrorDetails } = require('./runtime/hideServerErrors');
const { requestLang } = require('./i18n/lang');
const { rankMail } = require('./competitiveMail');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { createLlmCaller, llmSettingsFromEnv } = require('./ai/llm');
const { withLumiRules } = require('./ai/lumi-rules');
const fs = require('fs');
const path = require('path');
const os = require('os');
// Competitive Arena runs a submission's Python in a child process to grade it.
const { spawn } = require('child_process');
// Single source of truth for arcade constants also read by the client bundle
// (client/src/pages/Arcade/ArcadeBattleRoyale.jsx, client/src/pages/Arcade/bot/*.js)
// — see shared/arcadeConfig.json's own header comment before editing values here.
const arcadeConfig = require('../shared/arcadeConfig.json');
const { publicArcadeTask } = require('./arcade/public-task');
// The single answer-checker. See server/problemGrader.js for why there is only
// one now, and server/problemsSchema.js for the problem bank it grades against.
const { gradeSubmission, screenUnverifiedSubmission } = require('./problemGrader');
const { createCompetitiveAiRouter } = require('./competitiveAi');
const { migrateCompetitivePool } = require('./competitivePool');
const { POSTS_PER_DAY, validateChallengeNumbers, countPostsToday, postingQuota } = require('./competitivePosting');
const { gradeMiniGameSubmission } = require('./miniGameGrader');
// The single definition of how far through a lesson a learner is - see the
// header of server/lessonProgress.js for why it had to become one.
const { evaluateLesson, POST_PASS_RATIO } = require('./lessonProgress');
const { authOrigins } = require('./auth/origins');
const {
  createStartupState,
  installHealthRoutes,
  installStartupGate,
  startApplication,
} = require('./runtime/startup');
const { createSupabaseAuthCheck } = require('./runtime/readiness');
const { validateRuntimeEnvironment } = require('./runtime/environment');
const { trustProxySetting } = require('./runtime/proxy');
const { createAntiHackGuard } = require('./security/anti-hack');

// Apply request limits only to the learning pages owned by this workspace:
// Exercise, Lesson quizzes and Mini Game. Other Python-powered modes keep
// their existing request behavior.
const protectLearningWrites = createAntiHackGuard({
    maxRequestsPerUser: 30,
    maxRequestsPerIp: 120,
    maxConcurrentPerUser: 2,
    maxCodeBytes: 64 * 1024,
});

const app = express();
// Routes match the path exactly as written, letter case included. Left at
// Express's default, /API/admin/users reached the admin route while the
// sign-in check in auth/index.js looked for /api/ and let it through
// (docs/bug-reports/2026-12-11-pentest.md, finding 1). Set before any route.
app.set('case sensitive routing', true);
app.set('trust proxy', trustProxySetting(process.env));
const startupState = createStartupState();
installStartupGate(app, startupState);
// Before every route: a 500 never carries the server's insides to the player.
app.use(hideServerErrorDetails);

// Every id in a route path is a positive Postgres int. Anything else (abc, 1.5,
// -1, 99999999999) used to reach the query and fail there: 47 routes answered
// 500 to a mistyped link (docs/bug-reports/2026-12-11-pentest.md, finding 4
// and second-round B). Now it is the player's 400, before any query runs.
// Guests never reach these with a string id: the user-id routes already
// refuse anyone whose id is not the one in the path. Same rule as lessonId in
// lessonContentRoutes.js, which has its own router and its own check.
const ID_PARAMS = {
    id: 'common.badId',
    userId: 'common.badId',
    lessonId: 'lesson.badId',
    moduleId: 'lesson.badId',
    roomId: 'common.badId',
    mailId: 'common.badId',
    historyId: 'common.badId',
    exerciseId: 'exercise.badId',
};
for (const [name, messageKey] of Object.entries(ID_PARAMS)) {
    app.param(name, (req, res, next, value) => {
        if (!/^[1-9][0-9]{0,9}$/.test(String(value)) || Number(value) > 2147483647) {
            return res.status(400).json({ error: msg(req, messageKey) });
        }
        next();
    });
}
// Probes must answer before any auth middleware: orchestrators call them
// without a session. checkReadiness is defined further down, so resolve it
// at request time.
installHealthRoutes(app, { checkReadiness: () => checkReadiness(), state: startupState });
app.use(cors({ origin: (origin, callback) => {
  callback(null, !origin || authOrigins(process.env).has(origin));
}, credentials: true }));
// gzip for every text response: JS, CSS, JSON and Pyodide's .asm.js went out
// raw before, across a Tailscale Funnel link (2026-11-16). A response marked
// `Cache-Control: no-transform` (Lumi's live answer) is left alone.
app.use(compression());
app.use(express.json());
const { createClient } = require('@supabase/supabase-js');
let supabase;
let supabaseConfigurationError;
try {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key || !key.startsWith('sb_secret_')) throw new Error();
  const parsed = new URL(url);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
  supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
} catch {
  supabaseConfigurationError = 'Check SUPABASE_URL and SUPABASE_SECRET_KEY in server/.env, then restart the server.';
  console.warn(supabaseConfigurationError);
}

// Only public shop metadata already served by /api/arcade/items.
// Never accept arbitrary tables or columns when using a privileged client.
async function testSupabase(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!supabase) {
    return res.status(503).json({ connected: false, error: supabaseConfigurationError });
  }
  try {
    const { data, error } = await supabase
      .from('arcade_items')
      .select('item_id,item_code,name_th,name_en,price,icon,type')
      .order('item_id')
      .limit(20)
      .abortSignal(AbortSignal.timeout(10000));
    if (error) throw new Error('Query failed');
    return res.json(data);
  } catch {
    return res.status(502).json({
      connected: false,
      error: 'Supabase query failed. Check network access, server credentials, and arcade_items Data API access.',
    });
  }
}

const db = require('./db');
const { createThemeRouter } = require('./themeRoutes');
const { createLessonAdminRouter } = require('./lessonAdminRoutes');
const { createLessonContentRouter } = require('./lessonContentRoutes');
const { refuseLockedLesson: refuseLocked } = require('./lessonAccess');
// 403 when `lessonId` is locked for this learner (lessonAccess.js, bug M3).
const refuseLockedLesson = (req, res, lessonId) => refuseLocked(db, req, res, lessonId);
const { enSelect } = require('./contentEnColumns');
const { createStudentProgressRouter } = require('./studentProgressRoutes');
const { createPromotionExamRouter, stageForTier } = require('./promotionExamRoutes');
const { createDiskAssetStore, createSupabaseAssetStore } = require('./assetStore');
const { createUploadRouter, redirectUploadsToStore } = require('./uploadRoutes');
const { AVATAR_SOURCE, avatarOptions: avatarPickerOptions, resolveAvatar } = require('./avatar');
const { createPlacementRouter } = require('./placementRoutes');
const { authSchemaSql, ensureAuthSchema, installAuth } = require('./auth');
// Production schema setup belongs to the versioned application migration.
// Standalone module tests keep installAuth's default auto-initialization.
const playerAuth = installAuth(app, db, supabase, process.env, {
    initializeSchema: false,
    // Google sign-in through Supabase: remember the Google picture, and show it
    // only when the account has not already chosen a picture of its own.
    onOAuthSignIn: async ({ user, picture }) => {
        if (picture) {
            if (user.avatar_url) {
                await db.execute('UPDATE users SET google_picture_url = ? WHERE user_id = ?', [picture, user.user_id]);
            } else {
                await db.execute('UPDATE users SET google_picture_url = ?, avatar_url = ?, avatar_source = ? WHERE user_id = ?',
                    [picture, picture, AVATAR_SOURCE.GOOGLE, user.user_id]);
                user.avatar_url = picture;
                user.avatar_source = AVATAR_SOURCE.GOOGLE;
            }
        }
        return { avatar: resolveAvatar(user) };
    },
});
app.get('/api/your-table', testSupabase);
app.use('/api', createLessonContentRouter(db, {
    ensureQuizSchema: () => ensureLessonQuizAttemptSchema(),
    evaluateAchievements: (userId) => evaluateAchievements(userId),
    protectLearningWrites,
}));
app.use('/api', createPromotionExamRouter(db, {
    tierForLevel: (level) => normalizePlayerLevel(level),
    evaluateAchievements: (userId) => evaluateAchievements(userId),
}));
app.use('/api', createPlacementRouter(db, {
    evaluateAchievements: (userId) => evaluateAchievements(userId),
}));
app.use('/api/themes', createThemeRouter(db));
app.use('/api/admin/lessons', createLessonAdminRouter(db));
app.use('/api/competitive/challenges', createCompetitiveAiRouter({ db }));
app.use('/api/admin/student-progress', createStudentProgressRouter(db));


// ==========================================================================
// Merged in from Person 1's branch (origin/main, 2026-08-20).
// These endpoints and their helpers back the learning, mini-game, dashboard and
// admin screens that came across in the same merge. The SQL was written against
// MySQL; whatever db.js's normalizeSql() cannot rewrite generically — the
// upserts (they need an explicit conflict target) and GROUP_CONCAT — was converted
// here at the call site instead.
// ==========================================================================

const getBangkokDateString = (date = new Date()) => {
    const bangkokMs = date.getTime() + (date.getTimezoneOffset() * 60000) + (7 * 60 * 60000);
    const bangkokDate = new Date(bangkokMs);
    const yyyy = bangkokDate.getFullYear();
    const mm = String(bangkokDate.getMonth() + 1).padStart(2, '0');
    const dd = String(bangkokDate.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
};

const diffInDays = (dateStrA, dateStrB) => {
    const msPerDay = 24 * 60 * 60 * 1000;
    const a = new Date(`${dateStrA}T00:00:00Z`);
    const b = new Date(`${dateStrB}T00:00:00Z`);
    return Math.round((a.getTime() - b.getTime()) / msPerDay);
};

const logUserXpForToday = async (executor, userId, xpDelta) => {
    if (!xpDelta || Number(xpDelta) <= 0) return;
    const today = getBangkokDateString();
    await executor.execute(
        `INSERT INTO user_xp_log (user_id, xp_date, xp_earned)
         VALUES (?, ?, ?)
         ON CONFLICT (user_id, xp_date) DO UPDATE SET
            xp_earned = user_xp_log.xp_earned + EXCLUDED.xp_earned`,
        [userId, today, Number(xpDelta)]
    );
};

const computeUserStreak = async (executor, userId) => {
    const [rows] = await executor.execute(
        `SELECT xp_date FROM user_xp_log
         WHERE user_id = ?
         ORDER BY xp_date DESC
         LIMIT 400`,
        [userId]
    );

    if (rows.length === 0) return 0;

    const today = getBangkokDateString();
    const dates = rows.map((row) => {
        const value = row.xp_date instanceof Date
            ? getBangkokDateString(row.xp_date)
            : String(row.xp_date).slice(0, 10);
        return value;
    });

    const gapFromToday = diffInDays(today, dates[0]);
    if (gapFromToday > 1) return 0; // ขาดไปแล้วอย่างน้อย 1 วันเต็ม สตรีคเป็น 0

    let streak = 1;
    for (let i = 1; i < dates.length; i += 1) {
        const gap = diffInDays(dates[i - 1], dates[i]);
        if (gap === 1) {
            streak += 1;
        } else if (gap === 0) {
            continue; // กันข้อมูลซ้ำวันเดียวกัน (ไม่ควรเกิดเพราะมี unique key)
        } else {
            break;
        }
    }
    return streak;
};

// Runs `work(connection)` in a transaction that holds the player's users row
// (FOR UPDATE). A reward endpoint reads "was this already paid?" and then pays;
// with the row held, a second request for the same player waits for the first
// to commit and then reads the answer it wrote. Returns undefined, without
// calling work, when the player does not exist.
const withPlayerLocked = async (userId, work) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [lockedRows] = await connection.execute(
            'SELECT user_id FROM users WHERE user_id = ? LIMIT 1 FOR UPDATE',
            [userId]
        );
        if (lockedRows.length === 0) {
            await connection.rollback();
            return undefined;
        }
        const result = await work(connection);
        await connection.commit();
        return result;
    } catch (error) {
        try { await connection.rollback(); } catch (_) { /* the original error matters */ }
        throw error;
    } finally {
        connection.release();
    }
};

const applyXpRewardToUser = async (executor, userId, xpDelta = 0, coinDelta = 0) => {
    const [userRows] = await executor.execute(
        'SELECT user_id, username, level, xp, virtual_currency FROM users WHERE user_id = ? LIMIT 1',
        [userId]
    );

    if (userRows.length === 0) {
        throw new Error('User not found');
    }

    const currentUser = userRows[0];
    const nextCoins = Number(currentUser.virtual_currency ?? 0) + Number(coinDelta || 0);
    // users.xp is total XP and levels follow server/levels.js (fix list
    // item 11). It used to be reset to 0 on every level-up here.
    const { level: nextLevel, xp: storedXp } = levels.addXp(currentUser, xpDelta);

    await executor.execute(
        'UPDATE users SET xp = ?, virtual_currency = ?, level = ? WHERE user_id = ?',
        [storedXp, nextCoins, nextLevel, userId]
    );

    // อัปเดต log XP วันนี้ (ใช้คำนวณสตรีค) เฉพาะตอนได้ XP เพิ่มจริง ๆ
    await logUserXpForToday(executor, userId, xpDelta);
    const streakDays = await computeUserStreak(executor, userId);

    return {
        ...currentUser,
        level: nextLevel,
        xp: storedXp,
        virtual_currency: nextCoins,
        streak_days: streakDays,
    };
};

// Where admin uploads live in local development (production sends them to
// Supabase Storage, see ASSET_STORAGE_BUCKET below). Configurable because this
// directory is state that is NOT in the database, and a deployment that unpacks a new version
// over the old one would take them with it. Pointing UPLOADS_DIR at a mounted
// volume keeps them outside the release, which is the only way an update stops
// being a data loss event.
const uploadsDir = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.join(__dirname, 'uploads');

if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// Theme and lesson images uploaded through /api/upload are referenced from the
// database (shop_items.asset_url), so they have to be served back.
app.use('/uploads', express.static(uploadsDir, { maxAge: '1d' }));

// Images that ship WITH the app - the shop's seed themes and frames, and the
// default profile pictures - live here rather than in uploadsDir, because
// uploadsDir is a mounted volume that starts empty on a fresh deploy (and
// server/uploads is in .dockerignore, so it is not even in the image). Serving
// this bundled directory as a second /uploads mount means a seed asset URL like
// /uploads/frame-space.svg resolves from the release when the volume does not
// have it, so seeded art stops 404ing in production - without rewriting a single
// asset_url in the seed data. The volume mount above wins for anything a user
// actually uploaded; this is the fallback for everything that came with the app.
const seedAssetsDir = path.join(__dirname, 'seed-assets');
app.use('/uploads', express.static(seedAssetsDir, { maxAge: '1d' }));

// Admin uploads (lesson media, cosmetic art). With ASSET_STORAGE_BUCKET set they
// go to that Supabase Storage bucket, which outlives restarts on a host without
// a persistent disk; /uploads/<name> not found above redirects there. Without
// it (local development) they stay in uploadsDir.
const assetStorageBucket = String(process.env.ASSET_STORAGE_BUCKET || '').trim();
const assetStore = assetStorageBucket && supabase
    ? createSupabaseAssetStore({ client: supabase, bucket: assetStorageBucket, supabaseUrl: process.env.SUPABASE_URL })
    : createDiskAssetStore(uploadsDir);
app.use('/uploads', redirectUploadsToStore(assetStore));

// The address this deployment is reachable at from OUTSIDE.
//
// Almost nothing needs it - the front end talks to the API with relative paths
// now. The exception is anything that leaves the process and has to come back:
// an email verification link opens days later, in a mail client, on a different
// machine, and cannot be relative. That link was hardcoded to localhost, which
// meant every verification email the system had ever sent pointed the recipient
// at their own computer.
const publicBaseUrl = () =>
    String(process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3001}`)
        .trim().replace(/\/+$/, '');

const logRouteError = (label, error) => {
    const message = describeError(error);
    console.error(label, message, error?.stack || error);
    return message;
};

const isGuestUserId = (userId) => typeof userId === 'string' && userId.trim().toLowerCase().startsWith('guest_');

const buildGuestUserSnapshot = ({ userId, xp = 0, virtualCurrency = 0, level = 1 } = {}) => ({
    user_id: userId,
    username: 'Guest User',
    role: 'guest',
    level,
    xp,
    virtual_currency: virtualCurrency,
    isGuest: true,
});

const LESSON_EXERCISE_SEEDS = [
    {
        lesson_id: 1,
        title: 'ทักทายด้วย Python',
        description: 'เขียนโปรแกรมแสดงข้อความ "Hello, Python!" ออกทางหน้าจอ 1 บรรทัด',
        starter_code: 'print("Hello, Python!")',
        solution_code: 'print("Hello, Python!")',
        test_cases: [{ input: '', expected: 'Hello, Python!' }],
        xp_reward: 15,
        currency_reward: 5,
    },
    {
        lesson_id: 2,
        title: 'สร้างตัวแปรเก็บชื่อ',
        description: 'สร้างตัวแปรชื่อ name เก็บคำว่า "PySim" แล้วแสดงค่าตัวแปรออกทางหน้าจอ',
        starter_code: 'name = "PySim"\nprint(name)',
        solution_code: 'name = "PySim"\nprint(name)',
        test_cases: [{ input: '', expected: 'PySim' }],
        xp_reward: 20,
        currency_reward: 6,
    },
    {
        lesson_id: 3,
        title: 'รับชื่อแล้วทักทาย',
        description: 'รับชื่อจากผู้ใช้ 1 ค่า แล้วแสดงข้อความในรูปแบบ "สวัสดี <ชื่อ>"',
        starter_code: 'name = input()\nprint("สวัสดี", name)',
        solution_code: 'name = input()\nprint("สวัสดี", name)',
        test_cases: [
            { input: 'สมชาย', expected: 'สวัสดี สมชาย' },
            { input: 'Lumi', expected: 'สวัสดี Lumi' },
        ],
        xp_reward: 25,
        currency_reward: 8,
    },
    {
        lesson_id: 4,
        title: 'ผ่านหรือไม่ผ่าน',
        description: 'รับคะแนน 1 ค่า ถ้าคะแนนตั้งแต่ 50 ขึ้นไปให้แสดง "ผ่าน" ถ้าน้อยกว่า 50 ให้แสดง "ไม่ผ่าน"',
        starter_code: 'score = int(input())\nif score >= 50:\n    print("ผ่าน")\nelse:\n    print("ไม่ผ่าน")',
        solution_code: 'score = int(input())\nif score >= 50:\n    print("ผ่าน")\nelse:\n    print("ไม่ผ่าน")',
        test_cases: [
            { input: '80', expected: 'ผ่าน' },
            { input: '42', expected: 'ไม่ผ่าน' },
        ],
        xp_reward: 30,
        currency_reward: 10,
    },
    {
        lesson_id: 5,
        title: 'นับเลข 1 ถึง n',
        description: 'รับจำนวนเต็ม n แล้วแสดงตัวเลขตั้งแต่ 1 ถึง n ทีละบรรทัด',
        starter_code: 'n = int(input())\nfor i in range(1, n + 1):\n    print(i)',
        solution_code: 'n = int(input())\nfor i in range(1, n + 1):\n    print(i)',
        test_cases: [
            { input: '3', expected: '1\n2\n3' },
            { input: '1', expected: '1' },
        ],
        xp_reward: 35,
        currency_reward: 12,
    },
    {
        lesson_id: 6,
        title: 'สร้างฟังก์ชันบวกเลข',
        description: 'เขียนฟังก์ชัน add(a, b) ที่คืนค่าผลบวกของตัวเลขสองจำนวน แล้วแสดงผลจากค่าที่รับเข้ามา',
        starter_code: 'def add(a, b):\n    return a + b\n\na = int(input())\nb = int(input())\nprint(add(a, b))',
        solution_code: 'def add(a, b):\n    return a + b\n\na = int(input())\nb = int(input())\nprint(add(a, b))',
        test_cases: [
            { input: '2\n3', expected: '5' },
            { input: '10\n7', expected: '17' },
        ],
        xp_reward: 40,
        currency_reward: 15,
    },
];

const SEEDED_LESSON_IDS = LESSON_EXERCISE_SEEDS.map((exercise) => exercise.lesson_id);

const normalizeLessonTitle = (value) =>
    String(value || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

const inferExerciseSeedFromLesson = (lesson) => {
    const title = normalizeLessonTitle(lesson?.title);

    if (title.includes('hello world') || title.includes('print')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'เขียนโปรแกรมแสดงข้อความ "Hello, Python!" ออกทางหน้าจอ 1 บรรทัด',
            starter_code: 'print("Hello, Python!")',
            solution_code: 'print("Hello, Python!")',
            test_cases: [{ input: '', expected: 'Hello, Python!' }],
            xp_reward: 15,
            currency_reward: 5,
        };
    }

    if (title.includes('comment')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'เขียนโปรแกรมที่มี comment อธิบาย 1 บรรทัด และแสดงข้อความ "Comments ready"',
            starter_code: '# อธิบายโค้ดของคุณที่นี่\nprint("Comments ready")',
            solution_code: '# อธิบายโค้ดของคุณที่นี่\nprint("Comments ready")',
            test_cases: [{ input: '', expected: 'Comments ready' }],
            xp_reward: 15,
            currency_reward: 5,
        };
    }

    if (title.includes('input') || title.includes('รับ')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'รับชื่อจากผู้ใช้ 1 ค่า แล้วแสดงข้อความในรูปแบบ "สวัสดี <ชื่อ>"',
            starter_code: 'name = input()\nprint("สวัสดี", name)',
            solution_code: 'name = input()\nprint("สวัสดี", name)',
            test_cases: [
                { input: 'Lumi', expected: 'สวัสดี Lumi' },
                { input: 'PySim', expected: 'สวัสดี PySim' },
            ],
            xp_reward: 20,
            currency_reward: 6,
        };
    }

    if (title.includes('ตัวแปร') || title.includes('variable')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'สร้างตัวแปรชื่อ course เก็บคำว่า "Python" แล้วแสดงค่าตัวแปรออกทางหน้าจอ',
            starter_code: 'course = "Python"\nprint(course)',
            solution_code: 'course = "Python"\nprint(course)',
            test_cases: [{ input: '', expected: 'Python' }],
            xp_reward: 20,
            currency_reward: 6,
        };
    }

    if (title.includes('type conversion') || title.includes('conversion')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'รับตัวเลข 2 ค่า แปลงเป็นจำนวนเต็ม แล้วแสดงผลรวม',
            starter_code: 'a = int(input())\nb = int(input())\nprint(a + b)',
            solution_code: 'a = int(input())\nb = int(input())\nprint(a + b)',
            test_cases: [
                { input: '2\n3', expected: '5' },
                { input: '10\n5', expected: '15' },
            ],
            xp_reward: 25,
            currency_reward: 8,
        };
    }

    if (title.includes('if') || title.includes('else') || title.includes('เงื่อนไข')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'รับคะแนน 1 ค่า ถ้าคะแนนตั้งแต่ 50 ขึ้นไปให้แสดง "ผ่าน" ไม่เช่นนั้นให้แสดง "ไม่ผ่าน"',
            starter_code: 'score = int(input())\nif score >= 50:\n    print("ผ่าน")\nelse:\n    print("ไม่ผ่าน")',
            solution_code: 'score = int(input())\nif score >= 50:\n    print("ผ่าน")\nelse:\n    print("ไม่ผ่าน")',
            test_cases: [
                { input: '80', expected: 'ผ่าน' },
                { input: '40', expected: 'ไม่ผ่าน' },
            ],
            xp_reward: 25,
            currency_reward: 8,
        };
    }

    if (title.includes('for loop') || title.includes('while loop') || title.includes('loop')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'รับตัวเลข n แล้วแสดงเลขตั้งแต่ 1 ถึง n ทีละบรรทัด',
            starter_code: 'n = int(input())\nfor i in range(1, n + 1):\n    print(i)',
            solution_code: 'n = int(input())\nfor i in range(1, n + 1):\n    print(i)',
            test_cases: [
                { input: '3', expected: '1\n2\n3' },
                { input: '1', expected: '1' },
            ],
            xp_reward: 30,
            currency_reward: 10,
        };
    }

    if (title.includes('parameter') || title.includes('return') || title.includes('ฟังก์ชัน') || title.includes('function')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'เขียนฟังก์ชัน add(a, b) ที่คืนค่าผลบวกของตัวเลขสองจำนวน แล้วแสดงผลลัพธ์',
            starter_code: 'def add(a, b):\n    return a + b\n\na = int(input())\nb = int(input())\nprint(add(a, b))',
            solution_code: 'def add(a, b):\n    return a + b\n\na = int(input())\nb = int(input())\nprint(add(a, b))',
            test_cases: [
                { input: '2\n3', expected: '5' },
                { input: '10\n7', expected: '17' },
            ],
            xp_reward: 35,
            currency_reward: 12,
        };
    }

    if (title.includes('list')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'สร้าง list ของตัวเลข [1, 2, 3] แล้วแสดงผลรวมของสมาชิกทั้งหมด',
            starter_code: 'numbers = [1, 2, 3]\nprint(sum(numbers))',
            solution_code: 'numbers = [1, 2, 3]\nprint(sum(numbers))',
            test_cases: [{ input: '', expected: '6' }],
            xp_reward: 30,
            currency_reward: 10,
        };
    }

    if (title.includes('dictionary') || title.includes('dict')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'สร้าง dictionary เก็บ name = "PySim" แล้วแสดงค่าของ key ชื่อ name',
            starter_code: 'student = {"name": "PySim"}\nprint(student["name"])',
            solution_code: 'student = {"name": "PySim"}\nprint(student["name"])',
            test_cases: [{ input: '', expected: 'PySim' }],
            xp_reward: 35,
            currency_reward: 12,
        };
    }

    if (title.includes('file')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'สร้างตัวแปร file_name เก็บคำว่า "data.txt" แล้วแสดงค่าตัวแปรนั้น',
            starter_code: 'file_name = "data.txt"\nprint(file_name)',
            solution_code: 'file_name = "data.txt"\nprint(file_name)',
            test_cases: [{ input: '', expected: 'data.txt' }],
            xp_reward: 25,
            currency_reward: 8,
        };
    }

    if (title.includes('except') || title.includes('try')) {
        return {
            title: `แบบฝึกหัด: ${lesson.title}`,
            description: 'เขียนโปรแกรมแปลงค่าที่รับเข้ามาเป็นจำนวนเต็ม ถ้าแปลงไม่ได้ให้แสดง "ข้อมูลไม่ถูกต้อง"',
            starter_code: 'try:\n    value = int(input())\n    print(value)\nexcept:\n    print("ข้อมูลไม่ถูกต้อง")',
            solution_code: 'try:\n    value = int(input())\n    print(value)\nexcept:\n    print("ข้อมูลไม่ถูกต้อง")',
            test_cases: [
                { input: '12', expected: '12' },
                { input: 'abc', expected: 'ข้อมูลไม่ถูกต้อง' },
            ],
            xp_reward: 35,
            currency_reward: 12,
        };
    }

    return {
        title: `แบบฝึกหัด: ${lesson.title || 'บทเรียนนี้'}`,
        description: `เขียนโปรแกรม Python สั้น ๆ ให้สอดคล้องกับหัวข้อ "${lesson?.title || 'บทเรียนนี้'}" แล้วแสดงผลลัพธ์ออกทางหน้าจอ`,
        starter_code: 'print("พร้อมเริ่มแบบฝึกหัด")',
        solution_code: 'print("พร้อมเริ่มแบบฝึกหัด")',
        test_cases: [{ input: '', expected: 'พร้อมเริ่มแบบฝึกหัด' }],
        xp_reward: 20,
        currency_reward: 6,
    };
};

const ensureLessonExerciseExists = async (lessonId) => {
    const numericLessonId = Number(lessonId);
    if (!Number.isFinite(numericLessonId) || numericLessonId <= 0) {
        return false;
    }

    const [existing] = await db.execute(
        'SELECT exercise_id FROM exercises WHERE lesson_id = ? LIMIT 1',
        [numericLessonId]
    );

    if (existing.length > 0) {
        return true;
    }

    const [lessonRows] = await db.execute(
        'SELECT lesson_id, title FROM lessons WHERE lesson_id = ? LIMIT 1',
        [numericLessonId]
    );

    if (lessonRows.length === 0) {
        return false;
    }

    const lesson = lessonRows[0];
    const seed = inferExerciseSeedFromLesson(lesson);

    await createProblem('lesson', {
        titleTh: seed.title,
        descTh: seed.description,
        starterCode: seed.starter_code,
        solutionCode: seed.solution_code,
        testCases: seed.test_cases,
        lessonId: numericLessonId,
        xpReward: seed.xp_reward,
        coinReward: seed.currency_reward,
    });

    return true;
};

const ensureLessonExercisesSeeded = async () => {
    const placeholders = SEEDED_LESSON_IDS.map(() => '?').join(', ');
    const [rows] = await db.execute(
        `SELECT lesson_id, COUNT(*) AS total
         FROM exercises
         WHERE lesson_id IN (${placeholders})
         GROUP BY lesson_id`,
        SEEDED_LESSON_IDS
    );

    const existingLessonIds = new Set(rows.map((row) => Number(row.lesson_id)));

    for (const exercise of LESSON_EXERCISE_SEEDS) {
        if (existingLessonIds.has(exercise.lesson_id)) {
            continue;
        }

        await createProblem('lesson', {
            titleTh: exercise.title,
            descTh: exercise.description,
            starterCode: exercise.starter_code,
            solutionCode: exercise.solution_code,
            testCases: exercise.test_cases,
            lessonId: exercise.lesson_id,
            xpReward: exercise.xp_reward,
            coinReward: exercise.currency_reward,
        });
    }
};

// The CREATE TABLE IF NOT EXISTS checks that routes ran on every request (the
// presence ping alone every 30 s per signed-in learner) cost a round trip to
// the database in Tokyo each time. The tables are created by the migrations at
// boot; a route now checks once per process. A failed check is tried again.
const schemaChecks = new Map();
function schemaOnce(ensure) {
    if (!schemaChecks.has(ensure)) {
        schemaChecks.set(ensure, Promise.resolve().then(ensure).catch((error) => {
            schemaChecks.delete(ensure);
            throw error;
        }));
    }
    return schemaChecks.get(ensure);
}

const ensureUserPresenceSchema = async () => {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS user_presence (
            user_id int(11) NOT NULL,
            mode varchar(40) NOT NULL DEFAULT 'learn',
            activity_label varchar(120) DEFAULT NULL,
            current_path varchar(255) DEFAULT NULL,
            last_seen timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            PRIMARY KEY (user_id),
            KEY idx_user_presence_last_seen (last_seen)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
    `);
};

const ensureLessonQuizAttemptSchema = async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS lesson_quiz_attempts (
                attempt_id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                lesson_id int(11) NOT NULL,
                quiz_type varchar(10) NOT NULL,
                score int(11) NOT NULL DEFAULT 0,
                total_questions int(11) NOT NULL DEFAULT 0,
                answers_json longtext DEFAULT NULL,
                completed_at timestamp NOT NULL DEFAULT current_timestamp(),
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (attempt_id),
                UNIQUE KEY uk_lesson_quiz_attempt (user_id, lesson_id, quiz_type),
                KEY idx_lesson_quiz_attempt_lesson (lesson_id, quiz_type),
                KEY idx_lesson_quiz_attempt_user (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);
        await db.execute(`
            WITH ranked_attempts AS (
                SELECT
                    attempt_id,
                    ROW_NUMBER() OVER (
                        PARTITION BY user_id, lesson_id, quiz_type
                        ORDER BY updated_at DESC NULLS LAST, completed_at DESC NULLS LAST, attempt_id DESC
                    ) AS attempt_rank
                FROM lesson_quiz_attempts
            )
            DELETE FROM lesson_quiz_attempts
            WHERE attempt_id IN (
                SELECT attempt_id
                FROM ranked_attempts
                WHERE attempt_rank > 1
            )
        `);
        await db.execute(`
            CREATE UNIQUE INDEX IF NOT EXISTS uk_lesson_quiz_attempt
            ON lesson_quiz_attempts (user_id, lesson_id, quiz_type)
        `);
        await db.execute(`
            CREATE INDEX IF NOT EXISTS idx_lesson_quiz_attempt_lesson
            ON lesson_quiz_attempts (lesson_id, quiz_type)
        `);
        await db.execute(`
            CREATE INDEX IF NOT EXISTS idx_lesson_quiz_attempt_user
            ON lesson_quiz_attempts (user_id)
        `);
};

const _miniGameModuleCache = new Map();

// ==========================================
// AI routes
// Lumi runs on a 4 GB laptop GPU at ~13 tokens/s (2026-10-25): the answer is
// asked to be short and capped. The rules (length, persona) are in
// ai/lumi-rules.js, one version per language, and join the page's own system
// message: a chat template takes only one.
const LUMI_MAX_TOKENS = 400;
// How long a streamed answer may take to start once the model has the request:
// on the CPU-only host the prompt (problem + code) is read before the first word.
const LUMI_FIRST_TOKEN_MS = Number(process.env.LLM_FIRST_TOKEN_MS) || 30000;
// Two pages once sent `message` instead of `messages`, and the model, given only
// a system prompt, introduced itself to every question (2026-11-12). A request
// with no question in it is refused instead of reaching the model.
const hasLearnerQuestion = (messages) => Array.isArray(messages)
    && messages.some(m => m?.role === 'user' && String(m?.content ?? '').trim());

app.post('/api/ai/chat', async (req, res) => {
    const { messages, taskId } = req.body || {};
    if (!hasLearnerQuestion(messages)) {
        return res.status(400).json({
            error: 'messages must contain at least one user message',
            reply: msg(req, 'lumi.noQuestion'),
        });
    }
    const lang = requestLang(req);
    const prompt = withLumiRules(messages, lang);
    const unavailable = msg(lang, 'lumi.unavailable');
    const wantsStream = String(req.headers.accept || '').includes('text/event-stream');

    // "Write the code for me" on a Debug Lab or Challenge task: the task's own
    // solution with one planted bug, and no word about it (lumiCodeRequest.js).
    // Anything else, or a task with no solution to bug, goes to the model.
    const lastQuestion = [...messages].reverse().find(m => m?.role === 'user')?.content;
    if (taskId && isCodeRequest(lastQuestion)) {
        const reply = await buggyCodeReply(db, { userId: req.player?.user_id, taskId, lang })
            .catch((error) => { console.error('❌ Lumi buggy code:', error.message); return null; });
        if (reply) {
            if (!wantsStream) return res.json({ reply });
            res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' });
            res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
            res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
            return res.end();
        }
    }

    // A browser that asks for text/event-stream gets the answer as it is
    // written (see ai/llm.js stream): on the CPU-only host a full answer takes
    // tens of seconds, the first words a few. Anyone else gets one JSON reply.
    // No model set up, or the model failing, is "AI unavailable" (503), not a
    // fault in the server (500) (bug report L18).
    if (!chatLlm.enabled) {
        return res.status(503).json({ reply: unavailable });
    }

    if (!wantsStream) {
        try {
            const reply = await callAiChat({
                messages: prompt,
                temperature: 0.7,
                maxTokens: LUMI_MAX_TOKENS,
                priority: 'interactive',
            });
            return res.json({ reply });
        } catch (error) {
            console.error('❌ Lumi Error:', error.message);
            return res.status(503).json({ reply: unavailable });
        }
    }


    // `no-transform` keeps the compression middleware from buffering the
    // answer; X-Accel-Buffering does the same for a proxy in front.
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    const send = (payload) => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    // The learner pressed stop or left: free the model for the next person.
    const gone = new AbortController();
    res.on('close', () => {
        if (!res.writableEnded) gone.abort();
    });

    try {
        for await (const text of chatLlm.stream({
            messages: prompt,
            temperature: 0.7,
            maxTokens: LUMI_MAX_TOKENS,
            priority: 'interactive',
            signal: gone.signal,
            firstTokenMs: LUMI_FIRST_TOKEN_MS,
        })) {
            send({ text });
        }
        send({ done: true });
    } catch (error) {
        if (!gone.signal.aborted) {
            console.error('❌ Lumi Error:', error.message);
            send({ error: unavailable });
        }
    } finally {
        if (!res.writableEnded) res.end();
    }
});

// Ported missing routes & helpers for learning tasks, sync-time, and profile v2
// ==========================================

// The chatbot model - Lumi (/api/ai/chat) and the exercise/challenge generator.
// A model running on our own machine (Ollama at LLM_BASE_URL, Spec 0004), not a
// provider's API: the advisor's rule is no AI keys. The model name comes from
// LLM_CHAT_MODEL; the Competitive and Arcade jobs name their own models, so this
// one can move without them moving with it. Leaving either value empty turns the
// chatbot off, and every caller below already falls back without it.
const chatLlm = createLlmCaller({ ...llmSettingsFromEnv(), model: process.env.LLM_CHAT_MODEL, job: 'chat' });

if (chatLlm.enabled) {
    console.log(`✅ Lumi และการสร้างโจทย์ใช้โมเดลในเครื่อง: ${chatLlm.model} (${chatLlm.baseURL})`);
} else {
    console.warn('\u26a0\ufe0f LLM_BASE_URL/LLM_CHAT_MODEL ว่าง - Lumi และการสร้างโจทย์จะใช้คำตอบสำรองในเครื่องแทน');
}

// Callers still pass `thinking`; a local model's thinking is stripped from the
// reply instead (ai/llm.js), so it is accepted and ignored here. `priority` is
// the call's place in the model's queue (ai/llm.js); a learner watching the
// answer is 'interactive', a generation somebody waits for is 'normal'.
const callAiChat = async ({ messages, systemInstruction = '', temperature = 1, maxTokens = 4096, json = false, priority = 'normal' }) => (
    chatLlm.call({ messages, systemInstruction, temperature, maxTokens, json, priority })
);


// A number is a level and its tier comes from levels.tierForLevel (bug M2:
// this used to call every level from 3 up Advanced).
const normalizePlayerLevel = (level) => {
    if (typeof level === 'number') return levels.tierForLevel(level);
    const value = String(level || '').trim().toLowerCase();
    if (value === 'intermediate' || value === 'medium' || value === '2') return 'Intermediate';
    if (value === 'advanced' || value === 'hard' || value === '3') return 'Advanced';
    return 'Beginner';
};

// The single place that decides which profile picture a user shows. Everywhere a
// user is rendered - profile, navbar, leaderboard - asks this, so the "which
// picture wins" rule and the level threshold live in one spot rather than being
// re-derived on the client (docs/adr: the avatar is chosen server-side, the same
// way answers are graded server-side). A user who has picked a picture (uploaded
// one, or chosen one they own) has it in avatar_url; until then they fall to one
// of two shipped defaults, keyed to how far they have come. The default art is
// served from seed-assets via the /uploads fallback mount above.
// Where a chosen picture came from, written down in one place so every writer of
// users.avatar_source keeps the column's value set honest: upload (ticket 3),
// google (ticket 5), shop and achievement (tickets 6 and 9).
// Profile picture rules live in avatar.js (ADR 0002).

// Set the shown picture to a PROFILE_PICTURE the player owns. Ownership is
// checked against user_inventory, so a request naming a picture the player has
// not bought changes nothing. Returns the resolved avatar, or null when they do
// not own it. Shared by the shop's equip button and the profile's picker so the
// two cannot drift.
const selectShopAvatar = async (userId, itemId) => {
    const [owned] = await db.execute(
        `SELECT si.asset_url FROM user_inventory ui
            JOIN shop_items si ON si.item_id = ui.item_id
           WHERE ui.user_id = ? AND ui.item_id = ? AND si.item_type = 'PROFILE_PICTURE' AND si.is_active = 1`,
        [userId, itemId]
    );
    if (owned.length === 0) return null;
    await db.execute('UPDATE users SET avatar_url = ?, avatar_source = ? WHERE user_id = ?',
        [owned[0].asset_url, AVATAR_SOURCE.SHOP, userId]);
    return resolveAvatar({ avatar_url: owned[0].asset_url, avatar_source: AVATAR_SOURCE.SHOP });
};

const formatJobStatus = (job) => {
    const carriedDays = Number(job?.carried_days || 0);
    const status = String(job?.status || 'ACTIVE').toUpperCase();
    const reason = String(job?.status_reason || '').toUpperCase();

    let displayStatus = 'IN_PROGRESS';
    let statusLabel = 'In Progress';
    let statusDescription = 'งานนี้กำลังดำเนินการอยู่';
    let statusTone = 'blue';

    if (status === 'COMPLETED') {
        displayStatus = 'COMPLETED';
        statusLabel = 'Completed';
        statusDescription = 'ส่งงานเรียบร้อยและได้รับรางวัลแล้ว';
        statusTone = 'green';
    } else if (status === 'FAILED' && reason === 'BOT_STEAL') {
        displayStatus = 'STOLEN';
        statusLabel = 'Bot Stole It';
        statusDescription = 'งานนี้ถูกบอทคู่แข่งแย่งไปก่อนที่คุณจะส่งทัน';
        statusTone = 'red';
    } else if (status === 'FAILED') {
        displayStatus = 'FAILED';
        statusLabel = 'Failed';
        statusDescription = 'งานนี้จบลงโดยไม่ได้รับรางวัล';
        statusTone = 'red';
    } else if (carriedDays >= 2) {
        displayStatus = 'AT_RISK';
        statusLabel = 'At Risk';
        statusDescription = `งานนี้ค้างมาแล้ว ${carriedDays} วัน มีโอกาสโดนบอทแย่งสูง`;
        statusTone = 'amber';
    } else if (carriedDays >= 1) {
        displayStatus = 'CARRY_OVER';
        statusLabel = 'Carry Over';
        statusDescription = `งานนี้ค้างข้ามวันมาแล้ว ${carriedDays} วัน`;
        statusTone = 'violet';
    }

    return {
        ...job,
        carried_days: carriedDays,
        display_status: displayStatus,
        status_label: statusLabel,
        status_description: statusDescription,
        status_tone: statusTone,
        is_carry_over: carriedDays > 0,
    };
};

// db.js hands back jsonb columns already decoded, unlike mysql2 which returns
// them as strings. Parsing one of those a second time throws (JSON.parse coerces
// the object to "[object Object]") and quietly yields the fallback, so anything
// that is not a string is passed straight through.
const safeJsonParse = (value, fallback = null) => {
    if (value === null || value === undefined) return fallback;
    if (typeof value !== 'string') return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const extractFirstJsonBlock = (rawText = '') => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return null;

    const fencedMatch = trimmed.match(/```json\s*([\s\S]*?)```/i) || trimmed.match(/```\s*([\s\S]*?)```/i);
    if (fencedMatch?.[1]) return fencedMatch[1].trim();

    const objectStart = trimmed.indexOf('{');
    const objectEnd = trimmed.lastIndexOf('}');
    if (objectStart !== -1 && objectEnd > objectStart) {
        return trimmed.slice(objectStart, objectEnd + 1);
    }
    return null;
};

// XP to level: server/levels.js (fix list item 11).
const levels = require('./levels');

// ==========================================================================
// Achievements.
//
// Every achievement in the table names a `metric` and a `threshold`; this
// computes each player's metrics and unlocks whatever they have reached. One
// evaluator covers all of them, so adding an achievement is a row in db.js, not
// another branch here.
//
// Called after anything that can move a metric. It is cheap enough to run on
// those events (a handful of counting queries) and is never allowed to throw:
// an achievement is a reward, and failing to award one must not fail the lesson
// submission or match that earned it.
// ==========================================================================


async function computeAchievementMetrics(userId, username) {
    const one = async (sql, params = []) => {
        const [rows] = await db.execute(sql, params);
        return Number(rows?.[0]?.n || 0);
    };

    // Every query below is independent, so they go out together: run one after
    // another they were eleven round trips to the database in Tokyo (~1 s added
    // to every submission that unlocks nothing), measured 2026-11-16.
    const [
        [lessonRows],
        [setRows],
        [userRow],
        [statRow],
        exercisesPassed,
        quizzesPerfect,
        miniGamesCompleted,
        arcadePerfectRounds,
        streakDays,
        cosmeticsOwned,
    ] = await Promise.all([
        // A lesson counts as completed on exactly the terms the learning page
        // and the profile page use, because all three ask evaluateLesson().
        db.execute(
            `SELECT l.lesson_id,
                    (SELECT COUNT(*) FROM exercises e WHERE e.lesson_id = l.lesson_id) AS ex_total,
                    (SELECT COUNT(DISTINCT s.exercise_id)
                       FROM exercise_submissions s
                       JOIN exercises e2 ON e2.exercise_id = s.exercise_id
                      WHERE e2.lesson_id = l.lesson_id AND s.user_id = ? AND s.is_passed = 1) AS ex_passed,
                    (SELECT COUNT(*) FROM lesson_quizzes q
                      WHERE q.lesson_id = l.lesson_id AND q.quiz_type = 'post') AS has_post_quiz,
                    (SELECT MAX(a.score) FROM lesson_quiz_attempts a
                      WHERE a.user_id = ? AND a.lesson_id = l.lesson_id AND a.quiz_type = 'post') AS post_score,
                    (SELECT MAX(a.total_questions) FROM lesson_quiz_attempts a
                      WHERE a.user_id = ? AND a.lesson_id = l.lesson_id AND a.quiz_type = 'post') AS post_total
               FROM lessons l`,
            [userId, userId, userId]
        ),
        // Owning every piece of at least one cosmetic set.
        db.execute(
            `SELECT i.set_key,
                    COUNT(*) AS total,
                    COUNT(inv.item_id) AS owned
               FROM shop_items i
               LEFT JOIN user_inventory inv ON inv.item_id = i.item_id AND inv.user_id = ?
              WHERE i.set_key IS NOT NULL AND i.is_active = 1
              GROUP BY i.set_key`,
            [userId]
        ),
        db.execute('SELECT level, xp FROM users WHERE user_id = ? LIMIT 1', [userId]),
        db.execute('SELECT matches_played, wins FROM arcade_player_stats WHERE user_name = ? LIMIT 1', [username]),
        one(`SELECT COUNT(DISTINCT exercise_id) AS n FROM exercise_submissions WHERE user_id = ? AND is_passed = 1`, [userId]),
        one(`SELECT COUNT(*) AS n FROM lesson_quiz_attempts
              WHERE user_id = ? AND quiz_type = 'post' AND total_questions > 0 AND score >= total_questions`, [userId]),
        one(`SELECT COUNT(*) AS n FROM mini_game_user_exercise_progress WHERE user_id = ? AND is_completed = 1`, [userId]),
        one(`SELECT COUNT(*) AS n FROM arcade_round_history
              WHERE user_name = ? AND total_count > 0 AND pass_count >= total_count`, [username]),
        computeUserStreak(db, userId),
        one('SELECT COUNT(*) AS n FROM user_inventory WHERE user_id = ?', [userId]),
    ]);

    let lessonsCompleted = 0;
    for (const r of lessonRows) {
        const progress = evaluateLesson({
            post: Number(r.post_total || 0) > 0
                ? { score: r.post_score, total_questions: r.post_total }
                : null,
            hasPostQuiz: Number(r.has_post_quiz || 0) > 0,
            exercisesTotal: Number(r.ex_total || 0),
            exercisesPassed: Number(r.ex_passed || 0),
        });
        if (progress.completed) lessonsCompleted += 1;
    }
    const setsCompleted = setRows.filter(r => Number(r.owned) >= Number(r.total) && Number(r.total) > 0).length;

    return {
        lessons_completed: lessonsCompleted,
        exercises_passed: exercisesPassed,
        quizzes_perfect: quizzesPerfect,
        mini_games_completed: miniGamesCompleted,
        arcade_matches: Number(statRow?.[0]?.matches_played || 0),
        arcade_wins: Number(statRow?.[0]?.wins || 0),
        arcade_perfect_rounds: arcadePerfectRounds,
        level: Number(userRow?.[0]?.level || 0),
        xp_total: Number(userRow?.[0]?.xp || 0),
        streak_days: streakDays,
        cosmetics_owned: cosmeticsOwned,
        sets_completed: setsCompleted,
    };
}

async function evaluateAchievements(userId, username = null) {
    try {
        const uid = Number(userId);
        if (!uid) return [];

        let name = username;
        if (!name) {
            const [rows] = await db.execute('SELECT username FROM users WHERE user_id = ? LIMIT 1', [uid]);
            name = rows?.[0]?.username;
            if (!name) return [];
        }

        const [defs] = await db.execute(
            `SELECT a.achievement_id, a.code, a.name, a.metric, a.threshold, a.reward_money, a.reward_item_id
               FROM achievements a
              WHERE a.is_active = 1 AND a.metric IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM user_achievements ua
                                 WHERE ua.user_id = ? AND ua.achievement_id = a.achievement_id)
              -- Lowest goal first, so a player who crosses several levels at once
              -- unlocks (and is told about) level 20 before level 50.
              ORDER BY a.metric, a.threshold, a.achievement_id`,
            [uid]
        );
        if (defs.length === 0) return [];

        const metrics = await computeAchievementMetrics(uid, name);
        const unlocked = [];

        for (const def of defs) {
            const value = Number(metrics[def.metric]);
            if (!Number.isFinite(value) || value < Number(def.threshold)) continue;

            // Two events finishing at once must not double-award, so the insert
            // itself is the guard rather than the SELECT above.
            const [ins] = await db.execute(
                `INSERT INTO user_achievements (user_id, achievement_id, unlocked_at)
                 SELECT ?, ?, CURRENT_TIMESTAMP
                  WHERE NOT EXISTS (SELECT 1 FROM user_achievements
                                     WHERE user_id = ? AND achievement_id = ?)`,
                [uid, def.achievement_id, uid, def.achievement_id]
            );
            if (!ins || ins.affectedRows === 0) continue;

            const reward = Math.round(Number(def.reward_money || 0));
            if (reward > 0) {
                await applyXpRewardToUser(db, uid, 0, reward);
            }
            // A non-coin reward: the exclusive picture drops into the same
            // inventory a shop purchase would, so it shows up in the player's
            // avatar options and can be worn like any owned picture (item 9).
            // Level 50 and 100 hand out a frame and a picture; the second sits in
            // achievement_reward_items (migrate-level-rewards.js, item 12).
            const [extraItems] = await db.execute(
                'SELECT item_id FROM achievement_reward_items WHERE achievement_id = ?', [def.achievement_id]);
            const rewardItemIds = [def.reward_item_id, ...extraItems.map((r) => r.item_id)].filter(Boolean);
            for (const itemId of rewardItemIds) {
                await db.execute(
                    `INSERT INTO user_inventory (user_id, item_id)
                     SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM user_inventory WHERE user_id = ? AND item_id = ?)`,
                    [uid, itemId, uid, itemId]
                );
            }
            unlocked.push({ achievement_id: def.achievement_id, code: def.code, name: def.name, reward, reward_item_id: def.reward_item_id || null });
            console.log(`🏆 ${name} unlocked "${def.name}" (+${reward} coins${def.reward_item_id ? ' + รูปพิเศษ' : ''})`);
        }

        return unlocked;
    } catch (err) {
        console.error(`⚠️ achievement check failed for user ${userId} (the action itself still succeeded):`, describeError(err));
        return [];
    }
}

// A Hard Challenge is written from an empty editor. Banked problems carry the
// starter code their own mode uses - for most of them a nearly finished
// program - so a Challenge drawn from the bank opened with code to fix, the
// same as a Debug Lab (2026-11-30). Every Challenge, new or already stored,
// starts from this instead.
const CHALLENGE_STARTER = {
    th: '# เขียนโค้ดของคุณตั้งแต่บรรทัดแรกที่นี่\n',
    en: '# Write your code from scratch here\n',
};
const challengeStarter = (lang) => CHALLENGE_STARTER[lang === 'en' ? 'en' : 'th'];

const getLearningModeConfig = (mode = 'exercise') => {
    const normalizedMode = String(mode || 'exercise').trim().toLowerCase();
    if (normalizedMode === 'challenge') {
        return {
            mode: 'challenge',
            sectionLabel: 'Hard Challenge',
            subtitle: 'Challenge',
            accent: 'rose',
            rewardXpRange: [220, 420],
            // Coins x3 on 2026-11-17 with the shop price rise (fix list item 8).
            rewardCoinsRange: [180, 360],
        };
    }
    return {
        mode: 'exercise',
        sectionLabel: 'Exercise',
        subtitle: 'Debug Lab',
        accent: 'blue',
        rewardXpRange: [90, 180],
        rewardCoinsRange: [60, 180],
    };
};

// The built-in tasks' instructions in English. The titles, example, starter
// code and tests below are already English and are the same in both languages:
// only the prose around the code changes.
const FALLBACK_INSTRUCTIONS_EN = {
    challengeHigh: [
        'Read the sales figures for 3 months from the user and calculate the average.',
        'Check whether the latest month is higher than the average.',
        'Print the result as Average is [value] and Trend is Rising/Falling.',
    ],
    challengeLow: [
        'Write a program that reads a product price from the user and calculates the total price including 7% VAT.',
        'Print the result as Total price with VAT is [value].',
    ],
    exerciseHigh: [
        'Fix the code so it reads the price and the discount percent from the user.',
        'Calculate the final price after the discount correctly.',
        'Print the result as Final price is [value].',
    ],
    exerciseLow: [
        'Fix the code so it reads a salary from the user and calculates 7% VAT.',
        'Make sure the result is printed as Tax is [value].',
    ],
};

const buildFallbackLearningTask = (mode = 'exercise', level = 1, lang = 'th') => {
    const task = buildThaiFallbackLearningTask(mode, level);
    if (lang !== 'en') return task;
    const high = Number(level || 1) >= (getLearningModeConfig(mode).mode === 'challenge' ? 4 : 3);
    const key = `${getLearningModeConfig(mode).mode}${high ? 'High' : 'Low'}`;
    return { ...task, instructions: FALLBACK_INSTRUCTIONS_EN[key] };
};

const buildThaiFallbackLearningTask = (mode = 'exercise', level = 1) => {
    const config = getLearningModeConfig(mode);
    const numericLevel = Number(level || 1);

    if (config.mode === 'challenge') {
        return {
            title: numericLevel >= 4 ? 'Analyze Monthly Sales Trend' : 'Calculate VAT',
            sectionLabel: config.sectionLabel,
            subtitle: config.subtitle,
            accent: config.accent,
            instructions: numericLevel >= 4
                ? [
                    'รับตัวเลขยอดขาย 3 เดือนจากผู้ใช้ แล้วคำนวณค่าเฉลี่ยของยอดขาย',
                    'ตรวจสอบว่าเดือนล่าสุดสูงกว่าค่าเฉลี่ยหรือไม่',
                    'แสดงผลในรูปแบบ Average is [value] และ Trend is Rising/Falling',
                ]
                : [
                    'เขียนโปรแกรมรับค่าราคาสินค้าจากผู้ใช้ แล้วคำนวณราคารวมภาษีมูลค่าเพิ่ม 7%',
                    'แสดงผลในรูปแบบ Total price with VAT is [value]',
                ],
            example: numericLevel >= 4
                ? { input: '100\n120\n150', output: 'Average is 123.33\nTrend is Rising' }
                : { input: '100', output: 'Total price with VAT is 107.0' },
            starterCode: numericLevel >= 4
                ? '# Write your code from scratch here!\n# Challenge: Analyze Monthly Sales Trend'
                : '# Write your code from scratch here!\n# Challenge: Calculate VAT',
            testCases: numericLevel >= 4
                ? [
                    { input: '100\n120\n150', expected: 'Average is 123.33\nTrend is Rising' },
                    { input: '90\n90\n80', expected: 'Average is 86.67\nTrend is Falling' },
                    { input: '50\n60\n60', expected: 'Average is 56.67\nTrend is Rising' },
                  ]
                : [
                    { input: '100', expected: 'Total price with VAT is 107.0' },
                    { input: '500', expected: 'Total price with VAT is 535.0' },
                    { input: '1500', expected: 'Total price with VAT is 1605.0' },
                  ],
            rewardXp: numericLevel >= 4 ? 320 : 240,
            rewardCoins: numericLevel >= 4 ? 285 : 210,
        };
    }

    return {
        title: numericLevel >= 3 ? 'Fix the Discount Checker' : 'Fix the Tax Calculator',
        sectionLabel: config.sectionLabel,
        subtitle: config.subtitle,
        accent: config.accent,
        instructions: numericLevel >= 3
            ? [
                'แก้ไขโค้ดให้รับราคาสินค้าและเปอร์เซ็นต์ส่วนลดจากผู้ใช้',
                'คำนวณราคาสุทธิหลังหักส่วนลดให้ถูกต้อง',
                'แสดงผลในรูปแบบ Final price is [value]',
            ]
            : [
                'แก้ไขโค้ดให้รับค่าเงินเดือนจากผู้ใช้ แล้วคำนวณภาษีมูลค่าเพิ่ม 7%',
                'ตรวจสอบให้ผลลัพธ์แสดงในรูปแบบ Tax is [value]',
            ],
        example: numericLevel >= 3
            ? { input: '1000\n10', output: 'Final price is 900.0' }
            : { input: '10000', output: 'Tax is 700.0' },
        starterCode: numericLevel >= 3
            ? 'price = float(input("Enter price: "))\ndiscount = float(input("Enter discount percent: "))\nfinal_price = price * (discount / 100)\nprint(f"Final price is {final_price}")'
            : 'salary = int(input("Enter salary: "))\ntax = salary * 7\nprint(f"Tax is {tax}")',
        testCases: numericLevel >= 3
            ? [
                { input: '1000\n10', expected: 'Final price is 900.0' },
                { input: '850\n20', expected: 'Final price is 680.0' },
                { input: '500\n5', expected: 'Final price is 475.0' },
              ]
            : [
                { input: '10000', expected: 'Tax is 700.0' },
                { input: '500', expected: 'Tax is 35.0' },
                { input: '150000', expected: 'Tax is 10500.0' },
              ],
        rewardXp: numericLevel >= 3 ? 150 : 110,
        rewardCoins: numericLevel >= 3 ? 135 : 75,
    };
};

const normalizeGeneratedLearningTask = (task, mode = 'exercise', level = 1, lang = 'th') => {
    const config = getLearningModeConfig(mode);
    const fallback = buildFallbackLearningTask(mode, level, lang);
    const instructions = Array.isArray(task?.instructions) ? task.instructions.filter(Boolean) : fallback.instructions;
    const tests = Array.isArray(task?.testCases) ? task.testCases.filter((test) => test?.expected != null) : fallback.testCases;
    const example = task?.example && typeof task.example === 'object' ? task.example : fallback.example;

    const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value || min)));

    return {
        title: String(task?.title || fallback.title).trim(),
        sectionLabel: config.sectionLabel,
        subtitle: config.subtitle,
        accent: config.accent,
        instructions: instructions.length > 0 ? instructions.slice(0, 4).map((item) => String(item).trim()) : fallback.instructions,
        example: {
            input: String(example?.input ?? fallback.example.input),
            output: String(example?.output ?? fallback.example.output),
        },
        starterCode: String(task?.starterCode || fallback.starterCode),
        testCases: (tests.length > 0 ? tests : fallback.testCases).slice(0, 5).map((test) => ({
            input: String(test.input ?? ''),
            expected: String(test.expected ?? ''),
        })),
        rewardXp: clamp(task?.rewardXp, config.rewardXpRange[0], config.rewardXpRange[1]),
        rewardCoins: clamp(task?.rewardCoins, config.rewardCoinsRange[0], config.rewardCoinsRange[1]),
    };
};

// A small local model writes plausible-looking problems with wrong expected
// output often enough that nothing it writes may reach a learner unchecked. The
// model sends its own solution with the problem, and each test's expected output
// is what that solution prints for the test's input, run through the real
// grader - not the value the model wrote down, which disagreed with its own
// solution in 8 of 10 generated problems (docs/llm-benchmark, 2026-10-27). The
// problem is only kept when the solution runs cleanly and prints something for
// every input. Any missing field rejects
// the whole problem rather than patching it with pieces of the built-in one,
// which used to pair a generated title with unrelated built-in test cases. The
// solution is dropped after checking: it is never stored with the task or sent
// to the browser.
// The one shape a practice task's tests are graded in, both when a generated
// task is checked here and when a learner submits (/api/learning/ai-task/submit).
const learningTaskProblem = (testCases) => ({ test_kind: 'stdio', test_cases: testCases, is_auto_gradable: 1 });

const verifyGeneratedLearningTask = async (task) => {
    const nonEmpty = (value) => typeof value === 'string' && value.trim() !== '';
    const instructions = Array.isArray(task?.instructions) ? task.instructions.filter(nonEmpty) : [];
    const inputs = Array.isArray(task?.testCases)
        ? task.testCases.filter((test) => test && typeof test === 'object').map((test) => String(test.input ?? ''))
        : [];
    if (!nonEmpty(task?.title) || instructions.length === 0 || typeof task?.starterCode !== 'string' || !nonEmpty(task?.solutionCode)) {
        throw new Error('generated task is missing its title, instructions, starter code or solution');
    }
    if (inputs.length < 3) {
        throw new Error(`generated task has ${inputs.length} usable test cases, expected at least 3`);
    }
    // The page shows at most five; running the same five that get stored.
    const keptInputs = inputs.slice(0, 5);

    // Graded against an empty expectation, so each result's `actual` is the
    // solution's own output with any input() prompt already removed - exactly
    // what a learner's answer will be compared with.
    const run = await gradeSubmission({
        problem: learningTaskProblem(keptInputs.map((input) => ({ input, expected: '' }))),
        code: task.solutionCode,
    });
    const broken = (run.results || []).find((result) => result.error || !String(result.actual ?? '').trim());
    if (run.error || broken || (run.results || []).length !== keptInputs.length) {
        throw new Error(`generated solution does not run cleanly on its own inputs (${broken?.error ? String(broken.error).split('\n').pop() : 'no output'})`);
    }
    const keptCases = keptInputs.map((input, i) => ({ input, expected: normalizeOutput(run.results[i].actual) }));
    // Different inputs, one output: the solution ignores its input, so the
    // tests check nothing (2 of 13 otherwise-passing problems, 2026-10-27).
    if (new Set(keptInputs).size > 1 && new Set(keptCases.map((test) => test.expected)).size === 1) {
        throw new Error('generated solution prints the same output for every input');
    }

    // The example shown on the page must be one the solution was checked
    // against; anything else the model wrote there is replaced by the first test.
    const proposed = task.example && typeof task.example === 'object' ? task.example : {};
    const matchesATest = keptCases.some((test) => test.input === String(proposed.input ?? '') && test.expected === String(proposed.output ?? ''));
    const example = matchesATest
        ? { input: String(proposed.input), output: String(proposed.output) }
        : { input: keptCases[0].input, output: keptCases[0].expected };
    return { ...task, solutionCode: undefined, instructions, testCases: keptCases, example };
};

// Only a Hard Challenge is ever asked of the model. A Debug Lab needs a bug that
// changes the output, and the model's "bugs" did not in 14 of 15 generated Debug
// Labs (docs/llm-benchmark, 2026-10-27): the learner waited 20-45 s for a
// problem that was then thrown away. A Debug Lab comes from the bank, or is the
// built-in one when the bank has nothing left.
const generateLearningTaskWithAI = async ({ mode = 'exercise', level = 1, lang = 'th' }) => {
    const config = getLearningModeConfig(mode);
    if (config.mode !== 'challenge') return normalizeGeneratedLearningTask({}, mode, level, lang);
    const descriptiveLevel = normalizePlayerLevel(level);
    // Only the words around the code follow the learner's language. The starter
    // code, the solution and every test's input and expected output are code and
    // are never translated.
    const languageRule = lang === 'en'
        ? 'Write the title and instructions in English.'
        : 'Write the title and instructions in Thai.';
    const prompt = `
You are a game designer for a Python learning platform.
Create ONE challenge task for a ${descriptiveLevel} learner.

Return ONLY valid JSON with this exact structure:
{
  "title": "short challenge title",
  "instructions": ["step 1", "step 2"],
  "example": { "input": "sample input", "output": "sample output" },
  "starterCode": "# only comments or a very small scaffold, do not solve it",
  "solutionCode": "a complete correct solution that reads stdin and prints exactly the expected output",
  "testCases": [
    { "input": "sample input", "expected": "exact expected output" }
  ],
  "rewardXp": 250,
  "rewardCoins": 210
}

Rules:
- ${languageRule} Keep code, test inputs and expected outputs exactly as the program prints them.
- The task must be solvable in one Python file.
- Use beginner/intermediate/advanced Python topics based on level.
- Generate 3 or 4 test cases.
- The expected outputs must be exact strings, exactly what solutionCode prints for that input.
- Do not include markdown fences.
- Do not use external libraries.
`;

    try {
        const rawText = await callAiChat({
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.8,
            maxTokens: 2200,
            json: true,
        });

        const jsonBlock = extractFirstJsonBlock(rawText);
        const parsed = safeJsonParse(jsonBlock, null);
        if (!parsed) {
            throw new Error('AI task response is not valid JSON');
        }

        return normalizeGeneratedLearningTask(await verifyGeneratedLearningTask(parsed), mode, level, lang);
    } catch (error) {
        // Never fatal: a built-in task is a far better outcome for the learner
        // than an error screen, so the endpoint keeps working while the model is down.
        console.error(`⚠️ AI learning task generation failed for ${mode}, serving the built-in task instead:`, error.message);
        return normalizeGeneratedLearningTask({}, mode, level, lang);
    }
};

// Draw a real problem out of the shared bank for the Challenge / Debug Lab
// pages, in the same shape generateLearningTaskWithAI() returns.
//
// Those two pages used to ask the model for a brand new problem every time.
// That has two costs a learner pays directly: a generated problem has never
// been run by anyone, so it can be unsolvable or its expected output can be
// wrong; and it burns chatbot tokens on every page load. The bank's 94
// auto-gradable lesson problems have all been verified against their own
// reference solutions by `npm run test:tasks`, so a problem drawn from here is
// known to be solvable.
//
// Restricted to `stdio` problems on purpose: this task record has no column
// saying how to run its test cases, and the submit endpoint grades everything
// as stdin/stdout. A `function` problem drawn in here would mark correct
// answers wrong.
//
// Returns null when the bank has nothing to offer, and the caller falls back to
// the model.
const DEBUG_LAB_INSTRUCTION = {
    th: 'โค้ดด้านล่างมีบั๊ก 1 จุด: รันได้แต่ผลลัพธ์ผิด หาจุดที่ผิดแล้วแก้ให้ได้ผลลัพธ์ตามตัวอย่าง',
    en: 'The code below has 1 bug: it runs but prints the wrong output. Find it and fix it so the output matches the example.',
};
const { plantBug } = require('./debugLab');
const { isCodeRequest, buggyCodeReply } = require('./lumiCodeRequest');

// A bank problem's title and instruction lines in one language. The bank carries
// both languages on every problem; a problem with no text in the asked language
// shows the other one rather than a blank. The description is one block of prose
// that the page renders as a numbered list; splitting on line breaks keeps the
// author's own paragraphing instead of inventing steps that were never written.
const wordBankProblem = (row, lang, withBugLine) => {
    const wanted = lang === 'en'
        ? { title: row.title_en || row.title_th, desc: row.desc_en || row.desc_th }
        : { title: row.title_th || row.title_en, desc: row.desc_th || row.desc_en };
    const lines = String(wanted.desc || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    return {
        title: wanted.title,
        instructions: [
            ...(withBugLine ? [DEBUG_LAB_INSTRUCTION[lang === 'en' ? 'en' : 'th']] : []),
            ...(lines.length ? lines : [String(wanted.desc || '').trim()]),
        ],
    };
};

// The same task in the other language. Switching language must not work as a
// free reroll, so the twin of a bank-drawn task is the SAME problem: same
// starter code (and planted bug), tests, example and rewards, with only the
// words taken in the request language. A model-generated or built-in task has no
// problem_id to re-word, so it gets a fresh draw instead - and the caller copies
// the existing task's rewards onto it, so it cannot be picked for more.
const twinOfActiveTask = async (existing, lang) => {
    if (!existing?.problem_id) return null;
    const [rows] = await db.execute(
        'SELECT title_th, title_en, desc_th, desc_en FROM problems WHERE problem_id = ?',
        [existing.problem_id]
    );
    if (!rows[0]) return null;
    const payload = typeof existing.ai_payload === 'object' && existing.ai_payload
        ? existing.ai_payload
        : (safeJsonParse(existing.ai_payload, {}) || {});
    const worded = wordBankProblem(rows[0], lang, Boolean(payload.plantedBug));
    return {
        problemId: Number(existing.problem_id),
        title: worded.title,
        sectionLabel: existing.section_label,
        subtitle: existing.subtitle,
        accent: existing.accent,
        instructions: worded.instructions,
        example: { input: existing.example_input || '', output: existing.example_output || '' },
        starterCode: existing.starter_code || '',
        testCases: safeJsonParse(existing.test_cases_json, []),
        ...(payload.plantedBug ? { plantedBug: payload.plantedBug } : {}),
        rewardXp: Number(existing.reward_xp || 0),
        rewardCoins: Number(existing.reward_coins || 0),
    };
};

const drawLearningTaskFromBank = async ({ userId, mode, level, lang = 'th' }) => {
    const config = getLearningModeConfig(mode);
    // Later chapters unlock as the learner levels up, so a beginner is not
    // handed a problem about decorators on their first visit. The gate is
    // dropped entirely if it leaves nothing to draw.
    const lessonCeiling = Math.max(3, Math.min(24, Number(level || 1) * 3));

    // Debug Lab hands out a problem's solution with one bug planted in it
    // (debugLab.js). Only some problems have a bug that changes their answer,
    // so it draws several and uses the first that does.
    const isDebugLab = config.mode === 'exercise';
    // In English, problems that have English text come first (random within each
    // group), so English mode is not handed a Thai title while an English one
    // exists. With none in the pool, the Thai fallback in wordBankProblem stays.
    const select = async (useGate) => {
        const [rows] = await db.query(
            `SELECT m.problem_id, m.xp_reward, m.coin_reward, m.lesson_id,
                    p.title_th, p.desc_th, p.title_en, p.desc_en, p.starter_code, p.test_cases, p.solution_code
               FROM problem_modes m
               JOIN problems p ON p.problem_id = m.problem_id
              WHERE m.mode = 'lesson'
                AND COALESCE(m.is_active, 1) = 1
                AND p.is_auto_gradable = 1
                AND p.test_kind = 'stdio'
                AND jsonb_array_length(p.test_cases) > 0
                ${useGate ? 'AND m.lesson_id <= ?' : ''}
                AND p.problem_id NOT IN (
                    SELECT problem_id FROM learning_ai_tasks
                     WHERE user_id = ? AND problem_id IS NOT NULL
                     ORDER BY updated_at DESC LIMIT 8
                )
              ORDER BY ${lang === 'en' ? "(NULLIF(TRIM(p.title_en), '') IS NULL), " : ''}random()
              LIMIT ${isDebugLab ? 12 : 1}`,
            useGate ? [lessonCeiling, userId] : [userId]
        );
        return rows || [];
    };

    let candidates = await select(true);
    if (candidates.length === 0) candidates = await select(false);
    if (candidates.length === 0) return null;

    const casesOf = (candidate) => {
        const parsed = Array.isArray(candidate.test_cases) ? candidate.test_cases : safeJsonParse(candidate.test_cases, []);
        return Array.isArray(parsed) ? parsed : [];
    };

    let row = candidates[0];
    let bug = null;
    if (isDebugLab) {
        for (const candidate of candidates) {
            if (!String(candidate.solution_code || '').trim() || casesOf(candidate).length === 0) continue;
            bug = await plantBug({ solution: candidate.solution_code, testCases: casesOf(candidate) });
            if (bug) { row = candidate; break; }
        }
        // None of the drawn problems takes a bug: an ordinary exercise is
        // still better than an error or a wait for the model.
        if (!bug) console.warn('⚠️ Debug Lab: no planted bug for the drawn problems, serving a plain exercise');
    }

    const cases = casesOf(row);
    if (cases.length === 0) return null;

    const worded = wordBankProblem(row, lang, Boolean(bug));

    const [xpMin] = config.rewardXpRange;
    const [coinMin] = config.rewardCoinsRange;

    return {
        problemId: Number(row.problem_id),
        title: worded.title,
        sectionLabel: config.sectionLabel,
        subtitle: config.subtitle,
        accent: config.accent,
        instructions: worded.instructions,
        example: {
            input: String(cases[0]?.input ?? ''),
            output: String(cases[0]?.expected ?? ''),
        },
        starterCode: bug
            ? bug.code
            : config.mode === 'challenge' ? challengeStarter(lang) : (row.starter_code || ''),
        testCases: cases,
        // Server-side only (ai_payload); never sent to the page.
        ...(bug ? { plantedBug: bug.kind } : {}),
        // The bank's own reward for the problem, so the same problem is worth
        // the same wherever it is met. Floored at the mode's minimum, since a
        // Hard Challenge paying a first-chapter lesson's six coins would read
        // as broken.
        rewardXp: Math.max(Number(row.xp_reward || 0), xpMin),
        rewardCoins: Math.max(Number(row.coin_reward || 0), coinMin),
    };
};

const serializeLearningTask = (row) => {
    const instructions = safeJsonParse(row.instructions_json, []);
    return {
        taskId: row.task_id,
        // Both languages' tasks for one problem share this id; the page uses
        // it to keep the learner's work across a language switch.
        problemId: row.problem_id == null ? null : Number(row.problem_id),
        userId: row.user_id,
        mode: row.mode,
        title: row.title,
        sectionLabel: row.section_label,
        subtitle: row.subtitle,
        accent: row.accent,
        instructions: Array.isArray(instructions) ? instructions : [],
        example: {
            input: row.example_input || '',
            output: row.example_output || '',
        },
        starterCode: getLearningModeConfig(row.mode).mode === 'challenge'
            ? challengeStarter(row.lang)
            : (row.starter_code || ''),
        rewardXp: Number(row.reward_xp || 0),
        rewardCoins: Number(row.reward_coins || 0),
        rerollsUsed: Number(row.rerolls_used || 0),
        maxRerolls: Number(row.max_rerolls || 3),
        rerollsRemaining: Math.max(0, Number(row.max_rerolls || 3) - Number(row.rerolls_used || 0)),
        status: row.status,
        completedAt: row.completed_at,
    };
};

const createLearningTaskRecord = async (executor, { userId, mode, level, lang = 'th', rerollsUsed = 0, presetTask = null, rewardsFrom = null }) => {
    // The bank first, the model only when the bank has nothing left to give.
    // A banked problem has been run against its own reference solution; a
    // generated one has never been run by anybody.
    const generatedTask = presetTask
        || (await drawLearningTaskFromBank({ userId, mode, level, lang }))
        || await generateLearningTaskWithAI({ mode, level, lang });
    // The other-language twin of a task that could not be re-worded: same pay.
    if (!presetTask && rewardsFrom) {
        generatedTask.rewardXp = Number(rewardsFrom.xp || 0);
        generatedTask.rewardCoins = Number(rewardsFrom.coins || 0);
    }
    const config = getLearningModeConfig(mode);
    const [insertResult] = await executor.execute(
        `INSERT INTO learning_ai_tasks
        (user_id, mode, title, section_label, subtitle, accent, instructions_json, example_input, example_output, starter_code, test_cases_json, reward_xp, reward_coins, rerolls_used, max_rerolls, status, ai_payload, problem_id, lang)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, 'ACTIVE', ?, ?, ?) RETURNING task_id`,
        [
            userId,
            config.mode,
            generatedTask.title,
            generatedTask.sectionLabel,
            generatedTask.subtitle,
            generatedTask.accent,
            JSON.stringify(generatedTask.instructions),
            generatedTask.example.input,
            generatedTask.example.output,
            generatedTask.starterCode,
            JSON.stringify(generatedTask.testCases),
            generatedTask.rewardXp,
            generatedTask.rewardCoins,
            rerollsUsed,
            JSON.stringify(generatedTask),
            generatedTask.problemId ?? null,
            lang,
        ]
    );

    // db.js only hands back real row arrays for SELECT; every other statement -
    // RETURNING clause or not - collapses to a { rowCount, affectedRows, insertId }
    // summary. Reading that as `insertResult[0].task_id` therefore threw
    // "Cannot read properties of undefined (reading 'task_id')" on EVERY new task,
    // with or without a working AI, which is what made this endpoint 500.
    const insertId = insertResult?.insertId || insertResult?.[0]?.task_id;
    if (!insertId) {
        throw new Error('learning_ai_tasks insert returned no task_id');
    }
    const [rows] = await executor.execute('SELECT * FROM learning_ai_tasks WHERE task_id = ?', [insertId]);
    if (!rows || rows.length === 0) {
        throw new Error(`learning_ai_tasks row ${insertId} vanished right after insert`);
    }
    return serializeLearningTask(rows[0]);
};

// Endpoints Ported



// Returns the equipped cosmetics alongside the account, which is what
// ThemeContext (theme_asset_url, equipped_theme_id) and MouseEffectLayer
// (mouse_effect_data) read. Taken from Person 1's branch; the version that was
// here selected only the plain account columns, so a purchased theme or cursor
// stopped applying as soon as the page reloaded.
app.get('/api/user/profile/:userId', async (req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT u.user_id, u.username, u.email, u.role, u.level, u.xp, u.virtual_currency,
                    u.equipped_mouse_effect_id, u.equipped_theme_id, u.equipped_profile_frame_id,
                    u.avatar_url, u.avatar_source, u.tutorials_seen,
                    COALESCE(item.effects, '[]') AS mouse_effect_data,
                    theme.name AS theme_name, theme.asset_url AS theme_asset_url, theme.preview_image AS theme_preview_image,
                    frame.asset_url AS profile_asset_url, frame.preview_image AS profile_preview_image
             FROM users u
             LEFT JOIN shop_items item ON item.item_id = u.equipped_mouse_effect_id
             LEFT JOIN shop_items theme ON theme.item_id = u.equipped_theme_id
             LEFT JOIN shop_items frame ON frame.item_id = u.equipped_profile_frame_id
             WHERE u.user_id = ?
             LIMIT 1`,
            [req.params.userId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: msg(req, 'profile.userNotFound') });
        }

        const user = rows[0];
        // shop_items.effects is jsonb and arrives already decoded; the original
        // MySQL version parsed it here, which threw and left every equipped cursor
        // looking like it had no effects at all.
        user.mouse_effect_data = safeJsonParse(user.mouse_effect_data, []) || [];

        const streakDays = await computeUserStreak(db, req.params.userId);
        const progress = levels.progressFor(user.level, user.xp);

        res.json({
            ...user,
            // The header reads this; the bar below reads progression. Both are
            // the same level now (levels.currentLevel, UI review 2026-11-18).
            level: Number(user.level) >= 1 ? progress.level : Number(user.level ?? 1),
            xp: Number(user.xp || 0),
            virtual_currency: Number(user.virtual_currency || 0),
            streak_days: streakDays,
            // What the learning page's level bar draws (server/levels.js).
            progression: {
                level: progress.level,
                xpIntoLevel: progress.xp_into_level,
                xpNeededThisLevel: progress.xp_needed_this_level,
                xpProgressPercent: progress.xp_percent,
                maxLevel: progress.max_level,
                // The learning page's "promotion exam" card (bug M2): shown on
                // the last level of Beginner or Intermediate.
                promotionExamEligible: levels.isPromotionLevel(progress.level),
                promotionStage: stageForTier(levels.tierForLevel(progress.level)),
            },
            avatar: resolveAvatar(user),
            tutorials_seen: Array.isArray(user.tutorials_seen) ? user.tutorials_seen : [],
        });
    } catch (error) {
        console.error('❌ /api/user/profile error:', error.message);
        res.status(500).json({ error: msg(req, 'profile.loadUserFailed') });
    }
});

// ==========================================================================
// Everything the profile page shows, in one request: the account, how far
// through the curriculum this player is, their achievements, and their Arcade
// record. Assembled here rather than by the page firing six requests, so the
// figures on screen are all from the same moment.
// ==========================================================================
app.get('/api/profile/:userId', async (req, res) => {
    const userId = Number(req.params.userId);
    if (!userId) return res.status(400).json({ error: msg(req, 'common.userIdRequired') });

    try {
        const [userRows] = await db.execute(
            `SELECT user_id, username, email, role, level, xp, virtual_currency, created_at,
                    equipped_theme_id, equipped_profile_frame_id, equipped_mouse_effect_id,
                    avatar_url, avatar_source, uploaded_picture_url, google_picture_url
               FROM users WHERE user_id = ? LIMIT 1`,
            [userId]
        );
        if (userRows.length === 0) return res.status(404).json({ error: msg(req, 'profile.userNotFound') });
        const user = userRows[0];
        // Every query below needs only the player row, so they run at once:
        // one after another they took about 2.4s against the hosted database.
        const [
            [equippedItems],
            [ownedPics],
            [modules],
            [lessons],
            [exerciseCounts],
            [passedCounts],
            [attemptedCounts],
            [quizAttempts],
            [quizKindRows],
            [achievements],
            [showcaseRows],
            [statRows],
            [historyRows],
            streakDays,
        ] = await Promise.all([
            db.execute('SELECT item_id, name, name_en, asset_url, preview_image, effects FROM shop_items WHERE item_id IN (?, ?, ?)',
                [user.equipped_profile_frame_id || 0, user.equipped_theme_id || 0, user.equipped_mouse_effect_id || 0]),
            // Every picture this player could switch the avatar to (avatar.js).
            db.execute(`SELECT si.item_id, si.name, si.name_en, si.asset_url FROM user_inventory ui
                    JOIN shop_items si ON si.item_id = ui.item_id
                   WHERE ui.user_id = ? AND si.item_type = 'PROFILE_PICTURE' AND si.is_active = 1
                   ORDER BY si.item_id`,
                [userId]),
            db.execute('SELECT module_id, title, title_en, order_index, required_level FROM modules ORDER BY order_index, module_id'),
            // Chapter order first: order_index restarts at 1 in every chapter, so
            // sorting on it alone interleaved the chapters (1, 5, 8, 11, ...) and the
            // "currently studying" card skipped from lesson 1 to lesson 5 (bug M1).
            db.execute(`SELECT l.lesson_id, l.module_id, l.title, l.title_en, l.order_index
                   FROM lessons l LEFT JOIN modules m ON m.module_id = l.module_id
                  ORDER BY COALESCE(m.order_index, 0), l.module_id, l.order_index, l.lesson_id`),
            db.execute('SELECT lesson_id, COUNT(*) AS total FROM exercises GROUP BY lesson_id'),
            db.execute(`SELECT e.lesson_id, COUNT(DISTINCT s.exercise_id) AS passed
                   FROM exercise_submissions s
                   JOIN exercises e ON e.exercise_id = s.exercise_id
                  WHERE s.user_id = ? AND s.is_passed = 1
                  GROUP BY e.lesson_id`,
                [userId]),
            db.execute(`SELECT e.lesson_id, COUNT(DISTINCT s.exercise_id) AS attempted
                   FROM exercise_submissions s
                   JOIN exercises e ON e.exercise_id = s.exercise_id
                  WHERE s.user_id = ?
                  GROUP BY e.lesson_id`,
                [userId]),
            db.execute(`SELECT lesson_id, quiz_type, score, total_questions, updated_at, completed_at
                   FROM lesson_quiz_attempts WHERE user_id = ?`,
                [userId]),
            // Which quizzes each lesson HAS, which is a different question from which
            // ones this learner has taken: five lessons ship without a post-test.
            db.execute('SELECT lesson_id, quiz_type FROM lesson_quizzes'),
            db.execute(`SELECT a.achievement_id, a.code, a.icon, a.name, a.description, a.name_en, a.description_en,
                        a.difficulty, a.reward_money, a.metric, a.threshold, ua.unlocked_at
                   FROM achievements a
                   LEFT JOIN user_achievements ua
                          ON ua.achievement_id = a.achievement_id AND ua.user_id = ?
                  WHERE a.is_active = 1
                  ORDER BY (ua.unlocked_at IS NULL), a.achievement_id`,
                [userId]),
            db.execute(`SELECT achievement_id, display_order FROM user_profile_showcase
                  WHERE user_id = ? ORDER BY display_order, achievement_id`,
                [userId]),
            db.execute(`SELECT matches_played, wins, best_rank, total_score, total_cash_earned
                   FROM arcade_player_stats WHERE user_name = ? LIMIT 1`,
                [user.username]),
            db.execute(`SELECT room_id, room_code, room_name, difficulty, round_duration_mode,
                        COUNT(*) AS rounds_played,
                        SUM(round_score) AS match_score,
                        SUM(pass_count) AS tests_passed,
                        SUM(total_count) AS tests_total,
                        MAX(match_ended_at) AS ended_at
                   FROM arcade_round_history
                  WHERE user_name = ? AND match_ended_at IS NOT NULL
                  GROUP BY room_id, room_code, room_name, difficulty, round_duration_mode
                  ORDER BY MAX(match_ended_at) DESC
                  LIMIT 10`,
                [user.username]),
            computeUserStreak(db, userId),
        ]);

        const equipped = (id) => equippedItems.find(item => Number(item.item_id) === Number(id));
        const frameRow = equipped(user.equipped_profile_frame_id);
        const themeRow = equipped(user.equipped_theme_id);
        const mouseRow = equipped(user.equipped_mouse_effect_id);

        const avatarOptions = avatarPickerOptions({ user, ownedPictures: ownedPics });

        // --- curriculum -----------------------------------------------------
        // A lesson's progress is measured against what it actually contains: the
        // pre-quiz, the post-quiz, and however many exercises hang off it. There
        // is no per-slide tracking in the schema, so those are the honest steps.

        const exTotal = new Map(exerciseCounts.map(r => [Number(r.lesson_id), Number(r.total)]));
        const exPassed = new Map(passedCounts.map(r => [Number(r.lesson_id), Number(r.passed)]));
        const exAttempted = new Map(attemptedCounts.map(r => [Number(r.lesson_id), Number(r.attempted)]));
        const quizKinds = new Map();
        for (const row of quizKindRows) {
            const key = Number(row.lesson_id);
            if (!quizKinds.has(key)) quizKinds.set(key, new Set());
            quizKinds.get(key).add(String(row.quiz_type).toLowerCase());
        }
        const quizByLesson = new Map();
        for (const a of quizAttempts) {
            const key = Number(a.lesson_id);
            if (!quizByLesson.has(key)) quizByLesson.set(key, {});
            quizByLesson.get(key)[String(a.quiz_type).toLowerCase()] = a;
        }

        let lastTouchedAt = null;
        let lastTouchedLesson = null;

        const lessonProgress = lessons.map((lesson) => {
            const id = Number(lesson.lesson_id);
            const quizzes = quizByLesson.get(id) || {};
            const pre = quizzes.pre || null;
            const post = quizzes.post || null;
            const progress = evaluateLesson({
                pre,
                post,
                hasPreQuiz: quizKinds.get(id)?.has('pre') || false,
                hasPostQuiz: quizKinds.get(id)?.has('post') || false,
                exercisesTotal: exTotal.get(id) || 0,
                exercisesPassed: exPassed.get(id) || 0,
                exercisesAttempted: exAttempted.get(id) || 0,
            });
            const { status, percent, postPassed, exercisesTotal, exercisesPassed } = progress;

            for (const stamp of [pre?.updated_at, pre?.completed_at, post?.updated_at, post?.completed_at]) {
                if (!stamp) continue;
                const at = new Date(stamp).getTime();
                if (Number.isFinite(at) && (lastTouchedAt === null || at > lastTouchedAt)) {
                    lastTouchedAt = at;
                    lastTouchedLesson = id;
                }
            }

            return {
                lesson_id: id,
                module_id: Number(lesson.module_id),
                title: lesson.title,
                title_en: lesson.title_en || null,
                order_index: Number(lesson.order_index || 0),
                status,
                percent,
                pre_score: pre ? { score: Number(pre.score), total: Number(pre.total_questions) } : null,
                post_score: post ? { score: Number(post.score), total: Number(post.total_questions), passed: postPassed } : null,
                exercises_total: exercisesTotal,
                exercises_passed: exercisesPassed,
            };
        });

        const byModule = modules.map((m) => {
            const own = lessonProgress.filter(l => l.module_id === Number(m.module_id));
            const done = own.filter(l => l.status === 'done').length;
            return {
                module_id: Number(m.module_id),
                title: m.title,
                title_en: m.title_en || null,
                required_level: Number(m.required_level || 0),
                lessons_total: own.length,
                lessons_done: done,
                percent: own.length > 0 ? Math.round((own.reduce((sum, l) => sum + l.percent, 0) / own.length)) : 0,
            };
        });

        // "Currently studying" is the lesson last worked on that is not finished;
        // failing that, the first one not yet started. Both beat guessing.
        let current = lessonProgress.find(l => l.lesson_id === lastTouchedLesson && l.status !== 'done')
            || lessonProgress.find(l => l.status === 'in_progress')
            || lessonProgress.find(l => l.status === 'not_started')
            || null;

        const lessonsDone = lessonProgress.filter(l => l.status === 'done').length;
        const lessonsInProgress = lessonProgress.filter(l => l.status === 'in_progress').length;
        const exercisesTotalAll = [...exTotal.values()].reduce((a, b) => a + b, 0);
        const exercisesPassedAll = lessonProgress.reduce((sum, l) => sum + l.exercises_passed, 0);

        // --- achievements ---------------------------------------------------
        const showcaseOrder = new Map(showcaseRows.map(r => [Number(r.achievement_id), Number(r.display_order)]));

        const achievementItems = achievements.map(a => ({
            achievement_id: Number(a.achievement_id),
            code: a.code,
            icon: a.icon || '🏆',
            name: a.name,
            description: a.description,
            name_en: a.name_en || null,
            description_en: a.description_en || null,
            difficulty: a.difficulty,
            reward: Number(a.reward_money || 0),
            metric: a.metric,
            threshold: Number(a.threshold || 0),
            unlocked: Boolean(a.unlocked_at),
            unlocked_at: a.unlocked_at || null,
            showcased: showcaseOrder.has(Number(a.achievement_id)),
        }));

        // --- arcade ---------------------------------------------------------
        const st = statRows[0] || {};
        const matchesPlayed = Number(st.matches_played || 0);
        const wins = Number(st.wins || 0);


        const progress = levels.progressFor(user.level, user.xp);

        res.json({
            user: {
                user_id: user.user_id,
                username: user.username,
                // Only to its owner or an admin: any player could read anyone's
                // email here by counting up the ids (docs/bug-reports/
                // 2026-12-11-pentest.md, finding 3).
                ...(Number(req.player?.user_id) === userId || req.player?.role === 'admin' ? { email: user.email } : {}),
                role: user.role,
                created_at: user.created_at,
                virtual_currency: Number(user.virtual_currency || 0),
                profile_frame_url: frameRow?.asset_url || frameRow?.preview_image || null,
                profile_frame_name: frameRow?.name || null,
                profile_frame_name_en: frameRow?.name_en || null,
                theme_name: themeRow?.name || null,
                theme_name_en: themeRow?.name_en || null,
                theme_asset_url: themeRow?.asset_url || themeRow?.preview_image || null,
                mouse_effect_name: mouseRow?.name || null,
                mouse_effect_name_en: mouseRow?.name_en || null,
                mouse_effect_data: safeJsonParse(mouseRow?.effects, []) || [],
                avatar: resolveAvatar(user),
                avatar_options: avatarOptions,
            },
            progression: {
                level: progress.level,
                xp: progress.xp,
                xp_into_level: progress.xp_into_level,
                xp_needed_this_level: progress.xp_needed_this_level,
                xp_percent: progress.xp_percent,
                max_level: progress.max_level,
                skill_tier: normalizePlayerLevel(progress.level),
                streak_days: streakDays,
            },
            learning: {
                modules: byModule,
                lessons: lessonProgress,
                summary: {
                    lessons_total: lessonProgress.length,
                    lessons_done: lessonsDone,
                    lessons_in_progress: lessonsInProgress,
                    exercises_total: exercisesTotalAll,
                    exercises_passed: exercisesPassedAll,
                    percent: lessonProgress.length > 0
                        ? Math.round(lessonProgress.reduce((sum, l) => sum + l.percent, 0) / lessonProgress.length)
                        : 0,
                    current_lesson: current,
                },
            },
            achievements: {
                total: achievementItems.length,
                unlocked: achievementItems.filter(a => a.unlocked).length,
                // What this player chose to display. Empty means they have not
                // chosen; the page falls back to their most recent unlocks so a
                // profile is never blank just because nobody picked anything.
                showcase: [...showcaseOrder.keys()]
                    .map(id => achievementItems.find(a => a.achievement_id === id))
                    .filter(a => a && a.unlocked),
                max_showcase: PROFILE_SHOWCASE_MAX,
                items: achievementItems,
            },
            arcade: {
                matches_played: matchesPlayed,
                wins,
                losses: Math.max(0, matchesPlayed - wins),
                win_rate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
                best_rank: st.best_rank !== undefined && st.best_rank !== null ? Number(st.best_rank) : null,
                total_score: Number(st.total_score || 0),
                total_cash_earned: Number(st.total_cash_earned || 0),
                recent_matches: historyRows.map(r => ({
                    room_id: Number(r.room_id),
                    room_code: r.room_code,
                    room_name: r.room_name,
                    difficulty: r.difficulty,
                    round_duration_mode: r.round_duration_mode,
                    rounds_played: Number(r.rounds_played || 0),
                    match_score: Number(r.match_score || 0),
                    tests_passed: Number(r.tests_passed || 0),
                    tests_total: Number(r.tests_total || 0),
                    ended_at: r.ended_at,
                })),
            },
        });
    } catch (error) {
        console.error('❌ /api/profile error:', describeError(error));
        res.status(500).json({ error: msg(req, 'profile.loadFailed') });
    }
});

// How many achievements a player may pin to their profile. Small on purpose:
// a showcase that holds everything is the same as no showcase.
const PROFILE_SHOWCASE_MAX = 6;

// Replaces the player's chosen achievements in one go. Only unlocked ones can be
// pinned — otherwise a profile could advertise something never earned.
app.put('/api/profile/:userId/showcase', async (req, res) => {
    const userId = Number(req.params.userId);
    const ids = Array.isArray(req.body?.achievement_ids) ? req.body.achievement_ids : null;
    if (!userId || !ids) {
        return res.status(400).json({ error: msg(req, 'profile.showcaseRequired') });
    }
    // Deduplicate before counting: the same id sent twice is still one pick.
    const wanted = [...new Set(ids.map(Number).filter(Number.isFinite))];
    if (wanted.length > PROFILE_SHOWCASE_MAX) {
        return res.status(400).json({ error: msg(req, 'profile.showcaseMax', { max: PROFILE_SHOWCASE_MAX }), max: PROFILE_SHOWCASE_MAX });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        if (wanted.length > 0) {
            const placeholders = wanted.map(() => '?').join(', ');
            const [owned] = await connection.execute(
                `SELECT achievement_id FROM user_achievements
                  WHERE user_id = ? AND achievement_id IN (${placeholders})`,
                [userId, ...wanted]
            );
            if (owned.length !== wanted.length) {
                await connection.rollback();
                return res.status(400).json({ error: msg(req, 'profile.showcaseUnlockedOnly') });
            }
        }

        await connection.execute('DELETE FROM user_profile_showcase WHERE user_id = ?', [userId]);
        for (let i = 0; i < wanted.length; i += 1) {
            await connection.execute(
                'INSERT INTO user_profile_showcase (user_id, achievement_id, display_order) VALUES (?, ?, ?)',
                [userId, wanted[i], i]
            );
        }

        await connection.commit();
        res.json({ success: true, achievement_ids: wanted });
    } catch (err) {
        await connection.rollback();
        console.error('❌ PUT /api/profile/:userId/showcase error:', describeError(err));
        res.status(500).json({ error: msg(req, 'profile.showcaseSaveFailed') });
    } finally {
        connection.release();
    }
});

// Player profile-picture uploads were retired on 2026-10-16: the free host has
// no persistent disk, so the file vanished at the next restart while the
// account still pointed at it. Pictures now come from the level default,
// Google, the shop or achievements.
app.post('/api/profile/:userId/avatar', (req, res) => {
    res.status(410).json({ error: msg(req, 'profile.avatarUploadGone') });
});

// Back to the level-based default. The Google picture stays in its own column,
// so this clears the current choice without deleting what the user could switch
// back to later.
app.post('/api/profile/:userId/avatar/reset', async (req, res) => {
    const userId = Number(req.params.userId);
    if (!userId) return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    try {
        const [result] = await db.execute(
            'UPDATE users SET avatar_url = NULL, avatar_source = NULL WHERE user_id = ?',
            [userId]
        );
        if (!result.affectedRows) return res.status(404).json({ error: msg(req, 'common.userNotFound') });
        const [rows] = await db.execute('SELECT level FROM users WHERE user_id = ? LIMIT 1', [userId]);
        res.json({ avatar: resolveAvatar({ level: rows[0]?.level }) });
    } catch (err) {
        console.error('❌ POST /api/profile/:userId/avatar/reset error:', describeError(err));
        res.status(500).json({ error: msg(req, 'profile.avatarResetFailed') });
    }
});

// Pick which picture to show, out of the ones the player already has. The
// Google picture lives in its own column; a shop picture is named by its
// itemId and verified against ownership. "Back to default" is the reset route
// above, not a source here.
app.post('/api/profile/:userId/avatar/select', async (req, res) => {
    const userId = Number(req.params.userId);
    const { source, itemId } = req.body || {};
    if (!userId) return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    try {
        if (source === AVATAR_SOURCE.GOOGLE) {
            const [rows] = await db.execute('SELECT google_picture_url FROM users WHERE user_id = ? LIMIT 1', [userId]);
            const url = rows[0]?.google_picture_url;
            if (!url) return res.status(400).json({ error: msg(req, 'profile.avatarNoSource') });
            await db.execute('UPDATE users SET avatar_url = ?, avatar_source = ? WHERE user_id = ?', [url, source, userId]);
            return res.json({ avatar: resolveAvatar({ avatar_url: url, avatar_source: source }) });
        }
        if (source === AVATAR_SOURCE.SHOP) {
            const avatar = await selectShopAvatar(userId, Number(itemId));
            if (!avatar) return res.status(400).json({ error: msg(req, 'profile.avatarNotOwned') });
            return res.json({ avatar });
        }
        return res.status(400).json({ error: msg(req, 'profile.avatarBadSource') });
    } catch (err) {
        console.error('❌ POST /api/profile/:userId/avatar/select error:', describeError(err));
        res.status(500).json({ error: msg(req, 'profile.avatarSelectFailed') });
    }
});

// A player's Competitive Arena history: the challenges they submitted to, the
// score (0-100), how many test cases passed, and when. The submit flow updates
// a player's existing row for a challenge rather than inserting a second, so
// multiplayer_submissions already holds one row per user per challenge - reading
// it back per user IS the history, with no separate history table. It pairs with
// Arcade's history on the profile's two tabs (item 7).
app.get('/api/competitive/players/:userId/history', async (req, res) => {
    const userId = Number(req.params.userId);
    if (!userId) return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    try {
        const [rows] = await db.execute(
            `SELECT s.challenge_id, c.title AS challenge_title, c.difficulty,
                    s.score, s.passed_cases, s.total_cases, s.submitted_at
               FROM multiplayer_submissions s
               JOIN multiplayer_challenges c ON c.challenge_id = s.challenge_id
              WHERE s.user_id = ?
              ORDER BY s.submitted_at DESC
              LIMIT 20`,
            [userId]
        );
        res.json({
            history: rows.map(r => ({
                challenge_id: Number(r.challenge_id),
                title: r.challenge_title,
                difficulty: r.difficulty,
                score: Number(r.score || 0),
                passed_cases: Number(r.passed_cases || 0),
                total_cases: Number(r.total_cases || 0),
                submitted_at: r.submitted_at,
            })),
        });
    } catch (err) {
        console.error('❌ GET /api/competitive/players/:userId/history error:', describeError(err));
        res.status(500).json({ error: msg(req, 'competitive.historyLoadFailed') });
    }
});

app.get('/api/learning/ai-task', async (req, res) => {
    const { userId, mode = 'exercise', prewarm } = req.query;
    if (!userId) return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    const lang = requestLang(req);
    const normalizedMode = getLearningModeConfig(mode).mode;
    try {
        await schemaOnce(ensureLearningAiTaskSchema);
        const [existingRows] = await db.execute(
            `SELECT * FROM learning_ai_tasks
             WHERE user_id = ? AND mode = ? AND status = 'ACTIVE' AND lang = ?
             ORDER BY updated_at DESC
             LIMIT 1`,
            [userId, normalizedMode, lang]
        );
        if (existingRows.length > 0) {
            // A bank task is worded from its problem again on every load, so
            // English added to a problem after the task was handed out (81
            // problems on 2026-12-11) reaches it. Code, tests and pay are as saved.
            const task = serializeLearningTask(existingRows[0]);
            const reworded = await twinOfActiveTask(existingRows[0], lang);
            if (reworded) Object.assign(task, { title: reworded.title, instructions: reworded.instructions });
            return res.json({ success: true, task, source: 'existing' });
        }
        // The app asks this on every load, before the learner has opened the
        // page. Creating a task then could mean asking the model, which serves
        // one request at a time on the CPU-only host, for every visitor.
        if (prewarm) return res.json({ success: true, task: null, source: 'none' });
        const [users] = await db.execute('SELECT level FROM users WHERE user_id = ? LIMIT 1', [userId]);
        const level = Number(users[0]?.level || 1);
        // A learner holds at most one active task per mode per language, so a
        // language switch must not hand out a fresh set of rerolls: the new
        // task starts with the most the learner has already used in this mode.
        const [used] = await db.execute(
            `SELECT COALESCE(MAX(rerolls_used), 0) AS used FROM learning_ai_tasks
             WHERE user_id = ? AND mode = ? AND status = 'ACTIVE'`,
            [userId, normalizedMode]
        );
        // A task already open in the other language: this one is its twin (see
        // twinOfActiveTask) - same problem, same rewards, same rerolls spent.
        const [others] = await db.execute(
            `SELECT * FROM learning_ai_tasks
             WHERE user_id = ? AND mode = ? AND status = 'ACTIVE' AND lang <> ?
             ORDER BY updated_at DESC
             LIMIT 1`,
            [userId, normalizedMode, lang]
        );
        const other = others[0] || null;
        const task = await createLearningTaskRecord(db, {
            userId,
            mode: normalizedMode,
            level,
            lang,
            rerollsUsed: Math.max(Number(used[0]?.used || 0), Number(other?.rerolls_used || 0)),
            presetTask: other ? await twinOfActiveTask(other, lang) : null,
            rewardsFrom: other ? { xp: other.reward_xp, coins: other.reward_coins } : null,
        });
        res.json({ success: true, task, source: 'generated' });
    } catch (error) {
        console.error('❌ /api/learning/ai-task error:', describeError(error));
        res.status(500).json({ error: msg(req, 'learning.aiTaskPrepareFailed'), detail: String(error?.message || error) });
    }
});

app.post('/api/learning/ai-task/reroll', async (req, res) => {
    const { userId, mode = 'exercise' } = req.body || {};
    if (!userId) return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    const normalizedMode = getLearningModeConfig(mode).mode;
    try {
        await schemaOnce(ensureLearningAiTaskSchema);
        const [taskRows] = await db.execute(
            `SELECT *, (SELECT COALESCE(MAX(s.rerolls_used), 0) FROM learning_ai_tasks s
                         WHERE s.user_id = t.user_id AND s.mode = t.mode AND s.status = 'ACTIVE') AS rerolls_any_lang
             FROM learning_ai_tasks t
             WHERE t.user_id = ? AND t.mode = ? AND t.status = 'ACTIVE' AND t.lang = ?
             ORDER BY t.updated_at DESC
             LIMIT 1`,
            [userId, normalizedMode, requestLang(req)]
        );
        if (taskRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'learning.noTaskToReroll') });
        }
        const currentTask = taskRows[0];
        const maxRerolls = Number(currentTask.max_rerolls || 3);
        const rerollsUsed = Math.max(Number(currentTask.rerolls_used || 0), Number(currentTask.rerolls_any_lang || 0));
        if (rerollsUsed >= maxRerolls) {
            return res.status(400).json({ error: msg(req, 'learning.rerollLimit'), rerollsRemaining: 0 });
        }
        const [users] = await db.execute('SELECT level FROM users WHERE user_id = ? LIMIT 1', [userId]);
        const level = Number(users[0]?.level || 1);
        // Same order as the first draw: bank, then model. The draw skips the
        // learner's last few problems, so a reroll actually changes the
        // problem rather than handing back what they just rejected.
        const lang = requestLang(req);
        const generatedTask = (await drawLearningTaskFromBank({ userId, mode: normalizedMode, level, lang }))
            || await generateLearningTaskWithAI({ mode: normalizedMode, level, lang });
        const nextRerollCount = rerollsUsed + 1;

        await db.execute(
            `UPDATE learning_ai_tasks
             SET title = ?, section_label = ?, subtitle = ?, accent = ?, instructions_json = ?, example_input = ?, example_output = ?,
                 starter_code = ?, test_cases_json = ?, reward_xp = ?, reward_coins = ?, rerolls_used = ?, ai_payload = ?,
                 problem_id = ?, lang = ?, updated_at = CURRENT_TIMESTAMP
             WHERE task_id = ?`,
            [
                generatedTask.title,
                generatedTask.sectionLabel,
                generatedTask.subtitle,
                generatedTask.accent,
                JSON.stringify(generatedTask.instructions),
                generatedTask.example.input,
                generatedTask.example.output,
                generatedTask.starterCode,
                JSON.stringify(generatedTask.testCases),
                generatedTask.rewardXp,
                generatedTask.rewardCoins,
                nextRerollCount,
                JSON.stringify(generatedTask),
                generatedTask.problemId ?? null,
                lang,
                currentTask.task_id,
            ]
        );
        // The task in the other language is now a different problem. Dropping it
        // means switching back builds a new twin of THIS task (with the rerolls
        // spent so far) instead of offering the one just rerolled away.
        await db.execute(
            `DELETE FROM learning_ai_tasks
             WHERE user_id = ? AND mode = ? AND status = 'ACTIVE' AND task_id <> ?`,
            [userId, normalizedMode, currentTask.task_id]
        );
        const [updatedRows] = await db.execute('SELECT * FROM learning_ai_tasks WHERE task_id = ?', [currentTask.task_id]);
        res.json({ success: true, task: serializeLearningTask(updatedRows[0]) });
    } catch (error) {
        console.error('❌ /api/learning/ai-task/reroll error:', describeError(error));
        res.status(500).json({ error: msg(req, 'learning.rerollFailed'), detail: String(error?.message || error) });
    }
});

// Reads the learner's active task and grades `code` against it on the server:
// the stored test cases, plus the "printed the answer instead of computing it"
// check (problemGrader.js) whenever the task has a reference solution. Used by
// both "ตรวจคำตอบ" (/check) and "ส่งคำตอบ" (/submit), so the two can never
// disagree. The page used to check in the browser, where print("[1, 2, 3, 4]")
// passed and lit up "ส่งคำตอบ" for a submission the server then refused
// (2026-11-30). Returns { error: [status, body] } or { task, verdict, failure }.
const gradeLearningTask = async (req, { userId, taskId, mode, code }) => {
    if (!userId || !taskId) return { error: [400, { error: msg(req, 'learning.needUserAndTask') }] };
    // `passed` used to come from the request body, so posting {passed:true}
    // collected the reward without writing any code. The submitted code is
    // graded below instead, against the task's own stored test cases.
    if (!String(code || '').trim()) return { error: [400, { error: msg(req, 'learning.needCode') }] };

    const normalizedMode = getLearningModeConfig(mode).mode;

    // Read and grade BEFORE opening a transaction. Grading spawns Python once
    // per test case, serially, each with its own timeout, so doing it inside a
    // transaction pinned a pooled connection for the whole run - ten slow
    // submissions were enough to starve every other request on the site.
    await schemaOnce(ensureLearningAiTaskSchema);
    const [preTaskRows] = await db.execute(
        `SELECT * FROM learning_ai_tasks
         WHERE task_id = ? AND user_id = ? AND mode = ? AND status = 'ACTIVE'
         LIMIT 1`,
        [taskId, userId, normalizedMode]
    );
    if (preTaskRows.length === 0) return { error: [404, { error: msg(req, 'learning.noActiveTask') }] };

    // A task drawn from the bank keeps its problem_id; with that problem's
    // reference solution the grader can tell computing the answer from
    // printing it (problemGrader.js). A generated task keeps its own
    // solution in ai_payload, which serves the same check.
    let solutionCode = '';
    if (preTaskRows[0].problem_id) {
        const [solutionRows] = await db.execute(
            'SELECT solution_code FROM problems WHERE problem_id = ?',
            [preTaskRows[0].problem_id]
        );
        solutionCode = solutionRows[0]?.solution_code || '';
    }
    if (!String(solutionCode).trim()) {
        solutionCode = String(safeJsonParse(preTaskRows[0].ai_payload, {})?.solutionCode || '');
    }
    const verdict = await judgeLearnerSubmission({
        problem: {
            ...learningTaskProblem(safeJsonParse(preTaskRows[0].test_cases_json, [])),
            solution_code: solutionCode,
        },
        code,
        lang: requestLang(req),
    });
    const failure = verdict.accepted ? null : {
        error: msg(req, 'exercise.notAllPassed'),
        detail: msg(req, 'exercise.passedOf', { passed: verdict.passedCount ?? 0, total: verdict.totalCount ?? 0 }),
        passed: verdict.passedCount ?? 0,
        total: verdict.totalCount ?? 0,
        ...publicFailureFeedback(verdict, requestLang(req)),
    };
    return { task: preTaskRows[0], verdict, failure, normalizedMode };
};

// "ตรวจคำตอบ": grade only. Nothing is paid and the task stays open.
app.post('/api/learning/ai-task/check', async (req, res) => {
    try {
        const { userId, taskId, mode = 'exercise', code } = req.body || {};
        const graded = await gradeLearningTask(req, { userId, taskId, mode, code });
        if (graded.error) return res.status(graded.error[0]).json(graded.error[1]);
        if (graded.failure) return res.json({ accepted: false, ...graded.failure });
        return res.json({
            accepted: true,
            passed: graded.verdict.passedCount ?? 0,
            total: graded.verdict.totalCount ?? 0,
        });
    } catch (error) {
        console.error('❌ /api/learning/ai-task/check error:', describeError(error));
        res.status(500).json({ error: msg(req, 'learning.checkFailed') });
    }
});

app.post('/api/learning/ai-task/submit', async (req, res) => {
    const { userId, taskId, mode = 'exercise', code } = req.body || {};
    const graded = await gradeLearningTask(req, { userId, taskId, mode, code });
    if (graded.error) return res.status(graded.error[0]).json(graded.error[1]);
    if (graded.failure) return res.status(400).json(graded.failure);
    const normalizedMode = graded.normalizedMode;

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // One submit at a time per learner. Two racing submits (the same task
        // twice, or a task and its other-language twin) would otherwise each
        // pass their own checks and each pay.
        const [userRows] = await connection.execute(
            'SELECT user_id, username, level, xp, virtual_currency FROM users WHERE user_id = ? LIMIT 1 FOR UPDATE',
            [userId]
        );

        if (userRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: msg(req, 'profile.userNotFound') });
        }

        // Re-read inside the transaction: another request may have completed
        // this task while Python was running.
        const [taskRows] = await connection.execute(
            `SELECT * FROM learning_ai_tasks
             WHERE task_id = ? AND user_id = ? AND mode = ? AND status = 'ACTIVE'
             LIMIT 1`,
            [taskId, userId, normalizedMode]
        );

        if (taskRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: msg(req, 'learning.noActiveTask') });
        }

        const task = taskRows[0];

        // The claim: this statement succeeds for exactly one submit. Nothing is
        // paid unless it changed one row.
        const [claim] = await connection.execute(
            `UPDATE learning_ai_tasks
             SET status = 'COMPLETED', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
             WHERE task_id = ? AND user_id = ? AND mode = ? AND status = 'ACTIVE'`,
            [taskId, userId, normalizedMode]
        );
        if (claim?.affectedRows !== 1) {
            await connection.rollback();
            return res.status(404).json({ error: msg(req, 'learning.noActiveTask') });
        }
        // Solving the task closes its other-language twin, so one problem is
        // paid once however many languages it was opened in.
        await connection.execute(
            `UPDATE learning_ai_tasks
             SET status = 'COMPLETED', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ? AND mode = ? AND status = 'ACTIVE' AND lang <> ?`,
            [userId, normalizedMode, task.lang]
        );

        const user = userRows[0];
        const nextCoins = Number(user.virtual_currency || 0) + Number(task.reward_coins || 0);
        const { level: nextLevel, xp: nextXp } = levels.addXp(user, task.reward_xp);

        await connection.execute(
            'UPDATE users SET xp = ?, virtual_currency = ?, level = ? WHERE user_id = ?',
            [nextXp, nextCoins, nextLevel, userId]
        );

        await connection.commit();

        res.json({
            success: true,
            message: normalizedMode === 'challenge' ? msg(req, 'learning.challengeRewarded') : msg(req, 'learning.taskRewarded'),
            reward: {
                xp: Number(task.reward_xp || 0),
                coins: Number(task.reward_coins || 0),
            },
            user: {
                ...user,
                level: nextLevel,
                xp: nextXp,
                virtual_currency: nextCoins,
            },
            // A Debug Lab reward can cross a level that pays a reward (item 12).
            new_achievements: await evaluateAchievements(userId),
        });
    } catch (error) {
        await connection.rollback();
        console.error('❌ /api/learning/ai-task/submit error:', describeError(error));
        res.status(500).json({ error: msg(req, 'learning.submitFailed'), detail: String(error?.message || error) });
    } finally {
        connection.release();
    }
});


// Adding a problem means two rows: the problem itself, and the registration
// that offers it to a mode. The four historical table names are read-only views
// over that pair now (see server/problemsSchema.js), so every insert goes
// through here.
//
// entry_id continues each mode's own numbering rather than being global, because
// that is the id every existing foreign key, saved room and stored progress row
// already refers to.
async function createProblem(mode, {
    titleTh, titleEn = null, descTh = '', descEn = null,
    hintTh = null, hintEn = null,
    starterCode = null, solutionCode = null,
    testKind = 'stdio', testCases = [],
    lessonId = null, orderIndex = null, difficulty = null,
    xpReward = 0, coinReward = 0, timeLimitSec = null, expiresAt = null,
    extra = {}, createdBy = null, isActive = 1,
} = {}) {
    // One transaction, and one writer at a time per mode.
    //
    // This used to be two independent statements: insert the problem, then read
    // COALESCE(MAX(entry_id), 0) + 1 and insert the registration. Two admins
    // creating a problem at the same moment read the same maximum, so the
    // second INSERT hit the (mode, entry_id) primary key and returned 500 -
    // leaving a problem row with no registration behind: invisible in every
    // mode, while permanently holding an id the schema says can never be reused.
    //
    // The advisory lock is released when the transaction ends and is scoped to
    // the mode, so creating in two different modes still runs in parallel.
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        await connection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', [`problem_modes:${mode}`]);

        const [ins] = await connection.execute(
            `INSERT INTO problems (title_th, title_en, desc_th, desc_en, hint_th, hint_en,
                                   starter_code, solution_code, test_kind, test_cases, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?) RETURNING problem_id`,
            [titleTh, titleEn, descTh, descEn, hintTh, hintEn,
             starterCode, solutionCode, testKind,
             typeof testCases === 'string' ? testCases : JSON.stringify(testCases),
             createdBy]
        );
        const problemId = ins.insertId;

        const [nextRows] = await connection.execute(
            `SELECT COALESCE(MAX(entry_id), 0) + 1 AS id FROM problem_modes WHERE mode = ?`, [mode]);
        const entryId = Number(nextRows[0].id);

        await connection.execute(
            `INSERT INTO problem_modes (mode, entry_id, problem_id, lesson_id, order_index, difficulty,
                                        xp_reward, coin_reward, time_limit_sec, expires_at, extra, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?)`,
            [mode, entryId, problemId, lessonId, orderIndex, difficulty,
             xpReward, coinReward, timeLimitSec, expiresAt, JSON.stringify(extra), isActive]
        );

        await connection.commit();
        return { problemId, entryId };
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

// Judge a submission on the server.
//
// Whether an answer is correct is decided HERE, by running the learner's code,
// not by whatever the browser claims. Both learning endpoints used to take the
// client's word for it: /api/exercises/:id/submit marked every submission passed
// without ever running it, and /api/learning/ai-task/submit read `passed`
// straight out of the request body, so posting {passed:true} collected the XP
// and coins for free.
//
// `is_auto_gradable = 0` problems are the documented exception. They teach
// Flask, matplotlib, requests, reading a file that must already exist, or
// random - none of which has one fixed correct output - so running them would
// fail learners who wrote a perfectly good answer. Those stay accepted on
// submission. scripts/mark-auto-gradable.js decides which is which by running
// every reference solution, so the exception list is computed, not assumed.
async function judgeLearnerSubmission({ problem, code, lang = 'th' }) {
    if (!problem) {
        return { accepted: false, graded: false, reason: msg(lang, 'exercise.problemNotFound') };
    }
    if (Number(problem.is_auto_gradable ?? 1) === 0) {
        // Accepted without a verdict, but not accepted unconditionally: an
        // empty string used to collect the full reward here. See
        // screenUnverifiedSubmission() for what still has to hold.
        const screened = await screenUnverifiedSubmission({ problem, code, lang });
        return {
            accepted: screened.accepted,
            graded: false,
            reason: screened.reason || (screened.accepted ? msg(lang, 'exercise.unverifiedAccepted') : ''),
        };
    }

    const result = await gradeSubmission({ problem, code, lang });
    return {
        accepted: result.allPassed,
        graded: true,
        passedCount: result.passed,
        totalCount: result.total,
        results: result.results,
        reason: result.allPassed ? '' : (result.error || msg(lang, 'exercise.passedOf', { passed: result.passed, total: result.total })),
    };
}

function publicFailureFeedback(verdict, lang = 'th') {
    const failure = verdict.results?.find((item) => !item.passed);
    return {
        hint: String(failure?.hint || msg(lang, 'exercise.checkFormat')).slice(0, 500),
        errorLine: failure?.errorLine || null,
    };
}

// ==========================================
// Password Validation Helper
// ==========================================
const validatePassword = (password, lang = 'th') => {
    const errors = [];
    if (password.length < 8) errors.push(msg(lang, 'auth.pwMin8'));
    if (!/[A-Z]/.test(password)) errors.push(msg(lang, 'auth.pwUpper'));
    if (!/[a-z]/.test(password)) errors.push(msg(lang, 'auth.pwLower'));
    if (!/[0-9]/.test(password)) errors.push(msg(lang, 'auth.pwDigit'));
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) errors.push(msg(lang, 'auth.pwSpecial'));
    return errors;
};

// ==========================================
// Email Transporter (Nodemailer)
// ==========================================
const emailTransporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER || '',
        pass: process.env.EMAIL_PASS || ''
    }
});

// ถ้าไม่มี config ให้ใช้ Console Mode
const EMAIL_CONFIGURED = !!(process.env.EMAIL_USER && process.env.EMAIL_PASS);


// ==========================================
// 1. API: Login / Register / User Management
// ==========================================

app.post('/register', async (req, res) => {
    const { username, password, email } = req.body;
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required' });
    }
    try {
        const hash = await bcrypt.hash(password, 10);
        const [result] = await db.execute(
            'INSERT INTO users (username, password_hash, email, role, level, xp, virtual_currency) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [username, hash, email || null, 'user', 0, 0, 0]
        );
        res.status(201).json({ message: 'Register Success', user: { user_id: result.insertId, username, level: 1 } });
    } catch (err) {
        console.error('❌ Register Error:', err.message);
        res.status(500).json({ error: 'Username already exists', message: 'Username หรือ Email นี้ถูกใช้ไปแล้ว' });
    }
});

// Friend's Login API (compatible format)
app.post('/api/register', async (req, res) => {
    const { username, password, email } = req.body;
    if (!username || !password) {
        return res.status(400).json({ message: 'Username and password are required' });
    }
    if (!email || !email.includes('@')) {
        return res.status(400).json({ message: 'กรุณากรอกอีเมลที่ถูกต้อง' });
    }

    // Server-side password validation
    const passwordErrors = validatePassword(password, requestLang(req));
    if (passwordErrors.length > 0) {
        return res.status(400).json({ message: `รหัสผ่านไม่ผ่านเกณฑ์: ${passwordErrors.join(', ')}` });
    }

    try {
        const [existing] = await db.execute('SELECT * FROM users WHERE username = ? OR email = ?', [username, email]);
        if (existing.length > 0) return res.status(400).json({ message: 'Username หรือ Email นี้ถูกใช้ไปแล้ว' });

        const hash = await bcrypt.hash(password, 10);
        // level = 0 → บังคับให้ทำ survey หลัง login
        const [result] = await db.execute(
            'INSERT INTO users (username, password_hash, email, role, level, xp, virtual_currency) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [username, hash, email, 'user', 0, 0, 0]
        );

        // สร้าง Email Verification Token
        const verifyToken = crypto.randomBytes(32).toString('hex');
        await db.execute(
            'INSERT INTO email_verifications (user_id, token, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))',
            [result.insertId, verifyToken]
        );

        // ส่ง Verification Email
        const verifyUrl = `${publicBaseUrl()}/api/verify-email/${verifyToken}`;
        if (EMAIL_CONFIGURED) {
            try {
                await emailTransporter.sendMail({
                    from: process.env.EMAIL_USER,
                    to: email,
                    subject: '🐍 Python Coder Game — ยืนยันอีเมล',
                    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;padding:20px">
                        <h2>ยินดีต้อนรับ ${username}!</h2>
                        <p>กรุณาคลิกปุ่มด้านล่างเพื่อยืนยันอีเมลของคุณ:</p>
                        <a href="${verifyUrl}" style="display:inline-block;padding:12px 24px;background:#3b82f6;color:white;text-decoration:none;border-radius:8px;font-weight:bold">ยืนยันอีเมล</a>
                        <p style="color:#888;margin-top:20px;font-size:12px">ลิงก์นี้จะหมดอายุใน 24 ชั่วโมง</p>
                    </div>`
                });
                console.log(`📧 ส่ง Verification Email ไปที่ ${email}`);
            } catch (mailErr) {
                console.error(`⚠️ ไม่สามารถส่งอีเมลยืนยันได้ (SMTP Error):`, mailErr.message);
                console.log(`📧 [MOCK] Verification Link (เนื่องจาก SMTP ล้มเหลว): ${verifyUrl}`);
            }
        } else {
            console.log(`📧 [MOCK] Verification Link: ${verifyUrl}`);
        }

        res.status(201).json({ message: 'สมัครสมาชิกสำเร็จ! กรุณาเข้าสู่ระบบ' });
    } catch (err) {
        console.error('❌ Register Error:', err.message);
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required' });
    }
    try {
        const [users] = await db.execute('SELECT * FROM users WHERE username = ?', [username]);

        if (users.length > 0 && await bcrypt.compare(password, users[0].password_hash)) {
            res.json({
                success: true,
                user_id: users[0].user_id,
                username: users[0].username,
                email: users[0].email,
                role: users[0].role || 'user',
                level: users[0].level || 1,
                xp: users[0].xp || 0,
                user: { 
                    id: users[0].user_id, 
                    user_id: users[0].user_id, 
                    username: users[0].username,
                    role: users[0].role || 'user',
                    level: users[0].level || 1,
                    xp: users[0].xp || 0
                }
            });
        } else {
            res.status(401).json({ error: 'Invalid credentials' });
        }
    } catch (err) {
        console.error('❌ Login Error:', err.message);
        res.status(500).json({ error: 'Server error during login' });
    }
});

// POST /user/update was removed on 2026-12-11: it renamed whichever user_id the
// body named to whatever it said, empty names and HTML included, skipping the
// 2-40 character rule sign-up enforces. Nothing in the client called it
// (docs/bug-reports/2026-12-11-pentest.md, finding 5).

// ==========================================
// 3. API: Achievements & Game Rooms (ของเดิม)
// ==========================================

// Both paths: /api/... is what the dev server proxies, so the client uses that;
// the bare path stays for anything already calling it.
app.get(['/achievements/:userId', '/api/achievements/:userId'], async (req, res) => {
    const userId = req.params.userId;
    // ri is the exclusive picture some achievements hand out (item 9); its
    // asset_url and name ride along so the page can show what the reward is.
    const sql = `
        SELECT a.*,
            (SELECT COUNT(*) FROM user_achievements ua WHERE ua.achievement_id = a.achievement_id) * 100.0 / NULLIF((SELECT COUNT(*) FROM users), 0) as global_percent,
            CASE WHEN ua_me.id IS NOT NULL THEN 1 ELSE 0 END as is_unlocked,
            ri.asset_url AS reward_item_url, ri.name AS reward_item_name, ri.name_en AS reward_item_name_en,
            -- Every item the achievement gives, the extra ones included (item 12).
            (SELECT COALESCE(json_agg(json_build_object('name', si.name, 'name_en', si.name_en,
                                                        'url', si.asset_url, 'type', si.item_type)
                                      ORDER BY si.item_type DESC), '[]'::json)
               FROM shop_items si
              WHERE si.item_id = a.reward_item_id
                 OR si.item_id IN (SELECT ari.item_id FROM achievement_reward_items ari
                                    WHERE ari.achievement_id = a.achievement_id)) AS reward_items
        FROM achievements a
        LEFT JOIN user_achievements ua_me ON a.achievement_id = ua_me.achievement_id AND ua_me.user_id = ?
        LEFT JOIN shop_items ri ON ri.item_id = a.reward_item_id
        WHERE a.is_active = 1
        ORDER BY CASE a.difficulty WHEN 'Easy' THEN 0 WHEN 'Medium' THEN 1 WHEN 'Hard' THEN 2 WHEN 'Very Hard' THEN 3 ELSE 4 END ASC, a.achievement_id ASC
    `;
    try {
        const [rows] = await db.execute(sql, [userId]);
        res.json(rows);
    } catch (err) {
        console.error('❌ Achievements Error:', err.message);
        res.status(500).json({ error: msg(req, 'achievement.loadFailed') });
    }
});

// Achievement unlocks the player has not been shown (item 12). Unlocks happen in
// many places - a lesson, a purchase, an Arcade match, a Debug Lab task - and
// most of those screens never said anything; the client asks here instead and
// shows a popup for each, then marks them seen.
app.get('/api/achievement-unlocks/unseen', async (req, res) => {
    if (!req.player) return res.status(401).json({ error: msg(req, 'common.signInRequired') });
    try {
        const [rows] = await db.execute(
            `SELECT ua.achievement_id, a.code, a.name, a.description, a.name_en, a.description_en,
                    a.icon, a.reward_money, a.metric, a.threshold,
                    (SELECT COALESCE(json_agg(json_build_object('name', si.name, 'name_en', si.name_en,
                                                                'url', si.asset_url, 'type', si.item_type)
                                              ORDER BY si.item_type DESC), '[]'::json)
                       FROM shop_items si
                      WHERE si.item_id = a.reward_item_id
                         OR si.item_id IN (SELECT ari.item_id FROM achievement_reward_items ari
                                            WHERE ari.achievement_id = a.achievement_id)) AS reward_items
               FROM user_achievements ua
               JOIN achievements a ON a.achievement_id = ua.achievement_id
              WHERE ua.user_id = ? AND ua.seen_at IS NULL
              ORDER BY ua.unlocked_at ASC, ua.achievement_id ASC
              LIMIT 20`,
            [req.player.user_id]
        );
        res.json({ unlocks: rows.map((r) => ({ ...r, reward_money: Math.round(Number(r.reward_money || 0)) })) });
    } catch (err) {
        console.error('❌ unseen achievements error:', describeError(err));
        res.status(500).json({ error: msg(req, 'achievement.unlockLoadFailed') });
    }
});

app.post('/api/achievement-unlocks/seen', async (req, res) => {
    if (!req.player) return res.status(401).json({ error: msg(req, 'common.signInRequired') });
    const ids = (Array.isArray(req.body?.achievement_ids) ? req.body.achievement_ids : [])
        .map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, 50);
    if (ids.length === 0) return res.json({ success: true, marked: 0 });
    try {
        const [result] = await db.execute(
            `UPDATE user_achievements SET seen_at = CURRENT_TIMESTAMP
              WHERE user_id = ? AND seen_at IS NULL AND achievement_id IN (${ids.map(() => '?').join(', ')})`,
            [req.player.user_id, ...ids]
        );
        res.json({ success: true, marked: Number(result?.affectedRows || 0) });
    } catch (err) {
        console.error('❌ mark achievements seen error:', describeError(err));
        res.status(500).json({ error: msg(req, 'achievement.markSeenFailed') });
    }
});

app.get('/rooms', async (req, res) => {
    const { search } = req.query;
    let sql = `SELECT * FROM game_rooms WHERE status = 'WAITING'`;
    let params = [];
    if (search) {
        sql += ` AND room_name LIKE ?`;
        params.push(`%${search}%`);
    }
    try {
        const [rooms] = await db.execute(sql, params);
        res.json(rooms);
    } catch (err) {
        console.error('❌ Rooms Error:', err.message);
        res.status(500).json({ error: 'Failed to fetch rooms' });
    }
});

app.post('/rooms/create', async (req, res) => {
    const { roomName, maxPlayers, password, hostId } = req.body;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [roomResult] = await connection.execute(
            'INSERT INTO game_rooms (room_name, host_user_id, room_password, max_players, current_players) VALUES (?, ?, ?, ?, 1)',
            [roomName, hostId, password || null, maxPlayers]
        );
        const roomId = roomResult.insertId;
        await connection.execute(
            'INSERT INTO room_participants (room_id, user_id, is_ready) VALUES (?, ?, 1)',
            [roomId, hostId]
        );
        await connection.commit();
        res.json({ roomId });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({ error: 'Failed to create room' });
    } finally {
        connection.release();
    }
});

app.get('/rooms/:roomId', async (req, res) => {
    const { roomId } = req.params;
    try {
        const [room] = await db.execute('SELECT * FROM game_rooms WHERE room_id = ?', [roomId]);
        if (room.length === 0) return res.status(404).json({ error: 'Room not found' });

        const [participants] = await db.execute(`
            SELECT u.user_id, u.username, rp.is_ready 
            FROM room_participants rp
            JOIN users u ON rp.user_id = u.user_id
            WHERE rp.room_id = ?
        `, [roomId]);

        res.json({ room: room[0], players: participants });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/rooms/join', async (req, res) => {
    const { roomId, userId } = req.body;
    try {
        const [check] = await db.execute('SELECT * FROM room_participants WHERE room_id = ? AND user_id = ?', [roomId, userId]);
        if (check.length === 0) {
            await db.execute('INSERT INTO room_participants (room_id, user_id) VALUES (?, ?)', [roomId, userId]);
            await db.execute('UPDATE game_rooms SET current_players = (SELECT COUNT(*) FROM room_participants WHERE room_id = ?) WHERE room_id = ?', [roomId, roomId]);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to join' });
    }
});

app.post('/rooms/leave', async (req, res) => {
    const { roomId, userId } = req.body;
    try {
        await db.execute('DELETE FROM room_participants WHERE room_id = ? AND user_id = ?', [roomId, userId]);
        const [countResult] = await db.execute('SELECT COUNT(*) as count FROM room_participants WHERE room_id = ?', [roomId]);
        const remaining = countResult[0].count;

        if (remaining === 0) {
            await db.execute('DELETE FROM game_rooms WHERE room_id = ?', [roomId]);
            console.log(`Room ${roomId} deleted because it is empty.`);
        } else {
            await db.execute('UPDATE game_rooms SET current_players = ? WHERE room_id = ?', [remaining, roomId]);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to leave' });
    }
});


//สวิตช์สลับโหมดดึงข้อมูล 
const USE_AI_GENERATOR = false;

//1. ดึงงานที่เปิดรับ (Job Feed) 

//2. รับงาน

//3. ดึงงานที่กำลังทำอยู่ (My Contracts)

//4. ส่งงาน (Submit Job)

// ==========================================
// 5. API: Profile (Public)
// ==========================================

// ดึงข้อมูลโปรไฟล์สาธารณะ (cosmetics, showcase achievements)
// ==========================================
// 5.5 API: Assets (อุปกรณ์)
// ==========================================

// ดึงอุปกรณ์ทั้งหมดของ user

// ==========================================
// 5.6 API: Financial Ledger (บัญชีรายรับ-รายจ่าย)
// ==========================================

// ดึงรายการบัญชีของ user

// บันทึกรายรับ-รายจ่าย

// ==========================================
// 5.7 API: Music Tracks (เพลง)
// ==========================================

// ดึงเพลงทั้งหมด
app.get('/music/tracks', async (req, res) => {
    try {
        const [tracks] = await db.execute('SELECT * FROM music_tracks ORDER BY is_default DESC, track_name ASC');
        res.json(tracks);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch tracks' });
    }
});

// ==========================================
// 5.8 API: Locations (สถานที่)
// ==========================================

// ดึงสถานที่ทั้งหมด

// ย้ายสถานที่ (ใน simulation)

// ==========================================
// 6. API: Shop & Inventory
// ==========================================

// ดึงสินค้าทั้งหมดในร้าน

// ดึง inventory ของ user

// ซื้อสินค้า

// สวมใส่ cosmetic

// ==========================================
// 7. Learning Platform APIs (merged from friend's app)
// ==========================================

// --- Friend's Login API (compatible with FriendLogin.jsx) ---
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const [users] = await db.execute('SELECT * FROM users WHERE username = ?', [username]);
        if (users.length === 0) return res.status(401).json({ message: 'User not found' });
        const user = users[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) return res.status(401).json({ message: 'Wrong password' });
        res.json({
            user_id: user.user_id,
            username: user.username,
            email: user.email,
            role: user.role || 'user',
            level: user.level || 1,
            xp: user.xp || 0
        });
    } catch (err) {
        console.error('❌ API Login Error:', err.message);
        res.status(500).json({ message: 'Server error' });
    }
});

// --- Google OAuth Login ---
// Google sign-in is Supabase's Google provider. Whether it is switched on is
// Supabase's own setting, so ask Supabase instead of keeping a second copy in
// this server's environment. A failed lookup hides the button rather than
// showing one that cannot work.
let googleProviderCache = { enabled: false, checkedAt: 0 };
const googleProviderEnabled = async () => {
    if (Date.now() - googleProviderCache.checkedAt < 5 * 60 * 1000) return googleProviderCache.enabled;
    const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
    const key = String(process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
    let enabled = false;
    try {
        if (url && key) {
            const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(5000) });
            enabled = response.ok && Boolean((await response.json())?.external?.google);
        }
    } catch { enabled = false; }
    googleProviderCache = { enabled, checkedAt: Date.now() };
    return enabled;
};

app.get('/api/config/google', async (req, res) => {
    res.json({ enabled: await googleProviderEnabled() });
});

// POST /api/auth/google (Google ID token verified here, cookie session issued
// here) was removed on 2026-10-16. Google sign-in now completes through
// POST /api/auth/oauth/complete in server/auth/index.js.

// --- Email Verification ---
app.get('/api/verify-email/:token', async (req, res) => {
    const { token } = req.params;
    try {
        const [rows] = await db.execute(
            'SELECT * FROM email_verifications WHERE token = ? AND verified_at IS NULL AND expires_at > NOW()',
            [token]
        );
        if (rows.length === 0) {
            return res.status(400).send(`
                <div style="font-family:sans-serif;text-align:center;padding:60px">
                    <h2 style="color:#ef4444">❌ ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว</h2>
                    <p>กรุณาสมัครสมาชิกใหม่</p>
                </div>
            `);
        }

        await db.execute('UPDATE email_verifications SET verified_at = NOW() WHERE token = ?', [token]);

        res.send(`
            <div style="font-family:sans-serif;text-align:center;padding:60px">
                <h2 style="color:#22c55e">✅ ยืนยันอีเมลสำเร็จ!</h2>
                <p>คุณสามารถกลับไปเข้าสู่ระบบได้เลย</p>
                <a href="http://localhost:5173" style="display:inline-block;margin-top:20px;padding:12px 24px;background:#3b82f6;color:white;text-decoration:none;border-radius:8px;font-weight:bold">กลับหน้าเข้าสู่ระบบ</a>
            </div>
        `);
    } catch (err) {
        console.error('❌ Email Verify Error:', err.message);
        res.status(500).send('Server Error');
    }
});

// --- Course Content ---
// ===========================================================================

// Competitive Arena, admin dashboard, mailbox and password reset.

// Merged in from Person 2's branch on 2026-08-25. Their versions of the

// routes we already had are the ones kept here: this is their area of the

// project and they had carried every one of them further than we had.

//

// One deliberate change from their source: the AI review below calls our

// local model (adviseOnFailedCompetitiveSubmission) rather than their callNvidiaChat(). Theirs fell back to a

// key written into the file. Since Spec 0004 it asks the local model for

// advice only, and the score comes from the rubric.

// ===========================================================================



const AI_MAX_CODE_LENGTH = 12000;

const ensureColumnIfMissing = async (tableName, columnName, definition) => {
    const [rows] = await db.execute(
        `SELECT COUNT(*) AS count
         FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = ?
           AND column_name = ?`,
        [tableName, columnName]
    );

    if (Number(rows[0]?.count || 0) === 0) {
        await db.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN ${definition}`);
        console.log(`✅ Added column ${tableName}.${columnName}`);
    }
};

const ensurePostgresSequenceDefault = async ({ tableName, columnName, sequenceName }) => {
    // Only ever touch a real table.
    //
    // `multiplayer_challenges` is a VIEW over problems + problem_modes since the
    // problem banks were merged (see server/problemsSchema.js), and a view's
    // id column has no default and no sequence of its own to repair. Running
    // the repair against it found the identity sequence belonging to the old
    // pre-merge table and failed on ALTER SEQUENCE ... OWNED BY with "cannot
    // change ownership of identity sequence", which aborted the whole
    // competitive-arena schema step behind it - including the parts that had
    // nothing to do with sequences.
    const [tables] = await db.execute(
        `SELECT table_type FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = ?`,
        [tableName]
    );
    if (tables[0]?.table_type !== 'BASE TABLE') return;

    const [rows] = await db.execute(
        `SELECT column_default, is_identity
         FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = ?
           AND column_name = ?`,
        [tableName, columnName]
    );
    const column = rows[0];
    if (!column || column.is_identity === 'YES' || String(column.column_default || '').includes('nextval')) {
        return;
    }

    await db.execute(`CREATE SEQUENCE IF NOT EXISTS "${sequenceName}"`);
    await db.execute(
        `SELECT setval(
            '${sequenceName}',
            COALESCE((SELECT MAX("${columnName}") FROM "${tableName}"), 0) + 1,
            false
        )`
    );
    await db.execute(
        `ALTER TABLE "${tableName}" ALTER COLUMN "${columnName}" SET DEFAULT nextval('${sequenceName}')`
    );
    await db.execute(
        `ALTER SEQUENCE "${sequenceName}" OWNED BY "${tableName}"."${columnName}"`
    );
    console.log(`✅ Restored sequence default for ${tableName}.${columnName}`);
};

const ensureLearningAiTaskSchema = async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS learning_ai_tasks (
                task_id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                mode varchar(20) NOT NULL,
                title varchar(255) NOT NULL,
                section_label varchar(100) DEFAULT NULL,
                subtitle varchar(100) DEFAULT NULL,
                accent varchar(20) DEFAULT NULL,
                instructions_json longtext NOT NULL,
                example_input text DEFAULT NULL,
                example_output text DEFAULT NULL,
                starter_code longtext NOT NULL,
                test_cases_json longtext NOT NULL,
                reward_xp int(11) NOT NULL DEFAULT 100,
                reward_coins int(11) NOT NULL DEFAULT 20,
                rerolls_used int(11) NOT NULL DEFAULT 0,
                max_rerolls int(11) NOT NULL DEFAULT 3,
                status varchar(20) NOT NULL DEFAULT 'ACTIVE',
                ai_payload longtext DEFAULT NULL,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                completed_at timestamp NULL DEFAULT NULL,
                PRIMARY KEY (task_id),
                KEY idx_learning_ai_tasks_user_mode_status (user_id, mode, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);
        await ensurePostgresSequenceDefault({
            tableName: 'learning_ai_tasks',
            columnName: 'task_id',
            sequenceName: 'learning_ai_tasks_task_id_seq',
        });
        await db.execute(`
            CREATE INDEX IF NOT EXISTS idx_learning_ai_tasks_user_mode_status
            ON learning_ai_tasks (user_id, mode, status)
        `);
};

const ensureCompetitiveArenaSchema = async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS multiplayer_challenges (
                challenge_id int(11) NOT NULL AUTO_INCREMENT,
                title varchar(255) NOT NULL,
                description text NOT NULL,
                difficulty varchar(50) NOT NULL DEFAULT 'Easy',
                challenge_type varchar(40) NOT NULL DEFAULT 'standard',
                challenge_scope varchar(40) NOT NULL DEFAULT 'standard',
                reward int(11) NOT NULL DEFAULT 300,
                time_limit int(11) NOT NULL DEFAULT 300,
                expires_at timestamp DEFAULT NULL,
                test_cases longtext DEFAULT NULL,
                created_by int(11) DEFAULT NULL,
                is_test tinyint(1) NOT NULL DEFAULT 0,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                PRIMARY KEY (challenge_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS active_accepted_challenges (
                id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                challenge_id int(11) NOT NULL,
                code_state longtext DEFAULT NULL,
                accepted_at timestamp NOT NULL DEFAULT current_timestamp(),
                last_saved_at timestamp NOT NULL DEFAULT current_timestamp(),
                PRIMARY KEY (id),
                UNIQUE KEY uq_active_challenge_user (user_id, challenge_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS multiplayer_submissions (
                submission_id int(11) NOT NULL AUTO_INCREMENT,
                challenge_id int(11) NOT NULL,
                user_id int(11) NOT NULL,
                code longtext DEFAULT NULL,
                score int(11) NOT NULL DEFAULT 0,
                passed_cases int(11) NOT NULL DEFAULT 0,
                total_cases int(11) NOT NULL DEFAULT 0,
                efficiency_ms int(11) NOT NULL DEFAULT 0,
                ai_feedback longtext DEFAULT NULL,
                breakdown longtext DEFAULT NULL,
                submitted_at timestamp NOT NULL DEFAULT current_timestamp(),
                PRIMARY KEY (submission_id),
                UNIQUE KEY uq_multiplayer_submission_user_challenge (user_id, challenge_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS user_mailbox (
                mail_id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                title varchar(255) NOT NULL,
                content text NOT NULL,
                attachment_coins int(11) NOT NULL DEFAULT 0,
                is_read tinyint(1) NOT NULL DEFAULT 0,
                is_claimed tinyint(1) NOT NULL DEFAULT 0,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                PRIMARY KEY (mail_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await ensureColumnIfMissing('active_accepted_challenges', 'accepted_at', '`accepted_at` timestamp NOT NULL DEFAULT current_timestamp()');
        await ensureColumnIfMissing('active_accepted_challenges', 'last_saved_at', '`last_saved_at` timestamp NOT NULL DEFAULT current_timestamp()');
        await ensureColumnIfMissing('multiplayer_submissions', 'breakdown', '`breakdown` longtext DEFAULT NULL');
        await ensureColumnIfMissing('multiplayer_submissions', 'submitted_at', '`submitted_at` timestamp NOT NULL DEFAULT current_timestamp()');
        await ensureColumnIfMissing('multiplayer_challenges', 'challenge_type', '`challenge_type` varchar(40) NOT NULL DEFAULT \'standard\' AFTER difficulty');
        await ensureColumnIfMissing('multiplayer_challenges', 'challenge_scope', '`challenge_scope` varchar(40) NOT NULL DEFAULT \'standard\' AFTER challenge_type');
        await db.execute(`
            ALTER TABLE active_accepted_challenges
            ALTER COLUMN accepted_at SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
        `);
        await db.execute(`
            ALTER TABLE active_accepted_challenges
            ALTER COLUMN last_saved_at SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
        `);
        await ensurePostgresSequenceDefault({
            tableName: 'multiplayer_challenges',
            columnName: 'challenge_id',
            sequenceName: 'multiplayer_challenges_challenge_id_seq',
        });
        await ensurePostgresSequenceDefault({
            tableName: 'active_accepted_challenges',
            columnName: 'id',
            sequenceName: 'active_accepted_challenges_id_seq',
        });
        await ensurePostgresSequenceDefault({
            tableName: 'multiplayer_submissions',
            columnName: 'submission_id',
            sequenceName: 'multiplayer_submissions_submission_id_seq',
        });
        await ensurePostgresSequenceDefault({
            tableName: 'user_mailbox',
            columnName: 'mail_id',
            sequenceName: 'user_mailbox_mail_id_seq',
        });
};

const ensureLearningProgressSchema = async () => {
        // ==========================================
        // 1. สร้างตาราง mini_game_exercises
        //    ใช้ lesson_id อ้างอิงตาราง lessons โดยตรง
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_exercises (
                exercise_id int(11) NOT NULL AUTO_INCREMENT,
                lesson_id int(11) DEFAULT NULL,
                exercise_order varchar(20) DEFAULT NULL,
                title varchar(150) NOT NULL,
                description text DEFAULT NULL,
                starter_code longtext DEFAULT NULL,
                solution_code longtext DEFAULT NULL,
                test_cases_json longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(test_cases_json)),
                xp_reward int(11) NOT NULL DEFAULT 10,
                currency_reward int(11) NOT NULL DEFAULT 5,
                is_active tinyint(1) NOT NULL DEFAULT 1,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (exercise_id),
                KEY idx_mini_game_exercises_lesson (lesson_id),
                KEY idx_mini_game_exercises_order (exercise_order),
                CONSTRAINT fk_mini_game_exercises_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (lesson_id) ON DELETE SET NULL ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);
        const [miniGameExerciseActiveColumns] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM information_schema.columns
             WHERE table_schema = DATABASE()
               AND table_name = 'mini_game_exercises'
               AND column_name = 'is_active'`
        );

        // The ALTER that used to live here is gone. mini_game_exercises is a view
        // over problems/problem_modes since the problem-bank merge, and
        // problem_modes always has is_active, so the column can no longer be
        // missing - and ALTER on a view errors out. The check above is kept
        // because it is what proves the column is there.
        if (Number(miniGameExerciseActiveColumns[0]?.count || 0) === 0) {
            console.warn('⚠️ mini_game_exercises has no is_active column — the problem-bank merge did not run.');
        }

        // ==========================================
        // 3. สร้างตาราง mini_game_locations
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_locations (
                location_id int(11) NOT NULL AUTO_INCREMENT,
                location_key varchar(50) NOT NULL,
                name varchar(100) NOT NULL,
                description text DEFAULT NULL,
                bg_image_url varchar(255) DEFAULT NULL,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (location_id),
                UNIQUE KEY uq_mini_game_locations_key (location_key)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        // ==========================================
        // 4. สร้างตาราง mini_game_npcs
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_npcs (
                npc_id int(11) NOT NULL AUTO_INCREMENT,
                npc_key varchar(50) NOT NULL,
                name varchar(100) NOT NULL,
                avatar_asset_url varchar(255) DEFAULT NULL,
                description text DEFAULT NULL,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (npc_id),
                UNIQUE KEY uq_mini_game_npcs_key (npc_key)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        // ==========================================
        // 5. สร้างตาราง mini_game_dialogues
        //    [แก้ไข] ตัด dialogue_phase และ branch_key ออก
        //    [แก้ไข] ปรับ Index ให้เหลือเฉพาะ exercise_id และ dialogue_order
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_dialogues (
                dialogue_id int(11) NOT NULL AUTO_INCREMENT,
                lesson_id int(11) NOT NULL DEFAULT 1,
                exercise_id int(11) DEFAULT NULL,
                dialogue_order int(11) NOT NULL DEFAULT 0,
                exercise_order varchar(20) DEFAULT NULL,
                dialogue_text text NOT NULL,
                npc_id int(11) DEFAULT NULL,
                npc_emotion varchar(50) NOT NULL DEFAULT 'neutral',
                location_id int(11) DEFAULT NULL,
                dialogue_phase enum('pre_submit','post_submit') NOT NULL DEFAULT 'pre_submit',
                branch_key varchar(80) NOT NULL DEFAULT 'default',
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (dialogue_id),
                KEY idx_mini_game_dialogues_exercise_order (exercise_id, dialogue_order),
                KEY idx_mini_game_dialogues_npc (npc_id),
                KEY idx_mini_game_dialogues_location (location_id),
                KEY fk_mgd_lesson (lesson_id),
                CONSTRAINT fk_mini_game_dialogues_exercise FOREIGN KEY (exercise_id) REFERENCES mini_game_exercises (exercise_id) ON DELETE SET NULL ON UPDATE CASCADE,
                CONSTRAINT fk_mini_game_dialogues_location FOREIGN KEY (location_id) REFERENCES mini_game_locations (location_id) ON DELETE SET NULL ON UPDATE CASCADE,
                CONSTRAINT fk_mini_game_dialogues_npc FOREIGN KEY (npc_id) REFERENCES mini_game_npcs (npc_id) ON DELETE SET NULL ON UPDATE CASCADE,
                CONSTRAINT fk_mgd_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (lesson_id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        // ลบฟังก์ชัน ensureColumnIfMissing ของสองคอลัมน์นั้นออก เพื่อไม่ให้ถูกเพิ่มกลับเข้าไปในตารางเก่าซ้ำอีกค่ะ

        // ==========================================
        // 6. สร้างตาราง mini_game_current_conversations
        //    [แก้ไข] ตัด branch_key ออกไปจากโครงสร้างตาราง
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_current_conversations (
                user_id int(11) NOT NULL,
                exercise_id int(11) DEFAULT NULL,
                dialogue_id int(11) NOT NULL,
                current_npc_id int(11) DEFAULT NULL,
                current_location_id int(11) DEFAULT NULL,
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (user_id),
                KEY idx_mini_game_current_exercise (exercise_id),
                KEY idx_mini_game_current_dialogue (dialogue_id),
                KEY idx_mini_game_current_npc (current_npc_id),
                KEY idx_mini_game_current_location (current_location_id),
                CONSTRAINT fk_mini_game_current_dialogue FOREIGN KEY (dialogue_id) REFERENCES mini_game_dialogues (dialogue_id) ON DELETE CASCADE ON UPDATE CASCADE,
                CONSTRAINT fk_mini_game_current_exercise FOREIGN KEY (exercise_id) REFERENCES mini_game_exercises (exercise_id) ON DELETE SET NULL ON UPDATE CASCADE,
                CONSTRAINT fk_mini_game_current_location FOREIGN KEY (current_location_id) REFERENCES mini_game_locations (location_id) ON DELETE SET NULL ON UPDATE CASCADE,
                CONSTRAINT fk_mini_game_current_npc FOREIGN KEY (current_npc_id) REFERENCES mini_game_npcs (npc_id) ON DELETE SET NULL ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        // ==========================================
        // 7. สร้างตาราง mini_game_exercise_submissions
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_exercise_submissions (
                submission_id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                exercise_id int(11) NOT NULL,
                submitted_code text NOT NULL,
                submitted_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (submission_id),
                UNIQUE KEY uq_user_exercise_submission (user_id, exercise_id),
                KEY fk_mini_game_submissions_exercise (exercise_id),
                CONSTRAINT fk_mini_game_submissions_exercise FOREIGN KEY (exercise_id) REFERENCES mini_game_exercises (exercise_id) ON DELETE CASCADE ON UPDATE CASCADE,
                CONSTRAINT fk_mges_user FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        // ==========================================
        // 8. สร้างตาราง mini_game_user_exercise_progress
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS mini_game_user_exercise_progress (
                progress_id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                exercise_id int(11) NOT NULL,
                is_completed tinyint(1) NOT NULL DEFAULT 0,
                score int(11) NOT NULL DEFAULT 0,
                xp_reward int(11) NOT NULL DEFAULT 0,
                currency_reward int(11) NOT NULL DEFAULT 0,
                selected_branch_key varchar(80) NOT NULL DEFAULT 'default',
                updated_at timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
                PRIMARY KEY (progress_id),
                UNIQUE KEY uq_user_exercise_progress (user_id, exercise_id),
                KEY fk_mini_game_progress_exercise (exercise_id),
                CONSTRAINT fk_mini_game_progress_exercise FOREIGN KEY (exercise_id) REFERENCES mini_game_exercises (exercise_id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        const [miniGameDialoguePhaseColumns] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM information_schema.columns
             WHERE table_schema = DATABASE()
               AND table_name = 'mini_game_dialogues'
               AND column_name = 'dialogue_phase'`
        );

        if (Number(miniGameDialoguePhaseColumns[0]?.count || 0) === 0) {
            await db.execute(
                `ALTER TABLE mini_game_dialogues
                 ADD COLUMN dialogue_phase enum('pre_submit','post_submit') NOT NULL DEFAULT 'pre_submit' AFTER location_id`
            );
        }

        const [miniGameDialogueBranchColumns] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM information_schema.columns
             WHERE table_schema = DATABASE()
               AND table_name = 'mini_game_dialogues'
               AND column_name = 'branch_key'`
        );

        if (Number(miniGameDialogueBranchColumns[0]?.count || 0) === 0) {
            await db.execute(
                `ALTER TABLE mini_game_dialogues
                 ADD COLUMN branch_key varchar(80) NOT NULL DEFAULT 'default' AFTER dialogue_phase`
            );
        }

        const [miniGameProgressCompletedColumns] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM information_schema.columns
             WHERE table_schema = DATABASE()
               AND table_name = 'mini_game_user_exercise_progress'
               AND column_name = 'is_completed'`
        );

        if (Number(miniGameProgressCompletedColumns[0]?.count || 0) === 0) {
            await db.execute(
                `ALTER TABLE mini_game_user_exercise_progress
                 ADD COLUMN is_completed tinyint(1) NOT NULL DEFAULT 0 AFTER exercise_id`
            );
        }

        const [miniGameProgressScoreColumns] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM information_schema.columns
             WHERE table_schema = DATABASE()
               AND table_name = 'mini_game_user_exercise_progress'
               AND column_name = 'score'`
        );

        if (Number(miniGameProgressScoreColumns[0]?.count || 0) === 0) {
            await db.execute(
                `ALTER TABLE mini_game_user_exercise_progress
                 ADD COLUMN score int(11) NOT NULL DEFAULT 0 AFTER is_completed`
            );
        }

        const [miniGameProgressBranchColumns] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM information_schema.columns
             WHERE table_schema = DATABASE()
               AND table_name = 'mini_game_user_exercise_progress'
               AND column_name = 'selected_branch_key'`
        );

        if (Number(miniGameProgressBranchColumns[0]?.count || 0) === 0) {
            await db.execute(
                `ALTER TABLE mini_game_user_exercise_progress
                 ADD COLUMN selected_branch_key varchar(80) NOT NULL DEFAULT 'default' AFTER currency_reward`
            );
        }

        // ==========================================
        // 9. สร้างตาราง game_sessions
        // ==========================================
        await db.execute(`
            CREATE TABLE IF NOT EXISTS game_sessions (
                session_id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) DEFAULT NULL,
                mode varchar(20) NOT NULL,
                started_at timestamp NOT NULL DEFAULT current_timestamp(),
                ended_at timestamp NULL DEFAULT NULL,
                PRIMARY KEY (session_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
        `);

        return;

};

const clientUrl = () => String(process.env.CLIENT_URL || publicBaseUrl()).trim().replace(/\/+$/, '');

const sendAppEmail = async ({ to, subject, html }) => {
    if (!EMAIL_CONFIGURED) {
        return false;
    }

    await emailTransporter.sendMail({
        from: process.env.EMAIL_USER,
        to,
        subject,
        html,
    });

    return true;
};

const clampScore = (value, min, max) => Math.max(min, Math.min(max, Math.round(Number(value || 0))));

const normalizeCompetitiveTestCases = (testCases = []) => {
    if (!Array.isArray(testCases)) return [];
    return testCases
        .map((testCase) => ({
            input: String(testCase?.input ?? ''),
            expected: String(testCase?.expected ?? testCase?.output ?? ''),
        }))
        .filter((testCase) => testCase.expected.trim() !== '');
};

const parseCompetitiveTestCases = (rawTestCases) => {
    if (!rawTestCases) return [];
    if (Array.isArray(rawTestCases)) return normalizeCompetitiveTestCases(rawTestCases);

    try {
        const parsed = typeof rawTestCases === 'string'
            ? JSON.parse(rawTestCases)
            : rawTestCases;
        return normalizeCompetitiveTestCases(parsed);
    } catch (_) {
        return [];
    }
};

const normalizeCompetitiveChallengeScope = (scope) => {
    const normalized = String(scope || '').trim().toLowerCase();
    return ['daily', 'weekly'].includes(normalized) ? normalized : 'standard';
};

const normalizeCompetitiveChallengeType = (type, scope) => {
    const normalized = String(type || '').trim().toLowerCase();
    if (normalized === 'scheduled' || scope !== 'standard') return 'scheduled';
    return 'standard';
};

const calculateCompetitiveTimeAdjustedScore = ({ challenge, elapsedSeconds, defaultScore = 100 }) => {
    const scope = normalizeCompetitiveChallengeScope(challenge?.challenge_scope);
    if (!['daily', 'weekly'].includes(scope) || elapsedSeconds == null) {
        return clampScore(defaultScore, 0, 100);
    }

    const timeLimit = Number(challenge?.time_limit || 0);
    if (!timeLimit) return clampScore(defaultScore, 0, 100);

    const usedRatio = Math.max(0, Math.min(1, Number(elapsedSeconds || 0) / timeLimit));
    const timePenalty = Math.round(usedRatio * 25);
    return clampScore(defaultScore - timePenalty, 75, 100);
};

const getCompetitiveAcceptedAtMs = (acceptedAt, nowMs = Date.now()) => {
    if (!acceptedAt) return NaN;
    const parsed = new Date(acceptedAt).getTime();
    if (!Number.isFinite(parsed)) return NaN;
    if (parsed <= nowMs + 1000) return parsed;

    const timezoneAdjusted = parsed + new Date().getTimezoneOffset() * 60000;
    if (Number.isFinite(timezoneAdjusted) && timezoneAdjusted <= nowMs + 1000) {
        return timezoneAdjusted;
    }

    return nowMs;
};

const isCompetitiveChallengeExpired = (challenge, acceptedAt) => {
    if (!challenge || Number(challenge.is_test) === 1) return false;
    const timeLimit = Number(challenge.time_limit || 0);
    if (!timeLimit || !acceptedAt) return false;
    const acceptedAtMs = getCompetitiveAcceptedAtMs(acceptedAt);
    if (!Number.isFinite(acceptedAtMs)) return false;
    return Date.now() - acceptedAtMs >= timeLimit * 1000;
};

const buildCompetitiveTimeUpScore = (testCases = []) => ({
    score: 0,
    passedCases: 0,
    totalCases: Array.isArray(testCases) ? testCases.length : 0,
    breakdown: {
        correctness: 0,
        complexity: 0,
        cleanCode: 0,
        speedBonus: 0,
        elapsedSeconds: null,
        timeExpired: true,
    },
    feedback: 'Time limit exceeded. This challenge receives 0 score.',
});

const buildCompetitivePerfectTestScore = ({ challenge, testResult, acceptedAt = null }) => {
    const acceptedTime = getCompetitiveAcceptedAtMs(acceptedAt);
    const elapsedSeconds = Number.isFinite(acceptedTime)
        ? Math.max(0, Math.round((Date.now() - acceptedTime) / 1000))
        : null;
    const score = calculateCompetitiveTimeAdjustedScore({
        challenge,
        elapsedSeconds,
        defaultScore: 100,
    });

    return {
        score,
        passedCases: Number(testResult?.passed || 0),
        totalCases: Number(testResult?.total || 0),
        breakdown: {
            correctness: 50,
            complexity: 20,
            cleanCode: 30,
            speedBonus: 0,
            elapsedSeconds,
            timeAdjustedScore: score,
            allTestsPassed: true,
            aiReviewed: false,
            aiApproved: true,
            aiVerdict: 'approved',
        },
        feedback: score === 100
            ? 'ผ่าน test cases ครบทุกข้อและส่งได้เร็ว ได้คะแนน 100/100'
            : `ผ่าน test cases ครบทุกข้อ คะแนนปรับตามเวลาที่ใช้ ${score}/100`,
    };
};

// The Competitive Arena used to carry its own copy of normalizeOutput,
// resolvePythonBin and runPythonCase, written before the merge. Two copies of
// "spawn python, feed stdin, kill it after N seconds" is how this project ended
// up with five disagreeing answer-checkers in the first place, and the copies
// had already drifted: this one never set PYTHONIOENCODING, so any competitive
// answer that printed Thai died with UnicodeEncodeError, produced empty output,
// and was marked wrong. Now there is one runner, in server/pythonRunner.js.
const { normalizeOutput, runPythonCase } = require('./pythonRunner');

const runCompetitivePythonTests = async ({ code, testCases, lang = 'th' }) => {
    const normalizedCases = normalizeCompetitiveTestCases(testCases);
    if (normalizedCases.length === 0) {
        return { total: 0, passed: 0, results: [], runnerAvailable: true };
    }

    // Through the one grader, the same one the lessons and mini-games use.
    // This path used to loop over runPythonCase itself, which meant the
    // Competitive Arena quietly missed anything the grader learned later - the
    // `regexp:` expected values its own problems are written with, and the
    // several-accepted-answers shape. Capped at 8 cases as before so one heavy
    // submission cannot fan out into an unbounded number of processes.
    const verdict = await gradeSubmission({
        problem: { test_kind: 'stdio', test_cases: normalizedCases.slice(0, 8) },
        code,
        lang,
    });

    return {
        total: verdict.total,
        passed: verdict.passed,
        results: verdict.results,
        runnerAvailable: !verdict.results.some((r) => String(r.error || '').startsWith('Python runner failed')),
    };
};

const scoreCompetitiveSubmission = ({ code = '', testCases = [], acceptedAt = null, testResult = null, lang = 'th' }) => {
    const source = String(code || '');
    const trimmed = source.trim();
    const lines = trimmed ? trimmed.split(/\r?\n/) : [];
    const nonEmptyLines = lines.filter((line) => line.trim());
    const expectedCaseCount = Array.isArray(testCases) && testCases.length > 0 ? testCases.length : 1;

    let correctness;
    if (testResult && Number(testResult.total || 0) > 0) {
        correctness = (Number(testResult.passed || 0) / Number(testResult.total || 1)) * 50;
    } else {
        correctness = trimmed ? 28 : 5;
        if (/\bprint\s*\(/.test(source)) correctness += 8;
        if (/\binput\s*\(/.test(source)) correctness += 5;
        if (/\breturn\b/.test(source) || /\bdef\s+\w+\s*\(/.test(source)) correctness += 4;
        if (!/\bpass\b/.test(source) && !/TODO/i.test(source)) correctness += 5;
    }
    correctness = clampScore(correctness, 0, 50);

    const loopCount = (source.match(/\b(for|while)\b/g) || []).length;
    const nestedLoopLikely = /\b(for|while)\b[\s\S]*\n\s{4,}\b(for|while)\b/.test(source);
    let complexity = 12;
    if (/\b(dict|set)\s*\(/.test(source) || /[\w\]]\s*\[.+\]\s*=/.test(source)) complexity += 4;
    if (/\bsort(?:ed)?\s*\(/.test(source)) complexity += 2;
    if (loopCount <= 1) complexity += 3;
    if (nestedLoopLikely) complexity -= 5;
    complexity = clampScore(complexity, 0, 20);

    let cleanCode = 16;
    if (nonEmptyLines.length > 0 && nonEmptyLines.length <= 35) cleanCode += 4;
    if (/\b[a-z_][a-z0-9_]*\b/.test(source)) cleanCode += 3;
    if (!/\beval\s*\(|\bexec\s*\(/.test(source)) cleanCode += 4;
    if (nonEmptyLines.every((line) => line.length <= 100)) cleanCode += 3;
    cleanCode = clampScore(cleanCode, 0, 30);

    const acceptedTime = getCompetitiveAcceptedAtMs(acceptedAt);
    const elapsedSeconds = Number.isFinite(acceptedTime) ? Math.max(0, Math.round((Date.now() - acceptedTime) / 1000)) : null;
    const speedBonus = elapsedSeconds == null
        ? 0
        : elapsedSeconds <= 60
            ? 3
            : elapsedSeconds <= 180
                ? 2
                : elapsedSeconds <= 300
                    ? 1
                    : 0;

    const baseScore = correctness + complexity + cleanCode;
    const score = clampScore(baseScore + speedBonus, 0, 100);

    return {
        score,
        passedCases: testResult ? Number(testResult.passed || 0) : (correctness >= 35 ? expectedCaseCount : Math.max(0, expectedCaseCount - 1)),
        totalCases: testResult ? Number(testResult.total || 0) : expectedCaseCount,
        breakdown: {
            correctness,
            complexity,
            cleanCode,
            speedBonus,
            elapsedSeconds,
        },
        // In the learner's language: it becomes the advice line of the result
        // mail when the model gives none (bug report L8).
        feedback: lang === 'en'
            ? `Rubric score: correctness ${correctness}/50, complexity ${complexity}/20, clean code ${cleanCode}/30. ${speedBonus ? `Speed tie-breaker +${speedBonus}.` : 'No speed bonus.'}`
            : `คะแนนตามเกณฑ์: ความถูกต้อง ${correctness}/50 ความซับซ้อน ${complexity}/20 โค้ดสะอาด ${cleanCode}/30 ${speedBonus ? `โบนัสความเร็ว +${speedBonus}` : 'ไม่มีโบนัสความเร็ว'}`,
    };
};

// Only the advice is taken from the model's answer. Everything that decides
// the result - score, breakdown, approval, and so the reward - was already
// settled by the rubric and the test results (ADR 0007's rule, now for
// Competitive too): a small local model scores the same code differently from
// one run to the next, and a reward must not depend on that.
const parseCompetitiveAdvice = (rawText) => {
    const parsed = safeJsonParse(extractFirstJsonBlock(rawText), null);
    const advice = String(parsed?.feedback || '').trim();
    if (!advice) throw new Error('advice response has no feedback text');
    return advice.slice(0, 1200);
};

// The local model's Competitive Arena job: advice on an answer that failed at
// least one test. (An answer that passes them all is scored by
// buildCompetitivePerfectTestScore and gets no advice - there is nothing to fix.)
//
// The verdict on such an answer is already fixed by the rubric: not approved,
// so no reward and no creator bonus, whether or not the model answers. The
// breakdown keeps the field names CompetitiveArena.jsx reads; `aiReviewed` now
// only says whether the model wrote the advice.
//
// Its own model name, LLM_JUDGE_MODEL, kept apart from the chatbot's so the two
// can be split without a code change; empty turns it off and the rubric's own
// feedback is shown instead, so no player's code leaves the machine.
// The learner is looking at the result screen waiting for this advice, so it
// goes ahead of generation and Arcade advice in the model's queue (ai/llm.js).
const judgeLlm = createLlmCaller({ ...llmSettingsFromEnv(), model: process.env.LLM_JUDGE_MODEL, job: 'judge', priority: 'interactive' });

if (judgeLlm.enabled) {
    console.log(`✅ คำแนะนำโหมด Competitive ใช้โมเดลในเครื่อง: ${judgeLlm.model} (คะแนนมาจาก rubric)`);
} else {
    console.warn('ℹ️  LLM_BASE_URL/LLM_JUDGE_MODEL ว่าง - โหมด Competitive ให้คำแนะนำจาก rubric ในเครื่องแทน');
}

// The score is ready before the model is asked; the player only waits this long
// for the advice on top of it, then gets the rubric's own feedback instead.
const COMPETITIVE_ADVICE_TIMEOUT_MS = 12000;

// The system message asking for the advice, in the learner's language. Only the
// words of the advice change; the instruction not to score or to write the
// solution is the same in both, and nothing the model says reaches the score.
const competitiveAdviceInstruction = (lang) => (lang === 'en'
    ? `You are a friendly Python tutor for a coding challenge game.
The learner's code failed some of the tests shown in testSummary. Explain in English, in 2-4 short sentences,
what is most likely wrong and how to fix it. Do not give a score. Do not write the full solution.
Return ONLY valid JSON: {"feedback":"short English advice"}`
    : `You are a friendly Python tutor for a Thai coding challenge game.
The learner's code failed some of the tests shown in testSummary. Explain in Thai, in 2-4 short sentences,
what is most likely wrong and how to fix it. Do not give a score. Do not write the full solution.
Return ONLY valid JSON: {"feedback":"short Thai advice"}`);

const adviseOnFailedCompetitiveSubmission = async ({ challenge, code, testCases, testResult, rubricScore, lang = 'th' }) =>{
    const withAdvice = (feedback, fromModel) => ({
        ...rubricScore,
        breakdown: {
            ...rubricScore.breakdown,
            aiReviewed: fromModel,
            aiApproved: false,
            aiVerdict: fromModel ? 'needs_fix' : 'fallback',
            ...(fromModel ? {} : { aiUnavailable: true }),
        },
        feedback,
    });
    const visibleCases = normalizeCompetitiveTestCases(testCases).slice(0, 6);
    const testSummary = {
        passed: Number(testResult?.passed || 0),
        total: Number(testResult?.total || 0),
        cases: (testResult?.results || []).slice(0, 6).map((result) => ({
            input: result.input,
            expected: result.expected,
            actual: result.actual,
            passed: Boolean(result.passed),
            error: result.error || '',
        })),
    };

    try {
        const rawText = await judgeLlm.call({
            messages: [
                {
                    role: 'system',
                    content: competitiveAdviceInstruction(lang),
                },
                {
                    role: 'user',
                    content: JSON.stringify({
                        title: challenge.title,
                        description: challenge.description,
                        reward: Number(challenge.reward || 0),
                        testCases: visibleCases,
                        testSummary,
                        code: String(code || '').slice(0, AI_MAX_CODE_LENGTH),
                    })
                }
            ],
            temperature: 0.2,
            maxTokens: 400,
            json: true,
            timeoutMs: COMPETITIVE_ADVICE_TIMEOUT_MS,
        });

        return withAdvice(parseCompetitiveAdvice(rawText), true);
    } catch (error) {
        console.error('Competitive advice from the local model failed, using the rubric\'s own:', error.message || error);
        return withAdvice(rubricScore.feedback, false);
    }
};

const calculateCompetitiveSolverReward = (challenge, scored) => {
    if (scored?.breakdown?.timeExpired) return 0;
    if (!(Number(scored?.totalCases) > 0) || Number(scored?.passedCases) !== Number(scored?.totalCases)) return 0;
    const reward = Number(challenge?.reward || 0);
    const score = Number(scored?.score || 0);
    if (!reward || !score) return 0;
    // Only an answer that passed every test is approved (see
    // adviseOnFailedCompetitiveSubmission); it is paid in proportion to its
    // time-adjusted score. Nothing a model says reaches this.
    if (scored?.breakdown?.aiApproved === false) return 0;
    return Math.max(0, Math.round((reward * score) / 100));
};

const calculateCompetitiveCreatorBonus = (challenge, solverUserId) => {
    const creatorId = Number(challenge?.created_by || 0);
    if (!creatorId || creatorId === Number(solverUserId)) return 0;
    if (String(challenge?.creator_role || '').toLowerCase() === 'admin') return 0;
    const reward = Number(challenge?.reward || 0);
    return Math.max(10, Math.round(reward * 0.15));
};

// A system mail is written in both languages at once: title/content stay the
// Thai the client's mail text matching reads, title_en/content_en carry the
// English, and the client picks by the language it is showing. Mail an
// administrator writes has no English columns and is shown as written.
const createCompetitiveMailbox = async ({ userId, title, content, titleEn = null, contentEn = null, coins = 0 }) => {
    if (!userId) return;
    const [existing] = await db.execute(
        'SELECT mail_id FROM user_mailbox WHERE user_id = ? AND title = ? AND content = ? LIMIT 1',
        [userId, title, content]
    );
    if (existing.length > 0) return;

    await db.execute(`
        INSERT INTO user_mailbox (user_id, title, content, title_en, content_en, attachment_coins, is_read, is_claimed)
        VALUES (?, ?, ?, ?, ?, ?, 0, 0)
    `, [userId, title, content, titleEn, contentEn, Math.max(0, Math.round(Number(coins || 0)))]);
};

// `lang` is the language of scored.feedback (it is written once, in the
// language of the request that was scored), so the advice line goes only into
// the matching side of the mail.
// The two built-in test challenges are stored with English titles; their Thai
// names are the ones the arena shows (bug report L8).
const COMPETITIVE_TEST_TITLES_TH = [
    ['Hello World', 'โจทย์ทดสอบ 1: การแสดงผลข้อความ'],
    ['Number Adder', 'โจทย์ทดสอบ 2: การบวกเลข'],
];
const competitiveTitles = (challenge) => {
    const stored = String(challenge?.title || '');
    const testTitle = Number(challenge?.is_test) === 1
        ? COMPETITIVE_TEST_TITLES_TH.find(([marker]) => stored.includes(marker))?.[1]
        : null;
    return { th: testTitle || stored, en: String(challenge?.title_en || '').trim() || stored };
};

const sendCompetitiveResultMail = async ({ challenge: storedChallenge, userId, scored, testResult, timedOut, lang = 'th' }) => {
    const titles = competitiveTitles(storedChallenge);
    const challenge = { ...storedChallenge, title: titles.th };
    const rewardCoins = timedOut ? 0 : calculateCompetitiveSolverReward(challenge, scored);
    const passed = Number(testResult?.passed || scored?.passedCases || 0);
    const total = Number(testResult?.total || scored?.totalCases || 0);
    const approved = scored?.breakdown?.aiApproved !== false;
    const title = timedOut
        ? `สรุปโจทย์ไม่สำเร็จ: ${challenge.title}`
        : !approved
            ? `ยังไม่ผ่านเกณฑ์รับรางวัล: ${challenge.title}`
        : `สรุปโจทย์สำเร็จ: ${challenge.title}`;
    const content = timedOut
        ? `คุณทำโจทย์ "${challenge.title}" ไม่ทันเวลาที่กำหนด จึงได้รับคะแนน 0 และรางวัล 0 เหรียญ`
        : !approved
            ? `ตรวจโค้ดโจทย์ "${challenge.title}" แล้ว คะแนนรวม ${scored.score}/100 ผ่าน test cases ${passed}/${total} ยังไม่ผ่านเกณฑ์รับรางวัล (ต้องผ่าน test cases ครบ) จึงได้รับ 0 เหรียญ\n\nคำแนะนำ: ${scored.feedback}`
        : `คุณส่งโจทย์ "${challenge.title}" แล้ว คะแนนรวม ${scored.score}/100 ผ่าน test cases ${passed}/${total} ได้รับรางวัล ${rewardCoins} เหรียญ`;
    const titleEn = timedOut
        ? `Challenge not completed: ${titles.en}`
        : !approved
            ? `Not yet eligible for the reward: ${titles.en}`
        : `Challenge completed: ${titles.en}`;
    const contentEn = timedOut
        ? `You did not finish the challenge "${titles.en}" in time, so you got a score of 0 and 0 coins.`
        : !approved
            ? `Your code for "${titles.en}" was checked: total score ${scored.score}/100, test cases passed ${passed}/${total}. It is not yet eligible for the reward (all test cases must pass), so you received 0 coins.${lang === 'en' && scored.feedback ? `\n\nAdvice: ${scored.feedback}` : ''}`
        : `You submitted the challenge "${titles.en}": total score ${scored.score}/100, test cases passed ${passed}/${total}. You received ${rewardCoins} coins.`;
    // The Thai text above holds the advice only when it was written in Thai.
    const contentTh = !timedOut && !approved && lang === 'en'
        ? content.replace(/\n\nคำแนะนำ: [\s\S]*$/, '')
        : content;

    await createCompetitiveMailbox({
        userId,
        title,
        content: contentTh,
        titleEn,
        contentEn,
        coins: rewardCoins,
    });

    return rewardCoins;
};

const sendCompetitiveCreatorBonusMail = async ({ challenge, solverUserId, scored }) => {
    const creatorId = Number(challenge?.created_by || 0);
    const bonusCoins = calculateCompetitiveCreatorBonus(challenge, solverUserId);
    if (!creatorId || bonusCoins <= 0) return 0;

    const [creatorRows] = await db.execute(
        'SELECT role FROM users WHERE user_id = ? LIMIT 1',
        [creatorId]
    );
    if (String(creatorRows[0]?.role || '').toLowerCase() === 'admin') return 0;

    await createCompetitiveMailbox({
        userId: creatorId,
        title: `มีคนทำโจทย์ของคุณแล้ว: ${challenge.title}`,
        content: `ผู้เล่น #${solverUserId} ส่งคำตอบโจทย์ "${challenge.title}" ของคุณแล้ว คะแนนที่ได้คือ ${scored.score}/100 คุณได้รับโบนัสผู้สร้างโจทย์ ${bonusCoins} เหรียญ`,
        titleEn: `Someone solved your challenge: ${challenge.title}`,
        contentEn: `Player #${solverUserId} submitted an answer to your challenge "${challenge.title}" and scored ${scored.score}/100. You received a creator bonus of ${bonusCoins} coins.`,
        coins: bonusCoins,
    });

    return bonusCoins;
};

const finalizeExpiredCompetitiveChallenges = async (userId) => {
    if (!userId) return;

    const [activeRows] = await db.execute(`
        SELECT a.challenge_id, a.code_state, a.accepted_at, c.*
        FROM active_accepted_challenges a
        JOIN multiplayer_challenges c ON c.challenge_id = a.challenge_id
        LEFT JOIN multiplayer_submissions s
          ON s.challenge_id = a.challenge_id
         AND s.user_id = a.user_id
        WHERE a.user_id = ?
          AND s.submission_id IS NULL
    `, [userId]);

    for (const row of activeRows) {
        if (!isCompetitiveChallengeExpired(row, row.accepted_at)) continue;

        const parsedTestCases = parseCompetitiveTestCases(row.test_cases);
        const scored = buildCompetitiveTimeUpScore(parsedTestCases);
        const breakdownJson = JSON.stringify(scored.breakdown);
        const feedbackJson = JSON.stringify({ review: scored.feedback });

        try {
            await db.execute(`
                INSERT INTO multiplayer_submissions
                    (challenge_id, user_id, code, score, passed_cases, total_cases, efficiency_ms, ai_feedback, breakdown)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                row.challenge_id,
                userId,
                row.code_state || '',
                0,
                0,
                parsedTestCases.length,
                Number(row.time_limit || 0) * 1000,
                feedbackJson,
                breakdownJson,
            ]);

            await sendCompetitiveResultMail({
                challenge: row,
                userId,
                scored,
                testResult: { total: parsedTestCases.length, passed: 0, results: [] },
                timedOut: true,
            });
        } catch (error) {
            if (!String(error.message || '').toLowerCase().includes('duplicate')) {
                throw error;
            }
        }

        await db.execute(
            'DELETE FROM active_accepted_challenges WHERE user_id = ? AND challenge_id = ?',
            [userId, row.challenge_id]
        );
    }
};



app.get('/api/dashboard/learning-progress', async (_req, res) => {
    try {
        await schemaOnce(ensureLessonQuizAttemptSchema);

        const safeSelect = async (sql, params = []) => {
            try {
                const [rows] = await db.execute(sql, params);
                return Array.isArray(rows) ? rows : [];
            } catch (error) {
                console.warn('Dashboard learning query skipped:', describeError(error));
                return [];
            }
        };

        const [students, lessons, exerciseCountRows, quizRows, exerciseRows, miniGameRows] = await Promise.all([
            safeSelect(
                `SELECT user_id, username, created_at
                 FROM users
                 WHERE role != 'admin' AND COALESCE(is_deleted, 0) = 0
                 ORDER BY username`
            ),
            safeSelect(
                `SELECT
                    l.lesson_id,
                    l.title,
                    l.order_index,
                    l.module_id,
                    COALESCE(m.title, 'ไม่ระบุหมวด') AS module_title
                 FROM lessons l
                 LEFT JOIN modules m ON m.module_id = l.module_id
                 ORDER BY COALESCE(m.order_index, 0), l.order_index, l.lesson_id`
            ),
            safeSelect(
                `SELECT lesson_id, COUNT(*) AS total
                 FROM exercises
                 GROUP BY lesson_id`
            ),
            safeSelect(
                `SELECT
                    user_id,
                    lesson_id,
                    MAX(CASE WHEN quiz_type = 'pre' THEN score ELSE NULL END) AS pre_score,
                    MAX(CASE WHEN quiz_type = 'pre' THEN total_questions ELSE NULL END) AS pre_total,
                    MAX(CASE WHEN quiz_type = 'pre' THEN completed_at ELSE NULL END) AS pre_completed_at,
                    MAX(CASE WHEN quiz_type = 'post' THEN score ELSE NULL END) AS post_score,
                    MAX(CASE WHEN quiz_type = 'post' THEN total_questions ELSE NULL END) AS post_total,
                    MAX(CASE WHEN quiz_type = 'post' THEN completed_at ELSE NULL END) AS post_completed_at,
                    MAX(updated_at) AS latest_quiz_at
                 FROM lesson_quiz_attempts
                 GROUP BY user_id, lesson_id`
            ),
            safeSelect(
                `SELECT
                    es.user_id,
                    e.lesson_id,
                    COUNT(DISTINCT es.exercise_id) AS exercise_attempts,
                    SUM(CASE WHEN es.is_passed = 1 THEN 1 ELSE 0 END) AS passed_exercises,
                    MAX(es.submitted_at) AS latest_exercise_at
                 FROM exercise_submissions es
                 JOIN exercises e ON e.exercise_id = es.exercise_id
                 GROUP BY es.user_id, e.lesson_id`
            ),
            safeSelect(
                `SELECT
                    p.user_id,
                    mge.lesson_id,
                    COUNT(DISTINCT p.exercise_id) AS mini_game_attempts,
                    SUM(CASE WHEN p.is_completed = 1 THEN 1 ELSE 0 END) AS completed_mini_games,
                    MAX(p.updated_at) AS latest_mini_game_at
                 FROM mini_game_user_exercise_progress p
                 JOIN mini_game_exercises mge ON mge.exercise_id = p.exercise_id
                 WHERE mge.lesson_id IS NOT NULL
                 GROUP BY p.user_id, mge.lesson_id`
            ),
        ]);

        const lessonMap = new Map(lessons.map((lesson) => [Number(lesson.lesson_id), lesson]));
        const exerciseTotals = new Map(exerciseCountRows.map((row) => [
            Number(row.lesson_id),
            Number(row.total || 0),
        ]));
        const recordMap = new Map();
        const makeKey = (userId, lessonId) => `${Number(userId)}:${Number(lessonId)}`;
        const percent = (score, total) => {
            const numericTotal = Number(total || 0);
            if (!numericTotal) return null;
            return Math.round((Number(score || 0) / numericTotal) * 100);
        };
        const latestDate = (...values) => (
            values
                .filter(Boolean)
                .map((value) => new Date(value))
                .filter((date) => Number.isFinite(date.getTime()))
                .sort((a, b) => b.getTime() - a.getTime())[0]?.toISOString() || null
        );
        const getRecord = (userId, lessonId) => {
            const key = makeKey(userId, lessonId);
            if (!recordMap.has(key)) {
                const lesson = lessonMap.get(Number(lessonId)) || {};
                recordMap.set(key, {
                    user_id: Number(userId),
                    lesson_id: Number(lessonId),
                    lesson_title: lesson.title || `บทเรียน #${lessonId}`,
                    module_title: lesson.module_title || 'ไม่ระบุหมวด',
                    pre_score: null,
                    pre_total: null,
                    pre_percent: null,
                    post_score: null,
                    post_total: null,
                    post_percent: null,
                    growth_percent: null,
                    exercise_attempts: 0,
                    passed_exercises: 0,
                    mini_game_attempts: 0,
                    completed_mini_games: 0,
                    started: false,
                    completed: false,
                    status: 'not_started',
                    last_activity_at: null,
                });
            }
            return recordMap.get(key);
        };

        quizRows.forEach((row) => {
            const record = getRecord(row.user_id, row.lesson_id);
            record.pre_score = row.pre_score == null ? null : Number(row.pre_score || 0);
            record.pre_total = row.pre_total == null ? null : Number(row.pre_total || 0);
            record.pre_percent = percent(record.pre_score, record.pre_total);
            record.post_score = row.post_score == null ? null : Number(row.post_score || 0);
            record.post_total = row.post_total == null ? null : Number(row.post_total || 0);
            record.post_percent = percent(record.post_score, record.post_total);
            record.growth_percent = record.pre_percent == null || record.post_percent == null
                ? null
                : record.post_percent - record.pre_percent;
            record.started = true;
            record.last_activity_at = latestDate(row.latest_quiz_at, row.pre_completed_at, row.post_completed_at);
        });

        exerciseRows.forEach((row) => {
            const record = getRecord(row.user_id, row.lesson_id);
            record.exercise_attempts = Number(row.exercise_attempts || 0);
            record.passed_exercises = Number(row.passed_exercises || 0);
            record.started = record.started || record.exercise_attempts > 0;
            record.last_activity_at = latestDate(record.last_activity_at, row.latest_exercise_at);
        });

        miniGameRows.forEach((row) => {
            const record = getRecord(row.user_id, row.lesson_id);
            record.mini_game_attempts = Number(row.mini_game_attempts || 0);
            record.completed_mini_games = Number(row.completed_mini_games || 0);
            record.started = record.started || record.mini_game_attempts > 0;
            record.last_activity_at = latestDate(record.last_activity_at, row.latest_mini_game_at);
        });

        recordMap.forEach((record) => {
            const requiredExercises = exerciseTotals.get(Number(record.lesson_id)) || 0;
            const passedPostTest = Number(record.post_percent || 0) >= POST_PASS_RATIO * 100;
            const passedExercises = Number(record.passed_exercises || 0) >= requiredExercises;
            record.completed = passedPostTest && passedExercises;
            record.status = record.completed ? 'completed' : record.started ? 'in_progress' : 'not_started';
        });

        const studentRows = students.map((student) => {
            const lessonsForStudent = lessons
                .map((lesson) => recordMap.get(makeKey(student.user_id, lesson.lesson_id)))
                .filter(Boolean)
                .sort((a, b) => new Date(b.last_activity_at || 0) - new Date(a.last_activity_at || 0));
            const completedLessons = lessonsForStudent.filter((record) => record.completed).length;
            const inProgressLessons = lessonsForStudent.filter((record) => record.status === 'in_progress').length;
            const currentLesson = lessonsForStudent.find((record) => record.status === 'in_progress')
                || lessonsForStudent[0]
                || null;
            const preScores = lessonsForStudent.map((record) => record.pre_percent).filter((value) => value != null);
            const postScores = lessonsForStudent.map((record) => record.post_percent).filter((value) => value != null);
            const average = (values) => values.length
                ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
                : null;
            const avgPrePercent = average(preScores);
            const avgPostPercent = average(postScores);

            return {
                user_id: Number(student.user_id),
                username: student.username,
                completed_lessons: completedLessons,
                in_progress_lessons: inProgressLessons,
                total_lessons: lessons.length,
                status: currentLesson?.status || 'not_started',
                current_lesson: currentLesson,
                avg_pre_percent: avgPrePercent,
                avg_post_percent: avgPostPercent,
                growth_percent: avgPrePercent == null || avgPostPercent == null ? null : avgPostPercent - avgPrePercent,
                last_activity_at: currentLesson?.last_activity_at || student.created_at || null,
                lessons: lessonsForStudent,
            };
        });

        const lessonSummaries = lessons.map((lesson) => {
            const rows = students.map((student) => {
                const record = recordMap.get(makeKey(student.user_id, lesson.lesson_id));
                return {
                    user_id: Number(student.user_id),
                    username: student.username,
                    ...(record || {
                        lesson_id: Number(lesson.lesson_id),
                        lesson_title: lesson.title,
                        module_title: lesson.module_title,
                        pre_score: null,
                        pre_total: null,
                        pre_percent: null,
                        post_score: null,
                        post_total: null,
                        post_percent: null,
                        growth_percent: null,
                        exercise_attempts: 0,
                        passed_exercises: 0,
                        mini_game_attempts: 0,
                        completed_mini_games: 0,
                        started: false,
                        completed: false,
                        status: 'not_started',
                        last_activity_at: null,
                    }),
                };
            });
            const completed = rows.filter((row) => row.status === 'completed');
            const inProgress = rows.filter((row) => row.status === 'in_progress');
            const notStarted = rows.filter((row) => row.status === 'not_started');
            const prePercents = rows.map((row) => row.pre_percent).filter((value) => value != null);
            const postPercents = rows.map((row) => row.post_percent).filter((value) => value != null);
            const average = (values) => values.length
                ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
                : null;
            const avgPrePercent = average(prePercents);
            const avgPostPercent = average(postPercents);

            return {
                lesson_id: Number(lesson.lesson_id),
                title: lesson.title,
                module_title: lesson.module_title,
                completed_count: completed.length,
                in_progress_count: inProgress.length,
                not_started_count: notStarted.length,
                not_completed_count: students.length - completed.length,
                avg_pre_percent: avgPrePercent,
                avg_post_percent: avgPostPercent,
                growth_percent: avgPrePercent == null || avgPostPercent == null ? null : avgPostPercent - avgPrePercent,
                students: rows,
                completed_students: completed,
                in_progress_students: inProgress,
                not_started_students: notStarted,
            };
        });

        res.json({
            total_students: students.length,
            total_lessons: lessons.length,
            completed_lesson_records: Array.from(recordMap.values()).filter((record) => record.completed).length,
            in_progress_students: studentRows.filter((student) => student.status === 'in_progress').length,
            lesson_summaries: lessonSummaries,
            students: studentRows,
        });
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.get('/api/admin/users', async (_req, res) => {
    try {
        await schemaOnce(ensureCompetitiveArenaSchema);
        await schemaOnce(ensureLearningProgressSchema);

        const [rows] = await db.execute(
            `WITH competitive_scores AS (
                SELECT
                    user_id,
                    COALESCE(SUM(score), 0) AS competitive_score
                FROM multiplayer_submissions
                GROUP BY user_id
             ),
             arcade_scores AS (
                SELECT
                    user_id,
                    COALESCE(SUM(
                        CASE
                            WHEN is_completed = 1 AND COALESCE(score, 0) = 0 THEN 100
                            ELSE COALESCE(score, 0)
                        END
                    ), 0) AS arcade_score
                FROM mini_game_user_exercise_progress
                GROUP BY user_id
             )
             SELECT
                u.user_id,
                u.username,
                u.email,
                u.role,
                u.level,
                u.xp,
                u.virtual_currency AS coins,
                COALESCE(cs.competitive_score, 0) AS competitive_score,
                COALESCE(a.arcade_score, 0) AS arcade_score,
                COALESCE(cs.competitive_score, 0) + COALESCE(a.arcade_score, 0) AS high_score,
                COALESCE(u.is_deleted, 0) AS is_deleted,
                COALESCE(u.is_banned, 0) AS is_banned,
                u.ban_until,
                u.created_at
             FROM users u
             LEFT JOIN competitive_scores cs ON cs.user_id = u.user_id
             LEFT JOIN arcade_scores a ON a.user_id = u.user_id
             ORDER BY high_score DESC, u.level DESC, u.virtual_currency DESC, u.created_at DESC`
        );
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.post('/api/password/forgot', async (req, res) => {
    const email = String(req.body?.email || '').trim();
    const genericMessage = msg(req, 'auth.pwForgotSent');

    if (!email || !email.includes('@')) {
        return res.status(400).json({ message: msg(req, 'auth.emailInvalid') });
    }

    try {
        const [users] = await db.execute(
            'SELECT user_id, username, email FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1',
            [email]
        );

        if (users.length === 0) {
            return res.json({ message: genericMessage, emailSent: false });
        }

        const user = users[0];
        const resetToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
        const resetUrl = `${clientUrl()}/login?reset=${resetToken}`;

        await db.execute(
            'UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL',
            [user.user_id]
        );
        await db.execute(
            'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR))',
            [user.user_id, tokenHash]
        );

        const emailSent = await sendAppEmail({
            to: user.email,
            subject: 'เปลี่ยนรหัสผ่าน PySim',
            html: `<div style="font-family:sans-serif;max-width:560px;margin:auto;padding:24px;color:#0f172a">
                <h2 style="margin:0 0 12px">เปลี่ยนรหัสผ่านของคุณ</h2>
                <p>สวัสดี ${user.username || ''}</p>
                <p>เราได้รับคำขอให้เปลี่ยนรหัสผ่านบัญชี PySim ของคุณ กดปุ่มด้านล่างเพื่อตั้งรหัสผ่านใหม่</p>
                <a href="${resetUrl}" style="display:inline-block;margin:16px 0;padding:12px 22px;background:#2563eb;color:white;text-decoration:none;border-radius:12px;font-weight:700">ตั้งรหัสผ่านใหม่</a>
                <p style="font-size:13px;color:#64748b">ลิงก์นี้จะหมดอายุใน 1 ชั่วโมง หากคุณไม่ได้เป็นคนขอเปลี่ยนรหัสผ่าน สามารถละเว้นอีเมลนี้ได้</p>
                <p style="font-size:12px;color:#94a3b8;word-break:break-all">หากปุ่มใช้งานไม่ได้ ให้คัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์: ${resetUrl}</p>
            </div>`
        });

        if (!emailSent) {
            console.log(`[MOCK] Password reset link for ${user.email}: ${resetUrl}`);
        }

        res.json({
            message: genericMessage,
            emailSent,
            ...(emailSent ? {} : { debugResetUrl: resetUrl }),
        });
    } catch (err) {
        console.error('Password forgot error:', err.message);
        res.status(500).json({ message: msg(req, 'auth.pwEmailFailed') });
    }
});

app.get('/api/password/reset/:token', async (req, res) => {
    const resetToken = String(req.params.token || '').trim();
    const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');

    try {
        const [rows] = await db.execute(
            `SELECT prt.id, prt.user_id, u.email
             FROM password_reset_tokens prt
             JOIN users u ON u.user_id = prt.user_id
             WHERE prt.token_hash = ?
               AND prt.used_at IS NULL
               AND prt.expires_at > CURRENT_TIMESTAMP
             LIMIT 1`,
            [tokenHash]
        );

        if (rows.length === 0) {
            return res.status(400).json({ message: msg(req, 'auth.resetLinkInvalid') });
        }

        res.json({ valid: true, email: rows[0].email });
    } catch (err) {
        console.error('Password reset token check error:', err.message);
        res.status(500).json({ message: msg(req, 'auth.resetCheckFailed') });
    }
});

app.post('/api/password/reset', async (req, res) => {
    const resetToken = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');
    const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');

    if (!resetToken || !password) {
        return res.status(400).json({ message: msg(req, 'auth.resetIncomplete') });
    }

    const passwordErrors = validatePassword(password, requestLang(req));
    if (passwordErrors.length > 0) {
        return res.status(400).json({ message: msg(req, 'auth.pwRejected', { errors: passwordErrors.join(', ') }) });
    }

    try {
        const [rows] = await db.execute(
            `SELECT prt.id, prt.user_id
             FROM password_reset_tokens prt
             WHERE prt.token_hash = ?
               AND prt.used_at IS NULL
               AND prt.expires_at > CURRENT_TIMESTAMP
             LIMIT 1`,
            [tokenHash]
        );

        if (rows.length === 0) {
            return res.status(400).json({ message: msg(req, 'auth.resetLinkInvalid') });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        await db.execute('UPDATE users SET password_hash = ? WHERE user_id = ?', [passwordHash, rows[0].user_id]);
        await db.execute('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [rows[0].id]);
        await db.execute(
            'UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL',
            [rows[0].user_id]
        );

        res.json({ message: msg(req, 'auth.resetDone') });
    } catch (err) {
        console.error('Password reset error:', err.message);
        res.status(500).json({ message: msg(req, 'auth.resetFailed') });
    }
});

app.get('/api/competitive/challenges', async (req, res) => {
    const userId = Number(req.query.userId);

    try {
        if (Number.isFinite(userId) && userId > 0) {
            await finalizeExpiredCompetitiveChallenges(userId);
        }

        const [challenges] = await db.execute(`
            SELECT c.*,
                   COALESCE(u.username, 'Admin') AS creator_name,
                   COALESCE(u.role, 'admin') AS creator_role,
                   (
                       SELECT COUNT(*)
                       FROM active_accepted_challenges a
                       WHERE a.challenge_id = c.challenge_id
                   ) AS active_count,
                   (
                       SELECT COUNT(*)
                       FROM multiplayer_submissions s
                       WHERE s.challenge_id = c.challenge_id
                   ) AS submission_count
            FROM multiplayer_challenges c
            LEFT JOIN users u ON c.created_by = u.user_id
            -- A challenge's expires_at is its shelf life, and until now
            -- nothing enforced it: every one of the arena's challenges was
            -- weeks past its date and still listed, still acceptable, still
            -- payable. Expired now means gone from the arena. The row itself
            -- stays in the problems table - see CONTEXT.md, a problem outlives the
            -- mode registration that showed it.
            --
            -- Two exceptions, both from Person 2's scheduling work:
            -- 'special' scope is not part of the ordinary rotation and is
            -- listed by its own endpoint, and is_test rows are the system's own
            -- fixtures, which have to stay reachable for the tests that use
            -- them regardless of any date.
            WHERE COALESCE(c.challenge_scope, 'standard') <> 'special'
              AND (
                  c.is_test = 1
                  OR c.expires_at IS NULL
                  OR c.expires_at > CURRENT_TIMESTAMP
              )
            ORDER BY c.challenge_id DESC
        `);

        if (Number.isFinite(userId) && userId > 0) {
            const [accepted] = await db.execute(
                'SELECT challenge_id, code_state, accepted_at FROM active_accepted_challenges WHERE user_id = ?',
                [userId]
            );
            const [submitted] = await db.execute(
                'SELECT challenge_id, score, passed_cases, total_cases FROM multiplayer_submissions WHERE user_id = ?',
                [userId]
            );

            const acceptedIds = new Set(accepted.map((item) => item.challenge_id));
            const acceptedMap = Object.fromEntries(accepted.map((item) => [item.challenge_id, item]));
            const submittedIds = new Set(submitted.map((item) => item.challenge_id));
            // A wrong answer can be sent again (accept, then submit); the card
            // needs to know which submissions passed (bug report L6).
            const solvedIds = new Set(submitted
                .filter((item) => Number(item.total_cases) > 0 && Number(item.passed_cases) >= Number(item.total_cases))
                .map((item) => item.challenge_id));

            for (const challenge of challenges) {
                challenge.is_accepted = acceptedIds.has(challenge.challenge_id) ? 1 : 0;
                challenge.code_state = acceptedMap[challenge.challenge_id]?.code_state || '';
                challenge.accepted_at = acceptedMap[challenge.challenge_id]?.accepted_at || null;
                challenge.is_submitted = submittedIds.has(challenge.challenge_id) ? 1 : 0;
                challenge.is_solved = solvedIds.has(challenge.challenge_id) ? 1 : 0;
            }
        } else {
            for (const challenge of challenges) {
                challenge.is_accepted = 0;
                challenge.code_state = '';
                challenge.accepted_at = null;
                challenge.is_submitted = 0;
                challenge.is_solved = 0;
            }
        }

        res.json(challenges.map(({ test_cases, ...publicChallenge }) => publicChallenge));
    } catch (err) {
        console.error('Competitive challenges fetch error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/competitive/challenges', async (req, res) => {
    const {
        title,
        description,
        difficulty,
        reward,
        time_limit: timeLimit,
        expires_at: expiresAt,
        test_cases: testCases,
        created_by: createdBy,
        challenge_type: challengeType,
        challenge_scope: challengeScope,
    } = req.body;

    if (!title || !description) {
        return res.status(400).json({ error: msg(req, 'competitive.needTitleDesc') });
    }

    const isAdmin = req.player?.role === 'admin';
    const posterId = req.player?.user_id || createdBy || null;
    // Bounded rewards, the creator unable to solve their own challenge, one
    // payment per solver and 3 posts a day: see competitivePosting.js.
    const numbers = validateChallengeNumbers({ reward, timeLimit, isAdmin });
    if (!numbers.ok) {
        return res.status(400).json({ error: msg(req, numbers.key, numbers.vars) });
    }

    // Count and insert under one lock per player, so posts sent at the same
    // moment cannot all see "2 so far" and slip past the limit together.
    let lockConnection = null;
    const lockKey = `competitive-post:${posterId}`;
    try {
        const normalizedScope = normalizeCompetitiveChallengeScope(challengeScope);
        if (normalizedScope !== 'standard' && !isAdmin) {
            return res.status(403).json({ error: msg(req, 'competitive.adminOnlySpecial') });
        }
        if (!isAdmin) {
            lockConnection = await db.getConnection();
            await lockConnection.execute('SELECT pg_advisory_lock(hashtext(?))', [lockKey]);
            if (await countPostsToday(lockConnection, posterId) >= POSTS_PER_DAY) {
                return res.status(429).json({ error: msg(req, 'competitive.dailyPostLimit', { n: POSTS_PER_DAY }) });
            }
        }
        const normalizedType = normalizeCompetitiveChallengeType(challengeType, normalizedScope);
        // Only an admin schedules a closing date; a player's challenge is open for a day.
        const expires = (isAdmin && expiresAt) || new Date(Date.now() + 24 * 3600000).toISOString();
        const tests = testCases
            ? (typeof testCases === 'string' ? testCases : JSON.stringify(testCases))
            : '[]';
        // Competitive problems are posted without a reference solution, so the
        // grader cannot check whether an answer computes or just prints. Two
        // different inputs make a printed constant fail at least one case.
        const postedCases = normalizeCompetitiveTestCases(parseCompetitiveTestCases(tests));
        if (new Set(postedCases.map((testCase) => String(testCase.input ?? '').trim())).size < 2) {
            return res.status(400).json({
                error: msg(req, 'competitive.needTwoCases'),
            });
        }

        // Stored in the canonical shape: the expected side of a case is named
        // `expected`, whichever of the two spellings the caller sent.
        const { entryId } = await createProblem('competitive', {
            titleTh: title,
            descTh: description,
            testKind: 'stdio',
            testCases: postedCases,
            difficulty: difficulty || 'Easy',
            coinReward: numbers.reward,
            timeLimitSec: numbers.timeLimit,
            expiresAt: expires,
            extra: {
                is_test: 0,
                challenge_type: normalizedType,
                challenge_scope: normalizedScope,
            },
            createdBy: posterId,
        });

        res.status(201).json({
            message: msg(req, 'competitive.created'),
            challenge_id: entryId,
        });
    } catch (err) {
        console.error('Competitive challenge create error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    } finally {
        if (lockConnection) {
            try { await lockConnection.execute('SELECT pg_advisory_unlock(hashtext(?))', [lockKey]); } catch { /* released with the session */ }
            lockConnection.release();
        }
    }
});

// What the post form shows: how many posts are left today, and the allowed
// reward and time ranges. Same numbers the post route enforces.
app.get('/api/competitive/post-quota', async (req, res) => {
    try {
        res.json(await postingQuota(db, { userId: req.player?.user_id, isAdmin: req.player?.role === 'admin' }));
    } catch (err) {
        console.error('Competitive post quota error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/competitive/challenges/:id/accept', async (req, res) => {
    const challengeId = Number(req.params.id);
    const { user_id: userId } = req.body;

    if (!challengeId || !userId) {
        return res.status(400).json({ error: msg(req, 'competitive.needIds') });
    }

    try {
        const [challengeRows] = await db.execute(
            'SELECT challenge_id, expires_at, is_test, challenge_scope, created_by FROM multiplayer_challenges WHERE challenge_id = ?',
            [challengeId]
        );

        if (challengeRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'competitive.notFound') });
        }

        // The system pays the reward, so solving your own challenge would be
        // paying yourself whatever you chose to post (bug report C2).
        if (challengeRows[0].created_by != null && Number(challengeRows[0].created_by) === Number(userId)) {
            return res.status(403).json({ error: msg(req, 'competitive.ownChallenge') });
        }

        if (String(challengeRows[0]?.challenge_scope || '').toLowerCase() === 'special') {
            return res.status(410).json({ error: msg(req, 'competitive.unavailable') });
        }

        const expiresAt = challengeRows[0]?.expires_at ? new Date(challengeRows[0].expires_at).getTime() : NaN;
        if (Number(challengeRows[0]?.is_test) !== 1 && Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
            return res.status(410).json({ error: msg(req, 'competitive.unavailable') });
        }

        const [existing] = await db.execute(
            'SELECT 1 FROM active_accepted_challenges WHERE user_id = ? AND challenge_id = ?',
            [userId, challengeId]
        );

        if (existing.length > 0) {
            return res.json({ success: true, message: msg(req, 'competitive.alreadyAccepted') });
        }

        // Checked here as well as in the listing: a player whose browser is
        // still showing a list fetched before the expiry could otherwise
        // accept a challenge that no longer exists as far as the arena is
        // concerned, and then be scored on it.
        const [live] = await db.execute(
            'SELECT challenge_id FROM multiplayer_challenges WHERE challenge_id = ? AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)',
            [challengeId]
        );
        if (live.length === 0) {
            return res.status(410).json({ error: msg(req, 'competitive.expired') });
        }

        await db.execute(`
            INSERT INTO active_accepted_challenges (user_id, challenge_id, code_state)
            VALUES (?, ?, '')
        `, [userId, challengeId]);

        res.json({ success: true, message: msg(req, 'competitive.accepted') });
    } catch (err) {
        console.error('Competitive challenge accept error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/competitive/challenges/:id/save-draft', async (req, res) => {
    const challengeId = Number(req.params.id);
    const { user_id: userId, code } = req.body;

    if (!challengeId || !userId) {
        return res.status(400).json({ error: msg(req, 'competitive.needIds') });
    }

    try {
        await db.execute(`
            UPDATE active_accepted_challenges
            SET code_state = ?, last_saved_at = CURRENT_TIMESTAMP
            WHERE user_id = ? AND challenge_id = ?
        `, [code || '', userId, challengeId]);

        res.json({ success: true });
    } catch (err) {
        console.error('Competitive draft save error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/competitive/challenges/:id/run-tests', async (req, res) => {
    const challengeId = Number(req.params.id);
    const { user_id: userId, code } = req.body;

    if (!challengeId) {
        return res.status(400).json({ error: msg(req, 'competitive.needChallengeId') });
    }

    try {
        const [challenges] = await db.execute(
            'SELECT challenge_id, title, reward, created_by, test_cases, time_limit, is_test FROM multiplayer_challenges WHERE challenge_id = ?',
            [challengeId]
        );

        if (challenges.length === 0) {
            return res.status(404).json({ error: msg(req, 'competitive.challengeNotFound') });
        }

        if (userId) {
            const [acceptedRows] = await db.execute(
                'SELECT accepted_at FROM active_accepted_challenges WHERE user_id = ? AND challenge_id = ?',
                [userId, challengeId]
            );
            if (isCompetitiveChallengeExpired(challenges[0], acceptedRows[0]?.accepted_at)) {
                return res.status(400).json({ error: msg(req, 'competitive.timeLimitLost') });
            }
        }

        const parsedTestCases = parseCompetitiveTestCases(challenges[0].test_cases);
        if (parsedTestCases.length === 0) {
            return res.status(400).json({ error: msg(req, 'competitive.noRunnableTests') });
        }

        const testResult = await runCompetitivePythonTests({
            code,
            testCases: parsedTestCases,
            lang: requestLang(req),
        });

        res.json({
            success: true,
            passed: testResult.passed,
            total: testResult.total,
            runnerAvailable: testResult.runnerAvailable,
        });
    } catch (err) {
        console.error('Competitive test run error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/competitive/challenges/:id/submit', async (req, res) => {
    const challengeId = Number(req.params.id);
    const { user_id: userId, code } = req.body;

    if (!challengeId || !userId) {
        return res.status(400).json({ error: msg(req, 'competitive.needIds') });
    }

    try {
        const [challenges] = await db.execute(
            'SELECT * FROM multiplayer_challenges WHERE challenge_id = ?',
            [challengeId]
        );

        if (challenges.length === 0) {
            return res.status(404).json({ error: msg(req, 'competitive.challengeNotFound') });
        }
        if (challenges[0].created_by != null && Number(challenges[0].created_by) === Number(userId)) {
            return res.status(403).json({ error: msg(req, 'competitive.ownChallenge') });
        }

        const [acceptedRows] = await db.execute(
            'SELECT accepted_at FROM active_accepted_challenges WHERE user_id = ? AND challenge_id = ?',
            [userId, challengeId]
        );
        const parsedTestCases = parseCompetitiveTestCases(challenges[0].test_cases);
        const timedOut = isCompetitiveChallengeExpired(challenges[0], acceptedRows[0]?.accepted_at);
        const testResult = timedOut
            ? { total: parsedTestCases.length, passed: 0, results: [], runnerAvailable: true }
            : await runCompetitivePythonTests({
                code,
                testCases: parsedTestCases,
                lang: requestLang(req),
            });
        const allTestsPassed = !timedOut
            && Number(testResult.total || 0) > 0
            && Number(testResult.passed || 0) === Number(testResult.total || 0);

        if (!timedOut && testResult.runnerAvailable === false) return res.status(503).json({ error: msg(req, 'competitive.runnerUnavailable') });
        if (!parsedTestCases.length) return res.status(400).json({ error: msg(req, 'competitive.noTests') });

        const preliminaryScore = timedOut
            ? buildCompetitiveTimeUpScore(parsedTestCases)
            : allTestsPassed
                ? buildCompetitivePerfectTestScore({
                    challenge: challenges[0],
                    testResult,
                    acceptedAt: acceptedRows[0]?.accepted_at,
                })
            : scoreCompetitiveSubmission({
                code,
                testCases: parsedTestCases,
                acceptedAt: acceptedRows[0]?.accepted_at,
                testResult,
                lang: requestLang(req),
            });
        const scored = timedOut
            ? preliminaryScore
            : allTestsPassed
                ? preliminaryScore
            : await adviseOnFailedCompetitiveSubmission({
                challenge: challenges[0],
                code,
                testCases: parsedTestCases,
                testResult,
                rubricScore: preliminaryScore,
                lang: requestLang(req),
            });
        const breakdownJson = JSON.stringify(scored.breakdown);
        const feedbackJson = JSON.stringify({ review: scored.feedback });

        // A solver is paid once per challenge. Accepting again after a correct
        // answer and submitting again used to pay the full reward every time
        // (bug report C2). Read-then-write runs under a lock per solver and
        // challenge, so two submissions sent together cannot both be first.
        const submitConnection = await db.getConnection();
        let alreadySolved = false;
        try {
            await submitConnection.beginTransaction();
            await submitConnection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', [`competitive-submit:${userId}:${challengeId}`]);
            const [existing] = await submitConnection.execute(
                'SELECT submission_id, passed_cases, total_cases FROM multiplayer_submissions WHERE user_id = ? AND challenge_id = ?',
                [userId, challengeId]
            );
            alreadySolved = existing.some((row) => Number(row.total_cases) > 0 && Number(row.passed_cases) >= Number(row.total_cases));
            const values = [
                code || '',
                scored.score,
                scored.passedCases,
                scored.totalCases,
                Number(scored.breakdown.elapsedSeconds || 0) * 1000,
                feedbackJson,
                breakdownJson,
            ];
            // A solved (and paid) submission is kept as it is: overwriting it
            // with a later wrong answer would let the next correct one be paid
            // again.
            if (alreadySolved) {
                // nothing to write
            } else if (existing.length > 0) {
                await submitConnection.execute(`
                    UPDATE multiplayer_submissions
                    SET code = ?, score = ?, passed_cases = ?, total_cases = ?, efficiency_ms = ?, ai_feedback = ?, breakdown = ?, submitted_at = CURRENT_TIMESTAMP
                    WHERE submission_id = ?
                `, [...values, existing[0].submission_id]);
            } else {
                await submitConnection.execute(`
                    INSERT INTO multiplayer_submissions
                        (challenge_id, user_id, code, score, passed_cases, total_cases, efficiency_ms, ai_feedback, breakdown)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [challengeId, userId, ...values]);
            }
            await submitConnection.commit();
        } catch (writeError) {
            try { await submitConnection.rollback(); } catch { /* the original error matters */ }
            throw writeError;
        } finally {
            submitConnection.release();
        }

        let rewardCoins = 0;
        let creatorBonusCoins = 0;

        if (!alreadySolved) {
            rewardCoins = await sendCompetitiveResultMail({
                challenge: challenges[0],
                userId,
                scored,
                testResult,
                timedOut,
                lang: requestLang(req),
            });

            if (!timedOut && scored.breakdown?.aiApproved !== false) {
                creatorBonusCoins = await sendCompetitiveCreatorBonusMail({
                    challenge: challenges[0],
                    solverUserId: userId,
                    scored,
                });
            }
        }

        await db.execute(
            'DELETE FROM active_accepted_challenges WHERE user_id = ? AND challenge_id = ?',
            [userId, challengeId]
        );

        res.json({
            success: true,
            score: scored.score,
            passed: scored.passedCases,
            total: scored.totalCases,
            breakdown: scored.breakdown,
            feedback: scored.feedback,
            timeExpired: timedOut,
            rewardCoins,
            creatorBonusCoins,
            alreadyRewarded: alreadySolved,
        });
    } catch (err) {
        console.error('Competitive challenge submit error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/competitive/challenges/:id/force-summary', async (req, res) => {
    const challengeId = Number(req.params.id);

    if (!challengeId) {
        return res.status(400).json({ error: 'challengeId is required' });
    }

    try {
        const [challenges] = await db.execute(
            'SELECT * FROM multiplayer_challenges WHERE challenge_id = ?',
            [challengeId]
        );

        if (challenges.length === 0) {
            return res.status(404).json({ error: 'Challenge not found' });
        }

        const challenge = challenges[0];
        if (Number(challenge.is_test) !== 1) {
            return res.status(400).json({ error: 'Only test challenges can be summarized instantly.' });
        }

        const [participants] = await db.execute(`
            SELECT DISTINCT
                u.user_id,
                u.username,
                COALESCE(s.score, 0) AS score,
                COALESCE(s.efficiency_ms, 999999999) AS efficiency_ms
            FROM (
                SELECT user_id FROM active_accepted_challenges WHERE challenge_id = ?
                UNION
                SELECT user_id FROM multiplayer_submissions WHERE challenge_id = ?
            ) p
            JOIN users u ON p.user_id = u.user_id
            LEFT JOIN multiplayer_submissions s
                ON s.user_id = p.user_id
               AND s.challenge_id = ?
            ORDER BY score DESC, efficiency_ms ASC
        `, [challengeId, challengeId, challengeId]);

        for (let index = 0; index < participants.length; index += 1) {
            const participant = participants[index];
            const rank = index + 1;
            let coins = 0;

            if (rank === 1) coins = Number(challenge.reward || 0);
            else if (rank === 2) coins = Math.round(Number(challenge.reward || 0) * 0.5);
            else if (rank === 3) coins = Math.round(Number(challenge.reward || 0) * 0.25);
            else if (rank <= 10) coins = 15;

            // Thai in title/content (deliberately not the phrases the client's
            // test-challenge template matches), English in the _en columns.
            const mail = rankMail({ challengeTitle: challenge.title, rank, score: participant.score, coins });
            await db.execute(`
                INSERT INTO user_mailbox (user_id, title, content, title_en, content_en, attachment_coins, is_read, is_claimed)
                VALUES (?, ?, ?, ?, ?, ?, 0, 0)
            `, [participant.user_id, mail.title, mail.content, mail.titleEn, mail.contentEn, coins]);
        }

        await db.execute('DELETE FROM active_accepted_challenges WHERE challenge_id = ?', [challengeId]);
        await db.execute('DELETE FROM multiplayer_submissions WHERE challenge_id = ?', [challengeId]);

        res.json({
            success: true,
            message: `Evaluated and generated mail rewards for ${participants.length} users. Challenge resets.`,
        });
    } catch (err) {
        console.error('Competitive force summary error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/competitive/leaderboard', async (_req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT
                s.user_id,
                COALESCE(u.username, 'Coder') AS username,
                SUM(s.score) AS score,
                COUNT(DISTINCT s.challenge_id) AS challenge_count,
                COALESCE(ROUND(AVG(s.score)), 0) AS avg_score,
                MAX(s.score) AS best_score,
                MIN(s.efficiency_ms) AS best_efficiency_ms,
                MAX(s.submitted_at) AS last_submitted_at,
                split_part(string_agg(c.title::text, '||' ORDER BY s.submitted_at DESC), '||', 1) AS title
            FROM multiplayer_submissions s
            JOIN multiplayer_challenges c ON c.challenge_id = s.challenge_id
            LEFT JOIN users u ON u.user_id = s.user_id
            GROUP BY s.user_id, u.username
            ORDER BY score DESC, best_score DESC, best_efficiency_ms ASC, last_submitted_at ASC
            LIMIT 20
        `);

        res.json(rows);
    } catch (err) {
        console.error('Competitive leaderboard error:', err.message);
        res.status(500).json({ error: msg(_req, 'common.serverError') });
    }
});

// The learner-facing leaderboard, behind the main menu's Leaderboard card.
//
// Separate from /api/competitive/leaderboard, which ranks people by their
// scores in one mode. This ranks the whole game: XP is earned in lessons,
// exercises, mini-games and matches alike, so it is the only number that means
// the same thing to every player.
//
// Only fields a player is already shown about other players go out: name,
// level, XP, coins. Never the email, and never a row for a deleted or banned
// account. The admin roster endpoint (/api/admin/users) returns far more than
// this and must not be what a student page calls.
//
// SIX BOARDS, ONE SHAPE. Every board returns the same row - name, level, xp,
// coins, plus `metric` (the number this board is actually sorted by) and
// `metricDetail` (the raw counts behind it, so a percentage can show its own
// working). The client renders one table and only changes the column header.
//
// Every board is built from the same eligible-players base: no deleted
// accounts, no banned accounts, no admins. A board that quietly used a
// different population would rank the same people differently for no visible
// reason.
const eligiblePlayers = (t = '') => `COALESCE(${t}is_deleted, 0) = 0
                                 AND COALESCE(${t}is_banned, 0) = 0
                                 AND ${t}role <> 'admin'`;
const LEADERBOARD_ELIGIBLE = eligiblePlayers();
const LEADERBOARD_ELIGIBLE_U = eligiblePlayers('u.');

// A win rate needs a floor under it or it means nothing: one match won is
// 100%, and that player would sit above someone who has won forty out of
// sixty for the rest of time. Three matches is low enough that a new player
// can appear within an evening and high enough that a single lucky match
// cannot top the board.
const ARCADE_WINRATE_MIN_MATCHES = 3;

const LEADERBOARD_BOARDS = {
    // XP - the original board, and still the default. It is the only number
    // earned in every mode, so it is the one that compares everybody.
    xp: {
        sql: `SELECT username, COALESCE(level, 1) AS level, COALESCE(xp, 0) AS xp,
                     COALESCE(virtual_currency, 0) AS coins,
                     COALESCE(xp, 0) AS metric, NULL AS metric_detail
                FROM users
               WHERE ${LEADERBOARD_ELIGIBLE}
               ORDER BY metric DESC, level DESC, username ASC
               LIMIT ?`,
    },
    level: {
        sql: `SELECT username, COALESCE(level, 1) AS level, COALESCE(xp, 0) AS xp,
                     COALESCE(virtual_currency, 0) AS coins,
                     COALESCE(level, 1) AS metric, NULL AS metric_detail
                FROM users
               WHERE ${LEADERBOARD_ELIGIBLE}
               ORDER BY metric DESC, xp DESC, username ASC
               LIMIT ?`,
    },
    // Arcade win rate, as a percentage with its counts carried alongside.
    // arcade_player_stats is keyed by the arcade display name, which is the
    // username - an INNER JOIN, so a stats row left behind by a name that no
    // longer has an account cannot appear on a player-facing board.
    arcade_winrate: {
        sql: `SELECT u.username, COALESCE(u.level, 1) AS level, COALESCE(u.xp, 0) AS xp,
                     COALESCE(u.virtual_currency, 0) AS coins,
                     ROUND((s.wins::numeric * 100) / NULLIF(s.matches_played, 0), 1) AS metric,
                     json_build_object('wins', s.wins, 'matches', s.matches_played) AS metric_detail
                FROM arcade_player_stats s
                JOIN users u ON u.username = s.user_name
               WHERE ${LEADERBOARD_ELIGIBLE_U}
                 AND s.matches_played >= ?
               ORDER BY metric DESC, s.matches_played DESC, u.username ASC
               LIMIT ?`,
        params: [ARCADE_WINRATE_MIN_MATCHES],
    },
    // Distinct challenges solved in the Competitive Arena. DISTINCT because a
    // player may submit the same challenge more than once, and re-submitting
    // one problem is not the same achievement as solving another.
    competitive: {
        sql: `SELECT u.username, COALESCE(u.level, 1) AS level, COALESCE(u.xp, 0) AS xp,
                     COALESCE(u.virtual_currency, 0) AS coins,
                     COUNT(DISTINCT m.challenge_id) AS metric, NULL AS metric_detail
                FROM multiplayer_submissions m
                JOIN users u ON u.user_id = m.user_id
               WHERE ${LEADERBOARD_ELIGIBLE_U}
               GROUP BY u.username, u.level, u.xp, u.virtual_currency
               ORDER BY metric DESC, u.xp DESC, u.username ASC
               LIMIT ?`,
    },
    coins: {
        sql: `SELECT username, COALESCE(level, 1) AS level, COALESCE(xp, 0) AS xp,
                     COALESCE(virtual_currency, 0) AS coins,
                     COALESCE(virtual_currency, 0) AS metric, NULL AS metric_detail
                FROM users
               WHERE ${LEADERBOARD_ELIGIBLE}
               ORDER BY metric DESC, xp DESC, username ASC
               LIMIT ?`,
    },
    // Cosmetics owned. Counted from user_inventory rather than from anything
    // the shop page holds, so it reflects what the account actually owns.
    cosmetics: {
        sql: `SELECT u.username, COALESCE(u.level, 1) AS level, COALESCE(u.xp, 0) AS xp,
                     COALESCE(u.virtual_currency, 0) AS coins,
                     COUNT(i.item_id) AS metric, NULL AS metric_detail
                FROM user_inventory i
                JOIN users u ON u.user_id = i.user_id
               WHERE ${LEADERBOARD_ELIGIBLE_U}
               GROUP BY u.username, u.level, u.xp, u.virtual_currency
               ORDER BY metric DESC, u.xp DESC, u.username ASC
               LIMIT ?`,
    },
};

app.get('/api/leaderboard', async (req, res) => {
    try {
        const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
        // An unknown board name falls back to xp rather than erroring: this is
        // a page a learner lands on, and an empty screen with a 400 behind it
        // helps nobody. The key is looked up in a fixed table, never
        // interpolated, so no query text can arrive from the URL.
        const boardKey = Object.prototype.hasOwnProperty.call(LEADERBOARD_BOARDS, String(req.query.board || ''))
            ? String(req.query.board)
            : 'xp';
        const board = LEADERBOARD_BOARDS[boardKey];

        const [rows] = await db.query(board.sql, [...(board.params || []), limit]);

        // Attach each player's avatar without touching the six board queries
        // (two of which GROUP BY, so adding columns would mean adding them to the
        // grouping too). One lookup keyed by the username every board already
        // returns, then resolveAvatar() decides the picture the same way it does
        // everywhere else. Usernames are unique in users.
        const names = [...new Set(rows.map(r => r.username).filter(Boolean))];
        const avatarByName = new Map();
        if (names.length > 0) {
            const placeholders = names.map(() => '?').join(', ');
            const [avatarRows] = await db.query(
                `SELECT user_id, username, level, avatar_url, avatar_source
                   FROM users WHERE username IN (${placeholders})`,
                names
            );
            for (const a of avatarRows) avatarByName.set(a.username, a);
        }

        res.json({
            board: boardKey,
            minMatches: boardKey === 'arcade_winrate' ? ARCADE_WINRATE_MIN_MATCHES : undefined,
            rows: rows.map((r, i) => ({
                rank: i + 1,
                ...r,
                metric: Number(r.metric) || 0,
                user_id: avatarByName.get(r.username)?.user_id || null,
                avatar: resolveAvatar(avatarByName.get(r.username) || { level: r.level }),
            })),
        });
    } catch (err) {
        console.error('❌ GET /api/leaderboard error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

// How many people are playing RIGHT NOW. The main menu used to state a
// hardcoded 244, which is worse than showing nothing: a player who opens an
// empty room browser has been told a number that was never true.
//
// "Playing" means measurable activity, not a session that was opened once:
// someone whose Arcade client is still polling (last_seen inside the same
// staleness window the room sweeper uses), or someone holding an accepted
// Competitive Arena challenge. If the honest answer is 0, 0 is what it says.
app.get('/api/stats/active-players', async (_req, res) => {
    try {
        const staleSeconds = Number(arcadeConfig.staleParticipantSeconds) || 150;
        const [arcadeRows] = await db.query(
            `SELECT COUNT(DISTINCT user_name)::int AS n
               FROM arcade_participants
              WHERE last_seen > CURRENT_TIMESTAMP - (? * INTERVAL '1 second')`,
            [staleSeconds]
        );
        // Bounded by the challenge's own time limit, so an accepted challenge
        // whose clock ran out weeks ago stops counting as somebody playing.
        // Capped at an hour on top of that: the system-test challenges carry a
        // deliberately enormous limit, and without the cap a single old row
        // would inflate this number forever.
        const [competitiveRows] = await db.query(
            `SELECT COUNT(DISTINCT a.user_id)::int AS n
               FROM active_accepted_challenges a
               JOIN multiplayer_challenges c ON c.challenge_id = a.challenge_id
              WHERE a.accepted_at > CURRENT_TIMESTAMP
                    - (LEAST(GREATEST(COALESCE(c.time_limit, 0), 60), 3600) * INTERVAL '1 second')`
        );
        const arcade = Number(arcadeRows?.[0]?.n || 0);
        const competitive = Number(competitiveRows?.[0]?.n || 0);
        res.json({ count: arcade + competitive, arcade, competitive });
    } catch (err) {
        console.error('❌ GET /api/stats/active-players error:', err.message);
        res.status(500).json({ error: msg(_req, 'common.serverError') });
    }
});

app.get('/api/competitive/admin/overview', async (_req, res) => {
    try {
        const [[stats]] = await db.execute(`
            SELECT
                (SELECT COUNT(*) FROM multiplayer_challenges WHERE COALESCE(challenge_scope, 'standard') <> 'special') AS total_challenges,
                (SELECT COUNT(*)
                 FROM active_accepted_challenges a
                 JOIN multiplayer_challenges c ON c.challenge_id = a.challenge_id
                 WHERE COALESCE(c.challenge_scope, 'standard') <> 'special') AS active_accepts,
                (SELECT COUNT(*)
                 FROM multiplayer_submissions s
                 JOIN multiplayer_challenges c ON c.challenge_id = s.challenge_id
                 WHERE COALESCE(c.challenge_scope, 'standard') <> 'special') AS total_submissions,
                (SELECT COALESCE(SUM(attachment_coins), 0) FROM user_mailbox WHERE title LIKE '%โจทย์%' OR title LIKE '%Challenge%') AS pending_mail_coins
        `);

        const [challenges] = await db.execute(`
            SELECT
                c.challenge_id,
                c.title,
                c.reward,
                c.time_limit,
                c.expires_at,
                c.challenge_type,
                c.challenge_scope,
                c.created_at,
                COALESCE(u.username, 'Admin') AS creator_name,
                (
                    SELECT COUNT(*)
                    FROM active_accepted_challenges a
                    WHERE a.challenge_id = c.challenge_id
                ) AS active_count,
                (
                    SELECT COUNT(*)
                    FROM multiplayer_submissions s
                    WHERE s.challenge_id = c.challenge_id
                ) AS submission_count,
                (
                    SELECT COALESCE(ROUND(AVG(s.score)), 0)
                    FROM multiplayer_submissions s
                    WHERE s.challenge_id = c.challenge_id
                ) AS avg_score
            FROM multiplayer_challenges c
            LEFT JOIN users u ON c.created_by = u.user_id
            WHERE COALESCE(c.challenge_scope, 'standard') <> 'special'
            ORDER BY c.challenge_id DESC
            LIMIT 12
        `);

        const [creators] = await db.execute(`
            SELECT
                c.created_by AS user_id,
                COALESCE(u.username, 'Admin') AS username,
                COUNT(DISTINCT c.challenge_id) AS challenge_count,
                COUNT(s.submission_id) AS submission_count,
                (
                    SELECT COALESCE(SUM(m.attachment_coins), 0)
                    FROM user_mailbox m
                    WHERE m.user_id = c.created_by
                      AND m.title LIKE 'มีคนทำโจทย์ของคุณแล้ว:%'
                ) AS creator_bonus_coins
            FROM multiplayer_challenges c
            LEFT JOIN users u ON u.user_id = c.created_by
            LEFT JOIN multiplayer_submissions s ON s.challenge_id = c.challenge_id
            WHERE COALESCE(c.challenge_scope, 'standard') <> 'special'
            GROUP BY c.created_by, u.username
            ORDER BY submission_count DESC, challenge_count DESC
            LIMIT 8
        `);

        res.json({
            stats: {
                totalChallenges: Number(stats?.total_challenges || 0),
                activeAccepts: Number(stats?.active_accepts || 0),
                totalSubmissions: Number(stats?.total_submissions || 0),
                pendingMailCoins: Number(stats?.pending_mail_coins || 0),
            },
            challenges,
            creators,
        });
    } catch (err) {
        console.error('Competitive admin overview error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/mailbox/:userId', async (req, res) => {
    const userId = Number(req.params.userId);

    if (!userId) {
        return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    }

    try {
        const [mails] = await db.execute(
            'SELECT * FROM user_mailbox WHERE user_id = ? ORDER BY created_at DESC',
            [userId]
        );
        res.json(mails);
    } catch (err) {
        console.error('Mailbox fetch error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/mailbox/:userId/read-all', async (req, res) => {
    const userId = Number(req.params.userId);

    if (!userId) {
        return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
    }

    try {
        await db.execute(
            'UPDATE user_mailbox SET is_read = 1 WHERE user_id = ? AND is_read = 0',
            [userId]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('Mailbox read-all error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

app.post('/api/mailbox/:mailId/claim', async (req, res) => {
    const mailId = Number(req.params.mailId);
    // The signed-in player, never the body: the auth gate already refuses a
    // body naming someone else, and this does not depend on that.
    const userId = Number(req.player?.user_id);

    if (!Number.isSafeInteger(mailId) || mailId <= 0 || !userId) {
        return res.status(400).json({ error: msg(req, 'mailbox.needIds') });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        // Claiming and paying are one step. This used to read is_claimed and
        // then write it, so ten claims sent together all read 0 and a
        // 100-coin mail paid 1,000 (docs/bug-reports/2026-12-11-pentest.md,
        // finding 2). Only the request whose UPDATE turns 0 into 1 gets a row
        // back, and only it pays.
        const [claim] = await connection.execute(
            `UPDATE user_mailbox SET is_claimed = 1, is_read = 1
              WHERE mail_id = ? AND user_id = ? AND COALESCE(is_claimed, 0) = 0
              RETURNING attachment_coins`,
            [mailId, userId]
        );
        // An UPDATE comes back as a summary; its RETURNING rows ride in `.rows`.
        const claimed = claim.rows || [];
        if (claimed.length === 0) {
            await connection.rollback();
            const [mails] = await db.execute(
                'SELECT 1 FROM user_mailbox WHERE mail_id = ? AND user_id = ?',
                [mailId, userId]
            );
            return mails.length === 0
                ? res.status(404).json({ error: msg(req, 'mailbox.notFound') })
                : res.status(400).json({ error: msg(req, 'mailbox.alreadyClaimed') });
        }
        const coins = Number(claimed[0].attachment_coins || 0);
        if (coins > 0) {
            await connection.execute(
                'UPDATE users SET virtual_currency = virtual_currency + ? WHERE user_id = ?',
                [coins, userId]
            );
        }
        await connection.commit();
        res.json({ success: true, claimed_coins: coins });
    } catch (err) {
        try { await connection.rollback(); } catch { /* the original error matters */ }
        console.error('Mailbox claim error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    } finally {
        connection.release();
    }
});



const ensurePasswordResetSchema = async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                id int(11) NOT NULL AUTO_INCREMENT,
                user_id int(11) NOT NULL,
                token_hash varchar(255) NOT NULL,
                expires_at timestamp NOT NULL,
                used_at timestamp DEFAULT NULL,
                created_at timestamp NOT NULL DEFAULT current_timestamp(),
                PRIMARY KEY (id),
                UNIQUE KEY uq_password_reset_token_hash (token_hash)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
};

// --- end of merged Person 2 section ----------------------------------------


// --- Lesson Slides ---
// POST /api/user/update-level was removed on 2026-10-15: it wrote whatever level
// the body named. Signup placement now lives in placementRoutes.js.

// --- Survey ---
// The signup survey. Only active questions are served: the old damaged
// duplicates are still in the table but switched off. Each question carries a
// stable `key` so the client can recognise the experience question without
// depending on a row id.
app.get('/api/survey', async (req, res) => {
    try {
        // English columns are selected only once the content-en migration has
        // added them (contentEnColumns.js); until then the page shows Thai.
        const questionEn = await enSelect(db, 'survey_questions', ['title_en', 'description_en']);
        const optionEn = await enSelect(db, 'survey_options', ['option_text_en', 'option_description_en'], 'o');
        const [questions] = await db.execute(
            `SELECT id, question_key, title, description, image${questionEn}
               FROM survey_questions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
        );
        const [options] = await db.execute(
            `SELECT o.id, o.question_id, o.option_key, o.option_text AS label,
                    o.option_description AS description, o.sort_order, o.level_value AS level${optionEn}
               FROM survey_options o
               JOIN survey_questions q ON q.id = o.question_id AND q.is_active = 1
              ORDER BY o.sort_order ASC, o.id ASC`
        );
        res.json(questions.map(q => ({
            id: q.id,
            key: q.question_key,
            title: q.title,
            text: q.description,
            ...(q.title_en !== undefined ? { title_en: q.title_en, description_en: q.description_en } : {}),
            img: q.image,
            options: options.filter(o => o.question_id === q.id),
        })));
    } catch (err) {
        console.error('❌ Survey Error:', describeError(err));
        res.status(500).json({ error: msg(req, 'survey.loadFailed') });
    }
});

// Stores what a new account answered. Nothing used to write here at all — the
// answers were collected on screen and dropped, so the table stayed empty and
// none of it could be used to tailor anything.
app.post('/api/survey/responses', async (req, res) => {
    const userId = Number(req.body?.userId);
    const answers = Array.isArray(req.body?.answers) ? req.body.answers : null;
    if (!userId || !answers) {
        return res.status(400).json({ error: msg(req, 'survey.needAnswers') });
    }

    try {
        let saved = 0;
        for (const a of answers) {
            const questionId = Number(a?.question_id);
            const selected = String(a?.selected_option ?? '').slice(0, 255);
            if (!questionId || !selected) continue;

            // Re-answering replaces the previous choice rather than stacking up
            // a row per attempt, so a player who goes back does not end up with
            // two conflicting answers to the same question.
            await db.execute(
                'DELETE FROM user_survey_responses WHERE user_id = ? AND question_id = ?',
                [userId, questionId]
            );
            await db.execute(
                `INSERT INTO user_survey_responses (user_id, question_id, selected_option, created_at)
                 VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
                [userId, questionId, selected]
            );
            saved += 1;
        }
        res.json({ success: true, saved });
    } catch (err) {
        console.error('❌ /api/survey/responses error:', describeError(err));
        res.status(500).json({ error: msg(req, 'survey.saveFailed') });
    }
});

// --- Advanced Validation (ข้อสอบวัดระดับ) ---
// GET /api/advanced-validation and POST /api/assessment/submit moved to
// placementRoutes.js (2026-10-15), which grades on the server.

// ==========================================
// 7.5 API: Day Progression & Game State
// ==========================================

/**
 * GET /simulation/state/:userId
 * ดึง state ครบชุดสำหรับ Desktop (เงิน, วัน, ค่าเช่า, events)
 * แก้ bug: ใช้ user_id ตรงๆ แทน userData.id ที่ client ส่งมาผิด
 */

/**
 * POST /simulation/next-day
 * จบวันปัจจุบัน — คำนวณรายรับ/รายจ่าย, เช็คค่าเช่า, เช็ค Game Over
 * Body: { userId }
 * Returns: { newDay, money, rentDue, rentPaid, gameOver, summary }
 */

/**
 * POST /simulation/new-game
 * สร้าง save ใหม่และ reset state ทั้งหมด (ใช้หลัง Game Over)
 * Body: { userId }
 */

// ==========================================
// 7.6 API: Competitive Arena (Mode 1)
// ==========================================

// Get all competitive challenges

// Post a new challenge

// Accept a challenge

// Update draft code state when typing

// Submit a solution

// Force summary immediately (only for test challenges)

// Get user mailbox messages

// Claim coins from mail attachment

// ==========================================
// 7.7 API: Arcade Battle Royale Mode
// ==========================================

const ARCADE_SHOP_ITEMS = [
    { id: 'inkFog', nameTH: 'หมอกดำบังจอ (Ink Fog)', nameEN: 'Ink Fog', price: 400, icon: '🌫️', descTH: 'ทำให้จอพิมพ์โค้ดของเป้าหมายเบลอเป็นเวลา 15 วินาที', descEN: 'Blurs target editor screen for 15s.', type: 'attack' },
    { id: 'backspaceLock', nameTH: 'ล็อกปุ่มลบ (Backspace Lock)', nameEN: 'Backspace Lock', price: 500, icon: '🔒', descTH: 'เป้าหมายไม่สามารถกดลบตัวอักษรได้ 10 วินาที', descEN: 'Disables target backspace key for 10s.', type: 'attack' },
    { id: 'keyScrambler', nameTH: 'สลับแป้นพิมพ์ (Key Scrambler)', nameEN: 'Key Scrambler', price: 450, icon: '⌨️', descTH: 'พิมพ์แล้วตัวอักษรจะสลับตำแหน่งมั่วๆ 10 วินาที', descEN: 'Scrambles typed keys for 10s.', type: 'attack' },
    { id: 'aiHelper', nameTH: 'AI บอกใบ้โค้ด (AI Helper)', nameEN: 'AI Helper', price: 600, icon: '🤖', descTH: 'เปิดคำใบ้ของโจทย์รอบนี้', descEN: 'Reveals the hint for this round\'s problem.', type: 'buff' },
    { id: 'screenShake', nameTH: 'แผ่นดินไหว (Earthquake)', nameEN: 'Earthquake', price: 300, icon: '🌋', descTH: 'เขย่าหน้าจอกล่องเขียนโค้ดของเป้าหมายอย่างรุนแรง 8 วินาที', descEN: 'Violently shakes target editor for 8s.', type: 'attack' },
    { id: 'typoGenerator', nameTH: 'Glitch ก่อกวน (Glitch Injector)', nameEN: 'Glitch Injector', price: 550, icon: '🐛', descTH: 'สุ่มพิมพ์ตัวอักษรแปลกปลอมแทรกในโค้ดเป้าหมาย 10 วินาที', descEN: 'Injects random typos into target editor.', type: 'attack' },
    { id: 'timeFreeze', nameTH: 'หยุดเวลาแช่แข็ง (Time Freeze)', nameEN: 'Time Freeze', price: 1200, icon: '❄️', descTH: 'หยุดศัตรูทั้งหมดไม่ให้แก้ไขโค้ดได้ชั่วคราว 5 วินาที', descEN: 'Freezes all active opponents for 5s.', type: 'aoe' },
    { id: 'blackout', nameTH: 'ระเบิดไฟดับ (EMP Strike)', nameEN: 'EMP Strike', price: 900, icon: '🔌', descTH: 'ปิดจอของเป้าหมายทุกคนให้มืดสนิทเป็นเวลา 8 วินาที', descEN: 'Turns off target screens completely for 8s.', type: 'aoe' },
    { id: 'shield', nameTH: 'กำแพงไฟร์วอลล์ (Firewall)', nameEN: 'Firewall Shield', price: 700, icon: '🛡️', descTH: 'ป้องกันความเสียหายจากดีบัฟครั้งถัดไป 100%', descEN: 'Blocks next incoming attack completely.', type: 'buff' },
    { id: 'cashSteal', nameTH: 'โจรกรรม Survival Cash (Data Heist)', nameEN: 'Data Heist', price: 600, icon: '🎭', descTH: 'ขโมยเงิน 🪙 300 จากเป้าหมายมาเป็นของตัวเอง', descEN: 'Steals 🪙 300 Cash from a target.', type: 'attack' },
    { id: 'capsLockLock', nameTH: 'กับดักอักษรใหญ่ (Caps Lock Trap)', nameEN: 'Caps Lock Trap', price: 350, icon: '🔠', descTH: 'บังคับให้พิมพ์เป็นตัวอักษรพิมพ์ใหญ่ทั้งหมด 10 วินาที (เกิด NameError)', descEN: 'Forces target to type in ALL CAPS.', type: 'attack' },
    { id: 'mirrorMode', nameTH: 'กระจกสลับฝั่ง (Mirror Mode)', nameEN: 'Mirror Mode', price: 500, icon: '🪞', descTH: 'สะท้อนหน้าจอเขียนโค้ดกลับด้านซ้าย-ขวาเป็นเวลา 12 วินาที', descEN: 'Horizontally flips target editor container.', type: 'attack' },
    { id: 'taxCollection', nameTH: 'เก็บภาษีคนรวย (Tax Collector)', nameEN: 'Tax Collector', price: 800, icon: '💸', descTH: 'ขโมยเงิน 20% จากผู้เล่นที่มี Survival Cash สูงสุดมาเป็นของคุณ', descEN: 'Steals 20% cash from wealthiest player.', type: 'buff' },
    { id: 'scoreMultiplier', nameTH: 'ตัวคูณคะแนน 2 เท่า (Score Booster)', nameEN: 'Score Booster', price: 650, icon: '⚡', descTH: 'คูณคะแนนที่จะได้รับในรอบปัจจุบันเป็น 2 เท่าเมื่อทำโจทย์สำเร็จ', descEN: 'Doubles current round score gain.', type: 'buff' },
    { id: 'screenDimmer', nameTH: 'แสงจ้าหน้าจอมืด (Screen Dimmer)', nameEN: 'Screen Dimmer', price: 400, icon: '🕶️', descTH: 'หรี่แสงหน้าจอกล่องพิมพ์โค้ดของเป้าหมายให้มืดลงเหลือ 10% นาน 15 วินาที', descEN: 'Dims target editor brightness to 10%.', type: 'attack' }
];

const ARCADE_TASKS = {
    ROUND_1: {
        round: 1,
        title: "ง่าย: เลขฟีโบนัชชี (Fibonacci)",
        desc: "เขียนฟังก์ชัน `fib(n)` เพื่อคืนค่าตัวเลขฟีโบนัชชีลำดับที่ n (รอบแรกวัดฝีมือเพียวๆ ไม่อนุญาตให้ใช้ไอเทม)",
        initialCode: "def fib(n):\n    if n <= 1:\n        return n\n    return fib(n-1) + fib(n-2)"
    },
    ROUND_2: {
        round: 2,
        title: "กลาง: ตรวจสอบแอนนาแกรม (Anagram)",
        desc: "เขียนฟังก์ชัน `is_anagram(s, t)` เพื่อตรวจสอบว่าข้อความสองชุดสลับตัวอักษรกันหรือไม่",
        initialCode: "def is_anagram(s, t):\n    return sorted(s) == sorted(t)"
    },
    ROUND_3: {
        round: 3,
        title: "ยาก: ผลรวมสองจำนวน (Two Sum)",
        desc: "กำหนดอาร์เรย์ตัวเลขและเป้าหมาย คืนค่าตำแหน่งของตัวเลข 2 ตัวที่บวกกันได้เท่ากับเป้าหมาย",
        initialCode: "def two_sum(nums, target):\n    seen = {}\n    for i, num in enumerate(nums):\n        diff = target - num\n        if diff in seen:\n            return [seen[diff], i]\n        seen[num] = i"
    }
};


// ==========================================================================
// Shop — charged against users.virtual_currency (the coins earned from every
// mode), taken from Person 1's branch. The version that used to live here spent
// sim_money out of simulation_saves, which went away with the simulation.
// ==========================================================================

// Every shop route answers on BOTH /api/shop/... and the bare /shop/... it was
// originally written as.
//
// /api is the real address, and the only one a deployed browser can rely on:
// the dev server proxies exactly /api and /uploads through to this process, and
// in production this process serves the front end and treats everything outside
// those two prefixes as a page route. A bare /shop/items therefore came back as
// index.html, and the shop page died on 'Unexpected token <' - HTML where JSON
// was expected - which is what a learner saw instead of the store.
//
// The bare paths stay so that anything still calling them (a bookmark, a script,
// a page not yet updated) keeps working rather than failing the same silent way.
const shopPath = (suffix) => [`/api/shop${suffix}`, `/shop${suffix}`];

app.get(shopPath('/items'), async (req, res) => {
    const { type } = req.query;
    let sql = `
        SELECT item_id, name, description, name_en, description_en, item_type AS type, price, asset_url, preview_image,
               effects AS preview_data, is_active AS is_available, rarity, set_key
        FROM shop_items
        WHERE is_active = 1 AND is_available = 1
    `;
    let params = [];
    if (type) {
        sql += ' AND item_type = ?';
        params.push(type);
    }
    sql += ' ORDER BY item_type, price ASC';
    try {
        const [items] = await db.execute(sql, params);
        items.forEach(i => {
            if (typeof i.preview_data === 'string') i.preview_data = JSON.parse(i.preview_data);
        });
        res.json(items);
    } catch (err) {
        res.status(500).json({ error: msg(req, 'shop.itemsLoadFailed') });
    }
});

app.get(shopPath('/inventory/:userId'), async (req, res) => {
    const { userId } = req.params;
    try {
        const [items] = await db.execute(`
            SELECT si.item_id, si.name, si.description, si.name_en, si.description_en,
                   si.item_type AS type, si.price, si.asset_url, si.preview_image,
                   si.effects AS preview_data, si.is_active AS is_available, ui.purchased_at
            FROM user_inventory ui
            JOIN shop_items si ON ui.item_id = si.item_id
            WHERE ui.user_id = ?
            ORDER BY ui.purchased_at DESC
        `, [userId]);
        items.forEach(i => {
            if (typeof i.preview_data === 'string') i.preview_data = JSON.parse(i.preview_data);
        });
        res.json(items);
    } catch (err) {
        res.status(500).json({ error: msg(req, 'shop.inventoryLoadFailed') });
    }
});

// Cosmetic sets: a theme, a profile frame and a cursor effect that belong
// together. shop_sets.price is the bundle price for the whole set; buying the
// three separately costs the sum of shop_items.price, which is deliberately more.
app.get(shopPath('/sets'), async (req, res) => {
    const { userId } = req.query;
    try {
        const [sets] = await db.execute(
            `SELECT set_key, name_th, name_en, description_th, description_en, price
               FROM shop_sets WHERE is_active = 1 ORDER BY set_key`
        );
        const [items] = await db.execute(
            `SELECT item_id, set_key, name, description, name_en, description_en, item_type AS type, price,
                    asset_url, preview_image, effects AS preview_data
               FROM shop_items
              WHERE is_active = 1 AND set_key IS NOT NULL
              ORDER BY set_key, price DESC`
        );

        // Which pieces this player already has, so the client can show what a set
        // would still cost them rather than only the sticker price.
        let owned = new Set();
        if (userId && Number(userId)) {
            const [rows] = await db.execute('SELECT item_id FROM user_inventory WHERE user_id = ?', [Number(userId)]);
            owned = new Set(rows.map(r => Number(r.item_id)));
        }

        const payload = sets.map((set) => {
            const setItems = items
                .filter(i => i.set_key === set.set_key)
                .map((i) => {
                    if (typeof i.preview_data === 'string') {
                        try { i.preview_data = JSON.parse(i.preview_data); } catch { i.preview_data = null; }
                    }
                    return { ...i, owned: owned.has(Number(i.item_id)) };
                });
            const individualTotal = setItems.reduce((sum, i) => sum + Number(i.price || 0), 0);
            const setPrice = Number(set.price || 0);
            const remaining = setItems.filter(i => !i.owned);
            const remainingTotal = remaining.reduce((sum, i) => sum + Number(i.price || 0), 0);
            return {
                ...set,
                price: setPrice,
                items: setItems,
                individual_total: individualTotal,
                savings: Math.max(0, individualTotal - setPrice),
                owned_count: setItems.length - remaining.length,
                // What this player would pay right now: the bundle discount applied
                // to just the pieces they are missing.
                price_for_user: individualTotal > 0
                    ? Math.ceil(setPrice * (remainingTotal / individualTotal))
                    : 0,
                fully_owned: remaining.length === 0,
            };
        });
        res.json(payload);
    } catch (err) {
        console.error('❌ /shop/sets error:', describeError(err));
        res.status(500).json({ error: msg(req, 'shop.setsLoadFailed') });
    }
});

// Buys every piece of a set the player does not already own, at the bundle rate.
// Owning part of a set does not forfeit the discount and is never charged twice:
// the price is the bundle price scaled to the share of the set still missing.
app.post(shopPath('/buy-set'), async (req, res) => {
    const { userId, setKey } = req.body || {};
    if (!userId || !setKey) {
        return res.status(400).json({ error: msg(req, 'shop.needSetKey') });
    }
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            'SELECT user_id, virtual_currency FROM users WHERE user_id = ? LIMIT 1 FOR UPDATE',
            [userId]
        );
        if (users.length === 0) {
            await connection.rollback();
            return res.status(401).json({ error: msg(req, 'common.signOutAndIn') });
        }

        const [sets] = await connection.execute(
            'SELECT set_key, name_th, price FROM shop_sets WHERE set_key = ? AND is_active = 1 LIMIT 1',
            [setKey]
        );
        if (sets.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: msg(req, 'shop.setNotFound') });
        }
        const set = sets[0];

        const [setItems] = await connection.execute(
            'SELECT item_id, name, price FROM shop_items WHERE set_key = ? AND is_active = 1',
            [setKey]
        );
        if (setItems.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: msg(req, 'shop.setEmpty') });
        }

        const [ownedRows] = await connection.execute(
            'SELECT item_id FROM user_inventory WHERE user_id = ?', [userId]
        );
        const owned = new Set(ownedRows.map(r => Number(r.item_id)));
        const missing = setItems.filter(i => !owned.has(Number(i.item_id)));
        if (missing.length === 0) {
            await connection.rollback();
            return res.status(400).json({ error: msg(req, 'shop.setComplete') });
        }

        const individualTotal = setItems.reduce((sum, i) => sum + Number(i.price || 0), 0);
        const missingTotal = missing.reduce((sum, i) => sum + Number(i.price || 0), 0);
        const price = individualTotal > 0
            ? Math.ceil(Number(set.price) * (missingTotal / individualTotal))
            : 0;

        const balance = Number(users[0].virtual_currency || 0);
        if (balance < price) {
            await connection.rollback();
            return res.status(400).json({ error: msg(req, 'shop.notEnoughCoins'), price, balance });
        }

        const nextBalance = balance - price;
        await connection.execute(
            'UPDATE users SET virtual_currency = ? WHERE user_id = ?', [nextBalance, userId]
        );
        for (const item of missing) {
            await connection.execute(
                'INSERT INTO user_inventory (user_id, item_id) VALUES (?, ?)', [userId, item.item_id]
            );
        }

        await connection.commit();
        const newAchievements = await evaluateAchievements(userId);
        return res.json({
            success: true,
            new_achievements: newAchievements,
            message: msg(req, 'shop.setBought', { name: set.name_th, count: missing.length }),
            set_key: setKey,
            purchased: missing.map(i => ({ item_id: i.item_id, name: i.name })),
            paid: price,
            saved: Math.max(0, missingTotal - price),
            virtual_currency: nextBalance,
        });
    } catch (err) {
        await connection.rollback();
        console.error('❌ /shop/buy-set error:', describeError(err));
        return res.status(500).json({ error: msg(req, 'shop.setBuyFailed') });
    } finally {
        connection.release();
    }
});

app.post(shopPath('/buy'), async (req, res) => {
    const { userId, itemId } = req.body;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // ตรวจสอบว่ามีสินค้านี้อยู่
        const [users] = await connection.execute(
            'SELECT user_id, virtual_currency FROM users WHERE user_id = ? LIMIT 1 FOR UPDATE',
            [userId]
        );
        if (users.length === 0) {
            await connection.rollback();
            return res.status(401).json({ error: msg(req, 'common.signOutAndIn') });
        }

        const [items] = await connection.execute(`
            SELECT item_id, name, description, item_type AS type, price, asset_url, preview_image,
                   effects AS preview_data, is_active AS is_available
            FROM shop_items
            WHERE item_id = ? AND is_active = 1 AND is_available = 1
        `, [itemId]);
        if (items.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: msg(req, 'shop.itemNotFound') });
        }
        const item = items[0];

        // ตรวจสอบว่าซื้อไปแล้วหรือยัง
        const [owned] = await connection.execute('SELECT * FROM user_inventory WHERE user_id = ? AND item_id = ?', [userId, itemId]);
        if (owned.length > 0) {
            await connection.rollback();
            return res.status(400).json({ error: msg(req, 'shop.alreadyOwned') });
        }

        // ตรวจสอบเงินใน simulation
        const price = Number(item.price);
        let nextVirtualCurrency = Number(users[0].virtual_currency || 0);
        if (price > 0) {
        const [saves] = await connection.execute('SELECT virtual_currency AS sim_money FROM users WHERE user_id = ? LIMIT 1', [userId]);
        if (saves.length === 0 || Number(saves[0].sim_money) < price) {
            await connection.rollback();
            return res.status(400).json({ error: msg(req, 'shop.notEnoughCoins') });
        }

        // หักเงินจาก simulation
        nextVirtualCurrency = Number(saves[0].sim_money) - price;
        await connection.execute(
            'UPDATE users SET virtual_currency = ? WHERE user_id = ?',
            [nextVirtualCurrency, userId]
        );
        // Person 1's version also wrote an EXPENSE row to financial_ledger here.
        // That table belonged to the simulation and has been dropped, so the
        // purchase is no longer double-booked anywhere.
        }

        // เพิ่มเข้า inventory
        await connection.execute('INSERT INTO user_inventory (user_id, item_id) VALUES (?, ?)', [userId, itemId]);

        await connection.commit();
        const newAchievements = await evaluateAchievements(userId);
        return res.json({
            success: true,
            new_achievements: newAchievements,
            message: msg(req, 'shop.itemBought', { name: item.name }),
            virtual_currency: nextVirtualCurrency,
        });
    } catch (err) {
        await connection.rollback();
        console.error('Shop buy error:', err);
        res.status(500).json({ error: msg(req, 'shop.buyFailed') });
    } finally {
        connection.release();
    }
});

app.post(shopPath('/equip'), async (req, res) => {
    const { userId, itemId, type } = req.body;

    // A profile picture is not equipped into a column - it becomes the avatar
    // through avatar_url, the single selector (docs/adr 0002). Equipping one from
    // the shop is the same act as choosing it in the profile picker.
    if (type === 'PROFILE_PICTURE') {
        if (!userId || !itemId) return res.status(400).json({ error: msg(req, 'shop.needItemId') });
        try {
            const avatar = await selectShopAvatar(Number(userId), Number(itemId));
            if (!avatar) return res.status(400).json({ error: msg(req, 'profile.avatarNotOwned') });
            return res.json({ success: true, avatar });
        } catch (err) {
            console.error('❌ equip PROFILE_PICTURE error:', describeError(err));
            return res.status(500).json({ error: msg(req, 'shop.equipPictureFailed') });
        }
    }

    const columnMap = {
        'THEME': 'equipped_theme_id',
        'MOUSE_EFFECT': 'equipped_mouse_effect_id',
        'PROFILE_FRAME': 'equipped_profile_frame_id',
        'PROFILE_BACKGROUND': 'equipped_profile_frame_id'
    };
    const column = columnMap[type];
    if (!column) return res.status(400).json({ error: msg(req, 'shop.badType') });

    try {
        // ตรวจสอบว่าเป็นเจ้าของ
        if (itemId) {
            const [owned] = await db.execute(`
                SELECT si.item_id
                FROM user_inventory ui
                JOIN shop_items si ON si.item_id = ui.item_id
                WHERE ui.user_id = ? AND ui.item_id = ? AND si.item_type = ? AND si.is_active = 1
            `, [userId, itemId, type]);
            if (owned.length === 0) return res.status(400).json({ error: msg(req, 'shop.itemNotOwned') });
        }

        const [result] = await db.execute(`UPDATE users SET ${column} = ? WHERE user_id = ?`, [itemId || null, userId]);
        if (result.affectedRows === 0) return res.status(404).json({ error: msg(req, 'profile.userNotFound') });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: msg(req, 'shop.equipFailed') });
    }
});

// Do not serve Arcade against a partially migrated schema.
app.use('/api/arcade', async (req, res, next) => {
  await db.ready;
  if (!db.arcadeReady) return res.status(503).json({ error: msg(req, 'arcade.unavailable') });
  next();
});

app.get('/api/arcade/items', async (req, res) => {
    try {
        const [dbItems] = await db.query(`SELECT item_id, item_code as id, name_th as nameTH, name_en as nameEN, desc_th as descTH, desc_en as descEN, price, icon, type FROM arcade_items ORDER BY item_id ASC`);
        res.json({ success: true, items: dbItems && dbItems.length > 0 ? dbItems : ARCADE_SHOP_ITEMS });
    } catch (err) {
        console.error('❌ GET /api/arcade/items error:', err.message);
        res.json({ success: true, items: ARCADE_SHOP_ITEMS });
    }
});

app.get('/api/arcade/tasks', async (req, res) => {
    try {
        const fields = 'task_id, difficulty, title_th, title_en, desc_th, desc_en, starter_code, hint_th, hint_en, test_cases';
        const [easyTasks] = await db.query(`SELECT ${fields} FROM arcade_tasks WHERE difficulty = 'easy' ORDER BY task_id ASC`);
        const [mediumTasks] = await db.query(`SELECT ${fields} FROM arcade_tasks WHERE difficulty = 'medium' ORDER BY task_id ASC`);
        const [hardTasks] = await db.query(`SELECT ${fields} FROM arcade_tasks WHERE difficulty = 'hard' ORDER BY task_id ASC`);
        // Only the worked examples leave the server; see arcade/public-task.js.
        const publicTask = publicArcadeTask;

        res.json({
            success: true,
            easy: (easyTasks || []).map(publicTask),
            medium: (mediumTasks || []).map(publicTask),
            hard: (hardTasks || []).map(publicTask),
            all_tasks: {
                easy_count: (easyTasks || []).length,
                medium_count: (mediumTasks || []).length,
                hard_count: (hardTasks || []).length
            }
        });
    } catch (err) {
        console.error('❌ GET /api/arcade/tasks error:', err.message);
        res.status(500).json({ error: msg(req, 'arcade.tasksLoadFailed') });
    }
});

app.post('/api/arcade/evaluate', (_req, res) => res.status(410).json({ error: msg(_req, 'arcade.evaluateGone') }));

// --- ARCADE ROOM MANAGEMENT ENDPOINTS ---


// Strips control characters and clamps length so player-entered room/user
// names can't break the room browser UI or bloat the DB. React already
// escapes rendered text so this isn't an XSS fix — it's the input-validation
// pass CLAUDE.md requires at every point that accepts player input.
function sanitizeName(raw, maxLen) {
    return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}



// Arcade's code judge: quality is always measured locally (ADR 0007); the local
// model, when LLM_BASE_URL/LLM_ADVICE_MODEL are set, only writes post-match advice.
// One instance shared by submissions, the round finalizer and the bots' answer
// banks (arcade/code-judge.js).
{
    const { arcadeCodeJudgeFromEnv, installArcadeCodeJudge } = require('./arcade/code-judge');
    const arcadeJudge = arcadeCodeJudgeFromEnv();
    installArcadeCodeJudge(arcadeJudge);
    if (arcadeJudge.enabled) console.log(`✅ คำแนะนำหลังแมตช์ Arcade ใช้โมเดลในเครื่อง: ${arcadeJudge.model} (คะแนนวัดในเครื่อง)`);
    else console.warn('ℹ️  LLM_BASE_URL/LLM_ADVICE_MODEL ว่าง - คำแนะนำหลังแมตช์ Arcade ใช้ผลตรวจในเครื่องแทน');
}

// Every match now draws its own problems instead of always serving the same
// three built-in tasks in the same order. Drawn ONCE here, when the host starts
// the match, and written to arcade_rooms.round_task_ids so the server (scaling
// bot scores by the round's test-case count) and every client (grading the
// player, showing the title and the starting code) all read one identical
// line-up. Letting each side roll its own would silently score bots against a
// problem nobody was asked to solve.
//
// Rounds 1-3 come from the room's chosen difficulty, or from easy+medium when
// it is 'default'. Round 4's pool follows arcadeConfig.finalePoolByDifficulty
// rather than always being `hard`: an easy room whose decider nobody could
// finish scored everyone equally at zero and so decided nothing.
// Sampling is without replacement, so a match never repeats a problem.
//
// The draw is also filtered against the room's own clock. Every task carries
// work_chars - how much of the answer a player still has to type once
// starter_code is on screen - and a problem that cannot be typed inside the
// round is not a challenge, it is a guaranteed zero for everyone. A Quick Mode
// room therefore draws from a genuinely smaller pool than a standard one,
// which is the intent rather than a side effect.

// Wallet and career totals already committed with RESULT. Achievement checks
// remain a separate best-effort feature, using durable account receipts.
async function evaluateArcadeAchievements(matchId) {
  const { recordArcadeAchievementRewards } = require('./arcade/match-rewards');
  const [players] = await db.query('SELECT user_id, user_name FROM arcade_reward_receipts WHERE match_id = ? ORDER BY user_id', [matchId]);
  for (const player of players) {
    const unlocked = await evaluateAchievements(player.user_id, player.user_name);
    await recordArcadeAchievementRewards(db, matchId, player.user_id, unlocked);
  }
}

const { settleDueArcadeRooms } = require('./arcade/match-ticker');

// Each due room advances one phase. A room-specific failure remains eligible
// for retry, while other rooms continue; connection-wide failures still reach
// the scheduler's backoff handler.
async function tickArcadeMatches() {
  if (!db.arcadeReady) return;
  const failures = await settleDueArcadeRooms({ db, afterMatchSettled: evaluateArcadeAchievements });
  for (const { roomId, error } of failures) {
    console.error('Arcade phase settlement failed for room ' + roomId + ':', describeError(error));
  }
}

// Turns anything thrown into a line worth reading. An Error with an empty
// message formats as "" under `${err.message}`, which is precisely how a
// database problem managed to print 2,336 log lines that named no cause at all.
function describeError(err) {
    if (!err) return 'unknown error (nothing was thrown)';
    if (typeof err === 'string') return err;
    const parts = [];
    if (err.name && err.name !== 'Error') parts.push(err.name);
    if (err.code) parts.push(`[${err.code}]`);
    parts.push(err.message && err.message.trim() ? err.message : `<no message> ${JSON.stringify(err)}`);
    if (err.sql) parts.push(`\n    sql: ${String(err.sql).slice(0, 200)}`);
    const frame = String(err.stack || '').split('\n')[1];
    if (frame) parts.push(`\n    at ${frame.trim()}`);
    return parts.join(' ');
}

// The tick is scheduled with a self-rearming setTimeout rather than
// setInterval, for two independent reasons.
//
// 1. BACK-OFF. setInterval fires regardless of whether the previous attempt
//    worked, so a database that went away turned this into a 1Hz error printer:
//    when postgres restarted underneath the server on 2026-08-18 it logged
//    56,492 identical failures before the process died, and the volume buried
//    the one line that said what had actually happened. The delay now doubles
//    on consecutive failures up to tickMaxBackoffMs and snaps back to normal on
//    the first success. Backing off costs nothing: while the database is
//    unreachable no phase can advance anyway, and because every deadline is a
//    stored timestamp rather than a countdown held in memory, one successful
//    tick after recovery picks up every room that came due in the meantime.
//
// 2. NO OVERLAPPING TICKS. setInterval does not wait for an async callback, so
//    a tick that ran long (many rooms, or a slow query) could still be inside
//    finalizeArcadePhase() when the next one started - and both would read the
//    same overdue room out of the SELECT above and finalize it twice, paying
//    out its score and cash twice. Re-arming only after the previous tick has
//    settled avoids redundant local work; the settlement transaction also
//    prevents duplicate round results across server processes.
const ARCADE_TICK_INTERVAL_MS = arcadeConfig.tickIntervalMs;
const ARCADE_TICK_MAX_BACKOFF_MS = arcadeConfig.tickMaxBackoffMs;
let arcadeTickFailures = 0;

function arcadeTickDelay() {
    if (arcadeTickFailures === 0) return ARCADE_TICK_INTERVAL_MS;
    // Exponent capped before the multiply so the intermediate cannot overflow
    // during a long outage; the min() is what actually bounds the wait.
    const grown = ARCADE_TICK_INTERVAL_MS * 2 ** Math.min(arcadeTickFailures, 10);
    return Math.min(grown, ARCADE_TICK_MAX_BACKOFF_MS);
}

async function runArcadeTick() {
    try {
        await tickArcadeMatches();
        if (arcadeTickFailures > 0) {
            console.log(`✅ Arcade match tick recovered after ${arcadeTickFailures} failed attempt(s) — back to ${ARCADE_TICK_INTERVAL_MS}ms`);
            arcadeTickFailures = 0;
        }
    } catch (err) {
        arcadeTickFailures += 1;
        // Log the first failure in full, then only at powers of two. An outage
        // lasting hours produces a couple of dozen lines instead of tens of
        // thousands, while still proving the server is alive and still trying.
        const isPowerOfTwo = (arcadeTickFailures & (arcadeTickFailures - 1)) === 0;
        if (isPowerOfTwo) {
            // describeError, not err.message: the old log printed err.message
            // alone, and the errors that actually occurred had an EMPTY
            // message, so the log filled with 2,336 lines reading
            // "Arcade match tick error:" and nothing after the colon.
            console.error(`❌ Arcade match tick failed (attempt ${arcadeTickFailures}, retrying in ${arcadeTickDelay()}ms): ${describeError(err)}`);
        }
    } finally {
        arcadeTickTimer = setTimeout(runArcadeTick, arcadeTickDelay());
        // Never let the retry timer be the reason the process cannot exit.
        if (arcadeTickTimer.unref) arcadeTickTimer.unref();
    }
}

let arcadeTickTimer;

// 1. Get joinable public rooms (status = 'WAITING')
require('./arcade/bot-api').installArcadeBots(app, db);

require('./arcade/lobby-api').installArcadeLobbyRoutes(app, db, sanitizeName);

// 2. Create new room: arcade/lobby-api.js

const { installArcadeRoomReads, publicParticipants } = require('./arcade/room-api');
installArcadeRoomReads(app, db);

// 5. Host updates room settings: arcade/lobby-api.js

const { installArcadeRoomMembership, leaveArcadeRoom } = require('./arcade/room-membership');
installArcadeRoomMembership(app, db);

const { installArcadeMatchStart } = require('./arcade/match-api');
installArcadeMatchStart(app, db);

require('./arcade/submission-api').installArcadeSubmissions(app, db);
require('./tutorials').installTutorials(app, db);

require('./arcade/shop-api').installArcadeShop(app, db);

// Step 5 — a player's own past matches, newest first, with every round they
// submitted. Scoped to one player for the same reason the in-match version is:
// handing out everyone's solutions would turn this into an answer key.
// Only finished matches appear (match_ended_at IS NOT NULL).

// Phase 8.2 — room chat and emoji reactions.
//
// Chat is refused during ROUND_* phases on purpose. Every player in a room is
// solving the SAME problem at the same time, so a live text channel mid-round
// is an answer-sharing channel; the lobby, the round summary and the shop
// intermission are where talking belongs. This is enforced here rather than by
// hiding the input client-side, since hiding a control is not a rule.
const ARCADE_CHAT_MAX_LEN = 300;
// Whitelisted reaction set. Emoji are stored as-is, so accepting arbitrary
// strings here would make this a free-form text channel that bypasses the
// round-phase rule above (and the length cap).
const ARCADE_CHAT_EMOJI = ['👍', '😂', '🔥', '😮', '😢', '👏', '😎', '😕'];
// Minimum gap between two messages from the same player, to stop one client
// from flooding a room's history (and everyone else's poll payload).
const ARCADE_CHAT_MIN_INTERVAL_MS = 700;
// Spectators: watch the survivors, guess the last one, cheer (Spec 0005 #24).
require('./arcade/spectator-api').installArcadeSpectators(app, db, { emojiSet: ARCADE_CHAT_EMOJI });

app.post('/api/arcade/rooms/:id/chat', async (req, res) => {
    try {
        const roomId = req.params.id;
        const { user_name, message, emoji } = req.body;
        if (!user_name) return res.status(400).json({ error: msg(req, 'chat.needUserName') });

        const [rooms] = await db.query(`SELECT phase FROM arcade_rooms WHERE room_id = ?`, [roomId]);
        if (!rooms || rooms.length === 0) return res.status(404).json({ error: msg(req, 'arcade.roomNotFound') });
        if (String(rooms[0].phase).startsWith('ROUND_')) {
            return res.status(400).json({ error: msg(req, 'chat.closedInRound') });
        }

        // Must actually be in the room — otherwise anyone who knows a room id
        // could post into a match they are not part of.
        const [participants] = await db.query(
            `SELECT id FROM arcade_participants WHERE room_id = ? AND user_name = ?`,
            [roomId, user_name]
        );
        if (!participants || participants.length === 0) {
            return res.status(403).json({ error: msg(req, 'chat.notInRoom') });
        }

        const isEmoji = typeof emoji === 'string' && emoji.length > 0;
        let cleanMessage = null;
        if (isEmoji) {
            if (!ARCADE_CHAT_EMOJI.includes(emoji)) {
                return res.status(400).json({ error: msg(req, 'arcade.badEmoji') });
            }
        } else {
            cleanMessage = sanitizeName(message, ARCADE_CHAT_MAX_LEN);
            if (!cleanMessage) return res.status(400).json({ error: msg(req, 'chat.empty') });
        }

        const [recent] = await db.query(
            `SELECT created_at FROM arcade_chat_messages
             WHERE room_id = ? AND user_name = ?
             ORDER BY id DESC LIMIT 1`,
            [roomId, user_name]
        );
        if (recent && recent.length > 0) {
            const last = new Date(String(recent[0].created_at).replace(' ', 'T') + 'Z').getTime();
            if (Number.isFinite(last) && Date.now() - last < ARCADE_CHAT_MIN_INTERVAL_MS) {
                return res.status(429).json({ error: msg(req, 'chat.tooFast') });
            }
        }

        await db.query(
            `INSERT INTO arcade_chat_messages (room_id, user_name, kind, message, emoji)
             VALUES (?, ?, ?, ?, ?)`,
            [roomId, user_name, isEmoji ? 'emoji' : 'text', cleanMessage, isEmoji ? emoji : null]
        );
        res.json({ success: true });
    } catch (err) {
        console.error('❌ POST /api/arcade/rooms/:id/chat error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

// Incremental fetch: clients pass the highest id they already hold, so a poll
// on a long-running room stays a small payload instead of re-sending history.
app.get('/api/arcade/rooms/:id/chat', async (req, res) => {
    try {
        const roomId = req.params.id;
        const since = parseInt(req.query.since, 10);
        const sinceId = Number.isFinite(since) && since > 0 ? since : 0;

        const [rows] = await db.query(
            `SELECT id, user_name, kind, message, emoji, created_at
             FROM arcade_chat_messages
             WHERE room_id = ? AND id > ?
             ORDER BY id ASC
             LIMIT 100`,
            [roomId, sinceId]
        );
        res.json({ success: true, messages: rows || [], emojiSet: ARCADE_CHAT_EMOJI });
    } catch (err) {
        console.error('❌ GET /api/arcade/rooms/:id/chat error:', err.message);
        res.status(500).json({ error: msg(req, 'common.serverError') });
    }
});

// Phase 8.3 — every round this player submitted in this room, for the
// "review your code" panel on the RESULT screen. Scoped to one player on
// purpose: a match is a competition, and handing everyone else's solutions to
// every player at the end would turn the RESULT screen into an answer key.

// Item attacks and effect snapshots are handled atomically by arcade/shop-api.js.

// The old POST /rooms/:id/judge-round is gone. It existed so the browser could
// fetch a quality score and fold it into a round score it computed itself;
// finalizeArcadePhase() does both now. Left in place it would have been an
// unauthenticated endpoint that runs a paid AI call on any code posted to it,
// with nothing in the product still calling it.

// ==========================================
// Stale-connection sweep: a real player who closes the tab, loses network,
// or crashes never calls /leave, so their row would otherwise sit in the
// room forever. GET /api/arcade/rooms/:id doubles as a ~2s heartbeat (see
// above), so anyone who hasn't been seen in staleParticipantSeconds is
// treated as disconnected. Explicit bot rows need no browser heartbeat.
// Runs every 20s.
//
// The window used to be a hardcoded 45s, which was below what a browser
// actually guarantees: Chrome throttles timers in a backgrounded tab to
// roughly one wake per minute, so a player who simply switched tabs during a
// round stopped heartbeating and got swept out of their own match (observed
// live on 2026-08-17 — a match was deleted mid-round this way). The value now
// comes from shared/arcadeConfig.json so client and server agree on it.
async function sweepStaleArcadeParticipants() {
    if (!db.arcadeReady) return;
    try {
        const [stale] = await db.query(
            `SELECT room_id, user_name FROM arcade_participants
             WHERE last_seen < CURRENT_TIMESTAMP - (? || ' seconds')::interval
               AND participant_kind = 'human'`,
            [arcadeConfig.staleParticipantSeconds]
        );
        for (const row of stale || []) {
            await leaveArcadeRoom(db, row.room_id, row.user_name);
        }

        // A room where every remaining participant is a bot has no human left
        // to host or play it out — clean it up instead of leaving it to sit
        // in the room list forever.
        const [botOnlyRooms] = await db.query(`
            SELECT room_id FROM arcade_participants
            GROUP BY room_id
            HAVING COUNT(*) FILTER (WHERE participant_kind = 'human') = 0
        `);
        for (const row of botOnlyRooms || []) {
            await db.query(`DELETE FROM arcade_rooms WHERE room_id = ?`, [row.room_id]);
        }
    } catch (err) {
        // Rethrown rather than swallowed here: runArcadeSweep() owns the
        // logging and the back-off, and it can only do that if it is told.
        throw err;
    }
}
// Scheduled the same way as the match tick, and for the same two reasons —
// see the comment above runArcadeTick(). Its own failure counter, so a sweep
// problem cannot slow the match clock or vice versa.
const ARCADE_SWEEP_INTERVAL_MS = 20000;
let arcadeSweepFailures = 0;

async function runArcadeSweep() {
    try {
        await sweepStaleArcadeParticipants();
        if (arcadeSweepFailures > 0) {
            console.log(`✅ Arcade stale-room sweep recovered after ${arcadeSweepFailures} failed attempt(s)`);
            arcadeSweepFailures = 0;
        }
    } catch (err) {
        arcadeSweepFailures += 1;
        if ((arcadeSweepFailures & (arcadeSweepFailures - 1)) === 0) {
            console.error(`❌ Arcade stale-room sweep failed (attempt ${arcadeSweepFailures}): ${describeError(err)}`);
        }
    } finally {
        const grown = ARCADE_SWEEP_INTERVAL_MS * 2 ** Math.min(arcadeSweepFailures, 10);
        const delay = arcadeSweepFailures === 0
            ? ARCADE_SWEEP_INTERVAL_MS
            : Math.min(grown, ARCADE_TICK_MAX_BACKOFF_MS);
        const timer = setTimeout(runArcadeSweep, delay);
        if (timer.unref) timer.unref();
    }
}

let arcadeSweepTimer;

// Step 5 — round history is no longer bounded by its room's lifetime (the
// cascading FK was dropped so players can review past matches), so it needs an
// explicit bound or it grows without limit. Each player keeps their most
// recent roundHistoryKeepMatchesPerPlayer matches; everything older goes.
// Deliberately per-player rather than a global row cap or a time window, so a
// rarely-playing user doesn't lose their history just because someone else
// played a lot this week.
async function sweepArcadeRoundHistory() {
    try {
        const keep = arcadeConfig.roundHistoryKeepMatchesPerPlayer;
        await db.query(
            `DELETE FROM arcade_round_history
             WHERE id IN (
                 SELECT id FROM (
                     SELECT id, DENSE_RANK() OVER (PARTITION BY user_name ORDER BY match_id DESC) AS match_rank
                     FROM arcade_round_history
                 ) ranked
                 WHERE match_rank > ?
             )`,
            [keep]
        );
    } catch (err) {
        console.error('❌ Arcade round-history retention sweep error:', err.message);
    }
}
let arcadeHistoryTimer;
let backgroundJobsStarted = false;

// Database workers must not race the migration transaction. Start them only
// after the startup gate has proved the schema is complete.
const startBackgroundJobs = () => {
    if (backgroundJobsStarted) return;
    backgroundJobsStarted = true;

    arcadeTickTimer = setTimeout(runArcadeTick, ARCADE_TICK_INTERVAL_MS);
    arcadeSweepTimer = setTimeout(runArcadeSweep, ARCADE_SWEEP_INTERVAL_MS);
    // Hourly: this trims history, not live match state, so it has no reason to
    // run on the same cadence as the presence sweep above.
    arcadeHistoryTimer = setInterval(sweepArcadeRoundHistory, 60 * 60 * 1000);

    for (const timer of [arcadeTickTimer, arcadeSweepTimer, arcadeHistoryTimer]) {
        if (timer.unref) timer.unref();
    }

};

// ==========================================
// 8. Start Server & Simulation Engine
// ==========================================

// PORT comes from the environment because hosts assign it - most container
// platforms hand the process a port and expect it to listen there. 3001 stays
// as the local-development default so nothing needs a .env to run.
const PORT = Number(process.env.PORT) || 3001;

app.put('/api/admin/users/:id/ban', async (req, res) => {
    try {
        const hours = Math.max(1, Number(req.body?.hours || 24));
        await db.execute(
            'UPDATE users SET is_banned = 1, ban_until = DATE_ADD(NOW(), INTERVAL ? HOUR) WHERE user_id = ?',
            [hours, req.params.id]
        );
        res.json({ message: 'Account banned' });
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.put('/api/admin/users/:id/delete', async (req, res) => {
    try {
        await db.execute(
            'UPDATE users SET is_deleted = 1, deleted_at = CURRENT_TIMESTAMP WHERE user_id = ?',
            [req.params.id]
        );
        res.json({ message: 'Account deleted' });
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.put('/api/admin/users/:id/recover', async (req, res) => {
    try {
        await db.execute(
            'UPDATE users SET is_deleted = 0, deleted_at = NULL, is_banned = 0, ban_until = NULL WHERE user_id = ?',
            [req.params.id]
        );
        res.json({ message: 'Account recovered' });
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.get('/api/dashboard/stats', async (_req, res) => {
    try {
        await schemaOnce(ensureUserPresenceSchema);
        const [[totalUsersRow]] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM users
             WHERE role != 'admin' AND COALESCE(is_deleted, 0) = 0`
        );
        const [[totalSubmissionsRow]] = await db.execute(
            `SELECT COUNT(*) AS count
             FROM exercise_submissions`
        );
        const [onlineUsers] = await db.execute(
            `SELECT
                u.user_id,
                u.username,
                up.mode,
                up.last_seen
             FROM user_presence up
             JOIN users u ON u.user_id = up.user_id
             WHERE u.role != 'admin'
               AND COALESCE(u.is_deleted, 0) = 0
               AND up.last_seen >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
             ORDER BY up.last_seen DESC`
        );
        const currentModeCounts = onlineUsers.reduce((counts, user) => {
            const mode = ['online', 'competitive', 'arcade', 'story', 'solo'].includes(String(user.mode || '').toLowerCase())
                ? 'online'
                : 'learn';
            counts[mode] = (counts[mode] || 0) + 1;
            return counts;
        }, { learn: 0, online: 0 });

        res.json({
            totalUsers: Number(totalUsersRow?.count || 0),
            activeUsers: onlineUsers.length,
            onlineUsers,
            totalSubmissions: Number(totalSubmissionsRow?.count || 0),
            modes: {
                learn: currentModeCounts.learn,
                online: currentModeCounts.online,
            },
        });
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.get('/api/dashboard/recent-activities', async (_req, res) => {
    try {
        await schemaOnce(ensureUserPresenceSchema);
        const [rows] = await db.execute(
            `SELECT *
             FROM (
                SELECT
                    u.user_id,
                    u.username,
                    'presence' AS type,
                    'กำลังใช้งานอยู่' AS title,
                    COALESCE(up.activity_label, 'ใช้งานเว็บไซต์') AS description,
                    up.mode AS mode,
                    up.last_seen AS created_at
                FROM user_presence up
                JOIN users u ON u.user_id = up.user_id
                WHERE up.last_seen >= DATE_SUB(NOW(), INTERVAL 2 MINUTE)
                  AND u.role != 'admin'
                  AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'signup' AS type,
                    'สมัครสมาชิกใหม่' AS title,
                    'เข้าร่วม PySim แล้ว' AS description,
                    'account' AS mode,
                    u.created_at AS created_at
                FROM users u
                WHERE u.role != 'admin' AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'lesson_complete' AS type,
                    'เรียนจบบทเรียน' AS title,
                    COALESCE(l.title, CONCAT('บทเรียน #', lqa.lesson_id)) AS description,
                    'learn' AS mode,
                    lqa.completed_at AS created_at
                FROM lesson_quiz_attempts lqa
                JOIN users u ON u.user_id = lqa.user_id
                LEFT JOIN lessons l ON l.lesson_id = lqa.lesson_id
                WHERE u.role != 'admin' AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'exercise_complete' AS type,
                    'ทำแบบฝึกหัดสำเร็จ' AS title,
                    COALESCE(e.title, CONCAT('แบบฝึกหัด #', es.exercise_id)) AS description,
                    'learn' AS mode,
                    es.submitted_at AS created_at
                FROM exercise_submissions es
                JOIN users u ON u.user_id = es.user_id
                LEFT JOIN exercises e ON e.exercise_id = es.exercise_id
                WHERE es.is_passed = 1
                  AND u.role != 'admin'
                  AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'mini_game_complete' AS type,
                    'จบมินิเกม' AS title,
                    COALESCE(mge.title, l.title, CONCAT('มินิเกม #', p.exercise_id)) AS description,
                    'mini-game' AS mode,
                    p.updated_at AS created_at
                FROM mini_game_user_exercise_progress p
                JOIN users u ON u.user_id = p.user_id
                LEFT JOIN mini_game_exercises mge ON mge.exercise_id = p.exercise_id
                LEFT JOIN lessons l ON l.lesson_id = mge.lesson_id
                WHERE p.is_completed = 1
                  AND u.role != 'admin'
                  AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'active_task' AS type,
                    'กำลังทำโจทย์ AI' AS title,
                    lat.title AS description,
                    lat.mode AS mode,
                    lat.updated_at AS created_at
                FROM learning_ai_tasks lat
                JOIN users u ON u.user_id = lat.user_id
                WHERE lat.status = 'ACTIVE'
                  AND u.role != 'admin'
                  AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'online_room' AS type,
                    'เข้าห้องออนไลน์' AS title,
                    COALESCE(gr.room_name, CONCAT('ห้อง #', rp.room_id)) AS description,
                    'online' AS mode,
                    rp.joined_at AS created_at
                FROM room_participants rp
                JOIN users u ON u.user_id = rp.user_id
                LEFT JOIN game_rooms gr ON gr.room_id = rp.room_id
                WHERE u.role != 'admin'
                  AND COALESCE(u.is_deleted, 0) = 0

                UNION ALL

                SELECT
                    u.user_id,
                    u.username,
                    'arcade' AS type,
                    'เล่น Arcade Battle Royale' AS title,
                    CONCAT('รอบที่ ', h.round_num, ' — ได้ ', h.pass_count, '/', h.total_count, ' เทสต์') AS description,
                    'arcade' AS mode,
                    h.created_at AS created_at
                FROM arcade_round_history h
                JOIN users u ON u.username = h.user_name
                WHERE u.role != 'admin'
                  AND COALESCE(u.is_deleted, 0) = 0
             ) activities
             WHERE created_at IS NOT NULL
             ORDER BY created_at DESC
             LIMIT 12`
        );

        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.get('/api/user-stats/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const [rows] = await db.execute(
            'SELECT user_id, username, level, xp, virtual_currency FROM users WHERE user_id = ?',
            [userId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: msg(req, 'stats.userNotFound') });
        }

        res.json(rows[0]);
    } catch (error) {
        logRouteError('GET /api/user-stats', error);
        res.status(500).json({ error: msg(req, 'stats.loadFailed') });
    }
});

app.get('/api/exercises/:lessonId', async (req, res) => {
    try {
        await ensureLessonExercisesSeeded();
        const { lessonId } = req.params;
        await ensureLessonExerciseExists(lessonId);
        if (lessonId === 'list' || lessonId === 'progress') {
            return res.status(404).json({ error: msg(req, 'exercise.routeNotFound') });
        }
        if (await refuseLockedLesson(req, res, lessonId)) return;

        const [rows] = await db.execute(
            `SELECT exercise_id, lesson_id, title, description, title_en, description_en, starter_code, xp_reward, currency_reward
             FROM exercises
             WHERE lesson_id = ?
             ORDER BY exercise_id ASC
             LIMIT 1`,
            [lessonId]
        );

        if (rows.length === 0) {
            return res.json({ success: false, message: msg(req, 'exercise.noneForLesson') });
        }

        const exercise = rows[0];
        res.json({
            success: true,
            exercise: {
                exercise_id: exercise.exercise_id,
                title: exercise.title,
                description: exercise.description,
                // English half of the same problem; the client falls back to the
                // Thai field when a problem has not been translated yet.
                title_en: exercise.title_en,
                description_en: exercise.description_en,
                initial_code: exercise.starter_code,
                starter_code: exercise.starter_code,
                xp_reward: exercise.xp_reward,
                currency_reward: exercise.currency_reward,
            },
        });
    } catch (err) {
        logRouteError('❌ Exercise fallback error:', err);
        res.status(500).json({ error: describeError(err) });
    }
});

app.get('/api/exercises/list/:lessonId', async (req, res) => {
    try {
        if (await refuseLockedLesson(req, res, req.params.lessonId)) return;
        const [rows] = await db.execute(
            `SELECT e.exercise_id, e.lesson_id, e.title, e.description, e.title_en, e.description_en,
                    e.starter_code, e.xp_reward, e.currency_reward
               FROM exercises e WHERE e.lesson_id = ? ORDER BY e.exercise_id ASC`,
            [req.params.lessonId]
        );

        const [files] = await db.execute(
            `SELECT ef.* FROM exercises_files ef 
             JOIN exercises e ON ef.exercise_id = e.exercise_id 
             WHERE e.lesson_id = ?`,
            [req.params.lessonId]
        );

        const result = rows.map(exercise => ({
            ...exercise,
            // รวมโครงสร้างไฟล์ให้มีทั้งชื่อและเนื้อหา
            files: [
                { name: "main.py", content: exercise.starter_code || "" },
                ...files
                    .filter(f => f.exercise_id === exercise.exercise_id)
                    .map(f => ({ name: f.file_name, content: f.file_content || "" }))
            ]
        }));

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: msg(req, 'exercise.listFailed') });
    }
});

app.get('/api/exercises/progress/:lessonId/:userId', async (req, res) => {
    if (Number(req.params.userId) !== Number(req.player?.user_id)) {
        return res.status(403).json({ error: msg(req, 'common.ownAccountOnly') });
    }
    try {
        await ensureLessonExercisesSeeded();
        await ensureLessonExerciseExists(req.params.lessonId);
        const { lessonId, userId } = req.params;
        const [rows] = await db.execute(
            `SELECT es.exercise_id,
                    es.is_passed,
                    COALESCE(es.submitted_code, '') AS latest_submitted_code
             FROM exercise_submissions es
             JOIN exercises e ON es.exercise_id = e.exercise_id
             WHERE e.lesson_id = ? AND es.user_id = ?`,
            [lessonId, userId]
        );
        res.json(rows);
    } catch (err) {
        try {
            const { lessonId, userId } = req.params;
            const [rows] = await db.execute(
                `SELECT es.exercise_id,
                        es.is_passed,
                        '' AS latest_submitted_code
                 FROM exercise_submissions es
                 JOIN exercises e ON es.exercise_id = e.exercise_id
                 WHERE e.lesson_id = ? AND es.user_id = ?`,
                [lessonId, userId]
            );
            res.json(rows);
        } catch (_) {
            res.json([]);
        }
    }
});

app.post('/api/exercises/:exerciseId/submit', protectLearningWrites, async (req, res) => {
    const { exerciseId } = req.params;
    const { user_id, submitted_code } = req.body || {};

    if (!user_id) {
        return res.status(400).json({ error: msg(req, 'common.snakeUserIdRequired') });
    }

    try {
        await ensureLessonExercisesSeeded();
        const [exerciseLessonRows] = await db.execute(
            'SELECT lesson_id FROM exercises WHERE exercise_id = ?',
            [exerciseId]
        );
        if (exerciseLessonRows.length > 0) {
            if (await refuseLockedLesson(req, res, exerciseLessonRows[0].lesson_id)) return;
            await ensureLessonExerciseExists(exerciseLessonRows[0].lesson_id);
        }
        const [exerciseRows] = await db.execute(
            'SELECT xp_reward, currency_reward FROM exercises WHERE exercise_id = ?',
            [exerciseId]
        );

        if (exerciseRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'exercise.notFound') });
        }

        // Run the submitted code before paying for it. This endpoint used to set
        // is_passed = true for every request without looking at the code at all.
        const [problemRows] = await db.execute(
            `SELECT p.problem_id, p.test_kind, p.test_cases, p.solution_code, p.starter_code, p.is_auto_gradable
               FROM problem_modes m JOIN problems p ON p.problem_id = m.problem_id
              WHERE m.mode = 'lesson' AND m.entry_id = ?`,
            [exerciseId]
        );
        const verdict = await judgeLearnerSubmission({
            problem: problemRows[0],
            code: submitted_code,
            lang: requestLang(req),
        });
        if (!verdict.accepted) {
            return res.status(400).json({
                error: msg(req, 'exercise.notAllPassed'),
                detail: msg(req, 'exercise.passedOf', { passed: verdict.passedCount ?? 0, total: verdict.totalCount ?? 0 }),
                passed: verdict.passedCount ?? 0,
                total: verdict.totalCount ?? 0,
                ...publicFailureFeedback(verdict, requestLang(req)),
            });
        }

        const rewardXp = Number(exerciseRows[0].xp_reward || 50);
        const rewardCoins = Number(exerciseRows[0].currency_reward || 10);

        if (isGuestUserId(user_id)) {
            return res.json({
                success: true,
                xp_reward: 0,
                currency_reward: 0,
                alreadyPassed: false,
                user: buildGuestUserSnapshot({ userId: user_id }),
            });
        }

        // The "already passed?" read, the submission write and the payout run
        // with the player's row held, so two correct submits at once pay once.
        const outcome = await withPlayerLocked(user_id, async (connection) => {
            const [existing] = await connection.execute(
                `SELECT submission_id, is_passed
                 FROM exercise_submissions
                 WHERE user_id = ? AND exercise_id = ?
                 ORDER BY submission_id DESC
                 LIMIT 1`,
                [user_id, exerciseId]
            );
            const alreadyPassed = Boolean(existing[0]?.is_passed);
            const existingSubmissionId = existing[0]?.submission_id || null;

            if (existingSubmissionId) {
                await connection.execute(
                    `UPDATE exercise_submissions
                     SET submitted_code = ?, is_passed = 1, submitted_at = CURRENT_TIMESTAMP
                     WHERE submission_id = ?`,
                    [submitted_code || '', existingSubmissionId]
                );
            } else {
                await connection.execute(
                    `INSERT INTO exercise_submissions (user_id, exercise_id, submitted_code, is_passed, score)
                     VALUES (?, ?, ?, 1, 100)`,
                    [user_id, exerciseId, submitted_code || '']
                );
            }

            if (alreadyPassed) {
                const [userRows] = await connection.execute(
                    'SELECT user_id, username, level, xp, virtual_currency FROM users WHERE user_id = ? LIMIT 1',
                    [user_id]
                );
                return { alreadyPassed, user: userRows[0] || null };
            }
            return { alreadyPassed, user: await applyXpRewardToUser(connection, user_id, rewardXp, rewardCoins) };
        });

        if (!outcome) {
            return res.status(404).json({ error: msg(req, 'profile.userNotFound') });
        }
        if (outcome.alreadyPassed) {
            return res.json({
                success: true,
                alreadyPassed: true,
                xp_reward: 0,
                currency_reward: 0,
                user: outcome.user,
            });
        }
        const updatedUser = outcome.user;

        // Anything that can move an achievement metric checks afterwards.
        const newAchievements = await evaluateAchievements(user_id);

        res.json({
            success: true,
            new_achievements: newAchievements,
            xp_reward: rewardXp,
            currency_reward: rewardCoins,
            user: updatedUser,
        });
    } catch (err) {
        logRouteError('❌ Exercise submit error:', err);
        res.status(500).json({ error: describeError(err) });
    }
});

app.get('/api/lessons/:lessonId/exercise', async (req, res) => {
    try {
        if (await refuseLockedLesson(req, res, req.params.lessonId)) return;
        await ensureLessonExercisesSeeded();
        await ensureLessonExerciseExists(req.params.lessonId);
        const [rows] = await db.execute(
            `SELECT exercise_id, lesson_id, title, description, title_en, description_en, starter_code, xp_reward, currency_reward
             FROM exercises
             WHERE lesson_id = ?
             LIMIT 1`,
            [req.params.lessonId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ message: msg(req, 'exercise.noneForLesson') });
        }

        res.json(rows[0]);
    } catch (err) {
        logRouteError('❌ Lesson exercise error:', err);
        res.status(500).json({ error: describeError(err) });
    }
});

// The picture mini game (docs/superpowers/specs/2026-12-10-picture-minigame-design.md).
require('./pictureRoutes').registerPictureRoutes(app, {
    db, applyXpRewardToUser, evaluateAchievements, isGuestUserId, logRouteError,
});
// Picture creations (docs/superpowers/specs/2026-12-11-picture-creations-design.md).
require('./pictureCreationRoutes').registerPictureCreationRoutes(app, {
    db, applyXpRewardToUser, evaluateAchievements, isGuestUserId, logRouteError,
});

app.get('/api/mini-game/modules', async (_req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT l.lesson_id AS module_id,
                    l.lesson_id,
                    l.title,
                    NULL AS description,
                    l.order_index AS order_index,
                    1 AS is_active
             FROM lessons l
             JOIN mini_game_exercises e ON e.lesson_id = l.lesson_id AND e.is_active = 1
             LEFT JOIN modules m ON m.module_id = l.module_id
             GROUP BY l.lesson_id, l.title, l.order_index, l.module_id, m.order_index
             -- Chapter order first: order_index restarts in every chapter (bug M1).
             ORDER BY COALESCE(m.order_index, 0) ASC, l.module_id ASC, l.order_index ASC, l.lesson_id ASC`
        );
        res.json(rows);
    } catch (err) {
        logRouteError('MiNi Game lessons list error:', err);
        res.status(500).json({ error: describeError(err) });
    }
});

app.get('/api/mini-game/modules/:moduleId', async (req, res) => {
    try {
        const lessonId = Number(req.params.moduleId);
        if (!lessonId) {
            return res.status(400).json({ error: msg(req, 'minigame.badLessonId') });
        }
        if (await refuseLockedLesson(req, res, lessonId)) return;

        const [miniGameRows] = await db.execute(
            `SELECT exercise_id
             FROM mini_game_exercises
             WHERE lesson_id = ? AND is_active = 1
             LIMIT 1`,
            [lessonId]
        );
        if (miniGameRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'minigame.lessonNotFound') });
        }

        // ถ้ามีข้อมูลใน cache และยังไม่หมดอายุ (2 วินาที) ให้คืนทันที
        const cached = _miniGameModuleCache.get(lessonId);
        if (cached && Date.now() - cached.ts < 2000) {
            return res.json(cached.data);
        }

        const [lessonRows] = await db.execute(
            `SELECT lesson_id,
                    title,
                    NULL AS description,
                    order_index AS sort_order,
                    1 AS is_active
             FROM lessons
             WHERE lesson_id = ?
             LIMIT 1`,
            [lessonId]
        );

        if (lessonRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'minigame.lessonNotFound') });
        }

        // หมายเหตุ: ตาราง mini_game_exercises ไม่มีคอลัมน์ required_syntax_json,
        // required_vars_json, success_message, scene_background_image จริง ๆ
        // (เช็คจาก schema แล้ว) ค่าด้านล่างจึงเป็นค่า default ที่ derive จากข้อมูลจริง
        // (title) เท่าที่ทำได้ ถ้าต้องการให้แก้ไขค่าพวกนี้ผ่าน phpMyAdmin ได้
        // ต้อง ALTER TABLE เพิ่มคอลัมน์เหล่านี้ก่อน แล้วเปลี่ยนมาดึงจากคอลัมน์จริงแทน
        const [exerciseRows] = await db.execute(
            `SELECT exercise_id AS mini_game_module_id,
                    exercise_id,
                    lesson_id AS module_id,
                    lesson_id,
                    title,
                    title_en,
                    exercise_order AS order_index,
                    xp_reward AS reward_xp,
                    currency_reward AS reward_coins,
                    description AS hint,
                    description_en AS hint_en,
                    starter_code,
                    CASE
                        WHEN LOWER(title) LIKE '%comment%' OR title LIKE '%คอมเมน%'
                        THEN JSON_ARRAY('#', 'print')
                        ELSE JSON_ARRAY('print')
                    END AS required_syntax_json,
                    JSON_ARRAY() AS required_vars_json,
                    test_cases_json,
                    '' AS success_message,
                    '/data_MiNiGame/locations/classroom.png' AS scene_background_image,
                    1 AS is_active
             FROM mini_game_exercises
             WHERE lesson_id = ?
             ORDER BY CAST(exercise_order AS UNSIGNED) ASC, exercise_order ASC, exercise_id ASC`,
            [lessonId]
        );

        if (exerciseRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'minigame.noExercises') });
        }
        // success_message stays empty on purpose: this module is cached for every
        // learner, so it carries no language-specific text. The page words a pass
        // itself (miniGame.subtopicDone), in the language it is showing now.

        // exercise_id ของด่านทั้งหมดในบทเรียนนี้ ใช้กรอง dialogue/ไฟล์เสริมต่อ
        const targetExerciseIds = exerciseRows.map((row) => row.exercise_id);
        const placeholder = targetExerciseIds.length > 0 ? targetExerciseIds.map(() => '?').join(',') : 'NULL';
        const queryValues = targetExerciseIds.length > 0 ? targetExerciseIds : [];

        // English columns exist only after the content-en migration; absent
        // ones are left out of the SELECT and the page shows Thai.
        const dialogueEn = await enSelect(db, 'mini_game_dialogues', ['dialogue_text_en'], 'd');
        const locationEn = (await enSelect(db, 'mini_game_locations', ['name_en', 'description_en'], 'l'))
            .replace(/l\.(name_en|description_en)/g, 'l.$1 AS location_$1');
        const npcEn = (await enSelect(db, 'mini_game_npcs', ['name_en', 'description_en'], 'n'))
            .replace(/n\.(name_en|description_en)/g, 'n.$1 AS npc_$1');
        const worldEn = locationEn + npcEn;
        const [dialogueRows] = await db.execute(
            `SELECT d.dialogue_id,
                    d.exercise_id AS mini_game_module_id,
                    d.exercise_id,
                    d.dialogue_order AS step_index,
                    COALESCE(n.npc_key, 'system') AS speaker,
                    d.dialogue_text${dialogueEn},
                    d.npc_emotion AS emotion,
                    COALESCE(d.dialogue_phase, 'pre_submit') AS dialogue_phase,
                    COALESCE(d.branch_key, 'default') AS branch_key,
                    n.avatar_asset_url,
                    l.bg_image_url,
                    l.location_key,
                    l.name AS location_name${worldEn}
             FROM mini_game_dialogues d
             LEFT JOIN mini_game_npcs n ON n.npc_id = d.npc_id
             LEFT JOIN mini_game_locations l ON l.location_id = d.location_id
             WHERE d.exercise_id IN (${placeholder})
             ORDER BY d.exercise_id ASC, d.dialogue_order ASC, d.dialogue_id ASC`,
            queryValues
        );

        // End-dialogue rows are not attached to a mini-game exercise. Older
        // databases stored exercise_id as NULL; the newer database uses 0.
        const [endDialogueRows] = await db.execute(
            `SELECT d.dialogue_id,
                    d.exercise_id,
                    d.exercise_order,
                    d.dialogue_order AS step_index,
                    COALESCE(n.npc_key, 'system') AS speaker,
                    d.dialogue_text${dialogueEn},
                    d.npc_emotion AS emotion,
                    COALESCE(d.dialogue_phase, 'pre_submit') AS dialogue_phase,
                    COALESCE(d.branch_key, 'default') AS branch_key,
                    n.avatar_asset_url,
                    l.bg_image_url,
                    l.location_key,
                    l.name AS location_name${worldEn}
             FROM mini_game_dialogues d
             LEFT JOIN mini_game_npcs n ON n.npc_id = d.npc_id
             LEFT JOIN mini_game_locations l ON l.location_id = d.location_id
             WHERE d.lesson_id = ?
               AND (d.exercise_id IS NULL OR d.exercise_id = 0)
               AND (d.exercise_order = 'end' OR d.branch_key = 'end')
             ORDER BY d.dialogue_order ASC, d.dialogue_id ASC`,
            [lessonId]
        );

        // ดึงไฟล์เสริมของแต่ละด่าน (data.txt, math_util.py, ฯลฯ) เพื่อให้ MiNi_Game.jsx
        // ดึงไฟล์มาแสดงเป็นแท็บได้เหมือนกับ ExercisePage.jsx
        let miniGameFileRows = [];
        if (targetExerciseIds.length > 0) {
            const [fileRows] = await db.execute(
                `SELECT file_id, exercise_id, file_name, file_content
                 FROM mini_game_exercises_files
                 WHERE exercise_id IN (${placeholder})`,
                queryValues
            );
            miniGameFileRows = fileRows;
        }

        const choiceEn = await enSelect(db, 'mini_game_choices', ['choice_text_en'], 'c');
        const [choiceRows] = await db.execute(
            `SELECT c.choice_id, c.dialogue_id, c.choice_text${choiceEn},
                    c.next_dialogue_id, c.next_branch_key, c.choice_order
             FROM mini_game_choices c
             JOIN mini_game_dialogues d ON d.dialogue_id = c.dialogue_id
             WHERE d.exercise_id IN (${placeholder})
             ORDER BY c.dialogue_id ASC, c.choice_order ASC, c.choice_id ASC`,
            queryValues
        );

        // Normalize ids because PostgreSQL may return them as numbers or strings.
        // A strict Map lookup would otherwise silently omit dialogues/choices.
        // 1. จัดกลุ่มบทสนทนาตาม exercise_id ไว้ล่วงหน้า (สแกนรอบเดียวจบ)
        const dialogueMap = new Map();
        dialogueRows.forEach((d) => {
            const key = String(d.exercise_id);
            if (!dialogueMap.has(key)) dialogueMap.set(key, []);
            dialogueMap.get(key).push(d);
        });

        // 2. จัดกลุ่มตัวเลือกตาม dialogue_id ไว้ล่วงหน้า (สแกนรอบเดียวจบ)
        const choiceMap = new Map();
        choiceRows.forEach((c) => {
            const key = String(c.dialogue_id);
            if (!choiceMap.has(key)) choiceMap.set(key, []);
            choiceMap.get(key).push(c);
        });

        // 3. ประกอบร่างข้อมูลรอบเดียวเสร็จ ไม่ต้องลูปกรองซ้ำซ้อน
        const subtopics = exerciseRows.map((row) => {
            const { test_cases_json: _privateTests, ...publicRow } = row;
            const currentDialogues = dialogueMap.get(String(row.exercise_id)) || [];
            const allChoicesForExercise = [];

            const dialogues = currentDialogues.map((dialogue) => {
                const choices = choiceMap.get(String(dialogue.dialogue_id)) || [];
                allChoicesForExercise.push(...choices);
                return {
                    ...dialogue,
                    choices
                };
            });

            const extraFiles = miniGameFileRows
                .filter((f) => String(f.exercise_id) === String(row.exercise_id))
                .map((f) => ({ name: f.file_name, content: f.file_content || "" }));

            return {
                ...publicRow,
                dialogues,
                dialogue_choices: allChoicesForExercise,
                dialogue_branches: [],
                terminal_logic: [],
                // โครงสร้างไฟล์ของด่านนี้ (main.py + ไฟล์เสริม) เหมือนกับ /api/exercises/list/:lessonId
                files: [
                    { name: "main.py", content: row.starter_code || "" },
                    ...extraFiles,
                ],
            };
        });

        const rewardXp = subtopics.reduce((total, row) => total + Number(row.reward_xp || 0), 0);
        const rewardCoins = subtopics.reduce((total, row) => total + Number(row.reward_coins || 0), 0);
        const first = subtopics[0];

        const result = {
            ...first,
            module_id: lessonId,
            lesson_id: lessonId,
            title: lessonRows[0].title,
            description: lessonRows[0].description,
            reward_xp: rewardXp,
            reward_coins: rewardCoins,
            scene_background_image: first.scene_background_image,
            subtopics,
            // Dialogues with no exercise association (NULL or zero).
            end_dialogues: endDialogueRows,
        };
        _miniGameModuleCache.set(lessonId, { data: result, ts: Date.now() });
        res.json(result);
    } catch (err) {
        console.error('MiNi Game lesson detail error:', err?.code || err?.name);
        res.status(500).json({ error: msg(req, 'minigame.loadFailed') });
    }
});

function chooseMiniGameBranch(rules, output, input) {
    const value = String(output || '');
    const numericValue = Number(String(input || '').match(/-?\d+(?:\.\d+)?/)?.[0]);
    for (const rule of rules) {
        const condition = String(rule.condition || '').trim();
        let matched = false;
        const numeric = /^float\s*(<=|>=|<|>|==|===)\s*(-?\d+(?:\.\d+)?)$/.exec(condition);
        const contains = /^value(\.toLowerCase\(\))?\.includes\((["'])(.*?)\2\)$/.exec(condition);
        const regex = /^\/(.+)\/\.test\(value\)$/.exec(condition);
        const length = /^value\.length\s*(>=|>)\s*(\d+)$/.exec(condition);
        if (numeric && Number.isFinite(numericValue)) {
            const limit = Number(numeric[2]);
            matched = ({ '<': () => numericValue < limit, '<=': () => numericValue <= limit,
                '>': () => numericValue > limit, '>=': () => numericValue >= limit,
                '==': () => numericValue === limit, '===': () => numericValue === limit })[numeric[1]]();
        } else if (contains) {
            const haystack = contains[1] ? value.toLowerCase() : value;
            const needle = contains[1] ? contains[3].toLowerCase() : contains[3];
            matched = haystack.includes(needle);
        } else if (regex && regex[1].length <= 100) {
            try { matched = new RegExp(regex[1], 'u').test(value); } catch {}
        } else if (length) {
            matched = length[1] === '>=' ? value.length >= Number(length[2]) : value.length > Number(length[2]);
        }
        if (matched) return String(rule.branch_key || rule.crossroad || 'default').slice(0, 40);
    }
    return 'default';
}

app.post('/api/mini-game/modules/:moduleId/progress', protectLearningWrites, async (req, res) => {
    const lessonId = Number(req.params.moduleId);
    const {
        mini_game_module_id,
        user_id,
        submitted_code = '',
        story_input = '',
    } = req.body || {};

    if (!lessonId || !mini_game_module_id || !user_id) {
        return res.status(400).json({ error: msg(req, 'minigame.needFields') });
    }

    try {
        // The mini-game pays XP and coins: a locked lesson's must not (bug M3).
        if (await refuseLockedLesson(req, res, lessonId)) return;
        const [exerciseRows] = await db.execute(
            `SELECT exercise_id, lesson_id, xp_reward, currency_reward, test_cases_json, solution_code
             FROM mini_game_exercises
             WHERE lesson_id = ? AND exercise_id = ?
             LIMIT 1`,
            [lessonId, mini_game_module_id]
        );

        if (exerciseRows.length === 0) {
            return res.status(404).json({ error: msg(req, 'minigame.exerciseNotFound') });
        }

        const exercise = exerciseRows[0];
        const config = safeJsonParse(exercise.test_cases_json, {});
        const correctness = Array.isArray(config) ? config : config?.correctness;
        const hasCodeChecks = Array.isArray(config?.code_checks)
            ? config.code_checks.length > 0
            : Boolean(config?.code_checks && Object.keys(config.code_checks).length > 0);
        const hasTypeChecks = Array.isArray(config?.isinstance)
            ? config.isinstance.length > 0
            : Boolean(config?.isinstance && Object.keys(config.isinstance).length > 0);
        if ((!Array.isArray(correctness) || correctness.length === 0) && !hasCodeChecks && !hasTypeChecks) {
            return res.status(400).json({ error: msg(req, 'minigame.noCheckConditions') });
        }
        if (!String(submitted_code).trim()) {
            return res.status(400).json({ error: msg(req, 'minigame.noTestsOrCode') });
        }
        const [fileRows] = await db.execute(
            'SELECT file_name, file_content FROM mini_game_exercises_files WHERE exercise_id = ?',
            [exercise.exercise_id]
        );
        const files = Object.fromEntries(fileRows.map((row) => [row.file_name, row.file_content || '']));
        const verdict = await gradeMiniGameSubmission(submitted_code, config, files, { solutionCode: exercise.solution_code, lang: requestLang(req) });
        if (!verdict.accepted) {
            return res.status(400).json({ error: msg(req, 'exercise.notAllPassed'),
                passed: verdict.passed, total: verdict.total,
                hint: verdict.hint || msg(req, 'exercise.checkFormat'),
                errorLine: verdict.errorLine });
        }
        const rules = Array.isArray(config)
            ? config.filter((item) => item.branch_key || item.crossroad)
            : Array.isArray(config?.rules) ? config.rules : [];
        let branchKey = 'default';
        if (rules.length) {
            const branchRun = await runPythonCase({ code: submitted_code, input: String(story_input).slice(0, 2000), expected: '', files });
            branchKey = chooseMiniGameBranch(rules, branchRun.actual, story_input);
        }

        if (isGuestUserId(user_id)) {
            return res.json({
                success: true,
                user: buildGuestUserSnapshot({ userId: user_id }),
                xp_reward: 0,
                currency_reward: 0,
                alreadyCompleted: false,
                is_module_completed: true,
                selected_branch_key: branchKey,
            });
        }

        // Read "already completed?", record it and pay with the player's row
        // held, so two correct submits at once pay once.
        const outcome = await withPlayerLocked(user_id, async (connection) => {
            const [existingProgressRows] = await connection.execute(
                `SELECT progress_id, xp_reward, currency_reward
                 FROM mini_game_user_exercise_progress
                 WHERE user_id = ? AND exercise_id = ?
                 LIMIT 1`,
                [user_id, exercise.exercise_id]
            );
            const existingProgress = existingProgressRows[0] || null;
            const shouldGrantReward = !existingProgress;

            await connection.execute(
                `INSERT INTO mini_game_exercise_submissions (
                    user_id, exercise_id, submitted_code
                 ) VALUES (?, ?, ?)
                 ON CONFLICT (user_id, exercise_id) DO UPDATE SET
                    submitted_code = EXCLUDED.submitted_code,
                    submitted_at = CURRENT_TIMESTAMP`,
                [
                    user_id,
                    exercise.exercise_id,
                    submitted_code,
                ]
            );

            await connection.execute(
                `INSERT INTO mini_game_user_exercise_progress (
                    user_id, exercise_id, is_completed, xp_reward, currency_reward, selected_branch_key
                 ) VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (user_id, exercise_id) DO UPDATE SET
                    is_completed = GREATEST(mini_game_user_exercise_progress.is_completed, EXCLUDED.is_completed),
                    xp_reward = GREATEST(mini_game_user_exercise_progress.xp_reward, EXCLUDED.xp_reward),
                    currency_reward = GREATEST(mini_game_user_exercise_progress.currency_reward, EXCLUDED.currency_reward),
                    selected_branch_key = EXCLUDED.selected_branch_key,
                    updated_at = CURRENT_TIMESTAMP`,
                [
                    user_id,
                    exercise.exercise_id,
                    true,
                    shouldGrantReward ? Number(exercise.xp_reward || 0) : 0,
                    shouldGrantReward ? Number(exercise.currency_reward || 0) : 0,
                    branchKey,
                ]
            );

            let xpReward = 0;
            let coinReward = 0;
            let updatedUser = null;
            if (shouldGrantReward) {
                xpReward = Number(exercise.xp_reward || 0);
                coinReward = Number(exercise.currency_reward || 0);
                updatedUser = await applyXpRewardToUser(connection, user_id, xpReward, coinReward);
            }
            return { existingProgress, xpReward, coinReward, updatedUser };
        });
        if (!outcome) {
            return res.status(404).json({ error: msg(req, 'profile.userNotFound') });
        }
        const { existingProgress, xpReward, coinReward, updatedUser } = outcome;

        // Anything that can move an achievement metric checks afterwards.
        const newAchievements = await evaluateAchievements(user_id);

        res.json({
            success: true,
            new_achievements: newAchievements,
            alreadyCompleted: Boolean(existingProgress),
            is_module_completed: true,
            selected_branch_key: branchKey,
            xp_reward: xpReward,
            currency_reward: coinReward,
            user: updatedUser || null,
        });
    } catch (err) {
        console.error('MiNi Game exercise progress error:', err?.code || err?.name);
        res.status(500).json({ error: msg(req, 'minigame.saveFailed') });
    }
});

app.get('/api/mini-game/modules/:moduleId/progress/:userId', async (req, res) => {
    if (Number(req.params.userId) !== Number(req.player?.user_id)) {
        return res.status(403).json({ error: msg(req, 'common.ownAccountOnly') });
    }
    try {
        const lessonId = Number(req.params.moduleId);
        const userId = req.params.userId;
        if (!lessonId || !userId) {
            return res.status(400).json({ error: msg(req, 'minigame.badProgressLookup') });
        }

        if (isGuestUserId(userId)) {
            return res.json([]);
        }

const [rows] = await db.execute(
            `SELECT p.progress_id,
       p.user_id,
       p.exercise_id,
       p.exercise_id AS mini_game_module_id,
    p.is_completed,
       e.lesson_id,
       s.submitted_code,
       0 AS score,
       s.submitted_code AS last_terminal_input,
       '' AS last_terminal_reply,
       COALESCE(p.selected_branch_key, '') AS selected_branch_key,
       '' AS last_output,
       NULL AS choice_history_json,
       NULL AS ending_key,
       NULL AS completed_at,
       p.updated_at
             FROM mini_game_user_exercise_progress p
             JOIN mini_game_exercises e ON e.exercise_id = p.exercise_id
             LEFT JOIN mini_game_exercise_submissions s ON s.user_id = p.user_id AND s.exercise_id = p.exercise_id
             WHERE e.lesson_id = ?
               AND p.user_id = ?
             ORDER BY e.exercise_id ASC`,
            [lessonId, userId]
        );

        res.json(rows);
    } catch (err) {
        logRouteError('MiNi Game exercise progress error:', err);
        res.status(500).json({ error: describeError(err) });
    }
});

app.post('/api/presence', async (req, res) => {
    try {
        const { userId, mode = 'learn', activityLabel = 'ใช้งานเว็บไซต์', currentPath = '/' } = req.body || {};
        const numericUserId = Number(userId);

        if (!numericUserId) {
            return res.status(400).json({ error: msg(req, 'common.userIdRequired') });
        }

        await schemaOnce(ensureUserPresenceSchema);
        await db.execute(
            `INSERT INTO user_presence (user_id, mode, activity_label, current_path, last_seen)
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT (user_id) DO UPDATE SET
                mode = EXCLUDED.mode,
                activity_label = EXCLUDED.activity_label,
                current_path = EXCLUDED.current_path,
                last_seen = CURRENT_TIMESTAMP`,
            [
                numericUserId,
                String(mode).slice(0, 40),
                String(activityLabel).slice(0, 120),
                String(currentPath).slice(0, 255),
            ]
        );

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: describeError(error) });
    }
});

app.use('/api/upload', createUploadRouter({ store: assetStore }));

// Tables that the merged Person 2 routes rely on. Their branch created these
// lazily on the first request that happened to need them, which left the schema
// depending on which endpoint a user hit first; here they are part of starting
// up, alongside db.js's own initialisation, so the database is complete before
// the first request arrives.
const applicationMigrationSteps = [
    ensureCompetitiveArenaSchema,
    ensureLearningProgressSchema,
    ensureLearningAiTaskSchema,
    ensureLessonQuizAttemptSchema,
    ensurePasswordResetSchema,
];

const ensureMergedSchemas = async () => {
    for (const step of applicationMigrationSteps) {
        await step();
    }
};

// Which problems can be graded automatically depends on what is installed HERE,
// not on what was installed wherever the seed data was produced.
//
// problems.is_auto_gradable is computed by running every reference solution and
// seeing which ones pass their own tests. The value that ships in
// seed-content.sql was computed on a development machine without flask,
// requests or pytest, so 26 problems arrive marked ungradable. On a machine
// that has them - which the container does, by construction - only 15 really
// are, and the other 11 would otherwise stay on the honour system forever for
// no reason but a missing import at dump time.
//
// Runs once, on the boot that installed the database, and in the background:
// it executes 192 Python programs and takes a minute or two, which is not
// something to make the first visitor wait for.
const recomputeGradabilityAfterInstall = () => {
    if (!db.freshInstall) return;

    console.log('🧪 ติดตั้งใหม่ — กำลังตรวจว่าโจทย์ข้อไหนตรวจอัตโนมัติได้บ้างบนเครื่องนี้ (ทำงานเบื้องหลัง)');
    const child = require('child_process').spawn(
        process.execPath,
        [path.join(__dirname, 'scripts', 'mark-auto-gradable.js'), '--apply'],
        { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let tail = '';
    child.stdout.on('data', (d) => { tail = String(d); });
    child.on('error', (err) => console.warn('⚠️ ตรวจความสามารถในการตรวจโจทย์ไม่สำเร็จ:', describeError(err)));
    child.on('close', (code) => {
        if (code === 0) console.log('✅ ปรับสถานะการตรวจอัตโนมัติของคลังโจทย์เรียบร้อย\n' + tail.trim());
        else console.warn(`⚠️ ตรวจความสามารถในการตรวจโจทย์จบด้วยรหัส ${code} — โจทย์บางข้ออาจถูกข้ามการตรวจ`);
    });
};

// Arcade round kinds (ADR 0010) need data computed by running code: the AI's
// answer to fix, the snippets to predict, the answers to review. Rows that are
// missing or stale are computed here, in the background, about a second of
// Python each; until a problem is done it is played as a write round.
const refreshArcadeRoundKinds = () => {
    const { refreshArcadeRoundData } = require('./arcade/round-data');
    refreshArcadeRoundData(db)
        .then((report) => {
            const changed = report.filter((row) => row.changed).length;
            const failed = report.filter((row) => row.error).length;
            if (changed || failed) console.log(`🎲 Arcade round kinds: คำนวณใหม่ ${changed} ข้อ${failed ? `, ล้มเหลว ${failed} ข้อ` : ''}`);
        })
        .catch((err) => console.warn('⚠️ คำนวณรูปแบบรอบของ Arcade ไม่สำเร็จ:', describeError(err)));
};

const { assertMigrationsReady, getMigrationStatus, runMigrations } = require('./migrations');
const {
  createApplicationSchemaMigration,
  createAuthProvisioningMigration,
  createDataApiSecurityMigration,
  createMiniGameChoicesMigration,
  createSurveyOrderCompatibilityMigration,
  createSurveyOptionsOrderCompatibilityMigration,
  createSchemaCleanupMigration,
  createTutorialsSeenMigration,
  createArcadeQualityBreakdownMigration,
  createArcadeAchievementRewardsMigration,
  createAchievementEasyDifficultyMigration,
  createArcadeRoundKindsMigration,
  createArcadeSpectatorsMigration,
  createArcadeGuessPayoutsMigration,
  createCompetitivePoolMigration,
  createCosmeticsRefreshMigration,
  createClassicSetEffectsMigration,
  createForestArtworkMigration,
  createThemeArtworkMigration,
  createThemeArtworkClassicMigration,
  createLevelCurveMigration,
  createLevelRewardsMigration,
  createLevelSyncMigration,
  createEnglishNamesMigration,
  createArcaneSetMigration,
  createArcaneArtworkMigration,
  createArcaneDescriptionMigration,
  createMiniGameStartersMigration,
  createPlacementBasicMigration,
  createFirstLessonAchievementMigration,
  createHeartCursorNameMigration,
  createLessonCodeFilesMigration,
  createLessonSlideFilesEnMigration,
  createRandomizedLessonQuizMigration,
  createTwoStageRandomQuizMigration,
  createPicturePuzzlesMigration,
  createPictureCreationsMigration,
  createPictureCreationsByPlayersMigration,
  createProblemEnglishMigration,
  createRlsEveryTableMigration,
  createInvokerViewsMigration,
  createArcadeTiebreakMigration,
  createAiTaskLangMigration,
  createBilingualFeedbackMigration,
  createContentEnMigration,
} = require('./migrations/definitions');
const { applyDataApiSecurity } = require('./security/data-api-security');
const authProvisioningSchemaSql = fs.readFileSync(
  path.join(__dirname, 'auth', 'provisioning-schema.sql'),
  'utf8',
);

const applicationMigrations = [
    ...db.coreMigrations,
    createApplicationSchemaMigration(
        async () => {
            await ensureAuthSchema(db);
            await ensureMergedSchemas();
            await db.lockDownPublicSchema();
        },
        [
            ensureMergedSchemas,
            ...applicationMigrationSteps,
            ensureColumnIfMissing,
            ensurePostgresSequenceDefault,
            ensureAuthSchema,
            db.lockDownPublicSchema,
            authSchemaSql,
        ].map((fn) => fn.toString()).join('\n-- migration input --\n'),
    ),
  createDataApiSecurityMigration(
    async () => {
      const secured = await applyDataApiSecurity(db);
      console.log(
        `🔒 Data API ปิดโดยค่าเริ่มต้น: ${secured.tables} ตาราง, `
        + `${secured.views} view, ${secured.sequences} sequence`,
      );
    },
    fs.readFileSync(
      require.resolve('./security/data-api-security'),
      'utf8',
    ),
  ),
  createAuthProvisioningMigration(
    async () => {
      for (const statement of authProvisioningSchemaSql.split(';').map((sql) => sql.trim()).filter(Boolean)) {
        await db.execute(statement);
      }
      const [roles] = await db.execute("SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')");
      for (const role of roles) {
        await db.execute(`REVOKE ALL ON auth_provisioning_operations FROM "${role.rolname}"`);
      }
    },
    authProvisioningSchemaSql,
  ),
  // First-run tours an account has finished or skipped (server/tutorials.js).
  // Its own migration: the applied ones above are checksummed and must not change.
  createTutorialsSeenMigration(
    () => require('./tutorials').migrateTutorialsSeen(db),
    require('./tutorials').migrateTutorialsSeen.toString(),
  ),
  // The code judge's verdict per round answer (arcade/code-judge.js, ADR 0006).
  createArcadeQualityBreakdownMigration(
    () => require('./arcade/migrate-quality-breakdown').migrateArcadeQualityBreakdown(db),
    require('./arcade/migrate-quality-breakdown').migrateArcadeQualityBreakdown.toString(),
  ),
  // Achievement coins a match paid, shown on its result screen (Spec 0005 #08).
  createArcadeAchievementRewardsMigration(
    () => require('./arcade/migrate-achievement-rewards').migrateArcadeAchievementRewards(db),
    require('./arcade/migrate-achievement-rewards').migrateArcadeAchievementRewards.toString(),
  ),
  // First-step achievements labelled Easy (Spec 0005 #15, U11).
  createAchievementEasyDifficultyMigration(
    () => require('./migrate-achievement-difficulty').migrateAchievementDifficulty(db),
    require('fs').readFileSync(require.resolve('./migrate-achievement-difficulty'), 'utf8'),
  ),
  // Round kinds for Arcade problems and rooms (Spec 0005 Track G, ADR 0010).
  createArcadeRoundKindsMigration(
    () => require('./problemsSchema').migrateArcadeRoundKinds(db),
    require('./problemsSchema').migrateArcadeRoundKinds.toString(),
  ),
  // Spectators' guesses of the last survivor (Spec 0005 #24).
  createArcadeSpectatorsMigration(
    () => require('./arcade/migrate-spectators').migrateArcadeSpectators(db),
    require('./arcade/migrate-spectators').migrateArcadeSpectators.toString(),
  ),
  // A right guess paid to a spectator who left before the end (Spec 0005 #24).
  createArcadeGuessPayoutsMigration(
    () => require('./arcade/migrate-guess-payouts').migrateArcadeGuessPayouts(db),
    require('./arcade/migrate-guess-payouts').migrateArcadeGuessPayouts.toString(),
  ),
  // Mini-game choices schema (Person 1, 2026-10-28; first applied to production
  // from the deploy repo, merged into main afterwards).
  createMiniGameChoicesMigration(
    async () => {
      await db.ensureMiniGameChoicesSchema();
      await db.lockDownPublicSchema();
    },
    [
      db.ensureMiniGameChoicesSchema.toString(),
      require('./problemsSchema').migrateProblems.toString(),
      require('./problemsSchema').migrateLegacyRows.toString(),
      require('./problemsSchema').archiveExistingLegacyBackup.toString(),
      require('./problemsSchema').ensureChildForeignKeyColumn.toString(),
      require('./problemsSchema').runMigration.toString(),
      db.miniGameExercisesViewSql,
    ].join('\n-- migration input --\n'),
  ),
  createSurveyOrderCompatibilityMigration(
    async () => {
      const [columns] = await db.query(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'survey_questions'
          AND column_name IN ('order', 'sort_order')
      `);
      const names = new Set(columns.map((column) => column.column_name));
      if (!names.has('order')) {
        await db.query('ALTER TABLE public.survey_questions ADD COLUMN "order" INTEGER DEFAULT 0');
      }
      if (names.has('sort_order')) {
        await db.query(`
          UPDATE public.survey_questions
             SET "order" = sort_order
           WHERE sort_order IS NOT NULL AND COALESCE("order", 0) = 0
        `);
      }
    },
    'Add the current survey order column when an earlier deployment used sort_order; retain the old column and copy its values.',
  ),
  createSurveyOptionsOrderCompatibilityMigration(
    async () => {
      const [columns] = await db.query(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'survey_options'
          AND column_name IN ('order', 'sort_order')
      `);
      const names = new Set(columns.map((column) => column.column_name));
      if (!names.has('order')) {
        await db.query('ALTER TABLE public.survey_options ADD COLUMN "order" INTEGER DEFAULT 0');
      }
      if (names.has('sort_order')) {
        await db.query(`
          UPDATE public.survey_options
             SET "order" = sort_order
           WHERE sort_order IS NOT NULL AND COALESCE("order", 0) = 0
        `);
      }
    },
    'Add the current survey option order column when an earlier deployment used sort_order; retain the old column and copy its values.',
  ),
  // Integer achievement coins, sort_order instead of the reserved "order",
  // the aiHelper description and two broken lesson code slides (report review).
  createSchemaCleanupMigration(
    () => require('./migrate-schema-cleanup').migrateSchemaCleanup(db),
    require('fs').readFileSync(require.resolve('./migrate-schema-cleanup'), 'utf8'),
  ),
  // Competitive problems written ahead of time (competitivePool.js, 2026-11-16).
  createCompetitivePoolMigration(
    () => migrateCompetitivePool(db),
    migrateCompetitivePool.toString(),
  ),
  // Shop prices by rarity, five new cosmetic sets, lesson coins x3 (fix list
  // item 8, 2026-11-17).
  createCosmeticsRefreshMigration(
    () => require('./migrate-cosmetics-refresh').migrateCosmeticsRefresh(db),
    require('fs').readFileSync(require.resolve('./migrate-cosmetics-refresh'), 'utf8'),
  ),
  // Canvas click effects for the four original sets (2026-11-17).
  createClassicSetEffectsMigration(
    () => require('./migrate-classic-set-effects').migrateClassicSetEffects(db),
    require('fs').readFileSync(require.resolve('./migrate-classic-set-effects'), 'utf8'),
  ),
  // The owner's own artwork for the forest theme (2026-11-17).
  createForestArtworkMigration(
    () => require('./migrate-forest-artwork').migrateForestArtwork(db),
    require('fs').readFileSync(require.resolve('./migrate-forest-artwork'), 'utf8'),
  ),
  // The owner's artwork for the ocean, monster, winter and space themes.
  createThemeArtworkMigration(
    () => require('./migrate-theme-artwork').migrateThemeArtwork(db),
    require('fs').readFileSync(require.resolve('./migrate-theme-artwork'), 'utf8'),
  ),
  // The owner's artwork for the sakura, cyber, pixel and lantern themes.
  createThemeArtworkClassicMigration(
    () => require('./migrate-theme-artwork-classic').migrateThemeArtworkClassic(db),
    require('fs').readFileSync(require.resolve('./migrate-theme-artwork-classic'), 'utf8'),
  ),
  // users.xp becomes total XP on the level curve in levels.js; levels kept
  // (fix list item 11, 2026-11-17).
  createLevelCurveMigration(
    () => require('./migrate-level-curve').migrateLevelCurve(db),
    // Only this file: levels.js may change later, and its source in the
    // checksum would stop every migrated database from booting.
    require('fs').readFileSync(require.resolve('./migrate-level-curve'), 'utf8'),
  ),
  // Level rewards every 10 levels, cosmetics at 25/50/75/100, and the
  // unseen-unlock marker the popup reads (fix list item 12).
  createLevelRewardsMigration(
    () => require('./migrate-level-rewards').migrateLevelRewards(db),
    require('fs').readFileSync(require.resolve('./migrate-level-rewards'), 'utf8'),
  ),
  // Stored levels left behind their XP catch up once (UI review 2026-11-18).
  createLevelSyncMigration(
    () => require('./migrate-level-sync').migrateLevelSync(db),
    require('fs').readFileSync(require.resolve('./migrate-level-sync'), 'utf8'),
  ),
  // English names for lessons, chapters, cosmetics and achievements, which
  // were stored only in Thai (fix list item 16.10, 2026-11-18).
  createEnglishNamesMigration(
    () => require('./migrate-english-names').migrateEnglishNames(db),
    require('fs').readFileSync(require.resolve('./migrate-english-names'), 'utf8'),
  ),
  // The legendary Arcane Realm set, made with pixelfx (2026-11-23).
  createArcaneSetMigration(
    () => require('./migrate-arcane-set').migrateArcaneSet(db),
    require('fs').readFileSync(require.resolve('./migrate-arcane-set'), 'utf8'),
  ),
  // The owner's artwork for the Arcane Realm theme (2026-11-23).
  createArcaneArtworkMigration(
    () => require('./migrate-arcane-artwork').migrateArcaneArtwork(db),
    require('fs').readFileSync(require.resolve('./migrate-arcane-artwork'), 'utf8'),
  ),
  // ...and the set's description stops calling the whole set pixel art.
  createArcaneDescriptionMigration(
    () => require('./migrate-arcane-description').migrateArcaneDescription(db),
    require('fs').readFileSync(require.resolve('./migrate-arcane-description'), 'utf8'),
  ),
  // Which language each practice task was written in, so a learner who
  // switches language is handed one in the new language (one-language, Task 13).
  createAiTaskLangMigration(
    () => require('./migrate-ai-task-lang').migrateAiTaskLang(db),
    require('fs').readFileSync(require.resolve('./migrate-ai-task-lang'), 'utf8'),
  ),
  // Arcade advice and system mail in both languages (one-language, Task 14).
  createBilingualFeedbackMigration(
    () => require('./migrate-bilingual-feedback').migrateBilingualFeedback(db),
    require('fs').readFileSync(require.resolve('./migrate-bilingual-feedback'), 'utf8'),
  ),
  // English text for lessons, quizzes, placement, survey and the mini-game world
  // (one-language, Task 17). The checksum covers the loader only, NOT the JSON in
  // content-en/: the loader fills empty cells and this runs once per database, so
  // editing a JSON file cannot reach a database that already ran it. Hashing the
  // JSON would turn a fixed typo into a startup checksum failure on every deployed
  // database; instead an edit ships as a NEW migration (content-en/README.md).
  createContentEnMigration(
    () => require('./migrate-content-en').migrateContentEn(db),
    require('fs').readFileSync(require.resolve('./migrate-content-en'), 'utf8'),
  ),
  // Mini-game starters that are not already the answer (bug report H2).
  createMiniGameStartersMigration(
    () => require('./migrate-mini-game-starters').migrateMiniGameStarters(db),
    require('fs').readFileSync(require.resolve('./migrate-mini-game-starters'), 'utf8'),
  ),
  // Short placement test at level 5 + lessons_unlocked (2026-11-30).
  createPlacementBasicMigration(
    () => require('./migrate-placement-basic').migratePlacementBasic(db),
    require('fs').readFileSync(require.resolve('./migrate-placement-basic'), 'utf8'),
  ),
  // The first-lesson achievement says what unlocks it (bug report M4).
  createFirstLessonAchievementMigration(
    () => require('./migrate-first-lesson-achievement').migrateFirstLessonAchievement(db),
    require('fs').readFileSync(require.resolve('./migrate-first-lesson-achievement'), 'utf8'),
  ),
  // The free heart cursor gets a Thai name and a description (bug report L12).
  createHeartCursorNameMigration(
    () => require('./migrate-heart-cursor-name').migrateHeartCursorName(db),
    require('fs').readFileSync(require.resolve('./migrate-heart-cursor-name'), 'utf8'),
  ),
  createLessonCodeFilesMigration(
    () => require('./migrate-lesson-code-files').migrateLessonCodeFiles(db),
    require('fs').readFileSync(require.resolve('./migrate-lesson-code-files'), 'utf8'),
  ),
  createLessonSlideFilesEnMigration(
    () => require('./migrate-lesson-slide-files-en').migrateLessonSlideFilesEn(db),
    require('fs').readFileSync(require.resolve('./migrate-lesson-slide-files-en'), 'utf8'),
  ),
  createRandomizedLessonQuizMigration(
    () => require('./migrate-randomized-lesson-quiz').migrateRandomizedLessonQuiz(db),
    require('fs').readFileSync(require.resolve('./migrate-randomized-lesson-quiz'), 'utf8'),
  ),
  createTwoStageRandomQuizMigration(
    () => require('./migrate-two-stage-random-quiz').migrateTwoStageRandomQuiz(db),
    require('fs').readFileSync(require.resolve('./migrate-two-stage-random-quiz'), 'utf8'),
  ),
  // The picture mini game: 24 puzzles and per-player stars (2026-12-10).
  createPicturePuzzlesMigration(
    () => require('./migrate-picture-puzzles').migratePicturePuzzles(db),
    require('fs').readFileSync(require.resolve('./migrate-picture-puzzles'), 'utf8'),
  ),
  // Picture creations: four sizes, 16 colours, four samples (2026-12-11).
  createPictureCreationsMigration(
    () => require('./migrate-picture-creations').migratePictureCreations(db),
    require('fs').readFileSync(require.resolve('./migrate-picture-creations'), 'utf8'),
  ),
  // Players paint and publish their own pictures, one a day (2026-12-11).
  createPictureCreationsByPlayersMigration(
    () => require('./migrate-picture-creations-by-players').migratePictureCreationsByPlayers(db),
    require('fs').readFileSync(require.resolve('./migrate-picture-creations-by-players'), 'utf8'),
  ),
  // English for the 81 problems that were still Thai-only (2026-12-11).
  createProblemEnglishMigration(
    () => require('./migrate-problem-english').migrateProblemEnglish(db),
    require('fs').readFileSync(require.resolve('./migrate-problem-english'), 'utf8'),
  ),
  // RLS on every table, local hosts included: four tables created after the
  // Data API migration had none on a local PostgreSQL (2026-12-11).
  createRlsEveryTableMigration(
    () => require('./migrate-rls-every-table').migrateRlsEveryTable(db),
    require('fs').readFileSync(require.resolve('./migrate-rls-every-table'), 'utf8'),
  ),
  // Views run as the caller again: rebuilding them dropped security_invoker.
  createInvokerViewsMigration(
    () => require('./migrate-invoker-views').migrateInvokerViews(db),
    require('fs').readFileSync(require.resolve('./migrate-invoker-views'), 'utf8'),
  ),
  // Level totals settled by play, not joining order (arcade/standings.js).
  createArcadeTiebreakMigration(
    () => require('./arcade/migrate-tiebreak').migrateArcadeTiebreak(db),
    require('./arcade/migrate-tiebreak').migrateArcadeTiebreak.toString(),
  ),
];

const supabasePublishableKey = String(
    process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
).trim();
const checkSupabaseAuth = createSupabaseAuthCheck({
    url: process.env.SUPABASE_URL,
    secretKey: process.env.SUPABASE_SECRET_KEY,
    publishableKey: supabasePublishableKey,
});

const checkReadiness = async () => {
    await checkSupabaseAuth();
    await db.healthcheck();
    const status = await getMigrationStatus(db, applicationMigrations);
    assertMigrationsReady(status);
    return status;
};

const prepareApplication = async ({ checkAuth = checkSupabaseAuth } = {}) => {
    await checkAuth();
    await db.ready;
    await playerAuth.ready;
    const status = await runMigrations(db, applicationMigrations);
    assertMigrationsReady(status);
    startBackgroundJobs();
    recomputeGradabilityAfterInstall();
    refreshArcadeRoundKinds();
};

// Serve the built front end from the API server itself.
//
// This is what makes the whole thing ONE deployable unit: one process, one
// origin, one port. It also removes cross-origin requests entirely - the page
// and the API it calls are the same site, so there is no CORS configuration to
// get wrong on a domain nobody has bought yet.
//
// Skipped silently when the build is absent: during development Vite serves the
// front end on :5174 and proxies here, and there is no dist/ to serve.
// How long a browser may keep each built file (2026-11-16). Every file used to
// go out with max-age=0, so each visit re-asked the server for every script,
// image and Pyodide file. index.html is always re-checked, so a new release is
// picked up at once; Vite's hashed /assets files never change under the same
// name, so they are kept a year.
const HASHED_ASSET = /^assets\/[^/]+-(?=[A-Za-z0-9_-]*[A-Z0-9_])[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;
const clientCacheHeaders = (root) => (res, filePath) => {
    const rel = path.relative(root, filePath).split(path.sep).join('/');
    let policy = 'public, max-age=86400';
    // The locale files are not content-hashed and the page asks for them by a
    // fixed name: a copy cached before a deploy would show raw keys for a day.
    if (rel === 'index.html' || rel === 'pyodideWorker.js' || rel.startsWith('locales/')) policy = 'no-cache';
    else if (HASHED_ASSET.test(rel)) policy = 'public, max-age=31536000, immutable';
    else if (rel.startsWith('pyodide/')) policy = 'public, max-age=604800';
    res.setHeader('Cache-Control', policy);
    if (rel === 'pyodideWorker.js') {
        // Pyodide exposes worker globals to learner Python through `from js`.
        // Keep runtime loading local, but block outbound network requests that
        // could otherwise leak editor files and interactive input values.
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'");
    }
};

const clientDist = process.env.CLIENT_DIST
    ? path.resolve(process.env.CLIENT_DIST)
    : path.join(__dirname, '..', 'client', 'dist');

if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    // Cross-origin isolation for the built SPA. This is what gives the page a
    // SharedArrayBuffer, which the Python worker needs to interrupt an infinite
    // loop and to make input() block. It must be on the HTML document (and its
    // assets), so it goes ahead of the static handler and the SPA fallback.
    // COEP is `credentialless`, not `require-corp`, so the few cross-origin
    // subresources the app still loads (Google Fonts) keep working. API and
    // upload responses are served by handlers registered earlier and never reach
    // here, so this scopes cleanly to the client. Mirrors the dev headers in
    // client/vite.config.js.
    app.use((req, res, next) => {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        next();
    });
    app.use(express.static(clientDist, { setHeaders: clientCacheHeaders(clientDist) }));

    // Single-page app fallback. React Router owns every path that is not an API
    // route or a real file, so a hard reload on /leaderboard has to be answered
    // with index.html rather than a 404 - reloading a deep link is not an edge
    // case, it is how people use bookmarks.
    app.get(/^(?!\/api\/|\/uploads\/).*/, (req, res, next) => {
        if (req.method !== 'GET') return next();
        res.setHeader('Cache-Control', 'no-cache');
        return res.sendFile(path.join(clientDist, 'index.html'));
    });
    console.log(`\u2705 เสิร์ฟหน้าเว็บที่ build แล้วจาก ${clientDist}`);
} else {
    console.log('\u2139\uFE0F  ไม่พบไฟล์หน้าเว็บที่ build แล้ว — โหมดพัฒนาใช้ Vite เสิร์ฟที่ :5174 แทน');
}

// Last of all: an error no route caught is answered in JSON, without its stack.
app.use(answerUncaughtErrors);

if (require.main === module) {
  startApplication({
    app,
    port: PORT,
    validate: () => validateRuntimeEnvironment(process.env),
    prepare: prepareApplication,
    state: startupState,
  })
    .then(() => {
      console.log(`Server running on port ${PORT}`);
      console.log('\u2705 Database migrations completed; the application is ready');
    })
    .catch((error) => {
      console.error('\u274c Server startup failed; application traffic was never enabled:', describeError(error));
      db.close()
        .catch(() => {})
        .finally(() => { process.exitCode = 1; });
    });
}

module.exports = {
    app,
    applicationMigrations,
    checkReadiness,
    clientCacheHeaders,
    prepareApplication,
    startBackgroundJobs,
    startupState,
};
