/* =====================================================================
 * AES provider API — sends EEI filings and reads AES's answers (ITN, warnings, fatal errors)
 * ---------------------------------------------------------------------
 * MGL files EEI one of two ways (API & Integrations → AES / ITN):
 *   ace · keyed into ACE AESDirect by staff (no API): the module records what was keyed and AES's answer
 *   api · through an AES filing provider (a CBP-certified AES software company): the filing is POSTed as
 *         "mgl-eei/1" JSON; the answer comes back in the same call, by a signed call-back to
 *         /api/aes/callback, or by asking the provider's status address (every few minutes while waiting).
 * The contract (fields, answers, call-back signature) is in server/AES-PROVIDER-API.md.
 * Outbound calls: https only, public addresses only (no localhost / private networks / cloud metadata),
 * no redirects followed, 30-second timeout. The key never leaves the server.
 * ===================================================================== */
'use strict';
const crypto = require('crypto');

const KIND = { accepted: 'ACCEPTED', accept: 'ACCEPTED', ok: 'ACCEPTED', success: 'ACCEPTED', approved: 'ACCEPTED', warning: 'WARNING', accepted_with_warning: 'WARNING',
  verify: 'VERIFY', compliance: 'COMPLIANCE', compliance_alert: 'COMPLIANCE', informational: 'INFORMATIONAL', info: 'INFORMATIONAL', rejected: 'FATAL', fatal: 'FATAL',
  error: 'FATAL', failed: 'FATAL', reject: 'FATAL' };
const PENDING = ['pending', 'queued', 'submitted', 'received', 'processing', 'in_progress', 'sent', 'transmitted', 'awaiting_response'];
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const refused = m => Object.assign(new Error(m), { refused: true });

/* any provider's answer → { kind, pending, itn, code, message, ref, srn, ext_id, action } */
function answer(j) {
  const s = j && typeof j === 'object' && !Array.isArray(j) ? (j.data && typeof j.data === 'object' && !Array.isArray(j.data) ? { ...j, ...j.data } : j) : {};
  const st = String(s.status ?? s.response ?? s.result ?? s.response_type ?? s.state ?? '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  const itn = String(s.itn ?? s.ITN ?? s.internal_transaction_number ?? '').toUpperCase().replace(/\s/g, '');
  const list = Array.isArray(s.messages) ? s.messages : Array.isArray(s.errors) ? s.errors : [];
  const msgs = list.slice(0, 20).map(m => typeof m === 'string' ? m : m && typeof m === 'object' ? [m.code, m.severity && `(${m.severity})`, m.text || m.message || m.description].filter(Boolean).join(' ') : '').filter(Boolean);
  const message = clean([typeof s.message === 'string' ? s.message : '', ...msgs].filter(Boolean).join(' · '), 1000);
  let kind = KIND[st] || null;
  if (!kind && /^X\d{14}$/.test(itn) && !PENDING.includes(st)) kind = 'ACCEPTED';
  const act = String(s.action || '').toLowerCase();
  return { kind, pending: !kind, itn: /^X\d{14}$/.test(itn) ? itn : null, code: clean(s.code ?? (list[0] && list[0].code) ?? '', 20) || null, message,
    ref: clean(s.id ?? s.filing_id ?? s.provider_ref ?? s.reference ?? s.transaction_id ?? '', 80) || null, srn: /^[A-Za-z0-9]{1,17}$/.test(String(s.srn || '')) ? String(s.srn).toUpperCase() : null,
    ext_id: clean(s.event_id ?? s.message_id ?? s.notification_id ?? '', 120) || null, action: ['add', 'replace', 'cancel'].includes(act) ? act : null };
}

module.exports = function aesProvider(CFG, { notPublic }) {
  const g = k => CFG.get('aes.' + k);
  async function conf() {
    return { channel: (await g('channel')) === 'api' ? 'api' : 'ace', env: (await g('env')) === 'production' ? 'production' : 'test', url: await g('url'), status_url: await g('status_url'),
      auth: (await g('auth')) || 'bearer', header: await g('header'), key: await g('key'), secret: await g('webhook_secret') };
  }
  /* local mock providers for testing only: AES_ALLOW_LOCAL=1 outside production */
  const localOk = u => process.env.AES_ALLOW_LOCAL === '1' && process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u);
  function safeUrl(u) {
    if (localOk(u)) return;
    if (!/^https:\/\/[^\s<>"'`]+$/i.test(u || '')) throw refused('The AES provider address must start with https://');
    if (notPublic(u)) throw refused('The AES provider address must be a public internet address');
  }
  function headers(c) {
    const h = { Accept: 'application/json' };
    if (c.auth === 'header') { if (c.key) h[c.header || 'X-Api-Key'] = c.key; }
    else if (c.auth !== 'none' && c.key) h.Authorization = 'Bearer ' + c.key;
    return h;
  }
  async function call(method, u, c, body) {
    safeUrl(u);
    let r;
    try {
      r = await fetch(u, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { ...headers(c), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw refused('Could not reach the AES provider: ' + (e.name === 'TimeoutError' ? 'no answer within 30 seconds' : e.cause?.code || e.cause?.message || e.message)); }
    const text = await r.text().catch(() => '');
    let j = {}; try { j = text ? JSON.parse(text) : {}; } catch (e) { j = {}; }
    return { http: r.status, ok: r.status >= 200 && r.status < 300, json: j };
  }
  const why = (res, a) => res.http === 401 || res.http === 403 ? `The AES provider refused MGL's key (HTTP ${res.http})`
    : res.http >= 300 && res.http < 400 ? `The AES provider answered with a redirect (HTTP ${res.http}) — check the address`
    : `The AES provider answered HTTP ${res.http}${a.message ? ': ' + a.message : ''}`;

  /* send one filing (add / replace / cancel) */
  async function send(body) {
    const c = await conf();
    if (c.channel !== 'api' || !c.url) throw refused('The AES provider API is not set up — API & Integrations → AES / ITN');
    const res = await call('POST', c.url, c, body), a = answer(res.json);
    if (!res.ok && !(res.http === 422 || res.http === 400) ) { CFG.status('aes', false, why(res, a)); return { ok: false, http: res.http, error: why(res, a), answer: a }; }
    if (!res.ok) { a.kind = a.kind || 'FATAL'; a.pending = false; a.message = a.message || `The provider refused the filing (HTTP ${res.http})`; }   // 400 / 422: the filing itself was refused
    CFG.status('aes', true, 'Filing delivered to the AES provider');
    return { ok: true, http: res.http, answer: a };
  }
  /* ask for the answer of a filing sent earlier ({id} in the status address = the provider's filing id) */
  async function status(providerRef) {
    const c = await conf(); if (c.channel !== 'api' || !providerRef) return null;
    const base = c.status_url || c.url; if (!base) return null;
    const u = base.includes('{id}') ? base.replace('{id}', encodeURIComponent(providerRef)) : base.replace(/\/+$/, '') + '/' + encodeURIComponent(providerRef);
    const res = await call('GET', u, c);
    if (!res.ok) return { ok: false, http: res.http, error: why(res, answer(res.json)) };
    return { ok: true, http: res.http, answer: answer(res.json) };
  }
  /* API & Integrations → Test: reachable, and is the key accepted? (no filing is sent) */
  async function test() {
    const c = await conf();
    if (c.channel !== 'api') return { ok: true, message: 'Filings are keyed into ACE AESDirect by staff — no provider API to test' };
    if (!c.url) return { ok: false, message: 'No filing API address set' };
    try {
      const res = await call('GET', c.status_url ? (c.status_url.includes('{id}') ? c.status_url.replace('{id}', 'connection-test') : c.status_url) : c.url, c);
      const out = res.http === 401 || res.http === 403 ? { ok: false, message: `Reached the provider, but it refused the key (HTTP ${res.http})` }
        : res.http >= 500 ? { ok: false, message: `The provider's server answered with an error (HTTP ${res.http})` }
        : res.http >= 300 && res.http < 400 ? { ok: false, message: `The address redirects (HTTP ${res.http}) — enter the final address` }
        : { ok: true, message: `Reached the provider (HTTP ${res.http}) — ${c.env === 'production' ? 'PRODUCTION' : 'test'} environment${c.secret ? ', call-backs signed' : ', no call-back secret (answers are polled)'}` };
      CFG.status('aes', out.ok, out.message); return out;
    } catch (e) { const m = e.message; CFG.status('aes', false, m); return { ok: false, message: m }; }
  }
  /* call-back signature: X-MGL-Signature: sha256=<hex HMAC-SHA256(secret, "<X-MGL-Timestamp>.<raw body>")>, timestamp within 5 minutes */
  function verify(raw, ts, sig, secret) {
    if (!secret || !raw || !/^\d{9,12}$/.test(String(ts || '')) || Math.abs(Date.now() / 1000 - +ts) > 300) return false;
    const want = 'sha256=' + crypto.createHmac('sha256', secret).update(String(ts) + '.').update(raw).digest('hex'), got = String(sig || '');
    return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
  }
  return { conf, send, status, test, verify, answer };
};
module.exports.answer = answer;
