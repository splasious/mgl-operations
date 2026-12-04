/* Miami Global Lines — Booking module app layer: records (MGL Ref), PostgreSQL sync, carrier connections, AI assistant, AI reporting */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = x => parseFloat(String(x ?? '').replace(/,/g, '')) || 0;
const r1 = x => Math.round(x * 10) / 10;
const clone = o => JSON.parse(JSON.stringify(o));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Browser storage full or blocked — export a backup', 'err'); return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const iso = d => { const z = new Date(d); z.setMinutes(z.getMinutes() - z.getTimezoneOffset()); return z.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const fmtD = s => s ? MGL.fmtDate(String(s).slice(0, 10)) : '';
const fmtDT = s => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const hoursBetween = (a, b) => (a && b) ? (new Date(b) - new Date(a)) / 36e5 : null;
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };
const firstLine = s => String(s || '').split('\n')[0].trim();
const toast = (m, t) => MGL.toast(m, t);

/* ======================= settings & state ======================= */
const DEF = { company: { name: 'Miami Global Lines', iata: '', cass: '', fmc: '', scac: '', addr: 'Miami, Florida, USA', phone: '', email: '' },
  contact: { name: '', email: '', phone: '' }, storage: { mode: 'local', url: '', key: '', user: '' }, ai: { endpoint: '', key: '' }, pendingHours: 48 };
let S = merge(clone(DEF), LS.get('mgl_bk_settings', {}));
const QS = LS.get('mgl_settings', {});                     // Freight Quotation module settings (same browser)
if (!LS.get('mgl_bk_settings', null)) { if (QS.storage) S.storage = { ...S.storage, ...QS.storage }; if (QS.company) { S.company.name = QS.company.name || S.company.name; S.company.email = QS.company.email || ''; S.company.phone = QS.company.phone || ''; S.company.addr = QS.company.addr || S.company.addr; } }
const saveS = () => { LS.set('mgl_bk_settings', S); MGL.setCompany(S.company); };
let BK = LS.get('mgl_bookings', {}), VERS = LS.get('mgl_bk_versions', {}), PENDING = new Set(LS.get('mgl_bk_pending', []));
let CFG = LS.get('mgl_carrier_cfg', null);
if (!CFG) { CFG = {}; const old = LS.get('mgl_carrier_emails', {}); for (const k in old) CFG[k] = { email: old[k], channel: 'EMAIL' }; LS.set('mgl_carrier_cfg', CFG); }
let CUSTOM = LS.get('mgl_carriers_custom', []);
/* Trucking companies kept in the CRM (type TRUCKER) appear automatically as trucking carriers */
let CRMT = LS.get('mgl_crm_truckers', []);
const allCustom = () => [...CUSTOM, ...CRMT.filter(t => !CUSTOM.some(c => c.id === t.id))];
let R = null, view = 'booking', online = null, loading = false, saveT, flushing = false, flushT, sortK = 'ref', sortD = -1, SMTP_OK = null;
const form = $('#bk');
const CHANNELS = { EMAIL: 'Email (your mail app)', SERVER: 'Email via MGL server', DCSA: 'Carrier API — DCSA Booking 2.0', INTTRA: 'INTTRA / e2open', PORTAL: 'Carrier web portal', ONERECORD: 'IATA ONE Record (air)', MARKET: 'cargo.one / WebCargo (air)' };
const API_CH = ['DCSA', 'INTTRA'], FUTURE_CH = ['ONERECORD', 'MARKET'];
const STAT = ['Not sent', 'Sent', 'Confirmed', 'Declined', 'Rolled', 'Cancelled'];
const cfg = id => (CFG[id] = CFG[id] || { email: '', channel: 'EMAIL' });
const cName = id => MGL.carrierById(id)?.name || id;

/* ======================= data layer ======================= */
const apiOn = () => S.storage?.mode === 'api' && !!(S.storage.url || '').trim();
const apiBase = () => (S.storage.url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
function hdrs(auth) { const h = { 'Content-Type': 'application/json' }; if (apiOn() && S.storage.key) h['X-API-Key'] = S.storage.key; if (S.storage.user) h['X-User'] = S.storage.user; if (auth) h.Authorization = auth; return h; }
async function api(method, path, body) {
  const r = await fetch(apiBase() + '/api' + path, { method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.data = j; throw e; }
  return j;
}
const aiEndpoint = () => (S.ai.endpoint || '').trim() || (apiOn() ? apiBase() + '/api/ai' : '');
const aiOn = () => !!aiEndpoint();
async function aiCall(task, payload) {
  const r = await fetch(aiEndpoint(), { method: 'POST', headers: hdrs(S.ai.key), body: JSON.stringify({ task, app: 'MGL Booking', payload }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'AI endpoint returned ' + r.status); return j;
}
function persist() { LS.set('mgl_bookings', BK); LS.set('mgl_bk_versions', VERS); LS.set('mgl_bk_pending', [...PENDING]); }
function setStatus() {
  const el = $('#saved'), tm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (!apiOn()) el.innerHTML = `<b>●</b> Saved in this browser ${tm}`;
  else if (online === false) el.innerHTML = `<b style="color:var(--danger)">●</b> Server offline${PENDING.size ? ` — ${PENDING.size} waiting` : ''}`;
  else if (PENDING.size) el.innerHTML = `<b style="color:#F79009">●</b> Syncing…`;
  else el.innerHTML = `<b>●</b> Saved to PostgreSQL ${tm}`;
}
function save(now) {
  clearTimeout(saveT);
  const go = () => { if (!R) return; R.updated = new Date().toISOString(); R.status = bStatus(R); BK[R.ref] = R; if (apiOn()) PENDING.add(R.ref); persist(); LS.set('mgl_bk_last', R.ref); setStatus(); refreshLists(); if (apiOn()) flush(); };
  now ? go() : (saveT = setTimeout(go, 500));
}
async function flush(force = false) {
  if (!apiOn() || flushing || !PENDING.size) return;
  flushing = true; clearTimeout(flushT);
  try {
    for (const ref of [...PENDING]) {
      const rec = BK[ref]; if (!rec) { PENDING.delete(ref); continue; }
      try { const r = await api('PUT', '/bookings/' + encodeURIComponent(ref), { record: rec, summary: summaryFor(rec), version: VERS[ref] ?? null, force }); VERS[ref] = r.version; PENDING.delete(ref); online = true; }
      catch (e) {
        if (e.status === 409) { PENDING.delete(ref); conflict(ref, e.data); continue; }
        if (e.status && e.status < 500) { PENDING.delete(ref); toast(`Server rejected ${ref}: ${e.message}`, 'err'); continue; }
        online = false; break;
      }
    }
  } finally { flushing = false; persist(); setStatus(); if (PENDING.size) flushT = setTimeout(() => flush(), 30000); }
}
function conflict(ref, data) {
  modal('Changed by someone else', `<p><b class="mono">${esc(ref)}</b> was updated on the server by another user.</p><p class="hint">Choose which version to keep.</p>`,
    `<button class="btn" data-act="cf-server" data-ref="${esc(ref)}">Load server version</button><button class="btn btn-p" data-act="cf-mine" data-ref="${esc(ref)}">Keep mine</button>`);
  $('#modal')._cf = data;
}
async function syncFromServer(quiet) {
  if (!apiOn()) return false;
  try {
    const j = await api('GET', '/bookings');
    for (const it of j.items || []) { if (PENDING.has(it.ref)) continue; BK[it.ref] = it.record; VERS[it.ref] = it.version; }
    try { const c = await api('GET', '/carriers'); if (c.items?.length) { c.items.forEach(x => { CFG[x.id] = { ...cfg(x.id), email: x.email || '', channel: x.channel || 'EMAIL', account: x.account_code || '', contract: x.contract_no || '', portal: x.portal_url || '' }; }); CUSTOM = c.items.filter(x => x.custom).map(x => ({ id: x.id, name: x.name, full: x.full_name, modes: x.modes })); LS.set('mgl_carrier_cfg', CFG); LS.set('mgl_carriers_custom', CUSTOM); } } catch (e) {}
    try { const o = await api('GET', '/crm/orgs'); CRMT = (o.items || []).map(x => x.record || {}).filter(r => (r.types || []).includes('TRUCKER') && !/inactive|blocked/i.test(r.status || ''))
        .map(r => { const pc = (r.contacts || []).find(c => c.primary) || (r.contacts || [])[0] || {}, id = 'crm-' + String(r.code || r.id).toLowerCase().replace(/[^a-z0-9-]/g, '');
          if (!cfg(id).email && (pc.email || r.email)) CFG[id] = { ...cfg(id), email: pc.email || r.email };
          return { id, name: r.name, full: [r.city, r.state].filter(Boolean).join(', ') + ' · from CRM', modes: ['TRUCK'] }; }).slice(0, 200);
      LS.set('mgl_crm_truckers', CRMT); LS.set('mgl_carrier_cfg', CFG); } catch (e) {}
    online = true; persist(); refreshLists(); setStatus();
    if (!quiet) toast(`Loaded ${(j.items || []).length} booking(s) from PostgreSQL`, 'ok');
    return true;
  } catch (e) { online = false; setStatus(); if (!quiet) toast('Cannot reach the server — working from this browser\'s copy', 'err'); return false; }
}
function allocLocalRef() {
  const qs = LS.get('mgl_settings', {}), y = new Date().getFullYear(), m = String(new Date().getMonth() + 1).padStart(2, '0');
  const prefix = String(qs.prefix || 'MGL').toUpperCase(), digits = +qs.digits || 5;
  let n = Math.max(1, parseInt(qs.nextSeq) || 1); if (qs.resetYearly !== false && qs.lastYear && qs.lastYear !== y) n = 1;
  const files = LS.get('mgl_files', {}), mk = k => `${prefix}-${String(y).slice(2)}${m}-${String(k).padStart(digits, '0')}`;
  let ref = mk(n); while (files[ref] || BK[ref]) ref = mk(++n);
  qs.nextSeq = n + 1; qs.lastYear = y; LS.set('mgl_settings', qs); return ref;
}
async function newRef(mode) {
  if (!apiOn()) return allocLocalRef();
  const qs = LS.get('mgl_settings', {});
  const j = await api('POST', '/mgl-refs', { prefix: qs.prefix || 'MGL', digits: +qs.digits || 5, resetYearly: qs.resetYearly !== false, mode });
  online = true; return j.ref;
}

/* ======================= records ======================= */
function blankForm(ref) {
  return { mode: 'FCL', carriers: [], forwarder: 'MIAMI GLOBAL LINES', notify_me: true, share_iata: true, iata_code: S.company.iata || '', move_type: 'Port to Port (CY/CY)',
    contact_name: S.contact.name || S.storage.user || '', contact_email: S.contact.email || '', contact_phone: S.contact.phone || '', fwd_ref: ref, dir: 'Export', containers: [{}], oog: [{}], bb: [{}], roro: [{}], air: [{}], truck: [{}], cargo: [{}] };
}
const newRecord = (ref, f, source, quoteNo) => ({ ref, created: today(), updated: new Date().toISOString(), source: source || 'manual', quoteNo: quoteNo || '', form: f || blankForm(ref), req: {} });
function bStatus(rec) {
  if (rec.cancelled) return 'Cancelled';
  const sel = rec.form?.carriers || [], rq = sel.map(id => rec.req?.[id] || {});
  if (rq.some(x => x.status === 'Confirmed')) return 'Confirmed';
  if (rq.some(x => x.status === 'Rolled')) return 'Rolled';
  if (rq.some(x => x.status === 'Sent')) return 'Awaiting carrier';
  if (rq.length && rq.every(x => x.status === 'Declined')) return 'Declined';
  return 'Draft';
}
const confirmedOf = rec => { const id = (rec.form?.carriers || []).find(i => rec.req?.[i]?.status === 'Confirmed'); return id ? { id, ...rec.req[id] } : null; };
function summaryFor(rec) {
  const d = rec.form || {}, t = MGL.totals(d), c = confirmedOf(rec);
  return { status: bStatus(rec), mode: d.mode, dir: d.mode === 'TRUCK' ? 'Domestic' : d.dir || 'Export', pol: d.pol || '', pod: d.pod || '', receipt: d.receipt || '', delivery: d.delivery || '', shipper: firstLine(d.shipper), consignee: firstLine(d.consignee),
    etd: c?.etd || d.etd || '', dep_date: d.dep_date || '', teu: t.teu || 0, units: t.units || 0, gross_kg: t.kg || 0, commodity: (d.cargo || []).map(x => x.desc).filter(Boolean).join('; ').slice(0, 300),
    iata: d.share_iata !== false ? (d.iata_code || '') : '', confirmed_carrier: c ? cName(c.id) : '', carrier_booking_no: c?.bkg_no || '', quote_no: rec.quoteNo || '',
    requests: (d.carriers || []).map(id => ({ carrierId: id, carrierName: cName(id), channel: rec.req?.[id]?.channel || cfg(id).channel || 'EMAIL', ...(rec.req?.[id] || {}), status: rec.req?.[id]?.status || 'Not sent' })) };
}
function loadRec(ref) {
  if (!BK[ref]) return toast('Booking not found', 'err');
  save(true); R = BK[ref]; R.req ||= {};
  loading = true; form.reset(); MGL.fill(R.form); loading = false;
  LS.set('mgl_bk_last', ref); renderAll(); setStatus(); trackChip(ref);
}
/* Shipment Tracking: where this booking's containers are now (confirmed sea bookings are tracked automatically) */
let trkSeq = 0;
async function trackChip(ref) {
  const el = $('#trk'), seq = ++trkSeq; if (!el) return; el.hidden = true;
  if (!ref || !apiOn()) return;
  let t; try { t = await api('GET', '/tracking/' + encodeURIComponent(ref) + '?brief=1'); } catch (e) { return; }
  if (seq !== trkSeq) return;
  const att = (t.attention || []).filter(a => !a.handled), lv = att.some(a => a.level === 'high') ? 'bad' : att.length ? 'warn' : '';
  const step = t.ahead ? `${t.ahead.label} ${t.ahead.done}/${t.ahead.total}` : t.stage ? t.stage.label : t.status === 'active' ? 'Booked — no moves yet' : t.status;
  const eta = t.eta && t.eta.at ? ` · ${t.eta.kind === 'ACT' ? 'arrived' : 'ETA'} ${new Date(t.eta.at.slice(0, 10) + 'T12:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' })}` : '';
  el.className = 'trkchip ' + lv; el.href = '/tracking.html#ship=' + encodeURIComponent(ref);
  el.title = att.length ? att.map(a => a.text).join('\n') : 'Open in Shipment Tracking';
  el.innerHTML = `<small>Tracking${att.length ? ' · ' + att.length + ' to check' : ''}</small><b>${esc(step + eta)}</b>`; el.hidden = false;
}
/* links from other modules (Shipment Tracking, Quotation): /booking.html#open=MGL-… */
function openRef() {
  const m = /^#open=([A-Za-z0-9-]{4,30})$/.exec(location.hash); if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m[1].toUpperCase();
}
async function newBooking(fromForm, source, quoteNo) {
  if (R) save(true); trackChip(null);
  let ref;
  try { ref = fromForm?.fwd_ref && /^[A-Z0-9]{2,8}-\d{4}-\d{3,8}$/.test(fromForm.fwd_ref) && !BK[fromForm.fwd_ref] ? fromForm.fwd_ref : await newRef(fromForm?.mode || 'FCL'); }
  catch (e) { online = false; setStatus(); toast('Cannot get a new MGL Ref — the PostgreSQL server is unreachable. Numbers are issued only by the server.', 'err'); return false; }
  if (fromForm?.carrier_name && !(fromForm.carriers || []).length) {   // accepted carrier from the quotation → pre-tick it
    const nm = String(fromForm.carrier_name).toLowerCase().replace(/[^a-z0-9]/g, ''), hit = nm && MGL.CARRIERS.find(c => [c.name, c.full, c.id].some(v => { const k = String(v || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return k && (k === nm || k.startsWith(nm) || nm.startsWith(k)); }));
    if (hit) fromForm = { ...fromForm, carriers: [hit.id] }; }
  if (fromForm) { fromForm = { ...fromForm }; delete fromForm.carrier_name; }
  const f = fromForm ? { ...blankForm(ref), ...fromForm, fwd_ref: ref, iata_code: fromForm.iata_code || S.company.iata || '', share_iata: fromForm.share_iata ?? true } : blankForm(ref);
  R = newRecord(ref, f, source, quoteNo); BK[ref] = R;
  loading = true; form.reset(); MGL.fill(R.form); loading = false;
  save(true); renderAll(); show('booking');
  toast(source === 'quote' ? `Booking ${ref} opened from quotation — check details and choose carriers` : `New booking ${ref}`, 'ok');
  return true;
}
function refreshLists() {
  const all = Object.values(BK).sort((a, b) => b.ref.localeCompare(a.ref));
  $('#reflist').innerHTML = all.map(r => `<option value="${esc(r.ref)}">${esc([firstLine(r.form.shipper) || 'No shipper', `${r.form.pol || r.form.receipt || '—'} → ${r.form.pod || r.form.delivery || '—'}`, r.form.mode, bStatus(r)].join(' · '))}</option>`).join('');
}

/* ======================= rendering ======================= */
function renderSummary(d = R.form) {
  const s = MGL.summary(d), st = bStatus(R), c = confirmedOf(R);
  $('#refv').textContent = R.ref;
  $('#s-from').textContent = s.from || 'Origin'; $('#s-to').textContent = s.to || 'Destination';
  $('#sum-mode').textContent = `${s.modeLabel}${s.mode !== 'TRUCK' && d.dir === 'Import' ? ' · Import' : ''} · ${R.ref}${R.quoteNo ? ' · from ' + R.quoteNo : ''}`;
  const row = (k, v) => v ? `<div class="sr"><span>${k}</span><strong>${esc(v)}</strong></div>` : '';
  const pc = st === 'Confirmed' ? 'ok' : ['Declined', 'Cancelled', 'Rolled'].includes(st) ? 'bad' : st === 'Awaiting carrier' ? 'blue' : '';
  $('#s-rows').innerHTML = `<div class="sr"><span>Status</span><strong><span class="pill ${pc}">${st}</span></strong></div>` + row(s.mode === 'TRUCK' ? 'Truck / driver' : s.mode === 'AIR' ? 'Airline / flight' : 'Vessel / voyage', s.vessel) + row(s.mode === 'TRUCK' ? 'Pick-up' : s.mode === 'AIR' ? 'Flight date' : 'ETD', s.etd) + row('Equipment', s.ctrs) + row('Cargo weight', s.kg ? s.kg.toLocaleString() + ' kg' : '') + row('MGL IATA no.', d.share_iata !== false && s.mode !== 'TRUCK' ? d.iata_code : '') + (c ? row('Confirmed by', `${cName(c.id)} ${c.bkg_no || ''}`) : '');
  $('#chips').innerHTML = s.carriers.length ? (d.carriers || []).map(id => { const st2 = R.req[id]?.status || 'Not sent'; return `<span class="chip st-${st2.replace(' ', '')}" title="${esc(st2)}">${esc(cName(id))}</span>`; }).join('') : '<span class="muted">None selected</span>';
  const secs = $$('#bk .card'); let tot = 0;
  secs.forEach(sec => { const p = MGL.sectionProgress(sec); tot += p; const i = $(`.secnav [data-sec="${sec.id}"] i`); if (i) i.className = p >= 1 ? 'full' : p > 0 ? 'half' : ''; });
  const pc2 = Math.round(tot / Math.max(1, secs.length) * 100); $('#pct').textContent = pc2 + '%'; $('#pbar').style.width = pc2 + '%';
}
function renderResponses() {
  const sel = R.form.carriers || [];
  $('#resp').innerHTML = sel.length ? `<div class="tw"><table class="lt resp"><thead><tr><th>Carrier</th><th style="width:150px">Channel</th><th style="width:130px">Status</th><th style="width:140px">Carrier booking no.</th><th style="width:140px">Vessel / flight</th><th style="width:136px">Confirmed ETD</th><th style="width:110px">Rate</th><th>Note</th></tr></thead><tbody>${sel.map(id => {
    const q = R.req[id] || {}, ch = q.channel || cfg(id).channel || 'EMAIL';
    return `<tr data-cid="${esc(id)}"><td><b>${esc(cName(id))}</b><small class="hint" style="display:block">${q.sent_at ? 'Sent ' + fmtDT(q.sent_at) : 'Not sent yet'}${q.resp_at ? ' · replied ' + fmtDT(q.resp_at) : ''}</small></td>
<td><span class="chan ch-${ch}">${esc(CHANNELS[ch] || ch)}</span></td>
<td><select class="tin" data-rq="status">${STAT.map(s => `<option ${s === (q.status || 'Not sent') ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
<td><input class="tin" data-rq="bkg_no" value="${esc(q.bkg_no)}" placeholder="e.g. 254587412"></td><td><input class="tin" data-rq="vessel" value="${esc(q.vessel)}" placeholder="Vessel / voy"></td>
<td><input class="tin" type="date" data-rq="etd" value="${esc(q.etd)}"></td><td><input class="tin" data-rq="rate" value="${esc(q.rate)}" placeholder="USD 2,100"></td><td><input class="tin" data-rq="note" value="${esc(q.note)}" placeholder="Cut-offs, remarks"></td></tr>`; }).join('')}</tbody></table></div>`
    : `<div class="empty">Choose carriers in section 1 — their replies are tracked here (status, booking no., vessel, ETD, rate).</div>`;
}
function renderAll() { renderSummary(); renderResponses(); refreshLists(); $$('.aimode').forEach(e => e.textContent = aiOn() ? 'AI via server' : 'Built-in'); }

/* ======================= views ======================= */
function show(v) {
  view = v;
  $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('.nav a[data-nav]').forEach(a => a.classList.toggle('act', a.dataset.nav === v));
  $('.secnav').hidden = v !== 'booking';
  document.body.classList.toggle('wide', v !== 'booking');
  if (v === 'register') renderRegister();
  if (v === 'carriers') renderCarriersView();
  if (v === 'settings') renderSettings();
  window.scrollTo({ top: 0 });
}

/* ======================= sending ======================= */
const emails = s => String(s || '').split(/[,;\s]+/).map(z => z.trim()).filter(Boolean);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function ccList(d) { const cc = emails(d.partner_emails); if (d.notify_me && d.contact_email) cc.push(d.contact_email); return [...new Set(cc)]; }
function mailto(to, d, name, bcc) {
  const p = [`subject=${encodeURIComponent(MGL.subject(d, name))}`, `body=${encodeURIComponent(MGL.buildText(d, name))}`];
  const cc = ccList(d); if (cc.length) p.unshift(`cc=${encodeURIComponent(cc.join(','))}`); if (bcc) p.unshift(`bcc=${encodeURIComponent(bcc)}`);
  return `mailto:${encodeURIComponent(to || '').replace(/%40/g, '@')}?${p.join('&')}`;
}
function markSent(id, channel) { const q = (R.req[id] = R.req[id] || {}); if (!['Confirmed', 'Declined', 'Rolled'].includes(q.status)) q.status = 'Sent'; q.sent_at = q.sent_at || new Date().toISOString(); q.channel = channel; save(true); renderSummary(); renderResponses(); }
async function smtpReady() { if (!apiOn()) return false; try { const h = await api('GET', '/health'); SMTP_OK = !!h.smtp; } catch (e) { SMTP_OK = false; } return SMTP_OK; }
const ISO = { "20' Dry (20GP)": '22G1', "40' Dry (40GP)": '42G1', "40' High Cube (40HC)": '45G1', "45' High Cube (45HC)": 'L5G1', "20' Reefer (20RF)": '22R1', "40' Reefer HC (40RH)": '45R1', "20' Open Top (20OT)": '22U1', "40' Open Top (40OT)": '42U1', "40' HC Open Top (40OH)": '45U1', "20' Flat Rack (20FR)": '22P1', "40' Flat Rack (40FR)": '42P1', "40' Collapsible Flat Rack (40FC)": '42P3' };
function buildDCSA(d, id) {
  const door = s => /^Door/.test(s || ''), toDoor = s => /to Door/.test(s || '');
  const eq = d.mode === 'OOG' ? (d.oog || []).filter(x => x.type) : (d.containers || []).filter(x => x.type);
  const commodities = (d.cargo || []).filter(c => c.desc).map(c => ({ commodityType: c.desc, HSCodes: c.hs ? [c.hs.replace(/\./g, '')] : [], cargoGrossWeight: { value: num(c.gross), unit: c.wunit === 'LB' ? 'LBR' : 'KGM' },
    ...(c.vol ? { cargoGrossVolume: { value: num(c.vol), unit: c.vunit === 'CFT' ? 'FTQ' : 'MTQ' } } : {}),
    ...(c.haz ? { outerPackaging: { dangerousGoods: [{ UNNumber: String(c.un || '').replace(/\D/g, ''), imoClass: c.imo || '', ...(c.pg ? { packingGroup: ['I', 'II', 'III'].indexOf(c.pg) + 1 } : {}) }] } } : {}) }));
  const loc = (code, name) => name ? { locationTypeCode: code, location: /^[A-Z]{2}[A-Z0-9]{3}$/.test(String(name).trim()) ? { UNLocationCode: name.trim() } : { locationName: name } } : null;
  return {
    receiptTypeAtOrigin: door(d.move_type) ? 'SD' : 'CY', deliveryTypeAtDestination: toDoor(d.move_type) ? 'SD' : 'CY', cargoMovementTypeAtOrigin: 'FCL', cargoMovementTypeAtDestination: 'FCL',
    ...(d.contract ? { serviceContractReference: d.contract } : {}), ...(d.dep_date || d.etd ? { expectedDepartureDate: d.dep_date || d.etd } : {}), ...(d.vessel ? { vessel: { name: d.vessel } } : {}), ...(d.voyage ? { carrierExportVoyageNumber: d.voyage } : {}),
    isEquipmentSubstitutionAllowed: false, isPartialLoadAllowed: false, transportDocumentTypeCode: 'BOL', communicationChannelCode: 'AO',
    requestedEquipments: eq.map((x, i) => ({ ISOEquipmentCode: ISO[x.type] || null, units: num(x.qty) || 1, isShipperOwned: !!x.soc, ...(/Reefer/.test(x.type) && x.temp ? { activeReeferSettings: { temperatureSetpoint: num(x.temp), temperatureUnit: 'CEL' } } : {}), commodities: i === 0 ? commodities : [] })),
    shipmentLocations: [loc('PRE', d.receipt), loc('POL', d.pol), loc('POD', d.pod), loc('PDE', d.delivery)].filter(Boolean),
    documentParties: { bookingAgent: { partyName: S.company.name, ...(S.company.scac ? { identifyingCodes: [{ codeListProvider: 'SMDG', codeListName: 'LCL', partyCode: S.company.scac }] } : {}) }, ...(d.shipper ? { shipper: { partyName: firstLine(d.shipper) } } : {}), ...(d.consignee ? { consignee: { partyName: firstLine(d.consignee) } } : {}) },
    references: [{ type: 'FF', value: d.fwd_ref || R.ref }, ...(d.po ? emails(d.po).map(v => ({ type: 'PO', value: v })) : []), ...(d.shipper_ref ? [{ type: 'SI', value: d.shipper_ref }] : [])],
    ...(d.comments ? { requestedChanges: undefined, remarks: d.comments } : {}),
    _mgl: { mglRef: R.ref, carrierId: id, carrierAccount: cfg(id).account || undefined, standard: 'DCSA Booking 2.0 — mapping draft; verify ISO codes and party codes with each carrier' }
  };
}
async function openSend() {
  const d = MGL.collect(); R.form = d;
  const sel = d.carriers || [];
  const rows = sel.map(id => {
    const c = cfg(id), ch = c.channel || 'EMAIL', q = R.req[id] || {}, st = q.status || 'Not sent';
    const main = ch === 'EMAIL' ? `<button class="btn btn-s btn-p" data-snd="email">Email</button>` : ch === 'SERVER' ? `<button class="btn btn-s btn-p" data-snd="server">Send</button>`
      : API_CH.includes(ch) ? `<button class="btn btn-s btn-p" data-snd="api">Send via API</button><button class="btn btn-s" data-snd="payload">Payload</button>`
      : ch === 'PORTAL' ? `<button class="btn btn-s btn-p" data-snd="portal">Copy &amp; open portal</button>` : `<button class="btn btn-s" data-snd="payload">Preview</button><button class="btn btn-s btn-p" data-snd="email">Email</button>`;
    return `<div class="ob-row ${st !== 'Not sent' ? 'is-sent' : ''}" data-cid="${esc(id)}"><div class="ob-name"><span class="cmark">${esc(cName(id).replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase())}</span><div><strong>${esc(cName(id))}</strong><small class="ob-status">${esc(st)}${q.sent_at ? ' · ' + fmtDT(q.sent_at) : ''}</small></div></div>
<div><select class="tin ob-ch" aria-label="Channel">${Object.entries(CHANNELS).map(([k, v]) => `<option value="${k}" ${k === ch ? 'selected' : ''}>${v}</option>`).join('')}</select><input type="email" class="tin ob-email" placeholder="booking desk email" value="${esc(c.email || '')}" style="margin-top:6px"></div>
<div class="ob-btns">${main}<button class="btn btn-s" data-snd="copy">Copy</button></div></div>`; }).join('');
  modal(`Send booking request ${R.ref}`, `<p class="mgl-sub" style="margin:0 0 8px">${esc(MGL.subject(d))}</p><pre class="mgl-preview">${esc(MGL.buildText(d))}</pre>
<div class="subhead">Carriers (${sel.length}) — channel &amp; email are remembered per carrier</div><div class="ob-list" id="ob">${rows || '<div class="empty">No carriers selected.</div>'}</div>
<p class="hint" style="margin-top:10px">Carrier API channels send through the MGL PostgreSQL server once that carrier's API credentials are configured there (see Carrier connections). Until then, use Payload to review the DCSA message and send by email.</p>`,
    `<button class="btn" data-act="snd-allserver" id="snd-allserver" ${apiOn() ? '' : 'disabled'} title="Needs PostgreSQL mode + SMTP">Email all via MGL server</button><button class="btn" data-act="snd-bcc">One email to all (BCC)</button><button class="btn" data-act="snd-copy">Copy text</button><button class="btn" data-act="snd-print">Print / PDF</button>`);
  if (apiOn()) { const ok = await smtpReady(); const b = $('#snd-allserver'); if (b) b.disabled = !ok; }
}
async function sendOne(id, how, btn) {
  const d = R.form, row = btn?.closest('.ob-row'), to = emails(row ? $('.ob-email', row).value : cfg(id).email);
  const ch = cfg(id).channel || 'EMAIL';
  if (how === 'copy') return MGL.copy(MGL.subject(d, cName(id)) + '\n\n' + MGL.buildText(d, cName(id)));
  if (how === 'payload') { const p = buildDCSA(d, id); modal(`${cName(id)} — ${CHANNELS[ch] || ch} payload`, `<p class="note">${['BB', 'RORO', 'AIR', 'TRUCK'].includes(d.mode) ? '<b>Note:</b> DCSA Booking covers container (FCL/OOG) bookings. For this mode the carrier API will need a carrier-specific format; email is used meanwhile. ' : ''}This is the message the MGL server will send to the carrier API (DCSA Booking 2.0 structure). Fields prefixed <code>_mgl</code> are internal and removed by the server.</p><pre class="code">${esc(JSON.stringify(p, null, 2))}</pre>`, `<button class="btn" data-act="copy-json">Copy JSON</button>`); $('#modal')._json = JSON.stringify(p, null, 2); return; }
  if (how === 'portal') { MGL.copy(MGL.subject(d, cName(id)) + '\n\n' + MGL.buildText(d, cName(id))); if (/^https?:\/\//i.test(cfg(id).portal || '')) window.open(cfg(id).portal, '_blank', 'noopener'); else toast('Add the portal URL in Carrier connections', 'err'); markSent(id, 'PORTAL'); return; }
  if (how === 'email') { if (!to.length) { toast(`Add ${cName(id)}'s booking desk email`, 'err'); row && $('.ob-email', row).focus(); return; } location.href = mailto(to.join(','), d, cName(id)); markSent(id, 'EMAIL'); }
  if (how === 'server') {
    if (!apiOn()) return toast('Email via MGL server needs PostgreSQL server mode', 'err');
    if (!to.length || to.some(e => !EMAIL_RE.test(e))) return toast(`Check ${cName(id)}'s email`, 'err');
    save(true); await flush();
    try { await api('POST', `/bookings/${encodeURIComponent(R.ref)}/email`, { carrierId: id, carrierName: cName(id), to, cc: ccList(d), subject: MGL.subject(d, cName(id)), text: MGL.buildText(d, cName(id)) }); markSent(id, 'SERVER'); toast(`Sent to ${cName(id)}`, 'ok'); }
    catch (e) { toast(`${cName(id)}: ${e.message}`, 'err'); }
  }
  if (how === 'api') {
    if (!apiOn()) return toast('Carrier API sending needs PostgreSQL server mode', 'err');
    save(true); await flush();
    try { const r = await api('POST', `/bookings/${encodeURIComponent(R.ref)}/submit`, { carrierId: id, channel: ch, payload: buildDCSA(d, id) }); const q = (R.req[id] = R.req[id] || {}); if (r.carrierBookingNo) q.bkg_no = r.carrierBookingNo; if (r.requestReference) q.note = `API ref ${r.requestReference}${q.note ? ' · ' + q.note : ''}`; markSent(id, ch); toast(`Submitted to ${cName(id)} via API`, 'ok'); }
    catch (e) { if (e.status === 501) toast(`${cName(id)} API not configured on the server yet — use Email meanwhile`, 'err'); else toast(`${cName(id)} API: ${e.message}`, 'err'); }
  }
  if (row) { const q = R.req[id] || {}; row.classList.toggle('is-sent', (q.status || 'Not sent') !== 'Not sent'); $('.ob-status', row).textContent = (q.status || 'Not sent') + (q.sent_at ? ' · ' + fmtDT(q.sent_at) : ''); }
}

/* ======================= AI assistant (booking) ======================= */
function aiOut(html) { $('#ai-out').innerHTML = html; }
const KW_DG = /lithium|batter|paint|perfume|aerosol|chemical|resin|adhesive|fuel|solvent|gas cylinder|flammable|corrosive|explosive|fireworks/i;
const US_RE = /\b(us|usa|united states|miami|everglades|houston|savannah|new york|newark|charleston|jacksonville|baltimore|norfolk|los angeles|long beach|oakland|seattle|tacoma|new orleans|mobile|tampa|us[a-z]{3}|jfk|mia|lax|ord|atl|iah|dfw)\b|\(US[A-Z0-9]{3}\)/i;
function checkBooking() {
  const d = MGL.collect(), I = [], add = (lv, msg, fix) => I.push({ lv, msg, fix });
  MGL.missingRequired().forEach(m => add('e', `${m.label} is missing`, m.el?.name ? `[name="${m.el.name}"]` : m.el?.id ? '#' + m.el.id : m.el?.classList?.contains('rule') ? '.rule' : null));
  const sel = d.carriers || [];
  sel.forEach(id => { const ch = cfg(id).channel || 'EMAIL'; if (['EMAIL', 'SERVER'].includes(ch) && !cfg(id).email) add('w', `${cName(id)}: no booking desk email saved yet`, 'carriers'); });
  const iata = (d.iata_code || '').trim();
  if (d.mode === 'AIR' && !iata) add('e', 'Air booking: MGL IATA agent code is missing — airlines need it on the booking', '[name="iata_code"]');
  else if (d.mode === 'AIR' && d.share_iata === false) add('w', 'Air booking: IATA no. is not shared — airlines expect the agent code', '[name="share_iata"]');
  else if (!iata && !S.company.iata && d.mode !== 'TRUCK') add('w', 'MGL IATA no. not set — add it once in Settings', 'settings');
  const cargo = d.cargo || [];
  cargo.forEach((c, i) => { if (!c.haz && KW_DG.test(c.desc || '')) add('w', `Commodity ${i + 1} "${c.desc}" may be dangerous goods — confirm with shipper (MSDS)`, null); if (c.haz) add('i', `DG line ${i + 1}: send the DG declaration / MSDS to the carrier — most lines will not confirm without it`, null); });
  if (d.mode === 'FCL') (d.containers || []).forEach((c, i) => { if (/Reefer/.test(c.type || '') && !c.temp) add('e', `Reefer container line ${i + 1}: set temperature missing`, null); });
  if (d.mode === 'OOG') (d.oog || []).forEach((c, i) => { if (!(c.oh || c.ow || c.ol)) add('w', `OOG line ${i + 1}: no over-dimensions given — carriers price and stow on them`, null); if (!c.docs) add('w', `OOG line ${i + 1}: drawings / photos usually required`, null); });
  if (d.mode === 'AIR' && !d.air_known) add('w', 'Air: shipper not marked known / screened — unknown cargo must be screened (TSA) before tender', '[name="air_known"]');
  const TK = d.mode === 'TRUCK', imp = !TK && d.dir === 'Import';
  const usExp = !TK && !imp && US_RE.test(d.pol || d.receipt || ''), usImp = !TK && (imp ? true : !US_RE.test(d.pol || d.receipt || '') && US_RE.test(d.pod || d.delivery || ''));
  if (!TK && !imp && usImp) add('w', 'Destination is a US port — should this booking be marked Import?', '[name="dir"]');
  if (TK) {
    const tr = (d.truck || []).filter(x => x.type);
    if (!tr.length) add('e', 'Trucking: choose at least one truck / trailer type', null);
    if (/^Dray/i.test(d.move_type || '') && !tr.some(x => (x.cont || '').trim())) add('w', 'Drayage: container number(s) missing — the trucker needs them to pull the box', null);
    if (/^Dray/i.test(d.move_type || '') && !tr.some(x => /Container/.test(x.type))) add('w', 'Drayage service but no container-on-chassis equipment selected', null);
    if (!tr.some(x => num(x.miles))) add('i', 'Distance (miles) not entered — truckers price per mile', null);
    if (cargo.some(c => c.haz)) add('w', 'Hazmat load: trucker needs a hazmat endorsement and placards; send the shipping papers with the tender', null);
    if (!d.etd && !d.dep_date) add('w', 'No pick-up date or appointment', '[name="dep_date"]');
    const lb = MGL.totals(d).kg * 2.20462; if (lb > 45000 && !tr.some(x => /Flatbed|Step|RGN|Hot/.test(x.type))) add('w', `${Math.round(lb).toLocaleString()} lb is above the usual 45,000 lb legal dry-van payload — check overweight permits`, null);
  }
  if (usExp && d.mode !== 'AIR') add('i', 'US export: file AES/EEI and give the ITN to the carrier before cargo cut-off (Schedule B value over $2,500 or licensable cargo)', null);
  if (usExp && d.mode === 'RORO') add('w', 'US RoRo export: CBP title validation needs original titles 72 hours before loading', null);
  if (usImp && d.mode !== 'AIR') add('w', `US import: ISF (10+2) must be filed 24 h before loading at origin${d.nofile ? ' — you marked self-filing' : ''}`, null);
  const dep = d.dep_date || d.etd; if (dep) { const days = Math.round((new Date(dep) - new Date(today())) / 864e5); if (days < 0) add('e', TK ? 'Pick-up date is in the past' : 'Departure date is in the past', '[name="dep_date"]'); else if (days <= 3 && !TK) add('w', `Departure in ${days} day(s) — likely past doc / VGM cut-off; call the carrier`, '[name="dep_date"]'); }
  if (!d.consignee) add('w', TK ? 'Consignee (receiver at delivery) not entered' : 'Consignee not entered', '[name="consignee"]');
  if (!d.pay_term) add('w', 'Payment term (prepaid / collect) not set', '[name="pay_term"]');
  if (['FCL', 'OOG'].includes(d.mode)) add('i', 'Reminder: VGM must reach the carrier before the VGM cut-off (SOLAS)', null);
  if (!I.some(x => x.lv === 'e')) add('i', I.some(x => x.lv === 'w') ? 'No blocking errors — review the warnings, then Review & send.' : 'All checks passed — ready to send.');
  return I;
}
function renderIssues(I) {
  aiOut(`<div class="subhead" style="margin:0">Booking check · ${I.filter(i => i.lv === 'e').length} error(s), ${I.filter(i => i.lv === 'w').length} warning(s)</div>` +
    I.map(i => `<div class="iss ${i.lv}"><b>${i.lv === 'i' ? '✓' : '!'}</b><div style="flex:1">${esc(i.msg)}</div>${i.fix ? `<a data-fix="${esc(i.fix)}">Fix</a>` : ''}</div>`).join(''));
}
function fixGo(t) {
  if (t === 'settings') return show('settings'); if (t === 'carriers') return show('carriers');
  show('booking'); const el = $(t); if (!el) return; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => el.focus?.(), 300);
}
const CT = MGL.CARRIERS;
function parseBooking(txt) {
  const F = {}, t = ' ' + txt.replace(/\r/g, '') + ' ', lo = t.toLowerCase();
  const eqre = /(\d+)\s*[x×*]\s*(20|40|45)\s*'?\s*(?:ft|foot|')?\s*(gp|dv|dc|dry|st|hc|hq|high\s*cube|rf|reefer|rh|ot|open\s*top|fr|flat\s*rack)?/gi; const eqs = []; let m;
  while ((m = eqre.exec(t))) { const sz = m[2], k = (m[3] || '').toLowerCase().replace(/\s/g, ''); let type = sz === '20' ? "20' Dry (20GP)" : sz === '45' ? "45' High Cube (45HC)" : "40' Dry (40GP)";
    if (/hc|hq|highcube/.test(k)) type = sz === '45' ? "45' High Cube (45HC)" : "40' High Cube (40HC)"; if (/rf|reefer|rh/.test(k)) type = sz === '20' ? "20' Reefer (20RF)" : "40' Reefer HC (40RH)";
    if (/ot|opentop/.test(k)) type = sz === '20' ? "20' Open Top (20OT)" : "40' Open Top (40OT)"; if (/fr|flatrack/.test(k)) type = sz === '20' ? "20' Flat Rack (20FR)" : "40' Flat Rack (40FR)"; eqs.push({ qty: m[1], type }); }
  let mode = null;
  if (/\b(ftl|ltl|truck ?load|dry van|53 ?(?:'|ft)|flatbed|step ?deck|box truck|hot ?shot|drayage|lowboy)\b/.test(lo) && !/\b(vessel|ocean|port of loading|awb)\b/.test(lo)) mode = 'TRUCK';
  else if (/\b(air ?freight|by air|airport|awb|air shipment)\b/.test(lo)) mode = 'AIR'; else if (/\b(ro-?ro|vehicles?|cars?|suv|vin|excavator)\b/.test(lo) && !eqs.length) mode = 'RORO';
  else if (/\b(break ?bulk|project cargo|heavy lift)\b/.test(lo)) mode = 'BB'; else if (eqs.some(e => /OT|FR/.test(e.type)) || /\b(oog|out of gauge|over ?height|over ?width)\b/.test(lo)) mode = 'OOG'; else if (eqs.length) mode = 'FCL';
  if (mode) F.mode = mode;
  if (mode !== 'TRUCK' && /\b(import|inbound|arriving|into the us)\b/.test(lo)) F.dir = 'Import';
  if (eqs.length) { if (mode === 'OOG') F.oog = eqs.map(e => ({ qty: e.qty, type: e.type.replace("20' Dry (20GP)", "20' Flat Rack (20FR)") })); else F.containers = eqs; }
  const place = "([A-Za-z][A-Za-z .,'()/-]{1,40}?)";
  const ft = t.match(new RegExp(`\\bfrom\\s+${place}\\s+(?:to|-+>|→)\\s+${place}(?=\\s*(?:[\\n.;!?]|,\\s|\\bby\\b|\\bvia\\b|\\bon\\b|\\bfor\\b|\\bwith\\b|\\bready\\b|$))`, 'i'));
  if (ft) { F.pol = ft[1].trim(); F.pod = ft[2].trim(); F.receipt = F.pol; F.delivery = F.pod; }
  const grab = (re) => { const x = t.match(re); return x ? x[1].trim() : null; };
  const pol = grab(/\b(?:pol|port of load(?:ing)?|aod)\s*[:\-]\s*([^\n,;]+)/i); if (pol) F.pol = pol;
  const pod = grab(/\b(?:pod|port of discharge|aoa)\s*[:\-]\s*([^\n,;]+)/i); if (pod) F.pod = pod;
  const por = grab(/\b(?:place of receipt|pickup|pick up from)\s*[:\-]\s*([^\n;]+)/i); if (por) F.receipt = por;
  const pde = grab(/\b(?:place of delivery|final destination|deliver to)\s*[:\-]\s*([^\n;]+)/i); if (pde) F.delivery = pde;
  if (!F.receipt && F.pol) F.receipt = F.pol; if (!F.delivery && F.pod) F.delivery = F.pod;
  const block = lbl => { const x = t.match(new RegExp(`\\b${lbl}\\s*[:\\-]\\s*([^\\n]+(?:\\n(?![A-Za-z#./' ]{1,25}[:#])(?!\\s*(?:prefer|please|regards|thanks|thank you|best|note|kind|po\\b|etd|eta|commodity|cargo|vessel|notify|consignee|shipper))[^\\n]+){0,3})`, 'i')); return x ? x[1].trim() : null; };
  const sh = block('shipper'); if (sh) F.shipper = sh; const cn = block('consignee'); if (cn) F.consignee = cn; const np = block('notify(?: party)?'); if (np) F.notify = np;
  const ves = grab(/\bvessel\s*[:\-]\s*([^\n,;\/]+)/i); if (ves) F.vessel = ves; const voy = grab(/\bvoy(?:age)?\.?\s*[:\-#]?\s*([A-Z0-9]{2,8})\b/i); if (voy) F.voyage = voy;
  const po = grab(/\b(?:po|p\.o\.|purchase order)\s*(?:no\.?|#|number)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9 ,\/-]{2,40})/i); if (po) F.po = po;
  const sr = grab(/\b(?:shipper'?s? ref(?:erence)?|your ref)\s*[:\-#]?\s*([^\n,;]+)/i); if (sr) F.shipper_ref = sr;
  const ct = grab(/\b(?:contract|sc|service contract)\s*(?:no\.?|#)?\s*[:\-]\s*([A-Z0-9-]{3,20})/i); if (ct) F.contract = ct;
  const dt = t.match(/\b(?:etd|ready|sailing|departure|ship(?:ment)? date)\s*(?:on|by|from|date)?\s*[:\-]?\s*(\d{1,2}[\/\-. ][A-Za-z0-9]{1,9}[\/\-. ]\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2}(?:,? \d{4})?|\d{4}-\d{2}-\d{2})/i);
  if (dt) { if (/^\d{4}-\d{2}-\d{2}$/.test(dt[1])) F.dep_date = dt[1]; else { const x = new Date(dt[1]); if (!isNaN(x)) { if (!/\d{4}/.test(dt[1])) x.setFullYear(new Date().getFullYear()); F.dep_date = iso(x); } } }
  const w = t.match(/([\d][\d,.]*)\s*(kgs?|kilos?|mts?|tons?|tonnes?|lbs?)\b/i); const v = t.match(/([\d][\d,.]*)\s*(cbm|m3|m³)/i);
  const com = (grab(/\b(?:commodity|cargo|goods|description)\s*[:\-]\s*([^\n;]+?)(?:\.\s|\.$|;|\n|$)/i) || '').replace(/,?\s*\b(?:HS|HTS)\b.*$/i, '').replace(/,?\s*[\d,.]+\s*(?:kgs?|kilos?|mts?|tons?|lbs?)\b.*$/i, '').trim() || null; const hs = grab(/\b(?:hs|hts|hs code)\s*[:#]?\s*(\d{4}(?:\.?\d{2}){0,3})/i);
  const un = t.match(/\bUN\s?(\d{4})/i), imo = t.match(/\b(?:imo|class)\s*(\d(?:\.\d)?)/i);
  if (com || w || hs) { let g = w ? num(w[1]) : ''; if (w && /^(mt|ton|tonne)/i.test(w[2])) g *= 1000; F.cargo = [{ desc: com || '', hs: hs || '', gross: g ? String(Math.round(g)) : '', wunit: w && /^lb/i.test(w[2]) ? 'LB' : 'KG', vol: v ? String(num(v[1])) : '', vunit: 'CBM', haz: !!(un || /\b(dg|hazardous|dangerous goods)\b/i.test(t)), un: un ? 'UN' + un[1] : '', imo: imo ? imo[1] : '' }]; }
  const temp = t.match(/([+-]?\d{1,2}(?:\.\d)?)\s*°?\s*(?:c|deg(?:rees)? c|celsius)\b/i); if (temp && F.containers) F.containers = F.containers.map(c => /Reefer/.test(c.type) ? { ...c, temp: temp[1] } : c);
  if (/\b(door to door|door-to-door)\b/i.test(t)) F.move_type = 'Door to Door (SD/SD)'; else if (/\b(pick ?up|collect(?:ion)? from)\b/i.test(t)) F.move_type = 'Door to Port (SD/CY)';
  const named = CT.filter(c => new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t)).map(c => c.id); if (named.length) F.carriers = named;
  return F;
}
const XL = { mode: 'Mode', containers: 'Containers', oog: 'OOG equipment', pol: 'Port of load', pod: 'Port of discharge', receipt: 'Place of receipt', delivery: 'Place of delivery', shipper: 'Shipper', consignee: 'Consignee', notify: 'Notify party', vessel: 'Vessel', voyage: 'Voyage', po: 'PO no(s).', shipper_ref: "Shipper's ref", contract: 'Contract no.', dep_date: 'Earliest departure', cargo: 'Cargo', move_type: 'Move type', carriers: 'Carriers named' };
function showExtract(F, src) {
  const keys = Object.keys(F).filter(k => XL[k]);
  if (!keys.length) { $('#ai-ext').innerHTML = '<div class="empty">Nothing recognised. Include ports, equipment (e.g. 2x40HC), commodity, weight, shipper / consignee.</div>'; return; }
  const show = (k, v) => k === 'containers' || k === 'oog' ? v.map(e => `${e.qty} x ${e.type}`).join(', ') : k === 'cargo' ? v.map(c => [c.desc, c.hs && 'HS ' + c.hs, c.gross && c.gross + ' ' + (c.wunit || 'KG'), c.vol && c.vol + ' CBM', c.haz && `DG ${c.un} cl.${c.imo}`].filter(Boolean).join(' · ')).join(' / ') : k === 'carriers' ? v.map(cName).join(', ') : k === 'mode' ? MGL.MODES[v]?.label : v;
  $('#ai-ext').innerHTML = `<div class="subhead">Found ${keys.length} field(s) · ${src}</div>` + keys.map(k => `<label class="ext"><input type="checkbox" checked data-k="${k}"><span>${XL[k]}</span><b>${esc(show(k, F[k]))}</b></label>`).join('');
  $('#ai-ext')._F = F; const ap = $('#m-f [data-act=ai-apply]'); if (ap) ap.disabled = false;
}
function applyExtract() {
  const F = $('#ai-ext')._F || {}, d = MGL.collect(); let n = 0;
  $$('#ai-ext input:checked').forEach(c => { const k = c.dataset.k; d[k] = F[k]; n++; });
  R.form = d; loading = true; MGL.fill(d); loading = false; MGL.fire();
  closeModal(); save(true); renderAll(); show('booking');
  toast(`Applied ${n} field(s) — please review`, 'ok');
  aiOut(`<div class="iss i"><b>✓</b><div>Applied ${n} field(s). Next: <a data-act="ai-carriers">suggest carriers</a> or <a data-act="ai-check">check booking</a>.</div></div>`);
}
function scorecard(filter) {
  const S2 = {};
  Object.values(BK).forEach(rec => { if (filter && !filter(rec)) return; (rec.form?.carriers || []).forEach(id => {
    const q = rec.req?.[id] || {}; const s = (S2[id] = S2[id] || { id, name: cName(id), req: 0, conf: 0, decl: 0, rolled: 0, pend: 0, hrs: [] });
    if (!q.status || q.status === 'Not sent') return; s.req++;
    if (q.status === 'Confirmed') s.conf++; if (q.status === 'Declined') s.decl++; if (q.status === 'Rolled') s.rolled++; if (q.status === 'Sent') s.pend++;
    const h = hoursBetween(q.sent_at, q.resp_at); if (h != null && h >= 0) s.hrs.push(h); }); });
  return Object.values(S2).map(s => ({ ...s, rate: s.req ? Math.round(s.conf / s.req * 100) : 0, avgH: s.hrs.length ? r1(s.hrs.reduce((a, b) => a + b, 0) / s.hrs.length) : null })).sort((a, b) => b.conf - a.conf || b.rate - a.rate);
}
function suggestCarriers() {
  const d = MGL.collect(), m = d.mode || 'FCL', norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const lane = rec => norm(rec.form?.pol || rec.form?.receipt) === norm(d.pol || d.receipt) && norm(rec.form?.pod || rec.form?.delivery) === norm(d.pod || d.delivery);
  const laneSC = (d.pol || d.receipt) && (d.pod || d.delivery) ? scorecard(r => r.ref !== R.ref && r.form?.mode === m && lane(r)) : [];
  const modeSC = scorecard(r => r.ref !== R.ref && r.form?.mode === m);
  const eligible = CT.filter(c => c.modes.includes(m));
  const score = c => { const l = laneSC.find(x => x.id === c.id), g = modeSC.find(x => x.id === c.id); let s = 0, why = [];
    if (l) { s += l.conf * 5 + l.req; why.push(`${l.conf}/${l.req} confirmed on this lane`); }
    if (g) { s += g.conf * 2 + (g.rate >= 60 ? 3 : 0) - g.decl; if (!l) why.push(`${g.rate}% confirmation on ${MGL.MODES[m].label}`); if (g.avgH != null) { s += g.avgH <= 24 ? 2 : g.avgH > 72 ? -2 : 0; why.push(`replies in ~${g.avgH} h`); } }
    if (!l && !g) why.push('No history yet — major carrier for this mode');
    if (cfg(c.id).email || API_CH.includes(cfg(c.id).channel)) s += 1; else why.push('no booking email saved');
    return { c, s, why }; };
  const ranked = eligible.map(score).sort((a, b) => b.s - a.s);
  const top = ranked.filter(x => x.s > 0).slice(0, 5); const pick = (top.length ? top : ranked.slice(0, 4));
  aiOut(`<div class="subhead" style="margin:0">Suggested ${esc(MGL.MODES[m].label)} carriers${laneSC.length ? ' for this lane' : ''}</div>` + pick.map(x => `<label class="iss i sug"><input type="checkbox" data-sug="${esc(x.c.id)}" ${(d.carriers || []).includes(x.c.id) ? 'checked' : 'checked'}><div style="flex:1"><b style="all:unset;font-weight:700">${esc(x.c.name)}</b><br><small class="hint">${esc(x.why.join(' · '))}</small></div></label>`).join('') + `<button class="btn btn-s btn-p" data-act="ai-carriers-apply" style="margin-top:4px">Select these carriers</button>`);
}
function draftEmail() {
  const d = MGL.collect(); return { subject: MGL.subject(d), text: MGL.buildText(d) };
}

/* ======================= AI reporting ======================= */
function regRows() {
  const now = Date.now();
  return Object.values(BK).map(rec => { const d = rec.form || {}, s = summaryFor(rec), c = confirmedOf(rec), rq = (d.carriers || []).map(id => rec.req?.[id] || {});
    const sent = rq.map(q => q.sent_at).filter(Boolean).sort()[0] || '', h = c ? hoursBetween(sent, c.resp_at) : null;
    return { ref: rec.ref, created: rec.created, mode: d.mode || 'FCL', lane: `${d.pol || d.receipt || '—'} → ${d.pod || d.delivery || '—'}`, shipper: s.shipper, consignee: s.consignee,
      nreq: (d.carriers || []).length, nsent: rq.filter(q => q.status && q.status !== 'Not sent').length, carrier: s.confirmed_carrier, bkg: s.carrier_booking_no, etd: c?.etd || d.etd || d.dep_date || '',
      status: bStatus(rec), sent, respH: h != null ? r1(h) : null, ageH: sent && bStatus(rec) === 'Awaiting carrier' ? r1((now - new Date(sent)) / 36e5) : null, teu: MGL.totals(d).teu, src: rec.source === 'quote' ? 'Quotation' : 'Manual', quoteNo: rec.quoteNo || '' }; });
}
function regFiltered() {
  const q = $('#rq').value.toLowerCase(), md = $('#rmode').value, st = $('#rst').value, fr = $('#rfrom').value, to = $('#rto').value;
  return regRows().filter(r => (!q || `${r.ref} ${r.lane} ${r.shipper} ${r.consignee} ${r.carrier} ${r.bkg} ${r.quoteNo}`.toLowerCase().includes(q)) && (!md || r.mode === md) && (!st || (st === 'stale' ? r.ageH > (num(S.pendingHours) || 48) : r.status === st)) && (!fr || r.created >= fr) && (!to || r.created <= to))
    .sort((a, b) => { const x = a[sortK], y = b[sortK]; return (typeof x === 'number' || typeof y === 'number' ? (x ?? -1) - (y ?? -1) : String(x ?? '').localeCompare(String(y ?? ''))) * sortD; });
}
function kpis(rows) {
  const conf = rows.filter(r => r.status === 'Confirmed'), pend = rows.filter(r => r.status === 'Awaiting carrier'), stale = pend.filter(r => r.ageH > (num(S.pendingHours) || 48));
  const decided = rows.filter(r => ['Confirmed', 'Declined'].includes(r.status)), resp = conf.map(r => r.respH).filter(x => x != null);
  return { total: rows.length, confirmed: conf.length, pending: pend.length, stale: stale.length, staleRefs: stale.map(r => r.ref), rolled: rows.filter(r => r.status === 'Rolled').length, drafts: rows.filter(r => r.status === 'Draft').length,
    confRate: decided.length ? Math.round(conf.length / decided.length * 100) : null, avgResp: resp.length ? r1(resp.reduce((a, b) => a + b, 0) / resp.length) : null, teu: conf.reduce((s, r) => s + (r.teu || 0), 0), fromQuote: rows.filter(r => r.src === 'Quotation').length };
}
function lanes(rows) {
  const L = {}; rows.forEach(r => { const x = (L[r.lane] = L[r.lane] || { lane: r.lane, n: 0, conf: 0, carriers: {} }); x.n++; if (r.status === 'Confirmed') { x.conf++; x.carriers[r.carrier] = (x.carriers[r.carrier] || 0) + 1; } });
  return Object.values(L).filter(x => x.lane !== '— → —').map(x => ({ ...x, top: Object.entries(x.carriers).sort((a, b) => b[1] - a[1])[0]?.[0] || '—' })).sort((a, b) => b.n - a.n);
}
function insights(rows, K, SC, LN) {
  const out = [], H = num(S.pendingHours) || 48;
  if (!rows.length) return ['No bookings in this period yet — insights appear as soon as booking requests are sent.'];
  out.push(`${K.total} booking(s): ${K.confirmed} confirmed, ${K.pending} awaiting carriers, ${K.drafts} draft${K.rolled ? `, ${K.rolled} rolled` : ''}.${K.confRate != null ? ` Confirmation rate ${K.confRate}%.` : ''}`);
  if (K.stale) out.push(`⚠ ${K.stale} request(s) waiting more than ${H} h without a reply: ${K.staleRefs.slice(0, 6).join(', ')}${K.stale > 6 ? '…' : ''}. Chase these carriers or re-broadcast.`);
  const withH = SC.filter(s => s.avgH != null && s.req >= 2);
  if (withH.length) { const f = [...withH].sort((a, b) => a.avgH - b.avgH)[0], sl = [...withH].sort((a, b) => b.avgH - a.avgH)[0]; out.push(`Fastest responder: ${f.name} (~${f.avgH} h).${sl.id !== f.id ? ` Slowest: ${sl.name} (~${sl.avgH} h).` : ''}`); }
  const best = SC.filter(s => s.req >= 2).sort((a, b) => b.rate - a.rate)[0]; if (best) out.push(`Most reliable: ${best.name} — ${best.conf} of ${best.req} requests confirmed (${best.rate}%).`);
  SC.filter(s => s.req >= 3 && s.conf === 0).forEach(s => out.push(`${s.name} confirmed none of ${s.req} requests — consider removing it from routine broadcasts on these lanes.`));
  SC.filter(s => s.rolled >= 2).forEach(s => out.push(`${s.name} rolled ${s.rolled} bookings — check space allocation before promising sailing dates.`));
  if (LN[0]) out.push(`Busiest lane: ${LN[0].lane} (${LN[0].n} booking${LN[0].n > 1 ? 's' : ''}${LN[0].top !== '—' ? `, mostly confirmed with ${LN[0].top}` : ''}).`);
  const modes = {}; rows.forEach(r => modes[r.mode] = (modes[r.mode] || 0) + 1);
  out.push('Mode mix: ' + Object.entries(modes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${MGL.MODES[k]?.label || k} ${Math.round(v / rows.length * 100)}%`).join(', ') + '.');
  if (K.fromQuote) out.push(`${K.fromQuote} booking(s) came from won quotations (same MGL Ref).`);
  if (K.teu) out.push(`${K.teu} TEU confirmed in this view.`);
  return out;
}
function renderRegister() {
  const rows = regFiltered(), K = kpis(rows), SC = scorecard(rec => rows.some(r => r.ref === rec.ref)), LN = lanes(rows);
  const card = (k, v, cls = '') => `<div class="kpi ${cls}"><small>${k}</small><strong>${v}</strong></div>`;
  $('#kpis').innerHTML = card('Bookings', K.total) + card('Awaiting carrier', K.pending) + card(`Waiting > ${num(S.pendingHours) || 48} h`, K.stale, K.stale ? 'warnk' : '') + card('Confirmed', K.confirmed) + card('Confirmation rate', K.confRate != null ? K.confRate + '%' : '—') + card('Avg time to confirm', K.avgResp != null ? K.avgResp + ' h' : '—') + card('Rolled', K.rolled) + card('TEU confirmed', K.teu);
  const pc = s => s === 'Confirmed' ? 'ok' : ['Declined', 'Cancelled', 'Rolled'].includes(s) ? 'bad' : s === 'Awaiting carrier' ? 'blue' : '';
  $('#rbody').innerHTML = rows.length ? rows.map(r => `<tr><td class="ref" data-open="${esc(r.ref)}">${esc(r.ref)}</td><td>${fmtD(r.created)}</td><td>${esc(r.mode)}</td><td>${esc(r.lane)}</td><td>${esc(r.shipper)}</td><td class="n">${r.nsent}/${r.nreq}</td><td><span class="pill ${pc(r.status)}">${esc(r.status)}</span>${r.ageH > (num(S.pendingHours) || 48) ? ` <span class="pill warn">${Math.round(r.ageH)} h</span>` : ''}</td><td>${esc(r.carrier) || '—'}</td><td>${esc(r.bkg) || '—'}</td><td>${fmtD(r.etd)}</td><td class="n">${r.respH ?? '—'}</td><td>${esc(r.src)}${r.quoteNo ? ' · ' + esc(r.quoteNo) : ''}</td></tr>`).join('') : `<tr><td colspan="12"><div class="empty">No bookings match these filters.</div></td></tr>`;
  $('#rcount').textContent = `${rows.length} of ${Object.keys(BK).length} bookings`;
  const maxReq = Math.max(1, ...SC.map(s => s.req));
  $('#score').innerHTML = SC.length ? `<table class="rp sm"><thead><tr><th>Carrier</th><th class="n">Requests</th><th class="n">Confirmed</th><th class="n">Declined</th><th class="n">Rolled</th><th class="n">Pending</th><th>Confirmation rate</th><th class="n">Avg reply</th></tr></thead><tbody>${SC.map(s => `<tr><td><b>${esc(s.name)}</b></td><td class="n">${s.req}</td><td class="n">${s.conf}</td><td class="n">${s.decl}</td><td class="n">${s.rolled}</td><td class="n">${s.pend}</td><td><div class="bar2"><b style="width:${s.rate}%;background:${s.rate >= 60 ? 'var(--ok)' : s.rate >= 30 ? '#F79009' : 'var(--danger)'}"></b></div><small>${s.rate}%</small></td><td class="n">${s.avgH != null ? s.avgH + ' h' : '—'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Carrier scorecard appears once requests are sent.</div>';
  $('#lanes').innerHTML = LN.length ? `<table class="rp sm"><thead><tr><th>Lane</th><th class="n">Bookings</th><th class="n">Confirmed</th><th>Top carrier</th><th>Volume</th></tr></thead><tbody>${LN.slice(0, 12).map(l => `<tr><td>${esc(l.lane)}</td><td class="n">${l.n}</td><td class="n">${l.conf}</td><td>${esc(l.top)}</td><td><div class="bar2"><b style="width:${Math.round(l.n / LN[0].n * 100)}%"></b></div></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No lanes yet.</div>';
  $('#insights').innerHTML = insights(rows, K, SC, LN).map(x => `<li>${esc(x)}</li>`).join('');
  $('#reg-ai-out').innerHTML = '';
  void maxReq;
}
function exportCSV(kind) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  if (kind === 'score') { const SC = scorecard(); const cols = ['name', 'req', 'conf', 'decl', 'rolled', 'pend', 'rate', 'avgH']; return dl(`MGL-carrier-scorecard-${today()}.csv`, [cols.join(','), ...SC.map(s => cols.map(c => q(s[c])).join(','))].join('\n'), 'text/csv'); }
  const rows = regFiltered(), cols = ['ref', 'created', 'mode', 'lane', 'shipper', 'consignee', 'nreq', 'nsent', 'status', 'carrier', 'bkg', 'etd', 'respH', 'teu', 'src', 'quoteNo'];
  dl(`MGL-booking-register-${today()}.csv`, [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n'), 'text/csv');
}
function dl(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function reportPayload() { const rows = regFiltered(), K = kpis(rows), SC = scorecard(rec => rows.some(r => r.ref === rec.ref)), LN = lanes(rows);
  return { period: { from: $('#rfrom').value || null, to: $('#rto').value || null, mode: $('#rmode').value || 'all' }, kpis: K, scorecard: SC.map(({ hrs, ...s }) => s), lanes: LN.slice(0, 20).map(({ carriers, ...l }) => l), builtInInsights: insights(rows, K, SC, LN), bookings: rows.slice(0, 300).map(r => ({ ref: r.ref, created: r.created, mode: r.mode, lane: r.lane, status: r.status, carrier: r.carrier, respH: r.respH, ageH: r.ageH, teu: r.teu })) }; }

/* ======================= carriers view ======================= */
/* ---- personal carrier list (order + hidden), saved per user on the server ---- */
const PREF_KEY = 'mgl_carrier_pref:' + (window.MGL_ME?.id || 'local');
let CPREF = LS.get(PREF_KEY, { order: [], hidden: [] });
function effOrder() { return MGL.sortedCarriers().map(c => c.id); }
function applyCarrierPref(push = true) {
  LS.set(PREF_KEY, CPREF); MGL.setCarrierPref(CPREF); loading = true; MGL.rerenderCarriers(); if (R) MGL.fill(R.form); loading = false; renderCarriersView();
  if (push && apiOn()) api('PUT', '/auth/prefs/booking_carriers', { value: CPREF }).catch(e => toast('Could not save your carrier list: ' + e.message, 'err'));
}
function moveCarrier(id, dir) {
  const md = $('#cmode').value, all = effOrder(), vis = all.filter(x => !md || CT.find(c => c.id === x)?.modes.includes(md));
  const i = vis.indexOf(id), j = i + dir; if (i < 0 || j < 0 || j >= vis.length) return;
  const a = all.indexOf(id), b = all.indexOf(vis[j]); [all[a], all[b]] = [all[b], all[a]];
  CPREF = { ...CPREF, order: all }; applyCarrierPref();
}
function renderCarriersView() {
  const md = $('#cmode').value, hid = new Set(CPREF.hidden);
  const list = MGL.sortedCarriers().filter(c => !md || c.modes.includes(md));
  const nh = list.filter(c => hid.has(c.id)).length;
  $('#c-pref-note').innerHTML = `Your personal list${md ? ' for ' + esc(MGL.MODES[md]?.label || md) : ''}: <b>${list.length - nh}</b> shown, <b>${nh}</b> hidden. Use <b>↑ ↓</b> to set the order and <b>Shown / Hidden</b> to choose which tiles appear on your Booking Request. Only you see this order; booking emails and account details below are shared company-wide.`;
  $('#cbody').innerHTML = list.map((c, k) => { const x = cfg(c.id), off = hid.has(c.id); return `<tr data-cid="${esc(c.id)}" class="${off ? 'c-off' : ''}"><td><div class="cfg-ord"><button type="button" data-act="c-up" title="Move up" aria-label="Move ${esc(c.name)} up" ${k ? '' : 'disabled'}>↑</button><button type="button" data-act="c-down" title="Move down" aria-label="Move ${esc(c.name)} down" ${k < list.length - 1 ? '' : 'disabled'}>↓</button><button type="button" class="cfg-vis${off ? ' off' : ''}" data-act="c-vis" aria-pressed="${!off}" title="${off ? 'Hidden on your booking screen — click to show' : 'Shown on your booking screen — click to hide'}">${off ? '🚫 Hidden' : '👁 Shown'}</button></div></td><td><b>${esc(c.name)}</b>${c.custom ? ' <span class="pill blue">custom</span>' : ''}<small class="hint" style="display:block">${esc(c.full)} · ${c.modes.map(m => MGL.MODES[m]?.label.split(' ')[0] || m).join(', ')}</small></td>
<td><input class="tin" data-cc="email" value="${esc(x.email)}" placeholder="bookings@carrier.com"></td><td><select class="tin" data-cc="channel">${Object.entries(CHANNELS).map(([k, v]) => `<option value="${k}" ${k === (x.channel || 'EMAIL') ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
<td><input class="tin" data-cc="account" value="${esc(x.account)}" placeholder="Customer / account code"></td><td><input class="tin" data-cc="contract" value="${esc(x.contract)}" placeholder="Contract / NAC no."></td><td><input class="tin" data-cc="portal" value="${esc(x.portal)}" placeholder="https://… portal"></td>
<td>${c.custom ? `<button class="rm" data-act="c-del" title="Remove carrier">✕</button>` : ''}</td></tr>`; }).join('');
}
function saveCarriers() { LS.set('mgl_carrier_cfg', CFG); LS.set('mgl_carriers_custom', CUSTOM); }
async function pushCarriers() {
  const items = CT.map(c => ({ id: c.id, name: c.name, full_name: c.full, modes: c.modes, custom: !!c.custom, email: cfg(c.id).email || null, channel: cfg(c.id).channel || 'EMAIL', account_code: cfg(c.id).account || null, contract_no: cfg(c.id).contract || null, portal_url: cfg(c.id).portal || null }));
  await api('PUT', '/carriers', { items });
}

/* ======================= settings view ======================= */
function renderSettings() {
  $$('[data-s]').forEach(el => { const v = el.dataset.s.split('.').reduce((a, k) => a?.[k], S); if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; });
}

/* ======================= modal ======================= */
function modal(title, body, foot = '') { $('#m-t').textContent = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot + '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); }
const closeModal = () => $('#modal').classList.remove('open');

/* ======================= events ======================= */
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.rq) { const id = el.closest('[data-cid]').dataset.cid, q = (R.req[id] = R.req[id] || {}); q[el.dataset.rq] = el.value;
    if (el.dataset.rq === 'status') { if (el.value === 'Sent' && !q.sent_at) q.sent_at = new Date().toISOString(); if (['Confirmed', 'Declined', 'Rolled'].includes(el.value) && !q.resp_at) { q.resp_at = new Date().toISOString(); q.sent_at ||= q.resp_at; } if (el.value === 'Confirmed') MGL.toast(`${cName(id)} confirmed — booking status updated`, 'ok'); renderResponses(); }
    renderSummary(); save(); }
  if (el.dataset.cc) { const id = el.closest('[data-cid]').dataset.cid; cfg(id)[el.dataset.cc] = el.value.trim(); saveCarriers(); clearTimeout(el._t); if (apiOn()) el._t = setTimeout(() => pushCarriers().catch(() => {}), 1200); }
  if (el.classList.contains('ob-email')) { const id = el.closest('[data-cid]').dataset.cid; cfg(id).email = el.value.trim(); saveCarriers(); }
  if (el.dataset.s) { const ks = el.dataset.s.split('.'); let o = S; ks.slice(0, -1).forEach(k => o = o[k] = o[k] || {}); o[ks.at(-1)] = el.type === 'checkbox' ? el.checked : el.value; saveS(); if (ks[0] === 'storage') { online = null; setStatus(); } $$('.aimode').forEach(x => x.textContent = aiOn() ? 'AI via server' : 'Built-in'); }
  if (['rq', 'rmode', 'rst', 'rfrom', 'rto'].includes(el.id)) renderRegister();
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.classList.contains('ob-ch')) { const id = el.closest('[data-cid]').dataset.cid; cfg(id).channel = el.value; saveCarriers(); openSend(); }
  if (el.id === 'cmode') renderCarriersView();
  if (el.id === 'openref' && el.value.trim()) { const v = el.value.trim().toUpperCase(); const hit = BK[v] ? v : Object.values(BK).find(r => r.ref.includes(v) || `${r.form.shipper} ${r.form.pol} ${r.form.pod}`.toUpperCase().includes(v))?.ref; if (hit) { loadRec(hit); show('booking'); } else toast('No booking matches "' + el.value + '"', 'err'); el.value = ''; }
  if (el.id === 'imp' && el.files[0]) { const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); let n = 0; for (const k in (d.bookings || {})) { BK[k] = d.bookings[k]; if (apiOn()) PENDING.add(k); n++; } if (d.carrierCfg) CFG = d.carrierCfg; if (d.custom) { CUSTOM = d.custom; MGL.setCustomCarriers(allCustom()); } saveCarriers(); persist(); flush(true); renderRegister(); toast(`Restored ${n} booking(s)`, 'ok'); } catch (x) { toast('Not a valid MGL booking backup', 'err'); } }; fr.readAsText(el.files[0]); el.value = ''; }
});
document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-nav]'); if (nav) { e.preventDefault(); show(nav.dataset.nav); return; }
  const fx = e.target.closest('[data-fix]'); if (fx) { fixGo(fx.dataset.fix); return; }
  const op = e.target.closest('[data-open]'); if (op) { loadRec(op.dataset.open); show('booking'); return; }
  const th = e.target.closest('#rtable th[data-k]'); if (th) { const k = th.dataset.k; sortD = sortK === k ? -sortD : 1; sortK = k; renderRegister(); return; }
  const snd = e.target.closest('[data-snd]'); if (snd) { await sendOne(snd.closest('[data-cid]').dataset.cid, snd.dataset.snd, snd); return; }
  if (e.target === $('#modal')) return closeModal();
  const b = e.target.closest('[data-act]'); if (!b) return;
  switch (b.dataset.act) {
    case 'close': closeModal(); break;
    case 'new': await newBooking(); break;
    case 'dup': { const f = MGL.collect(); delete f.fwd_ref; f.carriers = []; await newBooking(f); break; }
    case 'copyref': MGL.copy(R.ref); break;
    case 'send': MGL.submit(); break;
    case 'cancel-bkg': R.cancelled = !R.cancelled; save(true); renderAll(); toast(R.cancelled ? 'Booking marked cancelled' : 'Booking re-opened', 'ok'); break;
    case 'snd-bcc': { const list = (R.form.carriers || []).map(id => cfg(id).email).filter(Boolean); if (!list.length) { toast('Add at least one booking desk email', 'err'); break; } location.href = mailto(R.form.contact_email || '', R.form, '', list.join(',')); (R.form.carriers || []).forEach(id => cfg(id).email && markSent(id, 'EMAIL')); break; }
    case 'snd-allserver': { const ids = (R.form.carriers || []).filter(id => cfg(id).email); if (!ids.length) { toast('No carrier emails saved', 'err'); break; } for (const id of ids) await sendOne(id, 'server', $(`#ob [data-cid="${CSS.escape(id)}"] [data-snd]`)); break; }
    case 'snd-copy': MGL.copy(MGL.subject(R.form) + '\n\n' + MGL.buildText(R.form)); break;
    case 'snd-print': { const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to print', 'err'); break; } const lg = $('.brandlogo')?.src || ''; w.document.write(`<title>${esc(MGL.subject(R.form))}</title><style>body{font:13px/1.5 system-ui,sans-serif;margin:40px;color:#111}.lh{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #005AAA;padding-bottom:12px;margin-bottom:14px}.lh img{height:58px}h1{font-size:18px;margin:0;color:#005AAA;letter-spacing:.06em}pre{white-space:pre-wrap;font:12.5px/1.55 ui-monospace,Menlo,monospace}</style><div class="lh">${lg ? `<img src="${lg}">` : ''}<h1>BOOKING REQUEST</h1></div><div>${esc(MGL.subject(R.form))}</div><hr><pre>${esc(MGL.buildText(R.form))}</pre>`); w.document.close(); setTimeout(() => w.print(), 300); break; }
    case 'copy-json': MGL.copy($('#modal')._json || ''); break;
    case 'cf-server': { const d = $('#modal')._cf, ref = b.dataset.ref; if (d?.record) { BK[ref] = d.record; VERS[ref] = d.version; persist(); if (R.ref === ref) loadRec(ref); } closeModal(); break; }
    case 'cf-mine': { const d = $('#modal')._cf, ref = b.dataset.ref; VERS[ref] = d?.version; PENDING.add(ref); closeModal(); await flush(true); break; }
    /* AI */
    case 'ai-read': modal('✦ Read shipper booking instructions', `<p class="hint" style="margin-top:0">Paste the shipper's email, booking instruction or SI. The assistant pulls out mode, ports, equipment, reefer temp, cargo, DG, shipper / consignee, references and dates — you choose what to apply.</p><textarea class="tin" id="ai-txt" rows="10" placeholder="e.g. Please book 2x40HC from Miami to Jebel Ali, ETD Dec 12. Commodity: Auto spare parts, HS 8708.99, 18,500 kgs.\nShipper: Sunshine Exports LLC, Doral FL\nConsignee: Gulf Auto Trading LLC, Dubai\nPO#: 45021"></textarea><div id="ai-ext" style="margin-top:12px"></div>`, `<button class="btn btn-d" data-act="ai-extract">✦ Extract details</button><button class="btn btn-p" data-act="ai-apply" disabled>Apply selected</button>`); setTimeout(() => $('#ai-txt')?.focus(), 50); break;
    case 'ai-extract': { const txt = $('#ai-txt').value.trim(); if (!txt) { toast('Paste the instructions first', 'err'); break; } let F = parseBooking(txt), src = 'built-in reader';
      if (aiOn()) { try { b.disabled = true; b.textContent = 'Reading…'; const r = await aiCall('extract_booking', { text: txt, fields: Object.keys(XL), modes: Object.keys(MGL.MODES), carriers: CT.map(c => ({ id: c.id, name: c.name })) }); if (r.fields && Object.keys(r.fields).length) { F = { ...F, ...r.fields }; src = 'AI + built-in reader'; } } catch (x) { src = 'built-in reader (AI unavailable)'; } b.disabled = false; b.textContent = '✦ Extract details'; }
      showExtract(F, src); break; }
    case 'ai-apply': applyExtract(); break;
    case 'ai-carriers': show('booking'); suggestCarriers(); break;
    case 'ai-carriers-apply': { const ids = $$('[data-sug]:checked').map(x => x.dataset.sug); const d = MGL.collect(); d.carriers = [...new Set([...(d.carriers || []), ...ids])]; loading = true; MGL.fill(d); loading = false; R.form = MGL.collect(); save(true); renderAll(); toast(`${ids.length} carrier(s) selected`, 'ok'); break; }
    case 'ai-check': renderIssues(checkBooking()); break;
    case 'ai-email': { const de = draftEmail(); let txt = de.text, src = 'Built-in draft';
      modal('✦ Carrier email draft', `<label class="f"><span>Subject</span><input class="tin" id="em-s" value="${esc(de.subject)}"></label><div style="height:8px"></div><label class="f"><span>Message</span><textarea class="tin" id="em-b" rows="16">${esc(txt)}</textarea></label><p class="hint" id="em-src">${src}</p>`, `${aiOn() ? '<button class="btn btn-d" data-act="ai-polish">✦ Improve with AI</button>' : ''}<button class="btn" data-act="em-copy">Copy</button><button class="btn btn-p" data-act="send">Review &amp; send to carriers →</button>`); break; }
    case 'ai-polish': try { b.disabled = true; b.textContent = 'Writing…'; const r = await aiCall('draft_booking_email', { booking: MGL.collect(), draft: $('#em-b').value, company: S.company }); if (r.text) { $('#em-b').value = r.text; $('#em-src').textContent = 'AI-improved draft — check every detail before sending'; } } catch (x) { toast('AI: ' + x.message, 'err'); } finally { b.disabled = false; b.textContent = '✦ Improve with AI'; } break;
    case 'em-copy': MGL.copy($('#em-s').value + '\n\n' + $('#em-b').value); break;
    case 'reg-ai': { if (!aiOn()) { $('#reg-ai-out').innerHTML = `<div class="iss w"><b>i</b><div>AI-written summaries need the PostgreSQL server with an AI key (Settings). The built-in insights above work offline.</div></div>`; break; }
      $('#reg-ai-out').innerHTML = '<div class="iss i"><b>…</b><div>Analysing bookings…</div></div>';
      try { const r = await aiCall('booking_insights', reportPayload()); $('#reg-ai-out').innerHTML = `<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(r.text || '')}</div></div>`; } catch (x) { $('#reg-ai-out').innerHTML = `<div class="iss e"><b>!</b><div>${esc(x.message)}</div></div>`; } break; }
    case 'exp-csv': exportCSV(); break;
    case 'exp-score': exportCSV('score'); break;
    case 'exp-json': dl(`MGL-bookings-backup-${today()}.json`, JSON.stringify({ exported: new Date().toISOString(), bookings: BK, carrierCfg: CFG, custom: CUSTOM, settings: { ...S, storage: { ...S.storage, key: '' } } }, null, 2), 'application/json'); break;
    case 'c-add': { const name = $('#nc-name').value.trim(); if (!name) { toast('Enter the carrier name', 'err'); break; } const modes = $$('[data-ncm]:checked').map(x => x.value); if (!modes.length) { toast('Tick at least one mode', 'err'); break; }
      const id = 'x-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24); if (CT.some(c => c.id === id)) { toast('Carrier already exists', 'err'); break; }
      CUSTOM.push({ id, name, full: $('#nc-full').value.trim() || name, modes }); CFG[id] = { email: $('#nc-email').value.trim(), channel: $('#nc-ch').value };
      MGL.setCustomCarriers(allCustom()); saveCarriers(); loading = true; MGL.rerenderCarriers(); MGL.fill(R.form); loading = false; renderCarriersView(); ['nc-name', 'nc-full', 'nc-email'].forEach(i => $('#' + i).value = ''); if (apiOn()) pushCarriers().catch(() => {}); toast(`${name} added`, 'ok'); break; }
    case 'c-del': { const id = b.closest('[data-cid]').dataset.cid; CUSTOM = CUSTOM.filter(c => c.id !== id); MGL.setCustomCarriers(allCustom()); saveCarriers(); loading = true; MGL.rerenderCarriers(); MGL.fill(R.form); loading = false; renderCarriersView(); if (apiOn()) pushCarriers().catch(() => {}); break; }
    case 'c-up': case 'c-down': moveCarrier(b.closest('[data-cid]').dataset.cid, b.dataset.act === 'c-up' ? -1 : 1); break;
    case 'c-vis': { const id = b.closest('[data-cid]').dataset.cid, h = new Set(CPREF.hidden); h.has(id) ? h.delete(id) : h.add(id); CPREF = { ...CPREF, hidden: [...h] }; applyCarrierPref(); break; }
    case 'c-showall': CPREF = { ...CPREF, hidden: CPREF.hidden.filter(id => { const md = $('#cmode').value; return md && !CT.find(c => c.id === id)?.modes.includes(md); }) }; applyCarrierPref(); break;
    case 'c-hideall': { const md = $('#cmode').value, h = new Set(CPREF.hidden); CT.filter(c => !md || c.modes.includes(md)).forEach(c => h.add(c.id)); CPREF = { ...CPREF, hidden: [...h] }; applyCarrierPref(); break; }
    case 'c-reset': if (confirm('Reset your carrier list to the standard order and show every carrier?')) { CPREF = { order: [], hidden: [] }; applyCarrierPref(); } break;
    case 'c-push': try { await pushCarriers(); toast('Carrier connections saved to server', 'ok'); } catch (x) { toast('Failed: ' + x.message, 'err'); } break;
    case 'st-test': if (!apiOn()) { toast('Choose PostgreSQL server and enter the API URL first', 'err'); break; } try { const h = await api('GET', '/health'); online = true; setStatus(); toast(`Connected ✓ — ${h.jobs} job(s)${h.smtp ? ' · email server ready' : ''}`, 'ok'); } catch (x) { online = false; setStatus(); toast('Connection failed: ' + x.message, 'err'); } break;
    case 'st-sync': if (await syncFromServer()) { if (R && BK[R.ref]) loadRec(R.ref); MGL.setCustomCarriers(allCustom()); MGL.rerenderCarriers(); } break;
    case 'st-upload': { if (!apiOn()) { toast('Switch to PostgreSQL server first', 'err'); break; } Object.keys(BK).forEach(r => PENDING.add(r)); await flush(true); try { await pushCarriers(); } catch (x) {} toast(PENDING.size ? `${PENDING.size} not uploaded — server offline?` : 'Bookings and carriers uploaded', PENDING.size ? 'err' : 'ok'); break; }
    case 'ai-test': if (!aiOn()) { toast('Use the PostgreSQL server or a custom AI endpoint', 'err'); break; } try { const j = await aiCall('ping', {}); toast(j.configured === false ? 'Server reachable, AI key not set on server' : 'AI assistant connected ✓', j.configured === false ? 'err' : 'ok'); } catch (x) { toast('AI: ' + x.message, 'err'); } break;
  }
});
$('#ai-ask').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('#ai-q').value.trim(); if (!q) return;
  if (!aiOn()) { aiOut(`<div class="iss w"><b>i</b><div>Free-form questions need the PostgreSQL server with an AI key. The buttons above work offline.</div></div>`); return; }
  aiOut('<div class="iss i"><b>…</b><div>Thinking…</div></div>');
  try { const r = await aiCall('ask_booking', { question: q, booking: MGL.collect(), requests: summaryFor(R).requests, checks: checkBooking() }); aiOut(`<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(r.text || '')}</div></div>`); $('#ai-q').value = ''; } catch (x) { aiOut(`<div class="iss e"><b>!</b><div>${esc(x.message)}</div></div>`); }
});
$('#reg-ask').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('#reg-q').value.trim(); if (!q) return;
  if (!aiOn()) { $('#reg-ai-out').innerHTML = `<div class="iss w"><b>i</b><div>"Ask your data" needs the PostgreSQL server with an AI key.</div></div>`; return; }
  $('#reg-ai-out').innerHTML = '<div class="iss i"><b>…</b><div>Thinking…</div></div>';
  try { const r = await aiCall('ask_bookings', { question: q, ...reportPayload() }); $('#reg-ai-out').innerHTML = `<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(r.text || '')}</div></div>`; } catch (x) { $('#reg-ai-out').innerHTML = `<div class="iss e"><b>!</b><div>${esc(x.message)}</div></div>`; }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

/* ======================= boot ======================= */
MGL.setCompany(S.company); MGL.setCustomCarriers(allCustom()); MGL.setCarrierPref(CPREF);
MGL.init(form, { noDraft: true, onSubmit: openSend, genRef: () => { form.elements.fwd_ref.value = R.ref; MGL.fire(); }, onReset: () => { MGL.toast('Use "+ New booking" to start a new MGL Ref', ''); },
  onChange: d => { if (loading || !R) return; R.form = d; renderSummary(d); renderResponses(); save(); } });
const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) $$('.secnav a').forEach(a => a.classList.toggle('act', a.dataset.sec === x.target.id)); }), { rootMargin: '-40% 0px -55% 0px' });
$$('#bk .card').forEach(c => io.observe(c));
/* UN/LOCODE look-up on the routing fields (ports / airports / rail), not for trucking street addresses */
if (window.LocPick) { const F = $('#bk'); [['receipt', 1], ['delivery', 1], ['pol', 0], ['pod', 0], ['pre_from', 1], ['on_to', 1]].forEach(([k, inland]) => F?.elements[k] && LocPick.attach(F.elements[k], { kind: () => {
  const m = MGL.getMode(); if (m === 'TRUCK') return inland ? null : { kind: 'any', country: 'US' }; return inland ? 'any' : m === 'AIR' ? 'air' : 'port'; } })); }
(async function boot() {
  if (apiOn()) { await syncFromServer(true); try { const p = await api('GET', '/auth/prefs/booking_carriers'); if (p.value) { CPREF = { order: p.value.order || [], hidden: p.value.hidden || [] }; LS.set(PREF_KEY, CPREF); MGL.setCarrierPref(CPREF); } } catch (e) {} MGL.setCustomCarriers(allCustom()); MGL.rerenderCarriers(); }
  const hand = LS.get('mgl_draft', null);           // hand-off from the Freight Quotation module
  if (hand && hand.fwd_ref && !BK[hand.fwd_ref]) { LS.del('mgl_draft'); const qno = (hand.comments || '').match(/quotation\s+([A-Z0-9-]+-Q\d+)/i)?.[1] || ''; if (await newBooking(hand, 'quote', qno)) return finish(); }
  else if (hand && hand.fwd_ref && BK[hand.fwd_ref]) LS.del('mgl_draft');
  const want = openRef();
  if (want && BK[want]) { loadRec(want); return finish(); }
  if (want) toast(`No booking ${want} in your scope`, 'err');
  const last = LS.get('mgl_bk_last', null);
  if (last && BK[last]) loadRec(last); else { const any = Object.keys(BK).sort().pop(); if (any) loadRec(any); else await newBooking(); }
  finish();
  function finish() { if (!R) { R = newRecord('OFFLINE'); renderAll(); toast('Server unreachable and no local copy — check Settings', 'err'); } show('booking'); setStatus(); if (apiOn() && PENDING.size) flush(); window.addEventListener('online', () => flush()); }
})();
window.MGLB = { get R() { return R; }, BK: () => BK, parseBooking, checkBooking, buildDCSA, scorecard, regRows, kpis, insights, suggestCarriers, loadRec, newBooking, flush, cfg };
})();
