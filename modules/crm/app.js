/* Miami Global Lines — CRM (companies, vendors, contacts, activities) · PostgreSQL sync · AI-assisted */
(() => {
'use strict';
const D = window.CRMDEF, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = x => { const v = parseFloat(String(x ?? '').replace(/[, $]/g, '')); return Number.isFinite(v) ? v : null; };
const clone = o => JSON.parse(JSON.stringify(o));
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Browser storage is full — switch to PostgreSQL storage or export a backup', 'err'); return false; } } };
const iso = d => { const z = new Date(d); z.setMinutes(z.getMinutes() - z.getTimezoneOffset()); return z.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const daysTo = s => s ? Math.round((new Date(s + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5) : null;
const fmtD = s => { if (!s) return ''; const d = new Date(String(s).slice(0, 10) + 'T12:00:00'); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
const fmtDT = s => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };
const normName = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/\b(llc|l\.l\.c|inc|incorporated|corp|corporation|co|company|ltd|limited|pvt|private|plc|gmbh|sa|srl|bv|fzco|fze|fzc|llp|lp|the)\b\.?/g, ' ').replace(/[^a-z0-9]/g, '');
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|live|aol|icloud|msn|qq|163|126|rediffmail|yandex|proton|protonmail|gmx|mail)\./i;
const typeName = k => D.TYPES.find(t => t.k === k)?.s || k;
const isVendor = o => (o.types || []).some(t => t !== 'CUSTOMER');
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 3400); }

/* ======================= settings & state ======================= */
const DEF = { storage: { mode: 'local', url: '', key: '', user: '' }, ai: { endpoint: '', key: '' }, owners: '', me: '', currency: 'USD', alertDays: 30, staleDays: 90 };
let S = merge(clone(DEF), LS.get('mgl_crm_settings', {}));
if (!LS.get('mgl_crm_settings', null)) { const qs = LS.get('mgl_settings', {}); if (qs.storage) S.storage = { ...S.storage, ...qs.storage }; }
const saveS = () => LS.set('mgl_crm_settings', S);
let ORGS = LS.get('mgl_crm_orgs', {}), VERS = LS.get('mgl_crm_versions', {}), PENDING = new Set(LS.get('mgl_crm_pending', []));
let cur = null, view = 'dash', online = null, saveT, flushT, flushing = false, sortK = 'name', sortD = 1, selected = new Set(), dirFilter = {}, tab = 'profile', showAll = false, JOBS = null;
const owners = () => String(S.owners || '').split(/[,;]/).map(s => s.trim()).filter(Boolean);

/* ======================= data layer ======================= */
const apiOn = () => S.storage?.mode === 'api' && !!(S.storage.url || '').trim();
const apiBase = () => (S.storage.url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
function hdrs(auth) { const h = { 'Content-Type': 'application/json' }; if (apiOn() && S.storage.key) h['X-API-Key'] = S.storage.key; if (S.storage.user) h['X-User'] = S.storage.user; if (auth) h.Authorization = auth; return h; }
let UNLOADING = false;
async function api(method, path, body) {
  const r = await fetch(apiBase() + '/api' + path, { method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined, keepalive: UNLOADING && !!body && JSON.stringify(body).length < 60000 });
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.data = j; throw e; } return j;
}
const aiEndpoint = () => (S.ai.endpoint || '').trim() || (apiOn() ? apiBase() + '/api/ai' : '');
const aiOn = () => !!aiEndpoint();
async function aiCall(task, payload) { const r = await fetch(aiEndpoint(), { method: 'POST', headers: hdrs(S.ai.key), body: JSON.stringify({ task, app: 'MGL CRM', payload }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'AI endpoint returned ' + r.status); return j; }
function persist() { LS.set('mgl_crm_orgs', ORGS); LS.set('mgl_crm_versions', VERS); LS.set('mgl_crm_pending', [...PENDING]); }
const EDITS = {};   // id -> edit counter, so an edit made while a save is in flight is not marked saved
let EDITED_DURING = false;
function saveBtn() { const b = $('#o-save'); if (!b) return; const busy = !!saveT || (cur && PENDING.has(cur.id));
  b.disabled = !busy && online !== false; b.className = 'btn ' + (busy || online === false ? 'btn-p' : '');
  b.textContent = online === false && cur && PENDING.has(cur.id) ? '⟳ Retry save' : busy ? (flushing ? 'Saving…' : '💾 Save') : '✓ Saved'; }
function setStatus() {
  saveBtn(); const el = $('#saved'), tm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  el.innerHTML = !apiOn() ? `<b>●</b> Saved in this browser ${tm}` : online === false ? `<b style="color:var(--danger)">●</b> Server offline${PENDING.size ? ` — ${PENDING.size} waiting` : ''}` : PENDING.size ? `<b style="color:#F79009">●</b> Syncing ${PENDING.size}…` : `<b>●</b> Saved to PostgreSQL ${tm}`;
}
function localCode() { let n = LS.get('mgl_crm_seq', 0) + 1; const used = new Set(Object.values(ORGS).map(o => o.code)); while (used.has('ORG-' + String(n).padStart(6, '0'))) n++; LS.set('mgl_crm_seq', n); return 'ORG-' + String(n).padStart(6, '0'); }
function touch(o) { o.updated = new Date().toISOString(); ORGS[o.id] = o; EDITS[o.id] = (EDITS[o.id] || 0) + 1; if (flushing) EDITED_DURING = true; if (apiOn()) PENDING.add(o.id); }
function save(now) {
  clearTimeout(saveT); saveT = null;
  const go = () => { saveT = null; if (cur) touch(cur); persist(); setStatus(); if (apiOn()) flush(); };
  if (now) go(); else { saveT = setTimeout(go, 500); saveBtn(); }
}
/* explicit Save (button / Ctrl+S) and save-on-leave: nothing typed is lost */
async function saveNow() { if (document.activeElement?.matches?.('input,textarea,select')) document.activeElement.dispatchEvent(new Event('change', { bubbles: true }));
  if (saveT) { clearTimeout(saveT); saveT = null; if (cur) touch(cur); persist(); }
  if (!apiOn()) { setStatus(); toast('Saved in this browser', 'ok'); return true; }
  if (flushing) await new Promise(r => { const t = setInterval(() => { if (!flushing) { clearInterval(t); r(); } }, 100); });
  await flush(); if (cur && PENDING.has(cur.id) && online !== false) await flush();
  const ok = !(cur && PENDING.has(cur.id)); setStatus(); toast(ok ? `Saved to CRM${cur?.code ? ' — ' + cur.code : ''}` : 'Not saved yet — server offline; it will retry automatically', ok ? 'ok' : 'err'); return ok; }
function flushOnLeave() { if (saveT) { clearTimeout(saveT); saveT = null; if (cur) touch(cur); } persist(); if (apiOn() && PENDING.size) { UNLOADING = true; flush(); } }
window.addEventListener('pagehide', flushOnLeave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnLeave(); });
window.addEventListener('beforeunload', e => { if (saveT || (apiOn() && PENDING.size)) { flushOnLeave(); e.preventDefault(); e.returnValue = ''; } });
async function flush(force = false) {
  if (!apiOn() || flushing || !PENDING.size) return;
  flushing = true; EDITED_DURING = false; clearTimeout(flushT);
  try {
    const ids = [...PENDING];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200).map(id => ORGS[id]).filter(Boolean), sent = Object.fromEntries(chunk.map(o => [o.id, EDITS[o.id] || 0]));
      if (!chunk.length) { ids.slice(i, i + 200).forEach(id => PENDING.delete(id)); continue; }
      try {
        const r = await api('POST', '/crm/orgs/bulk', { records: chunk, versions: Object.fromEntries(chunk.map(o => [o.id, VERS[o.id] ?? null])), force });
        (r.results || []).forEach(x => { if (x.conflict) { PENDING.delete(x.id); toast(`${ORGS[x.id]?.name || x.id} was changed by someone else — reloaded the server version`, 'err'); if (x.record) ORGS[x.id] = x.record; VERS[x.id] = x.version; if (cur?.id === x.id) { cur = ORGS[x.id]; if (view === 'org') renderOrg(); } return; }
          if (x.error) { PENDING.delete(x.id); toast(x.error, 'err'); return; }
          VERS[x.id] = x.version; if (x.code && ORGS[x.id] && ORGS[x.id].code !== x.code) { ORGS[x.id].code = x.code; if (cur?.id === x.id) $('#o-code') && ($('#o-code').textContent = x.code); } if ((EDITS[x.id] || 0) === sent[x.id]) PENDING.delete(x.id); });
        online = true;
      } catch (e) { if (e.status && e.status < 500) { chunk.forEach(o => PENDING.delete(o.id)); toast('Server rejected: ' + e.message, 'err'); } else { online = false; break; } }
    }
  } finally { flushing = false; persist(); setStatus(); if (PENDING.size) { if (online !== false && EDITED_DURING) flushT = setTimeout(() => flush(), 300); else flushT = setTimeout(() => flush(), 30000); } }
}
async function syncFromServer(quiet) {
  if (!apiOn()) return false;
  try { const j = await api('GET', '/crm/orgs'); const seen = new Set();
    for (const it of j.items || []) { seen.add(it.id); if (PENDING.has(it.id)) continue; ORGS[it.id] = it.record; VERS[it.id] = it.version; }
    for (const id in ORGS) if (!seen.has(id) && !PENDING.has(id) && VERS[id] != null) delete ORGS[id];
    online = true; persist(); setStatus(); if (!quiet) toast(`Loaded ${(j.items || []).length} companies from PostgreSQL`, 'ok'); return true;
  } catch (e) { online = false; setStatus(); if (!quiet) toast("Cannot reach the server — working from this browser's copy", 'err'); return false; }
}
function newOrg(seed = {}) {
  const o = { id: uid(), code: seed.code !== undefined || apiOn() ? '' : localCode(), name: '', types: [], status: 'Prospect', rating: '', owner: S.me || '', country: '', modes: [], tags: [], comp: {}, contacts: [], acts: [], created: today(), updated: new Date().toISOString(), ...seed };
  o.comp = o.comp || {}; return o;
}
const getV = (o, k) => (k in (o.comp || {}) ? o.comp[k] : o[k]);
const COMPKEYS = new Set(D.FIELDS.filter(f => f.group === 'Compliance' || ['equipment', 'fleet_size', 'hazmat', 'temp_ctrl', 'sqft', 'network', 'w9', 'contract_no', 'contract_exp'].includes(f.key)).map(f => f.key));
function setV(o, k, v) { if (COMPKEYS.has(k)) { o.comp = o.comp || {}; o.comp[k] = v; } else o[k] = v; }

/* ======================= compliance & data quality ======================= */
function issuesFor(o, all) {
  const I = [], add = (lv, msg, field) => I.push({ lv, msg, field });
  if (!o.name) add('e', 'Company name missing', 'name');
  if (!(o.types || []).length) add('e', 'No company type set', 'types');
  (o.types || []).forEach(t => (D.REQUIRED[t] || []).forEach(k => { if (!getV(o, k)) add('w', `${typeName(t)}: ${D.byKey[k].label} missing`, k); }));
  [['insurance_exp', 'Insurance certificate'], ['contract_exp', 'Contract / agreement']].forEach(([k, l]) => { const v = getV(o, k); if (!v) return; const d = daysTo(v);
    if (d < 0) add('e', `${l} expired ${fmtD(v)}`, k); else if (d <= (+S.alertDays || 30)) add('w', `${l} expires in ${d} day(s)`, k); });
  if (o.email && !EMAIL_RE.test(o.email)) add('w', 'General email looks invalid', 'email');
  (o.contacts || []).forEach(c => { if (c.email && !EMAIL_RE.test(c.email)) add('w', `Contact ${c.name || ''}: email looks invalid`, null); });
  if (!(o.contacts || []).length && !o.email && !o.phone) add('w', 'No contact person, email or phone', null);
  if (!o.country) add('i', 'Country not set', 'country');
  if (isVendor(o) && o.status === 'Active' && !getV(o, 'w9') && /^(us|usa|united states)$/i.test(o.country || '')) add('i', 'US vendor: W-9 not marked on file', 'w9');
  const last = lastActivity(o); if (o.status === 'Active' && (o.types || []).includes('CUSTOMER') && (!last || (Date.now() - new Date(last)) / 864e5 > (+S.staleDays || 90))) add('i', `No activity for ${last ? Math.round((Date.now() - new Date(last)) / 864e5) + ' days' : 'ever'} — follow up`, null);
  if (all) { const dup = duplicatesOf(o, all); if (dup.length) add('w', `Possible duplicate of ${dup.map(d => d.name + (d.code ? ` (${d.code})` : '')).join(', ')}`, null); }
  return I;
}
const lastActivity = o => (o.acts || []).map(a => a.at).filter(Boolean).sort().pop() || null;
function lev(a, b) { if (a === b) return 0; const m = a.length, n = b.length; if (!m || !n) return m || n; let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }
const sim = (a, b) => { if (!a || !b) return 0; return 1 - lev(a, b) / Math.max(a.length, b.length); };
function duplicatesOf(o, list) {
  const n = normName(o.name), dom = (o.email || o.website || '').toLowerCase().replace(/^.*@/, '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
  return list.filter(x => x.id !== o.id && x.status !== 'Archived' && (
    (n && normName(x.name) === n) || (n.length > 5 && sim(n, normName(x.name)) >= 0.88) ||
    ['tax_id', 'scac', 'usdot', 'fmc', 'iata'].some(k => { const a = String(getV(o, k) || '').trim().toUpperCase(), b = String(getV(x, k) || '').trim().toUpperCase(); return a && a === b; }) ||
    (dom && !FREE_MAIL.test('@' + dom) && dom.includes('.') && (x.email || x.website || '').toLowerCase().includes(dom) && sim(n, normName(x.name)) > 0.5)));
}
const orgList = () => Object.values(ORGS).filter(o => !o.deleted);
function alertsAll() { const L = orgList(), out = []; L.forEach(o => issuesFor(o).forEach(i => { if (i.lv !== 'i' || /follow up/.test(i.msg)) out.push({ o, ...i }); })); return out; }

/* ======================= normalisation ======================= */
const COUNTRY = { us: 'United States', usa: 'United States', 'u.s.': 'United States', 'u.s.a.': 'United States', 'united states of america': 'United States', america: 'United States', ae: 'United Arab Emirates', uae: 'United Arab Emirates', 'u.a.e.': 'United Arab Emirates', in: 'India', ind: 'India', cn: 'China', prc: 'China', 'p.r. china': 'China', hk: 'Hong Kong', gb: 'United Kingdom', uk: 'United Kingdom', 'great britain': 'United Kingdom', england: 'United Kingdom', de: 'Germany', deu: 'Germany', fr: 'France', es: 'Spain', it: 'Italy', nl: 'Netherlands', holland: 'Netherlands', be: 'Belgium', sa: 'Saudi Arabia', ksa: 'Saudi Arabia', qa: 'Qatar', om: 'Oman', kw: 'Kuwait', bh: 'Bahrain', sg: 'Singapore', my: 'Malaysia', th: 'Thailand', vn: 'Vietnam', jp: 'Japan', kr: 'South Korea', korea: 'South Korea', tw: 'Taiwan', au: 'Australia', ca: 'Canada', mx: 'Mexico', br: 'Brazil', co: 'Colombia', cl: 'Chile', pe: 'Peru', pa: 'Panama', do: 'Dominican Republic', jm: 'Jamaica', gt: 'Guatemala', cr: 'Costa Rica', ec: 'Ecuador', pk: 'Pakistan', bd: 'Bangladesh', lk: 'Sri Lanka', tr: 'Turkey', turkiye: 'Turkey', eg: 'Egypt', za: 'South Africa', ng: 'Nigeria', ke: 'Kenya' };
const normCountry = s => { const v = String(s || '').trim(); if (!v) return ''; return COUNTRY[v.toLowerCase()] || v.replace(/\b\w/g, c => c.toUpperCase()).replace(/\b(Of|And|The)\b/g, w => w.toLowerCase()); };
const SUFFIX = /\b(llc|inc|ltd|llp|lp|plc|gmbh|fzco|fze|fzc|co|corp|pvt|sa|sas|srl|bv|nv|ag|spa|dmcc|wll)\b(\.?)/gi;
const SUFX = { llc: 'LLC', inc: 'Inc', ltd: 'Ltd', llp: 'LLP', lp: 'LP', plc: 'PLC', gmbh: 'GmbH', fzco: 'FZCO', fze: 'FZE', fzc: 'FZC', co: 'Co', corp: 'Corp', pvt: 'Pvt', sa: 'SA', sas: 'SAS', srl: 'SRL', bv: 'BV', nv: 'NV', ag: 'AG', spa: 'SpA', dmcc: 'DMCC', wll: 'WLL' };
const normCompany = s => { const v = String(s || '').trim().replace(/\s+/g, ' '); if (!v) return v; const caps = v === v.toUpperCase() && /[A-Z]{4,}/.test(v); const t = caps ? v.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : v; return t.replace(SUFFIX, (m, w, dot) => (SUFX[w.toLowerCase()] || w) + dot); };
const normPhone = (s, country) => { let v = String(s || '').trim(); if (!v) return v; const plus = v.startsWith('+'); const d = v.replace(/[^\d]/g, ''); if (plus) return v.replace(/\s+/g, ' '); if (/united states|canada/i.test(country || '') && d.length === 10) return '+1 ' + d.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'); if (d.length === 11 && d[0] === '1') return '+1 ' + d.slice(1).replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'); return v; };
function normalizeProposals(o) {
  const P = [], prop = (k, from, to, label) => { if (to != null && String(to) !== String(from ?? '') && String(to).trim() !== '') P.push({ k, from, to, label }); };
  prop('name', o.name, normCompany(o.name), 'Company name');
  prop('country', o.country, normCountry(o.country), 'Country');
  prop('phone', o.phone, normPhone(o.phone, normCountry(o.country)), 'Phone');
  if (o.email) prop('email', o.email, o.email.trim().toLowerCase(), 'Email');
  if (!o.website) { const em = o.email || (o.contacts || []).map(c => c.email).find(Boolean); if (em && !FREE_MAIL.test(em) && em.includes('@')) prop('website', '', 'www.' + em.split('@')[1].toLowerCase(), 'Website (from email domain)'); }
  ['scac', 'iata', 'mc', 'usdot', 'fmc', 'filer_code'].forEach(k => { const v = getV(o, k); if (v) prop(k, v, String(v).trim().toUpperCase().replace(/\s+/g, k === 'iata' ? ' ' : ''), D.byKey[k].label); });
  if (o.website) prop('website', o.website, o.website.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '').toLowerCase(), 'Website');
  return P;
}

/* ======================= views & rendering ======================= */
function show(v, opts = {}) {
  view = v; $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  document.body.classList.toggle('wide', ['orgs', 'contacts', 'acts', 'import', 'reports', 'settings'].includes(v));
  $$('.nav a[data-nav]').forEach(a => a.classList.toggle('act', a.dataset.nav === v || (v === 'org' && a.dataset.nav === 'orgs')));
  if (v === 'dash') renderDash(); if (v === 'orgs') { if (opts.filter) { dirFilter = opts.filter; applyDirFilterUI(); } renderDir(); }
  if (v === 'contacts') renderContacts(); if (v === 'acts') renderActs(); if (v === 'reports') renderReports(); if (v === 'settings') renderSettings(); if (v === 'org') renderOrg();
  if (!opts.keepScroll) window.scrollTo({ top: 0 }); refreshCounts();
}
function refreshCounts() { const L = orgList(); $('#cnt-orgs').textContent = L.length; const od = L.flatMap(o => (o.acts || []).filter(a => a.type === 'Task' && !a.done && a.due && a.due < today())).length; const c = $('#cnt-acts'); c.textContent = od; c.hidden = !od; }
const pill = (t, cls = '') => `<span class="pill ${cls}">${esc(t)}</span>`;
const statusCls = s => ({ Active: 'ok', Prospect: 'blue', Onboarding: 'blue', 'On hold': 'warn', Blacklisted: 'bad', Archived: '' }[s] || '');
const stars = r => r ? '★'.repeat(Math.max(0, Math.min(5, +r))) + '<span style="opacity:.25">' + '★'.repeat(5 - Math.max(0, Math.min(5, +r))) + '</span>' : '<span class="hint">—</span>';
const primary = o => (o.contacts || []).find(c => c.primary) || (o.contacts || [])[0] || null;

function renderDash() {
  const L = orgList(), AL = alertsAll(), vend = L.filter(isVendor), cust = L.filter(o => (o.types || []).includes('CUSTOMER'));
  const tasks = L.flatMap(o => (o.acts || []).filter(a => a.type === 'Task' && !a.done).map(a => ({ o, a })));
  const overdue = tasks.filter(x => x.a.due && x.a.due < today());
  const clean = L.filter(o => !issuesFor(o).some(i => i.lv !== 'i')).length;
  const month = today().slice(0, 7), added = L.filter(o => (o.created || '').startsWith(month)).length;
  const K = [['Companies', L.length], ['Customers', cust.length], ['Vendors', vend.length], ['Active', L.filter(o => o.status === 'Active').length], ['Compliance alerts', AL.filter(a => a.lv !== 'i').length, AL.some(a => a.lv === 'e') ? 'badk' : ''], ['Overdue tasks', overdue.length, overdue.length ? 'warnk' : ''], ['Added this month', added], ['Data quality', L.length ? Math.round(clean / L.length * 100) + '%' : '—']];
  $('#d-kpis').innerHTML = K.map(([k, v, c]) => `<div class="kpi ${c || ''}"><small>${k}</small><strong>${v}</strong></div>`).join('');
  $('#d-types').innerHTML = D.TYPES.map(t => { const n = L.filter(o => (o.types || []).includes(t.k)).length; return `<button class="tile ${n ? '' : 'zero'}" data-ftype="${t.k}"><strong>${n}</strong><span>${esc(t.n)}</span></button>`; }).join('');
  const att = AL.filter(a => a.lv !== 'i').sort((a, b) => (a.lv === 'e' ? 0 : 1) - (b.lv === 'e' ? 0 : 1)).slice(0, 12);
  $('#d-alerts').innerHTML = att.length ? att.map(a => `<div class="iss ${a.lv}"><b>!</b><div style="flex:1"><a data-oid="${esc(a.o.id)}">${esc(a.o.name || '(no name)')}</a> — ${esc(a.msg)}</div></div>`).join('') : '<div class="empty">No compliance alerts. 👍</div>';
  const up = tasks.sort((a, b) => (a.a.due || '9') > (b.a.due || '9') ? 1 : -1).slice(0, 10);
  $('#d-tasks').innerHTML = up.length ? up.map(({ o, a }) => `<div class="task ${a.due && a.due < today() ? 'od' : ''}"><input type="checkbox" data-done="${esc(o.id)}|${esc(a.id)}" aria-label="Mark done"><div style="flex:1"><b>${esc(a.subject)}</b><small><a data-oid="${esc(o.id)}">${esc(o.name)}</a>${a.due ? ' · due ' + fmtD(a.due) : ''}</small></div></div>`).join('') : '<div class="empty">No open tasks.</div>';
  $('#d-suggest').innerHTML = followUps(8).map(s => `<li>${s}</li>`).join('') || '<li>Nothing urgent — great job.</li>';
}
function followUps(max = 10) {
  const L = orgList(), out = [];
  L.forEach(o => { [['insurance_exp', 'insurance certificate'], ['contract_exp', 'contract']].forEach(([k, l]) => { const v = getV(o, k); const d = daysTo(v); if (v && d <= (+S.alertDays || 30)) out.push([d, `<a data-oid="${esc(o.id)}">${esc(o.name)}</a>: ${l} ${d < 0 ? 'expired' : 'expires in ' + d + ' d'} — request renewal <a data-draft="${esc(o.id)}|renewal">draft email</a>`]); }); });
  L.filter(o => o.status === 'Prospect' && !(o.acts || []).length).slice(0, 5).forEach(o => out.push([5, `<a data-oid="${esc(o.id)}">${esc(o.name)}</a>: prospect never contacted — log a first call`]));
  L.filter(o => o.status === 'Onboarding').forEach(o => { const miss = (o.types || []).flatMap(t => D.REQUIRED[t] || []).filter(k => !getV(o, k)); if (miss.length || (isVendor(o) && !getV(o, 'w9'))) out.push([3, `<a data-oid="${esc(o.id)}">${esc(o.name)}</a>: onboarding — ${miss.length ? 'missing ' + miss.map(k => D.byKey[k].label).join(', ') : 'W-9 not on file'} <a data-draft="${esc(o.id)}|onboarding">request documents</a>`]); });
  L.filter(o => (o.types || []).includes('CUSTOMER') && o.status === 'Active').forEach(o => { const l = lastActivity(o), d = l ? (Date.now() - new Date(l)) / 864e5 : 999; if (d > (+S.staleDays || 90)) out.push([20, `<a data-oid="${esc(o.id)}">${esc(o.name)}</a>: no contact for ${l ? Math.round(d) + ' days' : 'a long time'} — <a data-draft="${esc(o.id)}|checkin">check-in email</a>`]); });
  return out.sort((a, b) => a[0] - b[0]).slice(0, max).map(x => x[1]);
}
/* directory */
function dirRows() {
  const f = dirFilter, q = (f.q || '').toLowerCase();
  return orgList().filter(o => {
    if (!f.archived && o.status === 'Archived') return false;
    if (q && !`${o.code} ${o.name} ${o.legal} ${o.city} ${o.state} ${o.country} ${o.email} ${o.lanes} ${(o.tags || []).join(' ')} ${(o.contacts || []).map(c => c.name + ' ' + c.email).join(' ')} ${Object.values(o.comp || {}).join(' ')}`.toLowerCase().includes(q)) return false;
    if (f.type && !(o.types || []).includes(f.type)) return false; if (f.group === 'vendors' && !isVendor(o)) return false;
    if (f.status && o.status !== f.status) return false; if (f.country && o.country !== f.country) return false; if (f.owner && o.owner !== f.owner) return false;
    if (f.mode && !(o.modes || []).includes(f.mode)) return false; if (f.batch && o.import_batch !== f.batch) return false; if (f.ids && !f.ids.includes(o.id)) return false;
    if (f.alerts && !issuesFor(o).some(i => i.lv !== 'i')) return false;
    return true;
  }).sort((a, b) => { const g = o => sortK === 'contact' ? (primary(o)?.name || '') : sortK === 'last' ? (lastActivity(o) || '') : sortK === 'types' ? (o.types || []).join() : (o[sortK] ?? ''); const x = g(a), y = g(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sortD; });
}
function applyDirFilterUI() { $('#f-q').value = dirFilter.q || ''; $('#f-type').value = dirFilter.group === 'vendors' ? '__V' : dirFilter.type || ''; $('#f-status').value = dirFilter.status || ''; $('#f-country').value = dirFilter.country || ''; $('#f-owner').value = dirFilter.owner || ''; $('#f-mode').value = dirFilter.mode || ''; $('#f-alerts').checked = !!dirFilter.alerts; $('#f-chip').innerHTML = dirFilter.batch ? `${pill('Import ' + dirFilter.batch, 'blue')} <a data-clear-batch>clear</a>` : dirFilter.ids ? `${pill('AI search results (' + dirFilter.ids.length + ')', 'blue')} <a data-clear-batch>clear</a>` : ''; }
function renderDir() {
  const L = orgList();
  const fill = (sel, vals, label) => { const v = $(sel).value; $(sel).innerHTML = `<option value="">${label}</option>` + vals.map(x => `<option>${esc(x)}</option>`).join(''); $(sel).value = v; };
  fill('#f-country', [...new Set(L.map(o => o.country).filter(Boolean))].sort(), 'All countries');
  fill('#f-owner', [...new Set([...owners(), ...L.map(o => o.owner).filter(Boolean)])].sort(), 'All owners');
  const rows = dirRows(), show = rows.slice(0, 500);
  $('#d-count').textContent = `${rows.length} of ${L.length} companies${rows.length > 500 ? ' — showing first 500, refine filters' : ''}`;
  $('#dbody').innerHTML = show.length ? show.map(o => { const p = primary(o), al = issuesFor(o).filter(i => i.lv !== 'i');
    return `<tr data-oid="${esc(o.id)}" class="${selected.has(o.id) ? 'sel' : ''}"><td><input type="checkbox" data-sel="${esc(o.id)}" ${selected.has(o.id) ? 'checked' : ''} aria-label="Select"></td><td class="mono">${esc(o.code || '…')}</td><td><b class="lnk">${esc(o.name || '(no name)')}</b>${o.legal && o.legal !== o.name ? `<small class="hint" style="display:block">${esc(o.legal)}</small>` : ''}</td>
<td>${(o.types || []).map(t => `<span class="tp">${esc(typeName(t))}</span>`).join('')}</td><td>${esc([o.city, o.country].filter(Boolean).join(', '))}</td><td>${p ? esc(p.name) + `<small class="hint" style="display:block">${esc(p.email || p.phone || '')}</small>` : `<small class="hint">${esc(o.email || o.phone || '—')}</small>`}</td>
<td>${pill(o.status || '—', statusCls(o.status))}</td><td class="stars">${stars(o.rating)}</td><td>${al.length ? `<span class="pill ${al.some(a => a.lv === 'e') ? 'bad' : 'warn'}" title="${esc(al.map(a => a.msg).join('\n'))}">${al.length}</span>` : '<span class="pill ok">✓</span>'}</td><td>${fmtD(lastActivity(o)) || '<span class="hint">—</span>'}</td></tr>`; }).join('')
    : `<tr><td colspan="10"><div class="empty">No companies match. <a data-act="new">Add a company</a> or <a data-nav="import">import a CSV / Excel file</a>.</div></td></tr>`;
  $('#bulkbar').hidden = !selected.size; $('#bulk-n').textContent = selected.size;
}
/* org detail */
function fieldHTML(fd, o) {
  const v = getV(o, fd.key) ?? '', id = 'fo-' + fd.key, req = fd.req ? '<b>*</b>' : '';
  if (fd.key === 'types') return `<div class="f full"><span>Company type(s)<b>*</b></span><div class="chipsel">${D.TYPES.map(t => `<label class="cs"><input type="checkbox" data-otype="${t.k}" ${(o.types || []).includes(t.k) ? 'checked' : ''}><span>${esc(t.n)}</span></label>`).join('')}</div></div>`;
  if (fd.key === 'modes') return `<div class="f full"><span>${fd.label}</span><div class="chipsel">${D.MODES.map(m => `<label class="cs"><input type="checkbox" data-omode="${m}" ${(o.modes || []).includes(m) ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div></div>`;
  if (fd.type === 'bool') return `<label class="chk"><input type="checkbox" data-o="${fd.key}" ${v ? 'checked' : ''}><span>${fd.label}</span></label>`;
  if (fd.type === 'select') return `<label class="f"><span>${fd.label}${req}</span><select data-o="${fd.key}">${fd.options.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
  if (fd.key === 'owner') return `<label class="f"><span>${fd.label}</span><input data-o="owner" list="ownerlist" value="${esc(v)}"></label>`;
  if (fd.key === 'country') return `<label class="f"><span>${fd.label}</span><input data-o="country" list="countrylist" value="${esc(v)}"></label>`;
  if (fd.type === 'textarea') return `<label class="f full"><span>${fd.label}</span><textarea data-o="${fd.key}" rows="3">${esc(v)}</textarea></label>`;
  if (fd.type === 'list') return `<label class="f"><span>${fd.label}</span><input data-o="${fd.key}" data-list value="${esc((Array.isArray(v) ? v : []).join('; '))}" placeholder="${esc(fd.ph || 'separate with ;')}"></label>`;
  const t = fd.type === 'date' ? 'date' : fd.type === 'number' ? 'number' : fd.type === 'email' ? 'email' : 'text';
  const al = (fd.key === 'insurance_exp' || fd.key === 'contract_exp') && v ? (daysTo(v) < 0 ? '<small class="hint" style="color:var(--danger)">Expired</small>' : daysTo(v) <= (+S.alertDays || 30) ? `<small class="hint" style="color:var(--warn)">Expires in ${daysTo(v)} d</small>` : '') : '';
  return `<label class="f ${fd.key === 'lanes' || fd.key === 'address' ? 'span2' : ''}"><span>${fd.label}${req}</span><input type="${t}" data-o="${fd.key}" value="${esc(v)}" placeholder="${esc(fd.ph || '')}">${al}</label>`;
}
function renderOrg() {
  const o = cur; if (!o) return show('orgs');
  $('#o-name').textContent = o.name || 'New company'; saveBtn(); $('#o-code').textContent = o.code || 'code on save';
  $('#o-pills').innerHTML = (o.types || []).map(t => `<span class="tp">${esc(typeName(t))}</span>`).join('') + ' ' + pill(o.status || '', statusCls(o.status));
  $$('.otab').forEach(b => b.classList.toggle('act', b.dataset.tab === tab));
  $('#t-contacts').textContent = (o.contacts || []).length; $('#t-acts').textContent = (o.acts || []).length;
  $$('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== tab);
  if (tab === 'profile') {
    const types = o.types || [];
    $('#o-groups').innerHTML = D.GROUPS.map(g => {
      const fs = D.FIELDS.filter(f => f.group === g && !f.contact && (showAll || g !== 'Compliance' && g !== 'Capabilities' || !types.length || f.types.some(t => types.includes(t))));
      if (!fs.length) return '';
      return `<section class="card"><h2>${g === 'Compliance' ? '🛡️ ' : ''}${g}${g === 'Compliance' ? ` <span class="hint" style="font-weight:400">— fields for ${types.length ? types.map(typeName).join(', ') : 'all types'}</span>` : ''}</h2><div class="g g4">${fs.map(f => fieldHTML(f, o)).join('')}</div></section>`;
    }).join('');
    $('#o-issues').innerHTML = issuesFor(o, orgList()).map(i => `<div class="iss ${i.lv}"><b>${i.lv === 'i' ? 'i' : '!'}</b><div style="flex:1">${esc(i.msg)}</div>${i.field ? `<a data-ofix="${i.field}">Fix</a>` : ''}</div>`).join('') || '<div class="iss i"><b>✓</b><div>No issues found.</div></div>';
  }
  if (tab === 'contacts') {
    $('#o-contacts').innerHTML = (o.contacts || []).length ? `<div class="tw"><table class="lt ctab"><thead><tr><th style="width:44px">Main</th><th>Name</th><th>Title</th><th>Department</th><th>Email</th><th>Phone</th><th>Mobile / WhatsApp</th><th style="width:76px"></th></tr></thead><tbody>${o.contacts.map(c => `<tr data-cid="${esc(c.id)}"><td><input type="radio" name="primary" data-cprim ${c.primary ? 'checked' : ''} aria-label="Primary"></td>${['name', 'title', 'dept', 'email', 'phone', 'mobile'].map(k => `<td><input class="tin" data-c="${k}" value="${esc(c[k])}"></td>`).join('')}<td><a class="btn btn-s" ${c.email ? `href="mailto:${esc(c.email)}"` : ''} title="Email">✉</a> <button class="rm" data-act="c-del" title="Remove">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No contacts yet. Add the people you deal with — booking desk, pricing, accounts, operations.</div>';
  }
  if (tab === 'acts') {
    $('#a-contact').innerHTML = '<option value="">— contact —</option>' + (o.contacts || []).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    const acts = [...(o.acts || [])].sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    $('#o-acts').innerHTML = acts.length ? acts.map(a => `<div class="act ${a.type === 'Task' && !a.done && a.due && a.due < today() ? 'od' : ''}" data-aid="${esc(a.id)}"><span class="aic">${{ Note: '📝', Call: '📞', Email: '✉️', Meeting: '🤝', Task: '☑️' }[a.type] || '•'}</span><div style="flex:1"><div><b>${esc(a.subject || a.type)}</b> ${a.type === 'Task' ? (a.done ? pill('Done', 'ok') : pill(a.due ? 'Due ' + fmtD(a.due) : 'Open', a.due && a.due < today() ? 'bad' : 'blue')) : ''}</div>${a.body ? `<div class="abody">${esc(a.body)}</div>` : ''}<small class="hint">${esc(a.type)} · ${fmtDT(a.at)}${a.by ? ' · ' + esc(a.by) : ''}${a.contact ? ' · with ' + esc((o.contacts || []).find(c => c.id === a.contact)?.name || '') : ''}</small></div>${a.type === 'Task' ? `<label class="chk" style="min-height:0"><input type="checkbox" data-adone ${a.done ? 'checked' : ''}><span>Done</span></label>` : ''}<button class="rm" data-act="a-del" title="Delete">✕</button></div>`).join('') : '<div class="empty">No activity yet. Log calls, emails, meetings and tasks to keep the whole team in the picture.</div>';
  }
  if (tab === 'jobs') renderJobs();
}
async function loadJobs() {
  if (JOBS) return JOBS;
  let Q = Object.values(LS.get('mgl_files', {})), B = Object.values(LS.get('mgl_bookings', {}));
  if (apiOn()) { try { Q = (await api('GET', '/quotations')).items.map(x => x.record); } catch (e) {} try { B = (await api('GET', '/bookings')).items.map(x => x.record); } catch (e) {} }
  return (JOBS = { Q, B });
}
async function renderJobs() {
  const o = cur, n = normName(o.name); $('#o-jobs').innerHTML = '<div class="hint">Loading…</div>';
  const { Q, B } = await loadJobs(); if (cur !== o) return;
  const rows = [];
  Q.forEach(q => { if (n && normName(q.client?.company) === n) rows.push({ ref: q.ref, kind: 'Quotation', status: q.quote?.status, lane: `${q.quote?.pol || '—'} → ${q.quote?.pod || '—'}`, mode: q.quote?.mode, date: q.quote?.date }); });
  B.forEach(b => { const f = b.form || {}, parties = [f.shipper, f.consignee, f.notify].map(x => normName(String(x || '').split('\n')[0])); const carriers = (f.carriers || []).map(normName);
    if (n && (parties.includes(n) || carriers.includes(n) || carriers.some(c => c && n.startsWith(c)))) rows.push({ ref: b.ref, kind: parties.includes(n) ? 'Booking (party)' : 'Booking (carrier)', status: b.status, lane: `${f.pol || f.receipt || '—'} → ${f.pod || f.delivery || '—'}`, mode: f.mode, date: b.created }); });
  $('#o-jobs').innerHTML = rows.length ? `<table class="rp sm"><thead><tr><th>MGL Ref</th><th>Module</th><th>Mode</th><th>Lane</th><th>Status</th><th>Date</th></tr></thead><tbody>${rows.sort((a, b) => b.ref.localeCompare(a.ref)).map(r => `<tr><td class="mono"><b>${esc(r.ref)}</b></td><td>${esc(r.kind)}</td><td>${esc(r.mode || '')}</td><td>${esc(r.lane)}</td><td>${pill(r.status || '—')}</td><td>${fmtD(r.date)}</td></tr>`).join('')}</tbody></table><p class="hint">Matched by company name with the Freight Quotation and Booking modules (same MGL Ref).</p>` : '<div class="empty">No quotations or bookings found under this company name yet.</div>';
}
function openOrg(id, t = 'profile') { if (!ORGS[id]) return; cur = ORGS[id]; tab = t; showAll = false; show('org'); }
/* contacts & activities views */
function renderContacts() {
  const q = ($('#c-q').value || '').toLowerCase(), tp = $('#c-type').value;
  const rows = orgList().filter(o => o.status !== 'Archived' && (!tp || (o.types || []).includes(tp))).flatMap(o => (o.contacts || []).map(c => ({ o, c }))).filter(({ o, c }) => !q || `${c.name} ${c.title} ${c.dept} ${c.email} ${c.phone} ${c.mobile} ${o.name}`.toLowerCase().includes(q)).sort((a, b) => (a.c.name || '').localeCompare(b.c.name || ''));
  $('#c-count').textContent = `${rows.length} contacts`;
  $('#cbody').innerHTML = rows.slice(0, 1000).map(({ o, c }) => `<tr><td><b>${esc(c.name)}</b>${c.primary ? ' ' + pill('main', 'blue') : ''}</td><td>${esc(c.title)}</td><td><a data-oid="${esc(o.id)}">${esc(o.name)}</a><small class="hint" style="display:block">${(o.types || []).map(typeName).join(', ')}</small></td><td>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}</td><td>${esc(c.phone)}</td><td>${esc(c.mobile)}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">No contacts.</div></td></tr>';
}
function renderActs() {
  const f = $('#a-filter').value, rows = orgList().flatMap(o => (o.acts || []).map(a => ({ o, a }))).filter(({ a }) => f === 'open' ? a.type === 'Task' && !a.done : f === 'overdue' ? a.type === 'Task' && !a.done && a.due && a.due < today() : f === 'tasks' ? a.type === 'Task' : true)
    .sort((x, y) => f === 'open' || f === 'overdue' ? (x.a.due || '9').localeCompare(y.a.due || '9') : (y.a.at || '').localeCompare(x.a.at || ''));
  $('#abody').innerHTML = rows.slice(0, 500).map(({ o, a }) => `<tr><td>${a.type === 'Task' ? `<input type="checkbox" data-done="${esc(o.id)}|${esc(a.id)}" ${a.done ? 'checked' : ''} aria-label="Done">` : ''}</td><td>${esc(a.type)}</td><td><b>${esc(a.subject)}</b>${a.body ? `<small class="hint" style="display:block">${esc(a.body.slice(0, 120))}</small>` : ''}</td><td><a data-oid="${esc(o.id)}">${esc(o.name)}</a></td><td>${a.due ? `<span style="color:${!a.done && a.due < today() ? 'var(--danger)' : ''}">${fmtD(a.due)}</span>` : ''}</td><td>${esc(a.by || '')}</td><td>${fmtDT(a.at)}</td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">Nothing here.</div></td></tr>';
}
/* reports */
function bars(data, max) { const m = max || Math.max(1, ...data.map(d => d[1])); return `<div class="bars">${data.map(([k, v]) => `<div class="brow"><span>${esc(k)}</span><div class="btrack"><b style="width:${v / m * 100}%"></b></div><em>${v}</em></div>`).join('')}</div>`; }
function renderReports() {
  const L = orgList().filter(o => o.status !== 'Archived'), AL = alertsAll();
  const byType = D.TYPES.map(t => [t.s, L.filter(o => (o.types || []).includes(t.k)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const cn = {}; L.forEach(o => { if (o.country) cn[o.country] = (cn[o.country] || 0) + 1; });
  const byCountry = Object.entries(cn).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const byStatus = D.STATUS.map(s => [s, L.filter(o => o.status === s).length]).filter(x => x[1]);
  $('#r-type').innerHTML = byType.length ? bars(byType) : '<div class="empty">No data</div>';
  $('#r-country').innerHTML = byCountry.length ? bars(byCountry) : '<div class="empty">No data</div>';
  $('#r-status').innerHTML = byStatus.length ? bars(byStatus) : '<div class="empty">No data</div>';
  const exp = L.flatMap(o => [['insurance_exp', 'Insurance'], ['contract_exp', 'Contract']].map(([k, l]) => ({ o, l, v: getV(o, k) })).filter(x => x.v && daysTo(x.v) <= 60)).sort((a, b) => a.v.localeCompare(b.v));
  $('#r-exp').innerHTML = exp.length ? `<table class="rp sm"><thead><tr><th>Company</th><th>Type</th><th>Document</th><th>Expiry</th><th>Status</th></tr></thead><tbody>${exp.map(x => `<tr><td><a data-oid="${esc(x.o.id)}">${esc(x.o.name)}</a></td><td>${(x.o.types || []).map(typeName).join(', ')}</td><td>${esc(x.l)}</td><td>${fmtD(x.v)}</td><td>${daysTo(x.v) < 0 ? pill('Expired', 'bad') : pill(daysTo(x.v) + ' days', 'warn')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No insurance or contract expiring in the next 60 days.</div>';
  const cat = m => /expired/i.test(m) ? 'Expired insurance / contract' : /expires in/i.test(m) ? 'Insurance / contract expiring soon' : /duplicate/i.test(m) ? 'Possible duplicate' : /email looks invalid/i.test(m) ? 'Invalid email address' : /No contact person/i.test(m) ? 'No contact person / email / phone' : /No activity/i.test(m) ? 'Customer with no recent activity' : /No company type/i.test(m) ? 'Company type not set' : /missing/i.test(m) ? m.replace(/^.*?: /, '').replace(/ missing$/, '') + ' missing' : m;
  const dq = {}; AL.forEach(a => { const k = cat(a.msg); dq[k] = (dq[k] || 0) + 1; });
  $('#r-dq').innerHTML = Object.keys(dq).length ? bars(Object.entries(dq).sort((a, b) => b[1] - a[1]).slice(0, 10)) : '<div class="empty">No data-quality issues.</div>';
  $('#r-ins').innerHTML = crmInsights().map(x => `<li>${esc(x)}</li>`).join('');
  $('#r-ai-out').innerHTML = '';
}
function crmInsights() {
  const L = orgList().filter(o => o.status !== 'Archived'), out = [];
  if (!L.length) return ['No companies yet — import your vendor and customer lists to get insights.'];
  const vend = L.filter(isVendor), cust = L.filter(o => (o.types || []).includes('CUSTOMER'));
  out.push(`${L.length} companies: ${cust.length} customers and ${vend.length} vendors across ${new Set(L.flatMap(o => o.types || [])).size} types and ${new Set(L.map(o => o.country).filter(Boolean)).size} countries.`);
  const exp = L.filter(o => ['insurance_exp', 'contract_exp'].some(k => getV(o, k) && daysTo(getV(o, k)) < 0)); if (exp.length) out.push(`${exp.length} vendor(s) have an expired insurance certificate or contract — do not tender cargo until renewed: ${exp.slice(0, 5).map(o => o.name).join(', ')}${exp.length > 5 ? '…' : ''}.`);
  const soon = L.filter(o => ['insurance_exp', 'contract_exp'].some(k => { const d = daysTo(getV(o, k)); return getV(o, k) && d >= 0 && d <= (+S.alertDays || 30); })); if (soon.length) out.push(`${soon.length} renewal(s) due within ${S.alertDays} days.`);
  const trk = L.filter(o => (o.types || []).includes('TRUCKER')); if (trk.length) { const ok = trk.filter(o => getV(o, 'usdot') && getV(o, 'mc') && getV(o, 'insurance_exp') && daysTo(getV(o, 'insurance_exp')) >= 0).length; out.push(`Truckers: ${ok} of ${trk.length} fully compliant (USDOT, MC, valid insurance).`); }
  const dupPairs = new Set(); L.forEach(o => duplicatesOf(o, L).forEach(d => dupPairs.add([o.id, d.id].sort().join('|')))); if (dupPairs.size) out.push(`${dupPairs.size} possible duplicate pair(s) — merge them to keep one record per company.`);
  const noC = L.filter(o => !(o.contacts || []).length).length; if (noC) out.push(`${noC} companies have no named contact person.`);
  const stale = cust.filter(o => o.status === 'Active' && (!lastActivity(o) || (Date.now() - new Date(lastActivity(o))) / 864e5 > (+S.staleDays || 90))); if (stale.length) out.push(`${stale.length} active customer(s) with no logged activity in ${S.staleDays}+ days — schedule check-ins.`);
  const top = [...vend].filter(o => +o.rating >= 4); if (top.length) out.push(`${top.length} vendors rated 4★ or better — prefer them for new bookings.`);
  const ctry = {}; vend.forEach(o => o.country && (ctry[o.country] = (ctry[o.country] || 0) + 1)); const tc = Object.entries(ctry).sort((a, b) => b[1] - a[1])[0]; if (tc) out.push(`Largest vendor base: ${tc[0]} (${tc[1]}).`);
  const agentsBy = {}; L.filter(o => (o.types || []).includes('AGENT')).forEach(o => o.country && (agentsBy[o.country] = 1)); const custCountries = new Set(cust.map(o => o.country).filter(Boolean)); const gaps = [...custCountries].filter(c => !agentsBy[c] && !/united states/i.test(c)); if (gaps.length) out.push(`Customer countries without an overseas agent on file: ${gaps.slice(0, 6).join(', ')} — consider appointing agents.`);
  return out;
}
/* settings */
function renderSettings() { $$('[data-s]').forEach(el => { const v = el.dataset.s.split('.').reduce((a, k) => a?.[k], S); if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; }); }
function refreshLists() { $('#ownerlist').innerHTML = [...new Set([...owners(), ...orgList().map(o => o.owner).filter(Boolean)])].map(x => `<option value="${esc(x)}">`).join(''); $('#countrylist').innerHTML = [...new Set([...Object.values(COUNTRY), ...orgList().map(o => o.country).filter(Boolean)])].sort().map(x => `<option value="${esc(x)}">`).join(''); }

/* ======================= import wizard ======================= */
let IMP = null;
const normH = s => String(s || '').toLowerCase().replace(/[_\-./#()]+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
function autoMap(headers) {
  const used = new Set(), out = headers.map(() => ({ key: '', conf: 0 }));
  const cands = headers.map((h, i) => { const n = normH(h); const sc = D.FIELDS.map(f => { const keys = [normH(f.label), normH(f.key), ...(f.syn || []).map(normH)]; let s = 0;
    if (keys.includes(n)) s = 1; else if (keys.some(k => k.length > 2 && (n === k + 's' || n.startsWith(k + ' ') || n.endsWith(' ' + k)))) s = 0.8; else { const best = Math.max(...keys.map(k => sim(n, k))); if (best >= 0.82) s = best * 0.75; } return { key: f.key, s }; }).filter(x => x.s > 0).sort((a, b) => b.s - a.s); return { i, sc }; });
  cands.flatMap(c => c.sc.map(x => ({ i: c.i, ...x }))).sort((a, b) => b.s - a.s).forEach(x => { if (out[x.i].key || used.has(x.key)) return; out[x.i] = { key: x.key, conf: x.s }; used.add(x.key); });
  const hasCName = out.some(m => m.key === 'c_name'), emailIdx = out.findIndex(m => m.key === 'email');
  if (hasCName && emailIdx >= 0 && !out.some(m => m.key === 'c_email') && /contact|person|direct/.test(normH(headers[emailIdx]))) out[emailIdx].key = 'c_email';
  return out;
}
function parseDate(v) {
  if (v == null || v === '') return ''; const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Math.round((+s - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
  let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/); if (m) { let [, a, b, y] = m; if (y.length === 2) y = '20' + y; let mo = +a, da = +b; if (mo > 12) [mo, da] = [da, mo]; return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`; }
  const d = new Date(s); return isNaN(d) ? null : iso(d);
}
const truthy = v => /^(y|yes|true|1|x|✓|on file|certified|available)$/i.test(String(v ?? '').trim());
const splitList = v => String(v ?? '').split(/[;|,\/\n]+/).map(s => s.trim()).filter(Boolean);
function rowToOrg(row, map, opt) {
  const o = newOrg({ code: '', status: opt.status }), c = {}, warns = [], errs = [];
  map.forEach((m, i) => { if (!m.key) return; const fd = D.byKey[m.key]; let v = row[i]; if (v == null || String(v).trim() === '') return; v = String(v).trim();
    if (fd.contact) { c[m.key.slice(2)] = v; return; }
    if (fd.key === 'types') { const ts = splitList(v).map(D.typeByAny).filter(Boolean); if (ts.length) o.types = [...new Set(ts)]; else warns.push(`Unknown type "${v}"`); return; }
    if (fd.key === 'modes') { o.modes = splitList(v).map(x => D.MODES.find(mm => mm.toLowerCase() === x.toLowerCase()) || (/ocean|sea/i.test(x) ? 'FCL' : /air/i.test(x) ? 'Air' : /truck|road/i.test(x) ? 'Trucking' : null)).filter(Boolean); return; }
    if (fd.key === 'status') { const s = D.STATUS.find(x => x.toLowerCase() === v.toLowerCase()) || (/inactive|closed/i.test(v) ? 'On hold' : /black|banned|do not use/i.test(v) ? 'Blacklisted' : null); if (s) o.status = s; else warns.push(`Unknown status "${v}"`); return; }
    if (fd.type === 'list') { setV(o, fd.key, splitList(v)); return; }
    if (fd.type === 'bool') { setV(o, fd.key, truthy(v)); return; }
    if (fd.type === 'number') { const n = num(v); if (n == null) warns.push(`${fd.label}: "${v}" is not a number`); else setV(o, fd.key, fd.key === 'rating' ? Math.max(1, Math.min(5, Math.round(n))) : n); return; }
    if (fd.type === 'date') { const d = parseDate(v); if (d) setV(o, fd.key, d); else warns.push(`${fd.label}: "${v}" is not a date`); return; }
    if (fd.type === 'email') { const e = v.split(/[;,\s]+/)[0]; if (!EMAIL_RE.test(e)) warns.push(`Email "${v}" looks invalid`); setV(o, fd.key, e); return; }
    setV(o, fd.key, v);
  });
  if (!(o.types || []).length && opt.type) o.types = [opt.type];
  if (o.country) o.country = normCountry(o.country);
  if (c.name || c.email || c.phone || c.mobile) { if (!c.email && o.email && c.name) c.email = o.email; o.contacts = [{ id: uid(), primary: true, name: c.name || '', title: c.title || '', dept: c.dept || '', email: c.email || '', phone: c.phone || '', mobile: c.mobile || '' }]; }
  if (!o.name) errs.push('Company name missing');
  if (o.owner == null || o.owner === '') o.owner = opt.owner || S.me || '';
  return { o, warns, errs };
}
function mergeInto(ex, o) {
  let changed = 0;
  for (const k of Object.keys(o)) { if (['id', 'code', 'created', 'updated', 'contacts', 'acts', 'comp', 'status'].includes(k)) continue; if ((k === 'name' || k === 'legal') && ex[k]) continue; const v = o[k]; if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (Array.isArray(v)) { const m = [...new Set([...(ex[k] || []), ...v])]; if (m.length !== (ex[k] || []).length) { ex[k] = m; changed++; } } else if (ex[k] !== v) { ex[k] = v; changed++; } }
  for (const k of Object.keys(o.comp || {})) { const v = o.comp[k]; if (v == null || v === '') continue; ex.comp = ex.comp || {}; if (ex.comp[k] !== v) { ex.comp[k] = v; changed++; } }
  (o.contacts || []).forEach(c => { const hit = (ex.contacts || []).find(x => (c.email && x.email && x.email.toLowerCase() === c.email.toLowerCase()) || (c.name && x.name && x.name.toLowerCase() === c.name.toLowerCase())); if (hit) { ['title', 'dept', 'phone', 'mobile', 'email'].forEach(k => { if (c[k] && hit[k] !== c[k]) { hit[k] = c[k]; changed++; } }); } else { ex.contacts = [...(ex.contacts || []), { ...c, primary: !(ex.contacts || []).length }]; changed++; } });
  return changed;
}
function renderImportMap() {
  const s = IMP.sheets[IMP.sheet], rows = s.rows, hr = IMP.headerRow, headers = (rows[hr] || []).map((h, i) => String(h || '').trim() || `Column ${i + 1}`);
  IMP.headers = headers; if (!IMP.map || IMP.map.length !== headers.length) IMP.map = autoMap(headers);
  const data = rows.slice(hr + 1).filter(r => r && r.some(c => String(c ?? '').trim() !== '')); IMP.data = data;
  $('#im-sheet').innerHTML = IMP.sheets.map((x, i) => `<option value="${i}" ${i === IMP.sheet ? 'selected' : ''}>${esc(x.name)} (${x.rows.length} rows)</option>`).join('');
  $('#im-hr').value = hr + 1; $('#im-file').textContent = `${IMP.file} · ${data.length} data rows · ${headers.length} columns`;
  const opts = sel => `<option value="">— don't import —</option>` + ['Identity', 'Address', 'Commercial', 'Capabilities', 'Compliance', 'Notes', 'Contact'].map(g => `<optgroup label="${g === 'Contact' ? 'Contact person' : g}">${D.FIELDS.filter(f => f.group === g).map(f => `<option value="${f.key}" ${f.key === sel ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</optgroup>`).join('');
  $('#im-map').innerHTML = headers.map((h, i) => { const m = IMP.map[i], sample = data.slice(0, 3).map(r => r[i]).filter(v => v != null && String(v).trim() !== '').map(v => String(v).slice(0, 40));
    const conf = !m.key ? '' : m.ai ? pill('AI', 'ai') : m.conf >= 1 ? pill('exact', 'ok') : m.conf >= 0.8 ? pill('likely', 'blue') : m.conf > 0 ? pill('guess', 'warn') : pill('manual', '');
    return `<tr><td><b>${esc(h)}</b></td><td class="hint">${esc(sample.join(' · ')) || '—'}</td><td><select class="tin" data-map="${i}">${opts(m.key)}</select></td><td>${conf}</td></tr>`; }).join('');
  const mapped = IMP.map.filter(m => m.key).length; $('#im-mapped').textContent = `${mapped} of ${headers.length} columns mapped`;
  $('#im-step2').hidden = false; $('#im-step3').hidden = true; $('#im-step4').hidden = true;
  if (!IMP.map.some(m => m.key === 'name')) toast('No "Company name" column found — map it before importing', 'err');
}
function buildPreview() {
  const opt = { type: $('#im-type').value, status: $('#im-status').value, owner: $('#im-owner').value.trim(), dup: $('#im-dup').value };
  const existing = orgList(), out = [], seen = new Map();
  IMP.data.forEach((row, ri) => {
    const r = rowToOrg(row, IMP.map, opt); let action = 'New', target = null;
    if (!r.errs.length) {
      const key = normName(r.o.name);
      if (seen.has(key)) { action = 'Merge (duplicate in file)'; target = seen.get(key); }
      else { const d = duplicatesOf(r.o, existing).find(x => normName(x.name) === key || ['tax_id', 'scac', 'usdot', 'fmc'].some(k => getV(r.o, k) && String(getV(r.o, k)).toUpperCase() === String(getV(x, k) || '').toUpperCase()));
        if (d) { action = opt.dup === 'update' ? 'Update existing' : opt.dup === 'skip' ? 'Skip (exists)' : 'New (duplicate allowed)'; target = d; } seen.set(key, r.o); }
    } else action = 'Error';
    out.push({ ri: ri + IMP.headerRow + 2, ...r, action, target });
  });
  IMP.preview = out; IMP.opt = opt;
  const cnt = a => out.filter(x => x.action.startsWith(a)).length, warnN = out.filter(x => x.warns.length).length;
  $('#im-stats').innerHTML = [['Rows', out.length], ['New', cnt('New')], ['Update existing', cnt('Update')], ['Merge in file', cnt('Merge')], ['Skip', cnt('Skip')], ['Errors', cnt('Error'), cnt('Error') ? 'badk' : ''], ['Warnings', warnN, warnN ? 'warnk' : '']].map(([k, v, c]) => `<div class="kpi ${c || ''}"><small>${k}</small><strong>${v}</strong></div>`).join('');
  const ac = a => a.startsWith('New') ? 'ok' : a.startsWith('Update') || a.startsWith('Merge') ? 'blue' : a.startsWith('Skip') ? '' : 'bad';
  $('#im-prev').innerHTML = out.slice(0, 200).map(x => `<tr><td class="n">${x.ri}</td><td><b>${esc(x.o.name || '—')}</b>${x.target ? `<small class="hint" style="display:block">→ ${esc(x.target.name)}${x.target.code ? ' (' + esc(x.target.code) + ')' : ''}</small>` : ''}</td><td>${(x.o.types || []).map(t => `<span class="tp">${esc(typeName(t))}</span>`).join('') || '<span class="hint">—</span>'}</td><td>${esc([x.o.city, x.o.country].filter(Boolean).join(', '))}</td><td>${esc(x.o.contacts?.[0]?.name || '')}</td><td>${pill(x.action, ac(x.action))}</td><td class="hint">${esc([...x.errs, ...x.warns].join('; '))}</td></tr>`).join('');
  $('#im-more').textContent = out.length > 200 ? `Showing first 200 of ${out.length} rows.` : '';
  const n = out.filter(x => !['Error'].includes(x.action) && !x.action.startsWith('Skip')).length;
  $('#im-go').textContent = `Import ${n} row(s)`; $('#im-go').disabled = !n;
  $('#im-step3').hidden = false; $('#im-step3').scrollIntoView({ behavior: 'smooth' });
}
async function runImport() {
  const batch = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2');
  let created = 0, updated = 0, merged = 0, skipped = 0, errors = 0; const errRows = [], touched = new Set(), byKey = new Map();
  for (const x of IMP.preview) {
    if (x.action === 'Error') { errors++; errRows.push([x.ri, x.o.name, x.errs.join('; ')]); continue; }
    if (x.action.startsWith('Skip')) { skipped++; continue; }
    if (x.action.startsWith('Merge')) { const t = byKey.get(normName(x.o.name)) || x.target; if (t) { mergeInto(t, x.o); touched.add(t.id); merged++; } continue; }
    if (x.action.startsWith('Update')) { const t = ORGS[x.target.id]; if (t) { mergeInto(t, x.o); t.import_batch = batch; touched.add(t.id); byKey.set(normName(x.o.name), t); updated++; } continue; }
    const o = x.o; o.code = apiOn() ? '' : localCode(); o.import_batch = batch; o.acts = [{ id: uid(), type: 'Note', subject: 'Imported', body: `Imported from ${IMP.file} (row ${x.ri})`, at: new Date().toISOString(), by: S.storage.user || S.me || '' }];
    ORGS[o.id] = o; touched.add(o.id); byKey.set(normName(o.name), o); created++;
  }
  touched.forEach(id => touch(ORGS[id])); persist();
  if (apiOn()) { await flush(); try { await api('POST', '/crm/import-batches', { batch, file: IMP.file, rows: IMP.preview.length, created, updated: updated + merged, skipped, errors, errorRows: errRows.slice(0, 500), mapping: IMP.headers.map((h, i) => [h, IMP.map[i].key]) }); } catch (e) {} }
  IMP.result = { batch, created, updated, merged, skipped, errors, errRows };
  $('#im-res').innerHTML = `<div class="kpis">${[['Created', created], ['Updated', updated], ['Merged duplicates', merged], ['Skipped', skipped], ['Errors', errors, errors ? 'badk' : '']].map(([k, v, c]) => `<div class="kpi ${c || ''}"><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn btn-p" data-act="im-view">View imported companies</button>${errors ? '<button class="btn" data-act="im-errs">Download error report</button>' : ''}<button class="btn" data-act="ai-dq">✦ Run data-quality check</button><button class="btn" data-act="im-reset">Import another file</button></div>
<p class="hint">Import batch <b class="mono">${batch}</b>${apiOn() ? ' — saved to PostgreSQL and logged in mgl.crm_import_batch.' : ' — saved in this browser.'}</p>`;
  $('#im-step4').hidden = false; $('#im-step4').scrollIntoView({ behavior: 'smooth' }); refreshLists(); refreshCounts();
  toast(`Import complete: ${created} created, ${updated + merged} updated`, 'ok');
}
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
const csvQ = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
function templateFor(typeKey, fmt) {
  const T = typeKey ? D.TYPES.find(t => t.k === typeKey) : null;
  const fields = D.FIELDS.filter(f => !T || f.types.includes(T.k));
  const headers = fields.map(f => f.label);
  const ex = { name: T?.k === 'TRUCKER' ? 'Sunshine Drayage LLC' : T?.k === 'AGENT' ? 'Gulf Star Logistics LLC' : T?.k === 'CUSTOMER' ? 'Gulf Auto Trading LLC' : 'Example Logistics LLC', types: T ? T.s : 'Trucker; Warehouse', status: 'Active', rating: 4, owner: 'Sayed Haider', city: T?.k === 'AGENT' || T?.k === 'CUSTOMER' ? 'Dubai' : 'Miami', state: T?.k === 'AGENT' || T?.k === 'CUSTOMER' ? '' : 'FL', country: T?.k === 'AGENT' || T?.k === 'CUSTOMER' ? 'United Arab Emirates' : 'United States', phone: '+1 305 555 0100', email: 'ops@example.com', currency: 'USD', terms: 'Net 30', modes: 'FCL; Trucking', lanes: 'Port Everglades; Port of Miami; Florida', scac: 'EXMP', usdot: '1234567', mc: 'MC-123456', insurance_exp: '2027-06-30', insurance_amount: 100000, hazmat: 'Yes', w9: 'Yes', c_name: 'Maria Lopez', c_title: 'Dispatch Manager', c_email: 'maria@example.com', c_mobile: '+1 305 555 0101', iata: '01-1 2345/6789', fmc: '012345N', customs_license: '12345', filer_code: 'ABC', contract_exp: '2027-12-31', network: 'WCA' };
  const row = fields.map(f => ex[f.key] ?? '');
  const name = `MGL-CRM-template-${T ? T.s.replace(/[^A-Za-z]+/g, '-') : 'all-types'}`;
  if (fmt === 'csv') return downloadBlob(new Blob(['﻿' + [headers.map(csvQ).join(','), row.map(csvQ).join(',')].join('\r\n')], { type: 'text/csv' }), name + '.csv');
  const guide = [['Column', 'What to enter', 'Applies to', 'Format'], ...fields.map(f => [f.label, f.hint || (f.options ? 'One of: ' + f.options.join(', ') : f.ph || ''), f.types.length === D.TYPES.length ? 'All types' : f.types.map(typeName).join(', '), f.type === 'date' ? 'YYYY-MM-DD or MM/DD/YYYY' : f.type === 'bool' ? 'Yes / No' : f.type === 'number' ? 'Number' : f.type === 'list' ? 'Separate several with ;' : f.type === 'email' ? 'email@domain.com' : 'Text'])];
  const types = [['Company type (use in "Company type(s)" column)', 'Also accepted'], ...D.TYPES.map(t => [t.s, t.n])];
  downloadBlob(XLSXLite.writeXLSX([{ name: T ? T.s.slice(0, 28) : 'Companies', rows: [headers, row], widths: headers.map(h => Math.max(14, Math.min(40, h.length + 4))) }, { name: 'Field guide', rows: guide, widths: [34, 50, 46, 26] }, { name: 'Company types', rows: types, widths: [40, 44] }]), name + '.xlsx');
}
function exportOrgs(list, fmt) {
  const fields = D.FIELDS.filter(f => !f.contact);
  const headers = ['Code', ...fields.map(f => f.label), 'Contact name', 'Contact title', 'Contact email', 'Contact phone', 'Contact mobile', 'Contacts (all)', 'Last activity', 'Alerts'];
  const rows = list.map(o => { const p = primary(o) || {}; return [o.code, ...fields.map(f => { const v = getV(o, f.key); return Array.isArray(v) ? (f.key === 'types' ? v.map(typeName) : v).join('; ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v ?? ''; }), p.name, p.title, p.email, p.phone, p.mobile, (o.contacts || []).map(c => `${c.name} <${c.email || c.phone || ''}>`).join('; '), lastActivity(o) || '', issuesFor(o).filter(i => i.lv !== 'i').map(i => i.msg).join('; ')]; });
  const name = `MGL-CRM-export-${today()}`;
  if (fmt === 'csv') downloadBlob(new Blob(['﻿' + [headers, ...rows].map(r => r.map(csvQ).join(',')).join('\r\n')], { type: 'text/csv' }), name + '.csv');
  else downloadBlob(XLSXLite.writeXLSX([{ name: 'Companies', rows: [headers, ...rows.map(r => r.map(v => typeof v === 'number' ? v : String(v ?? '')))], widths: headers.map(() => 20) }]), name + '.xlsx');
}

/* ======================= AI assistant ======================= */
function aiOut(html) { $('#ai-out').innerHTML = html; }
function nlSearch(q) {
  const lo = ' ' + q.toLowerCase() + ' ', words = lo.split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const types = [...new Set(words.map(D.typeByAny).filter(Boolean).concat(D.TYPES.filter(t => lo.includes(t.s.toLowerCase())).map(t => t.k)))].filter(t => t !== 'CUSTOMER' || /customer|client|shipper|consignee/.test(lo));
  const caps = { hazmat: /hazmat|haz|dangerous|dg\b/.test(lo), temp: /reefer|cold|temperature|frozen/.test(lo), ctpat: /c-?tpat|aeo/.test(lo), bonded: /bonded/.test(lo), top: /top|best|rated|reliable/.test(lo), active: /active/.test(lo) };
  const STOP = new Set(['the', 'and', 'for', 'with', 'who', 'that', 'can', 'find', 'show', 'need', 'any', 'all', 'from', 'near', 'list', 'vendors', 'vendor', 'companies', 'company', 'best', 'top', 'rated', 'active', 'certified', 'hazmat', 'reefer', 'bonded', 'cold', 'storage', 'dangerous', 'goods']);
  const locWords = words.filter(w => !STOP.has(w) && !D.typeByAny(w));
  const res = orgList().filter(o => o.status !== 'Archived' && o.status !== 'Blacklisted').map(o => {
    let s = 0; const why = [];
    if (types.length) { if (!(o.types || []).some(t => types.includes(t))) return null; s += 3; }
    const hay = `${o.name} ${o.city} ${o.state} ${o.country} ${o.lanes} ${(o.tags || []).join(' ')} ${getV(o, 'equipment') || ''} ${getV(o, 'network') || ''} ${(o.modes || []).join(' ')} ${o.notes || ''}`.toLowerCase();
    const hits = locWords.filter(w => hay.includes(w)); if (locWords.length && !hits.length) return null; if (hits.length) { s += hits.length * 2; why.push('matches ' + hits.join(', ')); }
    if (caps.hazmat) { if (!getV(o, 'hazmat')) return null; why.push('hazmat'); s += 2; }
    if (caps.temp) { if (!getV(o, 'temp_ctrl') && !/reefer/.test(hay)) return null; why.push('temperature controlled'); s += 2; }
    if (caps.ctpat) { if (!getV(o, 'ctpat')) return null; why.push('C-TPAT/AEO'); }
    if (caps.bonded) { if (!getV(o, 'bonded_no')) return null; why.push('bonded'); }
    if (caps.active && o.status !== 'Active') return null;
    s += (+o.rating || 0) * (caps.top ? 2 : 1); if (o.rating) why.push(`${o.rating}★`);
    if (o.status === 'Active') s += 2; const iss = issuesFor(o).filter(i => i.lv === 'e'); if (iss.length) { s -= 4; why.push('⚠ ' + iss[0].msg); }
    return { o, s, why };
  }).filter(Boolean).sort((a, b) => b.s - a.s);
  return { res, types, caps, locWords };
}
function parseCard(t) {
  const L = t.split(/\r?\n/).map(s => s.trim()).filter(Boolean), F = {};
  const em = t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); if (em) F.email = em[0].toLowerCase();
  const web = t.match(/\b(?:https?:\/\/)?(?:www\.)[\w-]+\.[\w.]+/i) || (F.email && !FREE_MAIL.test(F.email) ? ['www.' + F.email.split('@')[1]] : null); if (web) F.website = web[0].replace(/^https?:\/\//, '');
  const phones = [...t.matchAll(/(?:(mobile|mob|cell|m|whatsapp|wa|tel|phone|t|office|o|direct|d)\s*[:.]?\s*)?(\+?\d[\d\s().-]{7,}\d)/gi)].map(m => ({ k: (m[1] || '').toLowerCase(), v: m[2].trim() }));
  phones.forEach(p => { if (/^(mobile|mob|cell|m|whatsapp|wa)$/.test(p.k) && !F.mobile) F.mobile = p.v; else if (!F.phone) F.phone = p.v; else if (!F.mobile) F.mobile = p.v; });
  const clean = L.filter(l => !l.includes('@') && !/^(?:https?:\/\/|www\.)/i.test(l) && !/(\+?\d[\d\s().-]{7,}\d)/.test(l) && !/^(regards|best|thanks|kind regards|sincerely)/i.test(l));
  const co = clean.find(l => /\b(llc|inc|ltd|limited|corp|co\.|company|logistics|shipping|freight|lines|cargo|transport|trucking|express|forwarding|group|gmbh|fzco|fze|pvt)\b/i.test(l)); if (co) F.company = co;
  const title = clean.find(l => l !== co && /\b(manager|director|president|ceo|coo|cfo|owner|head|lead|executive|officer|coordinator|specialist|agent|sales|operations|pricing|dispatch|supervisor|vp|partner|founder)\b/i.test(l)); if (title) F.title = title;
  const name = clean.find(l => l !== co && l !== title && /^[A-Z][a-zA-Z.'-]+(?:\s[A-Z][a-zA-Z.'-]+){1,3}$/.test(l)); if (name) F.name = name;
  const addr = clean.filter(l => l !== co && l !== title && l !== name && /\d|street|st\.|ave|road|rd\.|blvd|suite|floor|po box|fl\b|zip|dubai|miami|florida|usa|uae|india/i.test(l)); if (addr.length) F.address = addr.join(', ');
  const cty = addr.join(' ').match(/\b(USA|United States|UAE|United Arab Emirates|India|China|Germany|UK|United Kingdom|Singapore|Mexico|Colombia|Panama|Brazil|Canada)\b/i); if (cty) F.country = normCountry(cty[1]);
  return F;
}
const DRAFTS = {
  rate: (o, c) => ({ s: `Rate request — ${o.name} — Miami Global Lines`, b: `Dear ${c?.name?.split(' ')[0] || 'Team'},\n\nWe have the following requirement and would appreciate your best rates and transit time:\n\n• Service / mode: \n• Origin: \n• Destination: \n• Equipment / cargo: \n• Commodity: \n• Ready date: \n\nPlease include validity, free time and any surcharges.\n\nBest regards,\n${S.storage.user || S.me || ''}\nMiami Global Lines` }),
  onboarding: (o, c) => { const miss = [...new Set((o.types || []).flatMap(t => D.REQUIRED[t] || []).filter(k => !getV(o, k)).map(k => D.byKey[k].label))]; if (isVendor(o) && !getV(o, 'w9')) miss.push('W-9 form'); if (!getV(o, 'insurance_exp') && (o.types || []).some(t => D.byKey.insurance_exp.types.includes(t))) miss.push('Certificate of insurance (naming Miami Global Lines as certificate holder)');
    return { s: `Vendor onboarding documents — ${o.name}`, b: `Dear ${c?.name?.split(' ')[0] || 'Team'},\n\nThank you for working with Miami Global Lines. To complete your vendor set-up, please send:\n\n${(miss.length ? miss : ['Company profile', 'W-9 form', 'Certificate of insurance', 'Bank details on company letterhead']).map(m => '• ' + m).join('\n')}\n\nOnce received we can release bookings and payments without delay.\n\nBest regards,\n${S.storage.user || S.me || ''}\nMiami Global Lines` }; },
  renewal: (o, c) => { const ex = [['insurance_exp', 'certificate of insurance'], ['contract_exp', 'contract / rate agreement']].filter(([k]) => getV(o, k) && daysTo(getV(o, k)) <= (+S.alertDays || 30)).map(([k, l]) => `${l} (${daysTo(getV(o, k)) < 0 ? 'expired' : 'expires'} ${fmtD(getV(o, k))})`);
    return { s: `Renewal required — ${o.name}`, b: `Dear ${c?.name?.split(' ')[0] || 'Team'},\n\nOur records show the following ${ex.length > 1 ? 'documents need' : 'document needs'} renewal:\n\n${(ex.length ? ex : ['certificate of insurance']).map(x => '• ' + x).join('\n')}\n\nPlease send the updated copy so we can keep routing cargo to you without interruption.\n\nBest regards,\n${S.storage.user || S.me || ''}\nMiami Global Lines` }; },
  checkin: (o, c) => ({ s: `Checking in — Miami Global Lines`, b: `Dear ${c?.name?.split(' ')[0] || 'Sir/Madam'},\n\nIt has been a while since we last spoke and I wanted to check in. Do you have any upcoming shipments we can help with — ocean, air, trucking or customs?\n\nWe currently have good space and competitive rates on ${(o.lanes || 'your usual lanes')}.\n\nBest regards,\n${S.storage.user || S.me || ''}\nMiami Global Lines` })
};
function draftDialog(o, kind) {
  const c = primary(o), d = DRAFTS[kind](o, c), to = c?.email || o.email || '';
  modal(`✉ ${({ rate: 'Rate request', onboarding: 'Onboarding documents request', renewal: 'Renewal reminder', checkin: 'Customer check-in' })[kind]} — ${o.name}`,
    `<div class="g g2"><label class="f"><span>To</span><input class="tin" id="dr-to" value="${esc(to)}"></label><label class="f"><span>Type</span><select class="tin" id="dr-kind">${Object.entries({ rate: 'Rate request', onboarding: 'Onboarding documents', renewal: 'Renewal reminder', checkin: 'Customer check-in' }).map(([k, v]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="f full"><span>Subject</span><input class="tin" id="dr-s" value="${esc(d.s)}"></label><label class="f full"><span>Message</span><textarea class="tin" id="dr-b" rows="13">${esc(d.b)}</textarea></label></div><label class="chk"><input type="checkbox" id="dr-log" checked><span>Log as activity on this company</span></label>`,
    `${aiOn() ? '<button class="btn btn-d" data-act="dr-ai">✦ Improve with AI</button>' : ''}<button class="btn" data-act="dr-copy">Copy</button><button class="btn btn-p" data-act="dr-send" data-oid="${esc(o.id)}">Open in email</button>`);
}

/* ======================= modal ======================= */
function modal(t, b, f = '') { $('#m-t').textContent = t; $('#m-b').innerHTML = b; $('#m-f').innerHTML = f + '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); }
const closeModal = () => $('#modal').classList.remove('open');
let armed = {}; const confirm2 = (k, msg) => { const n = Date.now(); if (armed[k] && n - armed[k] < 3500) { armed[k] = 0; return true; } armed[k] = n; toast(msg); return false; };

/* ======================= events ======================= */
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.o && cur) { const fd = D.byKey[el.dataset.o]; let v = el.type === 'checkbox' ? el.checked : el.value; if (el.dataset.list !== undefined) v = splitList(v); if (fd?.type === 'number' && v !== '') v = num(v); setV(cur, el.dataset.o, v);
    if (el.dataset.o === 'name') $('#o-name').textContent = v || 'New company'; if (el.dataset.o === 'status') $('#o-pills').innerHTML = (cur.types || []).map(t => `<span class="tp">${esc(typeName(t))}</span>`).join('') + ' ' + pill(cur.status, statusCls(cur.status)); save(); }
  if (el.dataset.c && cur) { const c = cur.contacts.find(x => x.id === el.closest('[data-cid]').dataset.cid); c[el.dataset.c] = el.value; save(); }
  if (el.dataset.s) { const ks = el.dataset.s.split('.'); let o = S; ks.slice(0, -1).forEach(k => o = o[k] = o[k] || {}); o[ks.at(-1)] = el.type === 'checkbox' ? el.checked : el.value; saveS(); if (ks[0] === 'storage') { online = null; setStatus(); JOBS = null; } $$('.aimode').forEach(x => x.textContent = aiOn() ? 'AI via server' : 'Built-in'); refreshLists(); }
  if (['f-q'].includes(el.id)) { dirFilter.q = el.value; renderDir(); }
  if (el.id === 'c-q') renderContacts();
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.otype && cur) { const s = new Set(cur.types || []); el.checked ? s.add(el.dataset.otype) : s.delete(el.dataset.otype); cur.types = D.TYPES.map(t => t.k).filter(k => s.has(k)); save(); renderOrg(); }
  if (el.dataset.omode && cur) { const s = new Set(cur.modes || []); el.checked ? s.add(el.dataset.omode) : s.delete(el.dataset.omode); cur.modes = D.MODES.filter(k => s.has(k)); save(); }
  if (el.dataset.o && cur && (D.byKey[el.dataset.o]?.type === 'date' || ['country', 'status'].includes(el.dataset.o))) { if (el.dataset.o === 'country') { cur.country = normCountry(el.value); el.value = cur.country; save(); } renderOrg(); }
  if (el.dataset.cprim !== undefined && cur) { const id = el.closest('[data-cid]').dataset.cid; cur.contacts.forEach(c => c.primary = c.id === id); save(); }
  if (el.dataset.adone !== undefined && cur) { const a = cur.acts.find(x => x.id === el.closest('[data-aid]').dataset.aid); a.done = el.checked; a.done_at = el.checked ? new Date().toISOString() : null; save(); renderOrg(); refreshCounts(); }
  if (el.dataset.done) { const [oid, aid] = el.dataset.done.split('|'), o = ORGS[oid], a = o?.acts.find(x => x.id === aid); if (a) { a.done = el.checked; a.done_at = el.checked ? new Date().toISOString() : null; touch(o); persist(); setStatus(); flush(); if (view === 'dash') renderDash(); else renderActs(); refreshCounts(); } }
  if (el.dataset.sel) { el.checked ? selected.add(el.dataset.sel) : selected.delete(el.dataset.sel); el.closest('tr').classList.toggle('sel', el.checked); $('#bulkbar').hidden = !selected.size; $('#bulk-n').textContent = selected.size; }
  if (el.id === 'sel-all') { dirRows().slice(0, 500).forEach(o => el.checked ? selected.add(o.id) : selected.delete(o.id)); renderDir(); }
  if (['f-type', 'f-status', 'f-country', 'f-owner', 'f-mode', 'f-alerts'].includes(el.id)) { dirFilter = { ...dirFilter, type: $('#f-type').value === '__V' ? '' : $('#f-type').value, group: $('#f-type').value === '__V' ? 'vendors' : '', status: $('#f-status').value, country: $('#f-country').value, owner: $('#f-owner').value, mode: $('#f-mode').value, alerts: $('#f-alerts').checked }; renderDir(); }
  if (el.id === 'c-type') renderContacts(); if (el.id === 'a-filter') renderActs();
  if (el.id === 'im-input' && el.files[0]) await loadImportFile(el.files[0]);
  if (el.id === 'im-sheet') { IMP.sheet = +el.value; IMP.headerRow = detectHeader(IMP.sheets[IMP.sheet].rows); IMP.map = null; renderImportMap(); }
  if (el.id === 'im-hr') { IMP.headerRow = Math.max(0, (+el.value || 1) - 1); IMP.map = null; renderImportMap(); }
  if (el.dataset.map !== undefined) { const i = +el.dataset.map; if (el.value) IMP.map.forEach((m, j) => { if (j !== i && m.key === el.value) m.key = ''; }); IMP.map[i] = { key: el.value, conf: el.value ? 2 : 0 }; renderImportMap(); }
  if (el.id === 'dr-kind') { const o = ORGS[$('#m-f [data-act=dr-send]').dataset.oid]; const d = DRAFTS[el.value](o, primary(o)); $('#dr-s').value = d.s; $('#dr-b').value = d.b; }
  if (el.id === 'restore' && el.files[0]) { const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); let n = 0; for (const id in (d.orgs || {})) { ORGS[id] = d.orgs[id]; if (apiOn()) PENDING.add(id); n++; } persist(); flush(true); show('orgs'); toast(`Restored ${n} companies`, 'ok'); } catch (x) { toast('Not a valid MGL CRM backup', 'err'); } }; fr.readAsText(el.files[0]); el.value = ''; }
});
function detectHeader(rows) { for (let i = 0; i < Math.min(rows.length, 15); i++) { const r = rows[i] || []; const filled = r.filter(c => String(c ?? '').trim() !== '').length; const texty = r.filter(c => /[a-z]/i.test(String(c ?? ''))).length; if (filled >= 2 && texty >= Math.max(2, filled * 0.6)) return i; } return 0; }
async function loadImportFile(file) {
  if (file.size > 25 * 1024 * 1024) return toast('File larger than 25 MB — split it into smaller files', 'err');
  try { const sheets = await XLSXLite.readFile(file); const si = Math.max(0, sheets.findIndex(s => s.rows.length > 1));
    IMP = { file: file.name, sheets, sheet: si, headerRow: detectHeader(sheets[si].rows), map: null }; renderImportMap(); $('#im-step2').scrollIntoView({ behavior: 'smooth' }); }
  catch (x) { toast(x.message, 'err'); }
}
document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-nav]'); if (nav) { e.preventDefault(); if (nav.dataset.nav === 'orgs') dirFilter = {}; show(nav.dataset.nav, nav.dataset.nav === 'orgs' ? { filter: {} } : {}); return; }
  const oid = e.target.closest('[data-oid]:not(button):not(input)'); if (oid && !e.target.closest('[data-sel]') && !e.target.closest('input') && !e.target.closest('[data-act]')) { e.preventDefault(); openOrg(oid.dataset.oid); return; }
  const ft = e.target.closest('[data-ftype]'); if (ft) { show('orgs', { filter: { type: ft.dataset.ftype } }); return; }
  const tb = e.target.closest('.otab'); if (tb) { tab = tb.dataset.tab; renderOrg(); return; }
  const of = e.target.closest('[data-ofix]'); if (of) { tab = 'profile'; renderOrg(); const k = of.dataset.ofix; if (!$(`[data-o="${k}"]`)) { showAll = true; renderOrg(); } const el = $(`[data-o="${k}"]`) || $(`[data-otype]`); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => el?.focus(), 300); return; }
  const dr = e.target.closest('[data-draft]'); if (dr) { const [id, k] = dr.dataset.draft.split('|'); draftDialog(ORGS[id], k); return; }
  if (e.target.closest('[data-clear-batch]')) { dirFilter = {}; applyDirFilterUI(); renderDir(); return; }
  const th = e.target.closest('#dtable th[data-k]'); if (th) { const k = th.dataset.k; sortD = sortK === k ? -sortD : 1; sortK = k; renderDir(); return; }
  if (e.target === $('#modal')) return closeModal();
  const b = e.target.closest('[data-act]'); if (!b) return;
  const o = cur;
  switch (b.dataset.act) {
    case 'close': closeModal(); break;
    case 'new': { cur = newOrg(); tab = 'profile'; touch(cur); persist(); show('org'); setTimeout(() => $('[data-o=name]')?.focus(), 100); if (apiOn()) flush(); break; }
    case 'show-all': showAll = !showAll; renderOrg(); break;
    case 'o-save': await saveNow(); break;
    case 'o-archive': if (!confirm2('arch' + o.id, 'Click again to archive this company')) break; o.status = 'Archived'; save(true); renderOrg(); toast('Archived — hidden from lists (filter "Archived" to see it)', 'ok'); break;
    case 'o-delete': if (!confirm2('del' + o.id, 'Click again to delete permanently')) break; delete ORGS[o.id]; PENDING.delete(o.id); persist(); if (apiOn()) { try { await api('DELETE', '/crm/orgs/' + o.id); } catch (x) {} } cur = null; show('orgs'); toast('Company deleted', 'ok'); break;
    case 'c-add': o.contacts = [...(o.contacts || []), { id: uid(), name: '', title: '', dept: '', email: '', phone: '', mobile: '', primary: !(o.contacts || []).length }]; save(); renderOrg(); $('#o-contacts tr:last-child [data-c=name]')?.focus(); break;
    case 'c-del': o.contacts = o.contacts.filter(c => c.id !== b.closest('[data-cid]').dataset.cid); if (o.contacts.length && !o.contacts.some(c => c.primary)) o.contacts[0].primary = true; save(); renderOrg(); break;
    case 'a-add': { const subj = $('#a-subj').value.trim(), type = $('#a-type').value; if (!subj) { toast('Enter a subject', 'err'); $('#a-subj').focus(); break; }
      o.acts = [...(o.acts || []), { id: uid(), type, subject: subj, body: $('#a-body').value.trim(), due: type === 'Task' ? $('#a-due').value : '', contact: $('#a-contact').value, done: false, at: new Date().toISOString(), by: S.storage.user || S.me || '' }];
      $('#a-subj').value = ''; $('#a-body').value = ''; $('#a-due').value = ''; save(); renderOrg(); refreshCounts(); toast(`${type} logged`, 'ok'); break; }
    case 'a-del': o.acts = o.acts.filter(a => a.id !== b.closest('[data-aid]').dataset.aid); save(); renderOrg(); break;
    case 'bulk-status': { const st = $('#bulk-st').value; if (!st) break; selected.forEach(id => { ORGS[id].status = st; touch(ORGS[id]); }); persist(); flush(); renderDir(); toast(`Status set to ${st} for ${selected.size}`, 'ok'); break; }
    case 'bulk-tag': { const t = $('#bulk-tag').value.trim(); if (!t) break; selected.forEach(id => { const x = ORGS[id]; x.tags = [...new Set([...(x.tags || []), t])]; touch(x); }); persist(); flush(); $('#bulk-tag').value = ''; renderDir(); toast(`Tag "${t}" added`, 'ok'); break; }
    case 'bulk-xlsx': exportOrgs([...selected].map(id => ORGS[id]), 'xlsx'); break;
    case 'bulk-clear': selected.clear(); renderDir(); break;
    case 'exp-xlsx': exportOrgs(dirRows(), 'xlsx'); break;
    case 'exp-csv': exportOrgs(dirRows(), 'csv'); break;
    case 'backup': downloadBlob(new Blob([JSON.stringify({ exported: new Date().toISOString(), orgs: ORGS }, null, 2)], { type: 'application/json' }), `MGL-CRM-backup-${today()}.json`); break;
    case 'tpl': templateFor($('#tpl-type').value, b.dataset.fmt); break;
    case 'im-preview': if (!IMP?.map.some(m => m.key === 'name')) { toast('Map a column to "Company name" first', 'err'); break; } buildPreview(); break;
    case 'im-go': if (!IMP?.preview) break; b.disabled = true; await runImport(); break;
    case 'im-view': show('orgs', { filter: { batch: IMP.result.batch, archived: true } }); break;
    case 'im-errs': downloadBlob(new Blob(['﻿' + [['Row', 'Company', 'Error'], ...IMP.result.errRows].map(r => r.map(csvQ).join(',')).join('\r\n')], { type: 'text/csv' }), `import-errors-${IMP.result.batch}.csv`); break;
    case 'im-reset': IMP = null; ['im-step2', 'im-step3', 'im-step4'].forEach(id => $('#' + id).hidden = true); $('#im-input').value = ''; window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'im-ai': { if (!aiOn()) { toast('AI column mapping needs the PostgreSQL server with an AI key — built-in auto-mapping is already applied', 'err'); break; }
      b.disabled = true; b.textContent = 'Mapping…';
      try { const r = await aiCall('crm_map_columns', { headers: IMP.headers, samples: IMP.data.slice(0, 5), fields: D.FIELDS.map(f => ({ key: f.key, label: f.label, group: f.group })) });
        let n = 0; (r.mapping ? Object.entries(r.mapping) : []).forEach(([h, k]) => { const i = IMP.headers.indexOf(h); if (i >= 0 && (k === '' || D.byKey[k])) { if (k) IMP.map.forEach((m, j) => { if (j !== i && m.key === k) m.key = ''; }); IMP.map[i] = { key: k, conf: 1, ai: !!k }; n++; } });
        renderImportMap(); toast(`AI mapped ${n} column(s) — please review`, 'ok'); } catch (x) { toast('AI: ' + x.message, 'err'); } finally { b.disabled = false; b.textContent = '✦ AI map columns'; } break; }
    /* org AI */
    case 'o-normalize': { const P = normalizeProposals(o); if (!P.length) { toast('Nothing to clean up — data already tidy', 'ok'); break; }
      modal(`✦ Clean up ${o.name}`, `<p class="hint" style="margin-top:0">Suggested fixes — untick any you don't want.</p>${P.map((p, i) => `<label class="ext"><input type="checkbox" checked data-np="${i}"><span>${esc(p.label)}</span><b>${esc(p.from || '—')} → ${esc(p.to)}</b></label>`).join('')}`, `<button class="btn btn-p" data-act="np-apply">Apply selected</button>`); $('#modal')._P = P; break; }
    case 'np-apply': { const P = $('#modal')._P || []; $$('[data-np]:checked').forEach(c => { const p = P[+c.dataset.np]; setV(cur, p.k, p.to); }); save(true); closeModal(); renderOrg(); toast('Cleaned up', 'ok'); break; }
    case 'o-draft': draftDialog(o, isVendor(o) ? (o.status === 'Onboarding' ? 'onboarding' : issuesFor(o).some(i => /expire/.test(i.msg)) ? 'renewal' : 'rate') : 'checkin'); break;
    case 'o-summary': { const I = issuesFor(o, orgList()), last = lastActivity(o), open = (o.acts || []).filter(a => a.type === 'Task' && !a.done);
      let txt = `${o.name} (${o.code || 'new'}) — ${(o.types || []).map(typeName).join(', ') || 'type not set'}, ${o.status}${o.rating ? ', rated ' + o.rating + '★' : ''}. ${[o.city, o.country].filter(Boolean).join(', ')}.\n${(o.contacts || []).length} contact(s); last activity ${last ? fmtD(last) : 'none'}; ${open.length} open task(s).\n${I.filter(i => i.lv !== 'i').length ? 'Attention: ' + I.filter(i => i.lv !== 'i').map(i => i.msg).join('; ') + '.' : 'No compliance issues.'}`;
      if (aiOn()) { try { const r = await aiCall('crm_summary', { org: o, issues: I }); if (r.text) txt = r.text; } catch (x) {} }
      aiOut(`<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(txt)}</div></div>`); break; }
    case 'dr-copy': navigator.clipboard?.writeText($('#dr-s').value + '\n\n' + $('#dr-b').value).then(() => toast('Copied', 'ok')); break;
    case 'dr-ai': try { b.disabled = true; b.textContent = 'Writing…'; const r = await aiCall('crm_draft_email', { draft: $('#dr-b').value, subject: $('#dr-s').value, org: ORGS[$('#m-f [data-act=dr-send]').dataset.oid] }); if (r.text) $('#dr-b').value = r.text; } catch (x) { toast('AI: ' + x.message, 'err'); } finally { b.disabled = false; b.textContent = '✦ Improve with AI'; } break;
    case 'dr-send': { const x = ORGS[b.dataset.oid]; location.href = `mailto:${encodeURIComponent($('#dr-to').value).replace(/%40/g, '@')}?subject=${encodeURIComponent($('#dr-s').value)}&body=${encodeURIComponent($('#dr-b').value)}`;
      if ($('#dr-log').checked) { x.acts = [...(x.acts || []), { id: uid(), type: 'Email', subject: $('#dr-s').value, body: $('#dr-b').value.slice(0, 2000), at: new Date().toISOString(), by: S.storage.user || S.me || '' }]; touch(x); persist(); flush(); if (cur?.id === x.id) renderOrg(); }
      closeModal(); break; }
    /* global AI */
    case 'ai-find': modal('✦ Find a vendor or customer', `<p class="hint" style="margin-top:0">Describe what you need in plain English, e.g. <i>"hazmat trucker in Miami"</i>, <i>"customs broker Port Everglades"</i>, <i>"agent in Dubai WCA"</i>, <i>"top rated warehouse with bonded storage"</i>.</p><input class="tin" id="nl-q" placeholder="What are you looking for?" style="font-size:15px;padding:12px"><div id="nl-res" style="margin-top:12px"></div>`, `<button class="btn btn-p" data-act="nl-go">Search</button>`); setTimeout(() => $('#nl-q').focus(), 60); break;
    case 'nl-go': { const q = $('#nl-q').value.trim(); if (!q) break; const r = nlSearch(q); let ids = r.res.slice(0, 25).map(x => x.o.id), note = `Built-in search${r.types.length ? ' · types: ' + r.types.map(typeName).join(', ') : ''}${r.locWords.length ? ' · keywords: ' + r.locWords.join(', ') : ''}`;
      if (aiOn()) { try { const a = await aiCall('crm_search', { query: q, orgs: orgList().filter(o => o.status !== 'Archived').slice(0, 600).map(o => ({ id: o.id, name: o.name, types: o.types, city: o.city, country: o.country, lanes: o.lanes, modes: o.modes, rating: o.rating, status: o.status, comp: o.comp, tags: o.tags })) }); if (a.ids?.length) { ids = a.ids.filter(id => ORGS[id]); note = 'AI search' + (a.text ? ' — ' + a.text : ''); } } catch (x) {} }
      const why = Object.fromEntries(r.res.map(x => [x.o.id, x.why]));
      $('#nl-res').innerHTML = ids.length ? `<div class="hint" style="margin-bottom:6px">${esc(note)}</div>` + ids.map(id => { const x = ORGS[id]; return `<div class="iss i"><b>${x.rating || '•'}</b><div style="flex:1"><a data-oid="${esc(x.id)}">${esc(x.name)}</a> <small class="hint">${(x.types || []).map(typeName).join(', ')} · ${esc([x.city, x.country].filter(Boolean).join(', '))}${(why[id] || []).length ? ' · ' + esc(why[id].join(' · ')) : ''}</small></div></div>`; }).join('') + `<button class="btn btn-s" data-act="nl-list" style="margin-top:8px">Show these in the directory</button>` : '<div class="empty">No match. Try fewer words, or import more vendors.</div>';
      $('#modal')._ids = ids; break; }
    case 'nl-list': closeModal(); show('orgs', { filter: { ids: $('#modal')._ids } }); break;
    case 'ai-card': modal('✦ Read business card / email signature', `<p class="hint" style="margin-top:0">Paste an email signature or the text of a business card. The assistant creates the company and contact (or adds the contact to an existing company).</p><textarea class="tin" id="card-txt" rows="9" placeholder="Maria Lopez\nDispatch Manager\nSunshine Drayage LLC\n8200 NW 33rd St, Doral, FL 33122, USA\nT: +1 305 555 0100  M: +1 305 555 0101\nmaria@sunshinedrayage.com | www.sunshinedrayage.com"></textarea><div id="card-res" style="margin-top:12px"></div>`, `<button class="btn btn-d" data-act="card-go">✦ Read</button>`); setTimeout(() => $('#card-txt').focus(), 60); break;
    case 'card-go': { const t = $('#card-txt').value.trim(); if (!t) break; let F = parseCard(t), src = 'built-in reader';
      if (aiOn()) { try { const r = await aiCall('crm_extract_contact', { text: t }); if (r.fields && Object.keys(r.fields).length) { F = { ...F, ...r.fields }; src = 'AI + built-in reader'; } } catch (x) {} }
      const ex = F.company ? orgList().find(x => normName(x.name) === normName(F.company)) : null;
      $('#card-res').innerHTML = `<div class="subhead">Found · ${src}</div>` + ['company', 'name', 'title', 'email', 'phone', 'mobile', 'website', 'address', 'country'].filter(k => F[k]).map(k => `<label class="ext"><span></span><span>${k[0].toUpperCase() + k.slice(1)}</span><input class="tin" data-cf="${k}" value="${esc(F[k])}"></label>`).join('') + `<p class="hint">${ex ? `Existing company found: <b>${esc(ex.name)}</b> — the contact will be added to it.` : 'A new company will be created (status Prospect).'}</p>`;
      $('#m-f').innerHTML = `<label class="f" style="flex-direction:row;align-items:center;gap:8px;margin-right:auto"><span>Type</span><select class="tin" id="card-type">${D.TYPES.map(x => `<option value="${x.k}">${esc(x.s)}</option>`).join('')}</select></label><button class="btn btn-p" data-act="card-save" data-ex="${ex ? ex.id : ''}">Save to CRM</button><button class="btn" data-act="close">Close</button>`; break; }
    case 'card-save': { const F = Object.fromEntries($$('[data-cf]').map(i => [i.dataset.cf, i.value.trim()])); let x = b.dataset.ex ? ORGS[b.dataset.ex] : null;
      if (!x) { if (!F.company) { toast('Company name needed', 'err'); break; } x = newOrg({ name: normCompany(F.company), types: [$('#card-type').value], website: F.website || '', address: F.address || '', country: normCountry(F.country || ''), phone: F.phone || '' }); }
      x.contacts = [...(x.contacts || []), { id: uid(), name: F.name || '', title: F.title || '', dept: '', email: F.email || '', phone: F.phone || '', mobile: F.mobile || '', primary: !(x.contacts || []).length }];
      touch(x); persist(); flush(); closeModal(); openOrg(x.id, 'contacts'); toast('Saved to CRM', 'ok'); break; }
    case 'ai-dq': { const L = orgList().filter(x => x.status !== 'Archived'); const all = L.flatMap(x => issuesFor(x, L).filter(i => i.lv !== 'i').map(i => ({ x, i })));
      const dups = new Set(); L.forEach(x => duplicatesOf(x, L).forEach(d => dups.add([x.id, d.id].sort().join('|'))));
      const clean = L.filter(x => !issuesFor(x, L).some(i => i.lv !== 'i')).length;
      aiOut(`<div class="subhead" style="margin:0">Data quality · ${L.length ? Math.round(clean / L.length * 100) : 100}% clean · ${dups.size} duplicate pair(s)</div>` + (all.slice(0, 25).map(({ x, i }) => `<div class="iss ${i.lv}"><b>!</b><div style="flex:1"><a data-oid="${esc(x.id)}">${esc(x.name)}</a> — ${esc(i.msg)}</div></div>`).join('') || '<div class="iss i"><b>✓</b><div>No issues found.</div></div>') + (all.length > 25 ? `<div class="hint">…and ${all.length - 25} more — filter the directory by "Has alerts".</div>` : '') + `<button class="btn btn-s" data-act="dq-fixall" style="margin-top:6px">✦ Auto-clean names, countries, phones & codes for all</button>`); break; }
    case 'dq-fixall': { if (!confirm2('fixall', 'Click again to apply automatic clean-up to all companies')) break; let n = 0; orgList().forEach(x => { const P = normalizeProposals(x); if (P.length) { P.forEach(p => setV(x, p.k, p.to)); touch(x); n++; } }); persist(); flush(); toast(`Cleaned ${n} companies`, 'ok'); if (view === 'org') renderOrg(); break; }
    case 'ai-follow': aiOut(`<div class="subhead" style="margin:0">Suggested follow-ups</div>` + (followUps(12).map(s => `<div class="iss w"><b>→</b><div style="flex:1">${s}</div></div>`).join('') || '<div class="iss i"><b>✓</b><div>Nothing urgent.</div></div>')); break;
    case 'r-ai': if (!aiOn()) { $('#r-ai-out').innerHTML = '<div class="iss w"><b>i</b><div>AI-written summaries need the PostgreSQL server with an AI key. The insights above are built-in.</div></div>'; break; }
      $('#r-ai-out').innerHTML = '<div class="iss i"><b>…</b><div>Analysing…</div></div>'; try { const r = await aiCall('crm_insights', statsPayload()); $('#r-ai-out').innerHTML = `<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(r.text || '')}</div></div>`; } catch (x) { $('#r-ai-out').innerHTML = `<div class="iss e"><b>!</b><div>${esc(x.message)}</div></div>`; } break;
    case 'r-exp': exportOrgs(orgList().filter(x => x.status !== 'Archived'), 'xlsx'); break;
    case 'st-test': if (!apiOn()) { toast('Choose PostgreSQL server and enter the API URL', 'err'); break; } try { const h = await api('GET', '/health'); online = true; setStatus(); toast(`Connected ✓ — ${h.crm_orgs ?? '?'} companies on server`, 'ok'); } catch (x) { online = false; setStatus(); toast('Connection failed: ' + x.message, 'err'); } break;
    case 'st-sync': if (await syncFromServer()) show(view); break;
    case 'st-upload': if (!apiOn()) { toast('Switch to PostgreSQL server first', 'err'); break; } Object.keys(ORGS).forEach(id => PENDING.add(id)); await flush(true); toast(PENDING.size ? `${PENDING.size} not uploaded — server offline?` : 'All companies uploaded to PostgreSQL', PENDING.size ? 'err' : 'ok'); break;
    case 'ai-test': if (!aiOn()) { toast('Use the PostgreSQL server or a custom AI endpoint', 'err'); break; } try { const j = await aiCall('ping', {}); toast(j.configured === false ? 'Server reachable, AI key not set on server' : 'AI connected ✓', j.configured === false ? 'err' : 'ok'); } catch (x) { toast('AI: ' + x.message, 'err'); } break;
  }
});
function statsPayload() { const L = orgList().filter(o => o.status !== 'Archived'); return { totals: { companies: L.length, byType: Object.fromEntries(D.TYPES.map(t => [t.s, L.filter(o => (o.types || []).includes(t.k)).length])), byStatus: Object.fromEntries(D.STATUS.map(s => [s, L.filter(o => o.status === s).length])) }, builtInInsights: crmInsights(), alerts: alertsAll().slice(0, 150).map(a => ({ company: a.o.name, types: a.o.types, issue: a.msg })), followUps: followUps(30).map(s => s.replace(/<[^>]+>/g, '')) }; }
$('#ai-ask').addEventListener('submit', async e => { e.preventDefault(); const q = $('#ai-q').value.trim(); if (!q) return;
  if (!aiOn()) { const r = nlSearch(q); aiOut(r.res.length ? `<div class="subhead" style="margin:0">Matches (built-in search)</div>` + r.res.slice(0, 8).map(x => `<div class="iss i"><b>${x.o.rating || '•'}</b><div><a data-oid="${esc(x.o.id)}">${esc(x.o.name)}</a> <small class="hint">${(x.o.types || []).map(typeName).join(', ')} · ${esc([x.o.city, x.o.country].filter(Boolean).join(', '))}</small></div></div>`).join('') : `<div class="iss w"><b>i</b><div>No match. Free-form AI answers need the PostgreSQL server with an AI key.</div></div>`); return; }
  aiOut('<div class="iss i"><b>…</b><div>Thinking…</div></div>');
  try { const r = await aiCall('crm_ask', { question: q, current: cur && view === 'org' ? cur : null, ...statsPayload() }); aiOut(`<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(r.text || '')}</div></div>`); $('#ai-q').value = ''; } catch (x) { aiOut(`<div class="iss e"><b>!</b><div>${esc(x.message)}</div></div>`); } });
const dz = $('#dropzone');
['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) loadImportFile(f); });
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); return; } if (e.key === 'Escape') closeModal(); if (e.key === 'Enter' && e.target.id === 'nl-q') $('[data-act=nl-go]')?.click(); });

/* ======================= boot ======================= */
$('#f-type').innerHTML = `<option value="">All types</option><option value="__V">All vendors</option>` + D.TYPES.map(t => `<option value="${t.k}">${esc(t.n)}</option>`).join('');
$('#c-type').innerHTML = `<option value="">All types</option>` + D.TYPES.map(t => `<option value="${t.k}">${esc(t.n)}</option>`).join('');
$('#tpl-type').innerHTML = `<option value="">All types (master template)</option>` + D.TYPES.map(t => `<option value="${t.k}">${esc(t.n)}</option>`).join('');
$('#im-type').innerHTML = `<option value="">— use the file's type column —</option>` + D.TYPES.map(t => `<option value="${t.k}">${esc(t.n)}</option>`).join('');
$('#f-status').innerHTML = `<option value="">All statuses</option>` + D.STATUS.map(s => `<option>${s}</option>`).join('');
$('#bulk-st').innerHTML = `<option value="">Set status…</option>` + D.STATUS.map(s => `<option>${s}</option>`).join('');
$('#im-status').innerHTML = D.STATUS.map(s => `<option ${s === 'Active' ? 'selected' : ''}>${s}</option>`).join('');
$('#f-mode').innerHTML = `<option value="">All modes</option>` + D.MODES.map(m => `<option>${m}</option>`).join('');
$$('.aimode').forEach(x => x.textContent = aiOn() ? 'AI via server' : 'Built-in');
(async () => { if (apiOn()) await syncFromServer(true); refreshLists(); setStatus(); show('dash'); if (apiOn() && PENDING.size) flush(); window.addEventListener('online', () => flush()); })();
window.MGLCRM = { ORGS: () => ORGS, issuesFor, duplicatesOf, nlSearch, parseCard, autoMap, rowToOrg, normalizeProposals, flush, get IMP() { return IMP; }, get cur() { return cur; }, openOrg };
})();
/* header search: Enter opens the list view filtered by the typed text (no inline handler, so the strict CSP applies) */
document.getElementById('gsearch')?.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const t = e.currentTarget; document.querySelector(`[data-nav=${t.dataset.gnav}]`)?.click(); setTimeout(() => { const q = document.getElementById('f-q'); if (q) { q.value = t.value; q.dispatchEvent(new Event('input', { bubbles: true })); } }, 50); });
