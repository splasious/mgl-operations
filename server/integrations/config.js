/* =====================================================================
 * API & Integrations — one place for every outside connection
 * ---------------------------------------------------------------------
 * Email (SMTP), QuickBooks Online, AI assistant, INTTRA, carrier booking / tracking APIs and the AES provider API.
 * - A value saved in the API & Integrations module is stored in mgl.integration_config.
 *   Keys / passwords / tokens are encrypted there with AES-256-GCM under MGL_SECRET_KEY,
 *   which lives only in the server's .env — never in the database, never in a browser.
 * - Anything not saved in the module falls back to the server's .env (SMTP_HOST, QBO_CLIENT_ID …),
 *   so the developer can keep working with the .env file only.
 * - Secrets are write-only: the module shows "set · ends …4f2a", never the value.
 * ===================================================================== */
'use strict';
const crypto = require('crypto');

const opt = (v, l) => [v, l];
/* every field the module edits; env = the .env name used when nothing is saved in the module */
const SECTIONS = {
  email: { title: 'Email (SMTP)', fields: [
    { k: 'smtp.host', env: 'SMTP_HOST', label: 'SMTP server', ph: 'smtp.office365.com', host: true },
    { k: 'smtp.port', env: 'SMTP_PORT', label: 'Port', ph: '587', type: 'number', def: '587' },
    { k: 'smtp.secure', env: 'SMTP_SECURE', label: 'Encryption', def: 'false', options: [opt('false', 'STARTTLS — port 587 (Microsoft 365, Google)'), opt('true', 'SSL/TLS — port 465')] },
    { k: 'smtp.user', env: 'SMTP_USER', label: 'Mailbox (sign-in user)', ph: 'quotes@miamigloballines.com' },
    { k: 'smtp.pass', env: 'SMTP_PASS', label: 'Mailbox password / app password', secret: true },
    { k: 'smtp.from', env: 'SMTP_FROM', label: 'Send as', ph: 'Miami Global Lines <quotes@miamigloballines.com>' },
    { k: 'smtp.bcc', env: 'SMTP_BCC', label: 'Archive copy of every quotation / booking (BCC)', ph: 'archive@miamigloballines.com', email: true }] },
  quickbooks: { title: 'QuickBooks Online', fields: [
    { k: 'qbo.env', env: 'QBO_ENV', label: 'QuickBooks company', def: 'sandbox', options: [opt('sandbox', 'Sandbox (test company)'), opt('production', 'Production (live books)')] },
    { k: 'qbo.client_id', env: 'QBO_CLIENT_ID', label: 'Client ID', ph: 'From developer.intuit.com → your app → Keys' },
    { k: 'qbo.client_secret', env: 'QBO_CLIENT_SECRET', label: 'Client secret', secret: true },
    { k: 'qbo.redirect_uri', env: 'QBO_REDIRECT_URI', label: 'Redirect URI (also enter it in the Intuit app)', url: true, localOk: true, ph: 'https://<this server>/api/qbo/callback' },
    { k: 'qbo.home_currency', env: 'QBO_HOME_CURRENCY', label: 'Home currency', ph: 'USD', def: 'USD' },
    { k: 'qbo.default_item', env: 'QBO_DEFAULT_ITEM', label: 'Default QuickBooks item (charges without a mapping)', ph: 'Freight Services' },
    { k: 'qbo.post_as', label: 'Invoice lines posted to QuickBooks', def: 'breakup', options: [opt('breakup', 'Full breakup (recommended)'), opt('customer', 'Same as the customer sees it')] },
    { k: 'qbo.item_map', label: 'Charge code → QuickBooks item', json: true }] },
  ai: { title: 'AI assistant', fields: [
    { k: 'ai.key', env: 'ANTHROPIC_API_KEY', label: 'Anthropic API key', secret: true },
    { k: 'ai.model', env: 'AI_MODEL', label: 'Model', ph: 'claude-opus-5-5', def: 'claude-opus-5-5' }] },
  inttra: { title: 'INTTRA (e2open)', fields: [
    { k: 'inttra.url', env: 'INTTRA_API_URL', label: 'Shipping-instruction API address', url: true, ph: 'https://…' },
    { k: 'inttra.token', env: 'INTTRA_API_TOKEN', label: 'API token', secret: true },
    { k: 'inttra.company_id', env: 'INTTRA_COMPANY_ID', label: 'INTTRA company ID' }] },
  /* AES / ITN module: EEI filings keyed into ACE AESDirect by staff, or sent through an AES filing provider's API
     (contract: server/AES-PROVIDER-API.md); answers by the same call, a signed call-back or the status address */
  aes: { title: 'AES / ITN (export filing)', fields: [
    { k: 'aes.channel', env: 'AES_CHANNEL', label: 'How EEI filings are sent', def: 'ace', options: [opt('ace', 'Keyed into ACE AESDirect by staff (no API)'), opt('api', 'Through an AES filing provider API')] },
    { k: 'aes.env', env: 'AES_ENV', label: 'AES environment', def: 'test', options: [opt('test', 'Test / certification — nothing reaches CBP'), opt('production', 'Production — real filings to CBP')] },
    { k: 'aes.url', env: 'AES_API_URL', label: 'Filing API address', url: true, ph: 'https://…/eei/filings' },
    { k: 'aes.status_url', env: 'AES_STATUS_URL', label: 'Status address (optional — {id} = the provider\'s filing id)', url: true, ph: 'https://…/eei/filings/{id}' },
    { k: 'aes.auth', env: 'AES_API_AUTH', label: 'How the key is sent', def: 'bearer', options: [opt('bearer', 'Authorization: Bearer <key>'), opt('header', 'Key in its own header (e.g. X-Api-Key)'), opt('none', 'No key needed')] },
    { k: 'aes.header', env: 'AES_API_HEADER', label: 'Header name for the key', ph: 'X-Api-Key', hname: true },
    { k: 'aes.key', env: 'AES_API_KEY', label: 'API key / token', secret: true },
    { k: 'aes.webhook_secret', env: 'AES_WEBHOOK_SECRET', label: 'Call-back signing secret (same value at the provider)', secret: true, minLen: 32 }] }
};
/* carrier APIs, per carrier id (e.g. carrier.maersk.url):
   - booking (DCSA Booking 2.0): one address + token
   - track & trace (DCSA Track & Trace events), used by Shipment Tracking: an events address and the key the carrier gave MGL,
     sent the way that carrier wants it — Authorization: Bearer, a named header (Maersk Consumer-Key, CMA CGM KeyId,
     Hapag-Lloyd X-IBM-Client-Id + X-IBM-Client-Secret …) or an OAuth 2.0 client-credentials token */
const carrierKey = id => String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 40);
const TRACK_AUTH = [opt('bearer', 'Authorization: Bearer <key>'), opt('header', 'Key in its own header (e.g. Consumer-Key, KeyId)'), opt('oauth', 'OAuth 2.0 client credentials (token address + client ID + secret)'), opt('none', 'No key needed')];
const carrierFields = id => { const c = carrierKey(id), E = c.toUpperCase(); return [
  { k: `carrier.${c}.url`, env: `CARRIER_API_${E}_URL`, label: 'Booking API address (DCSA Booking 2.0)', url: true, ph: 'https://…/v2/bookings' },
  { k: `carrier.${c}.token`, env: `CARRIER_API_${E}_TOKEN`, label: 'API token', secret: true },
  { k: `carrier.${c}.track_url`, env: `CARRIER_TRACK_${E}_URL`, label: 'Track & Trace events address (DCSA)', url: true, ph: 'https://…/v2/events' },
  { k: `carrier.${c}.track_auth`, env: `CARRIER_TRACK_${E}_AUTH`, label: 'How the key is sent', def: 'bearer', options: TRACK_AUTH },
  { k: `carrier.${c}.track_header`, env: `CARRIER_TRACK_${E}_HEADER`, label: 'Header name for the key', ph: 'Consumer-Key', hname: true },
  { k: `carrier.${c}.track_key`, env: `CARRIER_TRACK_${E}_KEY`, label: 'Key / token / client secret', secret: true },
  { k: `carrier.${c}.track_header2`, env: `CARRIER_TRACK_${E}_HEADER2`, label: 'Second header name (optional)', ph: 'X-IBM-Client-Secret', hname: true },
  { k: `carrier.${c}.track_key2`, env: `CARRIER_TRACK_${E}_KEY2`, label: 'Second header value', secret: true },
  { k: `carrier.${c}.track_token_url`, env: `CARRIER_TRACK_${E}_TOKEN_URL`, label: 'OAuth token address', url: true, ph: 'https://…/oauth2/token' },
  { k: `carrier.${c}.track_client_id`, env: `CARRIER_TRACK_${E}_CLIENT_ID`, label: 'OAuth client ID' }]; };
const CARRIER_KEY_RE = /^carrier\.([a-z0-9_]{1,40})\.(url|token|track_url|track_auth|track_header|track_key|track_header2|track_key2|track_token_url|track_client_id)$/;
/* stored by the server itself (not typed in the module) */
const INTERNAL = { 'qbo.refresh_token': { secret: true } };

function fieldDef(key) {
  for (const s of Object.values(SECTIONS)) { const f = s.fields.find(x => x.k === key); if (f) return f; }
  const m = CARRIER_KEY_RE.exec(key); if (m) return carrierFields(m[1]).find(f => f.k === key);
  return INTERNAL[key] ? { k: key, ...INTERNAL[key] } : null;
}

/* ---------- encryption: AES-256-GCM, key derived from MGL_SECRET_KEY, the field name bound as AAD ---------- */
function masterKey() {
  const m = process.env.MGL_SECRET_KEY || ''; if (m.length < 32) return null;
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(m), Buffer.from('mgl-operations'), Buffer.from('integration-config v1'), 32));
}
function encrypt(name, plain) {
  const key = masterKey(); if (!key) { const e = new Error('Set MGL_SECRET_KEY (32+ random characters) in the server .env before saving keys here — e.g. run: openssl rand -hex 32'); e.status = 400; throw e; }
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(name));
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
function decrypt(name, stored) {
  const key = masterKey(), [v, iv, tag, ct] = String(stored || '').split('.');
  if (!key || v !== 'v1' || !ct) return null;
  try { const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url')); d.setAAD(Buffer.from(name)); d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8'); } catch (e) { return null; }
}
const hintOf = v => { v = String(v || ''); return v.length >= 12 ? '…' + v.slice(-4) : ''; };

/* ---------- validation of what the module saves ---------- */
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
function clean(f, raw) {
  if (raw == null || raw === '') return '';
  if (f.json) {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw; if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad('Mapping must be a list of charge code → item');
    const out = {}; for (const [k, v] of Object.entries(o).slice(0, 300)) { const kk = String(k).trim().toUpperCase().slice(0, 20), vv = String(v ?? '').trim().slice(0, 100); if (!/^[A-Z0-9_-]{1,20}$/.test(kk)) throw bad(`Charge code "${kk}" — letters, digits, - and _ only`); if (vv) { if (/[<>"`]/.test(vv)) throw bad(`QuickBooks item for ${kk} may not contain < > " \``); out[kk] = vv; } }
    return JSON.stringify(out);
  }
  const v = String(raw).trim();
  if (v.length > (f.secret ? 4000 : 500)) throw bad(`${f.label} is too long`);
  if (!f.secret && /[\r\n<>"`]/.test(v) && !f.k.endsWith('.from')) throw bad(`${f.label} may not contain line breaks or < > " \``);
  if (f.k.endsWith('.from') && /[\r\n]/.test(v)) throw bad(`${f.label} may not contain line breaks`);
  if (f.url && !/^https:\/\/[^\s<>"'`]+$/i.test(v) && !(f.localOk && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/[^\s<>"'`]*$/i.test(v))) throw bad(`${f.label} must start with https://`);
  if (f.url && !f.localOk && v && notPublic(v)) throw bad(`${f.label} must be a public internet address — not localhost, a private network or a cloud metadata address`);
  if (f.email && !EMAIL_RE.test(v)) throw bad(`${f.label} must be one email address`);
  if (f.minLen && v.length < f.minLen) throw bad(`${f.label} must be at least ${f.minLen} characters — use Generate`);
  if (f.type === 'number' && !/^\d{1,5}$/.test(v)) throw bad(`${f.label} must be a number`);
  if (f.host && !/^[A-Za-z0-9.-]{1,253}$/.test(v)) throw bad(`${f.label} must be a host name, e.g. smtp.office365.com`);
  if (f.hname && (!/^[A-Za-z][A-Za-z0-9-]{0,59}$/.test(v) || /^(host|cookie|content-length|content-type|accept|connection|transfer-encoding)$/i.test(v))) throw bad(`${f.label} must be a header name such as Consumer-Key`);
  if (f.options && !f.options.some(o => o[0] === v)) throw bad(`Choose a value for ${f.label}`);
  return v;
}
const bad = m => { const e = new Error(m); e.status = 400; return e; };
/* the server calls these addresses itself, so they may not point inside a network (SSRF): localhost, private and
 * link-local ranges (169.254.x.x is the cloud metadata service), carrier-grade NAT, IPv6 local, single-label and internal names.
 * The URL parser normalises 2130706433 / 0x7f.1 / 017.0.0.1 style hosts to dotted IPv4 first. (The QuickBooks redirect
 * address is only sent to the browser, so it keeps its http://localhost exception for local testing.) */
function notPublic(u) {
  let h; try { h = new URL(u).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, ''); } catch (e) { return true; }
  if (!h || h === 'localhost' || /\.(localhost|local|internal|intranet|lan|corp|home\.arpa)$/.test(h)) return true;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (v4) { const a = +v4[1], b = +v4[2];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)); }
  if (h.includes(':')) return h === '::' || h === '::1' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h) || /^::ffff:/.test(h) || /^64:ff9b:/.test(h);
  return !h.includes('.');   // single-label names resolve inside the local network
}

/* ---------- store with a short cache (several server instances: changes reach the others within 30 s) ---------- */
module.exports = function config(pool) {
  let rows = null, at = 0;
  const lastStatus = {};
  async function load() {
    if (rows && Date.now() - at < 30000) return rows;
    const r = await pool.sys('SELECT key, value, secret, hint, updated_by, updated_at FROM mgl.integration_config').catch(() => ({ rows: [] }));
    rows = Object.fromEntries(r.rows.map(x => [x.key, x])); at = Date.now(); return rows;
  }
  const invalidate = () => { rows = null; };
  /* the value in use: saved in the module first, else the server .env */
  async function get(key) {
    const f = fieldDef(key), row = (await load())[key];
    if (row && row.value != null) return row.secret ? decrypt(key, row.value) : row.value;
    return f && f.env ? (process.env[f.env] ?? null) : null;
  }
  async function getJson(key) { try { return JSON.parse((await get(key)) || '{}') || {}; } catch (e) { return {}; } }
  /* what the module shows for one field — never a secret's value */
  async function describe(f) {
    const row = (await load())[f.k], envVal = f.env ? process.env[f.env] : undefined;
    const here = !!(row && row.value != null), unreadable = here && row.secret && decrypt(f.k, row.value) == null;
    const out = { k: f.k, label: f.label, ph: f.ph || '', secret: !!f.secret, url: !!f.url, type: f.type || (f.json ? 'map' : f.options ? 'select' : 'text'), options: f.options || null,
      source: here ? 'module' : (envVal != null && envVal !== '') ? 'env' : 'none', env: f.env || null, def: f.def || null, updated_by: here ? row.updated_by : null, updated_at: here ? row.updated_at : null, unreadable };
    if (f.secret) out.hint = here ? (row.hint || '') : hintOf(envVal);
    else out.value = here ? row.value : (envVal ?? '');
    if (f.json) { try { out.value = JSON.parse(out.value || '{}'); } catch (e) { out.value = {}; } }
    return out;
  }
  /* save one field; '' removes it from the module (the .env value, if any, applies again) */
  async function set(key, raw, user) {
    const f = fieldDef(key); if (!f || INTERNAL[key]) throw bad('Unknown setting ' + key);
    const v = clean(f, raw);
    if (v === '') await pool.sys('DELETE FROM mgl.integration_config WHERE key = $1', [key]);
    else await pool.sys(`INSERT INTO mgl.integration_config (key, value, secret, hint, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, secret = EXCLUDED.secret, hint = EXCLUDED.hint, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [key, f.secret ? encrypt(key, v) : v, !!f.secret, f.secret ? hintOf(v) : null, user]);
    invalidate();
  }
  /* values the server stores itself (QuickBooks refresh token) */
  async function setInternal(key, v) {
    await pool.sys(`INSERT INTO mgl.integration_config (key, value, secret, hint, updated_by, updated_at) VALUES ($1,$2,true,NULL,'server', now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, encrypt(key, v)]); invalidate();
  }
  async function remove(key) { await pool.sys('DELETE FROM mgl.integration_config WHERE key = $1', [key]); invalidate(); }
  /* last result of a test or a real call, shown on the module's overview */
  async function status(section, ok, message) {
    const k = section + ':' + ok + ':' + message, prev = lastStatus[section];
    if (prev && prev.k === k && Date.now() - prev.at < 300000) return;   // same result within 5 min: no extra write
    lastStatus[section] = { k, at: Date.now() };
    await pool.sys(`INSERT INTO mgl.integration_status (section, ok, message, at) VALUES ($1,$2,$3, now()) ON CONFLICT (section) DO UPDATE SET ok = EXCLUDED.ok, message = EXCLUDED.message, at = now()`,
      [section, !!ok, String(message || '').slice(0, 300)]).catch(e => console.error('integration status:', e.message));
  }
  async function statuses() { return Object.fromEntries((await pool.sys('SELECT section, ok, message, at FROM mgl.integration_status')).rows.map(r => [r.section, r])); }
  /* carriers that have an API set up (in the module or the .env) */
  async function carrierIds() {
    const ids = new Set(Object.keys(await load()).map(k => CARRIER_KEY_RE.exec(k)?.[1]).filter(Boolean));
    for (const e of Object.keys(process.env)) { const m = /^CARRIER_(?:API|TRACK)_([A-Z0-9_]+?)_(URL|TOKEN|AUTH|HEADER2?|KEY2?|TOKEN_URL|CLIENT_ID)$/.exec(e); if (m) ids.add(m[1].toLowerCase()); }
    return [...ids].sort();
  }
  /* validate without saving (so a form is saved completely or not at all) */
  const check = (key, raw) => { const f = fieldDef(key); if (!f || INTERNAL[key]) throw bad('Unknown setting ' + key); const v = clean(f, raw); if (f.secret && v !== '' && !masterKey()) encrypt(key, v); return v; };
  return { SECTIONS, carrierKey, carrierFields, fieldDef, get, getJson, describe, check, set, setInternal, remove, status, statuses, carrierIds, invalidate, canEncrypt: () => !!masterKey() };
};
module.exports.SECTIONS = SECTIONS;
module.exports.carrierKey = carrierKey;
module.exports.notPublic = notPublic;
