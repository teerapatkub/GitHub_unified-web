// The rules for a player posting a Competitive challenge. One place, because
// both the post route and the "how many can I still post today" route need the
// same numbers, and the form shows them.
//
// Why these exist (docs/bug-reports/2026-11-29-bug-hunt.md, C2): the reward of
// a posted challenge is paid by the system to whoever solves it, and the post
// route took any number. A player with 100 coins posted a challenge worth
// 999,999, solved it themselves and claimed 1,000,099 coins. The reward is now
// bounded, the creator cannot solve their own challenge, a solver is paid once
// per challenge (server.js, submit route), and a player may post at most
// POSTS_PER_DAY a day - counted by the Thai calendar day - so even players
// working together can only move a bounded amount.

const POSTS_PER_DAY = 3;
const REWARD = { min: 50, max: 1000, adminMax: 10000, default: 300 };
const TIME_LIMIT_SECONDS = { min: 60, max: 7200, default: 300 };
const DAY_TIME_ZONE = 'Asia/Bangkok';

// A whole number in range, or null. "300" from a form field counts; 12.5,
// "abc", "" and Infinity do not.
const wholeNumberIn = (value, min, max) => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return Number.isInteger(number) && number >= min && number <= max ? number : null;
};

/**
 * @returns {{ ok: true, reward: number, timeLimit: number } | { ok: false, key: string, vars: object }}
 */
const validateChallengeNumbers = ({ reward, timeLimit, isAdmin = false }) => {
    const maxReward = isAdmin ? REWARD.adminMax : REWARD.max;
    const checkedReward = reward === undefined || reward === null ? REWARD.default : wholeNumberIn(reward, REWARD.min, maxReward);
    if (checkedReward === null) {
        return { ok: false, key: 'competitive.rewardOutOfRange', vars: { min: REWARD.min, max: maxReward } };
    }
    const checkedTime = timeLimit === undefined || timeLimit === null
        ? TIME_LIMIT_SECONDS.default
        : wholeNumberIn(timeLimit, TIME_LIMIT_SECONDS.min, TIME_LIMIT_SECONDS.max);
    if (checkedTime === null) {
        return { ok: false, key: 'competitive.timeLimitOutOfRange', vars: { min: TIME_LIMIT_SECONDS.min, max: TIME_LIMIT_SECONDS.max } };
    }
    return { ok: true, reward: checkedReward, timeLimit: checkedTime };
};

// Challenges this user created since midnight Thai time. created_at is a
// timestamp without zone written in the session's zone, and comparing it with
// a timestamptz converts it with that same zone, so the boundary is exact
// whatever zone the database runs in.
const countPostsToday = async (executor, userId) => {
    const [rows] = await executor.execute(
        `SELECT COUNT(*) AS n
           FROM problems p
           JOIN problem_modes m ON m.problem_id = p.problem_id AND m.mode = 'competitive'
          WHERE p.created_by = ?
            AND p.created_at >= (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE '${DAY_TIME_ZONE}') AT TIME ZONE '${DAY_TIME_ZONE}')`,
        [userId]
    );
    return Number(rows?.[0]?.n || 0);
};

const postingQuota = async (executor, { userId, isAdmin }) => {
    const used = await countPostsToday(executor, userId);
    return {
        limit: POSTS_PER_DAY,
        used,
        remaining: isAdmin ? null : Math.max(0, POSTS_PER_DAY - used),
        unlimited: Boolean(isAdmin),
        reward: { min: REWARD.min, max: isAdmin ? REWARD.adminMax : REWARD.max, default: REWARD.default },
        timeLimit: { ...TIME_LIMIT_SECONDS },
    };
};

module.exports = {
    POSTS_PER_DAY,
    REWARD,
    TIME_LIMIT_SECONDS,
    wholeNumberIn,
    validateChallengeNumbers,
    countPostsToday,
    postingQuota,
};
