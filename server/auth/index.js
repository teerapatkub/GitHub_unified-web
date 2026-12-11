const { msg } = require('../i18n/messages');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { createClient } = require('@supabase/supabase-js');
const { normalizeEmail, validEmail, hashToken, accountEnabled, strongPassword, actorMatches } = require('./policy');
const { authOrigins } = require('./origins');
const { createProvisioningService } = require('./provisioning');
const levels = require('../levels');
const LEGACY_GOOGLE_COOKIE = 'pyarena_google_session';
const message = (res, status, text, code) => res.status(status).json({ message: text, code });
const authSchemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

const ensureAuthSchema = async (db) => {
  for (const statement of authSchemaSql.split(';').map((sql) => sql.trim()).filter(Boolean)) {
    await db.execute(statement);
  }
  const [roles] = await db.execute("SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')");
  for (const role of roles) {
    // Names come from a fixed allowlist, not request input.
    await db.execute(`REVOKE ALL ON player_auth_identities, player_google_sessions FROM "${role.rolname}"`);
  }
};

function installAuth(app, db, admin, env = process.env, options = {}) {
  const origins = authOrigins(env);
  const publicKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const publicClient = () => {
    if (options.createPublicClient) return options.createPublicClient();
    if (!env.SUPABASE_URL || !publicKey || !admin) throw new Error('AUTH_CONFIG');
    return createClient(env.SUPABASE_URL, publicKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  };
  const provisioning = createProvisioningService({ db, admin, publicClient });
  const ready = options.initializeSchema === false ? Promise.resolve() : (async () => {
    // The auth tables reference users, which is created by the core database
    // bootstrap. Waiting here also keeps login requests from observing a
    // partially initialized pool during server startup.
    const databaseReady = db.ready;
    if (databaseReady) await databaseReady;
    await ensureAuthSchema(db);
  })();
  // A failed schema check keeps authentication closed, without an unhandled rejection.
  ready.catch(() => console.error('Auth schema unavailable; authentication requests will return 503.'));
  const limited = new Map();
  const limit = (key, max = 12, duration = 15 * 60000) => {
    const now = Date.now();
    for (const [k, value] of limited) if (value.until <= now) limited.delete(k);
    const entry = limited.get(key) || { count: 0, until: now + duration };
    entry.count++; limited.set(key, entry);
    return entry.count > max;
  };
  const redirect = (req, kind) => {
    const origin = req.get('origin') || env.CLIENT_URL || 'http://localhost:5174';
    if (!origins.has(origin)) throw new Error('ORIGIN');
    return `${origin}/login?auth=${kind}`;
  };
  const safeUser = user => ({ user_id: user.user_id, username: user.username, email: user.email,
    // The level the header shows and the game modes gate on: the same rule as
    // the progress bars (levels.currentLevel), never the raw column alone.
    role: user.role || 'user', level: levels.currentLevel(user.level, user.xp), xp: Number(user.xp || 0),
    virtual_currency: Number(user.virtual_currency || 0), isGuest: false });
  const findPlayer = async (identifier, executor = db) => {
    const [rows] = await executor.execute(
      'SELECT * FROM users WHERE username = ? OR lower(trim(email)) = ? LIMIT 2',
      [String(identifier || '').trim(), normalizeEmail(identifier)]);
    return rows.length === 1 ? rows[0] : null;
  };
  const bindingFor = async (id, executor = db) => {
    const [rows] = await executor.execute('SELECT * FROM player_auth_identities WHERE user_id = ?', [id]);
    return rows[0];
  };
  const resend = async (req, email) => {
    const { error } = await publicClient().auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirect(req, 'confirm') } });
    if (error) throw new Error('EMAIL_DELIVERY');
  };
  const route = handler => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await ready; return await handler(req, res); }
    catch (error) {
      // Never return upstream messages, passwords, SMTP credentials or reset links.
      console.error('Auth request failed:', ['AUTH_CONFIG', 'EMAIL_DELIVERY', 'ORIGIN'].includes(error.message) ? error.message : 'operation_failed');
      return message(res, 503, error.message === 'EMAIL_DELIVERY' ? msg(req, 'auth.emailDeliveryFailed') : msg(req, 'auth.unavailable'), error.message === 'EMAIL_DELIVERY' ? 'EMAIL_DELIVERY' : undefined);
    }
  };

  app.use((req, res, next) => {
    if (!routePath(req).startsWith('/api/auth/')) return next();
    const origin = req.get('origin');
    if (origin && !origins.has(origin)) return message(res, 403, msg(req, 'auth.originBlocked'));
    if (req.method !== 'GET' && limit('ip:' + req.ip, 40)) return message(res, 429, msg(req, 'auth.tooManyShort'));
    next();
  });

  app.post('/api/auth/sign-up', route(async (req, res) => {
    const username = String(req.body.username || '').trim();
    const email = normalizeEmail(req.body.email);
    const password = req.body.password;
    if (!/^[^\s@<>]{2,40}$/.test(username) || !validEmail(email) || !strongPassword(password)) {
      return message(res, 400, msg(req, 'auth.signUpInvalid'));
    }
    if (!admin) throw new Error('AUTH_CONFIG');
    if (limit('signup:' + hashToken(email), 5, 3600000)) return message(res, 429, msg(req, 'auth.waitBeforeEmail'));
    const connection = await db.getConnection();
    const transaction = provisioning.transaction(connection);
    try {
      await connection.beginTransaction();
      // Serialize registrations for the same email even when letter case differs.
      await connection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', ['auth:' + email]);
      const [existing] = await connection.execute(
        'SELECT user_id, username, email FROM users WHERE username = ? OR lower(trim(email)) = ?',
        [username, email],
      );
      if (existing.length) {
        const existingUser = existing.length === 1 ? existing[0] : null;
        const binding = existingUser && await bindingFor(existingUser.user_id, connection);
        const sameProvisioning = binding
          && existingUser.username === username
          && normalizeEmail(existingUser.email) === email
          && normalizeEmail(binding.email) === email;
        if (sameProvisioning && await provisioning.acceptsPassword(email, password)) {
          await transaction.close();
          await provisioning.completeIfPresent('signup', username, email, binding.auth_user_id);
          await resend(req, email);
          return res.status(200).json({
            confirmationRequired: true,
            message: msg(req, 'auth.signUpResent'),
          });
        }
        return message(res, 409, msg(req, 'auth.alreadyRegistered'));
      }
      // Confirmation is forced even if project auto-confirm was accidentally enabled.
      const operation = await provisioning.createOrRecover({
        kind: 'signup',
        subject: username,
        email,
        password,
        createInput: { email, password, email_confirm: false },
      });
      if (!operation) return message(res, 409, msg(req, 'auth.cannotCreate'));
      transaction.track(operation);
      const [created] = await connection.execute(
        `INSERT INTO users (username, email, password_hash, role, level, xp, virtual_currency)
         VALUES (?, ?, ?, 'user', 0, 0, 0)`, [username, email, await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10)]);
      await connection.execute('INSERT INTO player_auth_identities (user_id, auth_user_id, email) VALUES (?, ?, ?)', [created.insertId, operation.authUserId, email]);
      await transaction.commit();
      await resend(req, email);
      return res.status(201).json({ confirmationRequired: true, message: msg(req, 'auth.confirmationSent') });
    } finally {
      await transaction.close();
    }
  }));

  app.post('/api/auth/sign-in', route(async (req, res) => {
    const identifier = String(req.body.identifier || '').trim();
    const password = req.body.password;
    if (!identifier || typeof password !== 'string' || password.length > 128) return message(res, 400, msg(req, 'auth.signInNeedsFields'));
    if (limit('login:' + hashToken(identifier.toLowerCase()), 12)) return message(res, 429, msg(req, 'auth.tooMany15'));
    const user = await findPlayer(identifier);
    if (!accountEnabled(user)) return message(res, 401, msg(req, 'auth.signInUnavailable'));
    let binding = await bindingFor(user.user_id);
    if (!binding) {
      if (!await bcrypt.compare(password, user.password_hash)) return message(res, 401, msg(req, 'auth.badCredentials'));
      const email = normalizeEmail(req.body.migrationEmail || user.email);
      if (!validEmail(email)) return message(res, 409, msg(req, 'auth.legacyNeedsEmail'), 'EMAIL_REQUIRED');
      const connection = await db.getConnection();
      const transaction = provisioning.transaction(connection);
      try {
        await connection.beginTransaction();
        await connection.execute('SELECT user_id FROM users WHERE user_id = ? FOR UPDATE', [user.user_id]);
        binding = await bindingFor(user.user_id, connection);
        if (!binding) {
          await connection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', ['auth:' + email]);
          const [duplicates] = await connection.execute('SELECT user_id FROM users WHERE lower(trim(email)) = ? AND user_id != ?', [email, user.user_id]);
          if (duplicates.length) return message(res, 409, msg(req, 'auth.legacyEmailTaken'));
          const operation = await provisioning.createOrRecover({
            kind: 'legacy_link',
            subject: user.user_id,
            email,
            password,
            createInput: { email, password_hash: user.password_hash, email_confirm: false },
          });
          if (!operation) return message(res, 409, msg(req, 'auth.legacyLinkFailed'));
          transaction.track(operation);
          await connection.execute('INSERT INTO player_auth_identities (user_id, auth_user_id, email) VALUES (?, ?, ?)', [user.user_id, operation.authUserId, email]);
          await connection.execute('UPDATE users SET email = ? WHERE user_id = ?', [email, user.user_id]);
          binding = { email, auth_user_id: operation.authUserId };
        }
        await transaction.commit();
      } finally {
        await transaction.close();
      }
      await resend(req, binding.email);
      return res.json({ confirmationRequired: true, message: msg(req, 'auth.legacyLinked') });
    }
    await provisioning.completeIfPresent('legacy_link', user.user_id, binding.email, binding.auth_user_id);
    const { data, error } = await publicClient().auth.signInWithPassword({ email: binding.email, password });
    if (error) {
      if (error.code === 'email_not_confirmed') return res.json({ confirmationRequired: true, message: msg(req, 'auth.confirmEmailFirst') });
      return message(res, 401, msg(req, 'auth.badCredentials'));
    }
    return res.json({ session: data.session });
  }));

  app.post('/api/auth/resend', route(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    if (!validEmail(email)) return message(res, 400, msg(req, 'auth.emailInvalid'));
    if (limit('mail:' + hashToken(email), 5, 3600000)) return message(res, 429, msg(req, 'auth.waitBeforeEmail'));
    await resend(req, email);
    return res.json({ message: msg(req, 'auth.resendSent') });
  }));
  app.post('/api/auth/forgot-password', route(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    if (!validEmail(email)) return message(res, 400, msg(req, 'auth.emailInvalid'));
    if (limit('mail:' + hashToken(email), 5, 3600000)) return message(res, 429, msg(req, 'auth.waitBeforeEmail'));
    // Only mapped accounts belong to this application. Legacy accounts must first
    // prove ownership with their existing password or through administrator support.
    const [bindings] = await db.execute('SELECT user_id FROM player_auth_identities WHERE lower(email) = ?', [email]);
    if (bindings.length) {
      const { error } = await publicClient().auth.resetPasswordForEmail(email, { redirectTo: redirect(req, 'recovery') });
      if (error) throw new Error('EMAIL_DELIVERY');
    }
    return res.json({ message: msg(req, 'auth.forgotSent') });
  }));

  const supabaseUserFor = async (req) => {
    const bearer = /^Bearer (.+)$/i.exec(req.get('authorization') || '');
    if (!bearer) return null;
    if (!admin) throw new Error('AUTH_CONFIG');
    const { data, error } = await admin.auth.getUser(bearer[1]);
    return error || !data.user?.email_confirmed_at ? null : data.user;
  };
  const playerForAuthUser = async (authUserId, executor = db) => {
    const [rows] = await executor.execute('SELECT u.* FROM users u JOIN player_auth_identities a ON a.user_id = u.user_id WHERE a.auth_user_id = ?', [authUserId]);
    return rows[0];
  };
  async function authenticate(req) {
    await ready;
    const authUser = await supabaseUserFor(req);
    if (!authUser) return null;
    const user = await playerForAuthUser(authUser.id);
    req.authProvider = 'supabase';
    return accountEnabled(user) ? user : null;
  }

  // Google sign-in runs through Supabase Auth. After the OAuth redirect the
  // browser holds a Supabase session and calls this once to bind that Auth
  // user to a player account. The email Google verified, as reported by
  // Supabase rather than by the browser, is the proof of ownership; it binds
  // to the one player with that email or creates a new one. This is the only
  // place an unbound Auth user becomes a player, so authenticate() stays strict.
  const isGoogle = (authUser) => authUser.app_metadata?.provider === 'google'
    || (authUser.app_metadata?.providers || []).includes('google');
  const uniqueUsername = async (executor, wanted) => {
    const base = String(wanted || '').replace(/[@<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 34) || 'player';
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = attempt ? `${base} ${crypto.randomInt(1000, 9999)}` : base;
      const [taken] = await executor.execute('SELECT 1 FROM users WHERE lower(username) = lower(?)', [candidate]);
      if (!taken.length) return candidate;
    }
    throw new Error('USERNAME_UNAVAILABLE');
  };
  app.post('/api/auth/oauth/complete', route(async (req, res) => {
    if (req.get('x-pyarena-request') !== '1') return message(res, 403, msg(req, 'auth.badRequest'));
    const authUser = await supabaseUserFor(req);
    if (!authUser) return message(res, 401, msg(req, 'auth.googleSignInAgain'));
    const metadata = authUser.user_metadata || {};
    // An account that signed up by email and linked Google later keeps its
    // email sign-up metadata; the picture is then only on the Google identity.
    const googleIdentity = (authUser.identities || []).find((identity) => identity.provider === 'google')?.identity_data || {};
    const picture = metadata.avatar_url || metadata.picture || googleIdentity.avatar_url || googleIdentity.picture || null;
    const respond = async (user, created) => {
      if (!accountEnabled(user)) return message(res, 403, msg(req, 'auth.accountUnavailable'));
      const extra = options.onOAuthSignIn ? await options.onOAuthSignIn({ user, created, picture }) : {};
      return res.status(created ? 201 : 200).json({ ...safeUser(user), ...extra, created });
    };
    const bound = await playerForAuthUser(authUser.id);
    if (bound) return respond(bound, false);
    const email = normalizeEmail(authUser.email);
    if (!isGoogle(authUser) || !validEmail(email)) return message(res, 403, msg(req, 'auth.emailPasswordOnly'));

    const connection = await db.getConnection();
    let outcome;
    try {
      await connection.beginTransaction();
      await connection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', ['auth:' + email]);
      const again = await playerForAuthUser(authUser.id, connection);
      if (again) {
        outcome = { user: again, created: false };
      } else {
        const [matches] = await connection.execute('SELECT * FROM users WHERE lower(trim(email)) = ? LIMIT 2 FOR UPDATE', [email]);
        if (matches.length > 1) {
          outcome = { status: 409, text: msg(req, 'auth.emailDuplicated') };
        } else if (matches.length === 1) {
          const player = matches[0];
          if (await bindingFor(player.user_id, connection)) {
            outcome = { status: 409, text: msg(req, 'auth.alreadyLinked') };
          } else if (!accountEnabled(player)) {
            outcome = { user: player, created: false };
          } else {
            await connection.execute('INSERT INTO player_auth_identities (user_id, auth_user_id, email) VALUES (?, ?, ?)', [player.user_id, authUser.id, email]);
            outcome = { user: player, created: false };
          }
        } else {
          const username = await uniqueUsername(connection, metadata.full_name || metadata.name || email.split('@')[0]);
          const [created] = await connection.execute(
            `INSERT INTO users (username, email, password_hash, role, level, xp, virtual_currency)
             VALUES (?, ?, ?, 'user', 0, 0, 0) RETURNING user_id`,
            [username, email, await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10)]);
          await connection.execute('INSERT INTO player_auth_identities (user_id, auth_user_id, email) VALUES (?, ?, ?)', [created.insertId, authUser.id, email]);
          const [rows] = await connection.execute('SELECT * FROM users WHERE user_id = ?', [created.insertId]);
          outcome = { user: rows[0], created: true };
        }
      }
      if (outcome.status) await connection.rollback(); else await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
    if (outcome.status) return message(res, outcome.status, outcome.text);
    return respond(outcome.user, outcome.created);
  }));

  // Sessions now live in Supabase. This route stays so the client's logout
  // contract is unchanged, and it clears the cookie of the retired server-side
  // Google session so a browser that still holds one drops it.
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: env.NODE_ENV === 'production', path: '/' };
  app.post('/api/auth/sign-out', route(async (req, res) => {
    if (req.get('x-pyarena-request') !== '1') return message(res, 403, msg(req, 'auth.badRequest'));
    res.clearCookie(LEGACY_GOOGLE_COOKIE, cookieOptions);
    return res.json({ success: true });
  }));

  // No old password store is allowed to bypass Supabase confirmation or recovery.
  app.use((req, res, next) => {
    const path = routePath(req);
    if (['/login', '/register', '/api/login', '/api/register'].includes(path) && req.method === 'POST' || /^\/api\/(password\/|verify-email\/)/.test(path)) {
      return message(res, 410, msg(req, 'auth.loginChanged'));
    }
    next();
  });
  app.use(async (req, res, next) => {
    const publicRoutes = ['/api/config/google'];
    const path = routePath(req);
    if (publicRoutes.includes(path) || !/^\/(api(?:\/|$)|rooms(?:\/|$)|user\/|shop(?:\/|$)|achievements\/|music\/)/.test(path)) return next();
    try {
      req.player = await authenticate(req);
      if (!req.player) return message(res, 401, msg(req, 'common.signInAgain'));
      const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      if (mutating && (req.get('x-pyarena-request') !== '1' || (req.get('origin') && !origins.has(req.get('origin'))))) return message(res, 403, msg(req, 'auth.badRequest'));
      if (mutating && req.player.role !== 'admin' && Number(req.player.level) < 10 && /^\/api\/(competitive\/challenges|arcade\/rooms)/.test(path)) return message(res, 403, msg(req, 'auth.competitiveLocked'));
      const adminOnly = /^\/api\/(admin|dashboard)(\/|$)/.test(path) || path === '/api/upload' || path === '/api/competitive/admin/overview' || /\/force-summary$/.test(path);
      if (adminOnly && req.player.role !== 'admin') return message(res, 403, msg(req, 'auth.adminRequired'));
      if (req.player.role !== 'admin') {
        if (!actorMatches(req.player, req.body) || !actorMatches(req.player, req.query)) return message(res, 403, msg(req, 'common.ownAccountOnly'));
        const privateId = /^\/api\/(?:user\/profile|mailbox|user-stats|shop\/inventory)\/(\d+)(?:\/read-all)?$/.exec(path)?.[1];
        const editedId = mutating && /^\/api\/profile\/(\d+)\//.exec(path)?.[1];
        if ((privateId && Number(privateId) !== Number(req.player.user_id)) || (editedId && Number(editedId) !== Number(req.player.user_id))) return message(res, 403, msg(req, 'common.ownAccountOnly'));
      }
      next();
    } catch { return message(res, 503, msg(req, 'auth.verifyFailed')); }
  });
  app.get('/api/auth/me', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(safeUser(req.player)); });
  return { accountEnabled, ready, origins };
}
// The path every check below compares, in lower case. Express matches routes
// without regard to case unless told otherwise, and these checks used to
// compare the path as typed: /API/admin/users reached the admin route with no
// sign-in at all (docs/bug-reports/2026-12-11-pentest.md, finding 1). server.js
// now also turns on case-sensitive routing; this keeps the checks right even
// where a router is mounted without it.
const routePath = (req) => String(req.path || '').toLowerCase();

module.exports = { authSchemaSql, ensureAuthSchema, installAuth };
