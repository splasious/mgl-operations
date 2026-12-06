/* =====================================================================
 * MGL login, sessions, hierarchy security (Employee → Team Director → Management), admin & portal API
 * ---------------------------------------------------------------------
 * - Passwords: scrypt (Node crypto), never stored or logged in clear text.
 * - Sessions: random 256-bit token in an HttpOnly SameSite cookie; only its SHA-256 is stored.
 * - Every signed-in request runs inside PostgreSQL as role mgl_rls with mgl.uid / mgl.role / mgl.team set,
 *   so row-level security (sql/008) decides what each person can read or change — in every module.
 * ===================================================================== */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const ALS = new AsyncLocalStorage();

const COOKIE = 'mgl_sid';
const IDLE_MIN = +process.env.SESSION_IDLE_MIN || 120;      // sign out after 2 h idle
const MAX_HOURS = +process.env.SESSION_MAX_HOURS || 12;     // and after 12 h in any case
const LOCK_AFTER = 5, LOCK_MIN = 15;
const ROLES = ['employee', 'director', 'management'];
const ROLE_LABEL = { employee: 'Employee', director: 'Team Director', management: 'Management' };
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;

/* ---------- run every query as the signed-in user ---------- */
function patchPool(pool) {
  const rawConnect = pool.connect.bind(pool);
  pool.connect = async (...a) => {
    if (a.length) return rawConnect(...a);
    const c = await rawConnect(), u = ALS.getStore();
    try {
      await c.query("SELECT set_config('mgl.uid',$1,false), set_config('mgl.role',$2,false), set_config('mgl.team',$3,false), set_config('mgl.email',$4,false), set_config('role',$5,false)",
        [u ? String(u.id) : '', u ? u.role : '', u && u.team_id ? String(u.team_id) : '', u ? u.email : '', u ? 'mgl_rls' : 'none']);
    } catch (e) { c.release(true); throw e; }
    return c;
  };
  pool.query = async (text, params) => { const c = await pool.connect(); try { return await c.query(text, params); } finally { c.release(); } };
  pool.sys = (text, params) => ALS.exit(() => pool.query(text, params));    // auth tables, outside any user context
  return pool;
}

/* ---------- passwords & tokens ---------- */
const SCRYPT = { N: 131072, r: 8, p: 1 };   // OWASP 2024+: N=2^17, r=8, p=1
const scrypt = (pw, salt, o = SCRYPT) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, { ...o, maxmem: 256 * 1024 * 1024 }, (e, k) => e ? no(e) : ok(k)));
async function hashPw(pw) { const salt = crypto.randomBytes(16); return `scrypt2$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${(await scrypt(pw, salt)).toString('hex')}`; }
async function checkPw(pw, stored) {
  const parts = String(stored || '').split('$');
  let o, salt, hex;
  if (parts[0] === 'scrypt2' && parts.length === 6) { o = { N: +parts[1], r: +parts[2], p: +parts[3] }; salt = parts[4]; hex = parts[5]; }
  else if (parts[0] === 'scrypt' && parts.length === 3) { o = { N: 16384, r: 8, p: 1 }; salt = parts[1]; hex = parts[2]; }   // older hashes, upgraded at next sign-in
  else { await scrypt('x', 'pad'); return false; }
  const k = await scrypt(String(pw), Buffer.from(salt, 'hex'), o), h = Buffer.from(hex, 'hex');
  return h.length === k.length && crypto.timingSafeEqual(h, k);
}
const needsRehash = stored => !String(stored || '').startsWith(`scrypt2$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$`);
const pwProblem = pw => { pw = String(pw || ''); if (pw.length < 10) return 'Password must be at least 10 characters'; if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers'; if (pw.length > 200) return 'Password is too long'; return null; };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const tempPassword = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; let s = ''; const b = crypto.randomBytes(14); for (const x of b) s += A[x % A.length]; return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12) + '7'; };
/* Split an HTML page at each real <script tag the way a browser parses it (a script's text runs to the first
 * </script), so a nonce can be added to every script tag without touching '<script' text inside inline code. */
function scriptSplit(html) {
  const low = html.toLowerCase(), parts = []; let i = 0, from = 0;
  for (;;) {
    const j = low.indexOf('<script', i); if (j < 0) break;
    const ch = low.charAt(j + 7);
    if (ch !== '>' && !/\s/.test(ch)) { i = j + 7; continue; }
    parts.push(html.slice(from, j + 7)); from = j + 7;
    const end = low.indexOf('</script', j + 7); if (end < 0) break;
    i = end + 8;
  }
  parts.push(html.slice(from));
  return parts;
}
const cookies = req =>Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const ipOf = req => String(req.ip || req.socket?.remoteAddress || '').slice(0, 60);

/* ---------- rate limits (shared by every server instance: counted in PostgreSQL) ---------- */
/* fixed-window counter. bucket = the moment the window ends (Unix seconds), so windows of every length share one scale
 * and the occasional clean-up removes only windows that are already over (it used to compare against a minutes-based
 * number, which wiped every live counter longer than one minute and let the sign-in / reset / email limits restart) */
async function hit(pool, key, max, windowSec) {
  const now = Math.floor(Date.now() / 1000), ends = (Math.floor(now / windowSec) + 1) * windowSec;
  const r = await pool.sys(`INSERT INTO mgl.rate_limit (key, bucket, n) VALUES ($1, $2, 1) ON CONFLICT (key, bucket) DO UPDATE SET n = mgl.rate_limit.n + 1 RETURNING n`, [String(key).slice(0, 200), ends]);
  if (Math.random() < 0.01) pool.sys('DELETE FROM mgl.rate_limit WHERE bucket <= $1', [now]).catch(() => {});
  return r.rows[0].n <= max;
}
/* ---------- two-step sign-in: TOTP (RFC 6238 — 6 digits, 30 s, SHA-1; Microsoft / Google Authenticator, 1Password …) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = buf => { let bits = 0, v = 0, out = ''; for (const x of buf) { v = ((v << 8) | x) & 0xffff; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
const b32dec = s => { let bits = 0, v = 0; const out = []; for (const ch of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) { v = ((v << 5) | B32.indexOf(ch)) & 0xffff; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totpAt = (secret, step) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac('sha1', b32dec(secret)).update(b).digest(), o = h[h.length - 1] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
/* the accepted 30-second step (one step either side for clock drift) — never one at or before lastStep, so a code works once */
function totpStep(secret, code, lastStep) {
  code = String(code || '').replace(/\s/g, ''); if (!secret || !/^\d{6}$/.test(code)) return null;
  const now = Math.floor(Date.now() / 30000);
  for (const st of [now - 1, now, now + 1]) if (st > (+lastStep || 0) && crypto.timingSafeEqual(Buffer.from(totpAt(secret, st)), Buffer.from(code))) return st;
  return null;
}
const normRc = c => String(c || '').toLowerCase().replace(/[^0-9a-f]/g, '');
const recoveryCodes = () => Array.from({ length: 10 }, () => { const h = crypto.randomBytes(5).toString('hex'); return h.slice(0, 5) + '-' + h.slice(5); });
/* MFA_REQUIRED_ROLES=management (or management,director,employee): those users must set up two-step sign-in before working */
const MFA_ROLES = String(process.env.MFA_REQUIRED_ROLES || '').toLowerCase().split(/[\s,]+/).filter(r => ROLES.includes(r));
/* TWO_STEP_SIGNIN=off pauses two-step sign-in for everyone (testing phase): password only, nothing to set up, and the
 * API & Integrations module opens without it. Codes already set up are kept and are asked again once the setting is removed. */
const MFA_OFF = /^(off|0|false|no|paused)$/i.test(String(process.env.TWO_STEP_SIGNIN || '').trim());
if (MFA_OFF) console.warn('Two-step sign-in is PAUSED (TWO_STEP_SIGNIN=off) — sign-in needs the password only');
const mfaRequired = u => !MFA_OFF && MFA_ROLES.includes(u.role) && !u.mfa;
const NO_MFA = 'mfa_secret = NULL, mfa_pending = NULL, mfa_recovery = NULL, mfa_last_step = NULL, mfa_enabled_at = NULL';
const tooMany = (res, what) => res.status(429).json({ error: `Too many ${what} — please wait a few minutes and try again` });

/* ---------- main setup ---------- */
function setup(app, pool, { email, cfg, publicDir }) {
  const mailOn = async () => !!(email && await email.configured());
  patchPool(pool);
  const secure = req => req.secure || process.env.COOKIE_SECURE === '1';
  const setCookie = (req, res, token, maxAgeSec) => res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure(req) ? '; Secure' : ''}`);
  const clearCookie = (req, res) => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(req) ? '; Secure' : ''}`);

  async function sessionUser(req) {
    const tok = cookies(req)[COOKIE]; if (!tok || tok.length > 100) return null;
    const r = await pool.sys(`SELECT s.token_hash, s.last_seen, u.id, u.email, u.name, u.role, u.team_id, u.title, u.must_change, (u.mfa_secret IS NOT NULL) AS mfa, u.api_admin, t.name AS team
      FROM mgl.app_session s JOIN mgl.app_user u ON u.id = s.user_id LEFT JOIN mgl.team t ON t.id = u.team_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND s.last_seen > now() - make_interval(mins => $2) AND u.active`, [sha(tok), IDLE_MIN]);
    const u = r.rows[0]; if (!u) return null;
    if (Date.now() - new Date(u.last_seen) > 60000) pool.sys('UPDATE mgl.app_session SET last_seen = now() WHERE token_hash = $1', [u.token_hash]).catch(() => {});
    delete u.token_hash; delete u.last_seen; return u;
  }
  const meJson = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, role_label: ROLE_LABEL[u.role], team_id: u.team_id, team: u.team || null, title: u.title || '', must_change: !!u.must_change, mfa: !!u.mfa, mfa_required: mfaRequired(u), mfa_paused: MFA_OFF, api_admin: u.role === 'management' && !!u.api_admin });

  /* ---- guard for everything else under /api ---- */
  const OPEN = new Set(['/auth/login', '/auth/mfa', '/auth/logout', '/auth/forgot', '/auth/reset', '/qbo/callback', '/tracking/cron', '/aes/cron', '/aes/callback']);   // cron: CRON_SECRET or a global limit, counts only · AES call-back: HMAC-signed
  const GUARDS = [   // company-level actions
    ['PUT', /^\/settings$/, ['management'], 'Only Management can change company-wide settings'],
    ['PUT', /^\/mis\/targets$/, ['management'], 'Only Management can set targets'],
    ['PUT', /^\/carriers$/, ['director', 'management'], 'Only Team Directors and Management can edit the carrier list'],
    ['DELETE', /^\/crm\/orgs\//, ['director', 'management'], 'Only Team Directors and Management can delete CRM companies'],
    ['GET', /^\/qbo\/connect$/, ['management'], 'Only Management can connect QuickBooks'],
    ['ALL', /^\/integrations(\/|$)/, ['management'], 'API & Integrations is for Management'],
    ['ALL', /^\/admin\//, ['management'], 'Management only']
  ];
  app.use('/api', async (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {   // CSRF: cross-site requests are refused (also for sign-in and reset)
      const o = req.get('origin') || req.get('referer'); if (o) { try { if (new URL(o).host !== req.get('host')) return res.status(403).json({ error: 'Cross-site request refused' }); } catch (e) { return res.status(403).json({ error: 'Bad origin' }); } }
      if (!/application\/json/i.test(req.get('content-type') || '') && req.path !== '/auth/logout') return res.status(415).json({ error: 'JSON requests only' });
    }
    if (OPEN.has(req.path)) return next();
    let u; try { u = await sessionUser(req); } catch (e) { console.error(e); return res.status(503).json({ error: 'Database unavailable' }); }
    if (!u) return res.status(401).json({ error: 'Please sign in', login: '/login.html' });
    if (u.must_change && !['/auth/me', '/auth/password'].includes(req.path)) return res.status(403).json({ error: 'Please change your temporary password first', change: '/portal.html#account' });
    if (mfaRequired(u) && !['/auth/me', '/auth/password', '/auth/mfa/setup', '/auth/mfa/enable', '/auth/logout-all'].includes(req.path)) return res.status(403).json({ error: 'Please turn on two-step sign-in first (My account)', change: '/portal.html#account' });
    for (const [m, re, roles, msg] of GUARDS) if ((m === 'ALL' || m === req.method) && re.test(req.path) && !roles.includes(u.role)) return res.status(403).json({ error: msg });
    const outbound = req.method === 'POST' && (/\/email$/.test(req.path) || req.path === '/email' || /\/submit$/.test(req.path) || /\/inttra$/.test(req.path));
    if (outbound && !(await hit(pool, 'mail-user:' + u.id, 60, 3600))) return tooMany(res, 'emails / carrier submissions this hour');
    if (req.path === '/ai' && req.method === 'POST' && !(await hit(pool, 'ai-user:' + u.id, 150, 3600))) return tooMany(res, 'AI requests this hour');
    if (!(await hit(pool, 'api-user:' + u.id, 3000, 300))) return tooMany(res, 'requests');
    req.auth = u; req.user = u.email;                        // req.user is what the modules record as actor
    ALS.run(u, () => next());
  });

  /* ---- auth routes (no session needed) ---- */
  app.post('/api/auth/login', async (req, res) => {
    try {
      const ip = ipOf(req), email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200), pw = String(req.body?.password || '').slice(0, 200);
      if (!(await hit(pool, 'login-ip:' + ip, 30, 900)) || !(await hit(pool, 'login-email:' + email, 15, 900))) return tooMany(res, 'sign-in attempts');
      const r = await pool.sys('SELECT * FROM mgl.app_user WHERE lower(email) = $1', [email]), u = r.rows[0];
      const log = (ok, reason) => pool.sys('INSERT INTO mgl.login_log (email, user_id, ok, reason, ip) VALUES ($1,$2,$3,$4,$5)', [email.slice(0, 200), u?.id || null, ok, reason, ip]).catch(() => {});
      if (u && u.locked_until && new Date(u.locked_until) > new Date()) { await log(false, 'locked'); return res.status(423).json({ error: `Account locked after ${LOCK_AFTER} wrong passwords — try again after ${new Date(u.locked_until).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' })} ET or ask Management to unlock it` }); }
      const good = await checkPw(pw, u?.pass_hash);
      if (!u || !good || !u.active) {
        if (u && !good) await pool.sys(`UPDATE mgl.app_user SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END WHERE id = $1`, [u.id, LOCK_AFTER, LOCK_MIN]);
        await log(false, !u ? 'unknown email' : !good ? 'wrong password' : 'inactive');
        return res.status(401).json({ error: 'Email or password is not correct' });
      }
      if (needsRehash(u.pass_hash)) pool.sys('UPDATE mgl.app_user SET pass_hash = $2 WHERE id = $1', [u.id, await hashPw(pw)]).catch(() => {});
      if (u.mfa_secret && !MFA_OFF) {   // two-step sign-in: the password alone does not open a session
        const ticket = crypto.randomBytes(32).toString('base64url');
        await pool.sys(`INSERT INTO mgl.mfa_challenge (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '5 minutes')`, [sha(ticket), u.id]);
        pool.sys('DELETE FROM mgl.mfa_challenge WHERE expires_at < now()').catch(() => {});
        return res.json({ ok: true, mfa: true, ticket });
      }
      await log(true, null);
      await startSession(req, res, u, ip);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Sign-in failed — please try again' }); }
  });
  async function startSession(req, res, u, ip) {
    const token = crypto.randomBytes(32).toString('base64url');
    await pool.sys(`INSERT INTO mgl.app_session (token_hash, user_id, expires_at, ip, user_agent) VALUES ($1,$2, now() + make_interval(hours => $3), $4, $5)`, [sha(token), u.id, MAX_HOURS, ip, String(req.get('user-agent') || '').slice(0, 300)]);
    await pool.sys('UPDATE mgl.app_user SET failed_logins = 0, locked_until = NULL, last_login = now() WHERE id = $1', [u.id]);
    await pool.sys('DELETE FROM mgl.app_session WHERE expires_at < now() OR last_seen < now() - interval \'7 days\'').catch(() => {});
    setCookie(req, res, token, MAX_HOURS * 3600);
    const team = u.team_id ? (await pool.sys('SELECT name FROM mgl.team WHERE id = $1', [u.team_id])).rows[0]?.name : null;
    res.json({ ok: true, me: meJson({ ...u, team, mfa: !!u.mfa_secret }) });
  }
  /* second step: the 6-digit code from the authenticator app, or one of the recovery codes */
  app.post('/api/auth/mfa', async (req, res) => {
    try {
      const ip = ipOf(req), th = sha(String(req.body?.ticket || '')), code = String(req.body?.code || '').slice(0, 40);
      if (!(await hit(pool, 'mfa-ip:' + ip, 30, 900))) return tooMany(res, 'sign-in attempts');
      const ch = (await pool.sys('UPDATE mgl.mfa_challenge SET attempts = attempts + 1 WHERE token_hash = $1 AND expires_at > now() RETURNING user_id, attempts', [th])).rows[0];
      const restart = () => res.status(401).json({ error: 'This sign-in has expired — enter your email and password again', restart: true });
      if (!ch) return restart();
      if (ch.attempts > 5) { await pool.sys('DELETE FROM mgl.mfa_challenge WHERE token_hash = $1', [th]); return restart(); }
      const u = (await pool.sys('SELECT * FROM mgl.app_user WHERE id = $1', [ch.user_id])).rows[0];
      if (!u || !u.active || !u.mfa_secret) { await pool.sys('DELETE FROM mgl.mfa_challenge WHERE token_hash = $1', [th]); return restart(); }
      const log = (ok, reason) => pool.sys('INSERT INTO mgl.login_log (email, user_id, ok, reason, ip) VALUES ($1,$2,$3,$4,$5)', [u.email, u.id, ok, reason, ip]).catch(() => {});
      if (u.locked_until && new Date(u.locked_until) > new Date()) { await log(false, 'locked'); return res.status(423).json({ error: 'Account locked after too many wrong codes — try again in 15 minutes or ask Management to unlock it' }); }
      let ok = false, via = 'code';
      const st = totpStep(u.mfa_secret, code, u.mfa_last_step);
      if (st) ok = (await pool.sys('UPDATE mgl.app_user SET mfa_last_step = $2 WHERE id = $1 AND coalesce(mfa_last_step, 0) < $2', [u.id, st])).rowCount > 0;
      else if (normRc(code).length === 10) { ok = (await pool.sys('UPDATE mgl.app_user SET mfa_recovery = array_remove(mfa_recovery, $2) WHERE id = $1 AND $2 = ANY(mfa_recovery)', [u.id, sha(normRc(code))])).rowCount > 0; via = 'recovery'; }
      if (!ok) {
        await pool.sys(`UPDATE mgl.app_user SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END WHERE id = $1`, [u.id, LOCK_AFTER, LOCK_MIN]);
        await log(false, 'wrong two-step code');
        return res.status(401).json({ error: 'That code is not correct — enter the current 6-digit code from your authenticator app, or a recovery code' });
      }
      await pool.sys('DELETE FROM mgl.mfa_challenge WHERE token_hash = $1', [th]);
      await log(true, via === 'recovery' ? 'recovery code used' : null);
      await startSession(req, res, u, ip);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Sign-in failed — please try again' }); }
  });
  app.post('/api/auth/logout', async (req, res) => {
    const tok = cookies(req)[COOKIE]; if (tok) await pool.sys('DELETE FROM mgl.app_session WHERE token_hash = $1', [sha(tok)]).catch(() => {});
    clearCookie(req, res); res.json({ ok: true });
  });
  app.post('/api/auth/forgot', async (req, res) => {
    const addr = String(req.body?.email || '').trim().toLowerCase().slice(0, 200), on = await mailOn();
    if (!(await hit(pool, 'forgot-ip:' + ipOf(req), 5, 3600)) || !(await hit(pool, 'forgot-email:' + addr, 3, 3600))) return tooMany(res, 'reset requests');
    try {
      const u = (await pool.sys('SELECT id, name, email FROM mgl.app_user WHERE lower(email) = $1 AND active', [addr])).rows[0];
      if (u && on) {
        const tok = crypto.randomBytes(32).toString('base64url');
        await pool.sys(`INSERT INTO mgl.password_reset (token_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '1 hour')`, [sha(tok), u.id]);
        const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
        await email.send({ to: u.email, subject: 'MGL Operations — reset your password',
          text: `Hello ${u.name},\n\nUse this link within 1 hour to set a new password:\n${base}/login.html?reset=${tok}\n\nIf you did not ask for this, ignore this email — your password stays the same.\n\nMiami Global Lines` });
      }
    } catch (e) { console.error(e); }
    res.json({ ok: true, message: on ? 'If that email is registered, a reset link has been sent.' : 'Email is not set up on the server — ask Management to reset your password.' });
  });
  app.post('/api/auth/reset', async (req, res) => {
    if (!(await hit(pool, 'reset-ip:' + ipOf(req), 10, 3600))) return tooMany(res, 'reset attempts');
    const { token, password } = req.body || {}, bad = pwProblem(password); if (bad) return res.status(400).json({ error: bad });
    const r = await pool.sys('SELECT user_id FROM mgl.password_reset WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha(String(token || ''))]);
    if (!r.rowCount) return res.status(400).json({ error: 'This reset link is invalid or has expired — request a new one' });
    await pool.sys('UPDATE mgl.password_reset SET used_at = now() WHERE token_hash = $1', [sha(String(token))]);
    await pool.sys('UPDATE mgl.app_user SET pass_hash = $2, must_change = false, failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = $1', [r.rows[0].user_id, await hashPw(password)]);
    await pool.sys('DELETE FROM mgl.app_session WHERE user_id = $1', [r.rows[0].user_id]);
    res.json({ ok: true });
  });

  /* ---- signed-in routes ---- */
  app.get('/api/auth/me', (req, res) => res.json({ me: meJson(req.auth), idle_minutes: IDLE_MIN }));
  /* personal preferences of the signed-in user (e.g. booking carrier order / hidden carriers) */
  app.get('/api/auth/prefs/:key', async (req, res, next) => {
    try { if (!/^[a-z0-9_.-]{1,40}$/.test(req.params.key)) return res.status(400).json({ error: 'Bad key' });
      const r = await pool.sys('SELECT value FROM mgl.user_pref WHERE user_id = $1 AND key = $2', [req.auth.id, req.params.key]);
      res.json({ value: r.rows[0]?.value ?? null }); } catch (e) { next(e); }
  });
  app.put('/api/auth/prefs/:key', async (req, res, next) => {
    try { if (!/^[a-z0-9_.-]{1,40}$/.test(req.params.key)) return res.status(400).json({ error: 'Bad key' });
      const v = req.body?.value; if (v === undefined || typeof v !== 'object' || JSON.stringify(v).length > 20000) return res.status(400).json({ error: 'Preference value must be a JSON object under 20 KB' });
      await pool.sys('INSERT INTO mgl.user_pref (user_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()', [req.auth.id, req.params.key, JSON.stringify(v)]);
      res.json({ ok: true }); } catch (e) { next(e); }
  });
  app.post('/api/auth/password', async (req, res) => {
    if (!(await hit(pool, 'pw-user:' + req.auth.id, 10, 900))) return tooMany(res, 'password attempts');
    const { current, password } = req.body || {}, bad = pwProblem(password); if (bad) return res.status(400).json({ error: bad });
    const u = (await pool.sys('SELECT pass_hash FROM mgl.app_user WHERE id = $1', [req.auth.id])).rows[0];
    if (!(await checkPw(current, u?.pass_hash))) return res.status(400).json({ error: 'Current password is not correct' });
    if (await checkPw(password, u.pass_hash)) return res.status(400).json({ error: 'Choose a new password, different from the current one' });
    await pool.sys('UPDATE mgl.app_user SET pass_hash = $2, must_change = false, updated_at = now() WHERE id = $1', [req.auth.id, await hashPw(password)]);
    const tok = cookies(req)[COOKIE]; await pool.sys('DELETE FROM mgl.app_session WHERE user_id = $1 AND token_hash <> $2', [req.auth.id, sha(tok || '')]);
    res.json({ ok: true });
  });
  const pwUser = id => pool.sys('SELECT pass_hash, mfa_secret, mfa_pending, mfa_last_step FROM mgl.app_user WHERE id = $1', [id]).then(r => r.rows[0]);
  const auditSys = (action, detail, actor) => pool.sys('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', [action, JSON.stringify(detail), actor]);
  app.post('/api/auth/mfa/setup', async (req, res, next) => {
    try {
      if (!(await hit(pool, 'mfa-setup:' + req.auth.id, 20, 3600))) return tooMany(res, 'set-up attempts');
      const u = await pwUser(req.auth.id);
      if (u.mfa_secret) return res.status(409).json({ error: 'Two-step sign-in is already on' });
      if (!(await checkPw(req.body?.password, u.pass_hash))) return res.status(400).json({ error: 'Password is not correct' });
      const secret = b32enc(crypto.randomBytes(20));
      await pool.sys('UPDATE mgl.app_user SET mfa_pending = $2 WHERE id = $1', [req.auth.id, secret]);
      res.json({ secret, uri: `otpauth://totp/${encodeURIComponent('MGL Operations:' + req.auth.email)}?secret=${secret}&issuer=${encodeURIComponent('MGL Operations')}&algorithm=SHA1&digits=6&period=30` });
    } catch (e) { next(e); }
  });
  app.post('/api/auth/mfa/enable', async (req, res, next) => {
    try {
      if (!(await hit(pool, 'mfa-enable:' + req.auth.id, 10, 900))) return tooMany(res, 'attempts');
      const u = await pwUser(req.auth.id);
      if (u.mfa_secret) return res.status(409).json({ error: 'Two-step sign-in is already on' });
      if (!u.mfa_pending) return res.status(400).json({ error: 'Start the set-up again' });
      const st = totpStep(u.mfa_pending, req.body?.code, 0);
      if (!st) return res.status(400).json({ error: 'That code is not correct — scan the QR code again and enter the current 6-digit code' });
      const codes = recoveryCodes();
      await pool.sys(`UPDATE mgl.app_user SET mfa_secret = mfa_pending, mfa_pending = NULL, mfa_last_step = $2, mfa_recovery = $3, mfa_enabled_at = now(), updated_at = now() WHERE id = $1`, [req.auth.id, st, codes.map(c => sha(normRc(c)))]);
      await pool.sys('DELETE FROM mgl.app_session WHERE user_id = $1 AND token_hash <> $2', [req.auth.id, sha(cookies(req)[COOKIE] || '')]);   // other devices sign in again, with the code
      await auditSys('MFA_ENABLED', { id: req.auth.id }, req.user);
      res.json({ ok: true, recovery_codes: codes });
    } catch (e) { next(e); }
  });
  app.post('/api/auth/mfa/disable', async (req, res, next) => {
    try {
      if (!(await hit(pool, 'mfa-disable:' + req.auth.id, 10, 900))) return tooMany(res, 'attempts');
      if (MFA_ROLES.includes(req.auth.role)) return res.status(403).json({ error: 'Two-step sign-in is required for your role and cannot be turned off' });
      const u = await pwUser(req.auth.id);
      if (!u.mfa_secret) return res.json({ ok: true });
      if (!(await checkPw(req.body?.password, u.pass_hash))) return res.status(400).json({ error: 'Password is not correct' });
      if (!totpStep(u.mfa_secret, req.body?.code, u.mfa_last_step)) return res.status(400).json({ error: 'That code is not correct' });
      await pool.sys(`UPDATE mgl.app_user SET ${NO_MFA}, updated_at = now() WHERE id = $1`, [req.auth.id]);
      await auditSys('MFA_DISABLED', { id: req.auth.id }, req.user);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
  app.post('/api/auth/mfa/recovery', async (req, res, next) => {
    try {
      if (!(await hit(pool, 'mfa-rc:' + req.auth.id, 10, 3600))) return tooMany(res, 'attempts');
      const u = await pwUser(req.auth.id);
      if (!u.mfa_secret) return res.status(400).json({ error: 'Two-step sign-in is not on' });
      if (!(await checkPw(req.body?.password, u.pass_hash))) return res.status(400).json({ error: 'Password is not correct' });
      const codes = recoveryCodes();
      await pool.sys('UPDATE mgl.app_user SET mfa_recovery = $2 WHERE id = $1', [req.auth.id, codes.map(c => sha(normRc(c)))]);
      await auditSys('MFA_RECOVERY_CODES', { id: req.auth.id }, req.user);
      res.json({ ok: true, recovery_codes: codes });
    } catch (e) { next(e); }
  });
  app.post('/api/auth/logout-all', async (req, res) => { await pool.sys('DELETE FROM mgl.app_session WHERE user_id = $1', [req.auth.id]); clearCookie(req, res); res.json({ ok: true }); });

  /* people this user may see / assign to (scope follows the hierarchy) */
  const scopeSql = (u, alias = 'u') => u.role === 'management' ? 'true' : u.role === 'director' ? `(${alias}.team_id = ${+u.team_id || 0} OR ${alias}.id = ${+u.id})` : `${alias}.id = ${+u.id}`;
  app.get('/api/portal/summary', async (req, res, next) => {
    try {
      const q = (s, p) => pool.query(s, p).then(r => r.rows).catch(e => { console.error(e.message); return []; });
      const [stages, quotes, invoices, invoiced, bls, drs, bookings] = await Promise.all([
        q(`SELECT stage, count(*)::int AS n FROM mgl.job GROUP BY stage`),
        q(`SELECT count(*) FILTER (WHERE status = 'Sent')::int AS open, count(*) FILTER (WHERE status = 'Accepted' AND quote_date >= date_trunc('month', now()))::int AS won_month,
                  coalesce(sum(total_sell_usd) FILTER (WHERE status = 'Accepted' AND quote_date >= date_trunc('year', now())), 0)::float AS won_ytd,
                  coalesce(sum(profit_usd) FILTER (WHERE status = 'Accepted' AND quote_date >= date_trunc('year', now())), 0)::float AS gp_ytd FROM mgl.quotation WHERE is_current`),
        q(`SELECT count(*) FILTER (WHERE status IN ('Approved','Sent','Partially paid') AND balance > 0)::int AS open, coalesce(sum(balance) FILTER (WHERE status IN ('Approved','Sent','Partially paid')), 0)::float AS ar,
                  count(*) FILTER (WHERE status IN ('Approved','Sent','Partially paid') AND balance > 0 AND due_date < current_date)::int AS overdue,
                  count(*) FILTER (WHERE status = 'Draft')::int AS drafts FROM mgl.invoice WHERE inv_type = 'Invoice'`),
        q(`SELECT coalesce(sum(mgl.inv_revenue_usd(inv_type, subtotal, total, tax, currency)), 0)::float AS rev_ytd, coalesce(sum(mgl.inv_gp_usd(inv_type, profit, currency)), 0)::float AS gp_ytd
           FROM mgl.invoice WHERE status NOT IN ('Draft','Void') AND inv_date >= date_trunc('year', now())`),
        q(`SELECT count(*) FILTER (WHERE status NOT IN ('Released','Cancelled'))::int AS open FROM mgl.bl_file`),
        q(`SELECT count(*) FILTER (WHERE status NOT IN ('Delivered to terminal','Cancelled'))::int AS open FROM mgl.dock_receipt`),
        q(`SELECT count(*) FILTER (WHERE status NOT IN ('Confirmed','Cancelled'))::int AS open FROM mgl.booking`)]);
      res.json({ scope: req.auth.role === 'management' ? 'All teams' : req.auth.role === 'director' ? (req.auth.team || 'My team') : 'My jobs', stages, quotes: quotes[0] || {}, invoices: { ...(invoices[0] || {}), ...(invoiced[0] || {}) }, bl_open: bls[0]?.open || 0, dr_open: drs[0]?.open || 0, bookings_open: bookings[0]?.open || 0 });
    } catch (e) { next(e); }
  });
  app.get('/api/portal/people', async (req, res, next) => {
    try {
      const r = await pool.query(`SELECT u.id, u.name, u.email, u.role, u.title, u.team_id, t.name AS team, u.active, u.last_login,
        (SELECT count(*) FROM mgl.job j WHERE j.owner_id = u.id)::int AS jobs,
        (SELECT count(*) FROM mgl.job j WHERE j.owner_id = u.id AND j.stage NOT IN ('CLOSED','CANCELLED'))::int AS open_jobs,
        (SELECT count(*) FROM mgl.quotation q WHERE q.owner_id = u.id AND q.is_current AND q.status = 'Sent')::int AS open_quotes,
        (SELECT coalesce(sum(mgl.inv_revenue_usd(i.inv_type, i.subtotal, i.total, i.tax, i.currency)), 0) FROM mgl.invoice i WHERE i.owner_id = u.id AND i.status NOT IN ('Draft','Void') AND i.inv_date >= date_trunc('year', now()))::float AS inv_ytd,
        (SELECT coalesce(sum(mgl.inv_gp_usd(i.inv_type, i.profit, i.currency)), 0) FROM mgl.invoice i WHERE i.owner_id = u.id AND i.status NOT IN ('Draft','Void') AND i.inv_date >= date_trunc('year', now()))::float AS gp_ytd,
        (SELECT coalesce(sum(q.total_sell_usd), 0) FROM mgl.quotation q WHERE q.owner_id = u.id AND q.is_current AND q.status = 'Accepted' AND q.quote_date >= date_trunc('year', now()))::float AS won_ytd,
        (SELECT coalesce(sum(i.balance), 0) FROM mgl.invoice i WHERE i.owner_id = u.id AND i.inv_type = 'Invoice' AND i.status IN ('Approved','Sent','Partially paid'))::float AS ar,
        (SELECT count(*) FROM mgl.invoice i WHERE i.owner_id = u.id AND i.inv_type = 'Invoice' AND i.status IN ('Approved','Sent','Partially paid') AND i.balance > 0 AND i.due_date < current_date)::int AS overdue
        FROM mgl.app_user u LEFT JOIN mgl.team t ON t.id = u.team_id WHERE ${scopeSql(req.auth)} ORDER BY t.name NULLS FIRST, u.role DESC, u.name`);
      const teams = (await pool.query(`SELECT t.id, t.name, t.office, t.director_id, d.name AS director FROM mgl.team t LEFT JOIN mgl.app_user d ON d.id = t.director_id WHERE t.active ${req.auth.role === 'management' ? '' : 'AND t.id = ' + (+req.auth.team_id || 0)} ORDER BY t.name`)).rows;
      res.json({ items: r.rows, teams });
    } catch (e) { next(e); }
  });
  /* reassign a job (and everything under its MGL Ref) — Director within the team, Management anywhere */
  app.post('/api/jobs/:ref/owner', async (req, res, next) => {
    try {
      if (req.auth.role === 'employee') return res.status(403).json({ error: 'Only Team Directors and Management can reassign jobs' });
      const ref = String(req.params.ref).toUpperCase(), uid = +req.body?.user_id;
      const tu = (await pool.sys('SELECT id, name, team_id, active FROM mgl.app_user WHERE id = $1', [uid])).rows[0];
      if (!tu || !tu.active) return res.status(400).json({ error: 'Choose an active user' });
      if (req.auth.role === 'director' && tu.team_id !== req.auth.team_id) return res.status(403).json({ error: 'You can only assign jobs to members of your team' });
      const out = await txUser(async c => {
        const j = await c.query('SELECT owner_id FROM mgl.job WHERE mgl_ref = $1', [ref]); if (!j.rowCount) return null;
        await c.query('UPDATE mgl.job SET owner_id = $2, team_id = $3, updated_at = now() WHERE mgl_ref = $1', [ref, tu.id, tu.team_id]);
        let n = 0; for (const t of ['quotation', 'booking', 'dock_receipt', 'bl_file', 'invoice']) n += (await c.query(`UPDATE mgl.${t} SET owner_id = $2, team_id = $3 WHERE mgl_ref = $1`, [ref, tu.id, tu.team_id])).rowCount;
        await c.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, 'JOB_REASSIGNED', JSON.stringify({ from: j.rows[0].owner_id, to: tu.id, records: n }), req.user]);
        return n;
      });
      if (out == null) return res.status(404).json({ error: `Job ${ref} not found in your scope` });
      res.json({ ok: true, owner: tu.name, records: out });
    } catch (e) { next(e); }
  });
  async function txUser(fn) { const c = await pool.connect(); try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); } }

  /* ---- admin: users & teams (Management) ---- */
  const userCols = `u.id, u.email, u.name, u.role, u.title, u.team_id, t.name AS team, u.active, u.must_change, u.last_login, u.failed_logins, (u.locked_until > now()) AS locked, (u.mfa_secret IS NOT NULL) AS mfa, u.api_admin, u.created_at`;
  app.get('/api/admin/users', async (req, res) => { const r = await pool.sys(`SELECT ${userCols} FROM mgl.app_user u LEFT JOIN mgl.team t ON t.id = u.team_id ORDER BY u.active DESC, t.name NULLS FIRST, u.name`); res.json({ items: r.rows }); });
  const checkUserBody = (b, partial) => {
    if (!partial || b.email != null) { if (!EMAIL_RE.test(String(b.email || '').trim())) return 'Enter a valid email address'; }
    if (!partial || b.name != null) { if (!String(b.name || '').trim()) return 'Enter the person\'s name'; }
    if (b.role != null && !ROLES.includes(b.role)) return 'Role must be Employee, Team Director or Management';
    return null;
  };
  app.post('/api/admin/users', async (req, res, next) => {
    try {
      const b = req.body || {}, bad = checkUserBody(b); if (bad) return res.status(400).json({ error: bad });
      const role = b.role || 'employee', team = role === 'management' ? (b.team_id ? +b.team_id : null) : +b.team_id || null;
      if (role !== 'management' && !team) return res.status(400).json({ error: 'Employees and Team Directors must belong to a team' });
      const pw = b.password ? String(b.password) : tempPassword(); const pbad = pwProblem(pw); if (pbad) return res.status(400).json({ error: pbad });
      const r = await pool.sys(`INSERT INTO mgl.app_user (email, name, role, team_id, title, pass_hash, must_change, created_by) VALUES ($1,$2,$3,$4,$5,$6,true,$7) RETURNING id`,
        [String(b.email).trim().toLowerCase(), String(b.name).trim().slice(0, 120), role, team, String(b.title || '').slice(0, 80) || null, await hashPw(pw), req.user]).catch(e => { if (e.code === '23505') { const x = new Error('A user with this email already exists'); x.status = 409; throw x; } throw e; });
      if (role === 'director' && team && b.make_director !== false) await pool.sys('UPDATE mgl.team SET director_id = $2 WHERE id = $1 AND director_id IS NULL', [team, r.rows[0].id]);
      let emailed = false;
      if (b.send_email && await mailOn()) { try { const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, ''); await email.send({ to: b.email, subject: 'Your MGL Operations login', text: `Hello ${b.name},\n\nAn MGL Operations account has been created for you.\n\nSign in: ${base}/login.html\nEmail: ${b.email}\nTemporary password: ${pw}\n\nYou will be asked to choose your own password at first sign-in.\n\nMiami Global Lines` }); emailed = true; } catch (e) { console.error(e.message); } }
      await pool.sys('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', ['USER_CREATED', JSON.stringify({ id: r.rows[0].id, email: b.email, role, team }), req.user]);
      res.json({ ok: true, id: r.rows[0].id, temp_password: b.password ? undefined : pw, emailed });
    } catch (e) { next(e); }
  });
  app.put('/api/admin/users/:id', async (req, res, next) => {
    try {
      const id = +req.params.id, b = req.body || {}, bad = checkUserBody(b, true); if (bad) return res.status(400).json({ error: bad });
      const cur = (await pool.sys('SELECT * FROM mgl.app_user WHERE id = $1', [id])).rows[0]; if (!cur) return res.status(404).json({ error: 'User not found' });
      const role = b.role || cur.role, active = b.active == null ? cur.active : !!b.active, team = b.team_id === undefined ? cur.team_id : (b.team_id ? +b.team_id : null);
      if (role !== 'management' && !team) return res.status(400).json({ error: 'Employees and Team Directors must belong to a team' });
      /* API administrator accounts: their sign-in can only be changed by another API administrator */
      const emailChange = b.email != null && String(b.email).trim().toLowerCase() !== cur.email;
      if (cur.api_admin && !req.auth.api_admin && (b.reset_password || b.reset_mfa || emailChange || role !== cur.role || !active || b.api_admin === false))
        return res.status(403).json({ error: 'This is an API administrator account — only an API administrator can change its email, role, status, password or two-step sign-in' });
      const admins = (await pool.sys("SELECT id FROM mgl.app_user WHERE api_admin AND active AND role = 'management'")).rows.map(r => r.id);
      let apiAdmin = cur.api_admin && role === 'management';
      if (b.api_admin != null) {
        if (admins.length && !req.auth.api_admin) return res.status(403).json({ error: 'Only an API administrator can give or remove API administrator access' });
        if (b.api_admin && role !== 'management') return res.status(400).json({ error: 'API administrator access is for Management users only' });
        apiAdmin = !!b.api_admin && role === 'management';
      }
      if (cur.api_admin && (!apiAdmin || !active) && admins.length === 1 && admins[0] === id) return res.status(400).json({ error: 'At least one active API administrator must remain — give the access to someone else first' });
      if (cur.role === 'management' && (role !== 'management' || !active)) {
        const others = (await pool.sys("SELECT count(*)::int AS n FROM mgl.app_user WHERE role = 'management' AND active AND id <> $1", [id])).rows[0].n;
        if (!others) return res.status(400).json({ error: 'At least one active Management user must remain' });
      }
      let temp;
      await pool.sys(`UPDATE mgl.app_user SET email = $2, name = $3, role = $4, team_id = $5, title = $6, active = $7, updated_at = now() WHERE id = $1`,
        [id, String(b.email ?? cur.email).trim().toLowerCase(), String(b.name ?? cur.name).trim(), role, team, b.title === undefined ? cur.title : String(b.title || '').slice(0, 80) || null, active]);
      if (b.reset_password) { temp = tempPassword(); await pool.sys('UPDATE mgl.app_user SET pass_hash = $2, must_change = true, failed_logins = 0, locked_until = NULL WHERE id = $1', [id, await hashPw(temp)]); }
      if (b.unlock) await pool.sys('UPDATE mgl.app_user SET failed_logins = 0, locked_until = NULL WHERE id = $1', [id]);
      if (apiAdmin !== !!cur.api_admin) {
        await pool.sys('UPDATE mgl.app_user SET api_admin = $2 WHERE id = $1', [id, apiAdmin]);
        await pool.sys('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', [apiAdmin ? 'API_ADMIN_GRANTED' : 'API_ADMIN_REMOVED', JSON.stringify({ id, email: cur.email }), req.user]);
        alertApiAdmins(req, `API administrator access ${apiAdmin ? 'given to' : 'removed from'} ${cur.name} <${cur.email}>.`);
      }
      if (b.reset_mfa) await pool.sys(`UPDATE mgl.app_user SET ${NO_MFA} WHERE id = $1`, [id]);   // lost phone: the user sets it up again at next sign-in
      if (!active || b.reset_password || b.reset_mfa || role !== cur.role || team !== cur.team_id) await pool.sys('DELETE FROM mgl.app_session WHERE user_id = $1', [id]);   // new rights apply at next sign-in
      await pool.sys('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', ['USER_UPDATED', JSON.stringify({ id, role, team, active, reset: !!b.reset_password, reset_mfa: !!b.reset_mfa, team_changed: team !== cur.team_id }), req.user]);
      res.json({ ok: true, temp_password: temp });
    } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A user with this email already exists' }); next(e); }
  });
  app.get('/api/admin/teams', async (req, res) => { const r = await pool.sys(`SELECT t.*, d.name AS director, (SELECT count(*) FROM mgl.app_user u WHERE u.team_id = t.id AND u.active)::int AS members FROM mgl.team t LEFT JOIN mgl.app_user d ON d.id = t.director_id ORDER BY t.active DESC, t.name`); res.json({ items: r.rows }); });
  app.post('/api/admin/teams', async (req, res, next) => {
    try { const b = req.body || {}, name = String(b.name || '').trim().slice(0, 80); if (!name) return res.status(400).json({ error: 'Enter a team name' });
      const r = await pool.sys('INSERT INTO mgl.team (name, office, director_id) VALUES ($1,$2,$3) RETURNING id', [name, b.office || null, b.director_id || null]); res.json({ ok: true, id: r.rows[0].id });
    } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A team with this name already exists' }); next(e); }
  });
  app.put('/api/admin/teams/:id', async (req, res, next) => {
    try { const b = req.body || {}, id = +req.params.id;
      if (b.director_id) { const d = (await pool.sys('SELECT role, team_id FROM mgl.app_user WHERE id = $1', [b.director_id])).rows[0]; if (!d || d.role !== 'director' || d.team_id !== id) return res.status(400).json({ error: 'The Team Director must be a user with role Team Director in this team' }); }
      await pool.sys('UPDATE mgl.team SET name = coalesce($2, name), office = coalesce($3, office), director_id = $4, active = coalesce($5, active) WHERE id = $1', [id, b.name || null, b.office || null, b.director_id || null, b.active == null ? null : !!b.active]);
      res.json({ ok: true });
    } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A team with this name already exists' }); next(e); }
  });
  /* records created before logins existed (no owner yet) — grouped by the name the old modules recorded */
  const OWNED = ['job', 'quotation', 'booking', 'dock_receipt', 'bl_file', 'invoice'];
  app.get('/api/admin/unassigned', async (req, res, next) => {
    try {
      const r = await pool.query(OWNED.map(t => `SELECT '${t}' AS kind, coalesce(nullif(created_by, ''), '(unknown)') AS created_by, count(*)::int AS n FROM mgl.${t} WHERE owner_id IS NULL GROUP BY 2`).join(' UNION ALL ') + ' ORDER BY 2, 1');
      const by = {}; r.rows.forEach(x => { (by[x.created_by] = by[x.created_by] || { created_by: x.created_by, total: 0 })[x.kind] = x.n; by[x.created_by].total += x.n; });
      res.json({ items: Object.values(by).sort((a, b) => b.total - a.total) });
    } catch (e) { next(e); }
  });
  app.post('/api/admin/assign', async (req, res, next) => {
    try {
      const cb = String(req.body?.created_by ?? ''), uid = +req.body?.user_id;
      const tu = (await pool.sys('SELECT id, team_id FROM mgl.app_user WHERE id = $1 AND active', [uid])).rows[0]; if (!tu) return res.status(400).json({ error: 'Choose an active user' });
      const n = await txUser(async c => {
        const match = cb === '(unknown)' ? "coalesce(nullif(created_by, ''), '(unknown)') = '(unknown)'" : 'created_by = $3';
        const p = cb === '(unknown)' ? [tu.id, tu.team_id] : [tu.id, tu.team_id, cb];
        let k = (await c.query(`UPDATE mgl.job SET owner_id = $1, team_id = $2 WHERE owner_id IS NULL AND ${match}`, p)).rowCount;
        for (const t of OWNED.slice(1)) {
          k += (await c.query(`UPDATE mgl.${t} x SET owner_id = j.owner_id, team_id = j.team_id FROM mgl.job j WHERE x.mgl_ref = j.mgl_ref AND x.owner_id IS NULL AND j.owner_id IS NOT NULL`)).rowCount;
          k += (await c.query(`UPDATE mgl.${t} SET owner_id = $1, team_id = $2 WHERE owner_id IS NULL AND ${match}`, p)).rowCount;
        }
        await c.query('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', ['RECORDS_ASSIGNED', JSON.stringify({ created_by: cb, user_id: tu.id, records: k }), req.user]);
        return k;
      });
      res.json({ ok: true, records: n });
    } catch (e) { next(e); }
  });
  /* employee leaves → hand over their jobs; employee changes team → optionally move their history with them */
  app.post('/api/admin/transfer', async (req, res, next) => {
    try {
      const from = +req.body?.from_user_id, to = req.body?.to_user_id ? +req.body.to_user_id : null, openOnly = !!req.body?.open_only;
      const fu = (await pool.sys('SELECT id, team_id FROM mgl.app_user WHERE id = $1', [from])).rows[0]; if (!fu) return res.status(404).json({ error: 'User not found' });
      const tu = to ? (await pool.sys('SELECT id, team_id FROM mgl.app_user WHERE id = $1 AND active', [to])).rows[0] : fu;
      if (!tu) return res.status(400).json({ error: 'Choose an active user to receive the jobs' });
      const n = await txUser(async c => {
        const refs = (await c.query(`SELECT mgl_ref FROM mgl.job WHERE owner_id = $1 ${openOnly ? "AND stage NOT IN ('CLOSED','CANCELLED')" : ''}`, [from])).rows.map(r => r.mgl_ref);
        let k = (await c.query('UPDATE mgl.job SET owner_id = $2, team_id = $3 WHERE mgl_ref = ANY($1)', [refs, tu.id, tu.team_id])).rowCount;
        for (const t of OWNED.slice(1)) k += (await c.query(`UPDATE mgl.${t} SET owner_id = $2, team_id = $3 WHERE mgl_ref = ANY($1) OR (owner_id = $4 AND mgl_ref IS NULL ${openOnly ? "AND coalesce(status, '') NOT IN ('Paid','Void','Released','Cancelled','Delivered to terminal')" : ''})`, [refs, tu.id, tu.team_id, from])).rowCount;
        await c.query('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', ['JOBS_TRANSFERRED', JSON.stringify({ from, to: tu.id, team: tu.team_id, jobs: refs.length, records: k, openOnly }), req.user]);
        return { jobs: refs.length, records: k };
      });
      res.json({ ok: true, ...n });
    } catch (e) { next(e); }
  });
  app.get('/api/admin/logins', async (req, res) => { const r = await pool.sys('SELECT l.at, l.email, l.ok, l.reason, l.ip, u.name FROM mgl.login_log l LEFT JOIN mgl.app_user u ON u.id = l.user_id ORDER BY l.at DESC LIMIT 300'); res.json({ items: r.rows }); });

  /* ---- pages: every module needs a signed-in user; the user is handed to the page ---- */
  const PAGES = { '/integrations.html': 'integrations.html', '/rates.html': 'rates.html', '/tracking.html': 'tracking.html', '/aes.html': 'aes.html', '/': 'portal.html', '/portal.html': 'portal.html', '/quotation.html': 'quotation.html', '/booking.html': 'booking.html', '/crm.html': 'crm.html', '/doc-receipt.html': 'doc-receipt.html', '/documentation.html': 'documentation.html', '/invoice.html': 'invoice.html', '/dashboard.html': 'dashboard.html' };
  const cache = {};
  /* pages are cached split at every real <script> tag, so each response can stamp its own CSP nonce on them */
  const page = f => { const p = path.join(publicDir, f), m = fs.statSync(p).mtimeMs; if (!cache[f] || cache[f].m !== m) cache[f] = { m, parts: scriptSplit(fs.readFileSync(p, 'utf8')) }; return cache[f].parts; };
  const sendPage = (res, f, head = '') => {
    const nonce = res.locals.cspNonce || '', na = nonce ? ` nonce="${nonce}"` : '';
    let html = page(f).join(na);
    if (head) html = html.replace(/<head>/i, '<head>' + head.replace(/<script(?=[\s>])/g, '<script' + na));
    res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' }).type('html').send(html);
  };
  app.get('/index.html', (req, res) => res.redirect(302, '/quotation.html'));
  app.get('/login.html', async (req, res, next) => {
    try { const u = await sessionUser(req); if (u && !req.query.reset) return res.redirect(302, '/'); } catch (e) {}
    try { sendPage(res, 'login.html'); } catch (e) { next(e); }
  });
  app.get(Object.keys(PAGES), async (req, res, next) => {
    try {
      const u = await sessionUser(req);
      if (!u) return res.redirect(302, '/login.html' + (req.path === '/' ? '' : '?next=' + encodeURIComponent(req.path)));
      if ((u.must_change || mfaRequired(u)) && PAGES[req.path] !== 'portal.html') return res.redirect(302, '/portal.html#account');
      if (PAGES[req.path] === 'integrations.html' && !(u.role === 'management' && u.api_admin)) return res.redirect(302, '/');
      const me = JSON.stringify(meJson(u)).replace(/</g, '\\u003c');
      /* QuickBooks item mapping is kept once, in API & Integrations; Quotation and Invoice receive it with the page */
      const sh = { epoch: await require('./golive').dataEpoch(pool) };   // go-live time: browsers drop cached demo records once
      if (cfg && ['quotation.html', 'invoice.html'].includes(PAGES[req.path])) sh.qbo = { item_map: await cfg.getJson('qbo.item_map'), default_item: (await cfg.get('qbo.default_item')) || '', post_as: (await cfg.get('qbo.post_as')) || 'breakup' };
      const shared = JSON.stringify(sh).replace(/</g, '\\u003c');
      sendPage(res, PAGES[req.path], `<script>window.MGL_ME=${me};window.MGL_IDLE=${IDLE_MIN};window.MGL_CFG=${shared};</script><script src="/mgl-auth.js"></script>`);
    } catch (e) { next(e); }
  });

  /* tell every API administrator by email when API settings or API administrator access change */
  async function alertApiAdmins(req, what) {
    try {
      if (!(await mailOn())) return;
      const to = (await pool.sys("SELECT email FROM mgl.app_user WHERE api_admin AND active AND role = 'management'")).rows.map(r => r.email);
      if (!to.length) return;
      const when = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) + ' New York time';
      await email.send({ to, subject: 'MGL Operations — API settings changed', text: `${what}\n\nChanged by: ${req.auth.name} <${req.auth.email}>\nWhen: ${when}\nFrom IP address: ${ipOf(req)}\n\nIf you did not expect this change, sign in to MGL Operations, open API & Integrations and check the settings, then change your password.\n\nMiami Global Lines` });
    } catch (e) { console.error('API administrator alert:', e.message); }
  }
  return { ALS, hashPw, pwProblem, checkPw, alertApiAdmins };
}

/* first Management user: ADMIN_EMAIL / ADMIN_PASSWORD on start-up, or `node server.js --create-admin email "Name" password` */
async function ensureAdmin(pool, email, name, password) {
  if (!email || !password) return null;
  const n = (await pool.sys('SELECT count(*)::int AS n FROM mgl.app_user')).rows[0].n;
  if (n && !process.argv.includes('--create-admin')) return null;
  const bad = pwProblem(password); if (bad) throw new Error('Admin password: ' + bad);
  await pool.sys(`INSERT INTO mgl.app_user (email, name, role, pass_hash, must_change, created_by, api_admin) VALUES (lower($1), $2, 'management', $3, false, 'setup', true)
    ON CONFLICT ((lower(email))) DO UPDATE SET role = 'management', active = true, pass_hash = EXCLUDED.pass_hash, failed_logins = 0, locked_until = NULL, api_admin = true, ${NO_MFA}`, [email, name || 'Administrator', await hashPw(password)]);
  return email;
}
async function checkDbRole(pool) {
  const r = await pool.sys("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mgl_rls') AS role, pg_has_role(current_user, 'mgl_rls', 'MEMBER') AS member").catch(() => ({ rows: [{ role: false }] }));
  return !!(r.rows[0].role && r.rows[0].member);
}
module.exports = { setup, ensureAdmin, checkDbRole, ALS, hit, totpAt, b32dec, hashPw, MFA_OFF };
