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

/* Use a DIRECT (non-pooled) connection: each request sets its user/role on its connection (row-level security).
   On Vercel + Neon that is DATABASE_URL_UNPOOLED; a transaction-mode pooler (PgBouncer) must not be used. */
const DB_URL = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL;
const pool = new Pool({ connectionString: DB_URL, max: process.env.VERCEL ? 3 : 10, idleTimeoutMillis: 10000, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined });
pool.on('error', e => console.error('PostgreSQL connection lost:', e.message));   // keep serving; the pool reconnects
const PORT = +process.env.PORT || 8080;
/* Outside connections — email, QuickBooks, AI, INTTRA, carrier APIs: settings from the API & Integrations module
   (keys encrypted with MGL_SECRET_KEY), falling back to the .env. SMTP server "json" = test mode (nothing is sent). */
const CFG = require('./integrations/config')(pool);
const EMAIL = require('./integrations/email')(CFG);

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
  const A = require('./auth'); A.setup(express(), pool, { email: null, cfg: null, publicDir: path.join(__dirname, 'public') });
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
/* the AES provider's call-back is signed over the exact bytes it sent, so that one route keeps the raw body too */
app.use(express.json({ limit: '25mb', verify: (req, res, buf) => { if (req.originalUrl === '/api/aes/callback') req.rawBody = Buffer.from(buf); } }));
const PUBLIC = path.join(__dirname, 'public');
/* login, sessions, hierarchy security, admin & portal API — must come before every other route */
const AUTH = require('./auth').setup(app, pool, { email: EMAIL, cfg: CFG, publicDir: PUBLIC });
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
  res.json({ ok: true, modules: ['quotation', 'booking', 'crm', 'doc-receipt', 'documentation', 'mis', 'invoice'], db_time: r.rows[0].db_time, jobs: +r.rows[0].jobs, crm_orgs: r.rows[0].crm_orgs == null ? null : +r.rows[0].crm_orgs, smtp: await EMAIL.configured() });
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
  if (!(await EMAIL.configured())) return res.status(501).json({ error: 'The email server is not set up yet — Management: API & Integrations → Email' });
  const { mglRef, quoteNo, to = [], cc = [], subject, text, replyTo, filename, pdfBase64 } = req.body || {};
  const list = [...to, ...cc];
  if (!to.length || list.length > 15 || list.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  if (!pdfBase64 || pdfBase64.length > 11e6) return res.status(400).json({ error: 'PDF missing or larger than 8 MB' });
  const buf = Buffer.from(pdfBase64, 'base64');
  if (buf.subarray(0, 5).toString() !== '%PDF-') return res.status(400).json({ error: 'Attachment is not a PDF' });
  const info = await EMAIL.send({
    to, cc: cc.length ? cc : undefined, bcc: (await EMAIL.archiveBcc()) || undefined,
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
  if (!(await EMAIL.configured())) return res.status(501).json({ error: 'The email server is not set up yet — Management: API & Integrations → Email' });
  const all = [...to, ...cc];
  if (!to.length || all.length > 15 || all.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  let info, err = null;
  try { info = await EMAIL.send({ to, cc: cc.length ? cc : undefined, bcc: (await EMAIL.archiveBcc()) || undefined, replyTo: cc[0] || undefined, subject: String(subject || ref).slice(0, 300), text: String(text || '') }); }
  catch (e) { err = e.message; }
  await pool.query('INSERT INTO mgl.booking_message (mgl_ref, carrier_id, channel, to_addr, subject, status, external_id, error, actor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [ref, carrierId || null, 'SERVER', to, subject || null, err ? 'FAILED' : 'SENT', info?.messageId || null, err, req.user]);
  if (err) return res.status(502).json({ error: 'Email not sent: ' + err });
  res.json({ ok: true, messageId: info.messageId, carrier: carrierName || carrierId });
}));

/* carrier booking APIs + INTTRA (server/integrations/carriers.js) */
const CARRIERS = require('./integrations/carriers')(app, { pool, CFG, wrap });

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
  delete s.qb; delete s.ai; delete s.storage;           // connections live in API & Integrations, never in page settings
  await pool.query(`INSERT INTO mgl.app_setting (key, value, updated_by) VALUES ('quotation_ui',$1,$2)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by`, [JSON.stringify(s), req.user]);
  res.json({ ok: true });
}));

/* QuickBooks Online (server/integrations/quickbooks.js) */
const QBO = require('./integrations/quickbooks')(app, { pool, CFG, wrap, tx, audit, EMAIL_RE });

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
  if (!(await EMAIL.configured())) return res.status(501).json({ error: 'The email server is not set up yet — Management: API & Integrations → Email' });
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
  const info = await EMAIL.send({ to, cc: cc.length ? cc : undefined, bcc: (await EMAIL.archiveBcc()) || undefined,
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
    safeQ(`SELECT c.*, to_char(c.departed_at, 'YYYY-MM-DD') AS departed_on, to_char(c.dr_received_at, 'YYYY-MM-DD') AS dr_received_on, to_char(c.dr_delivered_at, 'YYYY-MM-DD') AS dr_delivered_on,
                  to_char(c.aes_deadline_at, 'YYYY-MM-DD"T"HH24:MI') AS aes_deadline, to_char(c.itn_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD"T"HH24:MI') AS itn_on
           FROM mgl.v_mis_job_chain c ORDER BY c.created_at DESC LIMIT 20000`),
    safeQ('SELECT * FROM mgl.v_crm_compliance WHERE days_left <= 90 ORDER BY expires'),
    safeQ('SELECT period, metric, value FROM mgl.mis_target ORDER BY period'),
    safeQ('SELECT * FROM mgl.v_mis_monthly')
  ]);
  const [owners, invoices, people, aes, aesIssues, vehicles] = await Promise.all([
    safeQ('SELECT mgl_ref, owner_name, team_name FROM mgl.v_job_owner'),
    safeQ(`SELECT i.inv_no, i.inv_type, i.status, i.mgl_ref, i.customer, i.inv_date, i.due_date, i.currency, i.subtotal, i.tax, i.total, i.paid, i.balance, i.cost, i.profit, i.bl_no, i.sent_at, i.paid_at, u.name AS owner_name, t.name AS team_name
           FROM mgl.invoice i LEFT JOIN mgl.app_user u ON u.id = i.owner_id LEFT JOIN mgl.team t ON t.id = i.team_id WHERE i.status <> 'Void' ORDER BY i.inv_date DESC NULLS LAST LIMIT 20000`),
    safeQ(`SELECT u.id, u.name, u.role, t.name AS team FROM mgl.app_user u LEFT JOIN mgl.team t ON t.id = u.team_id WHERE u.active AND ${req.auth.role === 'management' ? 'true' : req.auth.role === 'director' ? 'u.team_id = ' + (+req.auth.team_id || 0) : 'u.id = ' + (+req.auth.id)} ORDER BY t.name, u.name`),
    /* AES / ITN: one row per filing, with the controls (second check on the last send, written authorization from the USPPI) */
    safeQ(`SELECT f.id, f.mgl_ref, f.srn, f.status, f.response, f.itn, f.itn_at, f.exemption, f.channel, f.country_dest, f.mot, f.port_export, f.carrier_scac, f.vessel,
                  f.usppi_name, f.consignee_name, f.sent_at, f.created_at, f.lines, f.vehicles, f.value_usd, f.errors, f.warnings,
                  to_char(f.depart_at, 'YYYY-MM-DD') AS depart_on, to_char(f.deadline_at, 'YYYY-MM-DD"T"HH24:MI') AS deadline,
                  to_char(f.itn_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD"T"HH24:MI') AS itn_on,   -- AES deadlines are wall-clock times at the US port (New York time, as in the AES module)
                  CASE WHEN f.itn_at IS NOT NULL AND f.deadline_at IS NOT NULL THEN (f.itn_at AT TIME ZONE 'America/New_York') <= f.deadline_at END AS on_time,
                  round(extract(epoch FROM (f.deadline_at - (f.itn_at AT TIME ZONE 'America/New_York'))) / 3600, 1) AS hours_spare,
                  (f.deadline_at IS NOT NULL AND f.deadline_at < (now() AT TIME ZONE 'America/New_York')) AS past_deadline,
                  (SELECT t.second_check FROM mgl.aes_transmission t WHERE t.filing_id = f.id AND t.action <> 'cancel' ORDER BY t.sent_at DESC, t.id DESC LIMIT 1) AS second_check,
                  (SELECT count(*) FROM mgl.aes_response r WHERE r.filing_id = f.id AND r.kind = 'FATAL')::int AS fatals,
                  (SELECT count(*) FROM mgl.aes_transmission t WHERE t.filing_id = f.id AND t.action = 'replace')::int AS corrections,
                  (SELECT CASE WHEN bool_or(z.expires_on IS NULL OR z.expires_on >= current_date) THEN 'ok' WHEN count(z.id) > 0 THEN 'expired' END
                     FROM mgl.aes_party p JOIN mgl.aes_poa z ON z.revoked_at IS NULL AND ((p.id_no IS NOT NULL AND z.usppi_id = p.id_no) OR lower(z.usppi_name) = lower(p.name))
                     WHERE p.filing_id = f.id AND p.role = 'usppi') AS poa
           FROM mgl.aes_filing f ORDER BY f.created_at DESC LIMIT 20000`),
    /* AES's answers that need work (fatal errors, warnings, verify, compliance alerts) and the corrections sent */
    safeQ(`SELECT f.mgl_ref, f.srn, r.kind, r.for_action, r.code, r.message, r.received_at AS at FROM mgl.aes_response r JOIN mgl.aes_filing f ON f.id = r.filing_id
           WHERE r.kind IN ('FATAL','WARNING','VERIFY','COMPLIANCE')
           UNION ALL
           SELECT f.mgl_ref, f.srn, 'CORRECTION', t.action, NULL, NULL, t.sent_at
           FROM mgl.aes_transmission t JOIN mgl.aes_filing f ON f.id = t.filing_id WHERE t.action = 'replace'
           ORDER BY at DESC LIMIT 20000`),
    /* used vehicles on EEI filings (VIN level) */
    safeQ(`SELECT f.mgl_ref, f.srn, f.status, f.itn, f.country_dest, to_char(f.depart_at, 'YYYY-MM-DD') AS depart_on, f.itn_at, f.created_at, v.vin, v.year, v.make_model, v.value_usd, v.title_state
           FROM mgl.aes_vehicle v JOIN mgl.aes_filing f ON f.id = v.filing_id WHERE f.status <> 'cancelled' ORDER BY f.created_at DESC LIMIT 50000`)
  ]);
  const scope = { role: req.auth.role, name: req.auth.name, team: req.auth.team || null, label: req.auth.role === 'management' ? 'All teams — company-wide' : req.auth.role === 'director' ? `${req.auth.team || 'Your team'} — you and your team members` : 'Your own jobs' };
  res.json({ generated: new Date().toISOString(), scope, quotes, bookings, requests, carriers, receipts, orgs, activities, jobs, compliance, targets, monthly, owners, invoices, people, aes, aes_issues: aesIssues, vehicles });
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
  if (!(await EMAIL.configured())) return res.status(501).json({ error: 'The email server is not set up yet — Management: API & Integrations → Email' });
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
  const info = await EMAIL.send({ to, cc: cc.length ? cc : undefined, subject: String(subject || 'MGL management report').slice(0, 300), text: String(text || ''), attachments: att });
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
  if (!(await EMAIL.configured())) return res.status(501).json({ error: 'The email server is not set up yet — Management: API & Integrations → Email' });
  const { to = [], cc = [], subject, text, kind, attachments = [] } = req.body || {};
  if (!to.length || [...to, ...cc].length > 15 || [...to, ...cc].some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc addresses' });
  const MAGIC = { pdf: '%PDF-', docx: 'PK', xlsx: 'PK' }, CT = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const att = []; let total = 0;
  for (const a of attachments.slice(0, 3)) { const ext = String(a.filename || '').split('.').pop().toLowerCase(), buf = Buffer.from(String(a.base64 || ''), 'base64'); total += buf.length;
    if (!MAGIC[ext] || buf.subarray(0, MAGIC[ext].length).toString() !== MAGIC[ext]) return res.status(400).json({ error: `Attachment ${a.filename} is not a valid ${ext.toUpperCase()}` });
    att.push({ filename: String(a.filename).replace(/[\\/:*?"<>|]/g, '_'), content: buf, contentType: CT[ext] }); }
  if (!att.length || total > 15e6) return res.status(400).json({ error: 'Attach 1–3 files, max 15 MB in total' });
  const info = await EMAIL.send({ to, cc: cc.length ? cc : undefined, bcc: (await EMAIL.archiveBcc()) || undefined, subject: String(subject || 'Bill of lading').slice(0, 300), text: String(text || ''), attachments: att });
  const r = await pool.query('SELECT mgl_ref, hbl_no FROM mgl.bl_file WHERE id=$1', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, kind === 'si' ? 'SI_EMAIL_SENT' : 'HBL_EMAIL_SENT', JSON.stringify({ hbl_no: r.rows[0]?.hbl_no, to, cc, subject, files: att.map(a => a.filename), messageId: info.messageId }), req.user]);
  res.json({ ok: true, messageId: info.messageId });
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
  if (!(await EMAIL.configured())) return res.status(501).json({ error: 'The email server is not set up yet — Management: API & Integrations → Email' });
  const { to = [], cc = [], bcc = [], subject, text, kind, attachments = [] } = req.body || {}, all = [...to, ...cc, ...bcc];
  if (!to.length || all.length > 15 || all.some(e => !EMAIL_RE.test(e))) return res.status(400).json({ error: 'Check the To / Cc / Bcc addresses (max 12 email IDs + accounts copy)' });
  const OK = { pdf: ['%PDF-', 'application/pdf'], docx: ['PK', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], xlsx: ['PK', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], png: ['\x89PNG', 'image/png'], jpg: ['\xff\xd8', 'image/jpeg'], jpeg: ['\xff\xd8', 'image/jpeg'] };
  const att = []; let total = 0;
  for (const a of attachments.slice(0, 6)) { const ext = String(a.filename || '').split('.').pop().toLowerCase(), buf = Buffer.from(String(a.base64 || ''), 'base64'); total += buf.length;
    if (!OK[ext] || buf.subarray(0, OK[ext][0].length).toString('latin1') !== OK[ext][0]) return res.status(400).json({ error: `Attachment ${a.filename} must be a valid PDF, Word, Excel, PNG or JPG file` });
    att.push({ filename: String(a.filename).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120), content: buf, contentType: OK[ext][1] }); }
  if (!att.length || total > 20e6) return res.status(400).json({ error: 'Attach 1–6 files, max 20 MB in total' });
  const info = await EMAIL.send({ to, cc: cc.length ? cc : undefined, bcc: [...bcc, ...[await EMAIL.archiveBcc()].filter(Boolean)].join(', ') || undefined, subject: String(subject || 'Invoice').slice(0, 300), text: String(text || ''), attachments: att });
  const r = await pool.query('SELECT mgl_ref, inv_no FROM mgl.invoice WHERE id=$1', [req.params.id]);
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [r.rows[0]?.mgl_ref || null, kind === 'reminder' ? 'INVOICE_REMINDER_SENT' : 'INVOICE_EMAIL_SENT', JSON.stringify({ inv_no: r.rows[0]?.inv_no, to, cc, bcc: bcc.length, subject, files: att.map(a => a.filename), messageId: info.messageId }), req.user]);
  if (r.rowCount) await pool.query('INSERT INTO mgl.invoice_event (invoice_id, status, note, actor) VALUES ($1,$2,$3,$4)', [req.params.id, kind === 'reminder' ? 'Reminder' : 'Emailed', `To ${[...to, ...cc].join(', ')}`, req.user]);
  res.json({ ok: true, messageId: info.messageId });
}));

/* AI assistant (server/integrations/ai.js) */
const AI = require('./integrations/ai')(app, { CFG, wrap });
/* Shipment Tracking: milestones from MGL records, staff and carrier track & trace APIs; customer emails (server/tracking.js) */
const TRACK = require('./tracking')(app, { pool, wrap, tx, CFG, EMAIL, hit: require('./auth').hit });
/* AES / ITN: EEI filings from Booking, Dock Receipt, B/L and CRM; ITN back to the dock receipt and House B/L (server/aes.js) */
const AES = require('./aes')(app, { pool, wrap, tx, CFG, EMAIL, hit: require('./auth').hit });
/* API & Integrations module: settings, tests, QuickBooks connection (server/integrations/admin.js) */
require('./integrations/admin')(app, { pool, CFG, EMAIL, QBO, AI, CARRIERS, TRACK, AES, wrap, AUTH, hit: require('./auth').hit });
/* Rate Search & History: shared contract / spot rate library (server/rates.js) */
require('./rates')(app, { pool, wrap, tx });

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
  /* go-live: real teams and logins replace the demo company, once (server/golive.js); a failure leaves everything as it was */
  const golive = require('./golive');
  const live = await golive.run(pool).catch(e => { console.error('Go-live:', e.message); return null; });
  if (live) console.log('Go-live done:', JSON.stringify({ backup: live.backup, deleted: live.deleted, users_off: live.users_off.length, teams_off: live.teams_off, created: live.created.length, updated: live.updated.length }));
  const fp = await golive.firstPassword(pool).catch(e => { console.error('First password:', e.message); return null; });
  if (fp) console.log(`First password set for ${fp.accounts.length} account(s) that had not signed in yet — each must choose their own at first sign-in`);
  const rm = await golive.removeDemo(pool).catch(e => { console.error('Removing demo accounts:', e.message); return null; });
  if (rm) console.log(`Demo accounts removed: ${rm.users_removed.length} user(s), teams ${rm.teams_removed.join(', ') || 'none'}${rm.teams_kept.length ? ' (kept, still in use: ' + rm.teams_kept.join(', ') + ')' : ''}${rm.moved_to ? ' — their records moved to ' + rm.moved_to : ''}${rm.setup_waiting ? ' — the setup account stays until a Management account has signed in with its own password' : ''}`);
  const demo = process.env.DEMO_SEED === '1' && !(await golive.done(pool).catch(() => true));   // after go-live demo data is never created again
  if (demo) await require('./demo-seed').seed(app, pool).catch(e => console.error('Demo data:', e.message));
  if (demo) await require('./demo-seed').seedBulk(app, pool).catch(e => console.error('Demo data (bulk):', e.message));
  if (demo) await require('./demo-seed').seedCrm(app, pool).catch(e => console.error('Demo data (CRM):', e.message));
  if (demo) await require('./demo-seed').seedTruckImport(app, pool).catch(e => console.error('Demo data (trucking / import):', e.message));
  if (demo) await require('./demo-seed').seedCarrierOptions(app, pool).catch(e => console.error('Demo data (carrier options):', e.message));
})().catch(e => { READY = null; throw e; }));
module.exports = app;
if (require.main === module) app.ready().then(() => { app.listen(PORT, () => console.log(`MGL Operations on http://localhost:${PORT}  (sign in at /login.html · portal / · Quotation /quotation.html , Booking at /booking.html , CRM at /crm.html , Dock Receipt at /doc-receipt.html , Dashboard at /dashboard.html , Documentation at /documentation.html , Invoice at /invoice.html , API at /api)`)); }).catch(e => { console.error(e.message); process.exit(1); });
