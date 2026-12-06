/* =====================================================================
 * MGL Documentation / Dock Receipt — app
 * Vehicle · RoRo · Container dock receipts on the original MGL templates.
 * Exports PDF, Word and Excel exactly as the template · PostgreSQL via /api/dr · AI assisted
 * ===================================================================== */
'use strict';
const SPEC = window.DR_SPEC, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const num = x => { const v = parseFloat(String(x ?? '').replace(/[, ]/g, '')); return Number.isFinite(v) ? v : null; };
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('Browser storage is full — switch to PostgreSQL storage in Settings', 'err'); } } };
const pad2 = n => String(n).padStart(2, '0');
const localISO = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today = () => localISO();
const nowHM = () => { const d = new Date(); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const toDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0) : null; };
const hoursTo = s => { const d = toDate(s); return d ? (d - new Date()) / 36e5 : null; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtD = s => { const d = toDate(s); return d ? `${pad2(d.getDate())}-${MON[d.getMonth()]}-${d.getFullYear()}` : ''; };
const fmtTS = s => { const d = new Date(s); return isNaN(d) ? '' : `${pad2(d.getDate())}-${MON[d.getMonth()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fmtDT = s => { const d = toDate(s); return d ? `${pad2(d.getDate())}-${MON[d.getMonth()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : ''; };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };
const firstLine = s => String(s || '').split('\n')[0].trim();
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 3600); }
const KINDS = { vehicle: { name: 'Vehicle', ico: '🚗', unit: 'vehicle', desc: 'Cars / SUVs loaded in containers' }, roro: { name: 'RoRo', ico: '🚢', unit: 'vehicle', desc: 'Driven on/off at the RoRo terminal' }, container: { name: 'Container', ico: '📦', unit: 'container', desc: 'FCL containers to the terminal' } };
const STATUSES = ['Draft', 'Issued', 'Received at warehouse', 'Delivered to terminal', 'Cancelled'];
const STPILL = { Draft: '', Issued: 'blue', 'Received at warehouse': 'warn', 'Delivered to terminal': 'ok', Cancelled: 'bad' };
const RECV_LABEL = k => k === 'container' ? 'Received at warehouse / CFS' : k === 'roro' ? 'Received at warehouse / yard' : 'Received at warehouse / CFS';

/* ======================= settings & state ======================= */
const DEF = { storage: { mode: 'local', url: '', key: '', user: '' }, ai: { endpoint: '', key: '' }, me: '', prefix: 'MGL-DR-', entity: 'Miami Global Lines – Export Desk', warnHours: 72, emailCc: '' };
let S = merge(clone(DEF), LS.get('mgl_dr_settings', {}));
if (!LS.get('mgl_dr_settings', null)) { const o = LS.get('mgl_crm_settings', null) || LS.get('mgl_settings', {}); if (o.storage) S.storage = { ...S.storage, ...o.storage }; }
const saveS = () => LS.set('mgl_dr_settings', S);
let DRS = LS.get('mgl_dock_receipts', {}), VERS = LS.get('mgl_dr_versions', {}), PENDING = new Set(LS.get('mgl_dr_pending', []));
let cur = null, view = 'dash', etab = 'form', online = null, saveT, flushT, flushing = false, sortK = 'updated', sortD = -1, regFilter = {};

/* ======================= data layer (browser + PostgreSQL) ======================= */
const apiOn = () => S.storage?.mode === 'api' && !!(S.storage.url || '').trim();
const apiBase = () => (S.storage.url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
function hdrs(auth) { const h = { 'Content-Type': 'application/json' }; if (apiOn() && S.storage.key) h['X-API-Key'] = S.storage.key; if (S.storage.user || S.me) h['X-User'] = S.storage.user || S.me; if (auth) h.Authorization = auth; return h; }
async function api(method, path, body) {
  const r = await fetch(apiBase() + '/api' + path, { method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.data = j; throw e; } return j;
}
const aiEndpoint = () => (S.ai.endpoint || '').trim() || (apiOn() ? apiBase() + '/api/ai' : '');
const aiOn = () => !!aiEndpoint();
async function aiCall(task, payload) { const r = await fetch(aiEndpoint(), { method: 'POST', headers: hdrs(S.ai.key), body: JSON.stringify({ task, app: 'MGL Dock Receipt', payload }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'AI endpoint returned ' + r.status); return j; }
function persist() { LS.set('mgl_dock_receipts', DRS); LS.set('mgl_dr_versions', VERS); LS.set('mgl_dr_pending', [...PENDING]); }
function setStatus() {
  const el = $('#saved'), tm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  el.innerHTML = !apiOn() ? `<b>●</b> Saved in this browser ${tm}` : online === false ? `<b style="color:var(--danger)">●</b> Server offline${PENDING.size ? ` — ${PENDING.size} waiting` : ''}` : PENDING.size ? `<b style="color:#F79009">●</b> Syncing ${PENDING.size}…` : `<b>●</b> Saved to PostgreSQL ${tm}`;
}
function localNo() { let n = LS.get('mgl_dr_seq', 0) + 1; const used = new Set(Object.values(DRS).map(o => o.dr_no)); while (used.has(S.prefix + String(n).padStart(6, '0'))) n++; LS.set('mgl_dr_seq', n); return S.prefix + String(n).padStart(6, '0'); }
function touch(o) { o.updated = new Date().toISOString(); o.issues = checks(o).filter(i => i.lv !== 'i').length; DRS[o.id] = o; if (apiOn()) PENDING.add(o.id); }
function save(now) {
  clearTimeout(saveT);
  const go = () => { if (cur) touch(cur); persist(); setStatus(); updateCounts(); if (apiOn()) flush(); };
  now ? go() : (saveT = setTimeout(go, 450));
}
async function flush(force = false) {
  if (!apiOn() || flushing || !PENDING.size) return;
  flushing = true; clearTimeout(flushT);
  try {
    const ids = [...PENDING];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100).map(id => DRS[id]).filter(Boolean);
      if (!chunk.length) { ids.slice(i, i + 100).forEach(id => PENDING.delete(id)); continue; }
      try {
        const r = await api('POST', '/dr/bulk', { records: chunk, versions: Object.fromEntries(chunk.map(o => [o.id, VERS[o.id] ?? null])), force });
        (r.results || []).forEach(x => {
          if (x.conflict) { PENDING.delete(x.id); toast(`${DRS[x.id]?.dr_no || 'A receipt'} was changed by someone else — loaded the server version`, 'err'); if (x.record) DRS[x.id] = x.record; VERS[x.id] = x.version; if (cur?.id === x.id) { cur = DRS[x.id]; if (view === 'edit') renderEditor(); } return; }
          if (x.error) { PENDING.delete(x.id); toast(x.error, 'err'); return; }
          VERS[x.id] = x.version; const o = DRS[x.id];
          if (o && x.dr_no && o.dr_no !== x.dr_no) { o.dr_no = x.dr_no; o.f.dr_no = x.dr_no; if (cur?.id === x.id) { const el = $('#e-no'); if (el) el.textContent = x.dr_no; const inp = $('[data-k="dr_no"]'); if (inp) inp.value = x.dr_no; renderPreview(); } }
          PENDING.delete(x.id);
        });
        online = true;
      } catch (e) { if (e.status && e.status < 500) { chunk.forEach(o => PENDING.delete(o.id)); toast('Server rejected: ' + e.message, 'err'); } else { online = false; break; } }
    }
  } finally { flushing = false; persist(); setStatus(); if (PENDING.size) flushT = setTimeout(() => flush(), 30000); }
}
async function syncFromServer(quiet) {
  if (!apiOn()) return false;
  try {
    const j = await api('GET', '/dr'), seen = new Set();
    for (const it of j.items || []) { seen.add(it.id); if (PENDING.has(it.id)) continue; DRS[it.id] = it.record; VERS[it.id] = it.version; }
    for (const id in DRS) if (!seen.has(id) && !PENDING.has(id) && VERS[id] != null) delete DRS[id];
    online = true; persist(); setStatus(); if (!quiet) toast(`Loaded ${(j.items || []).length} dock receipts from PostgreSQL`, 'ok'); return true;
  } catch (e) { online = false; setStatus(); if (!quiet) toast("Cannot reach the server — working from this browser's copy", 'err'); return false; }
}
function newDR(kind, seed = {}) {
  const no = apiOn() ? '' : localNo();
  const f = { dr_no: no, date_issued: today(), booking_entity: S.entity || '', shipment_mode: kind === 'vehicle' ? 'Container' : undefined, ...(seed.f || {}) };
  Object.keys(f).forEach(k => f[k] === undefined && delete f[k]);
  return { id: uid(), kind, dr_no: no, ref: '', status: 'Draft', f, rows: seed.rows || [], events: [{ status: 'Draft', at: new Date().toISOString(), by: S.me || '' }], created: new Date().toISOString(), updated: new Date().toISOString(), source: seed.source || '' };
}
const list = () => Object.values(DRS).filter(o => !o.deleted);
const spec = o => SPEC[o.kind];
const fieldDef = (o, k) => spec(o).fields.find(f => f.key === k);
const maxRows = o => { const T = spec(o).table; return T.last - T.first + 1; };
const rowsUsed = o => (o.rows || []).filter(r => r && Object.entries(r).some(([k, v]) => k !== '_v' && v !== '' && v != null));
const unitsOf = o => rowsUsed(o).length;
const cutoffOf = o => o.f.port_cutoff || o.f.cargo_cutoff || '';
const cutoffs = o => [['erd', 'Earliest return'], ['receiving_opens', 'Receiving opens'], ['port_cutoff', 'Port cut-off'], ['cargo_cutoff', 'Cargo cut-off'], ['doc_cutoff', 'Doc cut-off'], ['vgm_cutoff', 'VGM cut-off'], ['title_cutoff', 'CBP title cut-off (72 h)']].filter(([k]) => o.f[k]).map(([k, l]) => ({ k, l, at: o.f[k], h: hoursTo(o.f[k]) }));

/* ======================= validators (AI-assisted, built-in) ======================= */
const VIN_MAP = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const VIN_W = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const VIN_YEAR = 'ABCDEFGHJKLMNPRSTVWXY123456789';
const WMI = { '1FA': 'Ford', '1FM': 'Ford', '1FT': 'Ford', '1FD': 'Ford', '3FA': 'Ford', '1G1': 'Chevrolet', '1GC': 'Chevrolet', '1GN': 'Chevrolet', '3GN': 'Chevrolet', '1GT': 'GMC', '1GK': 'GMC', '1GY': 'Cadillac', '1C4': 'Jeep / Chrysler', '1C6': 'Ram', '3C6': 'Ram', '2C3': 'Chrysler / Dodge', '1HG': 'Honda', '2HG': 'Honda', '5FN': 'Honda', '5J6': 'Honda', '19X': 'Honda', 'JHM': 'Honda', '19U': 'Acura', 'JH4': 'Acura', '4T1': 'Toyota', '4T3': 'Toyota', '5TD': 'Toyota', '5TF': 'Toyota', 'JTD': 'Toyota', 'JTE': 'Toyota', 'JTM': 'Toyota', 'JTN': 'Toyota', 'JTH': 'Lexus', 'JTJ': 'Lexus', '2T2': 'Lexus', '5YJ': 'Tesla', '7SA': 'Tesla', 'LRW': 'Tesla', '1N4': 'Nissan', '5N1': 'Nissan', 'JN1': 'Nissan', 'JN8': 'Nissan', '3N1': 'Nissan', 'KM8': 'Hyundai', '5NM': 'Hyundai', '5NP': 'Hyundai', 'KMH': 'Hyundai', '5XY': 'Kia', 'KND': 'Kia', 'KNA': 'Kia', 'WBA': 'BMW', 'WBS': 'BMW M', '5UX': 'BMW', '5YM': 'BMW', 'WDD': 'Mercedes-Benz', 'WDC': 'Mercedes-Benz', '4JG': 'Mercedes-Benz', 'W1K': 'Mercedes-Benz', 'W1N': 'Mercedes-Benz', 'WAU': 'Audi', 'WA1': 'Audi', 'WVW': 'Volkswagen', 'WVG': 'Volkswagen', '1VW': 'Volkswagen', '3VW': 'Volkswagen', 'WP0': 'Porsche', 'WP1': 'Porsche', 'SAL': 'Land Rover', 'SAJ': 'Jaguar', 'YV1': 'Volvo', 'YV4': 'Volvo', 'JF1': 'Subaru', 'JF2': 'Subaru', '4S4': 'Subaru', 'JM1': 'Mazda', 'JM3': 'Mazda', 'ZFF': 'Ferrari', 'ZHW': 'Lamborghini', 'SCF': 'Aston Martin', 'SCB': 'Bentley', 'SCA': 'Rolls-Royce', '1HD': 'Harley-Davidson', '7FA': 'Honda', '5UM': 'BMW', '1C3': 'Chrysler', '2T1': 'Toyota', '4JH': 'Mercedes-Benz' };
function vinCheck(v) {
  const s = String(v || '').toUpperCase().replace(/\s/g, '');
  if (!s) return null;
  if (s.length !== 17) return { ok: false, msg: `VIN must be 17 characters (has ${s.length})` };
  if (/[IOQ]/.test(s)) return { ok: false, msg: 'VIN cannot contain I, O or Q' };
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(s)) return { ok: false, msg: 'VIN has invalid characters' };
  let sum = 0; for (let i = 0; i < 17; i++) { const c = s[i]; sum += (/\d/.test(c) ? +c : VIN_MAP[c]) * VIN_W[i]; }
  const cd = sum % 11 === 10 ? 'X' : String(sum % 11), na = /^[1-5]/.test(s);
  const yi = VIN_YEAR.indexOf(s[9]); let year = null;
  if (yi >= 0) { const base = 1980 + yi, alt = base + 30, nowY = new Date().getFullYear() + 1; year = /[A-Z]/.test(s[6]) && alt <= nowY ? alt : (alt <= nowY && !/\d/.test(s[6]) ? alt : base); if (alt <= nowY && /[A-Z]/.test(s[6])) year = alt; else if (alt <= nowY && na) year = /\d/.test(s[6]) ? base : alt; }
  const make = WMI[s.slice(0, 3)] || null;
  if (s[8] !== cd) return { ok: !na, warn: true, year, make, msg: na ? `Check digit wrong (position 9 is ${s[8]}, should be ${cd}) — likely a typo` : `Check digit ${s[8]} ≠ ${cd} (non-North-American VINs may not use it)` };
  return { ok: true, year, make, msg: `Valid VIN${make ? ' · ' + make : ''}${year ? ' · ' + year : ''}` };
}
const ISO_V = (() => { const m = {}; let v = 10; for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { if (v % 11 === 0) v++; m[c] = v++; } return m; })();
function ctrCheck(v) {
  const s = String(v || '').toUpperCase().replace(/[\s\-/]/g, '');
  if (!s) return null;
  if (!/^[A-Z]{3}[UJZR]\d{7}$/.test(s)) return { ok: false, msg: 'Container no. should be 4 letters + 7 digits (e.g. MSCU1234565)' };
  let sum = 0; for (let i = 0; i < 10; i++) sum += (i < 4 ? ISO_V[s[i]] : +s[i]) * Math.pow(2, i);
  const cd = (sum % 11) % 10;
  return +s[10] === cd ? { ok: true, msg: 'Valid ISO 6346 container number' } : { ok: false, msg: `Check digit should be ${cd}, not ${s[10]} — check the number` };
}
const ctrFmt = v => { const s = String(v || '').toUpperCase().replace(/[\s\-/]/g, ''); return /^[A-Z]{4}\d{7}$/.test(s) ? `${s.slice(0, 4)} ${s.slice(4, 10)}-${s[10]}` : v; };
const yes = v => /^(y|yes|true|1)$/i.test(String(v || '').trim());
const no = v => /^(n|no|false|0)$/i.test(String(v || '').trim());

function checks(o) {
  const f = o.f || {}, I = [], add = (lv, msg, k) => I.push({ lv, msg, k });
  const rows = rowsUsed(o), K = o.kind, isVeh = K !== 'container';
  [['booking_no', 'Carrier booking no.'], ['exporter', 'Exporter (USPPI)'], ['consignee', 'Consignee'], ['carrier', 'Carrier'], ['vessel', 'Vessel'], ['pol', 'Port of loading'], ['pod', 'Foreign port of unloading']].forEach(([k, l]) => { if (!String(f[k] || '').trim()) add(o.status === 'Draft' ? 'w' : 'e', `${l} is missing`, k); });
  if (!rows.length) add('e', `No ${KINDS[K].unit}s listed`, 'rows');
  if (rows.length > maxRows(o)) add('e', `The template holds ${maxRows(o)} ${KINDS[K].unit}s — split into two receipts`, 'rows');
  if (f.exporter && !/\b(EIN|IRS|TAX ID|SSN)\b|\d{2}-\d{7}/i.test(f.exporter)) add('i', 'USPPI EIN / tax ID not shown in the exporter block (needed for AES)', 'exporter');
  // cut-off order
  const t = k => toDate(f[k]);
  if (K !== 'roro') {
    if (t('erd') && t('port_cutoff') && t('erd') > t('port_cutoff')) add('e', 'Earliest return date is after the port cut-off', 'erd');
    if (t('doc_cutoff') && t('port_cutoff') && t('doc_cutoff') > t('port_cutoff')) add('w', 'Doc cut-off is after the port cut-off — please confirm with the carrier', 'doc_cutoff');
    if (t('vgm_cutoff') && t('port_cutoff') && t('vgm_cutoff') > t('port_cutoff')) add('w', 'VGM cut-off is after the port cut-off — please confirm', 'vgm_cutoff');
  } else {
    if (t('receiving_opens') && t('cargo_cutoff') && t('receiving_opens') > t('cargo_cutoff')) add('e', 'Receiving opens after the cargo cut-off', 'receiving_opens');
    if (t('cargo_cutoff') && !f.title_cutoff) add('w', 'CBP title cut-off (72 h before export) not set', 'title_cutoff');
    if (t('title_cutoff') && t('cargo_cutoff') && t('title_cutoff') > t('cargo_cutoff')) add('w', 'Title cut-off is after the cargo cut-off', 'title_cutoff');
  }
  const live = !['Delivered to terminal', 'Cancelled'].includes(o.status);
  if (live) cutoffs(o).forEach(c => { if (c.h != null && c.h < 0 && !['erd', 'receiving_opens'].includes(c.k)) add('e', `${c.l} has passed (${fmtDT(c.at)})`, c.k); else if (c.h != null && c.h < 48 && !['erd', 'receiving_opens'].includes(c.k)) add('w', `${c.l} in ${Math.max(0, Math.round(c.h))} h (${fmtDT(c.at)})`, c.k); });
  // vehicles: CBP rules
  if (isVeh) {
    const vins = rows.map(r => String(r.vin || '').toUpperCase().replace(/\s/g, ''));
    rows.forEach((r, i) => {
      const vc = vinCheck(r.vin); if (!r.vin) add('e', `Line ${i + 1}: VIN missing`, 'rows'); else if (vc && !vc.ok) add('e', `Line ${i + 1}: ${vc.msg}`, 'rows'); else if (vc && vc.warn) add('i', `Line ${i + 1}: ${vc.msg}`, 'rows');
      if (vc && vc.year && r.year && +r.year !== vc.year && Math.abs(+r.year - vc.year) !== 30) add('w', `Line ${i + 1}: year ${r.year} but VIN says ${vc.year}`, 'rows');
      if (K === 'vehicle' && !r.title_no) add('w', `Line ${i + 1}: title no. / state missing`, 'rows');
      if (K === 'vehicle' && /electric|hybrid|ev\b|phev/i.test(r.fuel || '') && !yes(f.ev_un3171)) add('w', `Line ${i + 1}: ${r.fuel} — mark EV/Hybrid UN3171 Class 9 = Y`, 'ev_un3171');
      if (K === 'roro' && no(r.running)) add('i', `Line ${i + 1}: non-running unit — book forklift / winch at the terminal`, 'rows');
      if (K === 'roro' && [r.length_m, r.width_m, r.height_m].some(x => num(x) > (x === r.length_m ? 12 : 3.2))) add('w', `Line ${i + 1}: oversize dimensions — check high & heavy rates`, 'rows');
    });
    vins.forEach((v, i) => { if (v && vins.indexOf(v) !== i) add('e', `VIN ${v} is listed twice`, 'rows'); });
    const dupe = list().filter(x => x.id !== o.id && x.status !== 'Cancelled' && x.kind !== 'container').flatMap(x => rowsUsed(x).map(r => ({ v: String(r.vin || '').toUpperCase(), x })));
    vins.forEach(v => { const d = v && dupe.find(z => z.v === v); if (d) add('w', `VIN ${v} is also on ${d.x.dr_no || 'another receipt'}`, 'rows'); });
    if (f.titles_rcvd !== undefined && !yes(f.titles_rcvd) && rows.length) add(o.status === 'Draft' ? 'w' : 'e', 'Original titles not received — CBP needs them 72 h before export', 'titles_rcvd');
    if (!f.titles_rcvd && rows.length) add('w', 'Original titles received (Y/N) not answered', 'titles_rcvd');
    if (no(f.fuel_quarter)) add('e', 'Fuel must be ¼ tank or less', 'fuel_quarter');
    if (K === 'vehicle' && no(f.battery_disc) && !rows.some(r => /electric/i.test(r.fuel || ''))) add('w', 'Batteries should be disconnected for containerised vehicles', 'battery_disc');
    if (K === 'roro' && no(f.battery_conn)) add('w', 'RoRo units must arrive with battery connected (driven on board)', 'battery_conn');
    if (yes(f.personal_effects)) add('e', 'Personal effects inside vehicles are not allowed', 'personal_effects');
    if (f.keys_qty !== undefined && f.keys_qty !== '' && num(f.keys_qty) < rows.length) add('w', `Keys received (${f.keys_qty}) fewer than vehicles (${rows.length})`, 'keys_qty');
    if (K === 'roro') { const t72 = t('cargo_cutoff'), tc = t('title_cutoff'); if (t72 && tc && (t72 - tc) / 36e5 < 72) add('w', 'Title cut-off is less than 72 h before cargo cut-off', 'title_cutoff'); }
  }
  // containers
  if (K !== 'roro') {
    const cn = K === 'container' ? rows.map(r => r.container_no) : [f.container_no];
    cn.forEach((c, i) => { const r = ctrCheck(c); if (r && !r.ok) add('w', `${K === 'container' ? 'Line ' + (i + 1) + ': ' : ''}${r.msg}`, K === 'container' ? 'rows' : 'container_no'); });
    if (K === 'container') {
      rows.forEach((r, i) => { if (!r.seal_no && ['Received at warehouse', 'Delivered to terminal'].includes(o.status)) add('w', `Line ${i + 1}: seal no. missing`, 'rows'); if (num(r.gross_kg) && num(r.vgm_kg) && num(r.vgm_kg) < num(r.gross_kg)) add('e', `Line ${i + 1}: VGM is less than cargo gross weight (VGM includes tare)`, 'rows');
        const mx = /20/.test(r.size_type || '') ? 28200 : /40|45/.test(r.size_type || '') ? 28800 : null; if (mx && num(r.gross_kg) > mx) add('w', `Line ${i + 1}: cargo ${num(r.gross_kg).toLocaleString()} kg exceeds typical ${r.size_type} payload`, 'rows'); });
      if (rows.length && !rows.some(r => num(r.vgm_kg))) add(o.status === 'Draft' ? 'i' : 'w', 'VGM (kg) not entered — required before the VGM cut-off (SOLAS)', 'rows');
      if (yes(f.hazardous) && (!f.un_no || !f.imo_class)) add('e', 'Hazardous cargo needs UN number and IMO class', !f.un_no ? 'un_no' : 'imo_class');
      if (f.un_no && !/^(UN)?\s?\d{4}$/i.test(f.un_no.trim())) add('w', 'UN number should be 4 digits (e.g. UN1993)', 'un_no');
      if (rows.some(r => /R[FH]|reefer/i.test(r.size_type || '')) && !f.reefer_temp) add('e', 'Reefer container — set temperature', 'reefer_temp');
    }
    if (K === 'vehicle' && f.vgm_kg && num(f.vgm_kg) && rows.length && num(f.vgm_kg) < rows.reduce((a, r) => a + (num(r.weight_kg) || 0), 0)) add('e', 'VGM is less than the total vehicle weight', 'vgm_kg');
    if ((f.vgm_kg || (K === 'container' && rows.some(r => num(r.vgm_kg)))) && !f.vgm_signatory) add('w', 'VGM signatory name missing', 'vgm_signatory');
    if ((f.vgm_kg || f.vgm_signatory) && !f.vgm_method) add('w', 'VGM method (1 or 2) not set', 'vgm_method');
  }
  // AES / ITN
  const noeei = /^NOEEI\s/i.test(f.itn || '');   // an AES exemption legend (e.g. NOEEI 30.37(a)) instead of an ITN
  if (noeei && isVeh) add('e', 'Used vehicles always need EEI — an exemption (NOEEI) cannot be used; enter the ITN', 'itn');
  else if (f.itn && !noeei && !/^X\d{14}$/i.test(f.itn.replace(/\s/g, ''))) add('w', 'ITN format is X + 14 digits (e.g. X20261125000123) — or an exemption such as NOEEI 30.37(a)', 'itn');
  if (!f.itn && o.status !== 'Draft') add(isVeh ? 'e' : 'w', isVeh ? 'ITN / AES no. required — vehicles always need EEI filing' : 'ITN / AES no. missing (required if value > $2,500 per Schedule B or licensable)', 'itn');
  if (!f.itn && o.status === 'Draft' && isVeh) add('i', 'ITN / AES needed for used vehicle exports', 'itn');
  // receipt workflow
  if (['Received at warehouse', 'Delivered to terminal'].includes(o.status) && !f.recv_date) add('w', 'Received date not filled in', 'recv_date');
  if (o.status === 'Delivered to terminal' && !f.deliv_date) add('w', 'Delivered-to-terminal date not filled in', 'deliv_date');
  if (f.recv_damage && f.recv_damage.trim()) add('i', 'Damage noted at receipt — attach photos to the file', 'recv_damage');
  return I;
}

/* ======================= paste → extract (built-in AI) ======================= */
const CARRIERS = ['MSC', 'Maersk', 'CMA CGM', 'Hapag-Lloyd', 'ONE', 'Evergreen', 'COSCO', 'OOCL', 'Yang Ming', 'HMM', 'ZIM', 'Wallenius Wilhelmsen', 'Höegh Autoliners', 'Hoegh Autoliners', 'Grimaldi', 'NYK', 'K Line', 'Glovis', 'ACL', 'Crowley', 'Seaboard', 'King Ocean', 'Tropical Shipping', 'Sallaum', 'ARC', 'Liberty Global Logistics'];
function extractLocal(text, kind) {
  const T = String(text || ''), f = {}, rows = [];
  const grab = (re, k, fx = x => x) => { const m = re.exec(T); if (m && m[1] && !f[k]) f[k] = fx(m[1].trim()); };
  const dt = s => { // 28-Nov-2026 08:00 · 11/28/2026 08:00 · 2026-11-28 08:00 · 28NOV26 0800
    s = String(s).trim(); let m, y, mo, d, hh = null, mi = null;
    if ((m = /(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):?(\d{2}))?/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; if (m[4]) { hh = +m[4]; mi = +m[5]; } }
    else if ((m = /(\d{1,2})[-\s/.]?([A-Za-z]{3})[A-Za-z]*[-\s/.,]*(\d{2,4})(?:[ ,T]+(\d{1,2}):?(\d{2}))?/.exec(s))) { d = +m[1]; mo = MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase()) + 1; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; if (m[4]) { hh = +m[4]; mi = +m[5]; } }
    else if ((m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ ,T]+(\d{1,2}):?(\d{2}))?/.exec(s))) { mo = +m[1]; d = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; if (m[4]) { hh = +m[4]; mi = +m[5]; } }
    if (!y || !mo || !d) return null;
    return `${y}-${pad2(mo)}-${pad2(d)}` + (hh != null ? `T${pad2(hh)}:${pad2(mi)}` : 'T00:00');
  };
  const D = '([0-9]{1,4}[-/. ]?(?:[A-Za-z]{3,9}|[0-9]{1,2})[-/., ]*[0-9]{2,4}(?:[ ,T]+[0-9]{1,2}:?[0-9]{2})?(?:\\s*(?:hrs|h))?)';
  grab(/(?:booking|bkg)\s*(?:no\.?|number|ref(?:erence)?|#)?\s*[:#]\s*([A-Z0-9-]*\d[A-Z0-9-]{4,20})/i, 'booking_no');
  grab(/(?:booking|bkg)\s*(?:no\.?|number|#)\s*([A-Z0-9-]*\d[A-Z0-9-]{4,20})/i, 'booking_no');
  { const m = /vessel\s*\/\s*voy(?:age)?\.?\s*[:\-]?\s*(?:M\/?V\.?\s*)?([A-Z][A-Z0-9 .'-]{2,30}?)\s*\/\s*([A-Z0-9]{2,10})\b/i.exec(T); if (m) { f.vessel = m[1].trim().toUpperCase(); f.voyage = m[2].toUpperCase(); } }
  grab(/vessel(?:\s*name)?\s*[:\-]\s*(?:M\/?V\.?\s*)?([A-Z][A-Z0-9 .'-]{2,30}?)(?=\s*(?:\/|voy|v\.|\n|,|$))/i, 'vessel', v => v.toUpperCase());
  grab(/\bvoy(?:age)?(?:\s*no\.?)?\s*[:\-#]\s*([A-Z0-9]{2,10})/i, 'voyage', v => v.toUpperCase());
  const PLACE = '([^\\n;]{3,50}?)(?=\\s{2,}|\\t|\\s+(?:POD|POL|port of|final|place)\\b|\\n|$)';
  grab(new RegExp('(?:port\\s*of\\s*loading|\\bPOL\\b|load(?:ing)?\\s*port)\\s*[:\\-]\\s*' + PLACE, 'i'), 'pol');
  grab(new RegExp('(?:port\\s*of\\s*discharge|\\bPOD\\b|discharge\\s*port|port\\s*of\\s*unloading)\\s*[:\\-]\\s*' + PLACE, 'i'), 'pod');
  grab(/(?:place\s*of\s*receipt)\s*[:\-]\s*([^\n;]{3,40})/i, 'place_of_receipt');
  grab(/(?:final\s*destination|place\s*of\s*delivery)\s*[:\-]\s*([^\n;]{3,40})/i, 'final_destination');
  grab(/(?:terminal|loading\s*pier|return\s*(?:to|location)|full\s*(?:return|delivery))\s*[:\-]\s*([^\n;]{3,60})/i, kind === 'roro' ? 'roro_terminal' : 'loading_pier');
  grab(/(?:empty\s*(?:pick[\s-]*up|release)\s*(?:location|depot)?)\s*[:\-]\s*([^\n;]{3,60})/i, 'empty_pickup');
  grab(/(?:release|pick[\s-]*up)\s*(?:no\.?|number|#|ref)\s*[:\-]?\s*([A-Z0-9-]{4,20})/i, 'release_no');
  grab(new RegExp('(?:ERD|earliest\\s*(?:return|receiving)(?:\\s*date)?)\\s*[:\\-]?\\s*' + D, 'i'), kind === 'roro' ? 'receiving_opens' : 'erd', dt);
  grab(new RegExp('(?:receiving\\s*opens?)\\s*[:\\-]?\\s*' + D, 'i'), 'receiving_opens', dt);
  grab(new RegExp('(?:port|cargo|CY|terminal|FCL)\\s*cut[\\s-]*off\\s*[:\\-]?\\s*' + D, 'i'), kind === 'roro' ? 'cargo_cutoff' : 'port_cutoff', dt);
  grab(new RegExp('(?:doc(?:ument(?:ation)?)?s?|SI|B\\/?L)\\s*cut[\\s-]*off\\s*[:\\-]?\\s*' + D, 'i'), 'doc_cutoff', dt);
  grab(new RegExp('VGM\\s*cut[\\s-]*off\\s*[:\\-]?\\s*' + D, 'i'), 'vgm_cutoff', dt);
  grab(new RegExp('(?:title|CBP|customs)\\s*cut[\\s-]*off\\s*[:\\-]?\\s*' + D, 'i'), 'title_cutoff', dt);
  grab(/\b(X\d{14})\b/i, 'itn', v => v.toUpperCase());
  grab(/(?:gate[\s-]*in|terminal\s*receipt)\s*(?:no\.?|#)?\s*[:\-]?\s*([A-Z0-9-]{4,20})/i, 'gate_in_no');
  grab(/(?:receiving\s*hours?)\s*[:\-]\s*([^\n]{3,40})/i, 'receiving_hours');
  const car = CARRIERS.find(c => new RegExp('\\b' + c.replace(/[-]/g, '[- ]?') + '\\b', 'i').test(T)); if (car) f.carrier = car === 'Hoegh Autoliners' ? 'Höegh Autoliners' : car;
  if (!f.vessel) { const m = /\bM\/?V\.?\s+([A-Z][A-Z .'-]{2,25}?)\s*(?:\/|V\.|VOY|\n)/i.exec(T); if (m) f.vessel = m[1].trim().toUpperCase(); }
  if (kind === 'container') {
    const seen = new Set(); let m; const re = /\b([A-Z]{3}[UJZ])\s?-?(\d{6})\s?-?(\d)\b/g;
    while ((m = re.exec(T))) { const c = m[1] + m[2] + m[3]; if (seen.has(c)) continue; seen.add(c); const tail = T.slice(m.index, m.index + 120);
      const st = /\b(20|40|45)\s*'?\s*(GP|DV|DC|HC|HQ|RF|RH|OT|FR|ST)\b/i.exec(tail), seal = /seal\s*(?:no\.?|#)?\s*[:\-]?\s*([A-Z0-9-]{5,15})/i.exec(tail);
      rows.push({ container_no: ctrFmt(c), size_type: st ? st[1] + st[2].toUpperCase().replace('HQ', 'HC').replace('DV', 'GP').replace('DC', 'GP') : '', seal_no: seal ? seal[1] : '' }); }
    if (!rows.length) { const q = /(\d+)\s*x\s*(20|40|45)\s*'?\s*(GP|DV|DC|HC|HQ|RF|RH|OT|FR)/i.exec(T); if (q) for (let i = 0; i < Math.min(+q[1], 5); i++) rows.push({ size_type: q[2] + q[3].toUpperCase().replace('HQ', 'HC').replace('DV', 'GP').replace('DC', 'GP') }); }
  } else {
    const seen = new Set(); let m; const re = /\b([A-HJ-NPR-Z0-9]{17})\b/g;
    while ((m = re.exec(T))) { const v = m[1].toUpperCase(); if (!/\d/.test(v) || !/[A-Z]/.test(v) || seen.has(v)) continue; seen.add(v); const vc = vinCheck(v) || {};
      const line = T.slice(Math.max(0, T.lastIndexOf('\n', m.index) + 1), T.indexOf('\n', m.index) < 0 ? undefined : T.indexOf('\n', m.index));
      const yr = /\b(19[89]\d|20[0-3]\d)\b/.exec(line), r = { vin: v, year: yr ? +yr[1] : vc.year || '' };
      const words = line.replace(v, '').replace(yr ? yr[0] : '', '').replace(/[|,;\t]+/g, ' ').trim();
      const mk = vc.make && vc.make.split(' ')[0];
      if (kind === 'roro') r.make_model = words.split(/\s{2,}|\s-\s/)[0].slice(0, 30) || vc.make || '';
      else { const w = words.split(/\s+/).filter(Boolean); r.make = (mk && w.find(x => x.toLowerCase() === mk.toLowerCase())) || vc.make || w[0] || ''; r.model = w.filter(x => x !== r.make).slice(0, 3).join(' '); if (/electric|tesla|\bev\b/i.test(line + ' ' + (vc.make || ''))) r.fuel = 'Electric'; else if (/hybrid/i.test(line)) r.fuel = 'Hybrid'; else if (/diesel/i.test(line)) r.fuel = 'Diesel'; }
      rows.push(r); }
  }
  return { fields: f, rows };
}

/* ======================= CRM + booking links ======================= */
const crmOrgs = () => Object.values(LS.get('mgl_crm_orgs', {})).filter(o => o && o.name && !o.deleted && o.status !== 'Archived');
function partyBlock(o, withTax) {
  const city = [o.city, [o.state, o.postal].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [o.name, [o.address, city, o.country].filter(Boolean).join(', '), withTax && (o.comp?.tax_id || o.tax_id) ? 'EIN: ' + (o.comp?.tax_id || o.tax_id) : '', [o.phone, o.email].filter(Boolean).join(' | ')].filter(Boolean).join('\n');
}
function applyCRM(key, name) {
  const o = crmOrgs().find(x => x.name.toLowerCase() === String(name).trim().toLowerCase()); if (!o) return false;
  const pc = (o.contacts || []).find(c => c.primary) || (o.contacts || [])[0] || {};
  if (key === 'trucker') { cur.f.trucker = o.name; if (!cur.f.trucker_contact && pc.name) cur.f.trucker_contact = pc.name; if (!cur.f.trucker_phone) cur.f.trucker_phone = [pc.phone || pc.mobile || o.phone, pc.email || o.email].filter(Boolean).join(' / '); }
  else cur.f[key] = partyBlock(o, key === 'exporter');
  if (key === 'exporter' && !cur.f.pickup_contact && pc.name) cur.f.pickup_contact = [pc.name, pc.phone || pc.mobile].filter(Boolean).join(', ');
  return true;
}
async function bookingList() {
  let items = [];
  if (apiOn()) { try { items = (await api('GET', '/bookings')).items.map(x => x.record); } catch (e) { toast('Server bookings unavailable — showing this browser\'s bookings', 'err'); } }
  const seen = new Set(items.map(b => b && b.ref)); Object.values(LS.get('mgl_bookings', {})).forEach(b => { if (b && !seen.has(b.ref)) items.push(b); });
  return items.filter(b => b && b.ref && b.form).sort((a, b) => String(b.ref).localeCompare(a.ref));
}
function fromBooking(b, kind) {
  const d = b.form || {}, conf = Object.entries(b.req || {}).find(([, q]) => q.status === 'Confirmed'), q = conf ? conf[1] : {};
  const cid = conf ? conf[0] : (d.carriers || [])[0] || '';
  const cname = cid ? (window.MGL_CARRIERS?.[cid] || cid.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())) : '';
  const vv = String(q.vessel || d.vessel || ''), vm = /^(.*?)(?:\s*(?:\/|v\.|voy\.?)\s*([A-Z0-9]+))?$/i.exec(vv) || [];
  const f = { booking_no: q.bkg_no || d.carrier_bkg || '', exporter: d.shipper || '', consignee: d.consignee || '', notify: d.notify || '', forwarder_ref: b.ref, carrier: cname.length > 3 ? cname : cname.toUpperCase(),
    vessel: (vm[1] || '').trim().toUpperCase(), voyage: (vm[2] || d.voyage || '').toUpperCase(), place_of_receipt: d.receipt || '', pol: d.pol || '', pod: d.pod || '', final_destination: d.delivery || '' };
  if (d.contact_name || d.contact_email) f.booking_entity = `${S.entity || 'Miami Global Lines'}\n${[d.contact_name, d.contact_email, d.contact_phone].filter(Boolean).join(' | ')}`;
  const rows = [];
  if (kind === 'container') (d.containers || []).forEach(c => { const qty = Math.max(1, Math.min(5, parseInt(c.qty, 10) || 1)); const st = /\((\w+)\)/.exec(c.type || ''); for (let i = 0; i < qty && rows.length < 5; i++) rows.push({ size_type: st ? st[1] : c.type || '', commodity: firstLine((d.cargo || [])[0]?.desc || '') }); });
  if (kind === 'roro') (d.roro || []).forEach(v => { if (rows.length < 6) rows.push({ make_model: [v.make, v.model].filter(Boolean).join(' ') || v.desc || '', vin: v.vin || '', year: v.year || '', length_m: v.l || v.length || '', width_m: v.w || v.width || '', height_m: v.h || v.height || '', weight_kg: v.weight || v.kg || '' }); });
  if (kind === 'vehicle' && (d.containers || [])[0]) { const st = /\((\w+)\)/.exec(d.containers[0].type || ''); f.size_type = st ? st[1] : ''; }
  return { f: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v != null)), rows };
}

/* ======================= rendering ======================= */
function show(v) {
  if (view === 'edit' && v !== 'edit') save(true);
  view = v; $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('.nav a').forEach(a => a.classList.toggle('act', a.dataset.nav === v || (v === 'edit' && a.dataset.nav === 'list')));
  document.body.classList.toggle('editing', v === 'edit');
  if (v === 'dash') renderDash(); if (v === 'list') renderList(); if (v === 'edit') renderEditor(); if (v === 'settings') renderSettings();
  window.scrollTo(0, 0); renderAside();
}
function updateCounts() { const L = list(); $('#cnt-list').textContent = L.filter(o => !['Delivered to terminal', 'Cancelled'].includes(o.status)).length; const due = L.filter(o => o.status !== 'Cancelled' && o.status !== 'Delivered to terminal' && cutoffs(o).some(c => c.h != null && c.h < 48 && !['erd', 'receiving_opens'].includes(c.k))).length; const el = $('#cnt-due'); el.hidden = !due; el.textContent = due; }
const pill = s => `<span class="pill ${STPILL[s] || ''}">${esc(s)}</span>`;
const kindTag = k => `<span class="kt kt-${k}">${KINDS[k].ico} ${KINDS[k].name}</span>`;
const hrsTxt = h => h == null ? '' : h < 0 ? `${Math.round(-h)} h ago` : h < 48 ? `in ${Math.round(h)} h` : `in ${Math.round(h / 24)} d`;

function renderDash() {
  const L = list(), open = L.filter(o => !['Delivered to terminal', 'Cancelled'].includes(o.status));
  const wk = Date.now() - 7 * 864e5;
  const atRisk = []; open.forEach(o => cutoffs(o).forEach(c => { if (!['erd', 'receiving_opens'].includes(c.k) && c.h != null && c.h < (+S.warnHours || 72)) atRisk.push({ o, ...c }); })); atRisk.sort((a, b) => a.h - b.h);
  const issues = open.map(o => ({ o, i: checks(o).filter(x => x.lv === 'e') })).filter(x => x.i.length);
  const units = open.reduce((a, o) => a + unitsOf(o), 0);
  $('#d-kpis').innerHTML = [['Open receipts', open.length, ''], [`Cut-offs < ${S.warnHours || 72} h`, atRisk.length, atRisk.some(a => a.h < 24) ? 'badk' : atRisk.length ? 'warnk' : ''], ['At warehouse', L.filter(o => o.status === 'Received at warehouse').length, ''],
    ['Delivered (7 days)', L.filter(o => o.status === 'Delivered to terminal' && (o.events || []).some(e => e.status === 'Delivered to terminal' && new Date(e.at) > wk)).length, ''], ['Units open', units, ''], ['With errors', issues.length, issues.length ? 'badk' : '']]
    .map(([l, v, c]) => `<div class="kpi ${c}"><small>${l}</small><strong>${v}</strong></div>`).join('');
  $('#d-pipe').innerHTML = STATUSES.map(s => { const n = L.filter(o => o.status === s).length; return `<button class="stage" data-filter-status="${esc(s)}"><strong>${n}</strong><span>${pill(s)}</span></button>`; }).join('<span class="arr">›</span>');
  $('#d-cut').innerHTML = atRisk.length ? `<table class="rp"><thead><tr><th>When</th><th>Cut-off</th><th>Receipt</th><th>Booking</th><th>Vessel</th><th>Status</th></tr></thead><tbody>${atRisk.slice(0, 20).map(a => `<tr data-open="${esc(a.o.id)}" class="${a.h < 0 ? 'late' : a.h < 24 ? 'soon' : ''}"><td><b>${hrsTxt(a.h)}</b><br><small>${fmtDT(a.at)}</small></td><td>${esc(a.l)}</td><td><a>${esc(a.o.dr_no || 'New')}</a><br><small>${kindTag(a.o.kind)}</small></td><td>${esc(a.o.f.booking_no || '')}</td><td>${esc([a.o.f.vessel, a.o.f.voyage].filter(Boolean).join(' / '))}</td><td>${pill(a.o.status)}</td></tr>`).join('')}</tbody></table>` : `<p class="hint">No cut-offs in the next ${S.warnHours || 72} hours. 👍</p>`;
  $('#d-issues').innerHTML = issues.length ? issues.slice(0, 10).map(x => `<div class="iss e"><b>!</b><div><a data-open="${esc(x.o.id)}">${esc(x.o.dr_no || 'New receipt')}</a> · ${esc(firstLine(x.o.f.exporter) || '')}<br><small>${x.i.slice(0, 3).map(i => esc(i.msg)).join(' · ')}${x.i.length > 3 ? ` · +${x.i.length - 3} more` : ''}</small></div></div>`).join('') : '<p class="hint">No blocking issues on open receipts.</p>';
  $('#d-recent').innerHTML = L.length ? `<table class="rp"><tbody>${L.sort((a, b) => String(b.updated).localeCompare(a.updated)).slice(0, 8).map(o => `<tr data-open="${esc(o.id)}"><td><a>${esc(o.dr_no || 'New')}</a></td><td>${kindTag(o.kind)}</td><td>${esc(firstLine(o.f.exporter))}</td><td>${esc(o.f.booking_no || '')}</td><td>${pill(o.status)}</td><td class="hint">${fmtTS(o.updated)}</td></tr>`).join('')}</tbody></table>` : `<div class="empty"><b>No dock receipts yet.</b><p>Create one from a booking, paste a carrier confirmation, or start blank.</p><button class="btn btn-p" data-act="new">＋ New dock receipt</button></div>`;
  $('#d-ins').innerHTML = insightsLocal(L).map(s => `<li>${s}</li>`).join('');
}
function insightsLocal(L) {
  const out = [], open = L.filter(o => !['Delivered to terminal', 'Cancelled'].includes(o.status));
  if (!L.length) return ['Start with <b>＋ New dock receipt</b> — pick Vehicle, RoRo or Container; the printout is the exact MGL template.'];
  const by = k => open.filter(o => o.kind === k).length;
  out.push(`${open.length} open receipt(s): ${by('vehicle')} vehicle, ${by('roro')} RoRo, ${by('container')} container — ${open.reduce((a, o) => a + unitsOf(o), 0)} unit(s) in the pipeline.`);
  const late = open.filter(o => cutoffs(o).some(c => c.h < 0 && !['erd', 'receiving_opens'].includes(c.k)));
  if (late.length) out.push(`<b>${late.length}</b> receipt(s) have a <b>passed cut-off</b> and are not delivered — roll or re-book: ${late.slice(0, 4).map(o => `<a data-open="${esc(o.id)}">${esc(o.dr_no)}</a>`).join(', ')}.`);
  const notitle = open.filter(o => o.kind !== 'container' && !yes(o.f.titles_rcvd) && rowsUsed(o).length);
  if (notitle.length) out.push(`${notitle.length} vehicle receipt(s) without original titles — CBP needs titles + VIN 72 h before export: ${notitle.slice(0, 4).map(o => `<a data-open="${esc(o.id)}">${esc(o.dr_no)}</a>`).join(', ')}.`);
  const noitn = open.filter(o => !o.f.itn && o.status !== 'Draft'); if (noitn.length) out.push(`${noitn.length} issued receipt(s) still without ITN / AES number.`);
  const wh = L.filter(o => o.status === 'Received at warehouse'); if (wh.length) { const old = wh.filter(o => o.f.recv_date && (Date.now() - toDate(o.f.recv_date)) / 864e5 > 5); out.push(`${wh.length} at the warehouse${old.length ? `, <b>${old.length}</b> waiting more than 5 days (storage charges?)` : ''}.`); }
  const car = {}; open.forEach(o => { if (o.f.carrier) car[o.f.carrier] = (car[o.f.carrier] || 0) + 1; }); const top = Object.entries(car).sort((a, b) => b[1] - a[1])[0]; if (top) out.push(`Busiest carrier: <b>${esc(top[0])}</b> (${top[1]} open receipts).`);
  return out;
}

function filtered() {
  const q = ($('#f-q').value || '').toLowerCase().trim(), st = $('#f-status').value, k = $('#f-kind').value;
  let L = list().filter(o => (!st || (st === 'open' ? !['Delivered to terminal', 'Cancelled'].includes(o.status) : o.status === st)) && (!k || o.kind === k));
  if (q) L = L.filter(o => [o.dr_no, o.ref, o.status, ...Object.values(o.f || {}), ...rowsUsed(o).flatMap(r => Object.values(r))].join(' ').toLowerCase().includes(q));
  const key = o => sortK === 'cutoff' ? cutoffOf(o) || '9999' : sortK === 'units' ? unitsOf(o) : sortK === 'exporter' ? firstLine(o.f.exporter).toLowerCase() : sortK === 'dr_no' ? o.dr_no || '' : sortK === 'status' ? STATUSES.indexOf(o.status) : sortK === 'booking' ? o.f.booking_no || '' : o.updated;
  return L.sort((a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * sortD; });
}
function renderList() {
  const L = filtered();
  $('#rbody').innerHTML = L.length ? L.map(o => { const c = cutoffOf(o), h = hoursTo(c), e = checks(o).filter(i => i.lv === 'e').length; const live = !['Delivered to terminal', 'Cancelled'].includes(o.status);
    return `<tr data-open="${esc(o.id)}"><td><a class="mono">${esc(o.dr_no || '(new)')}</a>${PENDING.has(o.id) ? ' <small title="Waiting to sync">⟳</small>' : ''}</td><td>${kindTag(o.kind)}</td><td>${pill(o.status)}</td><td class="mono">${esc(o.ref || o.f.forwarder_ref || '')}</td><td>${esc(o.f.booking_no || '')}</td><td class="ell">${esc(firstLine(o.f.exporter))}</td><td>${esc([o.f.vessel, o.f.voyage].filter(Boolean).join(' / '))}</td><td>${esc(o.f.pod || '')}</td><td class="n">${unitsOf(o)}</td><td class="${live && h != null && h < 0 ? 'late' : live && h != null && h < 48 ? 'soon' : ''}">${c ? fmtDT(c) : ''}${live && h != null && h < 72 ? `<br><small>${hrsTxt(h)}</small>` : ''}</td><td>${e ? `<span class="pill bad">${e}</span>` : '<span class="pill ok">✓</span>'}</td></tr>`; }).join('')
    : `<tr><td colspan="11"><div class="empty"><b>No dock receipts match.</b><p>Change the filters or create a new receipt.</p></div></td></tr>`;
  $('#r-count').textContent = `${L.length} of ${list().length}`;
  $$('#rtable th[data-k]').forEach(th => th.classList.toggle('sorted', th.dataset.k === sortK));
}

/* ---------- editor ---------- */
const SECTION_ICONS = { Header: '#', Parties: '1', 'Booking & Routing': '2', 'Equipment & Cut-Offs': '3', 'Roro Terminal & Cut-Offs': '3', 'Container & Vehicle Details': '4', 'Vehicle Details': '4', 'Cargo Details': '4', 'Trucker / Inland Carrier': '5', 'Receipt & Delivery': '6' };
const DL = { shipment_mode: 'dl-mode', size_type: 'dl-size', fuel: 'dl-fuel', carrier: 'dl-carrier', exporter: 'dl-crm', consignee: 'dl-crm', notify: 'dl-crm', trucker: 'dl-crm', color: 'dl-color' };
const PH = { booking_no: 'e.g. MSCU7745120', vessel: 'e.g. MSC ANNA', voyage: 'e.g. FL547A', itn: 'X + 14 digits', exporter: 'Type or pick from CRM — name, address, EIN', consignee: 'Name and full address', loading_pier: 'e.g. SFCT – Port Miami', roro_terminal: 'e.g. Blount Island Marine Terminal', un_no: 'UN1993', reefer_temp: '-18 °C', container_no: 'MSCU 123456-7', keys_qty: '0' };
function inputFor(fd, v) {
  const k = fd.key, val = v ?? '', a = `data-k="${k}" id="fld-${k}"`;
  if (fd.type === 'yn') return `<div class="yn" role="radiogroup" ${a}>${['Y', 'N'].map(x => `<button type="button" class="ynb ${String(val).toUpperCase() === x ? 'on ' + x : ''}" data-yn="${x}" aria-pressed="${String(val).toUpperCase() === x}">${x === 'Y' ? 'Yes' : 'No'}</button>`).join('')}</div>`;
  if (fd.type === 'select12') return `<select ${a}><option value=""></option><option value="1" ${val == 1 ? 'selected' : ''}>1 — Weighed packed container</option><option value="2" ${val == 2 ? 'selected' : ''}>2 — Sum of contents + tare</option></select>`;
  if (fd.multiline) return `<textarea ${a} rows="${k.includes('instructions') || k === 'remarks' ? 2 : 3}" placeholder="${esc(PH[k] || '')}"${DL[k] ? ` data-crm="1"` : ''}>${esc(val)}</textarea>${DL[k] === 'dl-crm' ? `<input class="crmpick" data-crm-for="${k}" list="dl-crm" placeholder="🔎 Fill from CRM…" aria-label="Fill ${esc(fd.label)} from CRM">` : ''}`;
  const typ = fd.type === 'datetime' ? 'datetime-local' : fd.type === 'date' ? 'date' : fd.type === 'time' ? 'time' : fd.type === 'number' ? 'number' : 'text';
  const vv = typ === 'date' ? String(val).slice(0, 10) : typ === 'datetime-local' ? String(val).slice(0, 16) : val;
  return `<input ${a} type="${typ}" value="${esc(vv)}" ${DL[k] ? `list="${DL[k]}"` : ''} placeholder="${esc(PH[k] || '')}"${k === 'dr_no' ? ' readonly title="Assigned automatically"' : ''}${typ === 'number' ? ' step="any"' : ''}>`;
}
function renderEditor() {
  const o = cur, sp = spec(o);
  $('#e-no').textContent = o.dr_no || 'New dock receipt'; $('#e-kind').innerHTML = kindTag(o.kind); $('#e-status').innerHTML = pill(o.status);
  $('#e-ref').value = o.ref || ''; $('#e-sub').textContent = `${sp.title} · ${[o.f.booking_no, firstLine(o.f.exporter)].filter(Boolean).join(' · ') || 'not yet filled'}`;
  const nextSt = { Draft: 'Issued', Issued: 'Received at warehouse', 'Received at warehouse': 'Delivered to terminal' }[o.status];
  $('#e-next').hidden = !nextSt; $('#e-next').textContent = nextSt === 'Issued' ? '✓ Issue receipt' : nextSt === 'Received at warehouse' ? `📥 Mark received at warehouse` : nextSt ? '🚚 Mark delivered to terminal' : ''; $('#e-next').dataset.to = nextSt || '';
  // form sections
  const groups = []; sp.fields.forEach(fd => { let g = groups.find(x => x.name === fd.section); if (!g) groups.push(g = { name: fd.section, fields: [] }); g.fields.push(fd); });
  let html = '';
  groups.forEach((g, gi) => {
    const isRecv = /Receipt/.test(g.name);
    html += `<section class="card fsec" id="sec-${gi}"><h2><span class="num">${SECTION_ICONS[g.name] || gi}</span>${g.name === 'Header' ? 'Receipt header' : esc(g.name)}${gi === 1 ? '<span class="r"><button class="btn btn-s" data-act="from-booking">⚓ Fill from booking</button></span>' : ''}</h2>`;
    if (/Container & Vehicle|Vehicle Details|Cargo Details/.test(g.name)) html += tableEditor(o);
    if (isRecv) html += `<div class="recvbar"><button class="btn btn-s" data-act="stamp" data-w="recv">📥 Stamp received now</button><button class="btn btn-s" data-act="stamp" data-w="deliv">🚚 Stamp delivered now</button><span class="hint">Signatures stay blank on the printout for wet signatures.</span></div>`;
    html += `<div class="g12">${g.fields.map(fd => { const sub = '';
      return `<label class="f c${Math.min(12, Math.max(2, fd.width))} ${fd.type === 'yn' ? 'fyn' : ''}" data-f="${fd.key}"><span>${esc(titleCase(fd.label))}${sub ? ` <em class="hint">· ${esc(sub)}</em>` : ''}</span>${inputFor(fd, o.f[fd.key])}<small class="fmsg" data-msg="${fd.key}"></small></label>`; }).join('')}</div></section>`;
  });
  $('#e-form').innerHTML = html;
  sizeFields(); renderChecks(); renderPreview(); setTab(etab); renderHistory(); validateRows();
}
const titleCase = s => String(s).replace(/\(Y\/N\)/i, '').replace(/\w\S*/g, w => /^(VIN|VGM|ITN|AES|EV|UN|IMO|USPPI|ERD|CBP|RORO|CFS|LBS|KG|CBM|SI|NO\.|ID)$/i.test(w.replace(/[^\w.]/g, '')) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).replace(/Roro/g, 'RoRo').replace(/\s+/g, ' ').trim();
function sizeFields() { $$('#e-form .g12 > .f').forEach(el => { const m = /\bc(\d+)\b/.exec(el.className); el.style.gridColumn = `span ${m ? m[1] : 3}`; }); }
function tableEditor(o) {
  const T = spec(o).table, cols = T.cols.filter(c => c.input || c.formula || c.key === 'no'), n = maxRows(o);
  const rows = o.rows || [], { comp } = DRR.cellValues(spec(o), o);
  const totals = T.cols.map(c => comp[c.letter + T.total]).filter(x => x !== undefined && x !== '');
  return `<div class="tw tedit"><table class="rp ted"><thead><tr><th>#</th>${cols.filter(c => c.key !== 'no').map(c => `<th class="${c.type === 'number' || !c.input ? 'n' : ''}">${esc(titleCase(c.label))}${!c.input ? ' <span class="auto">auto</span>' : ''}</th>`).join('')}<th></th></tr></thead><tbody>
${Array.from({ length: Math.max(1, Math.min(n, rows.length + 1)) }, (_, i) => { const r = rows[i] || {};
    return `<tr data-row="${i}"><td class="n">${i + 1}</td>${cols.filter(c => c.key !== 'no').map(c => { if (!c.input) { const v = comp[c.letter + (T.first + i)]; return `<td class="n calc" data-calc="${c.letter}${T.first + i}">${v === '' || v == null ? '' : esc(DRR.fmt(v, c.fmt))}</td>`; }
      if (c.type === 'yn') return `<td><select data-r="${i}" data-c="${c.key}" class="tin"><option></option><option ${r[c.key] === 'Y' ? 'selected' : ''}>Y</option><option ${r[c.key] === 'N' ? 'selected' : ''}>N</option></select></td>`;
      return `<td><input class="tin ${c.key === 'vin' || c.key === 'container_no' ? 'mono' : ''}" data-r="${i}" data-c="${c.key}" value="${esc(r[c.key] ?? '')}" ${c.type === 'number' ? 'type="number" step="any"' : ''} ${DL[c.key] ? `list="${DL[c.key]}"` : ''} placeholder="${c.key === 'vin' ? '17 characters' : c.key === 'container_no' ? 'ABCU1234567' : ''}"></td>`; }).join('')}<td><button class="btn btn-g btn-s" data-act="row-del" data-r="${i}" title="Remove line" aria-label="Remove line ${i + 1}">✕</button></td></tr>`; }).join('')}
</tbody><tfoot><tr><td></td><td colspan="${cols.length}" class="hint">${rows.length >= n ? `Template holds ${n} ${KINDS[o.kind].unit}s — create a second receipt for more.` : `Type in the last line to add another ${KINDS[o.kind].unit} (max ${n}).`} ${totals.length ? '' : ''}<span class="tot" id="t-tot"></span></td></tr></tfoot></table></div><div class="rowmsg" id="rowmsg"></div>`;
}
function renderTotals() {
  const sp = spec(cur), T = sp.table, { comp } = DRR.cellValues(sp, cur);
  $$('[data-calc]').forEach(td => { const c = T.cols.find(x => x.letter === td.dataset.calc.replace(/\d+/, '')); const v = comp[td.dataset.calc]; td.textContent = v === '' || v == null ? '' : DRR.fmt(v, c?.fmt); });
  const tl = T.cols.map(c => [c, comp[c.letter + T.total]]).filter(([, v]) => v !== undefined && v !== '' && v !== 0);
  const t = $('#t-tot'); if (t) t.innerHTML = tl.length ? 'Totals: ' + tl.map(([c, v]) => `<b>${esc(titleCase(c.label))}</b> ${esc(DRR.fmt(v, c.fmt || '#,##0'))}`).join(' · ') : '';
}
function validateRows() {
  if (!cur) return; const msgs = [];
  $$('#e-form [data-c="vin"]').forEach(inp => { const r = vinCheck(inp.value); inp.classList.toggle('bad', !!r && !r.ok); inp.classList.toggle('good', !!r && r.ok && !r.warn); inp.title = r ? r.msg : ''; if (r && (!r.ok || r.warn)) msgs.push(`Line ${+inp.dataset.r + 1}: ${r.msg}`); });
  $$('#e-form [data-c="container_no"], #e-form [data-k="container_no"]').forEach(inp => { const r = ctrCheck(inp.value); inp.classList.toggle('bad', !!r && !r.ok); inp.classList.toggle('good', !!r && r.ok); inp.title = r ? r.msg : ''; if (r && !r.ok) msgs.push(r.msg); });
  const m = $('#rowmsg'); if (m) m.innerHTML = msgs.map(x => `<span class="pill warn">${esc(x)}</span>`).join(' ');
  renderTotals();
}
function renderChecks() {
  const I = checks(cur), e = I.filter(i => i.lv === 'e').length, w = I.filter(i => i.lv === 'w').length;
  $('#e-checks').innerHTML = I.length ? I.map(i => `<div class="iss ${i.lv}"><b>${i.lv === 'e' ? '!' : i.lv === 'w' ? '!' : 'i'}</b><span>${esc(i.msg)}</span>${i.k ? `<a data-goto="${i.k}">Fix</a>` : ''}</div>`).join('') : '<div class="iss i"><b>✓</b><span>All checks passed — ready to issue.</span></div>';
  $('#e-chk-sum').innerHTML = e ? `<span class="pill bad">${e} error${e > 1 ? 's' : ''}</span>` : w ? `<span class="pill warn">${w} warning${w > 1 ? 's' : ''}</span>` : '<span class="pill ok">Ready</span>';
  $$('#e-form .f').forEach(el => el.classList.toggle('has-e', I.some(i => i.lv === 'e' && i.k === el.dataset.f)));
}
let prevT; function renderPreview() { clearTimeout(prevT); prevT = setTimeout(() => {
  const box = $('#e-doc'); if (!box || !cur) return;
  const fieldAt = {}; spec(cur).fields.forEach(f => fieldAt[f.addr] = f.key);
  box.innerHTML = DRR.html(spec(cur), cur, { fieldAt }); fitDoc();
}, 60); }
function fitDoc() { const box = $('#e-doc'), sh = box?.firstElementChild; if (!sh) return; const W = box.clientWidth - 2; const s = Math.min(1.25, W / sh.offsetWidth); sh.style.transform = `scale(${s})`; sh.style.transformOrigin = '0 0'; box.style.height = sh.offsetHeight * s + 'px'; }
function setTab(t) { etab = t; $$('.etab').forEach(b => b.classList.toggle('act', b.dataset.etab === t)); $('#e-form').hidden = t === 'doc'; $('#e-docwrap').hidden = t === 'form'; $('#e-split').classList.toggle('split', t === 'split'); if (t !== 'form') { renderPreview(); setTimeout(fitDoc, 80); } }
function renderHistory() { $('#e-hist').innerHTML = (cur.events || []).slice().reverse().map(e => `<div class="ev"><span>${pill(e.status)}</span><small>${fmtTS(e.at)}${e.by ? ' · ' + esc(e.by) : ''}${e.note ? ' — ' + esc(e.note) : ''}</small></div>`).join(''); }
function gotoField(k) {
  if (etab === 'doc') setTab('form');
  const el = k === 'rows' ? $('#e-form .ted') : $(`#e-form [data-k="${k}"]`); if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => { (el.matches('input,textarea,select') ? el : el.querySelector('input,button,select,textarea'))?.focus(); }, 300);
  const lab = el.closest('.f'); if (lab) { lab.classList.add('flash'); setTimeout(() => lab.classList.remove('flash'), 1600); }
}

/* ---------- aside (AI) ---------- */
function renderAside() {
  $$('.aimode').forEach(p => { p.textContent = aiOn() ? 'AI + Built-in' : 'Built-in'; p.className = 'pill aimode ' + (aiOn() ? 'ai' : ''); });
  $('#ai-edit').hidden = view !== 'edit';
}
function aiOut(html, el = '#ai-out') { $(el).innerHTML = html; }

/* ---------- settings ---------- */
function renderSettings() { $$('[data-s]').forEach(el => { const v = el.dataset.s.split('.').reduce((a, k) => a?.[k], S); el.value = v ?? ''; }); }

/* ======================= exports ======================= */
const fileBase = o => `${(o.dr_no || 'MGL-Dock-Receipt').replace(/[^\w.-]+/g, '_')}_${KINDS[o.kind].name}${o.f.booking_no ? '_' + o.f.booking_no.replace(/[^\w.-]+/g, '') : ''}`;
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function exportDoc(o, fmt, blank) {
  const rec = blank ? { f: {}, rows: [] } : o, sp = spec(o), base = blank ? `MGL_${KINDS[o.kind].name}_Dock_Receipt_blank` : fileBase(o);
  try {
    if (fmt === 'pdf') downloadBlob(DRR.pdf(sp, rec).output('blob'), base + '.pdf');
    if (fmt === 'docx') downloadBlob(DRR.docx(sp, rec), base + '.docx');
    if (fmt === 'xlsx') downloadBlob(DRR.xlsx(sp, rec), base + '.xlsx');
    if (!blank) { (o.exports = o.exports || []).push({ fmt, at: new Date().toISOString(), by: S.me || '' }); save(); }
    toast(`${fmt === 'docx' ? 'Word' : fmt === 'xlsx' ? 'Excel' : 'PDF'} downloaded — exact MGL template`, 'ok');
  } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'err'); }
}
function printDoc(o) {
  const url = URL.createObjectURL(DRR.pdf(spec(o), o).output('blob')), w = window.open(url, '_blank');
  if (!w) { downloadBlob(DRR.pdf(spec(o), o).output('blob'), fileBase(o) + '.pdf'); toast('Pop-up blocked — PDF downloaded instead; print it from your PDF viewer'); }
}
const blobB64 = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });
function emlFile(to, cc, subject, text, files) {
  const b64 = str => btoa(unescape(encodeURIComponent(str))), wrap = s => s.replace(/.{1,76}/g, '$&\r\n'), B = 'MGL_' + Math.random().toString(36).slice(2);
  const CT = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  return [`To: ${to.join(', ')}`, cc.length ? `Cc: ${cc.join(', ')}` : null, `Subject: =?UTF-8?B?${b64(subject)}?=`, 'X-Unsent: 1', 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`, '',
    `--${B}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(text)),
    ...files.flatMap(f => [`--${B}`, `Content-Type: ${CT[f.filename.split('.').pop()]}; name="${f.filename}"`, `Content-Disposition: attachment; filename="${f.filename}"`, 'Content-Transfer-Encoding: base64', '', wrap(f.base64)]), `--${B}--`, ''].filter(l => l !== null).join('\r\n');
}
function emailDialog() {
  const o = cur, f = o.f, crmE = (() => { const n = firstLine(f.exporter).toLowerCase(); const org = crmOrgs().find(x => x.name.toLowerCase() === n); return org ? ((org.contacts || []).find(c => c.primary)?.email || org.email || '') : ''; })();
  const subj = `Dock Receipt ${o.dr_no || ''} — Booking ${f.booking_no || ''} — ${[f.vessel, f.voyage].filter(Boolean).join(' ')}`.replace(/\s+—\s+$/, '');
  const units = rowsUsed(o), unitTxt = units.map((r, i) => `  ${i + 1}. ${o.kind === 'container' ? [ctrFmt(r.container_no), r.size_type, r.seal_no ? 'seal ' + r.seal_no : ''].filter(Boolean).join(' · ') : [r.year, r.make || r.make_model, r.model, 'VIN ' + (r.vin || '—')].filter(Boolean).join(' ')}`).join('\n');
  const body = `Dear Sir / Madam,\n\nPlease find attached ${KINDS[o.kind].name.toLowerCase()} dock receipt ${o.dr_no || ''}.\n\nBooking no.: ${f.booking_no || '—'}\nCarrier / vessel: ${[f.carrier, f.vessel, f.voyage].filter(Boolean).join(' / ') || '—'}\nPOL → POD: ${f.pol || '—'} → ${f.pod || '—'}\n${cutoffs(o).filter(c => !['erd', 'receiving_opens'].includes(c.k)).map(c => `${c.l}: ${fmtDT(c.at)}`).join('\n')}\n\n${KINDS[o.kind].unit === 'container' ? 'Containers' : 'Vehicles'} (${units.length}):\n${unitTxt || '  —'}\n\nStatus: ${o.status}\n\nKind regards,\n${S.me || 'Documentation Desk'}\nMiami Global Lines`;
  modal(`✉ Email dock receipt ${esc(o.dr_no || '')}`, `<div class="g g2"><label class="f"><span>To *</span><input class="tin" id="em-to" value="${esc(crmE)}" placeholder="exporter@company.com, trucker@…"></label><label class="f"><span>Cc</span><input class="tin" id="em-cc" value="${esc(S.emailCc || '')}" placeholder="ops@…, docs@…"></label></div>
<label class="f"><span>Subject</span><input class="tin" id="em-sub" value="${esc(subj)}"></label><label class="f" style="margin-top:10px"><span>Message</span><textarea class="tin" id="em-body" rows="12">${esc(body)}</textarea></label>
<div class="tbar" style="margin:10px 0 0"><b style="font-size:13px">Attach:</b><label class="chk"><input type="checkbox" id="em-pdf" checked><span>PDF</span></label><label class="chk"><input type="checkbox" id="em-docx"><span>Word</span></label><label class="chk"><input type="checkbox" id="em-xlsx"><span>Excel</span></label><span class="sp"></span>${aiOn() ? '<button class="btn btn-s" data-act="em-ai">✦ Improve with AI</button>' : ''}</div>
<p class="hint" style="margin:8px 0 0">${apiOn() ? 'Sent from the MGL server (SMTP). If the server has no email set up, an email file opens in Outlook / Mail instead.' : 'Creates an email file with the attachments — it opens in Outlook / Apple Mail ready to send.'}</p>`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="em-send">✉ ${apiOn() ? 'Send' : 'Create email'}</button>`);
}
async function sendEmail() {
  const em = s => String(s || '').split(/[,;\s]+/).filter(Boolean), to = em($('#em-to').value), cc = em($('#em-cc').value);
  if (!to.length || [...to, ...cc].some(e => !EMAIL_RE.test(e))) { toast('Check the To / Cc email addresses', 'err'); return; }
  const files = [], base = fileBase(cur), sp = spec(cur);
  if ($('#em-pdf').checked) files.push({ filename: base + '.pdf', base64: DRR.pdf(sp, cur).output('datauristring').split(',')[1] });
  if ($('#em-docx').checked) files.push({ filename: base + '.docx', base64: await blobB64(DRR.docx(sp, cur)) });
  if ($('#em-xlsx').checked) files.push({ filename: base + '.xlsx', base64: await blobB64(DRR.xlsx(sp, cur)) });
  if (!files.length) { toast('Tick at least one attachment', 'err'); return; }
  const subject = $('#em-sub').value, text = $('#em-body').value;
  if (apiOn()) { try { await flush(); await api('POST', `/dr/${encodeURIComponent(cur.id)}/email`, { to, cc, subject, text, replyTo: S.storage.user && EMAIL_RE.test(S.storage.user) ? S.storage.user : undefined, attachments: files }); logEvent(cur, cur.status, `Emailed to ${to.join(', ')}`); closeModal(); toast('Email sent', 'ok'); return; } catch (e) { if (e.status !== 501) { toast('Send failed: ' + e.message, 'err'); return; } } }
  downloadBlob(new Blob([emlFile(to, cc, subject, text, files)], { type: 'message/rfc822' }), base + '.eml'); logEvent(cur, cur.status, `Email prepared for ${to.join(', ')}`); closeModal(); toast('Email file downloaded — open it to send from Outlook / Mail', 'ok');
}
function exportRegister(fmt) {
  const L = filtered(), H = ['DR No.', 'Type', 'Status', 'MGL Ref', 'Booking No.', 'Exporter', 'Consignee', 'Carrier', 'Vessel', 'Voyage', 'POL', 'POD', 'Port/Cargo cut-off', 'Doc cut-off', 'Units', 'VINs / Containers', 'ITN', 'Trucker', 'Received', 'Delivered', 'Errors', 'Updated'];
  const R = L.map(o => [o.dr_no, KINDS[o.kind].name, o.status, o.ref || o.f.forwarder_ref || '', o.f.booking_no || '', firstLine(o.f.exporter), firstLine(o.f.consignee), o.f.carrier || '', o.f.vessel || '', o.f.voyage || '', o.f.pol || '', o.f.pod || '', fmtDT(cutoffOf(o)), fmtDT(o.f.doc_cutoff), unitsOf(o),
    rowsUsed(o).map(r => r.vin || r.container_no).filter(Boolean).join(', '), o.f.itn || '', o.f.trucker || '', [fmtD(o.f.recv_date), o.f.recv_time].filter(Boolean).join(' '), [fmtD(o.f.deliv_date), o.f.deliv_time].filter(Boolean).join(' '), checks(o).filter(i => i.lv === 'e').length, fmtTS(o.updated)]);
  const name = `MGL_Dock_Receipts_${today()}`;
  if (fmt === 'csv') downloadBlob(new Blob(['﻿' + [H, ...R].map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\r\n')], { type: 'text/csv' }), name + '.csv');
  else downloadBlob(XLSXLite.writeXLSX([{ name: 'Dock receipts', rows: [H, ...R.map(r => r.map(v => typeof v === 'number' ? v : String(v ?? '')))], widths: H.map((h, i) => [16, 10, 20, 15, 15, 30, 30, 14, 16, 9, 16, 16, 16, 16, 7, 40, 17, 22, 16, 16, 7, 16][i]) }]), name + '.xlsx');
  toast(`Exported ${L.length} receipt(s)`, 'ok');
}

/* ======================= modal ======================= */
function modal(title, body, foot = '<button class="btn" data-act="close">Close</button>', wide) { $('#m-t').innerHTML = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot; $('#modal .dlg').classList.toggle('wide', !!wide); $('#modal').classList.add('open'); setTimeout(() => $('#m-b input,#m-b textarea,#m-b select')?.focus(), 50); }
function closeModal() { $('#modal').classList.remove('open'); }

/* ======================= actions ======================= */
function logEvent(o, status, note) { (o.events = o.events || []).push({ status, at: new Date().toISOString(), by: S.me || S.storage.user || '', note: note || '' }); touch(o); persist(); setStatus(); if (apiOn()) flush(); if (cur === o && view === 'edit') renderHistory(); }
function setStatusTo(to) {
  const o = cur;
  if (to === 'Issued') { const e = checks(o).filter(i => i.lv === 'e'); if (e.length && !confirm(`${e.length} error(s) still open:\n\n• ${e.slice(0, 6).map(i => i.msg).join('\n• ')}\n\nIssue the receipt anyway?`)) return; }
  if (to === 'Received at warehouse') { if (!o.f.recv_date) o.f.recv_date = today(); if (!o.f.recv_time) o.f.recv_time = nowHM(); if (!o.f.recv_name) o.f.recv_name = S.me || ''; }
  if (to === 'Delivered to terminal') { if (!o.f.deliv_date) o.f.deliv_date = today(); if (!o.f.deliv_time) o.f.deliv_time = nowHM(); }
  o.status = to; logEvent(o, to); renderEditor(); toast(`Status: ${to}`, 'ok');
}
function newDialog() {
  modal('＋ New dock receipt', `<p class="hint" style="margin-top:0">Choose the template — the printout, PDF, Word and Excel are exactly this MGL form.</p>
<div class="kinds">${Object.entries(KINDS).map(([k, v], i) => `<label class="kcard"><input type="radio" name="nk" value="${k}" ${i === 0 ? 'checked' : ''}><span><b>${v.ico} ${v.name} dock receipt</b><small>${v.desc} · up to ${SPEC[k].table.last - SPEC[k].table.first + 1} ${v.unit}s</small></span></label>`).join('')}</div>
<div class="g g3" style="margin-top:14px"><button class="btn" data-act="nk-go" data-src="blank">📄 Start blank</button><button class="btn" data-act="nk-go" data-src="booking">⚓ From a booking (MGL Ref)</button><button class="btn btn-d" data-act="nk-go" data-src="paste">✦ Paste carrier confirmation</button></div>`, '<button class="btn" data-act="close">Cancel</button>');
}
function openDR(id) { cur = DRS[id]; if (!cur) return; show('edit'); }
function createDR(kind, seed, src) { const o = newDR(kind, seed); cur = o; touch(o); persist(); if (apiOn()) flush(); updateCounts(); show('edit'); if (src) toast(src, 'ok'); }
async function bookingPicker(kind, target) {
  const all = await bookingList(), L = all.filter(b => b.form?.mode !== 'TRUCK' && b.form?.dir !== 'Import'), skipped = all.length - L.length;
  if (!L.length) { modal('⚓ Fill from booking', '<p>No bookings found in the Booking module (this browser' + (apiOn() ? ' or the server' : '') + '). Create the booking first, or start blank.</p>'); return; }
  modal('⚓ Pick the booking (MGL Ref)', `${skipped ? `<p class="hint" style="margin:0 0 8px">${skipped} trucking / import booking(s) hidden — a dock receipt is for export cargo delivered to the US terminal.</p>` : ''}<input class="tin" id="bk-q" placeholder="Search MGL Ref, shipper, POL/POD, booking no…" style="margin-bottom:10px"><div class="tw" style="max-height:420px;overflow:auto"><table class="rp"><thead><tr><th>MGL Ref</th><th>Mode</th><th>Shipper</th><th>Route</th><th>Carrier booking</th><th>Status</th></tr></thead><tbody id="bk-body">${L.map(b => { const d = b.form || {}, c = Object.values(b.req || {}).find(q => q.status === 'Confirmed');
    return `<tr data-bk="${esc(b.ref)}" data-txt="${esc([b.ref, d.shipper, d.pol, d.pod, c?.bkg_no, d.carrier_bkg].join(' ').toLowerCase())}"><td class="mono"><a>${esc(b.ref)}</a></td><td>${esc(d.mode || '')}</td><td>${esc(firstLine(d.shipper))}</td><td>${esc([d.pol, d.pod].filter(Boolean).join(' → '))}</td><td>${esc(c?.bkg_no || d.carrier_bkg || '')}</td><td>${esc(b.status || '')}</td></tr>`; }).join('')}</tbody></table></div>`, '<button class="btn" data-act="close">Cancel</button>', true);
  window._bk = { L, kind, target };
}
function applyBooking(ref) {
  const { L, kind, target } = window._bk, b = L.find(x => x.ref === ref); if (!b) return;
  const k = target ? target.kind : (b.form?.mode === 'RORO' ? 'roro' : kind), seed = fromBooking(b, k);
  closeModal();
  if (target) { let n = 0; for (const [kk, v] of Object.entries(seed.f)) if (!target.f[kk]) { target.f[kk] = v; n++; } if (!rowsUsed(target).length && seed.rows.length) target.rows = seed.rows; target.ref = b.ref; save(true); renderEditor(); toast(`Filled ${n} field(s) from ${b.ref}`, 'ok'); }
  else { const o = { ...seed, source: 'booking ' + b.ref }; createDR(k, o, `Created from booking ${b.ref}`); cur.ref = b.ref; if (k !== kind && b.form?.mode === 'RORO') toast('RoRo booking — used the RoRo template'); save(true); renderEditor(); }
}
function pasteDialog(kind, target) {
  modal('✦ Paste carrier booking confirmation', `<p class="hint" style="margin-top:0">Paste the carrier's booking confirmation, the terminal / cut-off notice, the shipper's instructions or a vehicle list (VINs). AI pulls out booking no., vessel / voyage, terminal, cut-offs, release no., ITN and ${kind === 'container' ? 'containers' : 'VINs'}${aiOn() ? ' — with the server AI for anything unusual' : ''}. You review before anything is filled.</p>
<textarea class="tin" id="px" rows="12" placeholder="BOOKING CONFIRMATION&#10;Booking No: MSCU7745120&#10;Vessel/Voy: MSC ANNA / FL547A&#10;POL: Miami, FL   POD: Jebel Ali, UAE&#10;Port cut-off: 02-Dec-2026 17:00 …"></textarea>`, `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="px-go">✦ Extract</button>`);
  window._px = { kind, target };
}
async function runExtract() {
  const { kind, target } = window._px, text = $('#px').value; if (!text.trim()) return;
  let r = extractLocal(text, kind), via = 'Built-in';
  if (aiOn()) { try { $('[data-act="px-go"]').textContent = '✦ Reading…'; const sp = SPEC[kind]; const j = await aiCall('dr_extract', { kind, text, fields: sp.fields.filter(f => !/^(recv|deliv)_|dr_no/.test(f.key)).map(f => f.key), rowKeys: sp.table.cols.filter(c => c.input).map(c => c.key) });
    if (j && (Object.keys(j.fields || {}).length || (j.rows || []).length)) { r = { fields: { ...r.fields, ...(j.fields || {}) }, rows: (j.rows || []).length ? j.rows : r.rows }; via = 'AI'; } } catch (e) { toast('Server AI unavailable — used built-in reader', 'err'); } }
  const sp = SPEC[kind], lab = k => titleCase(sp.fields.find(f => f.key === k)?.label || k);
  const keys = Object.keys(r.fields).filter(k => sp.fields.some(f => f.key === k) && r.fields[k] !== '' && r.fields[k] != null);
  if (!keys.length && !r.rows.length) { $('#m-b').insertAdjacentHTML('beforeend', '<p class="iss w"><b>!</b>Nothing recognised — check the text or fill the form manually.</p>'); $('[data-act="px-go"]').textContent = '✦ Extract'; return; }
  window._px.r = r;
  modal(`✦ Found ${keys.length} field(s) and ${r.rows.length} ${KINDS[kind].unit}(s) <span class="pill ${via === 'AI' ? 'ai' : ''}">${via}</span>`, `<p class="hint" style="margin-top:0">Untick anything you don't want. ${target ? 'Existing values are only replaced where ticked.' : ''}</p>
${keys.map(k => { const fd = sp.fields.find(f => f.key === k), v = String(r.fields[k]); const show = fd.type === 'datetime' ? fmtDT(v) : fd.type === 'date' ? fmtD(v) : v; return `<label class="ext"><input type="checkbox" data-xk="${k}" ${target && target.f[k] ? '' : 'checked'}><b>${esc(lab(k))}</b><span>${esc(show)}${target && target.f[k] && target.f[k] !== v ? ` <em class="hint">(now: ${esc(String(target.f[k]).slice(0, 40))})</em>` : ''}</span></label>`; }).join('')}
${r.rows.length ? `<label class="ext"><input type="checkbox" data-xk="__rows" checked><b>${KINDS[kind].unit === 'container' ? 'Containers' : 'Vehicles'}</b><span>${r.rows.map(x => esc(kind === 'container' ? [x.container_no, x.size_type, x.seal_no].filter(Boolean).join(' ') : [x.year, x.make || x.make_model, x.model, x.vin].filter(Boolean).join(' '))).join('<br>')}</span></label>` : ''}`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="px-apply">Apply to ${target ? 'this receipt' : 'new receipt'}</button>`);
}
function applyExtract() {
  const { kind, target, r } = window._px, sp = SPEC[kind], f = {};
  $$('[data-xk]').forEach(cb => { if (!cb.checked) return; const k = cb.dataset.xk; if (k === '__rows') return; const fd = sp.fields.find(x => x.key === k); let v = r.fields[k]; if (fd.type === 'datetime') v = String(v).slice(0, 16); else if (fd.type === 'date') v = String(v).slice(0, 10); else if (fd.type === 'yn') v = yes(v) ? 'Y' : no(v) ? 'N' : v; f[k] = v; });
  const rows = $('[data-xk="__rows"]')?.checked ? r.rows.slice(0, sp.table.last - sp.table.first + 1) : null;
  closeModal();
  if (target) { Object.assign(target.f, f); if (rows) { const old = rowsUsed(target); target.rows = old.length ? mergeRows(old, rows, kind) : rows; } save(true); renderEditor(); toast(`Filled ${Object.keys(f).length} field(s)${rows ? ` and ${rows.length} line(s)` : ''}`, 'ok'); }
  else createDR(kind, { f, rows: rows || [], source: 'paste' }, `Receipt created — ${Object.keys(f).length} field(s) filled; review and complete`);
}
function mergeRows(old, add, kind) { const key = kind === 'container' ? 'container_no' : 'vin', out = old.slice(); add.forEach(r => { const i = out.findIndex(x => x[key] && String(x[key]).replace(/\W/g, '') === String(r[key] || '').replace(/\W/g, '')); if (i >= 0) out[i] = { ...r, ...out[i] }; else out.push(r); }); return out; }
function decodeVins() {
  let n = 0; (cur.rows || []).forEach(r => { const v = vinCheck(r.vin); if (!v || !v.year && !v.make) return; if (!r.year && v.year) { r.year = v.year; n++; } if (cur.kind === 'vehicle' && !r.make && v.make) { r.make = v.make; n++; } if (cur.kind === 'roro' && !r.make_model && v.make) { r.make_model = v.make; n++; } if (cur.kind === 'vehicle' && !r.fuel && /tesla/i.test(v.make || '')) { r.fuel = 'Electric'; n++; } if (r.vin) r.vin = String(r.vin).toUpperCase().replace(/\s/g, ''); });
  save(true); renderEditor();
  aiOut(`<div class="iss i"><b>✓</b><span>Decoded ${rowsUsed(cur).filter(r => r.vin).length} VIN(s); filled ${n} blank field(s). ${rowsUsed(cur).map((r, i) => { const v = vinCheck(r.vin); return v ? `<br>${i + 1}. ${esc(r.vin)} — ${esc(v.msg)}` : ''; }).join('')}</span></div>`);
}
async function aiReview() {
  const I = checks(cur);
  aiOut(I.length ? I.map(i => `<div class="iss ${i.lv}"><b>${i.lv === 'i' ? 'i' : '!'}</b><span>${esc(i.msg)}</span>${i.k ? `<a data-goto="${i.k}">Fix</a>` : ''}</div>`).join('') : '<div class="iss i"><b>✓</b><span>Built-in check: all good.</span></div>');
  if (!aiOn()) return;
  $('#ai-out').insertAdjacentHTML('beforeend', '<div class="iss i" id="ai-wait"><b>✦</b><span>Asking the AI supervisor…</span></div>');
  try { const j = await aiCall('dr_review', { kind: cur.kind, receipt: { status: cur.status, f: cur.f, rows: rowsUsed(cur) }, checks: I.map(i => i.msg) }); $('#ai-wait').outerHTML = `<div class="aibox"><b>✦ AI review</b><pre>${esc(j.text || '')}</pre></div>`; }
  catch (e) { $('#ai-wait').outerHTML = `<div class="iss w"><b>!</b><span>AI: ${esc(e.message)}</span></div>`; }
}
async function aiAsk(q) {
  if (!q.trim()) return;
  const L = list(), ql = q.toLowerCase();
  const local = () => {
    if (/vin|container/.test(ql)) { const m = /([A-HJ-NPR-Z0-9]{17}|[A-Z]{4}\s?\d{6}-?\d)/i.exec(q); if (m) { const k = m[1].toUpperCase().replace(/[\s-]/g, ''); const hits = L.filter(o => rowsUsed(o).some(r => String(r.vin || r.container_no || '').toUpperCase().replace(/[\s-]/g, '') === k)); return hits.length ? `${esc(m[1])} is on ${hits.map(o => `<a data-open="${esc(o.id)}">${esc(o.dr_no)}</a> (${esc(o.status)})`).join(', ')}.` : `${esc(m[1])} is not on any dock receipt.`; } }
    if (/cut.?off|due|urgent|today|tomorrow/.test(ql)) { const a = []; L.filter(o => !['Delivered to terminal', 'Cancelled'].includes(o.status)).forEach(o => cutoffs(o).forEach(c => { if (!['erd', 'receiving_opens'].includes(c.k) && c.h != null && c.h < 72) a.push(`${c.h < 0 ? '⚠ ' : ''}<a data-open="${esc(o.id)}">${esc(o.dr_no)}</a> ${esc(c.l)} ${hrsTxt(c.h)}`); })); return a.length ? a.join('<br>') : 'No cut-offs in the next 72 hours.'; }
    if (/warehouse|received/.test(ql)) { const w = L.filter(o => o.status === 'Received at warehouse'); return w.length ? w.map(o => `<a data-open="${esc(o.id)}">${esc(o.dr_no)}</a> — ${esc(firstLine(o.f.exporter))}, received ${fmtD(o.f.recv_date)}`).join('<br>') : 'Nothing is at the warehouse right now.'; }
    const words = ql.split(/\s+/).filter(w => w.length > 2), hits = L.filter(o => { const t = [o.dr_no, o.ref, ...Object.values(o.f), ...rowsUsed(o).flatMap(r => Object.values(r))].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
    return hits.length ? `Found ${hits.length}: ` + hits.slice(0, 12).map(o => `<a data-open="${esc(o.id)}">${esc(o.dr_no)}</a> ${esc(firstLine(o.f.exporter))}`).join(', ') : null;
  };
  const lo = local();
  if (!aiOn()) { aiOut(`<div class="aibox">${lo || 'No match. Try a VIN, container no., booking no., exporter, "cut-offs" or "at warehouse". Connect the server AI in Settings for free-form questions.'}</div>`); return; }
  aiOut(`${lo ? `<div class="aibox">${lo}</div>` : ''}<div class="iss i" id="ai-wait"><b>✦</b><span>Thinking…</span></div>`);
  try { const data = view === 'edit' && cur ? { receipt: { dr_no: cur.dr_no, kind: cur.kind, status: cur.status, f: cur.f, rows: rowsUsed(cur) }, checks: checks(cur).map(i => i.msg) } : { receipts: L.slice(0, 300).map(o => ({ dr_no: o.dr_no, kind: o.kind, status: o.status, ref: o.ref, booking: o.f.booking_no, exporter: firstLine(o.f.exporter), vessel: o.f.vessel, voyage: o.f.voyage, pod: o.f.pod, cutoff: cutoffOf(o), units: rowsUsed(o).map(r => r.vin || r.container_no), recv: o.f.recv_date, deliv: o.f.deliv_date })) };
    const j = await aiCall('dr_ask', { question: q, ...data, today: today() }); $('#ai-wait').outerHTML = `<div class="aibox"><b>✦ AI</b><pre>${esc(j.text || '')}</pre></div>`; }
  catch (e) { $('#ai-wait').outerHTML = `<div class="iss w"><b>!</b><span>AI: ${esc(e.message)}</span></div>`; }
}
async function aiInsights() {
  const out = $('#d-ai'); out.innerHTML = '<div class="iss i"><b>✦</b><span>Writing summary…</span></div>';
  const L = list(); const payload = { today: today(), receipts: L.slice(0, 400).map(o => ({ dr_no: o.dr_no, kind: o.kind, status: o.status, carrier: o.f.carrier, terminal: o.f.loading_pier || o.f.roro_terminal, pod: o.f.pod, cutoffs: cutoffs(o).map(c => ({ c: c.l, hours: Math.round(c.h) })), units: unitsOf(o), errors: checks(o).filter(i => i.lv === 'e').map(i => i.msg), recv: o.f.recv_date, deliv: o.f.deliv_date })) };
  if (!aiOn()) { out.innerHTML = `<div class="aibox"><ul>${insightsLocal(L).map(s => `<li>${s}</li>`).join('')}</ul><small class="hint">Built-in summary. Connect the server AI (Settings) for a written management summary.</small></div>`; return; }
  try { const j = await aiCall('dr_insights', payload); out.innerHTML = `<div class="aibox"><b>✦ AI management summary</b><pre>${esc(j.text || '')}</pre></div>`; } catch (e) { out.innerHTML = `<div class="iss w"><b>!</b><span>${esc(e.message)}</span></div>`; }
}

/* ======================= events ======================= */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-nav],[data-act],[data-open],[data-goto],[data-etab],[data-yn],[data-fkey],[data-bk],[data-filter-status],#rtable th[data-k]');
  if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  if (t.matches('a,button,[data-nav]')) e.preventDefault();
  if (t.dataset.nav) { show(t.dataset.nav); return; }
  if (t.dataset.open) { closeModal(); openDR(t.dataset.open); return; }
  if (t.dataset.goto) { if (view !== 'edit') return; gotoField(t.dataset.goto); return; }
  if (t.dataset.etab) { setTab(t.dataset.etab); return; }
  if (t.dataset.fkey) { setTab('form'); gotoField(t.dataset.fkey); return; }
  if (t.dataset.bk) { applyBooking(t.dataset.bk); return; }
  if (t.dataset.filterStatus) { show('list'); $('#f-status').value = t.dataset.filterStatus; renderList(); return; }
  if (t.matches('#rtable th[data-k]')) { const k = t.dataset.k; sortD = sortK === k ? -sortD : (k === 'updated' ? -1 : 1); sortK = k; renderList(); return; }
  if (t.dataset.yn) { const g = t.closest('[data-k]'), k = g.dataset.k, on = cur.f[k] === t.dataset.yn; cur.f[k] = on ? '' : t.dataset.yn; $$('.ynb', g).forEach(b => { const s = b.dataset.yn === cur.f[k]; b.className = 'ynb' + (s ? ' on ' + b.dataset.yn : ''); b.setAttribute('aria-pressed', s); }); save(); renderChecks(); renderPreview(); return; }
  const a = t.dataset.act;
  if (a === 'close') closeModal();
  else if (a === 'new') newDialog();
  else if (a === 'nk-go') { const k = $('[name=nk]:checked').value, src = t.dataset.src; if (src === 'blank') { closeModal(); createDR(k, {}); } else if (src === 'booking') bookingPicker(k, null); else pasteDialog(k, null); }
  else if (a === 'from-booking') bookingPicker(cur.kind, cur);
  else if (a === 'paste') { if (view === 'edit') pasteDialog(cur.kind, cur); else newDialog(); }
  else if (a === 'px-go') runExtract();
  else if (a === 'px-apply') applyExtract();
  else if (a === 'exp') exportDoc(cur, t.dataset.fmt, !!t.dataset.blank);
  else if (a === 'print') printDoc(cur);
  else if (a === 'email') emailDialog();
  else if (a === 'em-send') sendEmail();
  else if (a === 'em-ai') { try { t.textContent = '✦ …'; const j = await aiCall('crm_draft_email', { subject: $('#em-sub').value, draft: $('#em-body').value }); if (j.text) $('#em-body').value = j.text; } catch (x) { toast(x.message, 'err'); } t.textContent = '✦ Improve with AI'; }
  else if (a === 'next') setStatusTo(t.dataset.to);
  else if (a === 'set-status') { modal('Change status', `<div class="kinds">${STATUSES.map(s => `<label class="kcard"><input type="radio" name="st" value="${s}" ${cur.status === s ? 'checked' : ''}><span><b>${pill(s)}</b></span></label>`).join('')}</div><label class="f" style="margin-top:10px"><span>Note (optional)</span><input class="tin" id="st-note" placeholder="e.g. rolled to next vessel, gate-in delayed"></label>`, '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="st-go">Save</button>'); }
  else if (a === 'st-go') { const s = $('[name=st]:checked').value, note = $('#st-note').value; closeModal(); if (s !== cur.status) { if (s === 'Received at warehouse' || s === 'Delivered to terminal' || s === 'Issued') { setStatusTo(s); if (note) cur.events.at(-1).note = note; } else { cur.status = s; logEvent(cur, s, note); renderEditor(); } } }
  else if (a === 'stamp') { const w = t.dataset.w; cur.f[w + '_date'] = today(); cur.f[w + '_time'] = nowHM(); if (w === 'recv' && !cur.f.recv_name) cur.f.recv_name = S.me || ''; if (w === 'recv' && ['Draft', 'Issued'].includes(cur.status)) { cur.status = 'Received at warehouse'; logEvent(cur, cur.status); } if (w === 'deliv' && cur.status !== 'Delivered to terminal') { cur.status = 'Delivered to terminal'; logEvent(cur, cur.status); } save(true); renderEditor(); }
  else if (a === 'row-del') { cur.rows.splice(+t.dataset.r, 1); save(); renderEditor(); }
  else if (a === 'dup') { const o = newDR(cur.kind, { f: { ...clone(cur.f), dr_no: '', recv_date: '', recv_time: '', recv_name: '', deliv_date: '', deliv_time: '', deliv_name: '', recv_damage: '', deliv_damage: '' }, rows: [] }); o.f.dr_no = o.dr_no; o.ref = cur.ref; cur = o; touch(o); persist(); if (apiOn()) flush(); renderEditor(); toast('Copied header, parties, routing and cut-offs — add the units', 'ok'); }
  else if (a === 'del') { if (!confirm(`Delete dock receipt ${cur.dr_no || ''}? This cannot be undone. (Tip: use status “Cancelled” to keep a record.)`)) return; const id = cur.id; delete DRS[id]; PENDING.delete(id); persist(); if (apiOn() && VERS[id] != null) api('DELETE', '/dr/' + encodeURIComponent(id)).catch(x => toast('Server delete failed: ' + x.message, 'err')); delete VERS[id]; cur = null; show('list'); toast('Deleted', 'ok'); }
  else if (a === 'ai-review') { if (view === 'edit') aiReview(); }
  else if (a === 'ai-vin') { if (view === 'edit') decodeVins(); }
  else if (a === 'ai-ins') aiInsights();
  else if (a === 'reg-csv') exportRegister('csv');
  else if (a === 'reg-xlsx') exportRegister('xlsx');
  else if (a === 'blank') { modal('⬇ Blank templates', `<p class="hint" style="margin-top:0">The original MGL dock receipt forms, empty — for hand-filling or sending to a warehouse.</p><table class="rp"><tbody>${Object.entries(KINDS).map(([k, v]) => `<tr><td><b>${v.ico} ${v.name}</b></td><td>${['pdf', 'docx', 'xlsx'].map(f => `<button class="btn btn-s" data-act="blank-go" data-k="${k}" data-fmt="${f}">${f === 'docx' ? 'Word' : f.toUpperCase()}</button>`).join(' ')}</td></tr>`).join('')}</tbody></table>`); }
  else if (a === 'blank-go') exportDoc({ kind: t.dataset.k, f: {}, rows: [] }, t.dataset.fmt, true);
  else if (a === 'backup') { downloadBlob(new Blob([JSON.stringify({ app: 'MGL Dock Receipt', exported: new Date().toISOString(), receipts: DRS }, null, 1)], { type: 'application/json' }), `MGL_Dock_Receipts_backup_${today()}.json`); }
  else if (a === 'st-test') { saveSettingsFromForm(); try { const h = await api('GET', '/health'); online = true; toast(`Connected — PostgreSQL ${h.db ? 'OK' : ''}${h.smtp ? ' · email OK' : ''}`, 'ok'); } catch (x) { online = false; toast('Connection failed: ' + x.message, 'err'); } setStatus(); }
  else if (a === 'st-sync') { saveSettingsFromForm(); await syncFromServer(); updateCounts(); }
  else if (a === 'st-upload') { saveSettingsFromForm(); if (!apiOn()) { toast('Choose “PostgreSQL server” and enter the API URL first', 'err'); return; } list().forEach(o => PENDING.add(o.id)); persist(); await flush(); toast(PENDING.size ? `${PENDING.size} still waiting` : 'All receipts uploaded', PENDING.size ? 'err' : 'ok'); }
  else if (a === 'ai-test') { saveSettingsFromForm(); if (!aiOn()) { toast('Built-in AI is active. Set PostgreSQL storage (server has ANTHROPIC_API_KEY) or a custom endpoint for server AI.'); return; } try { const j = await aiCall('ping', {}); toast(j.configured === false ? 'Server reached, but ANTHROPIC_API_KEY is not set' : 'AI connected', j.configured === false ? 'err' : 'ok'); } catch (x) { toast('AI: ' + x.message, 'err'); } }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'f-q' || el.id === 'f-status' || el.id === 'f-kind') { renderList(); return; }
  if (el.id === 'bk-q') { const q = el.value.toLowerCase(); $$('#bk-body tr').forEach(tr => tr.hidden = q && !tr.dataset.txt.includes(q)); return; }
  if (el.dataset.s) { saveSettingsFromForm(); return; }
  if (!cur || view !== 'edit') return;
  if (el.id === 'e-ref') { cur.ref = el.value.trim().toUpperCase(); if (!cur.f.forwarder_ref) { cur.f.forwarder_ref = cur.ref; const x = $('[data-k="forwarder_ref"]'); if (x) x.value = cur.ref; } save(); renderPreview(); return; }
  if (el.dataset.k && el.closest('#e-form')) { const k = el.dataset.k; cur.f[k] = el.value; if (k === 'container_no') validateRows(); save(); renderChecks(); renderPreview(); $('#e-sub').textContent = `${spec(cur).title} · ${[cur.f.booking_no, firstLine(cur.f.exporter)].filter(Boolean).join(' · ')}`; return; }
  if (el.dataset.c) {
    const i = +el.dataset.r, c = el.dataset.c; cur.rows = cur.rows || []; while (cur.rows.length <= i) cur.rows.push({});
    cur.rows[i][c] = el.value; save(); validateRows(); renderChecks(); renderPreview();
    const n = maxRows(cur), trs = $$('#e-form .ted tbody tr'); if (i === trs.length - 1 && trs.length < n && el.value) { const focusSel = `[data-r="${i}"][data-c="${c}"]`, pos = el.selectionStart; const box = el.closest('.tedit'); box.outerHTML = tableEditor(cur); const f = $(focusSel); if (f) { f.focus(); try { f.setSelectionRange(pos, pos); } catch (x) {} } validateRows(); }
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.classList.contains('crmpick')) { const k = el.dataset.crmFor; if (applyCRM(k, el.value)) { const ta = $(`[data-k="${k}"]`); ta.value = cur.f[k]; ['pickup_contact'].forEach(x => { const i = $(`[data-k="${x}"]`); if (i) i.value = cur.f[x] || ''; }); save(); renderChecks(); renderPreview(); toast('Filled from CRM', 'ok'); } el.value = ''; return; }
  if (el.dataset.k === 'trucker' && cur && applyCRM('trucker', el.value)) { ['trucker_contact', 'trucker_phone'].forEach(x => { const i = $(`[data-k="${x}"]`); if (i) i.value = cur.f[x] || ''; }); save(); renderPreview(); }
  if (el.dataset.c === 'vin' && cur) { el.value = el.value.toUpperCase().replace(/\s/g, ''); cur.rows[+el.dataset.r].vin = el.value; const v = vinCheck(el.value), r = cur.rows[+el.dataset.r]; let fill = false;
    if (v && v.ok && !r.year && v.year) { r.year = v.year; fill = true; } if (v && v.make && cur.kind === 'vehicle' && !r.make) { r.make = v.make; fill = true; } if (v && v.make && cur.kind === 'roro' && !r.make_model) { r.make_model = v.make; fill = true; }
    if (fill) { save(); const box = el.closest('.tedit'); box.outerHTML = tableEditor(cur); validateRows(); toast('Year / make decoded from VIN', 'ok'); } renderPreview(); }
  if (el.dataset.c === 'container_no' && cur) { const v = ctrFmt(el.value); if (v !== el.value) { el.value = v; cur.rows[+el.dataset.r].container_no = v; save(); renderPreview(); } }
  if (el.dataset.k === 'container_no' && cur) { const v = ctrFmt(el.value); el.value = v; cur.f.container_no = v; save(); renderPreview(); }
  if (el.id === 'restore' && el.files[0]) { const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); let n = 0; for (const k in (d.receipts || {})) { DRS[k] = d.receipts[k]; if (apiOn()) PENDING.add(k); n++; } persist(); flush(true); updateCounts(); show('list'); toast(`Restored ${n} receipt(s)`, 'ok'); } catch (x) { toast('Not a valid MGL dock receipt backup', 'err'); } }; fr.readAsText(el.files[0]); el.value = ''; }
});
$('#ai-ask').addEventListener('submit', e => { e.preventDefault(); aiAsk($('#ai-q').value); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); if ((e.ctrlKey || e.metaKey) && e.key === 's' && view === 'edit') { e.preventDefault(); save(true); toast('Saved', 'ok'); } if ((e.ctrlKey || e.metaKey) && e.key === 'p' && view === 'edit') { e.preventDefault(); printDoc(cur); } });
window.addEventListener('resize', () => { if (view === 'edit' && etab !== 'form') fitDoc(); });
window.addEventListener('beforeunload', () => { if (view === 'edit') save(true); });
function saveSettingsFromForm() { $$('[data-s]').forEach(el => { const p = el.dataset.s.split('.'); let o = S; for (let i = 0; i < p.length - 1; i++) o = o[p[i]] = o[p[i]] || {}; o[p.at(-1)] = el.type === 'number' ? +el.value : el.value; }); saveS(); setStatus(); renderAside(); }

/* links from Shipment Tracking: #find=MGL-… opens that job's dock receipt (or lists them when there are several) */
function findRef() {
  const m = /^#find=([A-Za-z0-9-]{4,30})$/.exec(location.hash); if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  const ref = m[1].toUpperCase(), L = list().filter(o => String(o.ref || '').toUpperCase() === ref);
  if (L.length === 1) return openDR(L[0].id);
  show('list'); $('#f-q').value = ref; renderList(); if (!L.length) toast(`No dock receipt for ${ref} in your scope`, 'err');
}
/* ======================= init ======================= */
(function init() {
  $('#dl-crm').innerHTML = crmOrgs().slice(0, 3000).map(o => `<option value="${esc(o.name)}">${esc((o.types || []).join(', '))}${o.city ? ' · ' + esc(o.city) : ''}</option>`).join('');
  $('#dl-carrier').innerHTML = CARRIERS.map(c => `<option value="${esc(c)}">`).join('');
  $('#f-status').innerHTML = `<option value="">All statuses</option><option value="open">Open (not delivered)</option>${STATUSES.map(s => `<option>${s}</option>`).join('')}`;
  setStatus(); updateCounts(); show('dash');
  if (apiOn()) syncFromServer(true).then(() => { flush(); updateCounts(); if (view === 'dash') renderDash(); if (view === 'list') renderList(); findRef(); });
  else findRef();
  setInterval(() => { updateCounts(); if (view === 'dash') renderDash(); }, 5 * 60 * 1000);
})();
/* header search: Enter opens the list view filtered by the typed text (no inline handler, so the strict CSP applies) */
document.getElementById('gsearch')?.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const t = e.currentTarget; document.querySelector(`[data-nav=${t.dataset.gnav}]`)?.click(); setTimeout(() => { const q = document.getElementById('f-q'); if (q) { q.value = t.value; q.dispatchEvent(new Event('input', { bubbles: true })); } }, 50); });
