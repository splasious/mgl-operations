/* QuickBooks Online — OAuth connect + Estimate / Invoice / Credit memo.
 * App keys (Client ID / secret / Redirect URI) come from API & Integrations (or QBO_* in the .env).
 * "Connect" in API & Integrations stores the refresh token (encrypted when MGL_SECRET_KEY is set) and the company id.
 * QBO_REALM_ID / QBO_REFRESH_TOKEN env values still work as a fallback. Intuit rotates refresh tokens; the newest is always kept. */
'use strict';
const crypto = require('crypto');
module.exports = function quickbooks(app, { pool, CFG, wrap, tx, audit, EMAIL_RE }) {
const QBO_TOKEN_URL = () => process.env.QBO_TOKEN_URL || 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const QBO_BASE = async () => process.env.QBO_API_BASE || ((await CFG.get('qbo.env')) === 'production' ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com');
const qboBasic = async () => 'Basic ' + Buffer.from(`${await CFG.get('qbo.client_id')}:${await CFG.get('qbo.client_secret')}`).toString('base64');
/* the refresh token: encrypted in integration_config when MGL_SECRET_KEY is set, else (as before) in app_setting */
async function refreshToken() { return (await CFG.get('qbo.refresh_token')) || (await getSetting('qbo_refresh_token'))?.token || process.env.QBO_REFRESH_TOKEN; }
async function saveRefreshToken(tok) { if (CFG.canEncrypt()) { await CFG.setInternal('qbo.refresh_token', tok); await pool.sys("DELETE FROM mgl.app_setting WHERE key = 'qbo_refresh_token'"); } else await setSetting('qbo_refresh_token', { token: tok }); }
const setSetting = (k, v) => pool.sys(`INSERT INTO mgl.app_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [k, JSON.stringify(v)]);
const getSetting = async k => (await pool.sys('SELECT value FROM mgl.app_setting WHERE key=$1', [k])).rows[0]?.value;
let QBO_REALM = null, QBO_ACCESS = null;
async function qboToken() {
  if (QBO_ACCESS && QBO_ACCESS.exp > Date.now() + 60000) return QBO_ACCESS.token;
  const refresh = await refreshToken();
  QBO_REALM = (await getSetting('qbo_realm'))?.id || process.env.QBO_REALM_ID || null;
  if (!(await CFG.get('qbo.client_id')) || !refresh || !QBO_REALM) { const e = new Error('QuickBooks is not connected yet — Management: API & Integrations → QuickBooks → Connect'); e.status = 501; throw e; }
  const r = await fetch(QBO_TOKEN_URL(), { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: await qboBasic(), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('QuickBooks sign-in expired — reconnect in API & Integrations (' + (j.error || r.status) + ')'); e.status = 502; CFG.status('quickbooks', false, e.message); throw e; }
  if (j.refresh_token && j.refresh_token !== refresh) await saveRefreshToken(j.refresh_token);
  QBO_ACCESS = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return j.access_token;
}
async function qbo(token, method, p, body, opt = {}) {
  const r = await fetch(`${await QBO_BASE()}/v3/company/${QBO_REALM}/${p}${p.includes('?') ? '&' : '?'}minorversion=75`, {
    method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': opt.octet ? 'application/octet-stream' : 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('QuickBooks: ' + (j.Fault?.Error?.[0]?.Detail || j.Fault?.Error?.[0]?.Message || r.status)); e.status = r.status === 401 ? 502 : 502; if (r.status === 401) QBO_ACCESS = null; CFG.status('quickbooks', false, e.message); throw e; }
  CFG.status('quickbooks', true, 'Working');
  return j;
}
const qq = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function qboFind(token, entity, field, name) { const j = await qbo(token, 'GET', `query?query=${encodeURIComponent(`select * from ${entity} where ${field} = '${qq(name)}'`)}`); return j.QueryResponse?.[entity]?.[0] || null; }
async function qboRef(token, entity, field, name, cache, fallback) {
  const k = entity + ':' + name; if (cache[k]) return cache[k];
  let x = await qboFind(token, entity, field, name);
  if (!x && fallback && fallback !== name) { x = await qboFind(token, entity, field, fallback); }
  if (!x) { const e = new Error(`QuickBooks ${entity} "${name}" not found — create it in QuickBooks or map it in API & Integrations → QuickBooks`); e.status = 422; throw e; }
  return (cache[k] = x.Id);
}
async function qboCustomer(token, cust, cache) {
  const name = String(cust?.name || '').trim().slice(0, 100); if (!name) { const e = new Error('Bill-to company is missing'); e.status = 400; throw e; }
  const found = await qboFind(token, 'Customer', 'DisplayName', name); if (found) return { id: found.Id, created: false };
  const lines = String(cust.address || '').split('\n').map(s => s.trim()).filter(Boolean);
  const body = { DisplayName: name, CompanyName: name, ...(cust.email ? { PrimaryEmailAddr: { Address: cust.email } } : {}), ...(lines.length ? { BillAddr: Object.fromEntries(lines.slice(0, 4).map((l, k) => ['Line' + (k + 1), l.slice(0, 500)])) } : {}),
    ...(cust.currency && cust.currency !== ((await CFG.get('qbo.home_currency')) || 'USD') ? { CurrencyRef: { value: cust.currency } } : {}) };
  const j = await qbo(token, 'POST', 'customer', body); return { id: j.Customer.Id, created: true };
}
/* OAuth state is signed (HMAC) instead of kept in memory, so the callback works on any server instance (Vercel) */
const qboSign = async v => crypto.createHmac('sha256', String((await CFG.get('qbo.client_secret')) || '') + ':mgl-qbo-state').update(v).digest('base64url');
const qboState = async user => { const v = Buffer.from(JSON.stringify({ u: user || '', t: Date.now(), n: crypto.randomBytes(8).toString('hex') })).toString('base64url'); return v + '.' + await qboSign(v); };
const qboCheckState = async s => { const [v, sig] = String(s || '').split('.'); if (!v || !sig) return null; const want = await qboSign(v);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const o = JSON.parse(Buffer.from(v, 'base64url').toString()); return Date.now() - o.t < 15 * 60000 ? { user: o.u, at: o.t } : null; } catch { return null; } };
/* Connect (API & Integrations → QuickBooks): only API administrators */
app.get('/api/qbo/connect', wrap(async (req, res) => {
  if (!req.auth?.api_admin || !req.auth.mfa) return res.status(403).send('<h3>Only API administrators with two-step sign-in can connect QuickBooks</h3>');
  const id = await CFG.get('qbo.client_id'), uri = await CFG.get('qbo.redirect_uri');
  if (!id || !uri || !(await CFG.get('qbo.client_secret'))) return res.status(501).send('<h3>QuickBooks app keys are not set yet</h3><p>Enter the Client ID, Client secret and Redirect URI in API &amp; Integrations → QuickBooks, then try again.</p>');
  const state = await qboState(req.user);
  res.redirect('https://appcenter.intuit.com/connect/oauth2?' + new URLSearchParams({ client_id: id, response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: uri, state }));
}));
app.get('/api/qbo/callback', wrap(async (req, res) => {
  const { code, state, realmId, error } = req.query;
  if (error) return res.status(400).send(`<h3>QuickBooks connection cancelled</h3><p>${String(error).replace(/</g, '&lt;')}</p>`);
  const st = await qboCheckState(state);
  if (!st || !code || !/^\d+$/.test(realmId || '')) return res.status(400).send('<h3>Invalid or expired QuickBooks sign-in — start again from API &amp; Integrations</h3>');
  const r = await fetch(QBO_TOKEN_URL(), { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: await qboBasic(), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: await CFG.get('qbo.redirect_uri') }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).send('<h3>QuickBooks token exchange failed</h3><p>' + String(j.error || r.status).replace(/</g, '&lt;') + '</p>');
  await saveRefreshToken(j.refresh_token); await setSetting('qbo_realm', { id: realmId, connected_at: new Date().toISOString(), by: st.user });
  QBO_ACCESS = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; QBO_REALM = realmId;
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES (NULL,$1,$2,$3)', ['QBO_CONNECTED', JSON.stringify({ realmId }), st.user]);
  CFG.status('quickbooks', true, 'Connected to company ' + realmId);
  res.send('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:40px"><h2 style="color:#067647">✓ QuickBooks connected</h2><p>Company ID ' + realmId + '. You can close this window and refresh API &amp; Integrations.</p><script nonce="' + (res.locals.cspNonce || '') + '">setTimeout(()=>window.close(),2500)</script>');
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
    const defItem = String((await CFG.get('qbo.default_item')) || req.body.defaultItem || 'Services').slice(0, 100);
    for (const l of doc.Line || []) { const ir = l.SalesItemLineDetail?.ItemRef; if (ir && !ir.value) l.SalesItemLineDetail.ItemRef = { value: await qboRef(t, 'Item', 'Name', ir.name, cache, defItem) }; }
    if (!customerId) { const c = await qboCustomer(t, { ...(customer || {}), name: customer?.name || doc.CustomerRef?.name }, cache); customerId = c.id; customerCreated = c.created; }
    doc.CustomerRef = { value: String(customerId) };
    for (const k of Object.keys(doc)) if (doc[k] === undefined || doc[k] === null || doc[k] === '') delete doc[k];
    if (doc.CurrencyRef?.value === ((await CFG.get('qbo.home_currency')) || 'USD')) delete doc.CurrencyRef;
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
/* API & Integrations → Test / Disconnect */
async function test() {
  try { const t = await qboToken(); const j = await qbo(t, 'GET', `companyinfo/${QBO_REALM}`); return { ok: true, message: 'Connected to ' + (j.CompanyInfo?.CompanyName || 'company ' + QBO_REALM) }; }
  catch (e) { CFG.status('quickbooks', false, e.message); return { ok: false, message: e.message }; }
}
async function connection() { const r = await getSetting('qbo_realm'); return { connected: !!(r?.id && await refreshToken()), realm: r?.id || process.env.QBO_REALM_ID || null, connected_at: r?.connected_at || null, by: r?.by || null }; }
async function disconnect() {
  await CFG.remove('qbo.refresh_token'); await pool.sys("DELETE FROM mgl.app_setting WHERE key IN ('qbo_refresh_token', 'qbo_realm')");
  QBO_ACCESS = null; QBO_REALM = null; CFG.status('quickbooks', false, 'Disconnected');
}
return { test, connection, disconnect };
};
