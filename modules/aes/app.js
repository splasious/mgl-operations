'use strict';
/* AES / ITN — Electronic Export Information for every export (15 CFR Part 30).
 * The worksheet follows ACE AESDirect: 1 Shipment · 2 Parties · 3 Commodities (+ used vehicles) · 4 Transportation (+ equipment).
 * It is prepared from Booking, Dock Receipt, B/L and CRM (server/aes.js), checked live with the same rules the server runs
 * (server/aes-rules.js → window.AESRULES), checked by a second person, then sent: keyed into ACE by staff, or through an AES
 * provider's API (API & Integrations → AES / ITN). AES's answer and the ITN come back to the filing and go onto the dock receipt and House B/L.
 * No inline event handlers anywhere (strict CSP): one delegated listener per event type. */
(() => {
const ME = window.MGL_ME || {}, R = window.AESRULES;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 5500); }
let M = null;   // the open dialog's state
function modal(title, body, foot, state) { M = state || {}; $('#m-t').textContent = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot || '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); const f = $('#m-b input:not([type=hidden]):not([type=checkbox]):not([type=radio]), #m-b select, #m-b textarea'); if (f) setTimeout(() => f.focus(), 30); }
const closeModal = () => { $('#modal').classList.remove('open'); M = null; };
async function api(method, path, body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/login.html?next=' + encodeURIComponent('/aes.html' + location.hash); throw new Error('Please sign in'); }
  if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.body = j; throw e; } return j;
}
const enc = encodeURIComponent;
const busy = async (btn, fn) => { if (btn) { btn.disabled = true; btn.dataset.old = btn.textContent; } try { return await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; } } };

/* ---------------- times: the server works in New York wall-clock time ('YYYY-MM-DDTHH:MM') ---------------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let NOW0 = null, T0 = Date.now();
const setNow = n => { if (n) { NOW0 = n; T0 = Date.now(); } };
const wallNow = () => NOW0 ? new Date(Date.parse(NOW0 + ':00Z') + (Date.now() - T0)).toISOString().slice(0, 16) : new Date().toISOString().slice(0, 16);
const P = at => Date.parse(String(at).slice(0, 16) + ':00Z');
function fmtAt(at, o = {}) {
  if (!at) return ''; const d = new Date(P(at.length === 10 ? at + 'T00:00' : at)); if (isNaN(d)) return '';
  const y = d.getUTCFullYear(), t = at.slice(11, 16);
  return `${o.wd === false ? '' : WD[d.getUTCDay()] + ' '}${d.getUTCDate()} ${MON[d.getUTCMonth()]}${y !== +wallNow().slice(0, 4) ? ' ' + y : ''}${t && t !== '00:00' && o.time !== false ? ' ' + t : ''}`;
}
const tsFmt = ts => ts ? new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' }) : '';
function left(at) {   // "in 5 h", "in 2 d 4 h", "overdue 12 d" (days only from a week on)
  if (!at) return { txt: '', cls: '' };
  const h = (P(at) - P(wallNow())) / 36e5, a = Math.abs(h), s = a < 1 ? Math.max(1, Math.round(a * 60)) + ' min' : a < 48 ? Math.round(a) + ' h' : a < 168 ? Math.floor(a / 24) + ' d ' + Math.round(a % 24) + ' h' : Math.round(a / 24) + ' d';
  return h < 0 ? { txt: 'overdue ' + s, cls: 'over', h } : { txt: 'in ' + s, cls: h <= 24 ? 'hot' : h <= 72 ? 'soon' : '', h };
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const money = v => v == null || v === '' ? '' : '$' + Math.round(+v).toLocaleString('en-US');

/* ---------------- labels ---------------- */
const MOT_SHORT = m => ({ 10: 'Vessel', 11: 'Vessel · container', 12: 'Water (border)', 20: 'Rail', 21: 'Rail · container', 30: 'Truck', 31: 'Truck · container', 32: 'Auto', 40: 'Air', 41: 'Air · container', 50: 'Mail', 60: 'Hand-carried' }[m] || (m ? 'MOT ' + m : ''));
const COUNTRY = c => c ? `${c} – ${R.COUNTRIES[c] || ''}`.replace(/ – $/, '') : '';
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
function stPill(x) {
  if (x.status === 'accepted') return ['WARNING', 'VERIFY', 'COMPLIANCE'].includes(x.response) ? pill('warn', R.RESPONSES[x.response]) : pill('ok', 'Accepted');
  const m = { draft: ['', 'Draft' + (x.errors ? ` — ${plural(x.errors, 'error')}` : '')], ready: ['blue', 'Checked — ready'], sent: ['blue', 'Waiting for AES'], rejected: ['bad', 'Rejected — fatal error'],
    amend_needed: ['warn', 'Correction due'], cancel_sent: ['blue', 'Cancellation sent'], cancelled: ['', 'Cancelled'], exempt: ['blue', 'Exempt — no EEI'] }[x.status] || ['', x.status];
  return pill(m[0], m[1]);
}
const OPEN = ['draft', 'ready', 'sent', 'rejected', 'amend_needed', 'cancel_sent'];
const openAtt = it => (it.attention || []).filter(a => !a.handled);
const envBadge = env => `<span class="envb ${env === 'production' ? 'prod' : ''}">${env === 'production' ? 'Production' : 'Test'}</span>`;

/* ======================= routing ======================= */
const VIEWS = ['register', 'attention', 'prepare', 'poa', 'settings', 'rules', 'filing'];
let view = 'register', curId = null, LIST = null, rview = 'open';
function route() {
  const h = decodeURIComponent(location.hash.slice(1) || '');
  const m = /^f=(\d{1,12})$/.exec(h);
  if (m) return show('filing', +m[1]);
  const r = /^(?:new|ref)=([A-Za-z0-9-]{4,30})$/.exec(h);
  if (r) { show('register'); return newFiling(r[1].toUpperCase()); }
  show(VIEWS.includes(h) && h !== 'filing' ? h : 'register');
}
function show(v, id) {
  if (view === 'filing' && DIRTY && (v !== 'filing' || id !== curId) && !confirm('The worksheet has unsaved changes. Leave without saving?')) { history.replaceState(null, '', '#f=' + curId); return; }
  if (view === 'filing' && (v !== 'filing' || id !== curId)) { DIRTY = false; FD = null; }
  view = v; curId = v === 'filing' ? id : null;
  $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('.nav a[data-v]').forEach(a => a.classList.toggle('act', a.dataset.v === v));
  const want = v === 'filing' ? '#f=' + id : '#' + v; if (location.hash !== want) history.replaceState(null, '', want);
  if (v === 'filing') loadFiling(id);
  else if (v === 'poa') loadPoa();
  else if (v === 'settings') loadSettings();
  else if (v !== 'rules') { if (LIST) renderList(); else loadList(); }
  window.scrollTo(0, 0);
}
const go = id => { location.hash = 'f=' + id; };

/* ======================= register / attention / to prepare ======================= */
async function loadList(quiet) {
  if (!quiet && !LIST) $('#r-out').innerHTML = '<div class="empty">Loading…</div>';
  try { LIST = await api('GET', '/aes?view=' + rview); setNow(LIST.now); }
  catch (e) { if (!quiet) for (const s of ['#r-out', '#a-out', '#p-out']) $(s).innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const open = LIST.items.filter(x => OPEN.includes(x.status));
  $('#n-reg').textContent = open.length || '';
  $('#n-att').textContent = LIST.items.filter(x => openAtt(x).length).length || '';
  $('#n-prep').textContent = LIST.to_prepare.length || '';
  renderList();
}
function renderList() { if (!LIST) return; if (view === 'register') renderReg(); else if (view === 'attention') renderAtt(); else if (view === 'prepare') renderPrep(); }
function regRows() {
  const q = ($('#r-q').value || '').trim().toLowerCase(), veh = $('#r-veh').checked;
  return LIST.items.filter(x => (!veh || x.vehicles > 0) && (!q || [x.ref, x.srn, x.itn, x.exemption, x.customer, x.usppi, x.consignee, x.vessel, x.transport_ref, x.carrier, R.COUNTRIES[x.country]].some(v => String(v || '').toLowerCase().includes(q))));
}
function renderReg() {
  const L = LIST, items = L.items, open = items.filter(x => OPEN.includes(x.status) && x.status !== 'cancel_sent');
  const due72 = open.filter(x => x.deadline_at && !['sent'].includes(x.status) && left(x.deadline_at).h <= 72), att = items.filter(x => openAtt(x).length);
  const wait = items.filter(x => ['sent', 'cancel_sent'].includes(x.status)), month = wallNow().slice(0, 7);
  const acc = items.filter(x => x.status === 'accepted' && String(x.itn_at || '').slice(0, 7) === month);
  $('#r-banner').innerHTML = (!L.agent_ready ? `<p class="note warn" style="margin-bottom:14px"><b>MGL's details as authorized agent are not complete</b> (EIN, address). ${L.boss ? 'Enter them under <a href="#settings">Settings &amp; connection</a>' : 'Ask Management to enter them under Settings &amp; connection'} — every filing needs them.</p>` : '')
    + (L.channel === 'api' && !L.api_ready ? '<p class="note warn" style="margin-bottom:14px"><b>Filings are set to go through an AES provider, but its address is missing.</b> An API administrator sets it in API &amp; Integrations → AES / ITN.</p>' : '');
  $('#r-kpis').innerHTML = [
    [due72.length, 'Due within 72 h', due72.some(x => x.vehicles) ? 'incl. used vehicles' : 'ITN deadline', due72.length > 0, 'register'],
    [att.length, 'Need attention', 'act on these first', att.some(x => openAtt(x).some(a => a.level === 'high')), 'attention'],
    [L.to_prepare.length, 'To prepare', 'exports without EEI', false, 'prepare'],
    [wait.length, 'Waiting for AES', L.channel === 'api' ? 'provider asked automatically' : 'record the ACE answer', false, 'register'],
    [acc.length, 'Accepted this month', 'ITN received', false, 'register']]
    .map(([n, t, s, hot, v]) => `<button class="kpi${hot ? ' hot' : ''}" data-go="${v}"><small>${esc(t)}</small><strong>${n}</strong><span class="sm">${esc(s)}</span></button>`).join('');
  $$('#r-seg button').forEach(b => b.classList.toggle('on', b.dataset.rv === rview));
  const rows = regRows();
  $('#r-out').innerHTML = rows.length ? `<table class="lt brd"><thead><tr><th>MGL ref</th><th>USPPI</th><th>Consignee</th><th>Transport</th><th>ITN due</th><th>Goods</th><th>Status</th><th>ITN / legend</th></tr></thead><tbody>${rows.map(x => {
    const dl = OPEN.includes(x.status) && x.deadline_at && x.status !== 'cancel_sent' ? left(x.deadline_at) : null;
    return `<tr data-id="${x.id}" tabindex="0"><td><b class="mono">${esc(x.ref)}</b><small class="sm">SRN ${esc(x.srn)}</small></td>
      <td>${esc(x.usppi || '—')}${x.customer && x.customer.toUpperCase() !== String(x.usppi || '').toUpperCase() ? `<small class="sm">${esc(x.customer)}</small>` : ''}</td>
      <td>${esc(x.consignee || '—')}<small class="sm">${esc(R.COUNTRIES[x.country] || x.country || '')}</small></td>
      <td>${esc(MOT_SHORT(x.mot))}${x.carrier ? ' · ' + esc(x.carrier) : ''}<small class="sm">${esc([x.vessel, x.depart_at ? 'departs ' + fmtAt(x.depart_at, { wd: false, time: false }) : ''].filter(Boolean).join(' · '))}</small></td>
      <td>${dl ? `<span class="due ${dl.cls}">${esc(dl.txt)}</span><small class="sm">${esc(fmtAt(x.deadline_at))}</small>` : '<small class="sm">—</small>'}</td>
      <td>${x.vehicles ? plural(x.vehicles, 'used vehicle') : plural(x.lines || 0, 'line')}<small class="sm">${money(x.value_usd)}</small></td>
      <td>${stPill(x)}${openAtt(x).length ? `<small class="sm warn-t">${esc(openAtt(x)[0].text)}</small>` : ''}</td>
      <td>${x.itn ? `<span class="mono">${esc(x.itn)}</span>` : x.exemption ? `<span class="code">${esc(x.exemption)}</span>` : '<small class="sm">—</small>'}</td></tr>`; }).join('')}</tbody></table>`
    : `<div class="empty">${LIST.items.length ? 'No filings match.' : rview === 'open' ? 'Nothing to do — no open filings. New exports appear under <a href="#prepare">To prepare</a>.' : 'No filings yet.'}</div>`;
}
function renderAtt() {
  const all = $('#a-all').checked, out = [];
  for (const x of LIST.items) for (const a of x.attention || []) if (all || !a.handled) out.push({ x, a });
  const lv = { high: 0, med: 1, low: 2 }; out.sort((p, q) => p.a.handled - q.a.handled || lv[p.a.level] - lv[q.a.level] || String(p.x.deadline_at || '9').localeCompare(String(q.x.deadline_at || '9')));
  $('#a-out').innerHTML = out.length ? out.map(({ x, a }) => `<div class="tk-att ${a.level}${a.handled ? ' done' : ''}"><div class="atti">${a.level === 'high' ? '!' : a.level === 'med' ? '▲' : 'i'}</div><div class="attb">
    <div class="atth"><b>${esc(a.text)}</b><span class="mono">${esc(x.ref)}</span><span class="sm in">SRN ${esc(x.srn)} · ${esc(x.usppi || '')}</span><span class="sp"></span>${stPill(x)}</div>
    <p>${esc(a.hint)}${a.handled ? ` <small class="hint">— handled${a.handled_by ? ' by ' + esc(a.handled_by) : ''}</small>` : ''}</p>
    <div class="hdr-acts"><a class="btn btn-s" href="#f=${x.id}">Open filing</a><button class="btn btn-s btn-g" data-act="handled" data-id="${x.id}" data-key="${esc(a.key)}" data-on="${a.handled ? '0' : '1'}">${a.handled ? 'Not handled' : 'Handled'}</button></div></div></div>`).join('')
    : '<div class="empty">Nothing needs attention.</div>';
}
function renderPrep() {
  const P_ = LIST.to_prepare;
  $('#p-out').innerHTML = P_.length ? `<table class="lt brd"><thead><tr><th>MGL ref</th><th>Customer</th><th>Route</th><th>ETD</th><th>Booking</th><th>Dock receipts / B/Ls</th><th></th></tr></thead><tbody>${P_.map(j => `<tr data-prep="${esc(j.ref)}" tabindex="0">
    <td><b class="mono">${esc(j.ref)}</b><small class="sm">${esc(j.mode || '')}</small></td><td>${esc(j.customer || j.shipper || '—')}</td>
    <td>${esc([j.pol, j.pod].filter(Boolean).join(' → ') || '—')}</td><td class="nw">${j.etd ? esc(fmtAt(j.etd, { time: false })) : '—'}</td><td>${esc(j.booking_status || '—')}</td>
    <td>${(j.drs || []).map(d => `<span class="mono">${esc(d.dr_no)}</span> <small class="sm in">${esc(d.kind)} · ${esc(d.status)}</small>`).join('<br>') || '<small class="sm">no dock receipt yet</small>'}${(j.bls || []).length ? '<br>' + j.bls.map(b => `<span class="mono">${esc(b.hbl_no || 'B/L')}</span> <small class="sm in">${esc(b.status)}</small>`).join('<br>') : ''}</td>
    <td><button class="btn btn-s btn-p" data-act="prep" data-ref="${esc(j.ref)}">Prepare filing</button></td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">Every export with a dock receipt or confirmed booking has its EEI (or exemption).</div>';
}
function csv() {
  const rows = regRows(), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['MGL ref', 'SRN', 'Status', 'AES answer', 'ITN', 'Exemption', 'USPPI', 'Customer', 'Ultimate consignee', 'Country', 'MOT', 'Carrier', 'Vessel', 'Booking / transport ref', 'Departs', 'ITN due', 'Lines', 'Used vehicles', 'Value USD', 'Sent', 'ITN received'];
  const body = rows.map(x => [x.ref, x.srn, x.status_label, x.response ? R.RESPONSES[x.response] : '', x.itn, x.exemption, x.usppi, x.customer, x.consignee, x.country, x.mot, x.carrier, x.vessel, x.transport_ref, x.depart_at, x.deadline_at, x.lines, x.vehicles, x.value_usd, x.sent_at ? tsFmt(x.sent_at) : '', x.itn_at ? tsFmt(x.itn_at) : ''].map(q).join(','));
  const blob = new Blob(['﻿' + [head.map(q).join(','), ...body].join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `AES-register-${wallNow().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ---------------- new filing: pick the job, then the dock receipt / B/L it is built from ---------------- */
function newFiling(ref) {
  modal('New EEI filing', `<p class="hint" style="margin-top:0">Enter the MGL Ref of the export. The worksheet fills itself from the booking, dock receipt, B/L and CRM — you complete and check what is missing.</p>
    <form id="nf-form" class="tbar" style="margin:0"><input class="tin" id="nf-ref" placeholder="MGL-2026-01234" value="${esc(ref || '')}" style="max-width:220px;text-align:left" aria-label="MGL Ref" autocomplete="off"><button class="btn" type="submit">Find</button></form>
    <div id="nf-out" style="margin-top:12px"></div>`, '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="nf-create" disabled>Prepare worksheet</button>', { kind: 'new' });
  if (ref) findSources();
}
async function findSources() {
  const ref = $('#nf-ref').value.trim().toUpperCase(); if (!ref) return;
  $('#nf-out').innerHTML = '<div class="empty">Looking…</div>'; $('[data-act="nf-create"]').disabled = true;
  try {
    const s = await api('GET', '/aes/sources?ref=' + enc(ref)); M.ref = s.ref;
    const one = (name, items, lab) => items.length ? `<div class="pick" role="radiogroup" aria-label="${name}">${items.map((x, i) => `<label><input type="radio" name="${name}" value="${esc(x.id)}" ${i === 0 ? 'checked' : ''}><span>${lab(x)}</span></label>`).join('')}${items.length > 1 ? `<label><input type="radio" name="${name}" value=""><span>None of these</span></label>` : ''}</div>` : '';
    $('#nf-out').innerHTML = `<div class="kv2" style="margin-bottom:10px"><span>Customer</span><b>${esc(s.customer || '—')}</b><span>Booking</span><b>${esc(s.booking?.status || 'none')}</b></div>
      ${s.filings.length ? `<p class="note warn" style="margin-bottom:10px">This job already has ${plural(s.filings.length, 'filing')}: ${s.filings.map(f => `<a href="#f=${f.id}">${esc(f.srn)}</a> (${esc(f.status)}${f.itn ? ' · ' + esc(f.itn) : ''})`).join(', ')}. A second filing is only for a separate shipment (another USPPI or consignee).</p>` : ''}
      ${s.drs.length ? `<b style="font-size:13px">Dock receipt</b>${one('nf-dr', s.drs, d => `<b class="mono">${esc(d.dr_no)}</b> <small class="sm in">${esc(d.kind)} · ${esc(d.status)} · ${plural(d.units, d.kind === 'container' ? 'container' : 'unit')}</small><small class="sm">${esc(d.exporter)}</small>`)}` : '<p class="hint">No dock receipt yet — the worksheet starts from the booking.</p>'}
      ${s.bls.length ? `<b style="font-size:13px">House B/L</b>${one('nf-bl', s.bls, b => `<b class="mono">${esc(b.hbl_no || 'B/L')}</b> <small class="sm in">${esc(b.status)}</small><small class="sm">${esc(b.shipper)}</small>`)}` : ''}`;
    $('[data-act="nf-create"]').disabled = false;
  } catch (e) { $('#nf-out').innerHTML = `<p class="bad-t">${esc(e.message)}</p>`; }
}
async function createFiling(btn) {
  const dr = $('input[name="nf-dr"]:checked')?.value || null, bl = $('input[name="nf-bl"]:checked')?.value || null;
  await busy(btn, async () => {
    try { const r = await api('POST', '/aes', { mgl_ref: M.ref, dr_id: dr, bl_id: bl }); closeModal(); toast(`Worksheet prepared — SRN ${r.srn}`, 'ok'); LIST = null; go(r.id); }
    catch (e) { toast(e.message, 'err'); }
  });
}
async function prepare(ref, btn) {
  const j = LIST?.to_prepare.find(x => x.ref === ref);
  if (j && (j.drs || []).length <= 1 && (j.bls || []).length <= 1) {
    await busy(btn, async () => { try { const r = await api('POST', '/aes', { mgl_ref: ref, dr_id: j.drs?.[0]?.id || null, bl_id: j.bls?.[0]?.id || null }); toast(`Worksheet prepared — SRN ${r.srn}`, 'ok'); LIST = null; go(r.id); } catch (e) { toast(e.message, 'err'); } });
  } else newFiling(ref);
}

/* ======================= authorizations (POA) ======================= */
async function loadPoa() {
  try {
    const d = await api('GET', '/aes/poa');
    $('#poa-out').innerHTML = `${d.missing.length ? `<section class="card"><h2>Missing — open filings without an authorization</h2><table class="lt mini"><thead><tr><th>USPPI</th><th>EIN</th><th></th></tr></thead><tbody>${d.missing.map(m => `<tr><td><b>${esc(m.name)}</b></td><td class="mono">${esc(m.id_no || '—')}</td><td class="n"><button class="btn btn-s" data-act="poa-new" data-name="${esc(m.name)}" data-ein="${esc(m.id_no || '')}">Add authorization</button></td></tr>`).join('')}</tbody></table></section>` : ''}
    <section class="card"><h2>On file</h2>${d.items.length ? `<div class="tw" style="border:0"><table class="lt"><thead><tr><th>USPPI (exporter)</th><th>EIN / DUNS</th><th>Kind</th><th>Signed</th><th>Valid until</th><th class="n">Open filings</th><th></th></tr></thead><tbody>${d.items.map(p => `<tr${p.revoked_at ? ' style="opacity:.55"' : ''}>
      <td><b>${esc(p.usppi_name)}</b>${p.note ? `<small class="sm">${esc(p.note)}</small>` : ''}</td><td class="mono">${esc(p.usppi_id || '—')}</td><td>${esc(p.kind)}</td><td class="nw">${esc(fmtAt(p.signed_on, { wd: false }))}</td>
      <td class="nw">${p.revoked_at ? pill('', 'Withdrawn ' + tsFmt(p.revoked_at)) : p.expires_on ? (p.expired ? pill('bad', 'Expired ' + fmtAt(p.expires_on, { wd: false })) : esc(fmtAt(p.expires_on, { wd: false }))) : '<small class="sm">until withdrawn</small>'}</td>
      <td class="n">${p.filings || 0}</td><td class="n">${p.revoked_at ? '' : `<button class="btn btn-s" data-act="poa-revoke" data-id="${p.id}" data-name="${esc(p.usppi_name)}">Withdraw</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint" style="margin:0">None yet. Add the authorization each regular exporter signed for MGL.</p>'}</section>`;
  } catch (e) { $('#poa-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function poaForm(name, ein) {
  modal('Add an authorization', `<div class="g g2">
    <label class="f full"><span>USPPI (exporter) name</span><input id="pa-name" value="${esc(name || '')}" maxlength="120"></label>
    <label class="f"><span>EIN / DUNS (9 digits)</span><input id="pa-id" value="${esc(ein || '')}" inputmode="numeric" maxlength="11" placeholder="12-3456789"></label>
    <label class="f"><span>Kind</span><select id="pa-kind"><option>POA</option><option>Written authorization</option></select></label>
    <label class="f"><span>Signed on</span><input id="pa-signed" type="date"></label>
    <label class="f"><span>Valid until <small class="hint">(empty = until withdrawn)</small></span><input id="pa-exp" type="date"></label>
    <label class="f full"><span>Note <small class="hint">(where the signed copy is kept)</small></span><input id="pa-note" maxlength="300"></label></div>`,
    '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="poa-save">Save</button>', { kind: 'poa' });
}
async function poaSave(btn) {
  await busy(btn, async () => {
    try { await api('POST', '/aes/poa', { usppi_name: $('#pa-name').value, usppi_id: $('#pa-id').value, kind: $('#pa-kind').value, signed_on: $('#pa-signed').value, expires_on: $('#pa-exp').value, note: $('#pa-note').value });
      closeModal(); toast('Authorization saved', 'ok'); loadPoa(); LIST = null; } catch (e) { toast(e.message, 'err'); }
  });
}

/* ======================= settings & connection ======================= */
let SET = null;
async function loadSettings() {
  try { SET = await api('GET', '/aes/settings'); } catch (e) { $('#s-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const c = SET.company, a = c.agent || {}, ro = SET.can_edit ? '' : ' disabled', inp = (id, label, v, o = '') => `<label class="f"><span>${label}</span><input id="${id}" value="${esc(v || '')}"${ro}${o}></label>`;
  const flag = (on, t) => `<li>${on ? '<span class="ok-t">✓</span>' : '<span class="sm in">—</span>'} ${esc(t)}</li>`;
  $('#s-out').innerHTML = `<div class="vh"><div><h1>Settings &amp; connection</h1><p>MGL's details as the authorized agent on every filing, and how filings reach AES.</p></div></div>
  <section class="card"><h2><span class="num">1</span>MGL as authorized agent${SET.can_edit ? '' : ' <span class="r"><small class="hint" style="align-self:center">Management can change these</small></span>'}</h2>
  <div class="g g3">${inp('st-name', 'Company name', a.name, ' maxlength="60"')}${inp('st-ein', 'EIN (9 digits)', a.id_no, ' inputmode="numeric" maxlength="11"')}${inp('st-contact', 'Contact (filer)', a.contact, ' maxlength="60"')}
    ${inp('st-phone', 'Phone', a.phone, ' maxlength="30"')}${inp('st-email', 'Email for AES answers', a.email, ' type="email" maxlength="120"')}${inp('st-a1', 'Address line 1', a.address1, ' maxlength="60"')}
    ${inp('st-a2', 'Address line 2', a.address2, ' maxlength="60"')}${inp('st-city', 'City', a.city, ' maxlength="40"')}
    <label class="f"><span>State</span><select id="st-state"${ro}><option value=""></option>${R.STATES.map(s => `<option ${s === a.state ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    ${inp('st-postal', 'ZIP code', a.postal, ' maxlength="10"')}</div>
  <h3 class="sub">Defaults</h3><div class="g g3">
    <label class="f"><span>Default state of origin</span><select id="st-so"${ro}>${R.STATES.map(s => `<option ${s === c.state_origin ? 'selected' : ''}>${s}</option>`).join('')}</select><small class="hint">Used when the dock receipt does not show where the goods start.</small></label>
    <label class="f"><span>SRN prefix</span><input id="st-px" value="${esc(c.srn_prefix)}" maxlength="5"${ro}><small class="hint">Shipment Reference Number = prefix + year + 6 digits (e.g. ${esc(c.srn_prefix)}26000123). Never reused.</small></label></div>
  ${SET.can_edit ? '<div class="actrow"><button class="btn btn-p" data-act="set-save">Save settings</button></div>' : ''}</section>
  <section class="card"><h2><span class="num">2</span>How filings reach AES</h2>
  <div class="chan"><b>${SET.channel === 'api' ? 'Through an AES filing provider (API)' : 'Keyed into ACE AESDirect by staff'}</b>${envBadge(SET.environment)}</div>
  ${SET.channel === 'api' ? `<ul class="lnks" style="margin-bottom:12px">${flag(SET.api.url_set, 'Filing API address')}${flag(SET.api.key_set, 'API key')}${flag(SET.api.status_set, 'Status address (optional — otherwise the filing address + /id)')}${flag(SET.api.callback_set, 'Signed call-backs (otherwise the provider is asked every few minutes)')}</ul>
    <div class="kv2"><span>Call-back address</span><b class="mono">${esc(SET.callback_url)} <button class="btn btn-s" data-copy="${esc(SET.callback_url)}">Copy</button></b></div>`
    : '<p class="hint" style="margin:0 0 10px">The worksheet is prepared and checked here, keyed into ACE in the same order (Copy buttons help), and AES\'s answer and ITN are recorded on the filing. Switching to an AES provider\'s API needs a provider contract — then the same filings are sent from here.</p>'}
  <p class="hint" style="margin:12px 0 0">${SET.api_admin ? 'Change the channel, environment, address and keys in <a href="/integrations.html#aes">API &amp; Integrations → AES / ITN</a>.' : 'An API administrator changes the channel, environment and keys in API &amp; Integrations → AES / ITN.'}</p></section>`;
}
async function saveSettings(btn) {
  const v = id => $('#' + id).value;
  await busy(btn, async () => {
    try { const r = await api('PUT', '/aes/settings', { agent: { name: v('st-name'), id_no: v('st-ein'), contact: v('st-contact'), phone: v('st-phone'), email: v('st-email'), address1: v('st-a1'), address2: v('st-a2'), city: v('st-city'), state: v('st-state'), postal: v('st-postal') }, state_origin: v('st-so'), srn_prefix: v('st-px') });
      toast('Settings saved', 'ok'); LIST = null; loadSettings(); return r; } catch (e) { toast(e.message, 'err'); }
  });
}

/* ======================= the worksheet ======================= */
let FD = null, W = null, DIRTY = false, LINK = {}, ISS = [], SHOW = {};   // FD = the filing as loaded, W = the worksheet being edited
const RO_ST = ['sent', 'cancel_sent', 'cancelled', 'exempt'];
const ro = () => !FD || RO_ST.includes(FD.filing.status);
const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
function setP(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }
const copyBtn = (k, label) => `<button type="button" class="cpb" data-act="copy" data-k="${esc(k)}" title="Copy for ACE" aria-label="Copy ${esc(label)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button>`;
const OPTS = {
  mot: Object.entries(R.MOT).map(([k, v]) => [k, `${k} – ${v}`]), state: R.STATES.map(s => [s, s]), country: Object.entries(R.COUNTRIES).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => [k, `${k} – ${v}`]),
  eic: Object.entries(R.EIC).map(([k, v]) => [k, `${k} – ${v}`]), idt: Object.entries(R.ID_TYPE).map(([k, v]) => [k, `${k} – ${v}`]), ctype: Object.entries(R.CONSIGNEE_TYPE).map(([k, v]) => [k, `${k} – ${v}`]),
  inbond: [['70', '70 – Not in-bond']], origin: [['D', 'D – Domestic'], ['F', 'F – Foreign']], yn: [['N', 'No'], ['Y', 'Yes']], ftype: [['standard', 'Standard export'], ['routed', 'Routed export (foreign buyer authorized MGL)']],
  vid: [['V', 'VIN'], ['P', 'Product ID']] };
/* one field, laid out like the ACE screen: label, * required / ◆ conditional, the value, copy button, help and live message */
function fld(k, label, o = {}) {
  const v = getP(W, k) ?? '', dis = ro() || o.ro ? ' disabled' : '', req = o.req === '*' ? '<b class="req" title="Required in ACE">*</b>' : o.req === 'c' ? '<i class="cond" title="Conditional in ACE">◆</i>' : '';
  let input;
  if (o.opts) input = `<select data-k="${k}" aria-label="${esc(label)}"${dis}>${o.blank === false ? '' : `<option value="">${esc(o.blank || '')}</option>`}${o.opts.map(([a, b]) => `<option value="${esc(a)}" ${String(v) === String(a) ? 'selected' : ''}>${esc(b)}</option>`).join('')}${v && !o.opts.some(([a]) => String(a) === String(v)) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : ''}</select>`;
  else input = `<input data-k="${k}" value="${esc(v)}" aria-label="${esc(label)}"${o.type ? ` type="${o.type}"` : ''}${o.num ? ' inputmode="decimal"' : ''}${o.max ? ` maxlength="${o.max}"` : ''}${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.list ? ` list="${o.list}"` : ''} autocomplete="off"${dis}>`;
  return `<div class="f af${o.cls ? ' ' + o.cls : ''}" data-fw="${k}"><span><span class="lb">${esc(label)}${req}</span>${o.src ? `<em class="src ${o.src[0]}" title="Taken from ${esc(o.src[1])}">${esc(o.src[1])}</em>` : ''}</span>
    <div class="cpw">${input}${copyBtn(k, label)}</div>${o.hint ? `<small class="hint">${o.hint}</small>` : ''}<small class="fmsg" data-m="${k}"></small></div>`;
}
const g3 = (...f) => `<div class="g g3 sg">${f.join('')}</div>`;
const tagm = m => m === 'm' ? '<span class="tagm m">Mandatory</span>' : '<span class="tagm c">Conditional</span>';
const srcOf = what => { const s = String(FD.filing.src?.[what] || ''); if (!s) return null; return [/^Dock/.test(s) ? 'dr' : /^B\/L/.test(s) ? 'bl' : /^Booking/.test(s) ? 'bk' : 'co', s.replace(/ \+ CRM$/, '') + (/\+ CRM$/.test(s) ? ' + CRM' : '')]; };

async function loadFiling(id, keepScroll) {
  const y = window.scrollY;
  if (!keepScroll) $('#f-out').innerHTML = '<div class="empty">Loading…</div>';
  try { FD = await api('GET', '/aes/' + id); setNow(FD.now); }
  catch (e) { $('#f-out').innerHTML = `<div class="empty">${esc(e.message)} — <a href="#register">back to the register</a></div>`; return; }
  W = JSON.parse(JSON.stringify(FD.filing.w)); DIRTY = false; LINK = {}; SHOW = { int: !!W.intermediate?.name };
  renderFiling(); if (keepScroll) window.scrollTo(0, y);
}
function renderFiling() {
  const f = FD.filing, L = FD.links, s = W.shipment, routed = s.filing_type === 'routed', used = W.vehicles.length > 0 || W.lines.some(l => l.used_vehicle);
  const parties = [W.usppi.name, W.consignee.name && W.consignee.name + (W.consignee.country ? ', ' + W.consignee.country : '')].filter(Boolean).join(' → ');
  const head = `<div class="vh"><div><div class="refline"><span class="refchip"><span><small>MGL ref</small><strong>${esc(f.ref)}</strong></span></span><span class="refchip"><span><small>SRN</small><strong class="mono">${esc(f.srn)}</strong></span></span>${stPill(f)}${envBadge(FD.environment)}</div>
    <h1 style="margin-top:8px">EEI worksheet</h1><p>${esc([used ? plural(W.vehicles.length, 'used vehicle') : plural(W.lines.length, 'line'), parties, [s.port_export && (R.PORTS[s.port_export] || s.port_export), s.port_unlading && (unlName(s.port_unlading) ? `${unlName(s.port_unlading)} (${s.port_unlading})` : s.port_unlading)].filter(Boolean).join(' → '), [s.carrier_scac, s.vessel, s.voyage].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}</p></div>
    <div class="hdr-acts">${ro() ? '' : '<button class="btn" data-act="prefill" title="Fill empty fields from Booking, Dock Receipt, B/L and CRM">Fill from records</button>'}<button class="btn" data-act="copyall">Copy all (ACE order)</button><button class="btn" data-act="print">Print</button>
    <a class="btn" href="https://ace.cbp.gov/" target="_blank" rel="noopener">Open ACE ↗</a>${!f.sent_at && !f.itn ? '<button class="btn btn-d" data-act="del">Delete</button>' : ''}</div></div>`;
  const att = openAtt(f), attH = att.length ? `<section class="card attl" style="margin-bottom:16px">${att.map(a => `<div class="tk-att ${a.level}"><div class="atti">${a.level === 'high' ? '!' : a.level === 'med' ? '▲' : 'i'}</div><div class="attb"><div class="atth"><b>${esc(a.text)}</b><span class="sp"></span><button class="btn btn-s btn-g" data-act="handled" data-id="${f.id}" data-key="${esc(a.key)}" data-on="1">Handled</button></div><p style="margin-bottom:0">${esc(a.hint)}</p></div></div>`).join('')}</section>` : '';
  const roNote = ro() ? `<p class="note" style="margin-bottom:14px">${f.status === 'exempt' ? `<b>No EEI — ${esc(f.exemption)}.</b> The legend is on the dock receipt and B/L. Remove the exemption to file instead.` : f.status === 'cancelled' ? '<b>Cancelled in AES.</b> Kept as it was sent, for 5 years (15 CFR 30.10).' : '<b>Sent — waiting for AES\'s answer.</b> The worksheet can be changed again once AES has answered.'}</p>` : '';
  $('#f-out').innerHTML = `${head}${attH}${roNote}${stagesH()}<div id="dl">${deadlineH()}</div>
  <div class="det"><div class="mainc">
  <nav class="acebar" aria-label="ACE steps"><a href="#" data-step="s1">Step 1: Shipment</a><a href="#" data-step="s2">Step 2: Parties</a><a href="#" data-step="s3">Step 3: Commodities</a><a href="#" data-step="s4">Step 4: Transportation</a><a href="#" data-step="s5" class="api-a">Send to AES</a></nav>
  ${step1(routed)}${step2(routed)}${step3(used)}${step4()}<div id="s5w">${step5()}</div><div id="sb"></div></div>
  <aside class="side"><section class="card" id="vd"></section><section class="card" id="checks"></section>${itnCard()}${linksCard()}${histCard()}</aside></div>
  <datalist id="dl-ports">${[...R.PORTS_MGL, ...Object.keys(R.PORTS).filter(k => !R.PORTS_MGL.includes(k)).sort()].map(k => `<option value="${k}">${esc(R.PORTS[k])}</option>`).join('')}</datalist>
  <datalist id="dl-unl">${Object.entries(FD.unlading?.known || {}).map(([k, [p, n]]) => `<option value="${esc(k)}">${esc([p, plural(n, 'accepted filing')].filter(Boolean).join(' · '))}</option>`).join('')}</datalist>
  <datalist id="dl-uom">${Object.entries(R.UOM).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</datalist>
  <datalist id="dl-lic">${Object.entries(R.LICENSE).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</datalist>`;
  runChecks();
}
function stagesH() {
  const f = FD.filing, st = f.status, sent = !!f.sent_at, checked = f.checked_hash && f.checked_hash === f.hash, onDocs = f.itn && FD.links.drs.concat(FD.links.bls).some(d => d.itn === f.itn);
  if (st === 'exempt') return `<section class="card" style="padding:0;overflow:hidden"><div class="stages" style="border:0"><div class="stg done"><i>✓</i><div><b>Prepared</b><small>worksheet</small></div></div><div class="stg done"><i>✓</i><div><b>Exempt</b><small>${esc(f.exemption)}</small></div></div><div class="stg done"><i>✓</i><div><b>On DR &amp; B/L</b><small>legend printed</small></div></div></div></section>`;
  const S = [['Prepared', f.errors ? plural(f.errors, 'error') + ' to fix' : 'worksheet', 'done'],
    ['Second check', checked || sent ? (f.checked_by ? 'by ' + f.checked_by.split('@')[0] : 'done') : 'by a colleague', checked || sent ? 'done' : 'cur'],
    [FD.channel === 'ace' ? 'Keyed into ACE' : 'Sent to AES', sent ? tsFmt(f.sent_at) : FD.channel === 'ace' ? 'AESDirect' : 'provider API', sent ? 'done' : checked ? 'cur' : ''],
    ['AES answer', st === 'rejected' ? 'fatal error' : f.response ? R.RESPONSES[f.response] : 'ITN or error', st === 'rejected' ? 'bad' : ['accepted', 'amend_needed', 'cancelled'].includes(st) ? 'done' : ['sent', 'cancel_sent'].includes(st) ? 'cur' : ''],
    ['ITN on DR & B/L', onDocs ? 'written' : 'AES citation', onDocs ? 'done' : st === 'accepted' ? 'cur' : ''],
    [st === 'cancelled' ? 'Cancelled' : 'Exported', st === 'cancelled' ? 'kept 5 years' : 'kept 5 years', st === 'cancelled' || (st === 'accepted' && f.depart_at && f.depart_at < wallNow()) ? 'done' : '']];
  return `<section class="card" style="padding:0;overflow:hidden"><div class="stages" style="border:0">${S.map(([b, s, c], i) => `<div class="stg ${c === 'cur' ? 'cur prog' : c}"><i>${c === 'done' ? '✓' : c === 'bad' ? '✕' : i + 1}</i><div><b>${esc(b)}</b><small>${esc(s)}</small></div></div>`).join('')}</div></section>`;
}
function deadlineH() {
  const f = FD.filing, d = R.deadline(R.normalize(W), { cutoff: f.cutoff_at });
  if (!d) return '<section class="card"><p class="hint" style="margin:0">Enter the departure date (Step 1) to see when the ITN is due.</p></section>';
  const lf = left(d.at), done = ['accepted', 'exempt', 'cancelled', 'amend_needed'].includes(f.status);
  return `<section class="card"><div class="fileby"><div><small>${done ? 'The ITN was due by' : 'Have the ITN by'}</small><strong>${esc(fmtAt(d.at))}</strong></div><span class="sp"></span>${done ? '' : `<span class="cd">${esc(lf.txt)}</span>`}</div>
  <div class="clocks"><div class="clk${!done && lf.h < 24 ? ' hot' : ''}"><small>${d.by_cutoff ? 'Dock receipt cut-off' : 'Legal deadline'}</small><b>${esc(fmtAt(d.at))}</b><span class="sm">${esc(d.by_cutoff ? 'earlier than the legal deadline' : d.rule)}</span></div>
  ${d.by_cutoff ? `<div class="clk"><small>Legal deadline</small><b>${esc(fmtAt(d.legal))}</b><span class="sm">${esc(d.rule)}</span></div>` : ''}
  ${d.stale_cutoff ? `<div class="clk"><small>DR cut-off (ignored)</small><b>${esc(fmtAt(d.stale_cutoff))}</b><span class="sm">over 3 weeks before departure — update the dock receipt</span></div>` : ''}
  <div class="clk"><small>Departure</small><b>${esc(fmtAt(d.depart))}</b><span class="sm">${esc([W.shipment.vessel, W.shipment.voyage].filter(Boolean).join(' ') || MOT_SHORT(W.shipment.mot))}</span></div></div></section>`;
}
function step1(routed) {
  const s = srcOf('shipment');
  return `<section class="card step" id="s1"><h2><span class="num">1</span>Step 1: Shipment <span class="r">${tagm('m')}</span></h2>${s ? `<p class="hint" style="margin:-6px 0 12px">Filled from ${esc(s[1])}.</p>` : ''}
  ${g3(fld('shipment.filing_type', 'Filing type', { opts: OPTS.ftype, blank: false, hint: 'Routed: the foreign buyer authorized MGL — the FPPI is then added in Step 2.' }),
    fld('shipment.mot', 'Mode of Transport (MOT)', { req: '*', opts: OPTS.mot, src: s }),
    fld('shipment.port_export', 'Port of Export', { req: '*', list: 'dl-ports', max: 40, ph: '5201 or Miami', hint: '<span class="pnm" data-pn="export"></span>Schedule D code (4 digits) — where the goods leave the U.S. Type the code or the city.' }),
    fld('shipment.port_unlading', 'Port of Unlading', { req: 'c', list: 'dl-unl', max: 40, ph: '5 digits or port name', hint: `<span class="pnm" data-pn="unlading"></span>Schedule K code (5 digits) of the foreign port where the goods come off the vessel — ocean exports only. Find it in <a href="${SCHED_K}" target="_blank" rel="noopener">CBP’s Schedule K list ↗</a> (search the port name).` }),
    fld('shipment.depart_date', 'Departure Date', { req: '*', type: 'date', src: s }),
    fld('shipment.depart_time', 'Departure time', { type: 'time', hint: 'Optional — makes the deadline exact.' }),
    fld('shipment.state_origin', 'Origin State', { req: '*', opts: OPTS.state, hint: 'Where the goods start the journey to the port.' }),
    fld('shipment.country_dest', 'Country of Ultimate Destination', { req: '*', opts: OPTS.country, hint: 'Where the goods will be used — not a transshipment port.' }),
    fld('shipment.inbond', 'Inbond Type', { req: '*', opts: OPTS.inbond, blank: false }),
    fld('shipment.inbond_no', 'Import Entry #', { req: 'c', max: 15 }), fld('shipment.ftz', 'Foreign Trade Zone', { req: 'c', max: 12 }),
    fld('shipment.related', 'USPPI and consignee related?', { req: '*', opts: OPTS.yn, blank: '— choose —', hint: '10% or more ownership, either way.' }))}
  <div class="g g3 sg">${fld('shipment.hazmat', 'Hazardous material?', { req: '*', opts: OPTS.yn, blank: false, hint: 'Must match the booking.' })}${fld('shipment.note', 'Note (MGL only, not sent)', { max: 500, cls: 'full' })}</div></section>`;
}
const PARTY_F = {
  usppi: [['name', 'Company Name', '*', 30], ['id_type', 'ID Number Type', '*', 0, 'idt'], ['id_no', 'ID Number (EIN)', '*', 11], ['contact', 'Contact Name', '*', 33], ['phone', 'Phone Number', '*', 20], ['email', 'Email', '', 120],
    ['address1', 'Address of Origin – Line 1', '*', 32], ['address2', 'Address – Line 2', '', 32], ['city', 'City', '*', 25], ['state', 'State', '*', 0, 'state'], ['postal', 'ZIP Code', '*', 10]],
  consignee: [['consignee_type', 'Consignee Type', '*', 0, 'ctype'], ['name', 'Company Name', '*', 30], ['contact', 'Contact Name', '', 33], ['phone', 'Phone Number', '', 20], ['address1', 'Address Line 1', '*', 32],
    ['address2', 'Address Line 2', '', 32], ['city', 'City', '*', 25], ['state', 'State / province', 'c', 25], ['postal', 'Postal Code', 'c', 10], ['country', 'Country', '*', 0, 'country']],
  intermediate: [['name', 'Company Name', '*', 30], ['contact', 'Contact Name', '', 33], ['phone', 'Phone Number', '', 20], ['address1', 'Address Line 1', '*', 32], ['address2', 'Address Line 2', '', 32],
    ['city', 'City', '*', 25], ['state', 'State / province', 'c', 25], ['postal', 'Postal Code', 'c', 10], ['country', 'Country', '*', 0, 'country']],
  fppi: [['name', 'Company Name', '*', 30], ['id_type', 'ID Number Type', '', 0, 'idt'], ['id_no', 'ID Number', '', 20], ['contact', 'Contact Name', '', 33], ['phone', 'Phone Number', '', 20], ['address1', 'Address Line 1', '*', 32],
    ['city', 'City', '*', 25], ['postal', 'Postal Code', '', 10], ['country', 'Country', '*', 0, 'country']],
  agent: [['name', 'Company Name', '*', 30], ['id_type', 'ID Number Type', '*', 0, 'idt'], ['id_no', 'ID Number (EIN)', '*', 11], ['contact', 'Contact Name', '*', 33], ['phone', 'Phone Number', '*', 20], ['address1', 'Address Line 1', '*', 32], ['city', 'City', '*', 25], ['state', 'State', '*', 0, 'state'], ['postal', 'ZIP Code', '*', 10]] };
const partyH = (role, o = {}) => g3(...PARTY_F[role].map(([k, label, req, max, opts]) => fld(`${role}.${k}`, label, { req, max: max || undefined, opts: opts ? OPTS[opts] : undefined, ro: o.ro, src: k === 'name' ? o.src : undefined })));
function step2(routed) {
  const poa = FD.filing.poa, crm = role => ro() ? '' : `<button class="btn btn-s" data-act="crm" data-role="${role}">Fill from CRM</button>`;
  return `<section class="card step" id="s2"><h2><span class="num">2</span>Step 2: Parties</h2>
  <h3 class="sub first">USPPI ${tagm('m')}<small>U.S. seller — address where the goods start the journey (no P.O. box)</small><span class="sp" style="flex:1"></span>${crm('usppi')}</h3>${partyH('usppi', { src: srcOf('usppi') })}
  ${poa === 'missing' ? `<p class="note warn" style="margin-top:12px"><b>No written authorization from this USPPI on file</b> (15 CFR 30.3(f)). <a href="#poa">Add it under Authorizations</a>.</p>` : poa === 'expired' ? '<p class="note warn" style="margin-top:12px"><b>The authorization from this USPPI has expired.</b> <a href="#poa">Authorizations</a></p>' : poa === 'ok' ? '<p class="auth">✓ <span>Written authorization from the USPPI is on file.</span></p>' : ''}
  <h3 class="sub">Ultimate Consignee ${tagm('m')}<small>Buyer abroad who receives the goods — not the bank or notify party</small><span class="sp" style="flex:1"></span>${crm('consignee')}</h3>${partyH('consignee', { src: srcOf('consignee') })}
  <h3 class="sub">Intermediate Consignee ${tagm('c')}<small>Agent abroad who delivers to the consignee</small><span class="sp" style="flex:1"></span>${SHOW.int ? (ro() ? '' : `${crm('intermediate')}<button class="btn btn-s" data-act="int-off">Remove</button>`) : ''}</h3>
  ${SHOW.int ? partyH('intermediate') : `<p class="none">Not used on this shipment.${ro() ? '' : ' <button type="button" class="lnk" data-act="int-on">Add intermediate consignee</button>'}</p>`}
  ${routed ? `<h3 class="sub">Foreign Principal Party in Interest (FPPI) ${tagm('m')}<small>Routed export: the foreign buyer who authorized MGL</small></h3>${partyH('fppi')}` : ''}
  <h3 class="sub">Authorized Agent ${tagm('c')}<small>MGL, filing for the USPPI — from <a href="#settings">Settings</a></small></h3>${partyH('agent', { ro: true })}</section>`;
}
function lineH(l, i) {
  const n = i + 1, vc = W.vehicles.filter(v => (v.line_no || 1) === n).length, rm = ro() ? '' : `<button class="x" data-act="line-del" data-i="${i}" title="Remove line ${n}" aria-label="Remove line ${n}">✕</button>`;
  return `<div class="ln" id="line${i}"><div class="lnh"><b>Line ${n}</b><span class="mono">${esc(l.description || '')}</span><span class="sp"></span><span class="pill" data-lp="${i}"></span>${rm}</div>
  ${g3(fld(`lines.${i}.eic`, 'Export Information Code', { req: '*', opts: OPTS.eic, blank: false }),
    fld(`lines.${i}.schedule_b`, 'Schedule B or HTS Number', { req: '*', max: 13, ph: '8703230190', hint: l.used_vehicle ? 'Used vehicles: AESTIR Appendix U (engine size decides the code).' : '10 digits.' }),
    fld(`lines.${i}.description`, 'Commodity Description', { req: '*', max: 45, hint: 'In English; vehicles: year, make, model.' }),
    fld(`lines.${i}.qty1`, '1st Quantity', { req: 'c', num: true }), fld(`lines.${i}.uom1`, '1st UOM', { req: 'c', list: 'dl-uom', max: 3, hint: 'Set by the Schedule B. "X" = no quantity.' }),
    fld(`lines.${i}.origin`, 'Origin of Goods', { req: '*', opts: OPTS.origin, blank: false }),
    fld(`lines.${i}.qty2`, '2nd Quantity', { req: 'c', num: true }), fld(`lines.${i}.uom2`, '2nd UOM', { req: 'c', list: 'dl-uom', max: 3 }),
    fld(`lines.${i}.weight_kg`, 'Shipping Weight (kg)', { req: 'c', num: true, hint: 'Whole kilograms — required for vessel, air, truck, rail.' }),
    fld(`lines.${i}.value_usd`, 'Value of Goods (US$)', { req: '*', num: true, hint: 'Whole dollars, value at the U.S. port (price + inland freight + insurance).' }),
    fld(`lines.${i}.license_type`, 'License Type / Exemption Code', { req: '*', list: 'dl-lic', max: 3, hint: 'C33 = NLR (no license required).' }),
    fld(`lines.${i}.eccn`, 'ECCN', { req: 'c', max: 10, hint: 'Only for licensed or 600-/9x515 items.' }))}
  <div class="g g3 sg">${fld(`lines.${i}.license_no`, 'License Number', { req: 'c', max: 20 })}</div>
  <label class="chk2"><input type="checkbox" data-k="lines.${i}.used_vehicle" ${l.used_vehicle ? 'checked' : ''}${ro() ? ' disabled' : ''}><span><b>Used self-propelled vehicles on this line</b> — VIN, title number and title state below (${plural(vc, 'vehicle')}); CBP needs them 72 hours before export.</span></label></div>`;
}
function step3(used) {
  const tot = W.lines.reduce((a, l) => a + (+l.value_usd || 0), 0), wt = W.lines.reduce((a, l) => a + (+l.weight_kg || 0), 0), s = srcOf('lines');
  const vRows = W.vehicles.map((v, i) => { const d = ro() ? ' disabled' : '';
    return `<tr class="v1"><td><select data-k="vehicles.${i}.line_no" aria-label="Line"${d}>${W.lines.map((_, j) => `<option value="${j + 1}" ${(v.line_no || 1) === j + 1 ? 'selected' : ''}>${j + 1}</option>`).join('') || '<option value="1">1</option>'}</select></td>
    <td><select data-k="vehicles.${i}.id_type" aria-label="ID type"${d}>${OPTS.vid.map(([a, b]) => `<option value="${a}" ${v.id_type === a ? 'selected' : ''}>${b}</option>`).join('')}</select></td>
    <td><input class="mono" data-k="vehicles.${i}.vin" value="${esc(v.vin)}" maxlength="25" aria-label="VIN" autocomplete="off"${d}><small class="fmsg" data-m="vehicles.${i}.vin"></small></td>
    <td><input data-k="vehicles.${i}.title_no" value="${esc(v.title_no)}" maxlength="25" aria-label="Title number"${d}><small class="fmsg" data-m="vehicles.${i}.title_no"></small></td>
    <td><select data-k="vehicles.${i}.title_state" aria-label="Title state"${d}><option value=""></option>${R.STATES.map(x => `<option ${v.title_state === x ? 'selected' : ''}>${x}</option>`).join('')}${v.title_state && !R.STATES.includes(v.title_state) ? `<option selected>${esc(v.title_state)}</option>` : ''}</select><small class="fmsg" data-m="vehicles.${i}.title_state"></small></td>
    <td rowspan="2">${ro() ? '' : `<button class="x" data-act="veh-del" data-i="${i}" aria-label="Remove vehicle ${i + 1}">✕</button>`}</td></tr>
    <tr class="v2"><td colspan="5"><div class="vown"><span class="sm">MGL only, not sent</span>
      <label>Year <input data-k="vehicles.${i}.year" value="${esc(v.year ?? '')}" inputmode="numeric" maxlength="4" aria-label="Year"${d}></label>
      <label class="mm">Make / model <input data-k="vehicles.${i}.make_model" value="${esc(v.make_model)}" maxlength="60" aria-label="Make and model"${d}></label>
      <label>Value US$ <input data-k="vehicles.${i}.value_usd" value="${esc(v.value_usd ?? '')}" inputmode="numeric" aria-label="Value US$"${d}></label></div></td></tr>`; }).join('');
  return `<section class="card step" id="s3"><h2><span class="num">3</span>Step 3: Commodities <span class="r">${tagm('m')}</span></h2>${s ? `<p class="hint" style="margin:-6px 0 12px">Filled from ${esc(s[1])}.</p>` : ''}
  ${W.lines.length ? `<div class="tw" style="margin-bottom:16px"><table class="lt mini"><thead><tr><th>Line</th><th>Schedule B</th><th>Description</th><th class="n">Qty</th><th class="n">Value US$</th><th class="n">Weight kg</th></tr></thead><tbody>
    ${W.lines.map((l, i) => `<tr><td>${i + 1}</td><td class="mono">${esc(l.schedule_b)}</td><td>${esc(l.description)}</td><td class="n">${esc(l.qty1 ?? '')} ${esc(l.uom1 || '')}</td><td class="n">${money(l.value_usd).slice(1)}</td><td class="n">${l.weight_kg != null && l.weight_kg !== '' ? Math.round(+l.weight_kg).toLocaleString('en-US') : ''}</td></tr>`).join('')}
    <tr class="tot"><td colspan="4"><b>Line summary</b> — ${plural(W.lines.length, 'line')}</td><td class="n"><b>${tot ? tot.toLocaleString('en-US') : ''}</b></td><td class="n"><b>${wt ? Math.round(wt).toLocaleString('en-US') : ''}</b></td></tr></tbody></table></div>` : ''}
  ${W.lines.map(lineH).join('') || '<p class="none" style="margin-bottom:12px">No commodity lines yet.</p>'}
  ${ro() ? '' : '<button type="button" class="btn" data-act="line-add">＋ Add line</button>'}
  ${used || W.vehicles.length ? `<div class="uv" style="margin-top:16px"><div class="uvh"><b>Used Vehicles</b><small>Per vehicle: VIN (17 characters, check digit), title number and title state go to AES. Year, make / model and value are MGL's own notes — the value splits the line value and is not sent.</small></div>
    <div class="tw" style="border:0"><table class="lt mini vtab vt2"><thead><tr><th style="width:64px">Line</th><th style="width:118px">ID type</th><th>VIN / Product ID</th><th style="width:26%">Title number</th><th style="width:84px">Title state</th><th style="width:36px"></th></tr></thead><tbody>${vRows}</tbody></table></div>
    ${ro() ? '' : '<button type="button" class="btn btn-s" data-act="veh-add" style="margin-top:8px">＋ Add vehicle</button>'}</div>` : ''}</section>`;
}
function step4() {
  const s = srcOf('equipment'), d = ro() ? ' disabled' : '';
  return `<section class="card step" id="s4"><h2><span class="num">4</span>Step 4: Transportation <span class="r">${tagm('c')}<small class="hint" style="align-self:center">needed for vessel, air, rail and truck</small></span></h2>
  ${g3(fld('shipment.carrier_scac', 'Carrier SCAC / IATA', { req: 'c', max: 4, src: srcOf('shipment'), hint: 'SCAC for vessel, rail, truck; IATA code for air.' }),
    fld('shipment.vessel', 'Conveyance Name', { req: 'c', max: 23, hint: 'Vessel name — never "UNKNOWN".' }),
    fld('shipment.transport_ref', 'Transportation Reference Number', { req: 'c', max: 30, hint: 'Booking number — required for vessel.' }))}
  <div class="g g3 sg">${fld('shipment.voyage', 'Voyage (MGL only)', { max: 20 })}</div>
  <h3 class="sub">Equipment <small>${s ? 'from ' + esc(s[1]) + ' · ' : ''}container number with check digit, and seal</small></h3>
  <div class="tw" style="border:0"><table class="lt mini vtab" style="min-width:0"><thead><tr><th style="width:40px">#</th><th>Equipment Number</th><th>Seal Number</th><th style="width:36px"></th></tr></thead><tbody>
  ${W.equipment.map((e, i) => `<tr><td>${i + 1}</td><td><div class="cpw"><input class="mono" data-k="equipment.${i}.equip_no" value="${esc(e.equip_no)}" maxlength="20" aria-label="Equipment number ${i + 1}" autocomplete="off"${d}>${copyBtn(`equipment.${i}.equip_no`, 'Equipment number')}</div><small class="fmsg" data-m="equipment.${i}.equip_no"></small></td>
    <td><div class="cpw"><input class="mono" data-k="equipment.${i}.seal_no" value="${esc(e.seal_no)}" maxlength="20" aria-label="Seal number ${i + 1}" autocomplete="off"${d}>${copyBtn(`equipment.${i}.seal_no`, 'Seal number')}</div><small class="fmsg" data-m="equipment.${i}.seal_no"></small></td>
    <td>${ro() ? '' : `<button class="x" data-act="eq-del" data-i="${i}" aria-label="Remove equipment ${i + 1}">✕</button>`}</td></tr>`).join('') || '<tr><td colspan="4"><small class="sm">No equipment — RoRo / break-bulk, or not known yet.</small></td></tr>'}</tbody></table></div>
  ${ro() ? '' : '<button type="button" class="btn btn-s" data-act="eq-add" style="margin-top:8px">＋ Add container</button>'}</section>`;
}
/* Step 5: who checked it, and the send / answer / correction / cancel buttons for this status */
function step5() {
  const f = FD.filing, st = f.status, ace = FD.channel === 'ace', errs = ISS.filter(x => x.lv === 'e').length, checked = f.checked_hash && f.checked_hash === f.hash;
  const mine = f.updated_by === FD.me, ex = R.exemptions(R.normalize(W)), dirtyNote = DIRTY ? '<p class="hint bad-h" style="margin:8px 0 0">Save the worksheet first.</p>' : '';
  const dis = DIRTY || errs ? ' disabled' : '';
  let body = '';
  const chkLine = checked ? `<p class="auth">✓ <span><b>Second check</b> by ${esc(f.checked_by)} · ${esc(tsFmt(f.checked_at))}</span></p>`
    : ['draft', 'ready', 'rejected', 'accepted', 'amend_needed'].includes(st) ? `<p class="none" style="margin:0 0 6px">${f.checked_by && !checked ? 'Changed since the last second check — ' : ''}Not checked by a second person yet.${mine ? ' You changed it last, so a colleague does the check.' : ''}</p>
      <div class="actrow" style="margin-top:4px"><button class="btn" data-act="check"${dis || ''}>Do the second check</button></div>` : '';
  if (['draft', 'ready', 'rejected'].includes(st)) {
    body = `${chkLine}<div class="actrow"><button class="btn btn-p" data-act="send" data-action="add"${dis}>${ace ? 'Keyed into ACE — record it' : 'Send the filing to AES'}</button>
      ${!errs && !DIRTY && ex.allowed.length ? ex.allowed.map(x => `<button class="btn" data-act="exempt" data-legend="${esc(x.legend)}" title="${esc(x.text)}">No EEI — ${esc(x.legend)}</button>`).join('') : ''}</div>
      ${errs ? `<p class="hint bad-h" style="margin:8px 0 0">${plural(errs, 'error')} to fix first (see Checks).</p>` : dirtyNote}${st === 'rejected' ? `<p class="note warn" style="margin-top:10px"><b>AES rejected the last transmission:</b> ${esc(f.response_msg || 'fatal error')}. Fix it and send again (same SRN).</p>` : ''}`;
  } else if (['accepted', 'amend_needed'].includes(st)) {
    body = `${chkLine}<div class="actrow"><button class="btn ${st === 'amend_needed' ? 'btn-p' : ''}" data-act="send" data-action="replace"${dis}>Send the correction</button><button class="btn btn-d" data-act="send" data-action="cancel"${DIRTY ? ' disabled' : ''}>Cancel the EEI…</button></div>
      ${st === 'amend_needed' ? '<p class="note warn" style="margin-top:10px">Changed after AES accepted it — send the correction as soon as known (15 CFR 30.9). The ITN stays the same.</p>' : '<p class="hint" style="margin:8px 0 0">Correct it "as soon as known" when the vessel, date, value, weight or parties change; cancel it if the goods will not be exported (15 CFR 30.9).</p>'}${dirtyNote}`;
  } else if (['sent', 'cancel_sent'].includes(st)) {
    body = `<p style="margin:0 0 8px">${st === 'cancel_sent' ? 'Cancellation' : 'Filing'} ${ace ? 'keyed into ACE' : 'sent to the AES provider'} ${esc(tsFmt(f.sent_at))} — waiting for AES's answer.</p>
      <div class="actrow">${ace ? '<button class="btn btn-p" data-act="answer">Record AES\'s answer</button>' : '<button class="btn" data-act="poll">Ask the provider now</button><button class="btn" data-act="answer" title="When the answer came another way (email, provider portal)">Record an answer by hand</button>'}</div>`;
  } else if (st === 'exempt') body = `<p style="margin:0 0 8px">No EEI: <span class="code">${esc(f.exemption)}</span> — printed on the dock receipt and B/L instead of an ITN.</p><div class="actrow"><button class="btn" data-act="unexempt">Remove the exemption — file EEI</button></div>`;
  else if (st === 'cancelled') body = `<p style="margin:0">Cancelled${f.cancel_reason ? ': ' + esc(f.cancel_reason) : ''}. The ITN was taken off the dock receipt and B/L.</p>`;
  return `<section class="card step" id="s5"><h2><span class="num">5</span>Send to AES <span class="r"><span class="tagm api">${ace ? 'ACE AESDirect' : 'Provider API'}</span></span></h2>
  <div class="chan">${ace ? 'Filings are <b>keyed into ACE AESDirect</b> by staff, then recorded here.' : 'Filings go <b>through the AES provider\'s API</b>; the answer comes back by itself.'} ${envBadge(FD.environment)}${!FD.api_ready ? ' <span class="pill bad">Provider address missing</span>' : ''}</div>${body}</section>`;
}
function itnCard() {
  const f = FD.filing, w = FD.writes_to || {}, r = FD.responses[0];
  return `<section class="card"><h2>ITN &amp; AES answer</h2>
  <div class="cite ${f.itn ? 'ok' : f.status === 'rejected' ? 'bad' : ''}">${f.itn ? 'AES ' + esc(f.itn) : f.exemption ? esc(f.exemption) : f.status === 'rejected' ? 'Rejected — no ITN' : 'AES X______________'}</div>
  ${r ? `<p class="hint" style="margin:8px 0 0"><b>${esc(R.RESPONSES[r.kind] || r.kind)}</b>${r.code ? ' · ' + esc(r.code) : ''} · ${esc(tsFmt(r.received_at))} · via ${esc({ api: 'provider', poll: 'provider (asked)', callback: 'provider call-back', ace: 'ACE (recorded)' }[r.via] || r.via)}${r.message ? `<br>${esc(r.message)}` : ''}</p>` : ''}
  <p class="hint" style="margin:10px 0 4px">${f.itn ? 'Written to' : 'The ITN goes onto'}:</p><ul class="lnks">${(w.drs || []).map(id => { const d = FD.links.drs.find(x => String(x.id) === String(id)); return d ? `<li><a href="/doc-receipt.html#find=${enc(f.ref)}">Dock receipt ${esc(d.dr_no)}</a>${d.itn ? ` <span class="mono sm in">${esc(d.itn)}</span>` : ''}</li>` : ''; }).join('')}
  ${(w.bls || []).map(id => { const b = FD.links.bls.find(x => String(x.id) === String(id)); return b ? `<li><a href="/documentation.html#find=${enc(f.ref)}">House B/L ${esc(b.hbl_no || '')}</a>${b.itn || b.aes_exemption ? ` <span class="mono sm in">${esc(b.itn || b.aes_exemption)}</span>` : ''}</li>` : ''; }).join('')}
  ${!(w.drs || []).length && !(w.bls || []).length ? '<li><small class="sm">No dock receipt or B/L linked — choose them under "Linked records".</small></li>' : ''}</ul>
  ${(f.itn && ['accepted', 'amend_needed'].includes(f.status)) || f.status === 'exempt' ? '<div class="actrow"><button class="btn btn-s" data-act="writeback">Write it again</button></div>' : ''}</section>`;
}
function linksCard() {
  const f = FD.filing, L = FD.links, d = ro() ? ' disabled' : '';
  const cur = k => k in LINK ? LINK[k] : f[k];
  return `<section class="card"><h2>Linked records</h2><div class="g" style="gap:10px">
  <label class="f"><span>Dock receipt (gets the ITN)</span><select data-link="dr_id"${d}><option value="">— none —</option>${L.drs.map(x => `<option value="${esc(x.id)}" ${String(cur('dr_id')) === String(x.id) ? 'selected' : ''}>${esc(x.dr_no)} · ${esc(x.kind)} · ${esc(x.status)}</option>`).join('')}</select></label>
  <label class="f"><span>House B/L (gets the ITN)</span><select data-link="bl_id"${d}><option value="">— none —</option>${L.bls.map(x => `<option value="${esc(x.id)}" ${String(cur('bl_id')) === String(x.id) ? 'selected' : ''}>${esc(x.hbl_no || 'B/L')} · ${esc(x.status)}</option>`).join('')}</select></label></div>
  <ul class="lnks" style="margin-top:10px"><li>Booking: <b>${esc(L.booking?.status || 'none')}</b></li>${L.tracking ? `<li><a href="/tracking.html#ship=${enc(f.ref)}">Shipment Tracking</a> <small class="sm in">${esc(L.tracking.status)}</small></li>` : ''}
  ${L.other_filings.map(o => `<li>Other filing <a href="#f=${o.id}">${esc(o.srn)}</a> <small class="sm in">${esc(o.status)}${o.itn ? ' · ' + esc(o.itn) : ''}</small></li>`).join('')}</ul></section>`;
}
function histCard() {
  const T = FD.transmissions, A = FD.responses;
  return `${T.length ? `<section class="card"><h2>Transmissions</h2><div class="tw" style="border:0"><table class="lt mini txl" style="min-width:0"><thead><tr><th>Sent</th><th>What</th><th>Result</th></tr></thead><tbody>${T.map(t => `<tr><td class="nw">${esc(tsFmt(t.sent_at))}<small class="sm">${esc(String(t.sent_by || '').split('@')[0])}</small></td>
    <td>${esc({ add: 'Filing', replace: 'Correction', cancel: 'Cancellation' }[t.action])}<small class="sm">${t.channel === 'ace' ? 'ACE' : 'API'} · ${esc(t.environment)}${t.second_check ? ' · checked' : ' · no 2nd check'}</small></td>
    <td>${esc({ recorded: 'Recorded', sent: 'Delivered', failed: 'Not delivered', pending: 'Sending…' }[t.outcome] || t.outcome)}${t.http_status ? ` <small class="sm in">HTTP ${t.http_status}</small>` : ''}${t.message ? `<small class="sm">${esc(t.message)}</small>` : ''}
    <button type="button" class="lnk" data-act="txview" data-id="${t.id}" style="font-size:12px">what was sent</button></td></tr>`).join('')}</tbody></table></div></section>` : ''}
  <section class="card"><h2>History</h2><ol class="tl">${FD.events.map((e, i) => `<li class="${i === 0 ? 'n' : 'd'}"><span class="tld"></span><div class="tlb"><div class="tlh"><b>${esc(e.kind === 'writeback' ? 'Written to records' : e.kind.charAt(0).toUpperCase() + e.kind.slice(1).replace(/_/g, ' '))}</b><span class="sm in">${esc(tsFmt(e.at))}</span></div><div class="tlw">${esc(e.text)}${e.actor ? ` <small class="hint">— ${esc(String(e.actor).split('@')[0])}</small>` : ''}</div></div></li>`).join('')}
  <li class="o"><span class="tld"></span><div class="tlb"><div class="tlh"><b>Kept until</b><span class="sm in">${esc(String(+wallNow().slice(0, 4) + 5))}</span></div><div class="tlw">5 years from export (15 CFR 30.10).</div></div></li></ol>${A.length > 1 ? `<details class="passed"><summary>All AES answers (${A.length})</summary><ul class="cl">${A.map(a => `<li class="${a.kind === 'FATAL' ? 'e' : ['WARNING', 'VERIFY', 'COMPLIANCE'].includes(a.kind) ? 'w' : 'p'}"><i>${a.kind === 'FATAL' ? '✕' : '✓'}</i><span><b>${esc(R.RESPONSES[a.kind] || a.kind)}</b>${a.itn ? ' · ' + esc(a.itn) : ''}${a.code ? ' · ' + esc(a.code) : ''}<span class="ref">${esc(tsFmt(a.received_at))} · ${esc(a.for_action || '')} · ${esc(a.via)}</span>${a.message ? esc(a.message) : ''}</span></li>`).join('')}</ul></details>` : ''}</section>`;
}

/* ---------------- live checks (the server runs the same rules on save and before sending) ---------------- */
const keepIdx = (col, arr) => arr.map((x, i) => R.normalize({ [col]: [x] })[col].length ? i : -1).filter(i => i >= 0);
let ckT = null; const scheduleCheck = () => { clearTimeout(ckT); ckT = setTimeout(runChecks, 220); };
function runChecks() {
  if (!FD || view !== 'filing') return;
  const f = FD.filing, nw = R.normalize(W), map = { lines: keepIdx('lines', W.lines), vehicles: keepIdx('vehicles', W.vehicles), equipment: keepIdx('equipment', W.equipment) };
  ISS = R.check(nw, { srn: f.srn, now: wallNow(), cutoff: f.cutoff_at, sent: !!f.sent_at }).map(x => {
    const m = /^(lines|vehicles|equipment)\.(\d+)(\..*)?$/.exec(x.f || ''); return m ? { ...x, f: `${m[1]}.${map[m[1]][+m[2]] ?? m[2]}${m[3] || ''}` } : x; });
  /* marks on the fields */
  $$('#f-out .af.invalid, #f-out .af.warnf').forEach(el => el.classList.remove('invalid', 'warnf'));
  $$('#f-out .vtab input.bad, #f-out .vtab input.wrn').forEach(el => el.classList.remove('bad', 'wrn'));
  $$('#f-out [data-m]').forEach(el => { el.textContent = ''; el.className = 'fmsg'; });
  const byF = {}; for (const x of ISS) if (x.f && x.lv !== 'i') (byF[x.f] = byF[x.f] || []).push(x);
  for (const [k, xs] of Object.entries(byF)) {
    const e = xs.some(x => x.lv === 'e'), fw = $(`#f-out [data-fw="${CSS.escape(k)}"]`), inp = $(`#f-out .vtab [data-k="${CSS.escape(k)}"]`), m = $(`#f-out [data-m="${CSS.escape(k)}"]`);
    if (fw) fw.classList.add(e ? 'invalid' : 'warnf'); if (inp) inp.classList.add(e ? 'bad' : 'wrn');
    if (m) { m.textContent = xs.map(x => x.msg.replace(/^(Line|Vehicle|Container) \d+: /, '')).join(' · '); m.className = 'fmsg' + (e ? '' : ' w'); }
  }
  $$('#f-out [data-lp]').forEach(el => { const i = el.dataset.lp, n = ISS.filter(x => x.lv === 'e' && (x.f || '').startsWith(`lines.${i}.`)).length; el.className = 'pill ' + (n ? 'bad' : 'ok'); el.textContent = n ? plural(n, 'error') : 'Complete'; });
  /* side: checks + verdict; deadline; step 5 buttons; save bar */
  const E = ISS.filter(x => x.lv === 'e'), Wn = ISS.filter(x => x.lv === 'w'), In = ISS.filter(x => x.lv === 'i');
  const li = x => `<li class="${x.lv === 'e' ? 'e' : x.lv === 'w' ? 'w' : 'n'}"><i>${x.lv === 'e' ? '✕' : x.lv === 'w' ? '!' : 'i'}</i><span>${esc(x.msg)}<span class="ref">Step ${x.step}${x.f ? ` · <button type="button" class="lnk" data-act="goto" data-k="${esc(x.f)}">show</button>` : ''}</span></span></li>`;
  $('#checks').innerHTML = `<h2>Checks before AES<span class="r">${E.length ? pill('bad', plural(E.length, 'error')) : pill('ok', 'No errors')}${Wn.length ? ' ' + pill('warn', plural(Wn.length, 'warning')) : ''}</span></h2>
    <p class="hint" style="margin:-8px 0 10px">Run on every change — the usual AES fatal errors, deadlines and MGL's own rules.</p>
    ${E.length + Wn.length ? `<ul class="cl">${[...E, ...Wn].map(li).join('')}</ul>` : '<p class="none">Everything AES checks is filled in.</p>'}${In.length ? `<details class="passed"><summary>${plural(In.length, 'note')}</summary><ul class="cl">${In.map(li).join('')}</ul></details>` : ''}`;
  const ex = R.exemptions(nw), used = nw.vehicles.length || nw.lines.some(l => l.used_vehicle);
  $('#vd').innerHTML = `<h2>Is EEI needed?</h2>${ex.blockers.length || !ex.allowed.length ? `<div class="verdict yes"><b>Yes — file EEI</b><span>${esc(ex.blockers.length ? ex.blockers.join('; ') : ex.over.length ? 'Schedule B ' + ex.over.map(o => `${o.schedule_b} is ${money(o.value)}`).join(', ') + ' (over $2,500)' : nw.lines.length ? 'no exemption applies' : 'add the commodity lines to decide')}</span></div>`
    : `<div class="verdict no"><b>May be exempt</b><span>${ex.allowed.map(x => esc(x.text)).join(' · ')}</span></div><p class="hint" style="margin:0">Mark it exempt in Step 5, or file anyway.</p>`}
    ${used ? '<p class="hint" style="margin:8px 0 0">Used vehicles: always filed, at least 72 hours before export, with the titles to CBP (19 CFR 192.2).</p>' : ''}`;
  $('#dl').innerHTML = deadlineH(); $('#s5w').innerHTML = step5();
  paintPorts();
  $('#sb').innerHTML = DIRTY ? `<div class="savebar"><span class="dirty-dot"></span><span>Unsaved changes${E.length ? ` · ${plural(E.length, 'error')}` : ''}</span><span class="sp"></span><button class="btn" data-act="discard">Discard</button><button class="btn btn-p" data-act="save">Save</button></div>` : '';
}

/* ---------------- ports: the name under the code; for the port of unlading, the codes AES accepted from MGL before ---------------- */
const SCHED_K = 'https://www.cbp.gov/sites/default/files/2024-08/ACE%20Appendix%20F%20Schedule%20K_21_8_2024_v1_508_0.pdf';
const unlName = c => (FD?.unlading?.known?.[c] || [])[0] || '';
const nameKey = v => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/* a typed port name → the Schedule K codes AES already accepted from MGL for a port of that name */
function unlByName(q) {
  const k = nameKey(q); if (k.length < 3) return [];
  return Object.entries(FD?.unlading?.known || {}).filter(([, [n]]) => (' ' + nameKey(n)).includes(' ' + k)).sort((a, b) => b[1][1] - a[1][1]).map(([c]) => c);
}
function paintPorts() {
  const s = W.shipment, pe = String(s.port_export || '').trim(), pu = String(s.port_unlading || '').trim(), U = FD.unlading || {}, ed = !ro();
  const ex = $('#f-out [data-pn="export"]'); if (ex) ex.innerHTML = R.PORTS[pe] ? `<b class="okn">${esc(R.PORTS[pe])}</b>` : '';
  const un = $('#f-out [data-pn="unlading"]'); if (!un) return;
  if (R.AIR.includes(s.mot) || (s.mot && !R.VESSEL.includes(s.mot))) { un.innerHTML = `<b>Not needed for ${R.AIR.includes(s.mot) ? 'air' : 'this mode'}</b> <span class="in">— only exports by sea report it (15 CFR 30.6(b)(4)); leave it empty.</span> `; return; }
  if (pu && !/^\d+$/.test(pu)) { const hits = unlByName(pu); un.innerHTML = hits.length > 1 ? `<span class="pns">MGL has ${hits.length} codes for “${esc(pu)}”: ${hits.slice(0, 5).map(c => `${ed ? `<button type="button" class="lnk mono" data-act="use-unl" data-code="${esc(c)}">${esc(c)}</button>` : esc(c)} ${esc(unlName(c))}`).join(' · ')}</span> `
    : `<b>No Schedule K code known for “${esc(pu)}” yet</b> <span class="in">— MGL has not filed to this port before. Look it up in CBP’s Schedule K list (link below) and type the 5 digits; after AES accepts it, the name works here.</span> `; return; }
  const k = U.known?.[pu], use = x => ed && x.code !== pu ? `<button type="button" class="lnk mono" data-act="use-unl" data-code="${esc(x.code)}" title="Use this code">${esc(x.code)}</button>` : `<b class="mono">${esc(x.code)}</b>`;
  const sugg = (xs, why) => xs.length ? `<span class="pns">${why}: ${xs.map(x => `${use(x)} ${esc(x.pod || '')} <span class="in">(${plural(x.n, 'accepted filing')})</span>`).join(' · ')}</span>` : '';
  un.innerHTML = [
    /^\d{5}$/.test(pu) ? (k ? `<b class="okn">${esc(k[0] || 'Known code')}</b> <span class="in">— AES accepted it on ${plural(k[1], 'MGL filing')}</span>` : '<b>New code for MGL</b> <span class="in">— check it in Schedule K before sending</span>') : '',
    U.pod ? `<span class="pns">Foreign port on the records: <b>${esc(U.pod)}</b>${U.pod_code ? ` <span class="mono in">${esc(U.pod_code)}</span>` : ''}</span>` : '',
    (U.same || []).some(x => x.code === pu) ? '' : sugg(U.same || [], 'Used before for this port'),
    (U.country || []).some(x => x.code === pu) || (U.same || []).length ? '' : sugg(U.country || [], 'Other ports MGL used in ' + esc(R.COUNTRIES[s.country_dest] || 'this country'))
  ].filter(Boolean).map(x => x + ' ').join('');
}

/* ---------------- editing ---------------- */
function onField(el) {
  const k = el.dataset.k; let v = el.type === 'checkbox' ? el.checked : el.value;
  if (/\.(line_no)$/.test(k)) v = +v || 1;
  setP(W, k, v); DIRTY = true;
  if (/^shipment\.filing_type$|\.used_vehicle$/.test(k)) return rerender();
  scheduleCheck();
}
function rerender() { const y = window.scrollY, a = document.activeElement?.dataset?.k; renderFiling(); window.scrollTo(0, y); if (a) $(`#f-out [data-k="${CSS.escape(a)}"]`)?.focus(); }
const blankLine = () => ({ eic: 'OS', schedule_b: '', description: '', qty1: '', uom1: '', qty2: '', uom2: '', weight_kg: '', value_usd: '', origin: 'D', license_type: 'C33', license_no: '', eccn: '', used_vehicle: false });
function structural(act, i) {
  if (act === 'line-add') W.lines.push(blankLine());
  else if (act === 'line-del') { if (!confirm(`Remove line ${i + 1}?`)) return; W.lines.splice(i, 1); W.vehicles.forEach(v => { if ((v.line_no || 1) > i + 1) v.line_no--; }); }
  else if (act === 'veh-add') { W.vehicles.push({ line_no: Math.max(1, W.lines.findIndex(l => l.used_vehicle) + 1), id_type: 'V', vin: '', year: '', make_model: '', title_no: '', title_state: '', value_usd: '' }); if (!W.lines.length) W.lines.push({ ...blankLine(), used_vehicle: true, uom1: 'NO' }); }
  else if (act === 'veh-del') W.vehicles.splice(i, 1);
  else if (act === 'eq-add') W.equipment.push({ equip_no: '', seal_no: '' });
  else if (act === 'eq-del') W.equipment.splice(i, 1);
  else if (act === 'int-on') SHOW.int = true;
  else if (act === 'int-off') { SHOW.int = false; for (const k of R.PARTY_KEYS) W.intermediate[k] = ''; }
  DIRTY = true; rerender();
}
async function save(btn) {
  const f = FD.filing;
  await busy(btn, async () => {
    try {
      const r = await api('PUT', '/aes/' + f.id, { w: W, version: f.version, note: W.shipment.note, ...LINK });
      DIRTY = false; LINK = {}; toast(r.status !== f.status ? `Saved — now ${({ draft: 'a draft (needs the second check again)', amend_needed: 'a correction is due', accepted: 'accepted (back to what AES has)' })[r.status] || r.status}` : 'Saved', 'ok');
      LIST = null; await loadFiling(f.id, true);
    } catch (e) {
      if (e.body?.conflict) { if (confirm(e.message + '\n\nReload now? Your unsaved changes will be lost.')) { DIRTY = false; loadFiling(f.id); } }
      else toast(e.message, 'err');
    }
  });
}
async function prefill(btn) {
  await busy(btn, async () => {
    try {
      const p = await api('GET', `/aes/${FD.filing.id}/prefill`), nw = p.w; let n = 0;
      const fillObj = (dst, src) => { for (const [k, v] of Object.entries(src || {})) if ((dst[k] === '' || dst[k] == null) && v !== '' && v != null && typeof v !== 'object') { dst[k] = v; n++; } };
      fillObj(W.shipment, nw.shipment); for (const r of ['usppi', 'consignee', 'intermediate', 'fppi']) fillObj(W[r], nw[r]);
      for (const c of ['lines', 'vehicles', 'equipment']) {
        if (!W[c].length && nw[c].length) { W[c] = nw[c]; n += nw[c].length; }
        else if (c === 'vehicles') { const have = new Set(W.vehicles.map(v => v.vin)); for (const v of nw.vehicles) if (v.vin && !have.has(v.vin)) { W.vehicles.push(v); n++; } }
        else if (c === 'equipment') { const have = new Set(W.equipment.map(e => e.equip_no)); for (const e of nw.equipment) if (e.equip_no && !have.has(e.equip_no)) { W.equipment.push(e); n++; } }
        else nw.lines.forEach((l, i) => { if (W.lines[i]) fillObj(W.lines[i], l); });
      }
      if (!n) return toast('Nothing new — every field the records have is already filled');
      DIRTY = true; SHOW.int = SHOW.int || !!W.intermediate.name; rerender(); toast(`${plural(n, 'value')} filled from the records — check them and Save`, 'ok');
    } catch (e) { toast(e.message, 'err'); }
  });
}
/* the value as ACE expects it (codes, not labels) */
function aceVal(k) { const v = getP(W, k); if (v == null) return ''; if (/schedule_b$/.test(k)) return String(v).replace(/\D/g, ''); if (/depart_date$/.test(k) && v) { const [y, m, d] = v.split('-'); return `${m}/${d}/${y}`; } if (/id_no$/.test(k)) return String(v).replace(/\D/g, '') || v; return String(v); }
async function copyText(t, what) { try { await navigator.clipboard.writeText(t); toast(what ? `Copied: ${what}` : 'Copied', 'ok'); } catch (e) { toast('Copy is blocked by the browser — select and copy by hand', 'err'); } }
function copyAll() {
  const f = FD.filing, s = W.shipment, L = [], add = (l, v) => { if (v !== '' && v != null) L.push(`${l}: ${v}`); }, party = (t, r) => { L.push('', t); for (const [k, l] of PARTY_F[r].map(([k, l]) => [k, l])) add(l, aceVal(`${r}.${k}`)); };
  L.push(`EEI — ${f.ref} — SRN ${f.srn}`, '', 'STEP 1 · SHIPMENT'); add('Shipment Reference Number', f.srn); add('Filing Option', '2 – Predeparture'); add('Mode of Transport', s.mot && `${s.mot} – ${R.MOT[s.mot] || ''}`);
  add('Port of Export', s.port_export && [s.port_export, R.PORTS[s.port_export] && `(${R.PORTS[s.port_export]})`].filter(Boolean).join(' ')); add('Port of Unlading', s.port_unlading && [s.port_unlading, unlName(s.port_unlading) && `(${unlName(s.port_unlading)})`].filter(Boolean).join(' ')); add('Departure Date', aceVal('shipment.depart_date')); add('Origin State', s.state_origin); add('Country of Destination', s.country_dest);
  add('Inbond Type', s.inbond); add('Routed Transaction', s.filing_type === 'routed' ? 'Yes' : 'No'); add('Related Companies', s.related === 'Y' ? 'Yes' : s.related === 'N' ? 'No' : ''); add('Hazardous Material', s.hazmat === 'Y' ? 'Yes' : 'No');
  L.push('', 'STEP 2 · PARTIES'); party('USPPI', 'usppi'); party('ULTIMATE CONSIGNEE', 'consignee'); if (W.intermediate.name) party('INTERMEDIATE CONSIGNEE', 'intermediate'); if (s.filing_type === 'routed') party('FPPI', 'fppi'); party('AUTHORIZED AGENT', 'agent');
  L.push('', 'STEP 3 · COMMODITIES');
  W.lines.forEach((l, i) => { L.push('', `Line ${i + 1}`); add('Export Information Code', l.eic); add('Schedule B', aceVal(`lines.${i}.schedule_b`)); add('Description', l.description); add('1st Quantity / UOM', [l.qty1, l.uom1].filter(x => x !== '' && x != null).join(' ')); add('2nd Quantity / UOM', [l.qty2, l.uom2].filter(x => x !== '' && x != null).join(' '));
    add('Origin', l.origin); add('Value (US$)', l.value_usd); add('Shipping Weight (kg)', l.weight_kg); add('License Code', l.license_type); add('License No.', l.license_no); add('ECCN', l.eccn);
    W.vehicles.filter(v => (v.line_no || 1) === i + 1).forEach(v => L.push(`  Used vehicle: ${v.id_type === 'P' ? 'Product ID' : 'VIN'} ${v.vin} · Title ${v.title_no || '—'} ${v.title_state || ''}`)); });
  L.push('', 'STEP 4 · TRANSPORTATION'); add('Carrier SCAC/IATA', s.carrier_scac); add('Conveyance Name', s.vessel); add('Transportation Reference Number', s.transport_ref);
  W.equipment.forEach((e, i) => add(`Equipment ${i + 1}`, [e.equip_no, e.seal_no && 'seal ' + e.seal_no].filter(Boolean).join(' · ')));
  copyText(L.join('\n'), 'the whole worksheet in ACE order');
}

/* ---------------- second check, send, answer, exemption ---------------- */
function checkDialog() {
  modal('Second check', `<p style="margin-top:0">Compare the worksheet with the documents before it goes to AES: invoice or bill of sale, titles and VINs, the dock receipt and the booking. You are recorded as the checker of <b>this version</b>; any later change needs a new check.</p>
    <label class="f"><span>Note (optional)</span><input id="ck-note" maxlength="300" placeholder="e.g. titles and invoice seen"></label>`,
    '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="check-go">Checked — ready to send</button>', { kind: 'check' });
}
async function checkGo(btn) {
  await busy(btn, async () => { try { await api('POST', `/aes/${FD.filing.id}/check`, { version: FD.filing.version, note: $('#ck-note').value }); closeModal(); toast('Second check recorded', 'ok'); LIST = null; loadFiling(FD.filing.id, true); } catch (e) { toast(e.message, 'err'); } });
}
function sendDialog(action) {
  const f = FD.filing, ace = FD.channel === 'ace', env = FD.environment, checked = f.checked_hash && f.checked_hash === f.hash;
  const what = { add: 'the filing', replace: 'the correction (same SRN and ITN)', cancel: 'the cancellation' }[action];
  const body = R.eei(R.normalize(W), { srn: f.srn, itn: action === 'add' ? null : f.itn, action, environment: env, mgl_ref: f.ref, filing_id: f.id });
  modal(action === 'cancel' ? 'Cancel the EEI' : action === 'replace' ? 'Send the correction' : ace ? 'Record the filing keyed into ACE' : 'Send the filing to AES', `
    ${env === 'production' ? `<p class="note warn" style="margin-top:0"><b>Production:</b> ${ace ? 'this records a real filing made in ACE.' : 'this sends a real filing to CBP.'}</p>` : `<p class="note" style="margin-top:0"><b>Test environment</b> — ${ace ? 'recorded as a test.' : 'nothing reaches CBP.'}</p>`}
    ${ace ? `<p>Key ${what} into <a href="https://ace.cbp.gov/" target="_blank" rel="noopener">ACE AESDirect</a> (use <b>Copy all</b> and the copy buttons), submit it there, then confirm here.${action === 'cancel' ? ' In ACE: open the shipment by its SRN and choose Cancel.' : ''}</p>` : `<p>MGL sends ${what} to the AES provider now. The answer usually comes back within minutes.</p>`}
    ${action === 'cancel' ? `<label class="f"><span>Why is it cancelled? (kept with the record)</span><textarea id="sd-reason" rows="2" maxlength="200" placeholder="e.g. booking cancelled — goods not exported"></textarea></label>` : ''}
    ${action !== 'cancel' && !checked ? `<label class="chk2"><input type="checkbox" id="sd-skip"><span><b>Send without the second check.</b> Recorded on the filing and shown to Management.</span></label>` : ''}
    ${ace ? `<details class="payload" open><summary>AES's answer, if ACE showed it already <small>(otherwise record it later)</small></summary><div class="g g2" style="padding:10px 12px">
      <label class="f"><span>Answer</span><select id="sd-kind"><option value="">Not yet</option>${Object.entries(R.RESPONSES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label class="f"><span>ITN</span><input id="sd-itn" class="mono" maxlength="15" placeholder="X20261207123456" value="${action === 'add' ? '' : esc(f.itn || '')}" autocomplete="off"></label>
      <label class="f full"><span>Message / code from ACE</span><input id="sd-msg" maxlength="300"></label></div></details>`
      : `<details class="payload"><summary>What is sent <small>mgl-eei/1 · ${esc(String(JSON.stringify(body).length))} characters</small></summary><pre>${esc(JSON.stringify(body, null, 2))}</pre></details>`}
    <label class="chk2"><input type="checkbox" id="sd-env"><span>I confirm this is for the <b>${env === 'production' ? 'PRODUCTION' : 'TEST'}</b> environment.</span></label>`,
    `<button class="btn" data-act="close">Back</button><button class="btn ${action === 'cancel' ? 'btn-d' : 'btn-p'}" data-act="send-go">${ace ? 'Record it' : action === 'cancel' ? 'Send the cancellation' : 'Send'}</button>`, { kind: 'send', action });
}
async function sendGo(btn) {
  const f = FD.filing, a = M.action, kind = $('#sd-kind')?.value;
  if (!$('#sd-env').checked) return toast('Tick the environment confirmation first', 'err');
  const b = { action: a, confirm_env: FD.environment, skip_check: !!$('#sd-skip')?.checked, reason: $('#sd-reason')?.value || undefined };
  if (kind) b.answer = { kind, itn: $('#sd-itn').value, message: $('#sd-msg').value };
  await busy(btn, async () => {
    try { const r = await api('POST', `/aes/${f.id}/send`, b); closeModal();
      toast(r.channel === 'ace' ? (kind ? 'Recorded with AES\'s answer' : 'Recorded — enter AES\'s answer when ACE shows it') : r.answer ? `AES answered: ${R.RESPONSES[r.answer] || r.answer}` : 'Sent — waiting for AES\'s answer', r.answer === 'FATAL' ? 'err' : 'ok');
      LIST = null; loadFiling(f.id, true);
    } catch (e) { toast(e.message, 'err'); }
  });
}
function answerDialog() {
  const f = FD.filing;
  modal('Record AES\'s answer', `<p class="hint" style="margin-top:0">As shown in ACE (or the provider's portal / email) for SRN <b class="mono">${esc(f.srn)}</b>.</p><div class="g g2">
    <label class="f"><span>Answer</span><select id="an-kind">${Object.entries(R.RESPONSES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
    <label class="f"><span>ITN</span><input id="an-itn" class="mono" maxlength="15" placeholder="X20261207123456" value="${esc(f.itn || '')}" autocomplete="off"></label>
    <label class="f"><span>Code</span><input id="an-code" maxlength="20" placeholder="e.g. 7M2"></label>
    <label class="f full"><span>Message</span><input id="an-msg" maxlength="300"></label></div>`,
    '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="answer-go">Save the answer</button>', { kind: 'answer' });
}
async function answerGo(btn) {
  const f = FD.filing;
  await busy(btn, async () => { try { const r = await api('POST', `/aes/${f.id}/response`, { kind: $('#an-kind').value, itn: $('#an-itn').value, code: $('#an-code').value, message: $('#an-msg').value });
    closeModal(); toast(r.status === 'accepted' ? 'Accepted — ITN written to the dock receipt / B/L' : 'Answer saved', 'ok'); LIST = null; loadFiling(f.id, true); } catch (e) { toast(e.message, 'err'); } });
}
async function simple(path, body, msg, btn, confirmText) {
  if (confirmText && !confirm(confirmText)) return;
  await busy(btn, async () => { try { const r = await api('POST', `/aes/${FD.filing.id}/${path}`, body); toast(typeof msg === 'function' ? msg(r) : msg, 'ok'); LIST = null; loadFiling(FD.filing.id, true); } catch (e) { toast(e.message, 'err'); } });
}
function txView(id) {
  const t = FD.transmissions.find(x => String(x.id) === String(id)); if (!t) return;
  modal(`${{ add: 'Filing', replace: 'Correction', cancel: 'Cancellation' }[t.action]} · ${tsFmt(t.sent_at)}`, `<div class="kv2" style="margin-bottom:10px"><span>Channel</span><b>${t.channel === 'ace' ? 'ACE AESDirect' : 'Provider API'} · ${esc(t.environment)}</b><span>Sent by</span><b>${esc(t.sent_by)}</b><span>Second check</span><b>${t.second_check ? 'yes — ' + esc(t.checked_by || '') : 'no'}</b>${t.provider_ref ? `<span>Provider id</span><b class="mono">${esc(t.provider_ref)}</b>` : ''}<span>Fingerprint</span><b class="mono">${esc(String(t.hash).slice(0, 16))}…</b></div>
    <div class="payload"><pre>${esc(JSON.stringify(t.body, null, 2))}</pre></div><p class="hint">Kept unchanged for 5 years (15 CFR 30.10).</p>`);
}

/* ---------------- party from CRM ---------------- */
function crmDialog(role) {
  modal('Fill from CRM', `<p class="hint" style="margin-top:0">Search the CRM by company name or EIN. The ${role === 'usppi' ? 'USPPI' : role === 'consignee' ? 'ultimate consignee' : 'intermediate consignee'} fields are replaced with the CRM's details — check them after.</p>
    <input class="tin" id="crm-q" placeholder="Company name or EIN" style="text-align:left" autocomplete="off"><div class="crmr" id="crm-out" style="margin-top:10px"></div>`, null, { kind: 'crm', role, items: [] });
}
let crmT = null;
async function crmSearch() {
  const q = $('#crm-q').value.trim(); if (q.length < 2) { $('#crm-out').innerHTML = ''; return; }
  try { const r = await api('GET', '/aes/crm?q=' + enc(q)); if (!M || M.kind !== 'crm') return; M.items = r.items;
    $('#crm-out').innerHTML = r.items.length ? r.items.map((o, i) => `<button type="button" data-act="crm-pick" data-i="${i}"><b>${esc(o.name)}</b><small class="sm">${esc([o.city, o.country].filter(Boolean).join(', '))}${o.has_id ? ' · EIN on file' : ''}</small></button>`).join('') : '<p class="hint">No company found.</p>';
  } catch (e) { $('#crm-out').innerHTML = `<p class="bad-t">${esc(e.message)}</p>`; }
}
function crmPick(i) {
  const o = M.items[+i], role = M.role, p = o?.party; if (!p) { toast('The CRM has no details for this company', 'err'); return; }
  for (const k of R.PARTY_KEYS) if (p[k] != null && p[k] !== '' && !(role !== 'usppi' && k === 'state' && !p[k])) W[role][k] = String(p[k]);
  if (role === 'usppi') W.usppi.country = 'US';
  if (role === 'intermediate') SHOW.int = true;
  DIRTY = true; closeModal(); rerender(); toast('Filled from the CRM — check and Save', 'ok');
}

/* ======================= events ======================= */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-go],[data-copy],[data-step],tr[data-id],tr[data-prep]'); if (!t) return;
  if (t.dataset.copy != null) { e.preventDefault(); return copyText(t.dataset.copy); }
  if (t.dataset.go) { location.hash = t.dataset.go; return; }
  if (t.dataset.step) { e.preventDefault(); $('#' + t.dataset.step)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); $$('.acebar a').forEach(a => a.classList.toggle('on', a === t)); return; }
  if (t.matches('tr[data-id]') && !e.target.closest('a,button')) return go(t.dataset.id);
  if (t.matches('tr[data-prep]') && !e.target.closest('a,button')) return prepare(t.dataset.prep);
  const a = t.dataset.act; if (!a) return;
  if (t.tagName === 'A' && t.getAttribute('href') === '#') e.preventDefault();
  const i = +t.dataset.i;
  switch (a) {
    case 'close': return closeModal();
    case 'new': return newFiling('');
    case 'nf-create': return createFiling(t);
    case 'prep': return prepare(t.dataset.ref, t);
    case 'csv': return csv();
    case 'handled': return busy(t, async () => { try { await api('POST', `/aes/${t.dataset.id}/handled`, { key: t.dataset.key, on: t.dataset.on === '1' }); if (view === 'filing') loadFiling(curId, true); await loadList(true); } catch (er) { toast(er.message, 'err'); } });
    case 'poa-new': return poaForm(t.dataset.name, t.dataset.ein);
    case 'poa-save': return poaSave(t);
    case 'poa-revoke': if (!confirm(`Withdraw the authorization from ${t.dataset.name}? Open filings for this exporter will be flagged.`)) return; try { await api('POST', `/aes/poa/${t.dataset.id}/revoke`, {}); toast('Withdrawn', 'ok'); loadPoa(); } catch (er) { toast(er.message, 'err'); } return;
    case 'set-save': return saveSettings(t);
    /* worksheet */
    case 'save': return save(t);
    case 'discard': if (!confirm('Discard the unsaved changes?')) return; DIRTY = false; return loadFiling(curId, true);
    case 'prefill': return prefill(t);
    case 'use-unl': { if (ro()) return; setP(W, 'shipment.port_unlading', t.dataset.code); DIRTY = true; const i = $('#f-out [data-k="shipment.port_unlading"]'); if (i) i.value = t.dataset.code; return runChecks(); }
    case 'copy': return copyText(aceVal(t.dataset.k), t.closest('.af')?.querySelector('.lb')?.textContent.replace(/[*◆]/g, '').trim() || t.getAttribute('aria-label')?.replace(/^Copy /, ''));
    case 'copyall': return copyAll();
    case 'print': return window.print();
    case 'goto': { const k = t.dataset.k, el = $(`#f-out [data-k="${CSS.escape(k)}"]`) || $(`#f-out [data-fw="${CSS.escape(k)}"]`) || $(`#f-out [data-fw^="${CSS.escape(k)}."]`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => (el.matches('input,select') ? el : el.querySelector('input,select'))?.focus({ preventScroll: true }), 350); } return; }
    case 'line-add': case 'line-del': case 'veh-add': case 'veh-del': case 'eq-add': case 'eq-del': case 'int-on': case 'int-off': return structural(a, i);
    case 'crm': return crmDialog(t.dataset.role);
    case 'crm-pick': return crmPick(t.dataset.i);
    case 'check': return checkDialog();
    case 'check-go': return checkGo(t);
    case 'send': return sendDialog(t.dataset.action);
    case 'send-go': return sendGo(t);
    case 'answer': return answerDialog();
    case 'answer-go': return answerGo(t);
    case 'poll': return busy(t, async () => { try { const r = await api('POST', '/aes/refresh', {}); toast(r.skipped ? 'Asked recently — try again in a few minutes' : r.polled ? 'Asked the provider' : 'Nothing due to ask yet', 'ok'); loadFiling(curId, true); } catch (er) { toast(er.message, 'err'); } });
    case 'exempt': return simple('exempt', { legend: t.dataset.legend }, `No EEI — ${t.dataset.legend} written to the dock receipt / B/L`, t, `Mark this shipment as not needing EEI (${t.dataset.legend})?\n\nThe legend goes on the dock receipt and B/L instead of an ITN.`);
    case 'unexempt': return simple('exempt', { undo: true }, 'Exemption removed — the worksheet is a draft again', t, 'Remove the exemption and file EEI instead?');
    case 'writeback': return simple('writeback', {}, r => r.written_to?.length ? 'Written to ' + r.written_to.join(', ') : 'Already on the records', t);
    case 'txview': return txView(t.dataset.id);
    case 'del': if (!confirm(`Delete filing ${FD.filing.srn}? It was never sent, so nothing is kept.`)) return; try { await api('DELETE', '/aes/' + FD.filing.id); DIRTY = false; toast('Deleted', 'ok'); LIST = null; location.hash = 'register'; } catch (er) { toast(er.message, 'err'); } return;
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.k && view === 'filing' && t.closest('#f-out')) return onField(t);
  if (t.id === 'r-q') return renderReg();
  if (t.id === 'crm-q') { clearTimeout(crmT); crmT = setTimeout(crmSearch, 250); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.k && view === 'filing' && t.closest('#f-out') && (t.tagName === 'SELECT' || t.type === 'checkbox')) return onField(t);
  if (t.dataset.k === 'shipment.port_export' && view === 'filing' && t.value && !/^\d{4}$/.test(t.value.trim())) { const c = R.findPort(t.value); if (c) { t.value = c; return onField(t); } }
  if (t.dataset.k === 'shipment.port_unlading' && view === 'filing' && t.value && !/^\d+$/.test(t.value.trim())) { const h = unlByName(t.value); if (h.length === 1) { t.value = h[0]; return onField(t); } }
  if (t.dataset.link && view === 'filing') { LINK[t.dataset.link] = t.value || null; DIRTY = true; scheduleCheck(); return; }
  if (t.id === 'r-veh') return renderReg();
  if (t.id === 'a-all') return renderAtt();
});
document.addEventListener('click', e => { const b = e.target.closest('#r-seg button'); if (b && b.dataset.rv !== rview) { rview = b.dataset.rv; LIST = null; loadList(); } });
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'nf-form') findSources(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#modal').classList.contains('open')) return closeModal();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && view === 'filing' && DIRTY) { e.preventDefault(); save($('#sb .btn-p')); }
  if (e.key === 'Enter' && e.target.matches?.('tr[data-id]')) go(e.target.dataset.id);
  if (e.key === 'Enter' && e.target.matches?.('tr[data-prep]')) prepare(e.target.dataset.prep);
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', e => { if (DIRTY) { e.preventDefault(); e.returnValue = ''; } });

/* answers from the AES provider while the page is open (the daily scheduled call covers the rest) */
async function bgRefresh() {
  if (document.hidden || LIST?.channel !== 'api') return;
  try { const r = await api('POST', '/aes/refresh', {}); if (r.polled) { if (view === 'filing' && !DIRTY && !M) loadFiling(curId, true); else if (view !== 'filing') loadList(true); } } catch (e) { /* next round */ }
}

/* ======================= boot ======================= */
(function boot() {
  $('#who').innerHTML = `<b>${esc(ME.name || '')}</b><small>${esc([ME.role_label, ME.team || ''].filter(Boolean).join(' · '))}</small>`;
  route();
  if (view === 'filing' || view === 'poa' || view === 'settings' || view === 'rules') loadList(true);   // nav counts
  setTimeout(bgRefresh, 3000); setInterval(bgRefresh, 10 * 60e3);
  setInterval(() => { if (!document.hidden && view !== 'filing' && !M) loadList(true); }, 5 * 60e3);
})();
})();
