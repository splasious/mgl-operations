'use strict';
/* Shipment Tracking — milestones for every confirmed sea booking, from the empty container leaving the depot until it is back
 * at the line's yard: Empty picked up → Gated in → Loaded → Departed → Arrived → Discharged → Picked up → Delivered → Empty returned
 * (LCL, break-bulk and RoRo skip the empty container moves). Updates come from Booking (planned ETD / ETA), Dock Receipt
 * (gate-in), staff, and the carriers' track & trace APIs (server/tracking.js). Customers can get an email at the steps chosen.
 * No inline event handlers anywhere (strict CSP): one delegated listener per event type. */
(() => {
const ME = window.MGL_ME || {}, DATA = window.MGL_DATA || { carriers: [] };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 5000); }
let M = null;   // the open dialog: { kind, ref, force, … }
function modal(title, body, foot, state) { M = state || null; $('#m-t').textContent = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot || '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); const f = $('#m-b input:not([type=hidden]):not([type=checkbox]), #m-b select, #m-b textarea'); if (f) setTimeout(() => f.focus(), 30); }
const closeModal = () => { $('#modal').classList.remove('open'); M = null; };
async function api(method, path, body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/login.html'; throw new Error('Please sign in'); }
  if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.body = j; throw e; } return j;
}
const enc = encodeURIComponent;

/* ---------------- reference data ---------------- */
const CARS = DATA.carriers || [];
const ckey = id => String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 40);   // the carrier's key in API & Integrations
const VESSEL = new Set(['DEPARTED', 'ARRIVED', 'TRANSSHIP']);
const KIND = { ACT: 'actual', EST: 'estimated', PLN: 'planned' };
const SRC = { carrier: 'Carrier', manual: 'Staff', dock_receipt: 'Dock receipt', booking: 'Booking' };
const CSRC = { bl: 'B/L', dr: 'Dock receipt', manual: 'typed here', carrier: 'carrier' };
const EV_LABEL = { EMPTY_OUT: 'Empty picked up', GATE_IN: 'Gated in at the terminal', LOADED: 'Loaded on vessel', DEPARTED: 'Vessel departed', TRANSSHIP: 'Transshipment',
  ARRIVED: 'Vessel arrived', DISCHARGED: 'Discharged', PICKED_UP: 'Picked up at destination', DELIVERED: 'Delivered', EMPTY_RETURNED: 'Empty returned to the line',
  ETA: 'ETA changes by 1 day or more', ROLLED: 'Rolled to another vessel' };
const EQ = ['20GP', '40GP', '40HC', '45HC', '20RF', '40RH', '20OT', '40OT', '20FR', '40FR'];
const WORD = { done: 'done', partial: 'some containers', next: 'next', todo: 'to come' };

/* ---------------- dates: event times are the wall clock at the place ('YYYY-MM-DDTHH:MM') ---------------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dOf = at => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const TODAY = () => LIST?.today || (CUR?.now || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
function fmtDay(at, wd = true) {
  const d = dOf(at); if (!d) return '';
  const y = d.getUTCFullYear(), show = y !== +TODAY().slice(0, 4);
  return `${wd ? WD[d.getUTCDay()] + ' ' : ''}${String(d.getUTCDate()).padStart(2, '0')} ${MON[d.getUTCMonth()]}${show ? ' ' + y : ''}`;
}
const hm = at => { const t = String(at || '').slice(11, 16); return t && t !== '00:00' ? t : ''; };
const fmtAt = (at, wd = true) => at ? fmtDay(at, wd) + (hm(at) ? ' ' + hm(at) : '') : '';
const dd = (a, b) => (a && b) ? Math.round((dOf(b) - dOf(a)) / 864e5) : null;      // days from a to b
const ago = ts => { if (!ts) return ''; const m = Math.round((Date.now() - new Date(ts)) / 6e4); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); return h < 36 ? h + ' h ago' : Math.round(h / 24) + ' days ago'; };
const until = ts => { if (!ts) return ''; const m = Math.round((new Date(ts) - Date.now()) / 6e4); if (m <= 1) return 'due now'; if (m < 60) return 'in ' + m + ' min'; const h = Math.round(m / 60); return h < 36 ? 'in ' + h + ' h' : 'in ' + Math.round(h / 24) + ' days'; };
const tsFmt = ts => ts ? new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' }) : '';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------------- small pieces ---------------- */
const code = c => c ? `<span class="code">${esc(c)}</span>` : '';
const pill = (cls, icon, text) => `<span class="pill ${cls}"><i aria-hidden="true">${icon}</i> ${esc(text)}</span>`;
const stepOf = (it, k) => (it.steps || []).find(s => s.k === k);
const openAtt = it => (it.attention || []).filter(a => !a.handled);
function phase(it) {
  if (stepOf(it, 'ARRIVED')?.state === 'done' || it.eta?.kind === 'ACT') return 'arrived';
  if (stepOf(it, 'DEPARTED')?.state === 'done' || it.etd?.kind === 'ACT') return 'water';
  return 'before';
}
const progressText = it => it.ahead ? `${it.ahead.label} · ${it.ahead.done} of ${it.ahead.total}` : it.stage ? it.stage.label : 'Booked — no moves yet';
function shortAtt(a, it) {
  const k = a.key.split(':')[0];
  return { roll: 'Rolled', bkroll: 'Rolled', cut: 'Cut-off', slip: `ETA +${it.eta_slip || ''} day${it.eta_slip === 1 ? '' : 's'}`, nodep: 'Departure late', noarr: 'Arrival late',
    hbl: 'B/L not released', dem: 'Demurrage risk', det: 'Detention risk', chk: 'Carrier check failed' }[k] || 'Check';
}
function statusPill(it) {
  if (it.status === 'completed') return pill('ok', '✓', 'Completed');
  if (it.status === 'stopped') return pill('', '■', 'Stopped');
  const a = openAtt(it)[0];
  if (a) return pill(a.level === 'high' ? 'bad' : a.level === 'med' ? 'warn' : '', a.level === 'high' ? '✕' : '▲', shortAtt(a, it));
  const ph = phase(it);
  return ph === 'arrived' ? pill('blue', '⚓', it.ahead || stepOf(it, 'DISCHARGED')?.state === 'done' ? 'At destination' : 'Arrived') : ph === 'water' ? pill('ok', '✓', 'On the water') : pill('ok', '✓', 'On track');
}
function mini(it) {
  const rolled = openAtt(it).some(a => /^(roll|bkroll)/.test(a.key)), t = progressText(it);
  const lis = (it.steps || []).map(s => {
    let c = { done: 'd', partial: 'p', next: 'n' }[s.state] || ''; if (rolled && s.state === 'next') c = 'x';
    return `<li class="${c}" title="${esc(s.label)} — ${s.state === 'partial' ? `${s.done} of ${s.total}` : WORD[s.state] || ''}"></li>`;
  }).join('');
  return `<div class="msw"><ol class="ms" aria-label="${esc(t)}">${lis}</ol><span class="msl">${esc(t)}</span></div>`;
}
const dateCell = (x, slip) => x ? `${esc(fmtDay(x.at, false))}${x.kind === 'ACT' ? ' <span class="ok-t" title="actual">✓</span>' : ''}<span class="sm">${x.kind === 'ACT' ? 'actual' : KIND[x.kind] || ''}${slip ? ` · <span class="warn-t">+${slip} day${slip > 1 ? 's' : ''}</span>` : ''}</span>` : '<span class="sm">not known</span>';
const cargo = it => it.containers ? plural(it.containers, 'container') : ({ RORO: 'vehicles / RoRo', BB: 'break-bulk', LCL: 'LCL cargo' }[it.mode] || 'no container no. yet');

/* ======================= views ======================= */
const VIEWS = ['board', 'attention', 'closed', 'emails', 'ship'];
let view = 'board', curRef = null, LIST = null, CUR = null, CLOSED = {}, CUSTS = null, utab = 0;
const F = { q: '', cus: '', car: '', mode: '', seg: 'all' }, CF = { s: 'completed', q: '' };
function route() {
  const h = decodeURIComponent(location.hash.slice(1) || '');
  const m = /^(?:ship|open|ref|find)=([A-Za-z0-9-]{4,30})$/.exec(h);
  if (m) return show('ship', m[1].toUpperCase());
  show(VIEWS.includes(h) && h !== 'ship' ? h : 'board');
}
function show(v, ref) {
  view = v; curRef = v === 'ship' ? ref : null;
  $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('.nav a[data-v]').forEach(a => a.classList.toggle('act', a.dataset.v === v));
  const want = v === 'ship' ? '#ship=' + ref : '#' + v; if (location.hash !== want) history.replaceState(null, '', want);
  if (v === 'ship') { utab = 0; loadShip(ref); }
  else if (v === 'closed') loadClosed();
  else if (v === 'emails') loadCusts();
  else if (LIST) (v === 'attention' ? renderAtt : renderBoard)(); else loadList();
  window.scrollTo(0, 0);
}
const go = ref => { location.hash = 'ship=' + ref; };

/* ---------------- active shipments ---------------- */
async function loadList(quiet) {
  if (!quiet && !LIST) $('#b-out').innerHTML = '<div class="empty">Loading…</div>';
  try { LIST = await api('GET', '/tracking?status=active'); }
  catch (e) { if (!quiet) { $('#b-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; $('#a-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; } return; }
  $('#n-act').textContent = LIST.items.length || '';
  const na = LIST.items.filter(it => openAtt(it).length).length; $('#n-att').textContent = na || '';
  fillFilters();
  if (view === 'board') renderBoard(); else if (view === 'attention') renderAtt(); else if (view === 'emails') renderReady();
}
function fillFilters() {
  const keep = (sel, opts, all) => { const el = $(sel), v = el.value; el.innerHTML = `<option value="">${all}</option>` + opts.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join(''); el.value = opts.some(o => o[0] === v) ? v : ''; };
  const uniq = f => [...new Set(LIST.items.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  keep('#b-cus', uniq(it => it.customer).map(x => [x, x]), 'All customers');
  keep('#b-car', uniq(it => it.carrier).map(x => [x, x]), 'All carriers');
  keep('#b-mode', uniq(it => it.mode).map(x => [x, x]), 'All modes');
}
function boardRows() {
  const q = F.q.trim().toLowerCase();
  return LIST.items.filter(it => {
    if (F.cus && it.customer !== F.cus) return false;
    if (F.car && it.carrier !== F.car) return false;
    if (F.mode && it.mode !== F.mode) return false;
    if (q && ![it.ref, it.customer, it.carrier, it.booking_no, it.mbl_no, it.hbl_no, it.vessel, it.pol, it.pod, it.pol_code, it.pod_code, ...(it.container_nos || [])].some(v => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  });
}
const SEGS = [['all', 'All'], ['before', 'Not sailed'], ['water', 'On the water'], ['arrived', 'Arrived'], ['att', 'Needs attention']];
const inSeg = (it, s) => s === 'all' || (s === 'att' ? openAtt(it).length > 0 : phase(it) === s);
function renderBoard() {
  if (!LIST) return;
  const rows0 = boardRows(), rows = rows0.filter(it => inSeg(it, F.seg)), T = TODAY(), all = LIST.items;
  // KPIs over every active shipment (not the filters)
  const sail = all.filter(it => phase(it) === 'before' && it.etd && dd(T, it.etd.at) >= 0 && dd(T, it.etd.at) <= 7);
  const notIn = sail.filter(it => stepOf(it, 'GATE_IN') && stepOf(it, 'GATE_IN').state !== 'done').length;
  const arr = all.filter(it => phase(it) === 'water' && it.eta && dd(T, it.eta.at) <= 7);
  const dest = all.filter(it => phase(it) === 'arrived');
  const empties = dest.reduce((a, it) => { const s = stepOf(it, 'EMPTY_RETURNED'); return a + (s ? s.total - s.done : 0); }, 0);
  const att = all.filter(it => openAtt(it).length).length, ctrs = all.reduce((a, it) => a + (it.containers || 0), 0);
  const kpi = (seg, label, val, sub, cls = '') => `<button class="kpi ${cls}" data-kpi="${seg}" type="button"><small>${label}</small><strong>${val}</strong>${sub ? `<span class="sm">${esc(sub)}</span>` : ''}</button>`;
  $('#b-kpis').innerHTML = kpi('all', 'Active shipments', all.length, plural(ctrs, 'container')) + kpi('before', 'Sailing in 7 days', sail.length, notIn ? `${notIn} not gated in yet` : 'all gated in')
    + kpi('water', 'Arriving in 7 days', arr.length, 'on the water now: ' + all.filter(it => phase(it) === 'water').length)
    + kpi('arrived', 'At destination', dest.length, empties ? plural(empties, 'empty') + ' not returned yet' : '') + kpi('att', 'Needs attention', att, att ? 'rolled · cut-off · late · demurrage' : 'nothing open', att ? 'hot' : '');
  $('#b-seg').innerHTML = SEGS.map(([k, l]) => `<button type="button" data-seg="${k}" class="${F.seg === k ? 'on' : ''}" aria-pressed="${F.seg === k}">${l} ${rows0.filter(it => inSeg(it, k)).length}</button>`).join('');
  $('#b-out').innerHTML = rows.length ? `<table class="lt brd"><thead><tr><th>Shipment</th><th>Carrier</th><th>Cargo</th><th>Route &amp; vessel</th><th>Progress</th><th class="n">ETD</th><th class="n">ETA</th><th>Status</th></tr></thead><tbody>${rows.map(it => `
<tr data-ref="${esc(it.ref)}" tabindex="0"><td><b class="mono">${esc(it.ref)}</b><span class="sm">${esc(it.customer || '—')}</span></td>
<td><b class="nw">${esc(it.carrier || '—')}</b><span class="sm">${it.booking_no ? 'Bkg ' + esc(it.booking_no) : it.mbl_no ? 'MBL ' + esc(it.mbl_no) : 'no booking no.'}</span></td>
<td><span class="nw"><span class="mtag">${esc(it.mode || '—')}</span> ${esc(cargo(it))}</span></td>
<td><span class="nw">${code(it.pol_code) || '<span class="sm in">?</span>'} → ${code(it.pod_code) || '<span class="sm in">?</span>'}</span><span class="sm">${esc(it.pol || '')} → ${esc(it.pod || '')}${it.via?.length ? ' · via ' + esc(it.via.join(', ')) : ''}</span>${it.vessel ? `<span class="sm">${esc(it.vessel)}${it.voyage ? ' · ' + esc(it.voyage) : ''}</span>` : ''}</td>
<td>${mini(it)}<span class="sm">${esc(fmtAt((it.ahead || it.stage)?.at || '', false))}</span></td>
<td class="n">${dateCell(it.etd)}</td><td class="n">${dateCell(it.eta, it.eta?.kind !== 'ACT' && it.eta_slip > 0 ? it.eta_slip : 0)}</td>
<td>${statusPill(it)}<span class="sm">${it.last_update ? 'updated ' + esc(ago(it.last_update)) : ''}${it.email_on ? `${it.last_update ? ' · ' : ''}<span class="mailon" title="The customer gets email updates">✉ emails on</span>` : ''}</span></td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">${all.length ? 'No shipments match these filters.' : 'No active shipments. Confirmed sea bookings appear here automatically — or press <b>Track a shipment</b>.'}</div>`;
  $('#b-legend').textContent = 'Click a row to open the shipment. The dots are: Empty picked up · Gated in · Loaded · Departed · Arrived · Discharged · Picked up · Delivered · Empty returned (LCL, break-bulk and RoRo: Received · Loaded · Departed · Arrived · Discharged · Delivered). Filled = done, half = some containers, ringed = next, red = rolled.';
}

/* ---------------- needs attention ---------------- */
const ATT_ICON = { high: '✕', med: '▲', low: 'i' };
function attActs(a, it, here) {
  const k = a.key.split(':')[0], r = enc(it.ref), out = here ? [] : [`<button class="btn btn-s btn-p" data-go-ref="${esc(it.ref)}">Open shipment</button>`];
  if (k === 'roll' || k === 'bkroll') out.push(`<a class="btn btn-s" href="/booking.html#open=${r}">Open booking</a>`);
  if (k === 'cut') out.push(`<a class="btn btn-s" href="/doc-receipt.html#find=${r}">Open dock receipt</a>`);
  if (k === 'hbl') out.push(`<a class="btn btn-s" href="/documentation.html#find=${r}">Open B/L</a>`);
  if (k === 'chk') out.push(`<button class="btn btn-s" data-act="check" data-ref="${esc(it.ref)}">Check carrier now</button>`);
  if (k === 'nodep' || k === 'noarr' || k === 'dem' || k === 'det') out.push(`<button class="btn btn-s" data-act="add-ev" data-ref="${esc(it.ref)}" data-ms="${{ nodep: 'DEPARTED', noarr: 'ARRIVED', dem: 'PICKED_UP', det: 'EMPTY_RETURNED' }[k]}">Add the update</button>`);
  out.push(a.handled ? `<button class="btn btn-s btn-g" data-act="handled" data-ref="${esc(it.ref)}" data-key="${esc(a.key)}" data-on="0">Not handled after all</button>`
    : `<button class="btn btn-s" data-act="handled" data-ref="${esc(it.ref)}" data-key="${esc(a.key)}" data-on="1">Handled</button>`);
  return out.join('');
}
const attCard = (a, it, withRef = true) => `<div class="tk-att ${a.level}${a.handled ? ' done' : ''}"><div class="atti" aria-hidden="true">${ATT_ICON[a.level] || '!'}</div><div class="attb"><div class="atth"><b>${esc(a.text)}</b>${withRef ? `<span class="mono">${esc(it.ref)}</span><span class="sm in">· ${esc(it.customer || '')}</span>` : ''}</div>
<p>${esc(a.hint || '')}${a.handled ? ` <span class="sm in">· marked handled${a.handled_by ? ' by ' + esc(a.handled_by) : ''}</span>` : ''}</p><div class="tbar" style="margin:0">${attActs(a, it, !withRef)}</div></div></div>`;
function renderAtt() {
  if (!LIST) return;
  const showAll = $('#a-all').checked, list = [];
  for (const it of LIST.items) for (const a of it.attention || []) if (showAll || !a.handled) list.push([a, it]);
  const R = { high: 0, med: 1, low: 2 }; list.sort((x, y) => x[0].handled - y[0].handled || R[x[0].level] - R[y[0].level]);
  $('#a-out').innerHTML = list.length ? list.map(([a, it]) => attCard(a, it)).join('') : '<div class="empty">Nothing needs attention right now.</div>';
}

/* ---------------- completed & stopped ---------------- */
async function loadClosed() {
  $$('#c-seg button').forEach(b => b.classList.toggle('on', b.dataset.cs === CF.s));
  if (!CLOSED[CF.s]) { $('#c-out').innerHTML = '<div class="empty">Loading…</div>'; try { CLOSED[CF.s] = await api('GET', '/tracking?status=' + CF.s); } catch (e) { $('#c-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } }
  renderClosed();
}
function renderClosed() {
  const d = CLOSED[CF.s]; if (!d) return; const q = CF.q.trim().toLowerCase();
  const rows = d.items.filter(it => !q || [it.ref, it.customer, it.carrier, it.booking_no, it.mbl_no, it.vessel].some(v => String(v || '').toLowerCase().includes(q)));
  $('#c-out').innerHTML = rows.length ? `<table class="lt brd"><thead><tr><th>Shipment</th><th>Carrier</th><th>Route</th><th>Last step</th><th class="n">Departed</th><th class="n">Arrived</th><th>${CF.s === 'completed' ? 'Completed' : 'Status'}</th></tr></thead><tbody>${rows.map(it => `
<tr data-ref="${esc(it.ref)}" tabindex="0"><td><b class="mono">${esc(it.ref)}</b><span class="sm">${esc(it.customer || '—')}</span></td><td><b>${esc(it.carrier || '—')}</b><span class="sm">${esc(it.booking_no || '')}</span></td>
<td><span class="nw">${code(it.pol_code)} → ${code(it.pod_code)}</span><span class="sm">${esc(it.pol || '')} → ${esc(it.pod || '')}</span></td><td>${mini(it)}</td>
<td class="n">${dateCell(it.etd)}</td><td class="n">${dateCell(it.eta)}</td><td>${statusPill(it)}${it.completed_at ? `<span class="sm">${esc(tsFmt(it.completed_at))}</span>` : ''}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">No ${CF.s} shipments${q ? ' match' : ''}.</div>`;
}

/* ---------------- one shipment ---------------- */
async function loadShip(ref, quiet) {
  if (!quiet) $('#d-out').innerHTML = '<div class="empty">Loading…</div>';
  try { CUR = await api('GET', '/tracking/' + enc(ref)); }
  catch (e) {
    CUR = null; if (curRef !== ref) return;
    $('#d-out').innerHTML = `<a class="btn btn-g btn-s" href="#board">← All shipments</a><section class="card" style="margin-top:10px"><div class="empty"><b>${esc(ref)}</b>: ${esc(e.message)}${e.body?.can_track ? `<p><button class="btn btn-p" data-act="track-start" data-ref="${esc(ref)}">Start tracking ${esc(ref)}</button></p>` : ''}</div></section>`;
    return;
  }
  if (curRef !== ref) return;
  if (utab >= CUR.summary.units.length) utab = 0;
  renderShip();
}
const evMine = (e, cno) => !cno || !e.container_no || e.container_no === cno || VESSEL.has(e.milestone);
function srcTag(e) {
  const s = CUR.ship, t = e.source === 'carrier' ? (s.carrier || 'Carrier') : e.source === 'manual' ? 'Staff' + (e.created_by ? ' · ' + e.created_by : '') : SRC[e.source] || e.source;
  return `<span class="srct ${esc(e.source)}">${esc(t)}</span>`;
}
const placeLine = e => [e.place && e.place !== e.location ? e.place : '', e.location, e.vessel ? e.vessel + (e.voyage ? ' · ' + e.voyage : '') : ''].filter(Boolean).map(esc).join(' · ');
function timeline() {
  const sum = CUR.summary, u = sum.units[utab] || sum.units[0], cno = u?.container_no || null, evs = CUR.events.filter(e => evMine(e, cno));
  const act = evs.filter(e => e.classifier === 'ACT' && !e.dup), out = [];
  const li = (cls, title, src, place, when, note) => `<li class="${cls}"><div class="tld" aria-hidden="true"></div><div class="tlb"><div class="tlh"><b>${title}</b>${src || ''}</div>${place ? `<div class="sm">${place}</div>` : ''}<div class="tlw">${when}</div>${note ? `<div class="tln">${note}</div>` : ''}</div></li>`;
  const done = [], pend = [];
  sum.steps.forEach((st, i) => {
    const us = u.steps[i];
    if (us.done) {
      const e = act.filter(x => x.milestone === st.k).sort((a, b) => a.at < b.at ? 1 : -1)[0];
      done.push({ at: e?.at || null, html: e ? li('d', esc(st.label), srcTag(e), placeLine(e), `Actual <b>${esc(fmtAt(e.at))}</b>`, esc(e.note || '')) : li('d', esc(st.label), '', '', '<span class="sm in">done — a later step was reported</span>') });
    } else {
      const est = evs.filter(x => x.milestone === st.k && x.classifier !== 'ACT').sort((a, b) => new Date(a.reported_at) - new Date(b.reported_at)).pop();
      pend.push(li(pend.length ? 'o' : 'n', esc(st.label), est ? srcTag(est) : '', est ? placeLine(est) : '', est ? `${KIND[est.classifier] === 'planned' ? 'Planned' : 'Estimated'} <b>${esc(fmtAt(est.at))}</b>` : '<span class="sm in">no date yet</span>'));
    }
  });
  const extra = act.filter(e => ['WAREHOUSE', 'TRANSSHIP', 'ROLLED', 'OTHER'].includes(e.milestone)).sort((a, b) => a.at < b.at ? -1 : 1)
    .map(e => ({ at: e.at, html: li(e.milestone === 'ROLLED' ? 'x e' : 'd e', esc(e.milestone === 'OTHER' || e.milestone === 'ROLLED' ? e.label : e.label || e.milestone), srcTag(e), placeLine(e), `Actual <b>${esc(fmtAt(e.at))}</b>`, esc(e.milestone === 'ROLLED' ? '' : e.note || '')) }));
  let xi = 0;
  for (const d of done) { while (xi < extra.length && d.at && extra[xi].at < d.at) out.push(extra[xi++].html); out.push(d.html); }
  while (xi < extra.length) out.push(extra[xi++].html);
  return `<ol class="tl">${out.join('')}${pend.join('')}</ol>`;
}
function renderTimeline() {
  const units = CUR.summary.units, el = $('#d-tl'); if (!el) return;
  $('#d-tabs').innerHTML = units.length > 1 || units[0]?.container_no ? `<div class="seg tabs" role="tablist">${units.map((u, i) => `<button type="button" role="tab" aria-selected="${i === utab}" data-u="${i}" class="${i === utab ? 'on' : ''}">${esc(u.container_no || 'Shipment')}${u.size_type ? ' · ' + esc(u.size_type) : ''}${u.reached ? '' : ''}</button>`).join('')}</div>` : '';
  el.innerHTML = timeline();
}
function routeCard() {
  const sum = CUR.summary, r = sum.route, s = CUR.ship, st = k => sum.steps.find(x => x.k === k);
  const dep = sum.etd?.kind === 'ACT', arr = sum.eta?.kind === 'ACT', slip = !arr && sum.eta_slip > 0 ? sum.eta_slip : 0;
  const port = (cls, small, name, c, line) => `<div class="port ${cls}"><small>${small}</small><b>${esc(name || c || '—')}</b>${code(c)}<span>${line}</span></div>`;
  const leg = (todo, txt) => `<div class="leg${todo ? ' todo' : ''}">${txt ? `<span title="${esc(txt)}">${esc(txt)}</span>` : ''}</div>`;
  const parts = [];
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  if (r.receipt && !same(r.receipt, r.pol)) parts.push(port('inl' + (st('GATE_IN')?.state === 'done' ? ' done' : ''), 'Place of receipt', r.receipt, '', 'inland'), leg(st('GATE_IN')?.state !== 'done', 'pre-carriage'));
  parts.push(port(dep ? 'done' : 'now', 'Load port', r.pol, r.pol_code, dep ? `Departed <b>${esc(fmtDay(sum.etd.at))}</b> ✓` : sum.etd ? `ETD <b>${esc(fmtDay(sum.etd.at))}</b> <i class="sm in">${KIND[sum.etd.kind]}</i>` : 'ETD not known'));
  const vtxt = sum.vessel ? sum.vessel + (sum.voyage ? ' · ' + sum.voyage : '') : '';
  if (r.via.length) { r.via.forEach((v, i) => { parts.push(leg(!dep, i ? '' : vtxt), port(arr ? 'done' : '', 'Transshipment', '', v, '')); }); parts.push(leg(!arr, '')); }
  else parts.push(leg(!arr, vtxt));
  parts.push(port(arr ? 'done' : slip ? 'late' : dep ? 'now' : '', 'Discharge port', r.pod, r.pod_code, arr ? `Arrived <b>${esc(fmtDay(sum.eta.at))}</b> ✓` : sum.eta ? `ETA <b>${esc(fmtDay(sum.eta.at))}</b>${slip ? ` <i class="warn-t">+${slip} day${slip > 1 ? 's' : ''}</i>` : ` <i class="sm in">${KIND[sum.eta.kind]}</i>`}` : 'ETA not known'));
  if (r.delivery && !same(r.delivery, r.pod)) parts.push(leg(st('DELIVERED')?.state !== 'done', 'on-carriage'), port('inl' + (st('DELIVERED')?.state === 'done' ? ' done' : ''), 'Final delivery', r.delivery, '', 'inland'));
  const big = sum.steps.map(x => {
    const c = { done: 'd', partial: 'p', next: 'n' }[x.state] || '';
    const i = x.state === 'done' ? '✓' : x.state === 'partial' ? `${x.done}/${x.total}` : '';
    const when = x.state === 'done' || x.state === 'partial' ? (x.at ? esc(fmtDay(x.at, false)) : 'done') : x.plan ? `<span class="est">est. ${esc(fmtDay(x.plan, false))}</span>` : '';
    return `<li class="${c}" title="${esc(x.label)} — ${x.state === 'partial' ? `${x.done} of ${x.total} containers` : WORD[x.state] || ''}"><i aria-hidden="true">${i}</i><b>${esc(x.label)}</b><span>${when}</span></li>`;
  }).join('');
  const chk = s.last_check_at ? `carrier checked ${ago(s.last_check_at)}${s.last_check_ok === false ? ' (failed)' : ''}${s.status === 'active' && s.next_check_at ? ` · next ${until(s.next_check_at)}` : ''}` : CUR.carrier_api ? 'carrier not checked yet' : 'from MGL records and staff';
  return `<section class="card"><h2><span class="num">1</span>Route &amp; milestones <span class="r hint">${esc(chk)}</span></h2><div class="tk-route">${parts.join('')}</div><ol class="tk-big" style="--n:${sum.steps.length}">${big}</ol></section>`;
}
function linkChips() {
  const L = CUR.links, s = CUR.ship, r = enc(s.ref), out = [];
  const chip = (href, small, b, cls, st) => `<a class="lk" href="${href}"><small>${small}</small><b>${esc(b)}</b>${st ? `<span class="pill ${cls}">${esc(st)}</span>` : ''}</a>`;
  const pc = st => /confirm|deliver|released|paid|accepted|won|sent/i.test(st || '') ? 'ok' : /cancel|declin|lost|overdue/i.test(st || '') ? 'bad' : /roll|draft|pending|hold/i.test(st || '') ? 'warn' : 'blue';
  if (L.quotation) out.push(chip(`/quotation.html#open=${r}`, 'Quotation', L.quotation.quote_no || s.ref, pc(L.quotation.status), L.quotation.status));
  if (L.booking) out.push(chip(`/booking.html#open=${r}`, 'Booking', s.booking_no || s.ref, pc(L.booking.status), L.booking.status));
  for (const d of L.drs || []) out.push(chip(`/doc-receipt.html#find=${r}`, 'Dock receipt', d.dr_no || 'draft', pc(d.status), d.status));
  for (const b of L.bls || []) out.push(chip(`/documentation.html#find=${r}`, 'B/L', b.hbl_no || b.mbl_no || 'draft', pc(b.status), b.status));
  for (const i of L.invoices || []) out.push(chip(`/invoice.html#find=${r}`, 'Invoice', i.inv_no || 'draft', pc(i.status), i.status));
  return out.length ? `<div class="lks">${out.join('')}</div>` : '';
}
function eventLog() {
  const evs = CUR.events;
  if (!evs.length) return '<div class="empty">No updates yet.</div>';
  return `<div class="tw" style="border:0"><table class="lt evl"><thead><tr><th>When (local)</th><th>Update</th><th>Container</th><th>Place</th><th>From</th><th></th></tr></thead><tbody>${evs.map(e => `
<tr class="${e.dup ? 'dup' : ''}${e.classifier !== 'ACT' ? ' est' : ''}"><td class="nw">${esc(fmtAt(e.at))}<span class="sm">${esc(KIND[e.classifier])}</span></td>
<td><b>${esc(e.label)}</b>${e.code ? ` <span class="code">${esc(e.code)}</span>` : ''}${e.note ? `<span class="sm">${esc(e.note)}</span>` : ''}${e.dup ? '<span class="sm">another report of this step is used</span>' : ''}</td>
<td class="mono nw">${esc(e.container_no || (VESSEL.has(e.milestone) ? 'vessel' : 'all'))}</td><td>${placeLine(e) || '—'}</td>
<td>${srcTag(e)}<span class="sm">${esc(ago(e.reported_at))}</span></td>
<td class="n">${e.can_delete ? `<button class="btn btn-s btn-g" data-act="ev-del" data-id="${e.id}" aria-label="Delete this update">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}
function mailCard() {
  const s = CUR.ship, em = CUR.email || { on: false, to: [], events: [], from: 'none' }, evs = CUR.email_events || Object.keys(EV_LABEL);
  const from = { shipment: 'Set for this shipment', customer: "The customer's default settings", none: 'Not set up for this customer yet' }[em.from] || '';
  const sug = em.suggested && !(em.to || []).includes(em.suggested) ? `<button class="btn btn-g btn-s" type="button" data-act="em-sug" data-v="${esc(em.suggested)}">＋ ${esc(em.suggested)} <span class="hint">(from CRM)</span></button>` : '';
  return `<section class="card" id="d-mail"><h2>${'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>'} Customer updates <span class="r"><label class="sw"><input type="checkbox" id="em-on" ${em.on ? 'checked' : ''}><span></span>Send</label></span></h2>
<p class="hint" style="margin:0 0 6px">${esc(from)}${em.from === 'customer' && em.updated_by ? ' · ' + esc(em.updated_by) : ''}</p>
${CUR.email_ready ? '' : '<div class="note warn">Email sending is not connected yet (API &amp; Integrations → Email). Settings are kept; nothing is sent until then.</div>'}
<div class="tk-sub">Send to</div><textarea class="tin" id="em-to" rows="2" placeholder="name@customer.com, ops@customer.com" style="width:100%;text-align:left" aria-label="Send to">${esc((em.to || []).join(', '))}</textarea>${sug}
<div class="tk-sub">Send when</div>${evs.map(k => `<label class="chk sm2"><input type="checkbox" data-em="${k}" ${(em.events || []).includes(k) ? 'checked' : ''}><span>${esc(EV_LABEL[k] || k)}</span></label>`).join('')}
${s.client_id ? `<label class="chk sm2" style="margin-top:6px"><input type="checkbox" id="em-def"><span>Also make this the customer's default <i class="hint">(${esc(s.customer || '')}'s other shipments)</i></span></label>` : ''}
<div class="tbar" style="margin:10px 0 0"><button class="btn btn-p btn-s" data-act="em-save">Save</button><button class="btn btn-s" data-act="em-prev">Preview email</button>${em.from === 'shipment' ? '<button class="btn btn-g btn-s" data-act="em-reset">Use the customer\'s defaults</button>' : ''}</div>
<p class="hint" style="margin:8px 0 0">Emails go out once per update, never between 22:00 and 06:00 New York time. Replies reach the booking's creator or the sales person.</p></section>`;
}
function sentCard() {
  const E = CUR.emails || [];
  const st = e => ({ pending: `<span class="warn-t">waiting</span> · sends ${esc(until(e.send_after))}`, sent: '<span class="ok-t">sent</span>', failed: '<span class="bad-t">failed</span>', not_sent: '<span class="sm in">not sent</span>', cancelled: '<span class="sm in">cancelled</span>' }[e.status] || esc(e.status));
  return `<section class="card"><h2>Emails to the customer</h2>${E.length ? `<ul class="sent">${E.map(e => `<li><b>${esc(tsFmt(e.sent_at || e.send_after || e.created_at))}</b> · ${esc(e.subject || e.kind)}<span class="sm">${(e.to_list || []).length ? 'to ' + esc(e.to_list.join(', ')) + ' · ' : ''}${st(e)}${e.info && e.status !== 'sent' ? ' · ' + esc(e.info) : ''}</span></li>`).join('')}</ul>` : '<p class="hint" style="margin:0">No emails yet.</p>'}</section>`;
}
function etaCard() {
  const sum = CUR.summary, H = sum.eta_history || [];
  if (!H.length && !sum.eta) return '';
  let prev = null;
  const rows = H.map(h => { const d = prev ? dd(prev, h.at) : 0; prev = h.at; return `<tr><td>${esc(tsFmt(h.reported_at).split(',')[0])}</td><td>${esc(SRC[h.source] || h.source)}</td><td class="n mono">${esc(fmtDay(h.at, false))}${d ? ` <span class="${d > 0 ? 'warn-t' : 'ok-t'}">${d > 0 ? '+' : ''}${d}</span>` : ''}</td></tr>`; }).join('');
  const fin = sum.eta?.kind === 'ACT' ? `<tr><td colspan="2"><b>Arrived</b></td><td class="n mono"><b>${esc(fmtDay(sum.eta.at, false))}</b></td></tr>` : '';
  return `<section class="card"><h2>ETA history</h2><table class="lt mini"><thead><tr><th>Reported</th><th>From</th><th class="n">ETA</th></tr></thead><tbody>${rows}${fin}</tbody></table></section>`;
}
function detailsCard() {
  const s = CUR.ship, carOpts = CARS.map(c => `<option value="${esc(c.id)}" ${s.t_carrier_id === c.id ? 'selected' : ''}>${esc(c.name)}${(CUR.track_carriers || []).includes(ckey(c.id)) ? ' · API' : ''}</option>`).join('');
  const fromBk = s.t_carrier_id ? '' : s.carrier ? ` (now: ${s.carrier})` : '';
  const acts = s.status === 'active' ? '<button class="btn btn-s" data-act="st-status" data-s="completed">Mark completed</button><button class="btn btn-s btn-g" data-act="st-status" data-s="stopped">Stop tracking</button>'
    : '<button class="btn btn-s btn-p" data-act="st-status" data-s="active">Restart tracking</button>';
  return `<section class="card"><h2>Tracking details</h2>
<form id="st-form" class="g2" autocomplete="off">
<label class="f full"><span>Carrier</span><select id="st-car"><option value="">From Booking${esc(fromBk)}</option>${carOpts}</select></label>
<label class="f"><span>Carrier booking no.</span><input id="st-bk" value="${esc(s.t_booking_no || '')}" placeholder="${esc(s.t_booking_no ? '' : s.booking_no || 'from Booking')}" maxlength="40"></label>
<label class="f"><span>MBL no.</span><input id="st-mbl" value="${esc(s.t_mbl_no || '')}" placeholder="${esc(s.t_mbl_no ? '' : s.mbl_no || 'from Documentation')}" maxlength="40"></label>
<label class="f"><span>Load port code</span><input id="st-pol" value="${esc(s.pol_code || '')}" placeholder="e.g. USSAV" maxlength="5"></label>
<label class="f"><span>Discharge port code</span><input id="st-pod" value="${esc(s.pod_code || '')}" placeholder="e.g. AEJEA" maxlength="5"></label>
<label class="f full"><span>Note</span><input id="st-note" value="${esc(s.note || '')}" maxlength="300" placeholder="Anything the team should know"></label>
</form><p class="hint" style="margin:6px 0 10px">Leave empty to use what Booking and Documentation say. The carrier is asked with the booking no., then the MBL, then the container numbers.</p>
<div class="tbar" style="margin:0 0 12px"><button class="btn btn-s btn-p" data-act="st-save">Save details</button><span class="sp"></span>${acts}</div>
<div class="kv2"><span>Started</span><b>${s.origin === 'booking' ? 'automatically when the booking was confirmed' : 'by ' + esc(s.created_by || '')} · ${esc(tsFmt(s.created_at))}</b>
<span>Carrier API</span><b>${CUR.carrier_api ? 'connected' : 'not connected <span class="sm in">— an API administrator adds it in API &amp; Integrations → Carriers</span>'}</b>
${s.last_check_at ? `<span>Last check</span><b>${esc(tsFmt(s.last_check_at))} · ${s.last_check_ok === false ? '<span class="bad-t">failed</span>' : '<span class="ok-t">ok</span>'}<span class="sm">${esc(s.last_check_msg || '')}</span></b>` : ''}
${s.status === 'active' && s.next_check_at ? `<span>Next check</span><b>${esc(until(s.next_check_at))}</b>` : ''}</div></section>`;
}
function ctrCard() {
  const U = CUR.summary.units.filter(u => u.container_no);
  return `<section class="card"><h2>Containers <span class="r"><button class="btn btn-s" data-act="ctr-add">＋ Add</button></span></h2>
${U.length ? `<div class="ctrs">${U.map(u => `<span class="ctr"><b>${esc(u.container_no)}</b>${u.size_type ? ' ' + esc(u.size_type) : ''}${u.seal_no ? ` <span class="sm in">seal ${esc(u.seal_no)}</span>` : ''} <span class="sm in">· ${esc((u.sources || []).map(x => CSRC[x] || x).join(', '))}</span>${(u.sources || []).includes('manual') ? `<button class="x" data-act="ctr-del" data-no="${esc(u.container_no)}" aria-label="Remove ${esc(u.container_no)}" title="Remove">✕</button>` : ''}</span>`).join('')}</div>`
    : '<p class="hint" style="margin:0">No container numbers yet. They come from the dock receipt, the B/L or the carrier — or add them here.</p>'}
<p class="hint" style="margin:8px 0 0">Containers on the dock receipts and B/Ls are added automatically.</p></section>`;
}
function renderShip() {
  const s = CUR.ship, sum = CUR.summary, open = (CUR.attention || []).filter(a => !a.handled), done = (CUR.attention || []).filter(a => a.handled);
  const sub = [s.mode, cargo({ containers: sum.units.filter(u => u.container_no).length, mode: s.mode }), s.carrier, s.booking_no ? 'Bkg ' + s.booking_no : '', s.mbl_no ? 'MBL ' + s.mbl_no : '', s.hbl_no ? 'HBL ' + s.hbl_no : '', sum.vessel ? sum.vessel + (sum.voyage ? ' ' + sum.voyage : '') : '',
    [sum.route.pol || sum.route.pol_code, ...sum.route.via, sum.route.pod || sum.route.pod_code].filter(Boolean).join(' → ')].filter(Boolean).join(' · ');
  const it = { ...s, attention: CUR.attention, steps: sum.steps };
  const act = s.status === 'active';
  $('#d-out').innerHTML = `<a class="btn btn-g btn-s" href="#board" style="margin-bottom:6px">← All shipments</a>
<div class="vh" style="margin-bottom:14px"><div><h1><span class="mono">${esc(s.ref)}</span>${s.customer ? ' · ' + esc(s.customer) : ''}</h1><p>${esc(sub)}</p></div>
<div class="hdr-acts">${statusPill(it)}${act && CUR.carrier_api ? `<button class="btn" data-act="check" data-ref="${esc(s.ref)}">↻ Check carrier now</button>` : ''}<button class="btn" data-act="add-ev" data-ref="${esc(s.ref)}">＋ Add update</button><button class="btn" data-act="em-prev">Preview email</button></div></div>
${act ? '' : `<div class="note warn">Tracking is <b>${esc(s.status)}</b>${s.completed_at ? ' since ' + esc(tsFmt(s.completed_at)) : ''}${s.note ? ' — ' + esc(s.note) : ''}. <button class="btn btn-s" data-act="st-status" data-s="active">Restart tracking</button></div>`}
${act && !CUR.carrier_api ? `<div class="note">${s.carrier ? `No track &amp; trace connection for <b>${esc(s.carrier)}</b>` : 'No carrier on this shipment yet'} — updates come from Booking, Dock Receipt and staff.${s.carrier ? ' An API administrator can connect the carrier in API &amp; Integrations → Carriers.' : ' Choose the carrier under Tracking details.'}</div>` : ''}
${linkChips()}
${open.length || done.length ? `<section class="card" style="margin-bottom:16px"><h2>Needs attention <span class="r hint">${open.length} open${done.length ? ` · ${done.length} handled` : ''}</span></h2>${[...open, ...done].map(a => attCard(a, s, false)).join('')}</section>` : ''}
<div class="det"><div class="mainc">${routeCard()}
<section class="card"><h2><span class="num">2</span>Container moves <span class="r hint">times are local to the place</span></h2><div id="d-tabs"></div><div id="d-tl"></div></section>
<section class="card"><h2><span class="num">3</span>All updates <span class="r hint">${plural(CUR.events.length, 'update')} · newest first</span></h2>${eventLog()}</section></div>
<div class="side">${mailCard()}${sentCard()}${etaCard()}${ctrCard()}${detailsCard()}</div></div>`;
  renderTimeline();
  const P = ['#st-pol', '#st-pod'];
  if (window.LocPick) P.forEach(sel => LocPick.attach($(sel), { kind: 'port', onPick: (x, inp) => { inp.value = x.unlocode; } }));
}

/* ---------------- dialogs ---------------- */
function modalEvent(ref, ms) {
  const C = CUR && CUR.ship.ref === ref ? CUR : null;
  const steps = C ? C.summary.steps.map(s => s.k) : ['EMPTY_OUT', 'GATE_IN', 'LOADED', 'DEPARTED', 'ARRIVED', 'DISCHARGED', 'PICKED_UP', 'DELIVERED', 'EMPTY_RETURNED'];
  const lab = Object.fromEntries((C?.milestones || []).map(m => [m.k, m.label]));
  const L = k => lab[k] || EV_LABEL[k] || k;
  const others = ['WAREHOUSE', 'TRANSSHIP', 'ROLLED', 'OTHER'].filter(k => !steps.includes(k));
  const units = C ? C.summary.units.filter(u => u.container_no) : [];
  const next = C ? (C.summary.next?.k || steps[0]) : steps[0];
  const T = TODAY();
  modal(`Add an update · ${ref}`, `<form id="ev-form" class="g2" autocomplete="off">
<label class="f full"><span>What happened</span><select id="ev-ms"><optgroup label="Milestones">${steps.map(k => `<option value="${k}" ${k === (ms || next) ? 'selected' : ''}>${esc(L(k))}</option>`).join('')}</optgroup><optgroup label="Other">${others.map(k => `<option value="${k}">${esc(k === 'OTHER' ? 'Something else…' : k === 'ROLLED' ? 'Rolled to another vessel' : L(k))}</option>`).join('')}</optgroup></select></label>
<div class="f full"><span>Actual or expected?</span><div class="seg" role="radiogroup"><button type="button" class="on" data-cls="ACT" role="radio" aria-checked="true">It happened</button><button type="button" data-cls="EST" role="radio" aria-checked="false">Expected (estimate)</button></div></div>
<label class="f"><span>Date</span><input type="date" id="ev-date" value="${T}" max="${T}"></label>
<label class="f"><span>Time <small class="hint">local, optional</small></span><input type="time" id="ev-time"></label>
<div class="f full" id="ev-ctrs-w"><span>Containers</span>${units.length ? `<label class="chk sm2"><input type="checkbox" id="ev-all" checked><span>All ${units.length} containers</span></label><div class="ctrs" id="ev-ctrs" hidden>${units.map(u => `<label class="chk sm2"><input type="checkbox" data-ctr="${esc(u.container_no)}" checked><span class="mono">${esc(u.container_no)}</span></label>`).join('')}</div>` : ''}
<input class="tin" id="ev-new" placeholder="${units.length ? 'Another container no. (optional)' : 'Container no., e.g. MSCU1234566 — optional'}" style="text-align:left;margin-top:6px"></div>
<p class="hint full" id="ev-vessel-h" hidden>Vessel moves apply to every container.</p>
<label class="f"><span>Port / place</span><input id="ev-loc" placeholder="Type 2+ letters, e.g. Savannah"></label>
<label class="f"><span>Terminal or depot <small class="hint">optional</small></span><input id="ev-place" maxlength="120" placeholder="e.g. Garden City Terminal"></label>
<label class="f" data-for="vessel"><span>Vessel</span><input id="ev-vessel" maxlength="80"></label>
<label class="f" data-for="vessel"><span>Voyage</span><input id="ev-voyage" maxlength="30"></label>
<label class="f full" data-for="label"><span id="ev-label-t">What happened</span><input id="ev-label" maxlength="100"></label>
<label class="f full"><span>Note <small class="hint">optional</small></span><input id="ev-note" maxlength="300"></label>
<p class="bad-t full" id="ev-err" hidden></p></form>`,
  '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="ev-save">Save update</button>', { kind: 'event', ref, cls: 'ACT', force: false });
  if (window.LocPick) LocPick.attach($('#ev-loc'), { kind: 'any' });
  evFields();
}
function evFields() {
  const ms = $('#ev-ms')?.value; if (!ms) return;
  const vessel = ['LOADED', 'DEPARTED', 'ARRIVED', 'TRANSSHIP', 'ROLLED'].includes(ms), vmove = VESSEL.has(ms) || ms === 'ROLLED';
  $$('#ev-form [data-for="vessel"]').forEach(x => x.hidden = !vessel);
  $$('#ev-form [data-for="label"]').forEach(x => x.hidden = !(ms === 'OTHER' || ms === 'ROLLED'));
  $('#ev-label-t').textContent = ms === 'ROLLED' ? 'What changed (optional) — e.g. Moved to MSC ANYA 650E' : 'What happened';
  $('#ev-ctrs-w').hidden = vmove; $('#ev-vessel-h').hidden = !vmove;
  if ($('#ev-ctrs')) $('#ev-ctrs').hidden = $('#ev-all').checked;
  const est = M?.cls === 'EST', d = $('#ev-date'); if (est) d.removeAttribute('max'); else d.max = TODAY();
}
const locParts = v => { const m = /\(([A-Z]{2}[A-Z0-9]{3})\)\s*$/.exec(v || ''), c = /^[A-Za-z]{2}[A-Za-z0-9]{3}$/.test((v || '').trim()) ? v.trim().toUpperCase() : null; return { code: m ? m[1] : c, name: m ? v.replace(/\s*\([A-Z0-9]{5}\)\s*$/, '').trim() : c ? '' : (v || '').trim() }; };
async function saveEvent() {
  const ms = $('#ev-ms').value, err = $('#ev-err'), loc = locParts($('#ev-loc').value);
  let ctrs = [];
  if (!VESSEL.has(ms) && ms !== 'ROLLED') {
    const all = !$('#ev-ctrs') || $('#ev-all').checked, extra = $('#ev-new').value.trim();
    if (!all) ctrs = $$('#ev-ctrs [data-ctr]').filter(x => x.checked).map(x => x.dataset.ctr);
    else if (extra && $('#ev-ctrs')) ctrs = $$('#ev-ctrs [data-ctr]').map(x => x.dataset.ctr);   // "all" + one more: name them all
    if (extra) ctrs.push(extra);                                                                   // otherwise "all" = one update for the whole shipment
    if ($('#ev-ctrs') && !$('#ev-all').checked && !ctrs.length) { err.hidden = false; err.textContent = 'Tick at least one container'; return; }
  }
  const body = { milestone: ms, classifier: M.cls, date: $('#ev-date').value, time: $('#ev-time').value, containers: ctrs, location: loc.code || '', place: $('#ev-place').value.trim() || loc.name,
    vessel: $('#ev-vessel').value, voyage: $('#ev-voyage').value, label: $('#ev-label').value, note: $('#ev-note').value, force: M.force };
  const btn = $('[data-act="ev-save"]'); btn.disabled = true;
  try { await api('POST', `/tracking/${enc(M.ref)}/events`, body); const ref = M.ref; closeModal(); toast('Update saved', 'ok'); refreshAfter(ref); }
  catch (e) { err.hidden = false; err.textContent = e.message; if (e.body?.check_digit) { M.force = true; btn.textContent = 'Save anyway'; } }
  finally { btn.disabled = false; }
}
function modalCtr() {
  modal(`Add a container · ${CUR.ship.ref}`, `<form id="ct-form" class="g3" autocomplete="off"><label class="f full"><span>Container no.</span><input id="ct-no" placeholder="e.g. MSCU1234566" maxlength="14" style="text-transform:uppercase"></label>
<label class="f"><span>Size / type</span><select id="ct-size"><option value="">—</option>${EQ.map(e => `<option>${e}</option>`).join('')}</select></label><label class="f"><span>Seal no. <small class="hint">optional</small></span><input id="ct-seal" maxlength="30"></label>
<p class="bad-t full" id="ct-err" hidden></p></form><p class="hint" style="margin:8px 0 0">The carrier is asked for this container at the next check.</p>`,
  '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="ct-save">Add container</button>', { kind: 'ctr', ref: CUR.ship.ref, force: false });
}
async function saveCtr() {
  const err = $('#ct-err'), btn = $('[data-act="ct-save"]'); btn.disabled = true;
  try { await api('POST', `/tracking/${enc(M.ref)}/containers`, { container_no: $('#ct-no').value, size_type: $('#ct-size').value, seal_no: $('#ct-seal').value, force: M.force }); const ref = M.ref; closeModal(); toast('Container added', 'ok'); refreshAfter(ref); }
  catch (e) { err.hidden = false; err.textContent = e.message; if (e.body?.check_digit) { M.force = true; btn.textContent = 'Add anyway'; } }
  finally { btn.disabled = false; }
}
function modalTrack(ref) {
  modal('Track a shipment', `<p class="hint" style="margin:0 0 12px">Confirmed sea bookings are tracked automatically. Use this for a job booked outside the Booking module — an import, a co-loader's shipment, a booking made by phone.</p>
<form id="tr-form" class="g2" autocomplete="off"><label class="f"><span>MGL Ref</span><input id="tr-ref" placeholder="e.g. MGL-2026-01057" value="${esc(ref || '')}" style="text-transform:uppercase"></label>
<label class="f"><span>Carrier</span><select id="tr-car"><option value="">From Booking / not known</option>${CARS.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
<label class="f"><span>Carrier booking no. <small class="hint">optional</small></span><input id="tr-bk" maxlength="40"></label><label class="f"><span>MBL no. <small class="hint">optional</small></span><input id="tr-mbl" maxlength="40"></label>
<label class="f full"><span>Container numbers <small class="hint">optional — comma or space separated</small></span><textarea class="tin" id="tr-ctrs" rows="2" style="text-align:left;width:100%"></textarea></label>
<p class="bad-t full" id="tr-err" hidden></p></form>`,
  '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="tr-save">Start tracking</button>', { kind: 'track' });
}
async function saveTrack() {
  const err = $('#tr-err'), ref = $('#tr-ref').value.trim().toUpperCase(), car = $('#tr-car').value, c = CARS.find(x => x.id === car);
  if (!ref) { err.hidden = false; err.textContent = 'Enter the MGL Ref'; return; }
  try {
    await api('POST', '/tracking', { mgl_ref: ref, carrier_id: car, carrier_name: c ? c.name : '', booking_no: $('#tr-bk').value, mbl_no: $('#tr-mbl').value, containers: $('#tr-ctrs').value });
    closeModal(); toast('Tracking started', 'ok'); LIST = null; CLOSED = {}; go(ref);
  } catch (e) { if (e.status === 409) { closeModal(); toast('Already tracked — here it is'); go(ref); return; } err.hidden = false; err.textContent = e.message; }
}
async function modalPreview(ref, kind) {
  const evs = (CUR?.email_events) || Object.keys(EV_LABEL);
  let p; try { p = await api('GET', `/tracking/${enc(ref)}/email-preview${kind ? '?kind=' + enc(kind) : ''}`); } catch (e) { toast(e.message, 'err'); return; }
  modal('Customer email — preview', `<label class="f" style="margin-bottom:10px"><span>Email for</span><select id="pv-kind">${evs.map(k => `<option value="${k}" ${k === p.kind ? 'selected' : ''}>${esc(EV_LABEL[k] || k)}</option>`).join('')}</select></label>
<div class="mailmeta"><div><span>To</span>${p.to?.length ? esc(p.to.join(', ')) : '<i class="hint">nobody yet — add the customer\'s address under Customer updates</i>'}</div><div><span>Subject</span><b>${esc(p.subject)}</b></div></div><div class="mail">${esc(p.text)}</div>`,
  '<button class="btn" data-act="close">Close</button>', { kind: 'preview', ref });
}

/* ---------------- customer email defaults ---------------- */
function renderReady() { $('#e-ready').innerHTML = LIST && !LIST.email_ready ? '<div class="note warn">Email sending is not connected yet — an API administrator connects the mailbox in API &amp; Integrations → Email. Settings saved here are kept and used once it is.</div>' : ''; }
let custT = 0;
async function loadCusts() {
  renderReady(); if (!LIST) loadList(true);
  try { CUSTS = await api('GET', '/tracking/customers?q=' + enc($('#e-q').value.trim())); } catch (e) { $('#e-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const I = CUSTS.items;
  $('#e-count').textContent = plural(I.length, 'customer');
  $('#e-out').innerHTML = I.length ? `<table class="lt" style="min-width:760px"><thead><tr><th>Customer</th><th class="n">Active shipments</th><th>Emails</th><th>Send to</th><th>Updates</th><th></th></tr></thead><tbody>${I.map(c => `
<tr><td><b>${esc(c.company)}</b>${c.updated_by ? `<span class="sm">changed by ${esc(c.updated_by)} · ${esc(tsFmt(c.updated_at))}</span>` : ''}</td><td class="n">${c.active || 0}</td>
<td>${c.email_on == null ? '<span class="sm in">not set up</span>' : c.email_on ? pill('ok', '✓', 'On') : pill('', '■', 'Off')}</td>
<td>${(c.email_to || []).length ? esc(c.email_to.join(', ')) : c.suggested ? `<span class="sm in">suggested: ${esc(c.suggested)}</span>` : '—'}</td>
<td><span class="sm in">${c.email_events ? esc(c.email_events.map(k => EV_LABEL[k] || k).join(' · ')) : ''}</span></td>
<td class="n"><button class="btn btn-s" data-act="cust-edit" data-id="${c.id}">${c.email_on == null ? 'Set up' : 'Edit'}</button></td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">No customers with jobs found.</div>';
}
function modalCust(id) {
  const c = CUSTS.items.find(x => String(x.id) === String(id)); if (!c) return;
  const evs = CUSTS.events, on = c.email_on ?? true, to = (c.email_to || []).length ? c.email_to : c.suggested ? [c.suggested] : [], sel = c.email_events || CUSTS.defaults;
  modal(`Tracking emails · ${c.company}`, `<label class="sw" style="margin-bottom:10px"><input type="checkbox" id="cu-on" ${on ? 'checked' : ''}><span></span>Send tracking emails to this customer</label>
<label class="f"><span>Send to <small class="hint">up to 10 addresses, comma separated</small></span><textarea class="tin" id="cu-to" rows="2" style="text-align:left;width:100%">${esc(to.join(', '))}</textarea></label>
${!(c.email_to || []).length && c.suggested ? '<p class="hint" style="margin:4px 0 0">Filled in from the CRM — check it before saving.</p>' : ''}
<div class="tk-sub">Send when</div>${evs.map(k => `<label class="chk sm2"><input type="checkbox" data-cu="${k}" ${sel.includes(k) ? 'checked' : ''}><span>${esc(EV_LABEL[k] || k)}</span></label>`).join('')}
<p class="hint" style="margin:8px 0 0">Used for every shipment of ${esc(c.company)} unless a shipment has its own settings.</p><p class="bad-t" id="cu-err" hidden></p>`,
  '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="cu-save">Save</button>', { kind: 'cust', id: c.id });
}
async function saveCust() {
  const err = $('#cu-err');
  try { await api('PUT', '/tracking/customers/' + M.id, { email_on: $('#cu-on').checked, email_to: $('#cu-to').value, email_events: $$('[data-cu]').filter(x => x.checked).map(x => x.dataset.cu) }); closeModal(); toast('Saved', 'ok'); loadCusts(); LIST = null; loadList(true); }
  catch (e) { err.hidden = false; err.textContent = e.message; }
}

/* ---------------- actions ---------------- */
async function refreshAfter(ref) { LIST = null; CLOSED = {}; if (view === 'ship' && curRef === ref) await loadShip(ref, true); else loadList(true); }
async function setHandled(ref, key, on) {
  try { await api('POST', `/tracking/${enc(ref)}/handled`, { key, on }); toast(on ? 'Marked as handled' : 'Open again', 'ok'); } catch (e) { toast(e.message, 'err'); return; }
  await loadList(true); if (view === 'ship' && curRef === ref) loadShip(ref, true);
}
async function checkNow(ref, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  try { const r = await api('POST', `/tracking/${enc(ref)}/check`); toast(r.message || (r.ok ? 'Checked' : 'Check failed'), r.ok ? 'ok' : 'err'); }
  catch (e) { toast(e.message, 'err'); }
  await refreshAfter(ref);
}
async function saveMail(reset) {
  const ref = CUR.ship.ref, body = reset ? { email_set: false } : { email_set: true, email_on: $('#em-on').checked, email_to: $('#em-to').value, email_events: $$('[data-em]').filter(x => x.checked).map(x => x.dataset.em), save_default: !!$('#em-def')?.checked };
  try { await api('PUT', '/tracking/' + enc(ref), body); toast(reset ? "Using the customer's defaults" : body.save_default ? "Saved — also the customer's default" : 'Saved for this shipment', 'ok'); refreshAfter(ref); }
  catch (e) { toast(e.message, 'err'); }
}
async function saveDetails() {
  const ref = CUR.ship.ref, car = $('#st-car').value, c = CARS.find(x => x.id === car);
  const body = { carrier_id: car, carrier_name: c ? c.name : '', booking_no: $('#st-bk').value, mbl_no: $('#st-mbl').value, pol_code: $('#st-pol').value.trim(), pod_code: $('#st-pod').value.trim(), note: $('#st-note').value };
  try { await api('PUT', '/tracking/' + enc(ref), body); toast('Saved', 'ok'); refreshAfter(ref); } catch (e) { toast(e.message, 'err'); }
}
async function setStatus(st) {
  const ref = CUR.ship.ref;
  if (st === 'stopped' && !confirm(`Stop tracking ${ref}? No more carrier checks or customer emails. You can restart it later.`)) return;
  if (st === 'completed' && !confirm(`Mark ${ref} as completed? It moves to "Completed & stopped".`)) return;
  try { await api('PUT', '/tracking/' + enc(ref), { status: st }); toast(st === 'active' ? 'Tracking restarted' : st === 'stopped' ? 'Tracking stopped' : 'Marked completed', 'ok'); refreshAfter(ref); } catch (e) { toast(e.message, 'err'); }
}
function exportXlsx() {
  if (!LIST) return;
  const rows = boardRows().filter(it => inSeg(it, F.seg));
  const head = ['MGL Ref', 'Customer', 'Mode', 'Carrier', 'Booking no.', 'MBL', 'HBL', 'Load port', 'Discharge port', 'Vessel', 'Voyage', 'Progress', 'ETD', 'ETD is', 'ETA', 'ETA is', 'ETA moved (days)', 'Containers', 'Needs attention', 'Customer emails', 'Last update'];
  const data = rows.map(it => [it.ref, it.customer || '', it.mode || '', it.carrier || '', it.booking_no || '', it.mbl_no || '', it.hbl_no || '', it.pol_code || it.pol || '', it.pod_code || it.pod || '', it.vessel || '', it.voyage || '',
    progressText(it), it.etd ? it.etd.at.slice(0, 10) : '', it.etd ? KIND[it.etd.kind] : '', it.eta ? it.eta.at.slice(0, 10) : '', it.eta ? KIND[it.eta.kind] : '', it.eta_slip || 0, it.containers || 0,
    openAtt(it).map(a => a.text).join(' | '), it.email_on ? 'on' : 'off', it.last_update ? tsFmt(it.last_update) : '']);
  const blob = XLSXLite.writeXLSX([{ name: 'Shipments', rows: [head, ...data], widths: head.map(h => Math.max(12, Math.min(36, h.length + 4))) }]);
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `MGL_Shipment_Tracking_${TODAY()}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

/* ---------------- one listener per event type ---------------- */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act],[data-seg],[data-kpi],[data-go-ref],[data-u],[data-cs],[data-cls],tr[data-ref]'); if (!t) return;
  const a = t.dataset.act;
  if (t.matches('tr[data-ref]')) { if (!e.target.closest('a,button')) go(t.dataset.ref); return; }
  if (t.dataset.goRef) return go(t.dataset.goRef);
  if (t.dataset.seg) { F.seg = t.dataset.seg; return renderBoard(); }
  if (t.dataset.kpi) { F.seg = t.dataset.kpi; renderBoard(); $('#b-seg').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  if (t.dataset.u) { utab = +t.dataset.u; return renderTimeline(); }
  if (t.dataset.cs) { CF.s = t.dataset.cs; return loadClosed(); }
  if (t.dataset.cls && M?.kind === 'event') { M.cls = t.dataset.cls; $$('#ev-form [data-cls]').forEach(b => { b.classList.toggle('on', b === t); b.setAttribute('aria-checked', b === t); }); return evFields(); }
  switch (a) {
    case 'close': return closeModal();
    case 'track-new': return modalTrack();
    case 'track-start': return modalTrack(t.dataset.ref);
    case 'export': return exportXlsx();
    case 'handled': return setHandled(t.dataset.ref, t.dataset.key, t.dataset.on === '1');
    case 'check': return checkNow(t.dataset.ref, t);
    case 'add-ev': return (async () => { const ref = t.dataset.ref; if (!CUR || CUR.ship.ref !== ref) { try { CUR = await api('GET', '/tracking/' + enc(ref)); } catch (er) { return toast(er.message, 'err'); } } modalEvent(ref, t.dataset.ms); })();
    case 'ev-save': return saveEvent();
    case 'ev-del': return (async () => { if (!confirm('Delete this update?')) return; try { await api('DELETE', `/tracking/${enc(CUR.ship.ref)}/events/${t.dataset.id}`); toast('Deleted', 'ok'); refreshAfter(CUR.ship.ref); } catch (er) { toast(er.message, 'err'); } })();
    case 'ctr-add': return modalCtr();
    case 'ct-save': return saveCtr();
    case 'ctr-del': return (async () => { if (!confirm(`Remove container ${t.dataset.no} from this shipment?`)) return; try { await api('DELETE', `/tracking/${enc(CUR.ship.ref)}/containers/${enc(t.dataset.no)}`); toast('Removed', 'ok'); refreshAfter(CUR.ship.ref); } catch (er) { toast(er.message, 'err'); } })();
    case 'tr-save': return saveTrack();
    case 'em-sug': { const el = $('#em-to'), v = t.dataset.v; el.value = [el.value.trim(), v].filter(Boolean).join(', '); t.remove(); if (!$('#em-on').checked) $('#em-on').checked = true; return; }
    case 'em-save': return saveMail(false);
    case 'em-reset': return saveMail(true);
    case 'em-prev': return modalPreview(CUR.ship.ref);
    case 'st-save': return saveDetails();
    case 'st-status': return setStatus(t.dataset.s);
    case 'cust-edit': return modalCust(t.dataset.id);
    case 'cu-save': return saveCust();
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'b-cus') { F.cus = t.value; renderBoard(); }
  else if (t.id === 'b-car') { F.car = t.value; renderBoard(); }
  else if (t.id === 'b-mode') { F.mode = t.value; renderBoard(); }
  else if (t.id === 'a-all') renderAtt();
  else if (t.id === 'ev-ms' || t.id === 'ev-all') evFields();
  else if (t.id === 'pv-kind' && M?.kind === 'preview') modalPreview(M.ref, t.value);
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'b-q') { F.q = t.value; renderBoard(); }
  else if (t.id === 'c-q') { CF.q = t.value; renderClosed(); }
  else if (t.id === 'e-q') { clearTimeout(custT); custT = setTimeout(loadCusts, 300); }
});
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'ev-form') saveEvent(); else if (e.target.id === 'st-form') saveDetails(); else if (e.target.id === 'tr-form') saveTrack(); else if (e.target.id === 'ct-form') saveCtr(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#modal').classList.contains('open')) return closeModal();
  if (e.key === 'Enter' && e.target.matches?.('tr[data-ref]')) go(e.target.dataset.ref);
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
window.addEventListener('hashchange', route);

/* ---------------- carrier checks and customer emails while the page is open (the daily cron covers the rest) ---------------- */
async function bgRefresh() {
  if (document.hidden) return;
  try { const r = await api('POST', '/tracking/refresh'); if (r && (r.checked || r.queued || r.sent)) { if (view === 'ship' && curRef && !M) loadShip(curRef, true); else if (view === 'board' || view === 'attention') loadList(true); } } catch (e) { /* the next round tries again */ }
}

/* ======================= boot ======================= */
(function boot() {
  $('#who').innerHTML = `<b>${esc(ME.name || '')}</b><small>${esc([ME.role_label, ME.team || ''].filter(Boolean).join(' · '))}</small>`;
  route();
  if (view !== 'board' && view !== 'attention') loadList(true);   // nav counts
  setTimeout(bgRefresh, 2000); setInterval(bgRefresh, 15 * 60e3);
  setInterval(() => { if (!document.hidden && (view === 'board' || view === 'attention') && !M) loadList(true); }, 5 * 60e3);
})();
})();
