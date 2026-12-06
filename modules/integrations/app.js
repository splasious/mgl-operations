'use strict';
/* API & Integrations — one place for email, QuickBooks, AI assistant, INTTRA and carrier booking APIs.
 * Keys are write-only here: the server never sends them back, only "set · ends …4f2a". */
const ME = window.MGL_ME || {}, DATA = window.MGL_DATA || { charges: [], carriers: [] };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTS = s => s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' }) + ' ET' : '';
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 4500); }
function modal(title, body, foot) { $('#m-t').textContent = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot || '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); }
const closeModal = () => $('#modal').classList.remove('open');
async function api(method, path, body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.data = j; throw e; } return j;
}

let D = null, view = 'overview';
const EDIT = {};            // EDIT[section] = { key: new value }  ('' = remove, fall back to the server file)
let CARRIER_EDIT = null;    // carrier being added / edited

/* ---------- plain-language help per connection ---------- */
const HELP = {
  email: `<p style="margin-top:0">Used to send quotations, booking requests, dock receipts, B/Ls, invoices, reports, password-reset links and these alerts.</p>
    <ol><li><b>Microsoft 365:</b> server <code>smtp.office365.com</code>, port <code>587</code>, STARTTLS. Mailbox = the sending address; password = its password or an <i>app password</i>. Ask your Microsoft 365 admin to allow <i>Authenticated SMTP</i> for that mailbox.</li>
    <li><b>Google Workspace:</b> <code>smtp.gmail.com</code>, port <code>587</code>, with an app password.</li><li>Press <b>Send test email</b> — it goes to your own address.</li></ol>`,
  quickbooks: `<ol style="margin-top:0"><li>At <b>developer.intuit.com</b> open the MGL app → <i>Keys &amp; credentials</i>. Copy the <b>Client ID</b> and <b>Client secret</b> below.</li>
    <li>In the Intuit app add the <b>Redirect URI</b> shown below (exactly), and enter the same address here.</li>
    <li>Save, then press <b>Connect to QuickBooks</b> and sign in to the MGL QuickBooks company. The connection then renews itself.</li></ol>`,
  ai: `<p style="margin-top:0">Powers the ✦ AI buttons in every module (reading inquiries, drafting emails, reviews, insights). Create a key at <b>console.anthropic.com</b> → API keys, paste it below and press <b>Test</b>. The key never reaches anyone's browser.</p>`,
  inttra: `<p style="margin-top:0">Sends shipping instructions from Documentation straight to INTTRA (e2open). Enter the API address and token INTTRA gave MGL, and the INTTRA company ID.</p>`,
  carriers: `<p style="margin-top:0">One row per shipping line, with what the carrier gave MGL. Both parts are optional:</p>
    <ol style="margin-bottom:0"><li><b>Booking API</b> (DCSA Booking 2.0) — Booking sends bookings straight to the carrier instead of email.</li>
    <li><b>Track &amp; Trace</b> (DCSA Track &amp; Trace events) — Shipment Tracking asks the carrier for container moves (empty out, gate-in, loaded, departed, arrived, discharged, picked up, empty returned) every 4 hours. Each carrier sends its key its own way: Maersk <i>Consumer-Key</i> header, CMA CGM <i>KeyId</i> header, Hapag-Lloyd <i>X-IBM-Client-Id</i> + <i>X-IBM-Client-Secret</i>, others a Bearer token or OAuth — choose it under "How the key is sent".</li></ol>
    <p style="margin-bottom:0">Carriers without an API keep working: bookings go by email and tracking uses MGL's own records and staff updates.</p>`,
  aes: `<p style="margin-top:0">How the AES / ITN module sends EEI filings (Electronic Export Information) to U.S. Customs:</p>
    <ol><li><b>Keyed into ACE AESDirect by staff</b> (default, no contract needed): the module prepares and checks the filing; staff key it into ACE and record AES's answer and ITN.</li>
    <li><b>Through an AES filing provider's API</b> (a CBP-certified AES software company): enter the filing address and key the provider gave MGL. Filings are POSTed as <code>mgl-eei/1</code> JSON (server/AES-PROVIDER-API.md); the answer comes back in the same call, by a <b>signed call-back</b> to the address below, or the module asks the provider's status address every few minutes.</li>
    <li>Start in the provider's <b>test / certification</b> environment. Switch to <b>Production</b> only when the provider confirms MGL is certified — every send asks the user to confirm the environment.</li></ol>`
};
const TEST_LABEL = { email: 'Send test email', quickbooks: 'Test connection', ai: 'Test', inttra: 'Check address', carrier: 'Check address', 'carrier-track': 'Check tracking', aes: 'Test connection' };

/* ---------- small renderers ---------- */
const pillFor = st => !st ? '<span class="pill">Not tested yet</span>' : st.ok ? '<span class="pill ok">Working</span>' : '<span class="pill bad">Problem</span>';
const dotFor = (st, configured) => !configured ? 'off' : !st ? '' : st.ok ? 'ok' : 'bad';
const statusLine = (st, sec, carrier) => `<div class="stl">${pillFor(st)}<span>${st ? esc(st.message) + ` <small class="hint">· ${fmtTS(st.at)}</small>` : 'Press the test button to check it.'}</span><span class="sp"></span><button class="btn btn-s" data-act="test" data-sec="${esc(sec)}"${carrier ? ` data-carrier="${esc(carrier)}"` : ''}>${TEST_LABEL[sec]}</button></div>`;
function srcLine(f, pending) {
  if (pending === '') return '<span class="pill warn">Will be removed</span> the server file value (if any) applies again';
  if (pending != null) return '<span class="pill blue">Changed</span> not saved yet';
  const rm = f.source === 'module' ? ` <a href="#" data-act="clear" data-k="${esc(f.k)}">remove</a>` : '';
  if (f.unreadable) return '<span class="pill bad">Cannot be read</span> MGL_SECRET_KEY on the server has changed — enter it again' + rm;
  if (f.source === 'module') return `<span class="pill ok">Set here</span> ${f.updated_by ? 'by ' + esc(f.updated_by) + ' · ' : ''}${fmtTS(f.updated_at)}${rm}`;
  if (f.source === 'env') return `<span class="pill">Server file</span> from <code>${esc(f.env)}</code> in .env`;
  const d = f.def != null ? (f.options?.find(o => o[0] === f.def)?.[1] || f.def) : null;
  return d ? `<span class="pill">Not set</span> uses the default: ${esc(d)}` : '<span class="pill">Not set</span>';
}
function fieldHTML(sec, f) {
  const p = EDIT[sec]?.[f.k], cls = 'fx' + (p === '' ? ' del' : p != null ? ' chg' : ''), attrs = `data-sec="${esc(sec)}" data-k="${esc(f.k)}" class="tin" style="text-align:left"`;
  let input;
  if (f.type === 'select') { const cur = p != null && p !== '' ? p : (f.value || f.def); input = `<select ${attrs}>${!cur ? '<option value="">— choose —</option>' : ''}${f.options.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`; }
  else if (f.secret) input = `<input type="password" autocomplete="new-password" ${attrs} value="${p ? esc(p) : ''}" placeholder="${esc(f.source === 'module' ? `Saved${f.hint ? ' · ends ' + f.hint : ''} — type a new one to replace` : f.source === 'env' ? `In the server file${f.hint ? ' · ends ' + f.hint : ''} — type to set it here` : 'Not set — paste the key here')}">`;
  else input = `<input ${f.type === 'number' ? 'inputmode="numeric"' : ''} ${attrs} value="${esc(p != null ? p : f.value)}" placeholder="${esc(f.ph)}">`;
  return `<label class="${cls}"><span class="f" style="margin:0"><span>${esc(f.label)}</span></span>${input}<span class="src">${srcLine(f, p)}</span></label>`;
}
const saveBar = (sec, extra = '') => { const n = Object.keys(EDIT[sec] || {}).length; return `<div class="bar">${extra}<span class="sp"></span>${n ? `<span class="hint">${n} unsaved change${n > 1 ? 's' : ''}</span><button class="btn" data-act="discard" data-sec="${esc(sec)}">Discard</button>` : ''}<button class="btn btn-p" data-act="save" data-sec="${esc(sec)}" ${n ? '' : 'disabled'}>Save changes</button></div>`; };
const section = id => D.sections.find(s => s.id === id);
const configured = s => s.fields.some(f => !f.secret ? f.source !== 'none' && f.type !== 'select' && f.type !== 'map' : f.source !== 'none');

/* ---------- views ---------- */
function vOverview() {
  const items = [...D.sections.map(s => ({ nav: s.id, title: s.title, st: s.status, on: s.id === 'quickbooks' ? D.quickbooks.connected : configured(s), sub: s.id === 'quickbooks' ? (D.quickbooks.connected ? 'Connected to company ' + D.quickbooks.realm : 'Not connected') : configured(s) ? 'Set up' : 'Not set up' })),
    ...D.carriers.flatMap(c => [CF(c, 'url').source !== 'none' ? { nav: 'carriers', title: 'Booking API — ' + carrierName(c.id), st: c.status, on: true, sub: 'Booking API' } : null,
      CF(c, 'track_url').source !== 'none' ? { nav: 'carriers', title: 'Track & Trace — ' + carrierName(c.id), st: c.track_status, on: true, sub: 'Track & Trace' } : null].filter(Boolean))];
  return `<div class="vh"><div><h1>API &amp; Integrations</h1><p>Every outside connection in one place. Only API administrators can open this page; every change is logged and emailed to all of them.</p></div><button class="btn" data-act="reload">⟳ Refresh</button></div>
  ${D.can_encrypt ? '' : `<div class="warnbox"><b>Keys cannot be saved here yet.</b> The developer must add <code>MGL_SECRET_KEY</code> (32+ random characters, e.g. from <code>openssl rand -hex 32</code>) to the server's <code>.env</code> once and restart. Until then, keys come from the server file; other settings can be saved here.</div>`}
  <section class="card"><div class="ov">${items.map(x => `<button class="ovc" data-nav="${x.nav}"><b>${esc(x.title)}</b>${x.on ? pillFor(x.st) : '<span class="pill">Not set up</span>'}<small>${esc(x.st && x.on ? x.st.message : x.sub)}${x.st && x.on ? ' · ' + fmtTS(x.st.at) : ''}</small></button>`).join('')}</div></section>
  <section class="card"><h2><span class="num">i</span>How keys are kept safe</h2><div class="help"><ol style="margin:0"><li>Keys are stored encrypted. The page never shows a saved key again — only its last 4 characters, so you can recognise it.</li><li>Saving needs your password and two-step sign-in. All API administrators receive an email for every change.</li><li>A value not set here comes from the server's <code>.env</code> file, so the developer can also manage it there. <b>Set here</b> always wins over the server file.</li></ol></div></section>`;
}
function vSection(id) {
  const s = section(id), fields = s.fields.filter(f => id !== 'quickbooks' || !['qbo.item_map', 'qbo.post_as', 'qbo.default_item'].includes(f.k));
  let top = '';
  if (id === 'quickbooks') {
    const q = D.quickbooks;
    top = `<section class="card"><h2><span class="num">1</span>Connection</h2>${statusLine(s.status, 'quickbooks')}
      <p style="margin-top:0">${q.connected ? `<span class="pill ok">Connected</span> to QuickBooks company <b>${esc(q.realm)}</b>${q.connected_at ? ` since ${fmtTS(q.connected_at)}` : ''}${q.by ? ` by ${esc(q.by)}` : ''}.` : '<span class="pill warn">Not connected</span> Save the app keys below, then connect.'}</p>
      <div class="tbar" style="margin:0"><button class="btn btn-p" data-act="qb-connect">${q.connected ? 'Reconnect' : 'Connect to QuickBooks'}</button>${q.connected ? '<button class="btn" data-act="qb-disconnect">Disconnect</button>' : ''}</div></section>`;
  }
  const n = id === 'quickbooks' ? 2 : 1;
  return `<div class="vh"><div><h1>${esc(s.title)}</h1></div></div>${top}
  <section class="card"><h2><span class="num">${n}</span>${id === 'quickbooks' ? 'App keys' : 'Settings'}</h2>${id === 'quickbooks' ? '' : statusLine(s.status, id)}<div class="help">${HELP[id]}</div>
  ${id === 'quickbooks' ? `<div class="cp">Redirect URI for this server: <code id="redir">${esc(D.redirect_uri)}</code><button class="btn btn-s" data-copy="${esc(D.redirect_uri)}">Copy</button><button class="btn btn-s" data-act="use-redirect">Use it below</button></div>` : ''}
  ${id === 'aes' ? `<div class="cp">Call-back address for the provider: <code>${esc(D.aes_callback)}</code><button class="btn btn-s" data-copy="${esc(D.aes_callback)}">Copy</button><button class="btn btn-s" data-act="aes-secret">Generate signing secret</button></div>
    <p class="hint" style="margin:8px 0 0">The provider signs each call-back with the shared secret: header <code>X-MGL-Timestamp</code> (Unix seconds) and <code>X-MGL-Signature: sha256=</code>HMAC-SHA256 of <code>timestamp + "." + body</code>. Call-backs without a valid signature, or older than 5 minutes, are refused. Without a secret, answers are fetched from the status address instead.</p>` : ''}
  <div class="g g2" style="margin-top:14px">${fields.map(f => fieldHTML(id, f)).join('')}</div>${saveBar(id)}</section>
  ${id === 'quickbooks' ? vMapping() : ''}`;
}
function vMapping() {
  const s = section('quickbooks'), F = k => s.fields.find(f => f.k === k), mapF = F('qbo.item_map');
  const map = EDIT.quickbooks?.['qbo.item_map'] ?? mapF.value ?? {}, codes = [...DATA.charges];
  Object.keys(map).forEach(c => { if (!codes.some(x => x.code === c)) codes.push({ code: c, name: '(custom code)', sec: 'X' }); });
  const SEC = { O: 'Origin', F: 'Freight', D: 'Destination', X: 'Other' };
  return `<section class="card"><h2><span class="num">3</span>Posting &amp; item mapping <span class="r hint">used by Quotation (estimates) and Invoice — kept here once</span></h2>
  <div class="g g2">${fieldHTML('quickbooks', F('qbo.default_item'))}${fieldHTML('quickbooks', F('qbo.post_as'))}</div>
  <p class="hint" style="margin:14px 0 8px">For each charge code, the QuickBooks <b>product / service</b> name (or its numeric ID). Leave empty to use the default item.</p>
  <div class="tw" style="border:0;max-height:460px;overflow:auto"><table class="rp"><thead><tr><th style="width:90px">Code</th><th>Charge</th><th style="width:90px">Section</th><th style="width:40%">QuickBooks item</th></tr></thead><tbody>
  ${codes.map(c => `<tr><td class="mono"><b>${esc(c.code)}</b></td><td>${esc(c.name)}</td><td class="hint">${SEC[c.sec] || ''}</td><td><input class="tin" data-map="${esc(c.code)}" value="${esc(map[c.code] || '')}" placeholder="${esc(F('qbo.default_item').value || 'Default item')}"></td></tr>`).join('')}</tbody></table></div>
  <div class="tbar" style="margin-top:10px"><input class="tin" id="map-new" placeholder="Other charge code, e.g. FUMI" style="max-width:220px;text-align:left"><button class="btn btn-s" data-act="map-add">＋ Add code</button></div>
  ${saveBar('quickbooks')}</section>`;
}
const carrierName = id => (DATA.carriers.find(c => c.id === id || c.id.replace(/[^a-z0-9]/g, '_') === id) || D.known_carriers.find(c => String(c.id).toLowerCase().replace(/[^a-z0-9]/g, '_') === id) || {}).name || id.toUpperCase();
/* a carrier's field by its last part (url, token, track_url, track_auth …) */
const CF = (c, k) => c.fields.find(f => f.k.endsWith('.' + k)) || { source: 'none' };
const AUTH_LABEL = { bearer: 'Bearer token', header: 'Key in a header', oauth: 'OAuth client credentials', none: 'No key' };
const srcTag = f => f.source === 'env' ? 'server file' : f.source === 'module' ? 'set here' : '';
function vCarriers() {
  const part = (c, on, addr, keyF, st, sec, extra) => !on ? '<span class="pill">Not set up</span>'
    : `<div class="mono" style="font-size:12px;word-break:break-all">${esc(addr.value || '—')}</div><small class="hint">${esc(srcTag(addr))}${extra ? ' · ' + extra : ''}${keyF && keyF.source !== 'none' ? ` · key ${esc(keyF.hint || 'set')}` : ''}</small>
      <div style="margin-top:4px">${pillFor(st)} <small class="hint">${st ? esc(st.message) : ''}</small></div><button class="btn btn-s" style="margin-top:6px" data-act="test" data-sec="${sec}" data-carrier="${esc(c.id)}">${TEST_LABEL[sec]}</button>`;
  return `<div class="vh"><div><h1>Carrier APIs</h1></div><button class="btn btn-p" data-act="car-add">＋ Add carrier</button></div>
  <section class="card"><div class="help">${HELP.carriers}</div>
  ${D.carriers.length ? `<div class="tw" style="border:0;margin-top:12px"><table class="rp"><thead><tr><th>Carrier</th><th>Booking API</th><th>Track &amp; Trace</th><th></th></tr></thead><tbody>${D.carriers.map(c => {
    const u = CF(c, 'url'), t = CF(c, 'token'), tu = CF(c, 'track_url'), ta = CF(c, 'track_auth'), how = ta.value || ta.def || 'bearer';
    return `<tr><td><b>${esc(carrierName(c.id))}</b><br><small class="hint mono">${esc(c.id)}</small></td>
      <td style="min-width:200px">${part(c, u.source !== 'none', u, t, c.status, 'carrier')}</td>
      <td style="min-width:200px">${part(c, tu.source !== 'none', tu, how === 'oauth' || how === 'none' ? null : CF(c, 'track_key'), c.track_status, 'carrier-track', esc(AUTH_LABEL[how] || how) + (how === 'header' ? ' ' + esc(CF(c, 'track_header').value || 'Consumer-Key') : ''))}</td>
      <td style="white-space:nowrap"><button class="btn btn-s" data-act="car-edit" data-carrier="${esc(c.id)}">Edit</button></td></tr>`; }).join('')}</tbody></table></div>`
    : '<p class="hint" style="margin-bottom:0">No carrier API set up yet — bookings go to carriers by email, and tracking uses MGL records and staff updates.</p>'}</section>`;
}
function vAdmins() {
  const what = h => { const d = typeof h.detail === 'string' ? JSON.parse(h.detail || '{}') : (h.detail || {});
    return h.action === 'INTEGRATION_UPDATED' ? `${esc(d.section)} — ${esc((d.fields || []).join(', '))}` : h.action === 'API_ADMIN_GRANTED' ? `API administrator access given to ${esc(d.email)}` : h.action === 'API_ADMIN_REMOVED' ? `API administrator access removed from ${esc(d.email)}`
      : h.action === 'QBO_CONNECTED' ? `QuickBooks connected (company ${esc(d.realmId)})` : h.action === 'QBO_DISCONNECTED' ? 'QuickBooks disconnected' : esc(h.action); };
  return `<div class="vh"><div><h1>Administrators &amp; history</h1></div></div>
  <section class="card"><h2><span class="num">1</span>API administrators</h2><p class="hint" style="margin-top:0">Give or remove access in <b>Portal → Users &amp; teams → Edit → API administrator</b> (Management users only). Each of them needs two-step sign-in to open this page.</p>
  <table class="rp"><thead><tr><th>Name</th><th>Email</th><th>Two-step sign-in</th><th>Last sign-in</th></tr></thead><tbody>${D.admins.map(a => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.email)}</td><td>${a.mfa ? '<span class="pill ok">On</span>' : '<span class="pill warn">Off — cannot open this page</span>'}</td><td class="hint">${fmtTS(a.last_login) || '—'}</td></tr>`).join('')}</tbody></table></section>
  <section class="card"><h2><span class="num">2</span>Change history <span class="r hint">last 100 · values are never recorded</span></h2>${D.history.length ? `<table class="rp"><thead><tr><th style="width:190px">When</th><th>What changed</th><th>By</th></tr></thead><tbody>${D.history.map(h => `<tr><td class="hint">${fmtTS(h.at)}</td><td>${what(h)}</td><td>${esc(h.actor)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint" style="margin:0">No changes yet.</p>'}</section>`;
}
function render() {
  $('#who').innerHTML = `<b>${esc(ME.name)}</b><small>API administrator</small>`;
  $$('.nav a[data-nav]').forEach(a => a.classList.toggle('act', a.dataset.nav === view));
  if (D) {
    D.sections.forEach(s => { const d = $(`[data-dot="${s.id}"]`); if (d) d.className = 'dot ' + dotFor(s.status, s.id === 'quickbooks' ? D.quickbooks.connected : configured(s)); });
    const cd = $('[data-dot="carriers"]'); if (cd) cd.className = 'dot ' + (D.carriers.length ? (D.carriers.some(c => c.status && !c.status.ok) ? 'bad' : D.carriers.every(c => c.status?.ok) ? 'ok' : '') : 'off');
  }
  $('#main').innerHTML = view === 'overview' ? vOverview() : view === 'carriers' ? vCarriers() : view === 'admins' ? vAdmins() : vSection(view);
}
function show(v) { if (!['overview', 'email', 'quickbooks', 'ai', 'inttra', 'carriers', 'aes', 'admins'].includes(v)) v = 'overview'; view = v; history.replaceState(null, '', '#' + v); render(); window.scrollTo(0, 0); }
async function load() {
  try { D = await api('GET', '/integrations'); render(); }
  catch (e) {
    $('#main').innerHTML = e.data?.mfa ? `<div class="vh"><div><h1>API &amp; Integrations</h1></div></div><div class="warnbox"><b>Two-step sign-in is required for this page.</b> Turn it on in the Portal under <a href="/portal.html#account">My account</a> (about a minute with an authenticator app), then come back.</div>`
      : `<div class="errbox">${esc(e.message)}</div>`;
  }
}

/* ---------- saving: confirm with the password ---------- */
let PENDING_SAVE = null;
function askPassword(what, fn) {
  PENDING_SAVE = fn;
  modal('Confirm with your password', `<p style="margin-top:0">${what}</p><p class="hint">All API administrators will receive an email about this change.</p><label class="f"><span>Your password</span><input type="password" id="pw-confirm" autocomplete="current-password"></label>`,
    '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="confirm-save">Confirm</button>');
  setTimeout(() => $('#pw-confirm')?.focus(), 50);
}
async function doConfirm() {
  const pw = $('#pw-confirm').value; if (!pw) { toast('Enter your password', 'err'); return; }
  const b = $('[data-act="confirm-save"]'); b.disabled = true;
  try { await PENDING_SAVE(pw); closeModal(); } catch (e) { toast(e.message, 'err'); b.disabled = false; $('#pw-confirm').select(); }
}
/* track & trace fields: [part of the key, input id, shown for these "how the key is sent" choices] */
const TRACK_IN = [['track_url', 'ct-url', null], ['track_auth', 'ct-auth', null], ['track_header', 'ct-header', ['header']], ['track_key', 'ct-key', ['bearer', 'header', 'oauth']],
  ['track_header2', 'ct-header2', ['bearer', 'header']], ['track_key2', 'ct-key2', ['bearer', 'header']], ['track_token_url', 'ct-tokurl', ['oauth']], ['track_client_id', 'ct-client', ['oauth']]];
const secretPh = (f, what) => f && f.source !== 'none' ? `Saved${f.hint ? ' · ends ' + f.hint : ''} — leave empty to keep` : what;
const valPh = (f, ph) => f?.source === 'env' ? 'From the server file: ' + (f.value || '') : ph;
function carrierForm(id) {
  const c = id ? D.carriers.find(x => x.id === id) : { fields: [] }, u = CF(c, 'url'), t = CF(c, 'token'), F = k => CF(c, k);
  const opts = [...DATA.carriers.map(x => [x.id.replace(/[^a-z0-9]/g, '_'), `${x.name} — ${x.full}`]), ...D.known_carriers.filter(k => !DATA.carriers.some(x => x.id === k.id)).map(k => [String(k.id).toLowerCase().replace(/[^a-z0-9]/g, '_'), k.name])];
  const how = F('track_auth').source === 'module' || F('track_auth').source === 'env' ? F('track_auth').value : 'bearer';
  const inp = (k, idn, label, ph, type) => { const f = F(k); return `<label class="f" data-tk="${k}"><span>${label}</span><input id="${idn}" ${type === 'secret' ? 'type="password" autocomplete="new-password"' : ''} class="tin" style="text-align:left"
    value="${type === 'secret' ? '' : esc(f.source === 'module' ? f.value || '' : '')}" placeholder="${esc(type === 'secret' ? secretPh(f, ph) : valPh(f, ph))}"></label>`; };
  modal(id ? 'Edit carrier — ' + carrierName(id) : 'Add a carrier', `<div class="g" style="gap:12px">
    <label class="f"><span>Carrier</span><select id="car-id" class="tin" style="text-align:left" ${id ? 'disabled' : ''}><option value="">— choose —</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === id ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <h3 class="mh">Booking API <small class="hint">optional · DCSA Booking 2.0</small></h3>
    <label class="f"><span>Booking API address (must start with https://)</span><input id="car-url" class="tin" style="text-align:left" value="${esc(u.source === 'module' ? u.value : '')}" placeholder="${esc(valPh(u, 'https://…/v2/bookings'))}"></label>
    <label class="f"><span>API token</span><input id="car-token" type="password" autocomplete="new-password" class="tin" style="text-align:left" placeholder="${esc(secretPh(t, 'Paste the token from the carrier'))}"></label>
    ${id && (u.source === 'module' || t.source === 'module') ? '<label class="chk"><input type="checkbox" id="car-remove"><span>Remove the booking API (bookings go by email again)</span></label>' : ''}
    <h3 class="mh">Track &amp; Trace <small class="hint">optional · for Shipment Tracking</small></h3>
    ${inp('track_url', 'ct-url', 'Track &amp; Trace events address (must start with https://)', 'https://…/v2/events')}
    <label class="f"><span>How the key is sent</span><select id="ct-auth" class="tin" style="text-align:left">${[['bearer', 'Authorization: Bearer &lt;key&gt;'], ['header', 'Key in its own header (Maersk Consumer-Key, CMA CGM KeyId, Hapag-Lloyd X-IBM-Client-Id …)'], ['oauth', 'OAuth 2.0 client credentials (token address + client ID + secret)'], ['none', 'No key needed']].map(([v, l]) => `<option value="${v}" ${v === how ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${inp('track_header', 'ct-header', 'Header name for the key', 'Consumer-Key')}
    ${inp('track_token_url', 'ct-tokurl', 'OAuth token address (must start with https://)', 'https://…/oauth2/token')}
    ${inp('track_client_id', 'ct-client', 'OAuth client ID', 'Client ID from the carrier')}
    ${inp('track_key', 'ct-key', 'Key / token (OAuth: client secret)', 'Paste the key from the carrier', 'secret')}
    ${inp('track_header2', 'ct-header2', 'Second header name — only if the carrier needs two (e.g. X-IBM-Client-Secret)', 'optional')}
    ${inp('track_key2', 'ct-key2', 'Second header value', 'optional', 'secret')}
    ${id && TRACK_IN.some(([k]) => F(k).source === 'module') ? '<label class="chk"><input type="checkbox" id="ct-remove"><span>Remove Track &amp; Trace (tracking uses MGL records and staff updates again)</span></label>' : ''}</div>`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="car-save" data-carrier="${esc(id || '')}">Save…</button>`);
  trackShow();
}
function trackShow() { const how = $('#ct-auth')?.value || 'bearer'; for (const [k, , on] of TRACK_IN) { const el = $(`[data-tk="${k}"]`); if (el) el.hidden = !!on && !on.includes(how); } }

/* ---------- events ---------- */
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.k && el.dataset.sec) { const sec = el.dataset.sec, f = section(sec)?.fields.find(x => x.k === el.dataset.k); EDIT[sec] = EDIT[sec] || {};
    if (f?.secret ? el.value === '' : el.value === (f?.value ?? '')) delete EDIT[sec][el.dataset.k]; else EDIT[sec][el.dataset.k] = el.value;
    if (!Object.keys(EDIT[sec]).length) delete EDIT[sec];
    const lab = el.closest('.fx'); if (lab) { lab.classList.toggle('chg', EDIT[sec]?.[el.dataset.k] != null); lab.querySelector('.src').innerHTML = srcLine(f, EDIT[sec]?.[el.dataset.k]); }
    const bar = el.closest('.card')?.querySelector('.bar'); if (bar) bar.outerHTML = saveBar(sec);
  }
  if (el.dataset.map != null) { const f = section('quickbooks').fields.find(x => x.k === 'qbo.item_map'); EDIT.quickbooks = EDIT.quickbooks || {};
    const m = { ...(EDIT.quickbooks['qbo.item_map'] ?? f.value ?? {}) }; if (el.value.trim()) m[el.dataset.map] = el.value; else delete m[el.dataset.map];
    EDIT.quickbooks['qbo.item_map'] = m; const bar = el.closest('.card').querySelector('.bar'); if (bar) bar.outerHTML = saveBar('quickbooks'); }
});
document.addEventListener('change', e => { if (e.target.tagName === 'SELECT' && e.target.dataset.k) e.target.dispatchEvent(new Event('input', { bubbles: true })); if (e.target.id === 'ct-auth') trackShow(); });
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-nav],[data-act],[data-copy]'); if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  e.preventDefault();
  if (t.dataset.copy != null) { try { await navigator.clipboard.writeText(t.dataset.copy); toast('Copied', 'ok'); } catch (x) {} return; }
  if (t.dataset.nav) { if (Object.keys(EDIT).length && !confirm('You have unsaved changes. Leave them?')) return; Object.keys(EDIT).forEach(k => delete EDIT[k]); show(t.dataset.nav); return; }
  const a = t.dataset.act, sec = t.dataset.sec;
  if (a === 'close') closeModal();
  else if (a === 'reload') { await load(); toast('Refreshed'); }
  else if (a === 'discard') { delete EDIT[sec]; render(); }
  else if (a === 'clear') { const k = t.dataset.k, s = $$('[data-k]').find(x => x.dataset.k === k)?.dataset.sec; if (!s) return; EDIT[s] = EDIT[s] || {}; EDIT[s][k] = ''; render(); }
  else if (a === 'aes-secret') {   // made in this browser; shown once so it can be given to the provider, then saved (encrypted) with the password
    const b = new Uint8Array(32); crypto.getRandomValues(b); const v = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    EDIT.aes = EDIT.aes || {}; EDIT.aes['aes.webhook_secret'] = v; render();
    modal('Call-back signing secret', `<p style="margin-top:0">Give this value to the AES provider (their call-back / webhook settings) through a secure channel, then press <b>Save changes</b>. After saving it is never shown again — only its last 4 characters.</p><div class="cp" style="word-break:break-all"><code>${v}</code><button class="btn btn-s" data-copy="${v}">Copy</button></div>`); }
  else if (a === 'use-redirect') { EDIT.quickbooks = EDIT.quickbooks || {}; EDIT.quickbooks['qbo.redirect_uri'] = D.redirect_uri; render(); }
  else if (a === 'map-add') { const c = $('#map-new').value.trim().toUpperCase(); if (!/^[A-Z0-9_-]{1,20}$/.test(c)) { toast('Charge code: letters, digits, - and _ only', 'err'); return; }
    if (!DATA.charges.some(x => x.code === c)) DATA.charges.push({ code: c, name: '(custom code)', sec: 'X' }); render(); setTimeout(() => $(`[data-map="${c}"]`)?.focus(), 50); }
  else if (a === 'save') { const values = { ...EDIT[sec] }, n = Object.keys(values).length; if (!n) return;
    askPassword(`Save ${n} change${n > 1 ? 's' : ''} to <b>${esc(section(sec).title)}</b>?`, async pw => { const r = await api('PUT', '/integrations/' + sec, { password: pw, values }); delete EDIT[sec]; await load(); toast('Saved — the change applies at once', 'ok'); return r; }); }
  else if (a === 'confirm-save') doConfirm();
  else if (a === 'test') { t.disabled = true; const old = t.textContent; t.textContent = 'Testing…';
    try { const r = await api('POST', `/integrations/${sec}/test`, t.dataset.carrier ? { carrier_id: t.dataset.carrier } : {}); toast(r.message, r.ok ? 'ok' : 'err'); await load(); }
    catch (x) { toast(x.message, 'err'); t.disabled = false; t.textContent = old; } }
  else if (a === 'qb-connect') { if (Object.keys(EDIT.quickbooks || {}).length) { toast('Save the app keys first', 'err'); return; } const w = window.open('/api/qbo/connect', '_blank'); if (!w) location.href = '/api/qbo/connect'; else toast('Sign in to QuickBooks in the new tab — this page refreshes when you come back'); }
  else if (a === 'qb-disconnect') askPassword('Disconnect QuickBooks? Posting estimates and invoices stops until someone connects again.', async pw => { await api('POST', '/integrations/quickbooks/disconnect', { password: pw }); await load(); toast('QuickBooks disconnected'); });
  else if (a === 'car-add') carrierForm(null);
  else if (a === 'car-edit') carrierForm(t.dataset.carrier);
  else if (a === 'car-save') { const id = t.dataset.carrier || $('#car-id').value, url = $('#car-url').value.trim(), token = $('#car-token').value, rm = $('#car-remove')?.checked, trm = $('#ct-remove')?.checked;
    if (!id) { toast('Choose the carrier', 'err'); return; }
    const c = D.carriers.find(x => x.id === id) || { fields: [] }, values = {}, k = 'carrier.' + id;
    if (rm) { values[k + '.url'] = ''; values[k + '.token'] = ''; } else { if (url && url !== CF(c, 'url').value) values[k + '.url'] = url; if (token) values[k + '.token'] = token; }
    if (url && !token && CF(c, 'token').source === 'none' && !rm) { toast('Enter the booking API token too', 'err'); return; }
    const how = $('#ct-auth').value;
    if (trm) for (const [p] of TRACK_IN) { if (CF(c, p).source === 'module') values[k + '.' + p] = ''; }
    else {
      const turl = $('#ct-url').value.trim(), has = turl || CF(c, 'track_url').source !== 'none';
      for (const [p, idn, on] of TRACK_IN) {
        if (p === 'track_auth') { if (has && how !== (CF(c, p).value || 'bearer')) values[k + '.' + p] = how; continue; }
        const el = $('#' + idn), v = el.type === 'password' ? el.value : el.value.trim(), f = CF(c, p);
        if (on && !on.includes(how)) { if (f.source === 'module') values[k + '.' + p] = ''; continue; }   // a part this way of sending does not use
        if (el.type === 'password' ? v : v !== (f.source === 'module' ? f.value || '' : '') && (v || f.source === 'module')) values[k + '.' + p] = v;
      }
      if (turl && how !== 'none' && !$('#ct-key').value && CF(c, 'track_key').source === 'none') { toast('Enter the track & trace key (or choose "No key needed")', 'err'); return; }
      if (has && how === 'oauth' && (!($('#ct-tokurl').value.trim() || CF(c, 'track_token_url').source !== 'none') || !($('#ct-client').value.trim() || CF(c, 'track_client_id').source !== 'none'))) { toast('OAuth needs the token address and the client ID', 'err'); return; }
    }
    if (!Object.keys(values).length) { toast(t.dataset.carrier ? 'Nothing changed' : 'Enter a booking API or a track & trace address', 'err'); return; }
    askPassword(`${rm || trm ? 'Change' : 'Save'} the connection for <b>${esc(carrierName(id))}</b>?`, async pw => { await api('PUT', '/integrations/carrier', { password: pw, carrier_id: id, values }); await load(); toast('Saved', 'ok'); }); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); if (e.key === 'Enter' && e.target.id === 'pw-confirm') { e.preventDefault(); doConfirm(); } });
window.addEventListener('focus', () => { if (view === 'quickbooks' && !Object.keys(EDIT).length) load(); });
window.addEventListener('beforeunload', e => { if (Object.keys(EDIT).length) { e.preventDefault(); e.returnValue = ''; } });
view = (location.hash || '#overview').slice(1).replace(/[^a-z]/g, '') || 'overview';
load().then(() => show(view));
