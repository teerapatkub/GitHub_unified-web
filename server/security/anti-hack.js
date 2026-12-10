// Request guard for the Exercise, Lesson and Mini Game learning APIs.
// Browser-side checks are useful for feedback, but a client can be modified;
// enforce these limits again at the authenticated server routes.
function createAntiHackGuard({
  windowMs = 60_000,
  maxRequestsPerUser = 30,
  maxRequestsPerIp = 120,
  maxConcurrentPerUser = 2,
  maxCodeBytes = 64 * 1024,
  maxAnswers = 100,
  maxAnswerLength = 2_000,
} = {}) {
  const buckets = new Map();
  let lastCleanup = 0;

  const bucketFor = (key, now) => {
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { count: 0, inFlight: 0, expiresAt: now + windowMs };
      buckets.set(key, bucket);
    } else if (bucket.expiresAt <= now) {
      bucket.count = 0;
      bucket.expiresAt = now + windowMs;
    }
    return bucket;
  };

  const guard = (req, res, next) => {
    const userId = req.player?.user_id;
    if (!userId) return res.status(401).json({ error: 'Sign in required' });

    const body = req.body || {};
    for (const field of ['submitted_code', 'code']) {
      if (body[field] === undefined) continue;
      if (typeof body[field] !== 'string') return res.status(400).json({ error: 'Code must be text' });
      if (Buffer.byteLength(body[field], 'utf8') > maxCodeBytes) {
        return res.status(413).json({ error: 'Code is too large' });
      }
    }
    if (body.answers !== undefined) {
      const answers = body.answers;
      if (!answers || typeof answers !== 'object' || Array.isArray(answers)
        || Object.keys(answers).length > maxAnswers
        || Object.values(answers).some((answer) => typeof answer !== 'string' || answer.length > maxAnswerLength)) {
        return res.status(400).json({ error: 'Quiz answers are invalid' });
      }
    }

    const now = Date.now();
    if (now - lastCleanup >= windowMs) {
      for (const [key, bucket] of buckets) {
        if (bucket.expiresAt <= now && bucket.inFlight === 0) buckets.delete(key);
      }
      lastCleanup = now;
    }

    const userBucket = bucketFor(`user:${userId}`, now);
    const ipBucket = bucketFor(`ip:${req.ip || 'unknown'}`, now);
    const retryAfter = Math.max(1, Math.ceil((Math.min(userBucket.expiresAt, ipBucket.expiresAt) - now) / 1000));
    if (userBucket.count >= maxRequestsPerUser || ipBucket.count >= maxRequestsPerIp
      || userBucket.inFlight >= maxConcurrentPerUser) {
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    }

    userBucket.count += 1;
    userBucket.inFlight += 1;
    ipBucket.count += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      userBucket.inFlight = Math.max(0, userBucket.inFlight - 1);
    };
    res.once('finish', release);
    res.once('close', release);
    next();
  };

  guard.snapshot = () => ({ buckets: buckets.size });
  return guard;
}

module.exports = { createAntiHackGuard };
