/*
 * Miami Global Line — Freight Quotation API (reference implementation)
 * Node 18+ · Express · PostgreSQL
 *
 *   npm install
 *   cp .env.example .env      (edit DATABASE_URL etc.)
 *   npm run migrate           (creates schema mgl.*)
 *   npm start                 (serves API on /api and the HTML on /)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');

/* Use a DIRECT (non-pooled) connection: each request sets its user/role on its connection (row-level security).
   On Vercel + Neon that is DATABASE_URL_UNPOOLED; a transaction-mode pooler (PgBouncer) must not be used. */
const DB_URL = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL;
const pool = new Pool({ connectionString: DB_URL, max: process.env.VERCEL ? 3 : 10, idleTimeoutMillis: 10000, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined });
pool.on('error', e => console.error('PostgreSQL connection lost:', e.message));   // keep serving; the pool reconnects
const PORT = +process.env.PORT || 8080;
/* SMTP for "Send now from MGL server" (Office 365: smtp.office365.com:587, Gmail Workspace: smtp.gmail.com:587). SMTP_HOST=json = test mode (no real send). */
const mailer = !process.env.SMTP_HOST ? null : process.env.SMTP_HOST === 'json' ? nodemailer.createTransport({ jsonTransport: true })
  : nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 587, secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });

/* ---------------- migrate ---------------- */
async function migrate(onlyIfChanged) {
  const dir = path.join(__dirname, 'sql'), files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const sql = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')), hash = require('crypto').createHash('sha256').update(sql.join('\n')).digest('hex');
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(7342001)');            // one migration at a time (several servers may start together)
    if (onlyIfChanged) { const r = await c.query("SELECT value->>'hash' AS h FROM mgl.app_setting WHERE key = 'schema_hash'").catch(() => ({ rows: [] })); if (r.rows[0]?.h === hash) return false; }
    for (const [k, f] of files.entries()) { console.log('applying', f); await c.query(sql[k]); }
    await c.query(`INSERT INTO mgl.app_setting (key, value) VALUES ('schema_hash', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify({ hash, at: new Date().toISOString() })]);
    console.log('migration complete'); return true;
  } finally { await c.query('SELECT pg_advisory_unlock(7342001)').catch(() => {}); c.release(); }
}
if (process.argv.includes('--migrate')) { migrate(false).then(() => pool.end()).catch(e => { console.error(e); process.exit(1); }); return; }
if (process.argv.includes('--create-admin')) {   // node server.js --create-admin you@miamigloballines.com "Your Name" 'Str0ng-Passw0rd'
  const [email, name, pw] = process.argv.slice(process.argv.indexOf('--create-admin') + 1);
  const A = require('./auth'); A.setup(express(), pool, { mailer: null, publicDir: path.join(__dirname, 'public') });
  A.ensureAdmin(pool, email, name, pw).then(e => { console.log(e ? 'Management user ready: ' + e : 'Give email, name and password'); return pool.end(); }).catch(e => { console.error(e.message); process.exit(1); });
  return;
}

/* ---------------- app ---------------- */
const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
app.disable('x-powered-by');
app.use((req, res, next) => {
  /* Scripts run only from this server or with this response's one-time nonce: no 'unsafe-inline', so injected
     markup (onerror=…, javascript: links, <script> from stored data) cannot execute even if a value is not escaped. */
  const nonce = res.locals.cspNonce = require('crypto').randomBytes(16).toString('hex');
  res.set({
    'Content-Security-Policy': `default-src 'self'; script-src 'self' 'nonce-${nonce}'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()', 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
  });
  if (req.secure || process.env.COOKIE_SECURE === '1') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '25mb' }));
const PUBLIC = path.join(__dirname, 'public');
/* login, sessions, hierarchy security, admin & portal API — must come before every other route */
const AUTH = require('./auth').setup(app, pool, { mailer, publicDir: PUBLIC });
app.use((req, res, next) => (req.method === 'GET' && /\.html?$/i.test(req.path) && req.path !== '/login.html') ? res.redirect(302, '/') : next());
app.use('/', express.static(PUBLIC, { index: false }));
/* object-level authorization for actions that leave the system: the user must be able to see the record */
const visible = async (sql, params) => (await pool.query(sql, params)).rowCount > 0;
const existsAnywhere = async (sql, params) => (await pool.sys(sql, params)).rowCount > 0;
const deny = res => res.status(404).json({ error: 'Record not found in your scope' });
app.use('/api', async (req, res, next) => {
  try {
    if (req.method !== 'POST' || !req.auth) return next();
    let m;
    if (req.path === '/email') { const ref = req.body?.mglRef; if (!ref || !(await visible('SELECT 1 FROM mgl.job WHERE mgl_ref = $1', [ref]))) return deny(res); }
    else if ((m = /^\/bookings\/([^/]+)\/(email|submit)$/.exec(req.path))) { if (!(await visible('SELECT 1 FROM mgl.job WHERE mgl_ref = $1', [decodeURIComponent(m[1])]))) return deny(res); }
    else if ((m = /^\/dr\/([^/]+)\/email$/.exec(req.path))) { if (!(await visible('SELECT 1 FROM mgl.dock_receipt WHERE id = $1', [decodeURIComponent(m[1])]))) return deny(res); }
    else if ((m = /^\/bl\/([^/]+)\/(email|inttra)$/.exec(req.path))) { if (!(await visible('SELECT 1 FROM mgl.bl_file WHERE id = $1', [decodeURIComponent(m[1])]))) return deny(res); }
    else if ((m = /^\/invoices\/([^/]+)\/email$/.exec(req.path))) { const id = decodeURIComponent(m[1]); if (!(await visible('SELECT 1 FROM mgl.invoice WHERE id = $1', [id])) && await existsAnywhere('SELECT 1 FROM mgl.invoice WHERE id = $1', [id])) return deny(res); }
    else if (req.path === '/qbo') {
      const b = req.body || {};
      if (b.action === 'createEstimate' && b.mglRef && !(await visible('SELECT 1 FROM mgl.job WHERE mgl_ref = $1', [b.mglRef]))) return deny(res);
      if (['getInvoice', 'sendInvoice', 'updateInvoice'].includes(b.action) && (!(await existsAnywhere('SELECT 1 FROM mgl.qbo_doc WHERE qb_id = $1', [String(b.qbId || '')])) || !(await visible('SELECT 1 FROM mgl.invoice WHERE qb_id = $1', [String(b.qbId || '')])))) return deny(res);
      if (b.action === 'createInvoice' && b.invoiceId && !(await visible('SELECT 1 FROM mgl.invoice WHERE id = $1', [b.invoiceId])) && await existsAnywhere('SELECT 1 FROM mgl.invoice WHERE id = $1', [b.invoiceId])) return deny(res);
      if (b.action === 'sendInvoice' && !(await require('./auth').hit(pool, 'mail-user:' + req.auth.id, 60, 3600))) return res.status(429).json({ error: 'Too many emails this hour' });
    }
    next();
  } catch (e) { next(e); }
});
const wrap = fn => (req, res) => fn(req, res).catch(e => {
  if (e.code === '42501') return res.status(403).json({ error: 'You do not have access to this record — it belongs to another user or team' });
  if (e.code === '23505' && !e.status) return res.status(409).json({ error: 'That number or name is already used — choose another' });
  if (e.status && e.status < 500 || e.status === 501 || e.status === 502) return res.status(e.status).json({ error: e.message });
  const id = require('crypto').randomBytes(4).toString('hex');            // never send database / stack details to the browser
  console.error('[' + id + ']', req.method, req.path, e.code || '', e.message); res.status(500).json({ error: 'Something went wrong on the server (ref ' + id + ')' });
});
const n = v => { const x = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : null; };
const d = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const i = v => { const x = parseInt(v, 10); return Number.isFinite(x) ? x : null; };
const REF_RE = /^[A-Z0-9]{2,8}-\d{4}-\d{3,8}$/;
/* Record ids come from the browser (UUIDs). They end up in HTML attributes on every user's screen, so only a
   plain character set is accepted — a crafted id such as  x"><img onerror=…>  is refused (stored XSS). */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const okId = v => typeof v === 'string' && SAFE_ID.test(v);
/* document numbers people type (invoice no., HBL no., CRM code …): anything except HTML / quote characters */
const okNo = v => v == null || v === '' || (String(v).length <= 60 && !/[<>"'`\\]/.test(String(v)));
const idError = (o, what) => ({ id: typeof o?.id === 'string' ? o.id.slice(0, 80) : null, error: `Invalid ${what} id — use letters, digits and - _ . : only` });

async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
const audit = (c, ref, action, detail, actor) => c.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, action, detail ? JSON.stringify(detail) : null, actor]);

/* ---------------- health ---------------- */
app.get('/api/health', wrap(async (req, res) => {
  const r = await pool.query("SELECT now() AS db_time, (SELECT count(*) FROM mgl.job) AS jobs, (SELECT CASE WHEN to_regclass('mgl.crm_org') IS NULL THEN NULL ELSE (SELECT count(*) FROM mgl.crm_org) END) AS crm_orgs");
  res.json({ ok: true, modules: ['quotation', 'booking', 'crm', 'doc-receipt', 'documentation', 'mis', 'invoice'], db_time: r.rows[0].db_time, jobs: +r.rows[0].jobs, crm_orgs: r.rows[0].crm_orgs == null ? null : +r.rows[0].crm_orgs, smtp: !!mailer });
}));

/* ---------------- MGL Ref allocation (atomic, in the database) ---------------- */
app.post('/api/mgl-refs', wrap(async (req, res) => {
  const { prefix = 'MGL', digits = 5, resetYearly = true, mode = null } = req.body || {};
  const ref = await tx(async c => {
    const r = await c.query('SELECT mgl.next_mgl_ref($1,$2,$3) AS ref', [String(prefix).replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'MGL', Math.min(8, Math.max(3, +digits || 5)), !!resetYearly]);
    const ref = r.rows[0].ref;
    await c.query('INSERT INTO mgl.job (mgl_ref, mode, created_by) VALUES ($1,$2,$3)', [ref, mode, req.user]);
    await audit(c, ref, 'CREATE_REF', { mode }, req.user);
    return ref;
  });
  res.status(201).json({ ref });
}));

/* ---------------- quotations ---------------- */
app.get('/api/quotations', wrap(async (req, res) => {
  const since = req.query.since || null;
  const r = await pool.query(
    `SELECT mgl_ref, version, payload FROM mgl.quotation WHERE is_current ${since ? 'AND updated_at > $1' : ''} ORDER BY mgl_ref DESC LIMIT 5000`, since ? [since] : []);
  res.json({ items: r.rows.map(x => ({ ref: x.mgl_ref, version: x.version, record: x.payload })) });
}));

app.get('/api/quotations/:ref', wrap(async (req, res) => {
  const r = await pool.query('SELECT version, payload FROM mgl.quotation WHERE mgl_ref=$1 AND is_current', [req.params.ref]);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ref: req.params.ref, version: r.rows[0].version, record: r.rows[0].payload });
}));

/* Location look-up (UN/LOCODE): ?q=miami&kind=port|rail|air|inland|any&country=US */
app.get('/api/locations', wrap(async (req, res) => {
  const raw = String(req.query.q || '').trim().slice(0, 60), kind = String(req.query.kind || 'any');
  if (raw.length < 2) return res.json({ items: [] });
  let words = raw.split(/[\s,()]+/).filter(Boolean), cc = /^[A-Za-z]{2}$/.test(req.query.country || '') ? String(req.query.country).toUpperCase() : null;
  const code = /^[A-Za-z]{2}\s?[A-Za-z0-9]{3}$/.test(raw) ? raw.replace(/\s/, '').toUpperCase() : null;
  if (!cc && words.length > 1 && /^[A-Za-z]{2}$/.test(words[words.length - 1])) { cc = words.pop().toUpperCase(); }   // "miami us"
  const name = words.join(' ').toLowerCase().replace(/[%_\\]/g, '');
  const kf = { port: 'is_port', rail: 'is_rail', air: 'is_airport', inland: '(is_rail OR is_port)' }[kind] || 'true';
  const r = await pool.query(`SELECT unlocode, name, country_code, subdivision, is_port, is_rail, is_airport FROM mgl.v_location
    WHERE ${kf} AND ($3::text IS NULL OR country_code = $3) AND (unlocode = $1 OR lower(name) LIKE $2 || '%' OR lower(name) LIKE '%' || $2 || '%' OR ($3 IS NOT NULL AND unlocode LIKE $3 || upper($2) || '%'))
    ORDER BY (unlocode = $1) DESC, (lower(name) = $2) DESC, (lower(name) LIKE $2 || '%') DESC, n_functions DESC, (country_code = 'US') DESC, (location_status IN ('AI','AF','AC','AA','AS')) DESC, length(name), name
    LIMIT 12`, [code, name || '~~', cc]);
  res.json({ items: r.rows });
}));
app.get('/api/register', wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM mgl.v_quotation_register ORDER BY mgl_ref DESC LIMIT 5000');
  res.json({ items: r.rows });
}));

const DIRC = (mode, dir) => mode === 'TRUCK' ? 'DOMESTIC' : /^imp/i.test(dir || '') ? 'IMPORT' : 'EXPORT';
function quoteCols(rec, q, calc) {
  return {
    direction: DIRC(q.mode, q.dir), distance_miles: n(q.miles),
    status: ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired', 'On hold'].includes(q.status) ? q.status : 'Draft',
    quote_date: d(q.date), valid_until: d(q.valid), sales_person: q.sales || null, rate_type: q.rate_type || null,
    currency: (q.currency || 'USD').slice(0, 3), mode: q.mode || null, service_scope: q.scope || null, incoterm: q.incoterm || null,
    incoterm_place: q.inco_place || null, place_of_receipt: q.receipt || null, pol: q.pol || null, pod: q.pod || null,
    final_delivery: q.delivery || null, carrier: q.carrier || null, routing: q.routing || null, via: q.via || null,
    frequency: q.frequency || null, transit_days: i(q.transit), free_days_origin: i(q.free_o), free_days_dest: i(q.free_d),
    cargo_ready: d(q.ready), commodity: q.commodity || null, hs_code: q.hs || null, pieces: n(q.pcs), gross_kg: n(q.gross),
    volume_cbm: n(q.vol), chargeable_kg: n(calc?.chargeable), freight_tons_wm: n(calc?.wm), teu: n(calc?.teu),
    dimensions: q.dims || null, is_dg: !!q.dg, imo_class: q.imo || null, un_number: q.un || null, insurance: !!q.ins,
    note_to_client: q.notes || null, internal_remarks: q.internal || null,
    total_sell: n(calc?.sell) || 0, total_buy: n(calc?.buy) || 0, profit: n(calc?.profit) || 0, margin_pct: n(calc?.margin) || 0,
    total_sell_usd: n(calc?.sellUSD) || 0, profit_usd: n(calc?.profitUSD) || 0,
    qb_estimate_id: q.qb_est_id || null, sent_at: q.sent_at || null
  };
}

async function writeRev(c, ref, rev, isCurrent, payload, q, calc, user) {
  const cols = quoteCols(payload, q, calc);
  const keys = Object.keys(cols);
  const vals = keys.map(k => cols[k]);
  const r = await c.query(
    `INSERT INTO mgl.quotation (mgl_ref, rev, is_current, payload, created_by, updated_by, ${keys.join(',')})
     VALUES ($1,$2,$3,$4,$5,$5, ${keys.map((_, k) => '$' + (k + 6)).join(',')})
     ON CONFLICT (mgl_ref, rev) DO UPDATE SET is_current=EXCLUDED.is_current, payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by,
       updated_at=now(), version=mgl.quotation.version+1, ${keys.map(k => `${k}=EXCLUDED.${k}`).join(',')}
     RETURNING id, version`, [ref, rev, isCurrent, JSON.stringify(payload), user, ...vals]);
  const id = r.rows[0].id;
  await c.query('DELETE FROM mgl.quotation_equipment WHERE quotation_id=$1', [id]);
  await c.query('DELETE FROM mgl.quotation_charge WHERE quotation_id=$1', [id]);
  await c.query('DELETE FROM mgl.quotation_term WHERE quotation_id=$1', [id]);
  for (const [k, e] of (q.equipment || []).entries()) if (e && e.type) await c.query('INSERT INTO mgl.quotation_equipment VALUES ($1,$2,$3,$4)', [id, k + 1, n(e.qty) || 1, e.type]);
  for (const [k, ch] of (q.charges || []).entries()) {
    const L = calc?.lines?.[k] || {};
    await c.query(`INSERT INTO mgl.quotation_charge (quotation_id,line_no,section,code,description,basis,qty,qty_is_auto,currency,buy_rate,sell_rate,amount_buy,amount_sell)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, k + 1, ['O', 'F', 'D'].includes(ch.sec) ? ch.sec : 'F', ch.code || 'OTH', ch.desc || null, ch.basis || 'Lump sum', n(L.qty) ?? n(ch.qty) ?? 1, L.auto ?? !String(ch.qty ?? '').trim(),
        (ch.cur || 'USD').slice(0, 3), n(ch.buy) || 0, n(ch.sell) || 0, n(L.amtBuy) || 0, n(L.amtSell) || 0]);
  }
  for (const [k, t] of (q.terms || []).entries()) if (t && String(t.t || '').trim()) await c.query('INSERT INTO mgl.quotation_term VALUES ($1,$2,$3,$4)', [id, k + 1, !!t.on, t.t]);
  return r.rows[0];
}

app.put('/api/quotations/:ref', wrap(async (req, res) => {
  const ref = req.params.ref;
  const { record, calc = {}, version = null, force = false } = req.body || {};
  if (!REF_RE.test(ref)) return res.status(400).json({ error: 'Invalid MGL Ref format' });
  if (!record || record.ref !== ref || !record.quote) return res.status(400).json({ error: 'Body must be {record, calc, version} with record.ref = :ref' });
  const q = record.quote, cl = record.client || {};
  const out = await tx(async c => {
    const cur = await c.query('SELECT version, payload FROM mgl.quotation WHERE mgl_ref=$1 AND is_current FOR UPDATE', [ref]);
    if (cur.rowCount && !force && version != null && +cur.rows[0].version !== +version) {
      const e = new Error('Conflict: this quotation was changed by someone else'); e.status = 409; e.server = cur.rows[0]; throw e;
    }
    let clientId = null;
    if ((cl.company || '').trim()) {
      const r = await c.query(`INSERT INTO mgl.client (company, contact_name, email, phone, billing_address, payment_terms, qb_customer_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT ((lower(company))) DO UPDATE SET
          contact_name=COALESCE(NULLIF(EXCLUDED.contact_name,''), mgl.client.contact_name), email=COALESCE(NULLIF(EXCLUDED.email,''), mgl.client.email),
          phone=COALESCE(NULLIF(EXCLUDED.phone,''), mgl.client.phone), billing_address=COALESCE(NULLIF(EXCLUDED.billing_address,''), mgl.client.billing_address),
          payment_terms=COALESCE(NULLIF(EXCLUDED.payment_terms,''), mgl.client.payment_terms), qb_customer_id=COALESCE(NULLIF(EXCLUDED.qb_customer_id,''), mgl.client.qb_customer_id),
          updated_at=now()
        RETURNING id`, [cl.company.trim(), cl.contact || null, cl.email || null, cl.phone || null, cl.addr || null, cl.terms || null, cl.qb_id || null]);
      clientId = r.rows[0].id;
    }
    await c.query(`INSERT INTO mgl.job (mgl_ref, mode, client_id, origin, destination, sales_person, created_by, stage)
      VALUES ($1,$2,$3,$4,$5,$6,$7, $8)
      ON CONFLICT (mgl_ref) DO UPDATE SET mode=EXCLUDED.mode, client_id=EXCLUDED.client_id, origin=EXCLUDED.origin, destination=EXCLUDED.destination,
        sales_person=EXCLUDED.sales_person, updated_at=now(),
        stage=CASE WHEN mgl.job.stage='QUOTATION' AND EXCLUDED.stage='BOOKING' THEN 'BOOKING' ELSE mgl.job.stage END`,
      [ref, q.mode || null, clientId, q.pol || q.receipt || null, q.pod || q.delivery || null, q.sales || null, req.user, q.handoff_at ? 'BOOKING' : 'QUOTATION']);
    await c.query('UPDATE mgl.job SET direction=$2 WHERE mgl_ref=$1 AND direction IS DISTINCT FROM $2', [ref, DIRC(q.mode, q.dir)]);
    const rev = Math.max(1, +q.rev || 1);
    await c.query('UPDATE mgl.quotation SET is_current=false WHERE mgl_ref=$1 AND rev<>$2 AND is_current', [ref, rev]);
    for (const snap of (q.revs || [])) {
      const rv = +snap.rev; if (!rv || rv === rev) continue;
      const rc = (calc.revs || []).find(x => +x.rev === rv) || {};
      await writeRev(c, ref, rv, false, { ref, client: cl, quote: snap }, snap, rc, req.user);
    }
    const w = await writeRev(c, ref, rev, true, record, q, calc, req.user);
    await audit(c, ref, 'SAVE', { rev, status: q.status, sell: calc.sell, version: w.version }, req.user);
    return w;
  }).catch(e => { if (e.status === 409) { res.status(409).json({ error: e.message, version: e.server.version, record: e.server.payload }); return null; } throw e; });
  if (out) res.json({ ok: true, ref, version: out.version });
}));

/* ---------------- email quotation PDF ---------------- */
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
app.post('/api/email', wrap(async (req, res) => {
  if (!mailer) return res.status(501).json({ error: 'Email server (SMTP_*) is not configured on the API' });
  const { mglRef, quoteNo, to = [], cc = [], subject, text, replyTo, filename, pdfBase64 } = req.body || {};
  const list = [...to, ...cc];
  if (!to.length || list.length > 15 || list.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  if (!pdfBase64 || pdfBase64.length > 11e6) return res.status(400).json({ error: 'PDF missing or larger than 8 MB' });
  const buf = Buffer.from(pdfBase64, 'base64');
  if (buf.subarray(0, 5).toString() !== '%PDF-') return res.status(400).json({ error: 'Attachment is not a PDF' });
  const info = await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER, to, cc: cc.length ? cc : undefined, bcc: process.env.SMTP_BCC || undefined,
    replyTo: EMAIL_RE.test(replyTo || '') ? replyTo : undefined, subject: String(subject || quoteNo || 'Freight quotation').slice(0, 300), text: String(text || ''),
    attachments: [{ filename: String(filename || `${quoteNo || mglRef}.pdf`).replace(/[\\/:*?"<>|]/g, '_'), content: buf, contentType: 'application/pdf' }]
  });
  await tx(async c => {
    await c.query(`UPDATE mgl.quotation SET sent_at=now(), status=CASE WHEN status IN ('Draft','On hold','Expired') THEN 'Sent' ELSE status END WHERE mgl_ref=$1 AND is_current`, [mglRef]);
    await audit(c, mglRef, 'EMAIL_SENT', { quoteNo, to, cc, subject, filename, bytes: buf.length, messageId: info.messageId }, req.user);
  });
  res.json({ ok: true, messageId: info.messageId });
}));

/* =====================================================================
 * BOOKING MODULE
 * ===================================================================== */
const dOrNull = v => (/^\d{4}-\d{2}-\d{2}/.test(v || '') ? String(v).slice(0, 10) : null);
const tsOrNull = v => { if (!v) return null; const t = new Date(v); return isNaN(t) ? null : t.toISOString(); };
const BK_STATUS = ['Draft', 'Awaiting carrier', 'Confirmed', 'Rolled', 'Declined', 'Cancelled'];
const RQ_STATUS = ['Not sent', 'Sent', 'Confirmed', 'Declined', 'Rolled', 'Cancelled'];

app.get('/api/bookings', wrap(async (req, res) => {
  const r = await pool.query('SELECT mgl_ref, version, payload FROM mgl.booking ORDER BY mgl_ref DESC LIMIT 5000');
  res.json({ items: r.rows.map(x => ({ ref: x.mgl_ref, version: x.version, record: x.payload })) });
}));
app.get('/api/bookings/:ref', wrap(async (req, res) => {
  const r = await pool.query('SELECT version, payload FROM mgl.booking WHERE mgl_ref=$1', [req.params.ref]);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ref: req.params.ref, version: r.rows[0].version, record: r.rows[0].payload });
}));
app.get('/api/booking-register', wrap(async (req, res) => {
  const [a, b] = await Promise.all([pool.query('SELECT * FROM mgl.v_booking_register ORDER BY mgl_ref DESC LIMIT 5000'), pool.query('SELECT * FROM mgl.v_carrier_scorecard ORDER BY confirmed DESC')]);
  res.json({ items: a.rows, scorecard: b.rows });
}));

app.put('/api/bookings/:ref', wrap(async (req, res) => {
  const ref = req.params.ref, { record, summary: s = {}, version = null, force = false } = req.body || {};
  if (!REF_RE.test(ref)) return res.status(400).json({ error: 'Invalid MGL Ref format' });
  if (!record || record.ref !== ref || !record.form) return res.status(400).json({ error: 'Body must be {record, summary, version} with record.ref = :ref' });
  const out = await tx(async c => {
    const cur = await c.query('SELECT id, version, payload FROM mgl.booking WHERE mgl_ref=$1 FOR UPDATE', [ref]);
    if (cur.rowCount && !force && version != null && +cur.rows[0].version !== +version) { const e = new Error('Conflict: this booking was changed by someone else'); e.status = 409; e.server = cur.rows[0]; throw e; }
    await c.query(`INSERT INTO mgl.job (mgl_ref, mode, origin, destination, created_by, stage) VALUES ($1,$2,$3,$4,$5,'BOOKING')
      ON CONFLICT (mgl_ref) DO UPDATE SET mode=COALESCE(EXCLUDED.mode, mgl.job.mode), origin=COALESCE(EXCLUDED.origin, mgl.job.origin), destination=COALESCE(EXCLUDED.destination, mgl.job.destination),
        stage=CASE WHEN mgl.job.stage='QUOTATION' THEN 'BOOKING' ELSE mgl.job.stage END, updated_at=now()`,
      [ref, s.mode || null, s.pol || s.receipt || null, s.pod || s.delivery || null, req.user]);
    const st = BK_STATUS.includes(s.status) ? s.status : 'Draft';
    const r = await c.query(`INSERT INTO mgl.booking (mgl_ref, status, mode, quote_no, place_of_receipt, pol, pod, place_of_delivery, shipper, consignee, commodity, earliest_departure, etd, teu, units, gross_kg, iata_code, confirmed_carrier, carrier_booking_no, payload, created_by, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21)
      ON CONFLICT (mgl_ref) DO UPDATE SET status=EXCLUDED.status, mode=EXCLUDED.mode, quote_no=EXCLUDED.quote_no, place_of_receipt=EXCLUDED.place_of_receipt, pol=EXCLUDED.pol, pod=EXCLUDED.pod,
        place_of_delivery=EXCLUDED.place_of_delivery, shipper=EXCLUDED.shipper, consignee=EXCLUDED.consignee, commodity=EXCLUDED.commodity, earliest_departure=EXCLUDED.earliest_departure, etd=EXCLUDED.etd,
        teu=EXCLUDED.teu, units=EXCLUDED.units, gross_kg=EXCLUDED.gross_kg, iata_code=EXCLUDED.iata_code, confirmed_carrier=EXCLUDED.confirmed_carrier, carrier_booking_no=EXCLUDED.carrier_booking_no,
        payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now(), version=mgl.booking.version+1
      RETURNING id, version`,
      [ref, st, s.mode || null, s.quote_no || null, s.receipt || null, s.pol || null, s.pod || null, s.delivery || null, s.shipper || null, s.consignee || null, s.commodity || null,
        dOrNull(s.dep_date), dOrNull(s.etd), n(s.teu), n(s.units), n(s.gross_kg), s.iata || null, s.confirmed_carrier || null, s.carrier_booking_no || null, JSON.stringify(record), req.user]);
    const id = r.rows[0].id, bdir = DIRC(s.mode || record.form.mode, s.dir || record.form.dir);
    await c.query('UPDATE mgl.booking SET direction=$2 WHERE id=$1 AND direction IS DISTINCT FROM $2', [id, bdir]);
    await c.query("UPDATE mgl.job SET direction=$2 WHERE mgl_ref=$1 AND direction IS DISTINCT FROM $2 AND (NOT EXISTS (SELECT 1 FROM mgl.quotation q WHERE q.mgl_ref=$1) OR $2 = 'DOMESTIC' OR direction = 'DOMESTIC')", [ref, bdir]);
    await c.query('DELETE FROM mgl.booking_request WHERE booking_id=$1', [id]);
    for (const q of (s.requests || [])) {
      await c.query(`INSERT INTO mgl.booking_request (booking_id, carrier_id, carrier_name, channel, status, sent_at, responded_at, carrier_booking_no, vessel, confirmed_etd, rate, note)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING`,
        [id, String(q.carrierId).slice(0, 60), q.carrierName || null, q.channel || null, RQ_STATUS.includes(q.status) ? q.status : 'Not sent', tsOrNull(q.sent_at), tsOrNull(q.resp_at), q.bkg_no || null, q.vessel || null, dOrNull(q.etd), q.rate || null, q.note || null]);
    }
    await audit(c, ref, 'BOOKING_SAVE', { status: st, version: r.rows[0].version }, req.user);
    return r.rows[0];
  }).catch(e => { if (e.status === 409) { res.status(409).json({ error: e.message, version: e.server.version, record: e.server.payload }); return null; } throw e; });
  if (out) res.json({ ok: true, ref, version: out.version });
}));

/* carrier connections (no secrets stored) */
app.get('/api/carriers', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.carrier ORDER BY name'); res.json({ items: r.rows }); }));
app.put('/api/carriers', wrap(async (req, res) => {
  const items = (req.body?.items || []).slice(0, 500);
  await tx(async c => {
    for (const x of items) {
      if (!x.id || !x.name || !okId(String(x.id))) continue;
      await c.query(`INSERT INTO mgl.carrier (id, name, full_name, modes, custom, email, channel, account_code, contract_no, portal_url, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, full_name=EXCLUDED.full_name, modes=EXCLUDED.modes, custom=EXCLUDED.custom, email=EXCLUDED.email, channel=EXCLUDED.channel,
          account_code=EXCLUDED.account_code, contract_no=EXCLUDED.contract_no, portal_url=EXCLUDED.portal_url, updated_at=now(), updated_by=EXCLUDED.updated_by`,
        [String(x.id).slice(0, 60), x.name, x.full_name || null, Array.isArray(x.modes) ? x.modes : [], !!x.custom, x.email || null,
          ['EMAIL', 'SERVER', 'DCSA', 'INTTRA', 'PORTAL', 'ONERECORD', 'MARKET'].includes(x.channel) ? x.channel : 'EMAIL', x.account_code || null, x.contract_no || null, /^https?:\/\/[^\s<>"']+$/i.test(x.portal_url || '') ? String(x.portal_url).slice(0, 500) : null, req.user]);
    }
    const custom = items.filter(x => x.custom).map(x => x.id);
    await c.query('DELETE FROM mgl.carrier WHERE custom AND NOT (id = ANY($1::text[]))', [custom]);
  });
  res.json({ ok: true, count: items.length });
}));

/* send booking request by email from the server (SMTP) */
app.post('/api/bookings/:ref/email', wrap(async (req, res) => {
  const ref = req.params.ref, { carrierId, carrierName, to = [], cc = [], subject, text } = req.body || {};
  if (!mailer) return res.status(501).json({ error: 'Email server (SMTP_*) is not configured on the API' });
  const all = [...to, ...cc];
  if (!to.length || all.length > 15 || all.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  let info, err = null;
  try { info = await mailer.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, cc: cc.length ? cc : undefined, bcc: process.env.SMTP_BCC || undefined, replyTo: cc[0] || undefined, subject: String(subject || ref).slice(0, 300), text: String(text || '') }); }
  catch (e) { err = e.message; }
  await pool.query('INSERT INTO mgl.booking_message (mgl_ref, carrier_id, channel, to_addr, subject, status, external_id, error, actor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [ref, carrierId || null, 'SERVER', to, subject || null, err ? 'FAILED' : 'SENT', info?.messageId || null, err, req.user]);
  if (err) return res.status(502).json({ error: 'Email not sent: ' + err });
  res.json({ ok: true, messageId: info.messageId, carrier: carrierName || carrierId });
}));

/* carrier API gateway (DCSA Booking 2.0 / INTTRA) — credentials only in env:
 *   CARRIER_API_<ID>_URL, CARRIER_API_<ID>_TOKEN   e.g. CARRIER_API_MAERSK_URL=https://…/v2/bookings
 *   INTTRA_API_URL, INTTRA_API_TOKEN
 */
app.post('/api/bookings/:ref/submit', wrap(async (req, res) => {
  const ref = req.params.ref, { carrierId, channel, payload } = req.body || {};
  if (!carrierId || !payload) return res.status(400).json({ error: 'carrierId and payload are required' });
  const key = String(carrierId).toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const url = channel === 'INTTRA' ? process.env.INTTRA_API_URL : process.env[`CARRIER_API_${key}_URL`];
  const token = channel === 'INTTRA' ? process.env.INTTRA_API_TOKEN : process.env[`CARRIER_API_${key}_TOKEN`];
  const body = JSON.parse(JSON.stringify(payload)); delete body._mgl;
  if (!url) {
    await pool.query('INSERT INTO mgl.booking_message (mgl_ref, carrier_id, channel, status, payload, error, actor) VALUES ($1,$2,$3,$4,$5,$6,$7)', [ref, carrierId, channel || 'DCSA', 'NOT_CONFIGURED', JSON.stringify(body), 'No API URL configured', req.user]);
    return res.status(501).json({ error: `API for ${carrierId} is not configured on the server (${channel === 'INTTRA' ? 'INTTRA_API_URL' : `CARRIER_API_${key}_URL`})`, payload: body });
  }
  let r, j = {}, err = null;
  try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); j = await r.json().catch(() => ({})); if (!r.ok) err = j.message || j.errors?.[0]?.message || ('HTTP ' + r.status); }
  catch (e) { err = e.message; }
  const extId = j.carrierBookingRequestReference || j.carrierBookingReference || j.bookingReference || null;
  await pool.query('INSERT INTO mgl.booking_message (mgl_ref, carrier_id, channel, status, external_id, payload, error, actor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [ref, carrierId, channel || 'DCSA', err ? 'FAILED' : 'ACCEPTED', extId, JSON.stringify(body), err, req.user]);
  if (err) return res.status(502).json({ error: err });
  res.json({ ok: true, carrierBookingNo: j.carrierBookingReference || null, requestReference: extId });
}));

/* =====================================================================
 * CRM MODULE
 * ===================================================================== */
const CRM_STATUS = ['Prospect', 'Onboarding', 'Active', 'On hold', 'Blacklisted', 'Archived'];
const CRM_TYPES = ['CUSTOMER', 'CARRIER', 'NVOCC', 'AIRLINE', 'AGENT', 'BROKER', 'TRUCKER', 'RAIL', 'WAREHOUSE', 'INSURER', 'SURVEYOR', 'PACKING', 'CHASSIS', 'TERMINAL', 'COURIER', 'HEAVY', 'OTHER'];
const ACT_TYPES = ['Note', 'Call', 'Email', 'Meeting', 'Task'];
function crmCols(o) {
  const c = o.comp || {}, arr = v => (Array.isArray(v) ? v.map(String) : []), str = v => (v == null || v === '' ? null : String(v)), b = v => v === true || /^(true|yes|1)$/i.test(String(v ?? ''));
  const rating = Number.isFinite(+o.rating) && +o.rating >= 1 && +o.rating <= 5 ? Math.round(+o.rating) : null;
  return { name: String(o.name || '(no name)').slice(0, 300), legal_name: str(o.legal), types: arr(o.types).filter(t => CRM_TYPES.includes(t)), status: CRM_STATUS.includes(o.status) ? o.status : 'Prospect', rating,
    owner: str(o.owner), source: str(o.source), tags: arr(o.tags), address: str(o.address), city: str(o.city), state: str(o.state), postal: str(o.postal), country: str(o.country), phone: str(o.phone), email: str(o.email), website: str(o.website),
    tax_id: str(o.tax_id), currency: str(o.currency), payment_terms: str(o.terms), credit_limit: n(o.credit_limit), qb_id: str(o.qb_id), modes: arr(o.modes), lanes: str(o.lanes),
    scac: str(c.scac), iata: str(c.iata), cass: str(c.cass), fmc: str(c.fmc), usdot: str(c.usdot), mc: str(c.mc), customs_license: str(c.customs_license), filer_code: str(c.filer_code), bonded_no: str(c.bonded_no), tsa_iac: str(c.tsa_iac), ispm15: str(c.ispm15),
    network: str(c.network), equipment: str(c.equipment), fleet_size: n(c.fleet_size), sqft: n(c.sqft), ctpat: b(c.ctpat), hazmat: b(c.hazmat), temp_ctrl: b(c.temp_ctrl), w9: b(c.w9), insurance_amount: n(c.insurance_amount),
    insurance_exp: dOrNull(c.insurance_exp), contract_no: str(c.contract_no), contract_exp: dOrNull(c.contract_exp), notes: str(o.notes), import_batch: str(o.import_batch) };
}
async function crmSave(c, o, version, force, user) {
  if ((o.contacts || []).some(x => x && x.id != null && !okId(String(x.id))) || (o.acts || []).some(a => a && a.id != null && !okId(String(a.id)))) return idError(o, 'contact / activity');
  const cur = await c.query('SELECT version, code, payload FROM mgl.crm_org WHERE id=$1 FOR UPDATE', [o.id]);
  if (cur.rowCount && !force && version != null && +cur.rows[0].version !== +version) return { id: o.id, conflict: true, version: cur.rows[0].version, record: cur.rows[0].payload };
  let code = (okNo(o.code) && o.code) || cur.rows[0]?.code || null;
  if (code) { const taken = await c.query('SELECT 1 FROM mgl.crm_org WHERE code=$1 AND id<>$2', [code, o.id]); if (taken.rowCount) code = null; }
  if (!code) code = 'ORG-' + String((await c.query("SELECT nextval('mgl.crm_org_code_seq') AS v")).rows[0].v).padStart(6, '0');
  const rec = { ...o, code }, cols = crmCols(rec), keys = Object.keys(cols), vals = keys.map(k => cols[k]);
  const r = await c.query(`INSERT INTO mgl.crm_org (id, code, payload, created_by, updated_by, ${keys.join(',')}) VALUES ($1,$2,$3,$4,$4, ${keys.map((_, i) => '$' + (i + 5)).join(',')})
    ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code, payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now(), version=mgl.crm_org.version+1, ${keys.map(k => `${k}=EXCLUDED.${k}`).join(',')}
    RETURNING version`, [o.id, code, JSON.stringify(rec), user, ...vals]);
  await c.query('DELETE FROM mgl.crm_contact WHERE org_id=$1', [o.id]);
  for (const x of (o.contacts || []).slice(0, 200)) if (x && x.id) await c.query('INSERT INTO mgl.crm_contact VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING', [o.id, String(x.id), x.name || null, x.title || null, x.dept || null, x.email || null, x.phone || null, x.mobile || null, !!x.primary]);
  await c.query('DELETE FROM mgl.crm_activity WHERE org_id=$1', [o.id]);
  for (const a of (o.acts || []).slice(0, 2000)) if (a && a.id) await c.query('INSERT INTO mgl.crm_activity VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING', [o.id, String(a.id), ACT_TYPES.includes(a.type) ? a.type : 'Note', a.subject || null, a.body || null, dOrNull(a.due), !!a.done, a.contact || null, tsOrNull(a.at), a.by || null]);
  return { id: o.id, version: r.rows[0].version, code };
}
app.get('/api/crm/orgs', wrap(async (req, res) => {
  const r = await pool.query('SELECT id, version, payload, code FROM mgl.crm_org ORDER BY name LIMIT 50000');
  res.json({ items: r.rows.map(x => ({ id: x.id, version: x.version, record: { ...x.payload, code: x.code } })) });
}));
app.post('/api/crm/orgs/bulk', wrap(async (req, res) => {
  const { records = [], versions = {}, force = false } = req.body || {};
  if (!Array.isArray(records) || records.length > 500) return res.status(400).json({ error: 'Send 1–500 records per request' });
  const results = [];
  await tx(async c => {
    for (const o of records) { if (!o) continue; if (!okId(o.id)) { results.push(idError(o, 'company')); continue; } results.push(await crmSave(c, o, versions[o.id], force, req.user)); }
    await audit(c, null, 'CRM_SAVE', { count: results.length, ids: results.slice(0, 50).map(x => x.id) }, req.user);
  });
  res.json({ results });
}));
app.delete('/api/crm/orgs/:id', wrap(async (req, res) => {
  const r = await pool.query('DELETE FROM mgl.crm_org WHERE id=$1 RETURNING code, name', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, module, action, detail, actor) VALUES (NULL, $1, $2, $3, $4)', ['CRM', 'CRM_DELETE', JSON.stringify(r.rows[0] || { id: req.params.id }), req.user]);
  res.json({ ok: true, deleted: r.rowCount });
}));
app.post('/api/crm/import-batches', wrap(async (req, res) => {
  const b = req.body || {};
  await pool.query('INSERT INTO mgl.crm_import_batch (batch, file_name, rows_total, created, updated, skipped, errors, error_rows, mapping, actor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [String(b.batch || ''), b.file || null, i(b.rows), i(b.created), i(b.updated), i(b.skipped), i(b.errors), JSON.stringify(b.errorRows || []), JSON.stringify(b.mapping || []), req.user]);
  res.json({ ok: true });
}));
app.get('/api/crm/compliance', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.v_crm_compliance WHERE days_left <= $1 ORDER BY expires', [+req.query.days || 60]); res.json({ items: r.rows }); }));

/* ---------------- settings (shared UI defaults) ---------------- */
app.get('/api/settings', wrap(async (req, res) => {
  const r = await pool.query("SELECT value FROM mgl.app_setting WHERE key='quotation_ui'");
  res.json({ settings: r.rows[0]?.value || null });
}));
app.put('/api/settings', wrap(async (req, res) => {
  const s = { ...(req.body?.settings || {}) };
  if (s.qb) s.qb = { ...s.qb, key: undefined };           // never store secrets from the browser
  if (s.ai) s.ai = { ...s.ai, key: undefined };
  if (s.storage) s.storage = undefined;
  await pool.query(`INSERT INTO mgl.app_setting (key, value, updated_by) VALUES ('quotation_ui',$1,$2)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by`, [JSON.stringify(s), req.user]);
  res.json({ ok: true });
}));

/* ---------------- QuickBooks Online (OAuth connect + Estimate / Invoice / Credit memo) ----------------
 * Server env: QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_REDIRECT_URI (= https://<server>/api/qbo/callback), QBO_ENV=sandbox|production.
 * Click "Connect to QuickBooks" in the Invoice module once: the refresh token + realm (company id) are saved in mgl.app_setting.
 * QBO_REALM_ID / QBO_REFRESH_TOKEN env values still work as a fallback. Intuit rotates refresh tokens; the newest is always kept.
 */
const crypto = require('crypto');
const QBO_TOKEN_URL = () => process.env.QBO_TOKEN_URL || 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const QBO_BASE = () => process.env.QBO_API_BASE || (process.env.QBO_ENV === 'production' ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com');
const qboBasic = () => 'Basic ' + Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString('base64');
const setSetting = (k, v) => pool.sys(`INSERT INTO mgl.app_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [k, JSON.stringify(v)]);
const getSetting = async k => (await pool.sys('SELECT value FROM mgl.app_setting WHERE key=$1', [k])).rows[0]?.value;
let QBO_REALM = null, QBO_ACCESS = null;
async function qboToken() {
  if (QBO_ACCESS && QBO_ACCESS.exp > Date.now() + 60000) return QBO_ACCESS.token;
  const refresh = (await getSetting('qbo_refresh_token'))?.token || process.env.QBO_REFRESH_TOKEN;
  QBO_REALM = (await getSetting('qbo_realm'))?.id || process.env.QBO_REALM_ID || null;
  if (!process.env.QBO_CLIENT_ID || !refresh || !QBO_REALM) { const e = new Error('QuickBooks is not connected — set QBO_CLIENT_ID / QBO_CLIENT_SECRET / QBO_REDIRECT_URI on the server, then use "Connect to QuickBooks"'); e.status = 501; throw e; }
  const r = await fetch(QBO_TOKEN_URL(), { method: 'POST', headers: { Authorization: qboBasic(), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('QuickBooks sign-in expired — reconnect in Settings (' + (j.error || r.status) + ')'); e.status = 502; throw e; }
  if (j.refresh_token && j.refresh_token !== refresh) await setSetting('qbo_refresh_token', { token: j.refresh_token });
  QBO_ACCESS = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return j.access_token;
}
async function qbo(token, method, p, body, opt = {}) {
  const r = await fetch(`${QBO_BASE()}/v3/company/${QBO_REALM}/${p}${p.includes('?') ? '&' : '?'}minorversion=75`, {
    method, headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': opt.octet ? 'application/octet-stream' : 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('QuickBooks: ' + (j.Fault?.Error?.[0]?.Detail || j.Fault?.Error?.[0]?.Message || r.status)); e.status = r.status === 401 ? 502 : 502; if (r.status === 401) QBO_ACCESS = null; throw e; }
  return j;
}
const qq = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function qboFind(token, entity, field, name) { const j = await qbo(token, 'GET', `query?query=${encodeURIComponent(`select * from ${entity} where ${field} = '${qq(name)}'`)}`); return j.QueryResponse?.[entity]?.[0] || null; }
async function qboRef(token, entity, field, name, cache, fallback) {
  const k = entity + ':' + name; if (cache[k]) return cache[k];
  let x = await qboFind(token, entity, field, name);
  if (!x && fallback && fallback !== name) { x = await qboFind(token, entity, field, fallback); }
  if (!x) { const e = new Error(`QuickBooks ${entity} "${name}" not found — create it in QuickBooks or map it in Settings`); e.status = 422; throw e; }
  return (cache[k] = x.Id);
}
async function qboCustomer(token, cust, cache) {
  const name = String(cust?.name || '').trim().slice(0, 100); if (!name) { const e = new Error('Bill-to company is missing'); e.status = 400; throw e; }
  const found = await qboFind(token, 'Customer', 'DisplayName', name); if (found) return { id: found.Id, created: false };
  const lines = String(cust.address || '').split('\n').map(s => s.trim()).filter(Boolean);
  const body = { DisplayName: name, CompanyName: name, ...(cust.email ? { PrimaryEmailAddr: { Address: cust.email } } : {}), ...(lines.length ? { BillAddr: Object.fromEntries(lines.slice(0, 4).map((l, k) => ['Line' + (k + 1), l.slice(0, 500)])) } : {}),
    ...(cust.currency && cust.currency !== (process.env.QBO_HOME_CURRENCY || 'USD') ? { CurrencyRef: { value: cust.currency } } : {}) };
  const j = await qbo(token, 'POST', 'customer', body); return { id: j.Customer.Id, created: true };
}
/* OAuth state is signed (HMAC) instead of kept in memory, so the callback works on any server instance (Vercel) */
const qboSign = v => crypto.createHmac('sha256', String(process.env.QBO_CLIENT_SECRET || '') + ':mgl-qbo-state').update(v).digest('base64url');
const qboState = user => { const v = Buffer.from(JSON.stringify({ u: user || '', t: Date.now(), n: crypto.randomBytes(8).toString('hex') })).toString('base64url'); return v + '.' + qboSign(v); };
const qboCheckState = s => { const [v, sig] = String(s || '').split('.'); if (!v || !sig) return null; const want = qboSign(v);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const o = JSON.parse(Buffer.from(v, 'base64url').toString()); return Date.now() - o.t < 15 * 60000 ? { user: o.u, at: o.t } : null; } catch { return null; } };
app.get('/api/qbo/connect', (req, res) => {
  if (!process.env.QBO_CLIENT_ID || !process.env.QBO_REDIRECT_URI) return res.status(501).send('<h3>QuickBooks app keys are not set on the server</h3><p>Set QBO_CLIENT_ID, QBO_CLIENT_SECRET and QBO_REDIRECT_URI (https://&lt;this server&gt;/api/qbo/callback), restart, and try again.</p>');
  const state = qboState(req.user);
  res.redirect('https://appcenter.intuit.com/connect/oauth2?' + new URLSearchParams({ client_id: process.env.QBO_CLIENT_ID, response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: process.env.QBO_REDIRECT_URI, state }));
});
app.get('/api/qbo/callback', wrap(async (req, res) => {
  const { code, state, realmId, error } = req.query;
  if (error) return res.status(400).send(`<h3>QuickBooks connection cancelled</h3><p>${String(error).replace(/</g, '&lt;')}</p>`);
  const st = qboCheckState(state);
  if (!st || !code || !/^\d+$/.test(realmId || '')) return res.status(400).send('<h3>Invalid or expired QuickBooks sign-in — start again from Settings</h3>');
  const r = await fetch(QBO_TOKEN_URL(), { method: 'POST', headers: { Authorization: qboBasic(), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: process.env.QBO_REDIRECT_URI }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).send('<h3>QuickBooks token exchange failed</h3><p>' + String(j.error || r.status).replace(/</g, '&lt;') + '</p>');
  await setSetting('qbo_refresh_token', { token: j.refresh_token }); await setSetting('qbo_realm', { id: realmId, connected_at: new Date().toISOString(), by: st.user });
  QBO_ACCESS = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; QBO_REALM = realmId;
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES (NULL,$1,$2,$3)', ['QBO_CONNECTED', JSON.stringify({ realmId }), st.user]);
  res.send('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:40px"><h2 style="color:#067647">✓ QuickBooks connected</h2><p>Company ID ' + realmId + '. You can close this window.</p><script nonce="' + (res.locals.cspNonce || '') + '">setTimeout(()=>window.close(),2500)</script>');
}));
const QB_ENT = { invoice: 'Invoice', creditmemo: 'CreditMemo' };
async function qboPayments(t, inv) {
  const out = [];
  for (const lt of (inv.LinkedTxn || []).filter(x => x.TxnType === 'Payment').slice(0, 20)) {
    const p = (await qbo(t, 'GET', `payment/${lt.TxnId}`)).Payment; if (!p) continue;
    const applied = (p.Line || []).filter(l => (l.LinkedTxn || []).some(x => x.TxnId === inv.Id && x.TxnType === 'Invoice')).reduce((a, l) => a + (+l.Amount || 0), 0);
    out.push({ id: p.Id, date: p.TxnDate, amount: applied || +p.TotalAmt, ref: p.PaymentRefNum || '', method: p.PaymentMethodRef?.name || 'QuickBooks payment' });
  }
  return out;
}
app.post('/api/qbo', wrap(async (req, res) => {
  const { action, mglRef, payload, entity = 'invoice', qbId, invoiceId, customer, email } = req.body || {};
  const ENT = Object.hasOwn(QB_ENT, entity) ? QB_ENT[entity] : null; if (!ENT && action !== 'ping' && action !== 'createEstimate') return res.status(400).json({ error: 'entity must be invoice or creditmemo' });
  if (action === 'ping') { const t = await qboToken(); const j = await qbo(t, 'GET', `companyinfo/${QBO_REALM}`); return res.json({ ok: true, company: j.CompanyInfo?.CompanyName, realm: QBO_REALM }); }
  const t = await qboToken(), cache = {};
  if (action === 'createEstimate') {   // quotation module
    const est = JSON.parse(JSON.stringify(payload));
    if (!est.CustomerRef?.value) est.CustomerRef = { value: await qboRef(t, 'Customer', 'DisplayName', est.CustomerRef.name, cache) };
    for (const l of est.Line || []) { const ir = l.SalesItemLineDetail?.ItemRef; if (ir && !ir.value) l.SalesItemLineDetail.ItemRef = { value: await qboRef(t, 'Item', 'Name', ir.name, cache) }; }
    if (!est.BillEmail) delete est.BillEmail;
    const j = await qbo(t, 'POST', 'estimate', est), id = j.Estimate?.Id;
    await tx(async c => { await c.query(`UPDATE mgl.quotation SET qb_estimate_id=$2, payload=jsonb_set(payload,'{quote,qb_est_id}',to_jsonb($2::text)) WHERE mgl_ref=$1 AND is_current`, [mglRef, id]); await audit(c, mglRef, 'QB_ESTIMATE', { id, doc: est.DocNumber }, req.user); });
    return res.json({ Estimate: { Id: id, DocNumber: j.Estimate?.DocNumber } });
  }
  if (action === 'createInvoice' || action === 'updateInvoice') {
    const doc = JSON.parse(JSON.stringify(payload || {})); let customerId = doc.CustomerRef?.value, customerCreated = false;
    const defItem = String(req.body.defaultItem || process.env.QBO_DEFAULT_ITEM || 'Services').slice(0, 100);
    for (const l of doc.Line || []) { const ir = l.SalesItemLineDetail?.ItemRef; if (ir && !ir.value) l.SalesItemLineDetail.ItemRef = { value: await qboRef(t, 'Item', 'Name', ir.name, cache, defItem) }; }
    if (!customerId) { const c = await qboCustomer(t, { ...(customer || {}), name: customer?.name || doc.CustomerRef?.name }, cache); customerId = c.id; customerCreated = c.created; }
    doc.CustomerRef = { value: String(customerId) };
    for (const k of Object.keys(doc)) if (doc[k] === undefined || doc[k] === null || doc[k] === '') delete doc[k];
    if (doc.CurrencyRef?.value === (process.env.QBO_HOME_CURRENCY || 'USD')) delete doc.CurrencyRef;
    if (ENT === 'CreditMemo') ['DueDate', 'ShipDate', 'TrackingNum', 'ShipMethodRef', 'AllowOnlineCreditCardPayment', 'AllowOnlineACHPayment', 'BillEmailCc'].forEach(k => delete doc[k]);
    if (doc.ShipMethodRef && !doc.ShipMethodRef.value) delete doc.ShipMethodRef;
    let j;
    if (action === 'updateInvoice' && qbId) { const curr = (await qbo(t, 'GET', `${entity}/${encodeURIComponent(qbId)}`))[ENT]; j = await qbo(t, 'POST', entity, { ...doc, Id: String(qbId), SyncToken: curr.SyncToken, sparse: false }); }
    else { if (doc.DocNumber) { const dup = await qbo(t, 'GET', `query?query=${encodeURIComponent(`select Id from ${ENT} where DocNumber = '${qq(doc.DocNumber)}'`)}`); if (dup.QueryResponse?.[ENT]?.length) return res.status(409).json({ error: `QuickBooks already has ${ENT} ${doc.DocNumber} (Id ${dup.QueryResponse[ENT][0].Id})` }); } j = await qbo(t, 'POST', entity, doc); }
    const x = j[ENT]; let link = '';
    if (action === 'createInvoice') await pool.sys('INSERT INTO mgl.qbo_doc (qb_id, entity, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [String(x.Id), entity, req.user]);
    if (ENT === 'Invoice') { try { link = (await qbo(t, 'GET', `invoice/${x.Id}?include=invoiceLink`)).Invoice?.InvoiceLink || ''; } catch (e) {} }
    await tx(async c => { if (invoiceId) await c.query('UPDATE mgl.invoice SET qb_id=$2, qb_link=COALESCE(NULLIF($3, \'\'), qb_link), qb_synced_at=now() WHERE id=$1', [invoiceId, x.Id, link]); await audit(c, mglRef || null, action === 'createInvoice' ? 'QB_INVOICE_CREATED' : 'QB_INVOICE_UPDATED', { id: x.Id, doc: x.DocNumber, entity, total: x.TotalAmt, customerCreated }, req.user); });
    return res.json({ [ENT]: { Id: x.Id, SyncToken: x.SyncToken, DocNumber: x.DocNumber, Balance: x.Balance ?? x.RemainingCredit, TotalAmt: x.TotalAmt, InvoiceLink: link }, customerId, customerCreated });
  }
  if (action === 'getInvoice') {
    const x = (await qbo(t, 'GET', `${entity}/${encodeURIComponent(qbId)}${ENT === 'Invoice' ? '?include=invoiceLink' : ''}`))[ENT];
    const payments = ENT === 'Invoice' ? await qboPayments(t, x) : [];
    return res.json({ [ENT]: { Id: x.Id, SyncToken: x.SyncToken, DocNumber: x.DocNumber, Balance: x.Balance ?? x.RemainingCredit, TotalAmt: x.TotalAmt, InvoiceLink: x.InvoiceLink || '', EmailStatus: x.EmailStatus }, payments });
  }
  if (action === 'sendInvoice') {
    if (email && !EMAIL_RE.test(email)) return res.status(400).json({ error: 'Invalid email' });
    const j = await qbo(t, 'POST', `invoice/${encodeURIComponent(qbId)}/send${email ? '?sendTo=' + encodeURIComponent(email) : ''}`, null, { octet: true });
    await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [mglRef || null, 'QB_INVOICE_SENT', JSON.stringify({ id: qbId, email }), req.user]);
    return res.json({ ok: true, EmailStatus: j.Invoice?.EmailStatus });
  }
  res.status(400).json({ error: 'Unknown QuickBooks action' });
}));

/* ---------------- AI proxy ----------------
 * Set ANTHROPIC_API_KEY (and optionally AI_MODEL). The key stays on the server.
 */
const AI_SYS = 'You are a senior freight forwarding pricing assistant for Miami Global Line (Miami, USA). Be precise, concise and commercially careful. Never invent rates.';
/* =====================================================================
 * DOCUMENTATION / DOCK RECEIPT MODULE
 * ===================================================================== */
const DR_STATUS = ['Draft', 'Issued', 'Received at warehouse', 'Delivered to terminal', 'Cancelled'];
const DR_KINDS = ['vehicle', 'roro', 'container'];
const tsLocal = v => (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/.test(v || '') ? String(v).slice(0, 16).replace(' ', 'T') : null);
const firstLn = v => String(v || '').split('\n')[0].trim().slice(0, 200) || null;
async function drSave(c, o, version, force, user) {
  const cur = await c.query('SELECT version, dr_no, status, payload FROM mgl.dock_receipt WHERE id=$1 FOR UPDATE', [o.id]);
  if (cur.rowCount && !force && version != null && +cur.rows[0].version !== +version) return { id: o.id, conflict: true, version: cur.rows[0].version, record: cur.rows[0].payload };
  let no = String(o.dr_no || o.f?.dr_no || cur.rows[0]?.dr_no || '').trim() || null;
  if (!okNo(no)) no = null;   // typed number with HTML characters: allocate a clean one
  if (no) { const taken = await c.query('SELECT 1 FROM mgl.dock_receipt WHERE dr_no=$1 AND id<>$2', [no, o.id]); if (taken.rowCount) no = null; }
  if (!no) no = 'MGL-DR-' + String((await c.query("SELECT nextval('mgl.dock_receipt_no_seq') AS v")).rows[0].v).padStart(6, '0');
  const f = { ...(o.f || {}), dr_no: no }, rec = { ...o, dr_no: no, f }, kind = DR_KINDS.includes(o.kind) ? o.kind : 'container';
  const status = DR_STATUS.includes(o.status) ? o.status : 'Draft';
  let ref = REF_RE.test(o.ref || '') ? o.ref : null;
  if (ref) await c.query(`INSERT INTO mgl.job (mgl_ref, origin, destination, created_by, stage) VALUES ($1,$2,$3,$4,'DOC_RECEIPT')
      ON CONFLICT (mgl_ref) DO UPDATE SET origin=COALESCE(mgl.job.origin, EXCLUDED.origin), destination=COALESCE(mgl.job.destination, EXCLUDED.destination),
        stage=CASE WHEN mgl.job.stage IN ('QUOTATION','BOOKING','DOCUMENTATION') THEN 'DOC_RECEIPT' ELSE mgl.job.stage END, updated_at=now()`, [ref, f.pol || null, f.pod || null, user]);
  const rows = (o.rows || []).filter(r => r && Object.values(r).some(v => v !== '' && v != null)).slice(0, 50);
  const sum = k => rows.reduce((a, r) => a + (n(r[k]) || 0), 0);
  const gross = kind === 'container' ? sum('gross_kg') : sum('weight_kg');
  const r = await c.query(`INSERT INTO mgl.dock_receipt (id, dr_no, kind, status, mgl_ref, date_issued, booking_no, exporter, consignee, carrier, vessel, voyage, pol, pod, final_destination, terminal,
      erd, port_cutoff, doc_cutoff, vgm_cutoff, title_cutoff, units, gross_kg, vgm_kg, itn, trucker, received_at, delivered_at, issues, payload, created_by, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$31)
    ON CONFLICT (id) DO UPDATE SET dr_no=EXCLUDED.dr_no, kind=EXCLUDED.kind, status=EXCLUDED.status, mgl_ref=EXCLUDED.mgl_ref, date_issued=EXCLUDED.date_issued, booking_no=EXCLUDED.booking_no,
      exporter=EXCLUDED.exporter, consignee=EXCLUDED.consignee, carrier=EXCLUDED.carrier, vessel=EXCLUDED.vessel, voyage=EXCLUDED.voyage, pol=EXCLUDED.pol, pod=EXCLUDED.pod,
      final_destination=EXCLUDED.final_destination, terminal=EXCLUDED.terminal, erd=EXCLUDED.erd, port_cutoff=EXCLUDED.port_cutoff, doc_cutoff=EXCLUDED.doc_cutoff, vgm_cutoff=EXCLUDED.vgm_cutoff,
      title_cutoff=EXCLUDED.title_cutoff, units=EXCLUDED.units, gross_kg=EXCLUDED.gross_kg, vgm_kg=EXCLUDED.vgm_kg, itn=EXCLUDED.itn, trucker=EXCLUDED.trucker, received_at=EXCLUDED.received_at,
      delivered_at=EXCLUDED.delivered_at, issues=EXCLUDED.issues, payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now(), version=mgl.dock_receipt.version+1
    RETURNING version`,
    [o.id, no, kind, status, ref, dOrNull(f.date_issued), f.booking_no || null, firstLn(f.exporter), firstLn(f.consignee), f.carrier || null, f.vessel || null, f.voyage || null, f.pol || null, f.pod || null,
      f.final_destination || null, f.loading_pier || f.roro_terminal || null, tsLocal(f.erd || f.receiving_opens), tsLocal(f.port_cutoff || f.cargo_cutoff), tsLocal(f.doc_cutoff), tsLocal(f.vgm_cutoff), tsLocal(f.title_cutoff),
      rows.length, gross || null, n(f.vgm_kg), f.itn || null, f.trucker || null, f.recv_date ? tsLocal(f.recv_date + (f.recv_time ? 'T' + f.recv_time : '')) : null,
      f.deliv_date ? tsLocal(f.deliv_date + (f.deliv_time ? 'T' + f.deliv_time : '')) : null, i(o.issues) || 0, JSON.stringify(rec), user]);
  await c.query('DELETE FROM mgl.dock_receipt_item WHERE dr_id=$1', [o.id]);
  for (const [k, x] of rows.entries()) await c.query(`INSERT INTO mgl.dock_receipt_item (dr_id, line_no, vin, year, make_model, title_no, fuel, running, container_no, seal_no, size_type, packages, commodity, weight_kg, volume_cbm, vgm_kg)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [o.id, k + 1, x.vin || null, i(x.year), x.make_model || [x.make, x.model].filter(Boolean).join(' ') || null, x.title_no || null, x.fuel || null, x.running ? /^y/i.test(x.running) : null,
      x.container_no || null, x.seal_no || null, x.size_type || null, n(x.pkgs), x.commodity || null, n(x.weight_kg ?? x.gross_kg), n(x.volume_cbm), n(x.vgm_kg)]);
  if (!cur.rowCount || cur.rows[0].status !== status) await c.query('INSERT INTO mgl.dock_receipt_event (dr_id, status, actor) VALUES ($1,$2,$3)', [o.id, status, user]);
  return { id: o.id, version: r.rows[0].version, dr_no: no };
}
app.get('/api/dr', wrap(async (req, res) => {
  const r = await pool.query('SELECT id, version, payload, dr_no FROM mgl.dock_receipt ORDER BY updated_at DESC LIMIT 20000');
  res.json({ items: r.rows.map(x => ({ id: x.id, version: x.version, record: { ...x.payload, dr_no: x.dr_no, f: { ...(x.payload.f || {}), dr_no: x.dr_no } } })) });
}));
app.post('/api/dr/bulk', wrap(async (req, res) => {
  const { records = [], versions = {}, force = false } = req.body || {};
  if (!Array.isArray(records) || records.length > 200) return res.status(400).json({ error: 'Send 1–200 records per request' });
  const results = [];
  await tx(async c => {
    for (const o of records) { if (!o) continue; if (!okId(o.id)) { results.push(idError(o, 'dock receipt')); continue; } results.push(await drSave(c, o, versions[o.id], force, req.user)); }
    await audit(c, null, 'DR_SAVE', { count: results.length, dr: results.slice(0, 50).map(x => x.dr_no) }, req.user);
  });
  res.json({ results });
}));
app.delete('/api/dr/:id', wrap(async (req, res) => {
  const r = await pool.query('DELETE FROM mgl.dock_receipt WHERE id=$1 RETURNING dr_no, mgl_ref', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, 'DR_DELETE', JSON.stringify(r.rows[0] || { id: req.params.id }), req.user]);
  res.json({ ok: true, deleted: r.rowCount });
}));
app.get('/api/dr-register', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.v_dock_receipt_register ORDER BY updated_at DESC LIMIT 20000'); res.json({ items: r.rows }); }));
app.get('/api/dr-cutoffs', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.v_dock_receipt_cutoffs ORDER BY at'); res.json({ items: r.rows }); }));
app.get('/api/dr/:id/events', wrap(async (req, res) => { const r = await pool.query('SELECT status, note, actor, at FROM mgl.dock_receipt_event WHERE dr_id=$1 ORDER BY at', [req.params.id]); res.json({ items: r.rows }); }));
app.post('/api/dr/:id/email', wrap(async (req, res) => {
  if (!mailer) return res.status(501).json({ error: 'Email server (SMTP_*) is not configured on the API' });
  const { to = [], cc = [], subject, text, replyTo, attachments = [] } = req.body || {};
  const list = [...to, ...cc];
  if (!to.length || list.length > 15 || list.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  const MAGIC = { pdf: '%PDF-', docx: 'PK', xlsx: 'PK' }, CT = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const att = []; let total = 0;
  for (const a of attachments.slice(0, 3)) {
    const ext = String(a.filename || '').split('.').pop().toLowerCase(), buf = Buffer.from(String(a.base64 || ''), 'base64'); total += buf.length;
    if (!MAGIC[ext] || buf.subarray(0, MAGIC[ext].length).toString() !== MAGIC[ext]) return res.status(400).json({ error: `Attachment ${a.filename} is not a valid ${ext.toUpperCase()}` });
    att.push({ filename: String(a.filename).replace(/[\\/:*?"<>|]/g, '_'), content: buf, contentType: CT[ext] });
  }
  if (!att.length || total > 12e6) return res.status(400).json({ error: 'Attach 1–3 files, max 12 MB in total' });
  const info = await mailer.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, cc: cc.length ? cc : undefined, bcc: process.env.SMTP_BCC || undefined,
    replyTo: EMAIL_RE.test(replyTo || '') ? replyTo : undefined, subject: String(subject || 'Dock receipt').slice(0, 300), text: String(text || ''), attachments: att });
  const r = await pool.query('SELECT mgl_ref, dr_no FROM mgl.dock_receipt WHERE id=$1', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, 'DR_EMAIL_SENT', JSON.stringify({ dr_no: r.rows[0]?.dr_no, to, cc, subject, files: att.map(a => a.filename), messageId: info.messageId }), req.user]);
  res.json({ ok: true, messageId: info.messageId });
}));

/* =====================================================================
 * DASHBOARD + MANAGEMENT REPORT SYSTEM (MIS) — read-only views across all modules
 * ===================================================================== */
const MIS_METRICS = ['revenue', 'gp', 'margin', 'quotes', 'win_rate', 'bookings', 'teu', 'receipts', 'new_customers'];
const safeQ = async (sql, params = []) => { try { return (await pool.query(sql, params)).rows; } catch (e) { console.warn('MIS:', e.message); return []; } };
app.get('/api/mis/data', wrap(async (req, res) => {
  const [quotes, bookings, requests, carriers, receipts, orgs, activities, jobs, compliance, targets, monthly] = await Promise.all([
    safeQ(`SELECT r.*, q.created_at, q.payload->'client'->>'company' AS client_name, q.payload->'client'->>'country' AS client_country, q.gross_kg, q.volume_cbm
           FROM mgl.v_quotation_register r JOIN mgl.quotation q ON q.quote_no = r.quote_no ORDER BY r.quote_date DESC NULLS LAST LIMIT 20000`),
    safeQ('SELECT * FROM mgl.v_booking_register ORDER BY created_at DESC LIMIT 20000'),
    safeQ(`SELECT b.mgl_ref, r.carrier_id, r.carrier_name, r.channel, r.status, r.sent_at, r.responded_at, r.carrier_booking_no, r.confirmed_etd, r.rate
           FROM mgl.booking_request r JOIN mgl.booking b ON b.id = r.booking_id ORDER BY r.sent_at DESC NULLS LAST LIMIT 50000`),
    safeQ('SELECT * FROM mgl.v_carrier_scorecard'),
    safeQ('SELECT r.*, d.created_at FROM mgl.v_dock_receipt_register r JOIN mgl.dock_receipt d ON d.dr_no = r.dr_no ORDER BY d.created_at DESC LIMIT 20000'),
    safeQ('SELECT * FROM mgl.v_crm_directory LIMIT 50000'),
    safeQ(`SELECT o.code, o.name AS company, a.type, a.subject, a.due, a.done, a.at, a.by_user FROM mgl.crm_activity a JOIN mgl.crm_org o ON o.id = a.org_id
           WHERE a.at > now() - interval '24 months' OR (a.type = 'Task' AND NOT a.done) ORDER BY a.at DESC LIMIT 50000`),
    safeQ('SELECT * FROM mgl.v_mis_job_360 ORDER BY created_at DESC LIMIT 20000'),
    safeQ('SELECT * FROM mgl.v_crm_compliance WHERE days_left <= 90 ORDER BY expires'),
    safeQ('SELECT period, metric, value FROM mgl.mis_target ORDER BY period'),
    safeQ('SELECT * FROM mgl.v_mis_monthly')
  ]);
  const [owners, invoices, people] = await Promise.all([
    safeQ('SELECT mgl_ref, owner_name, team_name FROM mgl.v_job_owner'),
    safeQ(`SELECT i.inv_no, i.inv_type, i.status, i.mgl_ref, i.customer, i.inv_date, i.due_date, i.currency, i.total, i.paid, i.balance, i.profit, u.name AS owner_name, t.name AS team_name
           FROM mgl.invoice i LEFT JOIN mgl.app_user u ON u.id = i.owner_id LEFT JOIN mgl.team t ON t.id = i.team_id WHERE i.status <> 'Void' ORDER BY i.inv_date DESC NULLS LAST LIMIT 20000`),
    safeQ(`SELECT u.id, u.name, u.role, t.name AS team FROM mgl.app_user u LEFT JOIN mgl.team t ON t.id = u.team_id WHERE u.active AND ${req.auth.role === 'management' ? 'true' : req.auth.role === 'director' ? 'u.team_id = ' + (+req.auth.team_id || 0) : 'u.id = ' + (+req.auth.id)} ORDER BY t.name, u.name`)
  ]);
  const scope = { role: req.auth.role, name: req.auth.name, team: req.auth.team || null, label: req.auth.role === 'management' ? 'All teams — company-wide' : req.auth.role === 'director' ? `${req.auth.team || 'Your team'} — you and your team members` : 'Your own jobs' };
  res.json({ generated: new Date().toISOString(), scope, quotes, bookings, requests, carriers, receipts, orgs, activities, jobs, compliance, targets, monthly, owners, invoices, people });
}));
app.get('/api/mis/reports', wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM mgl.mis_report WHERE shared OR owner=$1 ORDER BY name', [req.user]);
  res.json({ items: r.rows });
}));
app.put('/api/mis/reports/:id', wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.spec || typeof b.spec !== 'object') return res.status(400).json({ error: 'name and spec are required' });
  if (!okId(req.params.id)) return res.status(400).json({ error: 'Invalid report id' });
  const own = await pool.query('SELECT owner FROM mgl.mis_report WHERE id = $1', [String(req.params.id).slice(0, 80)]);
  if (own.rowCount && own.rows[0].owner !== req.user && req.auth.role !== 'management') return res.status(403).json({ error: 'Only the person who saved this report (or Management) can change it' });
  await pool.query(`INSERT INTO mgl.mis_report (id, name, description, spec, owner, shared, pinned) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, spec=EXCLUDED.spec, shared=EXCLUDED.shared, pinned=EXCLUDED.pinned, updated_at=now()`,
    [String(req.params.id).slice(0, 80), String(b.name).slice(0, 200), b.description || null, JSON.stringify(b.spec), req.user, b.shared !== false, !!b.pinned]);
  res.json({ ok: true });
}));
app.delete('/api/mis/reports/:id', wrap(async (req, res) => { const r = await pool.query("DELETE FROM mgl.mis_report WHERE id=$1 AND (owner = $2 OR $3 = 'management')", [req.params.id, req.user, req.auth.role]); res.json({ ok: true, deleted: r.rowCount }); }));
app.put('/api/mis/targets', wrap(async (req, res) => {
  const items = (req.body?.items || []).filter(t => /^\d{4}-\d{2}$/.test(t.period) && MIS_METRICS.includes(t.metric));
  await tx(async c => { for (const t of items) {
    if (t.value === null || t.value === '' || !Number.isFinite(+t.value)) await c.query('DELETE FROM mgl.mis_target WHERE period=$1 AND metric=$2', [t.period, t.metric]);
    else await c.query(`INSERT INTO mgl.mis_target (period, metric, value, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (period, metric) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [t.period, t.metric, +t.value, req.user]);
  } });
  res.json({ ok: true, saved: items.length });
}));
app.post('/api/mis/email', wrap(async (req, res) => {
  if (!mailer) return res.status(501).json({ error: 'Email server (SMTP_*) is not configured on the API' });
  const { to = [], cc = [], subject, text, attachments = [] } = req.body || {};
  if (!to.length || [...to, ...cc].length > 25 || [...to, ...cc].some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  /* only real PDF / Excel / CSV files leave the company mailbox (checked by content, not just by name) */
  const CT = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv' };
  const att = [];
  for (const a of attachments.slice(0, 3)) {
    const ext = String(a?.filename || '').split('.').pop().toLowerCase(), buf = Buffer.from(String(a?.base64 || ''), 'base64');
    const ok = ext === 'pdf' ? buf.subarray(0, 5).toString() === '%PDF-' : ext === 'xlsx' ? buf.subarray(0, 2).toString() === 'PK' : ext === 'csv' ? !buf.includes(0) : false;
    if (!ok) return res.status(400).json({ error: `Attachment ${String(a?.filename || '').slice(0, 80)} must be a valid PDF, XLSX or CSV file` });
    att.push({ filename: String(a.filename).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120), content: buf, contentType: CT[ext] });
  }
  if (!att.length || att.reduce((n, a) => n + a.content.length, 0) > 15e6) return res.status(400).json({ error: 'Attach 1–3 files, max 15 MB' });
  const info = await mailer.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, cc: cc.length ? cc : undefined, subject: String(subject || 'MGL management report').slice(0, 300), text: String(text || ''), attachments: att });
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES (NULL,$1,$2,$3)', ['MIS_REPORT_EMAILED', JSON.stringify({ to, cc, subject, files: att.map(a => a.filename) }), req.user]);
  res.json({ ok: true, messageId: info.messageId });
}));

/* =====================================================================
 * DOCUMENTATION — Master B/L (SI to carrier / INTTRA) + MGL House B/L
 * ===================================================================== */
const BL_STATUS = ['Draft', 'SI submitted', 'MBL draft received', 'MBL approved', 'HBL draft sent', 'HBL approved', 'Released', 'Cancelled'];
const REF_LOOSE = /^[A-Z0-9][A-Z0-9-]{4,24}$/;
async function blSave(c, o, version, force, user) {
  const cur = await c.query('SELECT version, status, payload FROM mgl.bl_file WHERE id=$1 FOR UPDATE', [o.id]);
  if (cur.rowCount && !force && version != null && +cur.rows[0].version !== +version) return { id: o.id, conflict: true, version: cur.rows[0].version, record: cur.rows[0].payload };
  const f = o.f || {}, status = BL_STATUS.includes(o.status) ? o.status : 'Draft';
  if (![o.hbl_no, o.mbl_no, o.si_ref].every(okNo)) return { id: o.id, error: 'HBL / MBL / SI numbers may not contain < > " \' ` or \\' };
  const hbl = String(o.hbl_no || '').replace(/\s+/g, '').toUpperCase() || null;
  if (hbl) { const t = await c.query('SELECT 1 FROM mgl.bl_file WHERE hbl_no=$1 AND id<>$2', [hbl, o.id]); if (t.rowCount) return { id: o.id, error: `HBL number ${hbl} is already used on another file` }; }
  const ref = REF_LOOSE.test(String(o.ref || '').toUpperCase()) ? String(o.ref).toUpperCase() : null;
  if (ref) await c.query(`INSERT INTO mgl.job (mgl_ref, origin, destination, created_by, stage) VALUES ($1,$2,$3,$4,'DOCUMENTATION')
      ON CONFLICT (mgl_ref) DO UPDATE SET origin=COALESCE(mgl.job.origin, EXCLUDED.origin), destination=COALESCE(mgl.job.destination, EXCLUDED.destination),
        stage=CASE WHEN mgl.job.stage IN ('QUOTATION','BOOKING','DOC_RECEIPT') THEN 'DOCUMENTATION' ELSE mgl.job.stage END, updated_at=now()`, [ref, f.pol || null, f.pod || null, user]);
  const ctr = (o.ctr || []).filter(x => x && (x.no || x.kg || x.pkgs)).slice(0, 200), sum = k => ctr.reduce((a, x) => a + (n(x[k]) || 0), 0);
  const ev = s => (o.events || []).filter(e => e.status === s).map(e => e.at).pop() || null;
  const first = v => String(v || '').split('\n')[0].trim().slice(0, 200) || null;
  const r = await c.query(`INSERT INTO mgl.bl_file (id, hbl_no, mbl_no, mgl_ref, status, release_type, carrier, carrier_booking_no, si_reference, vessel, voyage, pol, pod, final_destination, etd, doc_cutoff,
      shipper, consignee, notify, containers, packages, gross_kg, volume_cbm, itn, hs_code, freight_term, issues, si_submitted_at, mbl_approved_at, hbl_sent_at, released_at, payload, created_by, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$33)
    ON CONFLICT (id) DO UPDATE SET hbl_no=EXCLUDED.hbl_no, mbl_no=EXCLUDED.mbl_no, mgl_ref=EXCLUDED.mgl_ref, status=EXCLUDED.status, release_type=EXCLUDED.release_type, carrier=EXCLUDED.carrier,
      carrier_booking_no=EXCLUDED.carrier_booking_no, si_reference=EXCLUDED.si_reference, vessel=EXCLUDED.vessel, voyage=EXCLUDED.voyage, pol=EXCLUDED.pol, pod=EXCLUDED.pod, final_destination=EXCLUDED.final_destination,
      etd=EXCLUDED.etd, doc_cutoff=EXCLUDED.doc_cutoff, shipper=EXCLUDED.shipper, consignee=EXCLUDED.consignee, notify=EXCLUDED.notify, containers=EXCLUDED.containers, packages=EXCLUDED.packages,
      gross_kg=EXCLUDED.gross_kg, volume_cbm=EXCLUDED.volume_cbm, itn=EXCLUDED.itn, hs_code=EXCLUDED.hs_code, freight_term=EXCLUDED.freight_term, issues=EXCLUDED.issues, si_submitted_at=EXCLUDED.si_submitted_at,
      mbl_approved_at=EXCLUDED.mbl_approved_at, hbl_sent_at=EXCLUDED.hbl_sent_at, released_at=EXCLUDED.released_at, payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now(), version=mgl.bl_file.version+1
    RETURNING version`,
    [o.id, hbl, o.mbl_no || null, ref, status, f.release_type || null, f.carrier || null, f.carrier_bkg || null, o.si_ref || null, f.vessel || null, f.voyage || null, f.pol || null, f.pod || null, f.final_dest || null,
      dOrNull(f.etd), /^\d{4}-\d{2}-\d{2}/.test(f.doc_cutoff || '') ? String(f.doc_cutoff).slice(0, 16).replace(' ', 'T') : null, first(f.shipper), first(f.consignee), first(f.notify),
      ctr.length, sum('pkgs') || null, sum('kg') || null, sum('cbm') || null, f.itn || null, f.hs_code || null, f.freight_term || null, i(o.issues) || 0,
      ev('SI submitted'), ev('MBL approved'), ev('HBL draft sent'), ev('Released'), JSON.stringify({ ...o, hbl_no: hbl || o.hbl_no || '' }), user]);
  await c.query('DELETE FROM mgl.bl_container WHERE bl_id=$1', [o.id]);
  for (const [k, x] of ctr.entries()) await c.query('INSERT INTO mgl.bl_container (bl_id, line_no, container_no, container_type, seal_no, packages, gross_kg, volume_cbm, tare_kg, vgm_kg) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [o.id, k + 1, String(x.no || '').replace(/[\s-]/g, '').toUpperCase() || null, x.type || null, x.seal || null, n(x.pkgs), n(x.kg), n(x.cbm), n(x.tare), n(x.vgm)]);
  if (!cur.rowCount || cur.rows[0].status !== status) { const last = (o.events || []).filter(e => e.status === status).pop(); await c.query('INSERT INTO mgl.bl_event (bl_id, status, note, actor) VALUES ($1,$2,$3,$4)', [o.id, status, last?.note || null, user]); }
  return { id: o.id, version: r.rows[0].version, hbl_no: hbl };
}
app.get('/api/bl', wrap(async (req, res) => { const r = await pool.query('SELECT id, version, payload FROM mgl.bl_file ORDER BY updated_at DESC LIMIT 20000'); res.json({ items: r.rows.map(x => ({ id: x.id, version: x.version, record: x.payload })) }); }));
app.post('/api/bl/bulk', wrap(async (req, res) => {
  const { records = [], versions = {}, force = false } = req.body || {};
  if (!Array.isArray(records) || records.length > 100) return res.status(400).json({ error: 'Send 1–100 records per request' });
  const results = [];
  await tx(async c => { for (const o of records) { if (!o) continue; if (!okId(o.id)) { results.push(idError(o, 'B/L file')); continue; } results.push(await blSave(c, o, versions[o.id], force, req.user)); }
    await audit(c, null, 'BL_SAVE', { count: results.length, hbl: results.slice(0, 50).map(x => x.hbl_no) }, req.user); });
  res.json({ results });
}));
app.delete('/api/bl/:id', wrap(async (req, res) => { const r = await pool.query('DELETE FROM mgl.bl_file WHERE id=$1 RETURNING hbl_no, mgl_ref', [req.params.id]); await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, 'BL_DELETE', JSON.stringify(r.rows[0] || { id: req.params.id }), req.user]); res.json({ ok: true, deleted: r.rowCount }); }));
app.get('/api/bl-register', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.v_bl_register ORDER BY updated_at DESC LIMIT 20000'); res.json({ items: r.rows }); }));
app.get('/api/bl/:id/events', wrap(async (req, res) => { const r = await pool.query('SELECT status, note, actor, at FROM mgl.bl_event WHERE bl_id=$1 ORDER BY at', [req.params.id]); res.json({ items: r.rows }); }));
app.post('/api/bl/:id/email', wrap(async (req, res) => {
  if (!mailer) return res.status(501).json({ error: 'Email server (SMTP_*) is not configured on the API' });
  const { to = [], cc = [], subject, text, kind, attachments = [] } = req.body || {};
  if (!to.length || [...to, ...cc].length > 15 || [...to, ...cc].some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  const MAGIC = { pdf: '%PDF-', docx: 'PK', xlsx: 'PK' }, CT = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const att = []; let total = 0;
  for (const a of attachments.slice(0, 3)) { const ext = String(a.filename || '').split('.').pop().toLowerCase(), buf = Buffer.from(String(a.base64 || ''), 'base64'); total += buf.length;
    if (!MAGIC[ext] || buf.subarray(0, MAGIC[ext].length).toString() !== MAGIC[ext]) return res.status(400).json({ error: `Attachment ${a.filename} is not a valid ${ext.toUpperCase()}` });
    att.push({ filename: String(a.filename).replace(/[\\/:*?"<>|]/g, '_'), content: buf, contentType: CT[ext] }); }
  if (!att.length || total > 15e6) return res.status(400).json({ error: 'Attach 1–3 files, max 15 MB in total' });
  const info = await mailer.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, cc: cc.length ? cc : undefined, bcc: process.env.SMTP_BCC || undefined, subject: String(subject || 'Bill of lading').slice(0, 300), text: String(text || ''), attachments: att });
  const r = await pool.query('SELECT mgl_ref, hbl_no FROM mgl.bl_file WHERE id=$1', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, kind === 'si' ? 'SI_EMAIL_SENT' : 'HBL_EMAIL_SENT', JSON.stringify({ hbl_no: r.rows[0]?.hbl_no, to, cc, subject, files: att.map(a => a.filename), messageId: info.messageId }), req.user]);
  res.json({ ok: true, messageId: info.messageId });
}));
/* INTTRA (e2open) shipping-instruction submission — switches on when INTTRA_API_URL / INTTRA_API_TOKEN are set */
app.post('/api/bl/:id/inttra', wrap(async (req, res) => {
  if (!process.env.INTTRA_API_URL || !process.env.INTTRA_API_TOKEN) return res.status(501).json({ error: 'INTTRA API is not configured (set INTTRA_API_URL and INTTRA_API_TOKEN on the server)' });
  const r = await fetch(process.env.INTTRA_API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.INTTRA_API_TOKEN }, body: JSON.stringify({ requestor: process.env.INTTRA_COMPANY_ID || null, reference: req.params.id, si: req.body?.si, containers: req.body?.containers }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ error: 'INTTRA returned ' + r.status, detail: j });
  const ref = j.siId || j.reference || j.id || null;
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) SELECT mgl_ref, $2, $3, $4 FROM mgl.bl_file WHERE id=$1', [req.params.id, 'SI_INTTRA_SUBMITTED', JSON.stringify({ reference: ref }), req.user]);
  res.json({ ok: true, reference: ref });
}));

/* =====================================================================
 * INVOICE MODULE — invoices, lines, payments, billing contacts (≤12 email IDs), email, AR
 * ===================================================================== */
const INV_STATUS = ['Draft', 'Approved', 'Sent', 'Partially paid', 'Paid', 'Void'];
async function invSave(c, o, version, force, user) {
  const cur = await c.query('SELECT version, status, payload FROM mgl.invoice WHERE id=$1 FOR UPDATE', [o.id]);
  if (cur.rowCount && !force && version != null && +cur.rows[0].version !== +version) return { id: o.id, conflict: true, version: cur.rows[0].version, record: cur.rows[0].payload };
  const no = String(o.inv_no || '').trim().slice(0, 40); if (!no) return { id: o.id, error: 'Invoice number is missing' };
  if (!okNo(no)) return { id: o.id, error: 'Invoice number may not contain < > " \' ` or \\' };
  const taken = await c.query('SELECT 1 FROM mgl.invoice WHERE inv_no=$1 AND id<>$2', [no, o.id]); if (taken.rowCount) return { id: o.id, error: `Invoice number ${no} is already used` };
  const recips = (o.recipients || []).filter(r => r && r.email); if (recips.length > 12) return { id: o.id, error: 'Maximum 12 email IDs per invoice' };
  const status = INV_STATUS.includes(o.status) ? o.status : 'Draft', type = o.type === 'Credit note' ? 'Credit note' : 'Invoice';
  const T = o.totals || {}, s = o.ship || {}, bt = o.bill_to || {};
  const ref = REF_LOOSE.test(String(o.ref || '').toUpperCase()) ? String(o.ref).toUpperCase() : null;
  const pays = (o.payments || []).filter(p => p && n(p.amount)).slice(0, 100), paid = pays.reduce((a, p) => a + n(p.amount), 0);
  /* QuickBooks link from the browser: accepted only for an id this server created and no other invoice uses */
  let qbId = o.qb?.id ? String(o.qb.id).slice(0, 40) : null;
  if (qbId && (!(await pool.sys('SELECT 1 FROM mgl.qbo_doc WHERE qb_id = $1', [qbId])).rowCount || (await pool.sys('SELECT 1 FROM mgl.invoice WHERE qb_id = $1 AND id <> $2', [qbId, o.id])).rowCount)) qbId = null;
  const qbLink = /^https:\/\/[^\s<>"']+$/i.test(o.qb?.link || '') ? String(o.qb.link).slice(0, 500) : null;
  const r = await c.query(`INSERT INTO mgl.invoice (id, inv_no, inv_type, status, mgl_ref, customer, customer_email, inv_date, due_date, terms, currency, display_mode, subtotal, tax, total, paid, balance, cost, profit,
      carrier, booking_no, bl_no, containers, pol, pod, etd, recipients, qb_id, qb_link, sent_at, paid_at, payload, created_by, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$33)
    ON CONFLICT (id) DO UPDATE SET inv_no=EXCLUDED.inv_no, inv_type=EXCLUDED.inv_type, status=EXCLUDED.status, mgl_ref=EXCLUDED.mgl_ref, customer=EXCLUDED.customer, customer_email=EXCLUDED.customer_email,
      inv_date=EXCLUDED.inv_date, due_date=EXCLUDED.due_date, terms=EXCLUDED.terms, currency=EXCLUDED.currency, display_mode=EXCLUDED.display_mode, subtotal=EXCLUDED.subtotal, tax=EXCLUDED.tax, total=EXCLUDED.total,
      paid=EXCLUDED.paid, balance=EXCLUDED.balance, cost=EXCLUDED.cost, profit=EXCLUDED.profit, carrier=EXCLUDED.carrier, booking_no=EXCLUDED.booking_no, bl_no=EXCLUDED.bl_no, containers=EXCLUDED.containers,
      pol=EXCLUDED.pol, pod=EXCLUDED.pod, etd=EXCLUDED.etd, recipients=EXCLUDED.recipients, qb_id=COALESCE(mgl.invoice.qb_id, EXCLUDED.qb_id), qb_link=COALESCE(EXCLUDED.qb_link, mgl.invoice.qb_link),
      sent_at=EXCLUDED.sent_at, paid_at=EXCLUDED.paid_at, payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now(), version=mgl.invoice.version+1
    RETURNING version`,
    [o.id, no, type, status, ref, String(bt.company || '').slice(0, 200) || null, (recips.find(x => x.role === 'to' && x.on) || recips[0])?.email || null, dOrNull(o.date), dOrNull(o.due), o.terms || null,
      /^[A-Z]{3}$/.test(o.currency || '') ? o.currency : 'USD', ['breakup', 'grouped', 'lumpsum'].includes(o.display?.mode) ? o.display.mode : 'breakup',
      n(T.subtotal), n(T.tax), n(T.total ?? o.total), paid, n(T.balance ?? o.balance), n(T.cost), n(T.profit), s.carrier || null, s.booking_no || null, s.bl_no || null, s.containers || null, s.pol || null, s.pod || null, dOrNull(s.etd),
      recips.length, qbId, qbLink, o.sent_at || null, status === 'Paid' ? dOrNull(pays.map(p => p.date).sort().pop()) : null, JSON.stringify(o), user]);
  await c.query('DELETE FROM mgl.invoice_line WHERE invoice_id=$1', [o.id]);
  for (const [k, l] of (o.lines || []).filter(l => l && (l.desc || n(l.rate))).slice(0, 200).entries())
    await c.query('INSERT INTO mgl.invoice_line (invoice_id, line_no, charge_code, section, description, qty, rate, currency, amount, cost, taxable) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [o.id, k + 1, l.code || null, ['O', 'F', 'D', 'X'].includes(l.sec) ? l.sec : 'X', String(l.desc || '').slice(0, 500), n(l.qty) ?? 1, n(l.rate), /^[A-Z]{3}$/.test(l.cur || '') ? l.cur : null, n(l.amount), n(l.cost), !!l.taxable]);
  await c.query('DELETE FROM mgl.invoice_payment WHERE invoice_id=$1', [o.id]);
  for (const [k, p] of pays.entries()) await c.query('INSERT INTO mgl.invoice_payment (invoice_id, line_no, paid_on, method, reference, amount, qb_payment_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [o.id, k + 1, dOrNull(p.date), p.method || null, p.ref || null, n(p.amount), p.qb || null]);
  if (!cur.rowCount || cur.rows[0].status !== status) { const last = (o.events || []).filter(e => e.status === status).pop(); await c.query('INSERT INTO mgl.invoice_event (invoice_id, status, note, actor) VALUES ($1,$2,$3,$4)', [o.id, status, last?.note || null, user]); }
  if (ref && type === 'Invoice') {
    await c.query(`INSERT INTO mgl.job (mgl_ref, destination, created_by, stage) VALUES ($1,$2,$3,'INVOICING')
      ON CONFLICT (mgl_ref) DO UPDATE SET stage=CASE WHEN mgl.job.stage IN ('QUOTATION','BOOKING','DOCUMENTATION','DOC_RECEIPT','INVOICING','CLOSED') THEN 'INVOICING' ELSE mgl.job.stage END, updated_at=now()`, [ref, s.pod || null, user]);
    await c.query(`UPDATE mgl.job SET stage='CLOSED', updated_at=now() WHERE mgl_ref=$1 AND stage='INVOICING'
      AND EXISTS (SELECT 1 FROM mgl.invoice WHERE mgl_ref=$1 AND inv_type='Invoice' AND status<>'Void') AND NOT EXISTS (SELECT 1 FROM mgl.invoice WHERE mgl_ref=$1 AND inv_type='Invoice' AND status NOT IN ('Paid','Void'))`, [ref]);
  }
  return { id: o.id, version: r.rows[0].version, inv_no: no };
}
app.get('/api/invoices', wrap(async (req, res) => { const r = await pool.query('SELECT id, version, payload FROM mgl.invoice ORDER BY updated_at DESC LIMIT 20000'); res.json({ items: r.rows.map(x => ({ id: x.id, version: x.version, record: x.payload })) }); }));
app.post('/api/invoices/bulk', wrap(async (req, res) => {
  const { records = [], versions = {}, force = false } = req.body || {};
  if (!Array.isArray(records) || records.length > 100) return res.status(400).json({ error: 'Send 1–100 records per request' });
  const results = [];
  await tx(async c => { for (const o of records) { if (!o) continue; if (!okId(o.id)) { results.push(idError(o, 'invoice')); continue; } await c.query('SAVEPOINT s'); try { results.push(await invSave(c, o, versions[o.id], force, req.user)); await c.query('RELEASE SAVEPOINT s'); } catch (e) { await c.query('ROLLBACK TO SAVEPOINT s'); results.push({ id: o.id, error: e.code === '42501' ? `No access to ${o.ref || 'this job'} — it belongs to another user or team` : e.message }); } }
    await audit(c, null, 'INVOICE_SAVE', { count: results.length, inv: results.slice(0, 50).map(x => x.inv_no) }, req.user); });
  res.json({ results });
}));
app.delete('/api/invoices/:id', wrap(async (req, res) => {
  const r = await pool.query("DELETE FROM mgl.invoice WHERE id=$1 AND status='Draft' RETURNING inv_no, mgl_ref", [req.params.id]);
  if (!r.rowCount) { const x = await pool.query('SELECT status FROM mgl.invoice WHERE id=$1', [req.params.id]); if (x.rowCount) return res.status(409).json({ error: 'Only draft invoices can be deleted — void it instead' }); }
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, 'INVOICE_DELETE', JSON.stringify(r.rows[0] || { id: req.params.id }), req.user]);
  res.json({ ok: true, deleted: r.rowCount });
}));
app.get('/api/invoice-register', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.v_invoice_register ORDER BY inv_date DESC NULLS LAST LIMIT 20000'); res.json({ items: r.rows }); }));
app.get('/api/ar-aging', wrap(async (req, res) => { const r = await pool.query('SELECT * FROM mgl.v_ar_aging ORDER BY total_open DESC'); res.json({ items: r.rows }); }));
app.get('/api/invoices/:id/events', wrap(async (req, res) => { const r = await pool.query('SELECT status, note, actor, at FROM mgl.invoice_event WHERE invoice_id=$1 ORDER BY at', [req.params.id]); res.json({ items: r.rows }); }));
app.get('/api/invoice-customers', wrap(async (req, res) => { const r = await pool.query('SELECT company, emails, terms, qb_customer_id, payload FROM mgl.invoice_customer ORDER BY company'); res.json({ items: r.rows }); }));
app.put('/api/invoice-customers', wrap(async (req, res) => {
  const { company, payload = {} } = req.body || {}, name = String(company || '').trim().slice(0, 200); if (!name) return res.status(400).json({ error: 'company is required' });
  const emails = (payload.emails || []).filter(r => r && r.email).map(r => ({ email: String(r.email).trim(), name: String(r.name || '').slice(0, 80), role: ['to', 'cc', 'bcc'].includes(r.role) ? r.role : 'cc', on: !!r.on }));
  if (emails.length > 12) return res.status(400).json({ error: 'Maximum 12 email IDs per customer' });
  const bad = emails.find(r => !EMAIL_RE.test(r.email)); if (bad) return res.status(400).json({ error: `Invalid email ${bad.email}` });
  await pool.query(`INSERT INTO mgl.invoice_customer (company_key, company, emails, terms, qb_customer_id, payload, updated_by) VALUES (lower($1),$1,$2,$3,$4,$5,$6)
    ON CONFLICT (company_key) DO UPDATE SET company=EXCLUDED.company, emails=EXCLUDED.emails, terms=EXCLUDED.terms, qb_customer_id=COALESCE(EXCLUDED.qb_customer_id, mgl.invoice_customer.qb_customer_id), payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now()`,
    [name, JSON.stringify(emails), payload.terms || null, payload.qb_id || null, JSON.stringify({ ...payload, company: name, emails }), req.user]);
  res.json({ ok: true, emails: emails.length });
}));
app.post('/api/invoices/:id/email', wrap(async (req, res) => {
  if (!mailer) return res.status(501).json({ error: 'Email server (SMTP_*) is not configured on the API' });
  const { to = [], cc = [], bcc = [], subject, text, kind, attachments = [] } = req.body || {}, all = [...to, ...cc, ...bcc];
  if (!to.length || all.length > 15 || all.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc / Bcc addresses (max 12 email IDs + accounts copy)' });
  const OK = { pdf: ['%PDF-', 'application/pdf'], docx: ['PK', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], xlsx: ['PK', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], png: ['\x89PNG', 'image/png'], jpg: ['\xff\xd8', 'image/jpeg'], jpeg: ['\xff\xd8', 'image/jpeg'] };
  const att = []; let total = 0;
  for (const a of attachments.slice(0, 6)) { const ext = String(a.filename || '').split('.').pop().toLowerCase(), buf = Buffer.from(String(a.base64 || ''), 'base64'); total += buf.length;
    if (!OK[ext] || buf.subarray(0, OK[ext][0].length).toString('latin1') !== OK[ext][0]) return res.status(400).json({ error: `Attachment ${a.filename} must be a valid PDF, Word, Excel, PNG or JPG file` });
    att.push({ filename: String(a.filename).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120), content: buf, contentType: OK[ext][1] }); }
  if (!att.length || total > 20e6) return res.status(400).json({ error: 'Attach 1–6 files, max 20 MB in total' });
  const info = await mailer.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, cc: cc.length ? cc : undefined, bcc: [...bcc, ...(process.env.SMTP_BCC ? [process.env.SMTP_BCC] : [])].join(', ') || undefined, subject: String(subject || 'Invoice').slice(0, 300), text: String(text || ''), attachments: att });
  const r = await pool.query('SELECT mgl_ref, inv_no FROM mgl.invoice WHERE id=$1', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, kind === 'reminder' ? 'INVOICE_REMINDER_SENT' : 'INVOICE_EMAIL_SENT', JSON.stringify({ inv_no: r.rows[0]?.inv_no, to, cc, bcc: bcc.length, subject, files: att.map(a => a.filename), messageId: info.messageId }), req.user]);
  if (r.rowCount) await pool.query('INSERT INTO mgl.invoice_event (invoice_id, status, note, actor) VALUES ($1,$2,$3,$4)', [req.params.id, kind === 'reminder' ? 'Reminder' : 'Emailed', `To ${[...to, ...cc].join(', ')}`, req.user]);
  res.json({ ok: true, messageId: info.messageId });
}));

app.post('/api/ai', wrap(async (req, res) => {
  const { task, payload = {} } = req.body || {};
  if (task === 'ping') return res.json({ ok: true, configured: !!process.env.ANTHROPIC_API_KEY });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(501).json({ error: 'AI is not configured on the server (ANTHROPIC_API_KEY)' });
  let prompt;
  if (task === 'extract_inquiry') prompt = `Extract shipment details from this client inquiry. Reply with ONLY a JSON object using any of these keys: ${JSON.stringify(payload.fields)}. ` +
    `"quote.mode" must be one of ${JSON.stringify(payload.modes)}. "quote.equipment" is an array of {"qty":number,"type":string} using these type names: ${JSON.stringify(payload.equipmentTypes)}. "quote.dir" is "Export" (leaving the USA) or "Import" (arriving into the USA) — ignore it for TRUCK. TRUCK = US domestic trucking (FTL, LTL, drayage, flatbed); for TRUCK put pick-up in "quote.pol", delivery in "quote.pod", distance in "quote.miles" and "quote.scope" as FTL / LTL / Drayage / Flatbed / Expedited. Weights in kg, volume in CBM, dates YYYY-MM-DD. Omit anything not stated.\n\nINQUIRY:\n${payload.text}`;
  else if (task === 'draft_quote_email') prompt = `Write a professional cover email to the client for this freight quotation. Keep every number exactly as given. Plain text, no markdown.\n\nQUOTATION JSON:\n${JSON.stringify({ quote: payload.quote?.quote, client: payload.quote?.client, totals: payload.totals, company: payload.company })}\n\nA starting draft:\n${payload.defaultDraft}`;
  else if (task === 'extract_booking') prompt = `Extract booking details from these shipper instructions. Reply with ONLY a JSON object using any of these keys: ${JSON.stringify(payload.fields)}. ` +
    `"mode" one of ${JSON.stringify(payload.modes)}; "containers" = [{"qty":"2","type":"40' High Cube (40HC)"}] using standard type names like "20' Dry (20GP)", "40' Reefer HC (40RH)" (add "temp" for reefers); "cargo" = [{"desc","hs","gross","wunit":"KG","vol","vunit":"CBM","haz":bool,"un","imo"}]; ` +
    `"carriers" = array of ids from ${JSON.stringify(payload.carriers)}; dates YYYY-MM-DD; shipper/consignee as multi-line text. Omit anything not stated.\n\nINSTRUCTIONS:\n${payload.text}`;
  else if (task === 'draft_booking_email') prompt = `Improve this booking request email to a shipping line / airline. Keep every fact, number, date, reference and the IATA number exactly. Clear, professional, plain text.\n\nDRAFT:\n${payload.draft}`;
  else if (task === 'booking_insights') prompt = `Write a concise management summary (6-10 bullet points, plain text) of this booking performance data for Miami Global Lines. Cover confirmations, carrier reliability and reply times, waiting requests that need chasing, lanes, and 2-3 concrete recommendations. Use only the data given.\n\nDATA:\n${JSON.stringify(payload)}`;
  else if (task === 'ask_bookings') prompt = `Answer the question using only this booking data. If the data cannot answer it, say what is missing.\n\nQUESTION: ${payload.question}\n\nDATA:\n${JSON.stringify({ ...payload, question: undefined })}`;
  else if (task === 'ask_booking') prompt = `Question from the booking desk: ${payload.question}\n\nBooking JSON:\n${JSON.stringify({ booking: payload.booking, requests: payload.requests, checks: payload.checks })}`;
  else if (task === 'crm_map_columns') prompt = `Map spreadsheet columns to CRM fields for a freight forwarder. Reply with ONLY a JSON object {"mapping": {"<column header>": "<field key or empty string>"}} covering every header. Use each field key at most once.\n\nFIELDS:\n${JSON.stringify(payload.fields)}\n\nHEADERS:\n${JSON.stringify(payload.headers)}\n\nSAMPLE ROWS:\n${JSON.stringify(payload.samples)}`;
  else if (task === 'crm_extract_contact') prompt = `Extract contact details from this email signature / business card. Reply with ONLY JSON {"fields": {"company","name","title","email","phone","mobile","website","address","country"}} (omit unknown keys).\n\n${payload.text}`;
  else if (task === 'crm_search') prompt = `From this list of companies in a freight forwarder's CRM, pick the best matches for the request "${payload.query}". Consider company types, location, lanes, modes, compliance (comp) and rating; exclude blacklisted. Reply with ONLY JSON {"ids": [best first, max 20], "text": "one-line reason"}.\n\nCOMPANIES:\n${JSON.stringify(payload.orgs)}`;
  else if (task === 'crm_summary') prompt = `Summarise this CRM company record for a freight forwarding team in 4-6 short lines: who they are, relationship status, compliance gaps, recent activity, and the single next best action.\n\n${JSON.stringify(payload)}`;
  else if (task === 'crm_draft_email') prompt = `Improve this email from Miami Global Lines to a logistics partner/customer. Keep all facts and requests; professional, concise, plain text.\n\nSUBJECT: ${payload.subject}\n\n${payload.draft}`;
  else if (task === 'crm_insights') prompt = `Write a concise management summary (6-10 bullets, plain text) of this freight forwarder's CRM: vendor coverage by type and country, compliance risks (expired/expiring insurance, missing licences), data quality, follow-ups and 3 concrete recommendations. Use only the data given.\n\n${JSON.stringify(payload)}`;
  else if (task === 'crm_ask') prompt = `Answer the question using only this CRM data. If the data cannot answer it, say what is missing.\n\nQUESTION: ${payload.question}\n\nDATA:\n${JSON.stringify({ ...payload, question: undefined })}`;
  else if (task === 'dr_extract') prompt = `Extract dock receipt details from this carrier booking confirmation / shipper instruction. Reply with ONLY a JSON object {"fields": {...}, "rows": [...]}. "fields" may use any of these keys: ${JSON.stringify(payload.fields)}. ` +
    `Dates as YYYY-MM-DD, date+time as YYYY-MM-DDTHH:MM (24h), times as HH:MM; parties as multi-line text (name, address). "rows" = one object per ${payload.kind === 'container' ? 'container' : 'vehicle'} using keys ${JSON.stringify(payload.rowKeys)}. Omit anything not stated; never invent VINs, container or seal numbers.\n\nTEXT:\n${payload.text}`;
  else if (task === 'dr_review') prompt = `You are a senior US export documentation supervisor. Review this ${payload.kind} dock receipt for Miami Global Lines before it is issued. List concrete problems only (missing or inconsistent data, cut-off order, CBP title 72-hour rule for vehicles, VIN/container check digits, VGM, hazardous/EV, ITN/AES, weights) as short bullets, most important first, then one line "Ready to issue: yes/no". Plain text.\n\nRECEIPT JSON:\n${JSON.stringify(payload.receipt)}\n\nBUILT-IN CHECKS ALREADY FOUND:\n${JSON.stringify(payload.checks)}`;
  else if (task === 'dr_ask') prompt = `Answer the question using only this dock receipt data. If the data cannot answer it, say what is missing.\n\nQUESTION: ${payload.question}\n\nDATA:\n${JSON.stringify({ ...payload, question: undefined })}`;
  else if (task === 'dr_insights') prompt = `Write a concise management summary (6-10 bullets, plain text) of these dock receipts for Miami Global Lines' documentation desk: workload by status and type, cut-offs at risk in the next 72 hours, receipts with open compliance issues, warehouse/terminal throughput, carriers and terminals, and 3 concrete recommendations. Use only the data given.\n\n${JSON.stringify(payload)}`;
  else if (task === 'mis_insights') prompt = `You are the head of operations and finance at a US freight forwarder (Miami Global Lines). Write a management commentary for the period ${payload.period} in plain text: 1) headline (one sentence), 2) 5-8 bullets on sales (quoted vs won revenue, GP, margin, win rate vs previous period and target), operations (bookings, carrier performance, dock receipts, cut-off risk) and customers/vendors (concentration, dormant accounts, compliance), 3) three specific actions with owners where the data shows them. Only use the numbers given; quote them exactly.\n\nDATA:\n${JSON.stringify(payload.data)}`;
  else if (task === 'mis_ask') prompt = `Answer the manager's question using only this freight-forwarding management data (quotations, bookings, dock receipts, CRM). Be precise, show the figures you used, say if the data cannot answer it.\n\nQUESTION: ${payload.question}\n\nDATA:\n${JSON.stringify(payload.data)}`;
  else if (task === 'mis_build_report') prompt = `Turn this request into a report specification for a freight forwarder's report builder. Reply with ONLY JSON: {"name": string, "dataset": one of ${JSON.stringify(Object.keys(payload.datasets || {}))}, "groupBy": [up to 2 dimension keys of that dataset], "measures": [{"agg": "count|sum|avg|min|max", "field": numeric field key or ""}], "filters": [{"field": key, "op": "eq|ne|contains|gt|lt|in", "value": string}], "period": "all|this_month|last_month|qtd|ytd|last_90|last_12m", "sort": "desc|asc", "limit": number, "chart": "bar|hbar|line|donut|table|kpi"}. Use only keys listed.\n\nDATASETS:\n${JSON.stringify(payload.datasets)}\n\nREQUEST: ${payload.text}`;
  else if (task === 'bl_extract') prompt = `Extract bill of lading data from these shipping documents (shipper's instructions, invoice, packing list, carrier confirmation). Reply with ONLY JSON {"fields": {...}, "ctr": [...]}. "fields" may use these keys: ${JSON.stringify(payload.fields)}. Party blocks (shipper, consignee, notify, delivery_agent) as multi-line UPPERCASE name + address. "ctr" = one object per container with keys ${JSON.stringify(payload.ctrKeys)} (kg/cbm numbers only). Omit anything not stated; never invent container, seal or ITN numbers.\n\nTEXT:\n${payload.text}`;
  else if (task === 'bl_review') prompt = `You are a senior ocean export documentation manager at a US NVOCC (Miami Global Lines). Review this house bill of lading file before the SI goes to the carrier and the HBL is issued. List concrete problems only (missing/inconsistent parties, description adequacy for customs at destination, HS code, ITN/AES, weights vs containers, VGM, seals, China USCI / ICS2 / destination rules, freight terms, box overflow) as short bullets, most important first, then "Ready: yes/no". Plain text.\n\nFILE:\n${JSON.stringify(payload)}`;
  else if (task === 'bl_compare') prompt = `Compare the carrier's draft master bill of lading text with our shipping instructions. List every difference (parties, vessel/voyage, ports, container and seal numbers, packages, weights, volume, description, HS code, ITN, freight terms, clauses) as "field: ours vs carrier", then the corrections to request from the carrier. Plain text.\n\nOUR SI:\n${JSON.stringify(payload.si)}\n\nCARRIER DRAFT:\n${payload.draft}`;
  else if (task === 'bl_describe') prompt = `Rewrite this cargo description for an ocean bill of lading: precise, customs-acceptable (no vague terms like "general cargo", "parts", "FAK"), UPPERCASE, max 6 short lines, keep quantities. Destination: ${payload.pod || 'n/a'}. HS code: ${payload.hs || 'n/a'}. Reply with the description only.\n\n${payload.description}`;
  else if (task === 'bl_ask') prompt = `Answer the documentation team's question using only this bill of lading data. If the data cannot answer it, say what is missing.\n\nQUESTION: ${payload.question}\n\nDATA:\n${JSON.stringify({ ...payload, question: undefined })}`;
  else if (task === 'ask') prompt = `Question from the pricing desk: ${payload.question}\n\nCurrent quotation JSON:\n${JSON.stringify({ quote: payload.quote?.quote, client: payload.quote?.client, totals: payload.totals, metrics: payload.metrics, checks: payload.checks })}`;
  else if (task === 'inv_review') prompt = `You are the billing controller of a US freight forwarder (Miami Global Lines). Review this customer invoice before it is sent. List concrete problems only, most important first, as short bullets: charges quoted but not invoiced or invoiced but not quoted, amounts differing from the accepted quotation, sold below cost or thin margin, wrong currency/FX, missing booking / B/L / container references, terms and due date, duplicate billing, wrong customer or email IDs, and whether a lumpsum or breakup presentation hides anything the customer will dispute. End with one line "Ready to send: yes/no". Plain text. Never invent numbers.\n\nINVOICE:\n${JSON.stringify(payload.invoice)}\n\nTOTALS:\n${JSON.stringify(payload.totals)}\n\nACCEPTED QUOTATION:\n${JSON.stringify(payload.quote)}\n\nBUILT-IN CHECKS:\n${JSON.stringify(payload.checks)}`;
  else if (task === 'inv_reminder') prompt = `Write a ${payload.tone === 'final' ? 'final-notice' : payload.tone === 'firm' ? 'firm' : 'friendly'} payment reminder email (plain text body only, no subject) from ${payload.company} accounts receivable${payload.sender ? ' signed by ' + payload.sender : ''}. Use the customer's payment history to set the tone (a good payer gets a lighter touch). Keep every number, date, invoice/booking/B/L/container reference and link exactly as given; mention the late-fee terms: "${payload.terms}". Ask for remittance details if already paid.\n\nINVOICE:\n${JSON.stringify(payload.invoice)}\n\nCUSTOMER HISTORY:\n${JSON.stringify(payload.history)}`;
  else if (task === 'inv_ask') prompt = `Answer the accounts team's question using only this invoice / receivables data (today is ${payload.today}). Show the figures you used; say if the data cannot answer it.\n\nQUESTION: ${payload.question}\n\nDATA:\n${JSON.stringify({ invoices: payload.invoices, ready_to_invoice: payload.ready })}`;
  else return res.status(400).json({ error: 'Unknown task' });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-5-5', max_tokens: task === 'mis_insights' || task === 'mis_ask' ? 2500 : 1500, system: AI_SYS, messages: [{ role: 'user', content: prompt }] })
  });
  const j = await r.json();
  if (!r.ok) return res.status(502).json({ error: j.error?.message || 'AI request failed' });
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  if (task === 'crm_map_columns' || task === 'crm_search' || task === 'mis_build_report') { try { return res.json(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))); } catch (e) { return res.json({}); } }
  if (task === 'bl_extract') { try { return res.json(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))); } catch (e) { return res.json({ fields: {}, ctr: [] }); } }
  if (task === 'dr_extract') { try { return res.json(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))); } catch (e) { return res.json({ fields: {}, rows: [] }); } }
  if (task === 'extract_inquiry' || task === 'extract_booking' || task === 'crm_extract_contact') { try { return res.json({ fields: JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) }); } catch (e) { return res.json({ fields: {} }); } }
  res.json({ text });
}));

/* start-up: (optional) migrate, check the security role, first admin, (optional) demo data — once per process */
let READY = null;
/* UN/LOCODE reference data: loaded once from sql/data when the tables are empty (or a newer edition file is added) */
async function loadLocations() {
  const dir = path.join(__dirname, 'sql', 'data'); if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter(f => /^unlocode_.*\.sql$/.test(f)).sort(); if (!files.length) return;
  const want = files.join(','), r = await pool.sys("SELECT value->>'files' AS f FROM mgl.app_setting WHERE key = 'unlocode_loaded'");
  const n = (await pool.sys('SELECT count(*)::int AS n FROM public.unlocode_maritime_locations')).rows[0].n;
  if (r.rows[0]?.f === want && n > 0) return;
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(7342006)');
    const again = await c.query("SELECT value->>'files' AS f FROM mgl.app_setting WHERE key = 'unlocode_loaded'");
    if (again.rows[0]?.f === want && (await c.query('SELECT 1 FROM public.unlocode_maritime_locations LIMIT 1')).rowCount) return;
    for (const f of files) { console.log('UN/LOCODE: loading', f); await c.query(fs.readFileSync(path.join(dir, f), 'utf8')); }
    await c.query(`INSERT INTO mgl.app_setting (key, value) VALUES ('unlocode_loaded', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify({ files: want, at: new Date().toISOString() })]);
    console.log('UN/LOCODE: ready');
  } finally { await c.query('SELECT pg_advisory_unlock(7342006)').catch(() => {}); c.release(); }
}
app.ready = () => READY || (READY = (async () => {
  if (process.env.AUTO_MIGRATE === '1') await migrate(true);
  if (!(await require('./auth').checkDbRole(pool))) throw new Error('Database role mgl_rls is missing or not granted to the API user — run `npm run migrate` (needs CREATEROLE) or ask the DBA:  CREATE ROLE mgl_rls NOLOGIN; GRANT mgl_rls TO <api user>;');
  const made = await require('./auth').ensureAdmin(pool, process.env.ADMIN_EMAIL, process.env.ADMIN_NAME, process.env.ADMIN_PASSWORD).catch(e => { console.error(e.message); return null; });
  if (made) console.log('Created first Management user ' + made + ' — remove ADMIN_PASSWORD from .env now');
  await loadLocations().catch(e => console.error('UN/LOCODE load:', e.message));
  if (process.env.DEMO_SEED === '1') await require('./demo-seed').seed(app, pool).catch(e => console.error('Demo data:', e.message));
  if (process.env.DEMO_SEED === '1') await require('./demo-seed').seedBulk(app, pool).catch(e => console.error('Demo data (bulk):', e.message));
  if (process.env.DEMO_SEED === '1') await require('./demo-seed').seedCrm(app, pool).catch(e => console.error('Demo data (CRM):', e.message));
  if (process.env.DEMO_SEED === '1') await require('./demo-seed').seedTruckImport(app, pool).catch(e => console.error('Demo data (trucking / import):', e.message));
  if (process.env.DEMO_SEED === '1') await require('./demo-seed').seedCarrierOptions(app, pool).catch(e => console.error('Demo data (carrier options):', e.message));
})().catch(e => { READY = null; throw e; }));
module.exports = app;
if (require.main === module) app.ready().then(() => { app.listen(PORT, () => console.log(`MGL Operations on http://localhost:${PORT}  (sign in at /login.html · portal / · Quotation /quotation.html , Booking at /booking.html , CRM at /crm.html , Dock Receipt at /doc-receipt.html , Dashboard at /dashboard.html , Documentation at /documentation.html , Invoice at /invoice.html , API at /api)`)); }).catch(e => { console.error(e.message); process.exit(1); });
