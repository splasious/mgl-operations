'use strict';
/* Rate Search & History — one shared rate library for every MGL team (USD).
 * Search: contract + spot rates on a lane, plus past MGL quotes; pick up to 3 and open a new quotation with them.
 * Add rates: upload a contract sheet (Excel / CSV matched automatically, PDF / photo read by the AI assistant) or save a spot quote.
 * No inline event handlers anywhere (strict CSP): one delegated listener per event type. */
(() => {
const ME = window.MGL_ME || {}, DATA = window.MGL_DATA || { carriers: [], charges: {} };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 5000); }
function modal(title, body, foot) { $('#m-t').textContent = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot || '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); }
const closeModal = () => $('#modal').classList.remove('open');
async function api(method, path, body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/login.html'; throw new Error('Please sign in'); }
  if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; throw e; } return j;
}
const ai = (task, payload) => api('POST', '/ai', { task, payload });

/* ---------------- reference data ---------------- */
const EQ = ['20GP', '40GP', '40HC', '45HC', '20RF', '40RH', '20OT', '40OT', '20FR', '40FR', 'LCL'];
const EQ_LABEL = { '20GP': "20' Dry", '40GP': "40' Dry", '40HC': "40' High Cube", '45HC': "45' High Cube", '20RF': "20' Reefer", '40RH': "40' Reefer HC", '20OT': "20' Open Top", '40OT': "40' Open Top", '20FR': "20' Flat Rack", '40FR': "40' Flat Rack", LCL: 'LCL (per W/M)' };
const SRC = { contract: 'Contract', spot: 'Spot', history: 'Past MGL rate' };
const COLOR = { contract: '#257de0', spot: '#f47230', history: '#00b894' };   // validated categorical set (CVD-safe, all pairs)
const CARS = DATA.carriers || [];
/* public websites of the main ocean carriers; a portal address saved in Booking → Carriers replaces these */
const LINKS = { maersk: 'https://www.maersk.com/', msc: 'https://www.msc.com/', cma: 'https://www.cma-cgm.com/', hapag: 'https://www.hapag-lloyd.com/', one: 'https://www.one-line.com/',
  evergreen: 'https://www.evergreen-line.com/', cosco: 'https://lines.coscoshipping.com/', hmm: 'https://www.hmm21.com/', yangming: 'https://www.yangming.com/', zim: 'https://www.zim.com/',
  wanhai: 'https://www.wanhai.com/', pil: 'https://www.pilship.com/', seaboard: 'https://www.seaboardmarine.com/', crowley: 'https://www.crowley.com/', kingocean: 'https://www.kingocean.com/', matson: 'https://www.matson.com/' };
let PORTAL = {};

/* ---------------- small helpers ---------------- */
const pad = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const tOf = iso => Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z');
const daysTo = iso => iso ? Math.round((tOf(iso) - tOf(todayISO())) / 864e5) : null;
const fmtD = (iso, y = true) => iso ? new Date(tOf(iso)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y ? { year: 'numeric' } : {}), timeZone: 'UTC' }) : '';
const fmtMon = iso => iso ? new Date(tOf(iso)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const fmtTS = ts => ts ? new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : '';
const usd = v => v == null || v === '' || isNaN(v) ? '—' : '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const num = v => { if (typeof v === 'number') return isFinite(v) ? v : null; const s = String(v ?? '').replace(/usd|us\$|\$|,|\s/gi, ''); return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : null; };
const int = v => { const m = /\d+/.exec(String(v ?? '')); const x = m ? parseInt(m[0], 10) : null; return x && x < 400 ? x : null; };
const str = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const isIncl = v => /\b(incl|included|inclusive|inc|including)\b/i.test(String(v ?? ''));
const norm = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function toISO(v) {
  const s = str(v); if (!s) return ''; let m, y, mo, d;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s))) [mo, d, y] = [+m[1], +m[2], +m[3]];          // US: 12/31/2026
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(s))) [d, mo, y] = [+m[1], +m[2], +m[3]];          // 31.12.2026
  else if ((m = /^(\d{1,2})[-\s]([a-z]{3})[a-z]*\.?[-\s,]+(\d{2,4})$/i.exec(s))) [d, mo, y] = [+m[1], MON[m[2].toLowerCase()], +m[3]];   // 31-Dec-2026
  else if ((m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s))) [mo, d, y] = [MON[m[1].toLowerCase()], +m[2], +m[3]];          // Dec 31, 2026
  else if (/^\d{5}$/.test(s)) return new Date(Math.round((+s - 25569) * 864e5)).toISOString().slice(0, 10);                               // Excel serial
  else return '';
  if (y < 100) y += 2000;
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100 ? `${y}-${pad(mo)}-${pad(d)}` : '';
}
const ISO6346 = { '22G1': '20GP', '22G0': '20GP', '42G1': '40GP', '42G0': '40GP', '45G1': '40HC', '45G0': '40HC', 'L5G1': '45HC', '22R1': '20RF', '45R1': '40RH', '42R1': '40RH', '22U1': '20OT', '42U1': '40OT', '22P1': '20FR', '42P1': '40FR' };
function normEq(v) {
  const raw = String(v ?? '').toUpperCase().trim(); if (!raw) return '';
  if (ISO6346[raw]) return ISO6346[raw];
  const s = raw.replace(/[\s'’`"\-_.]|FT|FEET|FOOT/g, '');
  if (/LCL|CBM|W\/?M/.test(s)) return 'LCL';
  if (/^(HC|HQ|HIGHCUBE)$/.test(s)) return '40HC';
  const size = (/^(20|40|45)/.exec(s) || [])[1]; if (!size) return '';
  const rest = s.slice(2);
  if (/^(RF|RH|RE|REEFER|RQ|HR|HCRF|RFHC|NOR|HCREEFER)/.test(rest)) return size === '20' ? '20RF' : '40RH';
  if (/^(OT|OPENTOP|OH)/.test(rest)) return size === '20' ? '20OT' : '40OT';
  if (/^(FR|FLAT|PL|FC)/.test(rest)) return size === '20' ? '20FR' : '40FR';
  if (/^(HC|HQ|HCUBE|HIGH)/.test(rest)) return size === '20' ? '' : size === '45' ? '45HC' : '40HC';
  if (rest === '' || /^(GP|DV|DC|ST|SD|DRY|STD|STANDARD|BOX|G)/.test(rest)) return size === '45' ? '45HC' : size + 'GP';
  return '';
}
/* a port field: "Newark, NJ (USEWR)" from the list, a typed UN/LOCODE "USEWR", or a 2-letter country code "US" */
function portOf(v) {
  const s = str(v); if (!s) return null;
  let m = /\(([A-Z]{2}[A-Z0-9]{3})\)$/.exec(s);
  if (m) return { code: m[1], label: s, name: s.replace(/\s*\([^)]*\)$/, '').replace(/,\s*[A-Z]{2}$/, '') };
  if (/^[A-Za-z]{2}$/.test(s)) return { code: s.toUpperCase(), country: true, name: '' };
  if (/^[A-Z]{2}\s?[A-Z0-9]{3}$/.test(s)) return { code: s.replace(/\s/, ''), name: '' };
  return { bad: true };
}
const surTxt = list => (list || []).map(s => s.included ? `${s.code} incl.` : `${s.code} ${usd(s.amount)}`).join(' · ') || '—';
const freeTxt = r => (r.free_days_origin == null && r.free_days_dest == null) ? '—' : `${r.free_days_origin ?? '—'} / ${r.free_days_dest ?? '—'} days`;
const laneTxt = r => `${r.pol || ''}${r.pol ? '' : esc(r.pol_name || '?')} → ${r.pod || ''}${r.pod ? '' : esc(r.pod_name || '?')}`;
const codeChip = (code, name) => code ? `<span class="code" title="${esc(name || '')}">${esc(code)}</span>` : `<span class="hint">${esc(name || '?')}</span>`;
const refOf = r => r.source === 'history' ? `MGL quote · ${fmtMon(r.quote_date)}` : r.source === 'spot' ? (r.contract_no ? 'Spot quote ' + r.contract_no : 'Spot quote') : r.contract_no ? 'Contract ' + r.contract_no : 'Contract';
const sheetRef = s => s.kind === 'spot' ? (s.contract_no ? 'Spot quote ' + s.contract_no : 'Spot quote') : 'Contract ' + (s.contract_no || '');
const byOf = r => [r.created_name, r.created_team, r.source === 'history' ? '' : fmtTS(r.created_at)].filter(Boolean).join(' · ');
function validCell(r) {
  if (r.source === 'history') return `<span class="hint">quoted ${esc(fmtD(r.quote_date))}</span>`;
  if (r.status === 'replaced') return '<span class="pill">Replaced</span>';
  if (!r.valid_to) return '<span class="hint">no end date</span>';
  const d = daysTo(r.valid_to);
  if (d < 0) return `<span class="pill bad">Expired ${esc(fmtD(r.valid_to, false))}</span>`;
  if (r.expired) return `<span class="pill bad">Ends ${esc(fmtD(r.valid_to, false))}</span><span class="sm">before cargo is ready</span>`;
  return `<span class="pill ${d <= 7 ? 'warn' : 'ok'}">${esc(fmtD(r.valid_to, false))}${d <= 7 ? ' · ' + (d === 0 ? 'today' : d + (d === 1 ? ' day' : ' days')) : ''}</span>`;
}
const carrierName = id => (CARS.find(c => c.id === id) || {}).name || id;
function carrierSel(id, cur) {
  return `<select class="tin" id="${id}" style="text-align:left"><option value="">— choose the carrier —</option>${CARS.map(c => `<option value="${esc(c.id)}" ${c.id === cur ? 'selected' : ''}>${esc(c.name)} — ${esc(c.full)}</option>`).join('')}<option value="__other" ${cur === '__other' ? 'selected' : ''}>Other carrier…</option></select>`;
}
function carrierOf(sel, other) {
  if (sel === '__other') { const n = str(other); if (!n) return null; return { id: n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'other', name: n.slice(0, 80) }; }
  const c = CARS.find(x => x.id === sel); return c ? { id: c.id, name: c.name } : null;
}
const matchCarrier = name => { const n = norm(name); if (!n) return ''; const c = CARS.find(x => norm(x.name) === n || norm(x.full) === n) || CARS.find(x => n.includes(norm(x.name)) || norm(x.full).includes(n)); return c ? c.id : ''; };
const readB64 = file => new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = () => bad(new Error('Could not read the file')); fr.readAsDataURL(file); });
const FILE_OK = { 'application/pdf': 'pdf', 'image/png': 'image', 'image/jpeg': 'image', 'image/webp': 'image', 'image/gif': 'image' };

/* opened from a quotation with "Find rates": /rates.html?for=MGL-…&pol=…&pod=…&por=…&fnd=…&eq=40HC&date=…#search */
const FOR = (() => {
  const u = new URLSearchParams(location.search), ref = str(u.get('for')).slice(0, 40), g = k => str(u.get(k)).slice(0, 120);
  return /^[A-Za-z0-9][A-Za-z0-9._\/-]*$/.test(ref) ? { ref, pol: g('pol'), pod: g('pod'), por: g('por'), fnd: g('fnd'), eq: g('eq').toUpperCase(), date: g('date') } : null;
})();

/* ---------------- views ---------------- */
const VIEWS = ['search', 'history', 'library', 'expiring', 'upload', 'spot'];
let view = 'search';
function show(v) {
  if (!VIEWS.includes(v)) v = 'search'; view = v;
  $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('.nav a[data-v]').forEach(a => a.classList.toggle('act', a.dataset.v === v));
  if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
  ({ library: rLibrary, expiring: rExpiring, upload: rUpload, spot: rSpot }[v] || (() => {}))();
  window.scrollTo(0, 0);
}

/* ======================= SEARCH ======================= */
let RES = null; const SEL = new Map();
async function doSearch() {
  const pol = portOf($('#s-pol').value), pod = portOf($('#s-pod').value);
  if (pol?.bad || pod?.bad) return toast('Pick the port from the list — or type a UN/LOCODE such as USEWR, or a country code such as US', 'err');
  const por = str($('#s-por').value), fnd = str($('#s-fnd').value);
  if (!pol && !pod && !por && !fnd) return toast('Choose the destination port (and the origin, if you know it)', 'err');
  const kinds = $$('[data-view="search"] [data-k]:checked').map(x => x.dataset.k); if (!kinds.length) return toast('Tick at least one source: contract, spot or past MGL rates', 'err');
  const eq = $('#s-eq').value, date = $('#s-date').value || todayISO();
  const qs = new URLSearchParams({ pol: pol?.code || '', pod: pod?.code || '', por, fnd, equipment: eq, date, kinds: kinds.join(','), expired: $('#s-expired').checked ? '1' : '', pol_name: pol?.name || '', pod_name: pod?.name || '' });
  $('#s-res').style.opacity = .55;
  try {
    const j = await api('GET', '/rates/search?' + qs);
    RES = { items: j.items, pol, pod, por, fnd, eq, date }; SEL.clear(); renderResults();
    LS.set('mgl_rate_last', { pol: $('#s-pol').value, pod: $('#s-pod').value, por, fnd, eq, kinds });
  } catch (e) { toast(e.message, 'err'); } finally { $('#s-res').style.opacity = ''; }
}
function renderResults() {
  const it = RES.items, lanes = new Set(it.map(r => (r.pol || r.pol_name) + '>' + (r.pod || r.pod_name))), multi = lanes.size > 1, anyEq = !RES.eq;
  const inl = !!(RES.por || RES.fnd) || it.some(r => r.place_of_receipt || r.final_destination), np = it.filter(r => r.port_only).length;
  const inlCell = r => `<td><span class="inl">${r.source === 'history' && !r.place_of_receipt && !r.final_destination ? '<span class="hint">—</span>' : `${esc(r.place_of_receipt || 'port')} → ${esc(r.final_destination || 'port')}`}${r.port_only ? '<span class="sm warn-t">Port rate · inland not included</span>' : ''}</span></td>`;
  const best = it.findIndex(r => !r.expired);
  const lane = `<div class="lane">${RES.por ? `<b>${esc(RES.por)}</b> → ` : ''}${RES.pol ? codeChip(RES.pol.code) + (RES.pol.country ? ' <b>every port</b>' : ` <b>${esc(RES.pol.name || '')}</b>`) : '<b>any origin</b>'} → ${RES.pod ? codeChip(RES.pod.code) + (RES.pod.country ? ' <b>every port</b>' : ` <b>${esc(RES.pod.name || '')}</b>`) : '<b>any destination</b>'}${RES.fnd ? ` → <b>${esc(RES.fnd)}</b>` : ''} · ${esc(RES.eq || 'all equipment')} · cargo ready ${esc(fmtD(RES.date))}</div>`;
  const rows = it.map((r, i) => `<tr class="${i === best ? 'best' : ''}${r.expired ? ' exp' : ''}"><td><input type="checkbox" data-sel="${i}" ${SEL.has(i) ? 'checked' : ''} aria-label="Select this rate"></td>
<td><span class="srcp ${r.source}">${SRC[r.source]}</span></td><td><button class="carbtn" data-det="${i}">${esc(r.carrier_name)}</button><span class="sm">${esc(refOf(r))}</span></td>
${multi ? `<td>${codeChip(r.pol, r.pol_name)} → ${codeChip(r.pod, r.pod_name)}</td>` : ''}${inl ? inlCell(r) : ''}${anyEq ? `<td>${esc(r.equipment)}</td>` : ''}
<td class="n amt">${usd(r.ocean)}</td><td><span class="sm" style="color:var(--text)">${esc(surTxt(r.surcharges))}</span></td>
<td class="n"><span class="allin">${usd(r.all_in)}</span>${i === best ? '<span class="sm ok-t">Lowest</span>' : ''}</td><td>${r.transit_days != null ? r.transit_days + ' days' : '—'}</td>
<td>${freeTxt(r)}<span class="sm">origin / dest.</span></td><td>${validCell(r)}</td><td><span class="sm">${esc(byOf(r))}</span></td></tr>`).join('');
  $('#s-res').innerHTML = `<h2><span class="num">${it.length}</span>Rate${it.length === 1 ? '' : 's'} found <span class="r hint">cheapest all-in first · tick up to 3 for a quotation</span></h2>${lane}${np && np < it.length ? `<p class="hint" style="margin:-4px 0 10px">Rates covering ${esc([RES.por, RES.fnd].filter(Boolean).join(' / '))} come first; the ${np} port rate${np === 1 ? '' : 's'} after them do not include the inland leg.</p>` : np ? `<p class="hint" style="margin:-4px 0 10px">No rate covers ${esc([RES.por, RES.fnd].filter(Boolean).join(' / '))} yet — these port rates do not include the inland leg.</p>` : ''}
${it.length ? `<div class="tw" style="border:0"><table class="lt"><thead><tr><th></th><th>Source</th><th>Carrier</th>${multi ? '<th>Lane</th>' : ''}${inl ? '<th class="inl-h">Receipt → delivery</th>' : ''}${anyEq ? '<th>Equipment</th>' : ''}<th class="n">Ocean freight</th><th>Surcharges</th><th class="n">All-in USD</th><th>Transit</th><th>Free time</th><th>Valid until</th><th>Saved by</th></tr></thead><tbody>${rows}</tbody></table></div>`
  : `<div class="empty">No rates on this lane yet. Try a country code (e.g. <b>US</b>) as origin, tick <b>Show expired</b>, or open a carrier's website below and save the quote under <a href="#spot" data-v="spot">Save a spot rate</a>.</div>`}
<div id="s-selbar"></div>`;
  renderSelbar();
}
function renderSelbar() {
  const el = $('#s-selbar'); if (!el) return; const rs = [...SEL.values()];
  el.innerHTML = rs.length ? `<div class="selbar"><b>${rs.length} selected</b><span>${esc(rs.map(r => `${r.carrier_name} ${SRC[r.source].toLowerCase()}`).join(' · '))}</span><span class="sp"></span><button class="btn btn-g btn-s" data-act="sel-clear">Clear</button>${FOR ? `<button class="btn btn-g" data-act="to-quote">New quotation</button><button class="btn" data-act="to-quote" data-into="1">Add to ${esc(FOR.ref)} →</button>` : '<button class="btn" data-act="to-quote">Use in new quotation →</button>'}</div>` : '';
}
function rateDetail(r) {
  const kv = (k, v) => v == null || v === '' ? '' : `<span>${esc(k)}</span><div>${v}</div>`;
  modal(`${r.carrier_name} · ${refOf(r)}`, `<div class="kv2">${kv('Source', `<span class="srcp ${r.source}">${SRC[r.source]}</span>`)}
${kv('Origin port', `${codeChip(r.pol, r.pol_name)} ${esc(r.pol_name || '')}`)}${kv('Destination port', `${codeChip(r.pod, r.pod_name)} ${esc(r.pod_name || '')}`)}
${kv('Place of receipt', esc(r.place_of_receipt))}${kv('Final delivery', esc(r.final_destination))}${kv('Routing', r.source === 'history' ? '' : r.via ? 'Transshipment via ' + esc(r.via) : 'Direct')}
${kv('Equipment', esc(`${r.equipment} — ${EQ_LABEL[r.equipment] || ''}`))}${kv('Freight breakup', bkView(r))}
${kv('Transit', r.transit_days != null ? r.transit_days + ' days' : '')}${kv('Free time', freeTxt(r) + ' (origin / destination)')}${kv('Commodity', esc(r.commodity))}
${kv('Valid', r.source === 'history' ? 'Quoted ' + esc(fmtD(r.quote_date)) : esc([fmtD(r.valid_from), fmtD(r.valid_to)].filter(Boolean).join(' – ')))}${kv('Remarks', esc(r.remarks))}
${kv(r.source === 'history' ? 'Quoted by' : 'Saved by', esc(byOf(r)))}</div>
${r.source === 'history' ? '<p class="hint">Past MGL quotes show the buy freight per container only — never the customer or the selling price.</p>' : ''}`,
  `${r.sheet_id ? `<button class="btn" data-sheet="${r.sheet_id}">All rates of this ${r.source === 'spot' ? 'quote' : 'sheet'}</button>` : ''}<button class="btn" data-act="close">Close</button>`);
}
function toQuote(into) {
  const rs = [...SEL.values()]; if (!rs.length) return;
  if (new Set(rs.map(r => `${r.pol || r.pol_name}>${r.pod || r.pod_name}`)).size > 1) return toast('Choose rates on the same lane — a quotation has one origin and one destination', 'err');
  if (new Set(rs.map(r => r.equipment)).size > 1) return toast('Choose rates for the same container type', 'err');
  const keep = ['source', 'carrier_name', 'contract_no', 'pol', 'pol_name', 'pod', 'pod_name', 'place_of_receipt', 'final_destination', 'via', 'equipment', 'ocean', 'surcharges', 'all_in', 'transit_days', 'free_days_origin', 'free_days_dest', 'commodity', 'valid_to', 'quote_date', 'created_name'];
  const pick = { at: Date.now(), date: RES.date, rates: rs.map(r => Object.fromEntries(keep.map(k => [k, r[k] ?? null]))) };
  if (into && FOR) pick.for = FOR.ref;   // into the quotation "Find rates" came from, not a new one
  if (!LS.set('mgl_rate_pick', pick)) return toast('Browser storage is blocked — cannot hand the rates to Quotation', 'err');
  location.href = '/quotation.html#' + (pick.for ? 'add-rates' : 'from-rates');
}
function renderLinks() {
  const list = CARS.map(c => ({ ...c, url: /^https?:\/\//i.test(PORTAL[c.id] || '') ? PORTAL[c.id] : LINKS[c.id] })).filter(c => c.url);
  $('#s-links').innerHTML = list.map(c => `<a class="cl" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.name)}<span>Open ↗</span></a>`).join('');
}

/* ======================= HISTORY (chart + table) ======================= */
async function doHistory() {
  const pol = portOf($('#h-pol').value), pod = portOf($('#h-pod').value), eq = $('#h-eq').value;
  if (pol?.bad || pod?.bad) return toast('Pick the port from the list — or type a UN/LOCODE or a country code', 'err');
  if (!pol && !pod) return toast('Choose the destination port (and the origin, if you know it)', 'err');
  const qs = new URLSearchParams({ pol: pol?.code || '', pod: pod?.code || '', equipment: eq, history: '1', kinds: 'contract,spot,history', pol_name: pol?.name || '', pod_name: pod?.name || '' });
  $('#h-out').style.opacity = .55;
  try { const j = await api('GET', '/rates/search?' + qs); renderHistory(j.items, pol, pod, eq); }
  catch (e) { toast(e.message, 'err'); } finally { $('#h-out').style.opacity = ''; }
}
function renderHistory(items, pol, pod, eq) {
  const P = items.map(r => ({ r, d: (r.source === 'history' ? r.quote_date : r.valid_from || String(r.created_at || '').slice(0, 10)) || '', e: r.source === 'history' ? '' : r.valid_to || '', v: r.all_in })).filter(p => p.d && p.v > 0).sort((a, b) => a.d.localeCompare(b.d));
  const head = `<div class="lane">${pol ? codeChip(pol.code) + ` <b>${esc(pol.name || (pol.country ? 'every port' : ''))}</b>` : '<b>any origin</b>'} → ${pod ? codeChip(pod.code) + ` <b>${esc(pod.name || (pod.country ? 'every port' : ''))}</b>` : '<b>any destination</b>'} · ${esc(eq)} · last 24 months</div>`;
  if (!P.length) { $('#h-out').innerHTML = `<section class="card">${head}<div class="empty">No rates on this lane in the last 24 months.</div></section>`; return; }
  const last = k => [...P].reverse().find(p => p.r.source === k), low = P.reduce((a, b) => b.v < a.v ? b : a);
  const kpi = (l, v, s) => `<div class="kpi"><small>${esc(l)}</small><strong>${v}</strong>${s ? `<span class="sm">${esc(s)}</span>` : ''}</div>`;
  const lc = last('contract'), ls = last('spot'), lh = last('history');
  $('#h-out').innerHTML = `<div class="kpis" style="margin-bottom:16px">${kpi('Rates found', P.length.toLocaleString('en-US'))}${kpi('Lowest all-in', usd(low.v), `${low.r.carrier_name} · ${fmtD(low.d)}`)}${kpi('Latest contract', lc ? usd(lc.v) : '—', lc ? `${lc.r.carrier_name} · from ${fmtD(lc.d)}` : '')}${kpi('Latest spot', ls ? usd(ls.v) : '—', ls ? `${ls.r.carrier_name} · ${fmtD(ls.d)}` : '')}${kpi('Latest MGL quote', lh ? usd(lh.v) : '—', lh ? `${lh.r.carrier_name} · ${fmtD(lh.d)}` : '')}</div>
<section class="card"><h2><span class="num">1</span>All-in rate over time (USD per container)</h2>${head}
<div class="legend">${['contract', 'spot', 'history'].filter(k => P.some(p => p.r.source === k)).map(k => `<span><i style="background:${COLOR[k]}"></i>${SRC[k]}${k !== 'history' ? ' — line = validity' : ''}</span>`).join('')}</div>
<div class="chart" id="h-chart"></div></section>
<section class="card"><h2><span class="num">2</span>Every rate <span class="r hint">newest first</span></h2><div class="tw scroll" style="border:0"><table class="lt"><thead><tr><th>Date</th><th>Source</th><th>Carrier</th><th>Lane</th><th class="n">Ocean</th><th>Surcharges</th><th class="n">All-in USD</th><th>Valid until</th><th>Saved / quoted by</th></tr></thead><tbody>
${[...P].reverse().map(p => `<tr><td>${esc(fmtD(p.d))}</td><td><span class="srcp ${p.r.source}">${SRC[p.r.source]}</span></td><td><b>${esc(p.r.carrier_name)}</b><span class="sm">${esc(refOf(p.r))}</span></td><td>${codeChip(p.r.pol, p.r.pol_name)} → ${codeChip(p.r.pod, p.r.pod_name)}</td><td class="n amt">${usd(p.r.ocean)}</td><td><span class="sm" style="color:var(--text)">${esc(surTxt(p.r.surcharges))}</span></td><td class="n"><span class="allin">${usd(p.v)}</span></td><td>${validCell(p.r)}</td><td><span class="sm">${esc(byOf(p.r))}</span></td></tr>`).join('')}</tbody></table></div></section>`;
  drawChart($('#h-chart'), P);
}
function niceTicks(a, b, n) {
  if (a === b) { a = a * 0.9; b = b * 1.1 || 1; }
  const step0 = (b - a) / n, mag = 10 ** Math.floor(Math.log10(step0)), err = step0 / mag, step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const out = []; for (let v = Math.floor(a / step) * step; v <= Math.ceil(b / step) * step + step / 2; v += step) out.push(Math.round(v)); return out;
}
function drawChart(el, P) {
  const W = Math.max(560, el.clientWidth || 900), H = 300, m = { l: 66, r: 18, t: 14, b: 34 }, now = tOf(todayISO());
  let x0 = Math.min(...P.map(p => tOf(p.d))), x1 = Math.max(now, ...P.map(p => p.e ? Math.min(tOf(p.e), now + 120 * 864e5) : tOf(p.d)));
  if (x1 - x0 < 60 * 864e5) { x0 -= 30 * 864e5; x1 += 30 * 864e5; } const px = (x1 - x0) * 0.03; x0 -= px; x1 += px;
  const ticks = niceTicks(Math.min(...P.map(p => p.v)), Math.max(...P.map(p => p.v)), 5), y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const X = t => m.l + (t - x0) / (x1 - x0) * (W - m.l - m.r), Y = v => H - m.b - (v - y0) / ((y1 - y0) || 1) * (H - m.t - m.b);
  const months = []; const d = new Date(x0); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  while (d.getTime() <= x1) { months.push(d.getTime()); d.setUTCMonth(d.getUTCMonth() + 1); }
  const every = Math.ceil(months.length / 8);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="All-in rate over time">`;
  s += ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#EAECF0" stroke-width="1"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#667085">$${v.toLocaleString('en-US')}</text>`).join('');
  s += months.filter((_, i) => i % every === 0).map(t => `<text x="${X(t)}" y="${H - m.b + 18}" text-anchor="middle" font-size="11" fill="#667085">${new Date(t).toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }).replace(' ', " '")}</text>`).join('');
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="#D0D5DD"/>`;
  if (now >= x0 && now <= x1) s += `<line x1="${X(now)}" x2="${X(now)}" y1="${m.t}" y2="${H - m.b}" stroke="#98A2B3" stroke-dasharray="3 3"/><text x="${X(now) + 4}" y="${m.t + 9}" font-size="10.5" fill="#667085">today</text>`;
  s += P.filter(p => p.e && p.e > p.d).map(p => `<line x1="${X(tOf(p.d))}" x2="${X(Math.min(tOf(p.e), x1))}" y1="${Y(p.v)}" y2="${Y(p.v)}" stroke="${COLOR[p.r.source]}" stroke-width="2" stroke-linecap="round" opacity=".55"/>`).join('');
  s += P.map((p, i) => `<g><circle class="hit" r="12" cx="${X(tOf(p.d))}" cy="${Y(p.v)}" tabindex="0" data-pt="${i}" aria-label="${esc(`${p.r.carrier_name} ${SRC[p.r.source]} ${usd(p.v)} on ${fmtD(p.d)}`)}"/><circle r="4.5" cx="${X(tOf(p.d))}" cy="${Y(p.v)}" fill="${COLOR[p.r.source]}" stroke="#fff" stroke-width="2" pointer-events="none"/></g>`).join('');
  el.innerHTML = s + '</svg><div class="tip" hidden></div>';
  const tip = $('.tip', el), svg = $('svg', el);
  const showTip = (c) => {
    const p = P[+c.dataset.pt]; if (!p) return; tip.textContent = '';
    const b = document.createElement('b'); b.textContent = usd(p.v); tip.appendChild(b);
    const l1 = document.createElement('div'); const k = document.createElement('i'); k.style.background = COLOR[p.r.source]; l1.appendChild(k); l1.appendChild(document.createTextNode(`${p.r.carrier_name} · ${SRC[p.r.source]}`)); tip.appendChild(l1);
    const l2 = document.createElement('div'); l2.className = 'sm'; l2.textContent = p.r.source === 'history' ? `Quoted ${fmtD(p.d)}${p.r.created_name ? ' by ' + p.r.created_name : ''}` : `${fmtD(p.d)} – ${p.e ? fmtD(p.e) : 'open'} · ${refOf(p.r)}`; tip.appendChild(l2);
    const sc = el.clientWidth / W, cx = +c.getAttribute('cx') * sc, cy = +c.getAttribute('cy') * sc;
    tip.hidden = false; tip.style.left = Math.min(el.clientWidth - tip.offsetWidth - 4, Math.max(0, cx + 14)) + 'px'; tip.style.top = Math.max(0, cy - tip.offsetHeight - 8) + 'px';
  };
  svg.addEventListener('pointerover', e => { const c = e.target.closest('[data-pt]'); if (c) showTip(c); });
  svg.addEventListener('pointerout', e => { if (e.target.closest('[data-pt]')) tip.hidden = true; });
  svg.addEventListener('focusin', e => { const c = e.target.closest('[data-pt]'); if (c) showTip(c); });
  svg.addEventListener('focusout', () => tip.hidden = true);
}

/* ======================= LIBRARY ======================= */
let LIB = null, libT;
async function rLibrary() {
  try {
    const j = await api('GET', `/rates/sheets?q=${encodeURIComponent($('#l-q').value.trim())}&status=${$('#l-st').value}`); LIB = j;
    if (!$('#l-q').value && !$('#l-st').value) $('#n-lib').textContent = j.items.length || '';
    const SRCL = { excel: 'Excel', csv: 'CSV', pdf: 'PDF', image: 'Photo / screenshot', text: 'Pasted text', manual: 'Typed in' };
    $('#l-count').textContent = `${j.items.length} sheet${j.items.length === 1 ? '' : 's'} · ${j.items.reduce((a, x) => a + x.rates, 0).toLocaleString('en-US')} rates`;
    $('#l-out').innerHTML = j.items.length ? `<table class="lt rp"><thead><tr><th>Carrier &amp; contract</th><th>From</th><th>Valid</th><th class="n">Rates</th><th>Status</th><th>Saved by</th><th></th></tr></thead><tbody>${j.items.map(s => {
      const exp = s.valid_to && daysTo(s.valid_to) < 0, mine = s.created_by === j.me;
      return `<tr class="${s.status === 'replaced' ? 'exp' : ''}"><td><b>${esc(s.carrier_name)}</b><span class="sm">${esc(sheetRef(s))}</span></td><td>${esc(SRCL[s.source] || s.source || '')}<span class="sm">${esc(s.file_name || '')}</span></td>
<td>${esc([fmtD(s.valid_from, false), fmtD(s.valid_to)].filter(Boolean).join(' – ') || '—')}</td><td class="n">${s.rates.toLocaleString('en-US')}</td>
<td>${s.status === 'replaced' ? '<span class="pill">Replaced</span>' : exp ? '<span class="pill bad">Expired</span>' : '<span class="pill ok">Active</span>'}</td><td><span class="sm">${esc([s.created_name, s.created_team, fmtTS(s.created_at)].filter(Boolean).join(' · '))}</span></td>
<td style="white-space:nowrap"><button class="btn btn-s" data-sheet="${s.id}">View rates</button>${mine || j.can_delete_any ? ` <button class="btn btn-s btn-g" data-del="${s.id}" aria-label="Delete">Delete</button>` : ''}</td></tr>`; }).join('')}</tbody></table>`
      : '<div class="empty">Nothing saved yet. Upload a carrier contract sheet or save a spot rate to start the shared library.</div>';
  } catch (e) { $('#l-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
async function viewSheet(id) {
  try {
    const { sheet: s, rates } = await api('GET', '/rates/sheets/' + id);
    modal(`${s.carrier_name} · ${sheetRef(s)}`,
      `<p class="hint" style="margin-top:0">${s.rates.toLocaleString('en-US')} rates · ${esc([fmtD(s.valid_from), fmtD(s.valid_to)].filter(Boolean).join(' – ') || 'no dates')} · saved by ${esc([s.created_name, s.created_team, fmtTS(s.created_at)].filter(Boolean).join(' · '))}${s.status === 'replaced' ? ' · <b>replaced by a newer version</b>' : ''}${s.rates > rates.length ? ` · first ${rates.length.toLocaleString('en-US')} shown` : ''}</p>
<div class="tw"><table class="lt"><thead><tr><th>Origin</th><th>Destination</th><th>Equip.</th><th class="n">Ocean</th><th>Surcharges</th><th class="n">All-in</th><th>Transit</th><th>Free time</th><th>Valid to</th><th>Remarks</th></tr></thead><tbody>
${rates.slice(0, 2000).map(r => `<tr><td>${codeChip(r.pol, r.pol_name)}<span class="sm">${esc(r.pol_name || '')}</span></td><td>${codeChip(r.pod, r.pod_name)}<span class="sm">${esc(r.pod_name || '')}</span></td><td>${esc(r.equipment)}</td><td class="n amt">${usd(r.ocean)}</td><td><span class="sm" style="color:var(--text)">${esc(surTxt(r.surcharges))}</span></td><td class="n"><b class="mono">${usd(r.all_in)}</b></td><td>${r.transit_days ?? '—'}</td><td>${freeTxt(r)}</td><td>${esc(fmtD(r.valid_to || s.valid_to))}</td><td><span class="sm">${esc(r.remarks || '')}</span></td></tr>`).join('')}</tbody></table></div>`);
  } catch (e) { toast(e.message, 'err'); }
}
function askDelete(id) {
  const s = LIB?.items.find(x => x.id === id); if (!s) return;
  modal('Delete from the library?', `<p style="margin-top:0"><b>${esc(s.carrier_name)} · ${esc(sheetRef(s))}</b> — ${s.rates.toLocaleString('en-US')} rates. Everyone stops seeing these rates. If this sheet replaced an earlier version, that version becomes active again.</p>`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="del-go" data-id="${id}" style="background:var(--danger);border-color:var(--danger)">Delete</button>`);
}

/* ======================= EXPIRING ======================= */
async function rExpiring() {
  try {
    const days = +$('#e-days').value || 7, j = await api('GET', '/rates/expiring?days=' + days);
    if (days === 7) $('#n-exp').textContent = j.items.length || '';
    $('#e-out').innerHTML = j.items.length ? `<table class="lt rp"><thead><tr><th>Carrier</th><th>Lane</th><th>Equipment</th><th class="n">From (all-in)</th><th>Valid until</th><th class="n">MGL quotes on lane (90 days)</th><th></th></tr></thead><tbody>${j.items.map(x => {
      const d = daysTo(x.valid_to);
      return `<tr><td><b>${esc(x.carrier_name)}</b><span class="sm">${esc(sheetRef(x))}</span></td><td>${codeChip(x.pol, x.pol_name)} → ${codeChip(x.pod, x.pod_name)}<span class="sm">${esc(x.pol_name || '')} → ${esc(x.pod_name || '')}</span></td><td>${esc(x.equipment)}</td><td class="n amt">${usd(x.from_all_in)}</td>
<td><span class="pill ${d <= 2 ? 'bad' : 'warn'}">${esc(fmtD(x.valid_to, false))} · ${d === 0 ? 'today' : d + (d === 1 ? ' day' : ' days')}</span></td><td class="n">${x.quotes_90d ? `<b>${x.quotes_90d}</b>` : '<span class="hint">0</span>'}</td>
<td><button class="btn btn-s" data-lane="${esc(x.pol)}|${esc(x.pod)}|${esc(x.pol_name || '')}|${esc(x.pod_name || '')}">Search lane</button></td></tr>`; }).join('')}</tbody></table>`
      : `<div class="empty">No active rate ends within ${days} days.</div>`;
  } catch (e) { $('#e-out').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ======================= UPLOAD CONTRACT SHEET ======================= */
const FIELDS = [['', '— not used —'], ['pol', 'Origin port (POL)'], ['pod', 'Destination port (POD)'], ['place_of_receipt', 'Place of receipt'], ['final_destination', 'Final destination'], ['via', 'Via / transshipment port'],
  ['equipment', 'Container type'], ['rate', 'Ocean freight (with a container-type column)'], ...EQ.filter(e => e !== 'LCL').map(e => ['rate_' + e, `Ocean freight ${e}`]), ['surcharge', 'Surcharge (column name = code)'],
  ['transit_days', 'Transit days'], ['free_days_origin', 'Free days origin'], ['free_days_dest', 'Free days destination'], ['commodity', 'Commodity'], ['valid_from', 'Valid from'], ['valid_to', 'Valid to'], ['remarks', 'Remarks'], ['currency', 'Currency']];
const SYN = {
  pol: ['pol', 'portofloading', 'loadport', 'loadingport', 'originport', 'polname', 'polport', 'portofload', 'loading', 'origin', 'from', 'fromport'],
  pod: ['pod', 'portofdischarge', 'dischargeport', 'destinationport', 'disport', 'podname', 'portofdestination', 'destination', 'dest', 'to', 'toport', 'discharge'],
  place_of_receipt: ['placeofreceipt', 'por', 'receipt', 'inlandorigin', 'origininland', 'originramp'],
  final_destination: ['finaldestination', 'placeofdelivery', 'pld', 'fnd', 'finaldest', 'delivery', 'del', 'inlanddestination'],
  via: ['via', 'transhipment', 'transshipment', 'tsport', 'transhipmentport', 'transshipmentport', 'routing'],
  equipment: ['equipment', 'container', 'containertype', 'eqtype', 'equip', 'size', 'type', 'ctype', 'cntrtype', 'cntr', 'sizetype', 'eqp'],
  rate: ['rate', 'oceanfreight', 'ofr', 'freight', 'basicfreight', 'baserate', 'oceanrate', 'rateusd', 'amount', 'price', 'basicoceanfreight', 'bof', 'seafreight'],
  transit_days: ['tt', 'transit', 'transittime', 'transitdays', 'ttdays', 'tdays', 'transittimedays'],
  free_days_origin: ['freetimeorigin', 'originfreetime', 'freedaysorigin', 'polfreetime', 'freetimepol', 'exportfreetime'],
  free_days_dest: ['freetime', 'freedays', 'destinationfreetime', 'freetimedestination', 'freetimedest', 'podfreetime', 'freetimepod', 'dnd', 'detdem', 'importfreetime', 'freedaysdestination'],
  commodity: ['commodity', 'cargo', 'goods', 'commoditydescription'],
  valid_from: ['validfrom', 'effective', 'effectivedate', 'effdate', 'fromdate', 'startdate', 'validityfrom', 'start'],
  valid_to: ['validto', 'expiry', 'expirydate', 'expdate', 'expiration', 'validuntil', 'until', 'enddate', 'validtill', 'expires', 'validity', 'todate', 'validityto'],
  remarks: ['remarks', 'remark', 'notes', 'note', 'comments', 'comment', 'conditions', 'subjectto'],
  currency: ['currency', 'curr', 'ccy', 'cur']
};
const SURCH = ['baf', 'lss', 'pss', 'ebs', 'caf', 'ers', 'wrs', 'isps', 'thc', 'othc', 'dthc', 'gri', 'emf', 'ecs', 'bunker', 'cic', 'lsf', 'ifs', 'opa', 'dta', 'ets', 'ffs', 'scs', 'pcs', 'csf', 'sec', 'crs', 'emr', 'imo', 'wsc', 'ams', 'aci', 'ens', 'doc', 'efs', 'eca', 'ccf'];
function guessField(h) {
  const n = norm(h); if (!n) return '';
  for (const [f, list] of Object.entries(SYN)) if (list.includes(n)) return f;
  if (/^(20|40|45)/.test(n) || /^(hc|hq)$/.test(n)) { const e = normEq(h); if (e && e !== 'LCL') return 'rate_' + e; }
  if (SURCH.some(c => n.startsWith(c))) return 'surcharge';
  if (/portofloading|loadingport|^pol/.test(n)) return 'pol';
  if (/portofdischarge|dischargeport|destinationport|^pod/.test(n)) return 'pod';
  if (/transit/.test(n)) return 'transit_days';
  if (/freetime|freedays|detention|demurrage/.test(n)) return /orig|pol|export/.test(n) ? 'free_days_origin' : 'free_days_dest';
  if (/valid(ity)?from|effective/.test(n)) return 'valid_from';
  if (/valid(ity)?(to|until|till)|expir/.test(n)) return 'valid_to';
  if (/remark|note|comment|condition/.test(n)) return 'remarks';
  if (/commodity/.test(n)) return 'commodity';
  if (/currency|^curr|ccy/.test(n)) return 'currency';
  if (/placeofreceipt|inlandorigin/.test(n)) return 'place_of_receipt';
  if (/finaldest|placeofdelivery/.test(n)) return 'final_destination';
  if (/^via|transship|tranship/.test(n)) return 'via';
  if (/equip|container|cntr|sizetype/.test(n)) return 'equipment';
  if (/oceanfreight|basicfreight|baserate|seafreight|^ofr|^rate|^freight/.test(n)) return 'rate';
  if (/origin/.test(n)) return 'pol';
  if (/destination|^dest/.test(n)) return 'pod';
  return '';
}
const surCode = h => { const n = norm(h); if (n.startsWith('bunker')) return 'BAF'; return ((String(h).toUpperCase().match(/[A-Z]{2,6}/) || [])[0] || 'OTH'); };
const sizeOf = h => { const n = norm(h).replace(/^[a-z]+/, ''); const m = /^(20|40|45)/.exec(n); if (!m) return ''; return m[1] === '40' && /hc|hq/.test(n) ? '40HC' : m[1]; };

let U = null;
const uNew = () => ({ step: 1, file: null, kind: '', sheets: null, si: 0, hdr: 0, map: {}, ai: null, ports: null, built: null, carrier: '', carrier_other: '', contract_no: '', valid_from: '', valid_to: '', repl: [], replaces: new Set(), busy: '' });
function rUpload() { if (!U) U = uNew(); renderUpload(); }
function autoMap() {
  const sh = U.sheets[U.si]; let best = 0, bestScore = 0;
  for (let r = 0; r < Math.min(25, sh.rows.length); r++) { const sc = (sh.rows[r] || []).filter(c => guessField(c)).length; if (sc > bestScore) { best = r; bestScore = sc; } }
  U.hdr = best; mapFromHeaders();
}
function mapFromHeaders() {
  const hdr = (U.sheets[U.si].rows[U.hdr] || []).map(str), used = new Set(); U.map = {};
  hdr.forEach((h, c) => { const f = guessField(h); if (!f) return; if (f !== 'surcharge' && used.has(f)) return; used.add(f); U.map[c] = f; });
}
async function uFile(file) {
  if (!file) return;
  const n = file.name.toLowerCase(); U.ports = null; U.built = null; U.ai = null; U.step = 1;
  try {
    if (/\.(xlsx|xlsm|csv|txt|tsv)$/.test(n)) {
      U.sheets = (await XLSXLite.readFile(file)).filter(s => s.rows.some(r => r.some(c => str(c)))); if (!U.sheets.length) throw new Error('The file has no data');
      U.kind = /\.csv$|\.txt$|\.tsv$/.test(n) ? 'csv' : 'excel'; U.si = Math.max(0, U.sheets.findIndex(s => s.rows.length > 3)); autoMap(); U.step = 2;
    } else if (FILE_OK[file.type] || /\.(pdf|png|jpe?g|webp|gif)$/.test(n)) {
      if (file.size > 4.2e6) throw new Error('This file is larger than 4 MB — upload the Excel version of the rate sheet, or split the PDF');
      U.sheets = null; U.kind = /\.pdf$/.test(n) || file.type === 'application/pdf' ? 'pdf' : 'image'; U.step = 2;
    } else throw new Error('Choose an Excel (.xlsx), CSV, PDF or image file');
    U.file = file; if (!U.contract_no) { const m = /(?:amd|amend|contract|sc|nac)[\s_-]*([A-Z0-9-]{2,})/i.exec(file.name); if (m) U.contract_no = m[0].replace(/_/g, ' '); }
    if (!U.carrier) {   // carrier named in the file name: "MSC_USEC-MENA_Amd4.xlsx", "Hapag-Lloyd S25 rates.pdf"
      const fn = ' ' + file.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ', key = k => ' ' + k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
      const c = CARS.find(x => fn.includes(key(x.name)) || fn.includes(key(x.id))); if (c) { U.carrier = c.id; loadRepl(); }
    }
  } catch (e) { toast(e.message, 'err'); }
  renderUpload();
}
async function loadRepl() {
  U.repl = []; U.replaces = new Set(); if (!U.carrier || U.carrier === '__other') return renderUpload();
  try { const j = await api('GET', `/rates/replaceable?carrier=${encodeURIComponent(U.carrier)}&contract_no=${encodeURIComponent(U.contract_no)}`); U.repl = j.items; j.items.filter(x => x.same_contract).forEach(x => U.replaces.add(x.id)); } catch (e) {}
  renderUpload();
}
function sheetData() { const sh = U.sheets[U.si]; return { headers: (sh.rows[U.hdr] || []).map(str), data: sh.rows.slice(U.hdr + 1) }; }
function buildFromSheet() {
  const { headers, data } = sheetData(), M = U.map, cols = f => Object.keys(M).filter(c => M[c] === f).map(Number);
  const one = (row, f) => { const c = cols(f)[0]; return c == null ? '' : row[c]; };
  const out = [], errs = []; let lastPol = '', lastPod = '';
  if (!cols('pol').length || !cols('pod').length) return { rates: [], errs: ['Match the origin port (POL) and destination port (POD) columns'] };
  if (!Object.values(M).some(f => f === 'rate' || /^rate_/.test(f))) return { rates: [], errs: ['Match at least one ocean freight column'] };
  data.forEach((row, i) => {
    if (!row || !row.some(v => str(v))) return;
    const line = U.hdr + i + 2, rateCols = Object.keys(M).filter(c => M[c] === 'rate' || /^rate_/.test(M[c]));
    const hasRate = rateCols.some(c => num(row[c]) > 0);
    let polN = str(one(row, 'pol')), podN = str(one(row, 'pod'));
    if (hasRate) { polN = polN || lastPol; podN = podN || lastPod; }   // merged cells: the port is written once for several rows
    if (polN) lastPol = polN; if (podN) lastPod = podN;
    if (!hasRate) return;
    if (!polN || !podN) { errs.push(`Row ${line}: origin or destination is empty`); return; }
    const cur = str(one(row, 'currency')).toUpperCase(); if (cur && !/^(USD|US\$|\$)$/.test(cur)) { errs.push(`Row ${line}: currency ${cur} — only USD rates are saved`); return; }
    const sur = cols('surcharge').map(c => ({ code: surCode(headers[c]), size: sizeOf(headers[c]), v: row[c] })).filter(s => str(s.v));
    const base = { pol_name: polN, pod_name: podN, place_of_receipt: str(one(row, 'place_of_receipt')), final_destination: str(one(row, 'final_destination')), via: str(one(row, 'via')),
      transit_days: int(one(row, 'transit_days')), free_days_origin: int(one(row, 'free_days_origin')), free_days_dest: int(one(row, 'free_days_dest')), commodity: str(one(row, 'commodity')),
      valid_from: toISO(one(row, 'valid_from')), valid_to: toISO(one(row, 'valid_to')), remarks: str(one(row, 'remarks')).slice(0, 300), line };
    const mk = (eq, v) => { const o = num(v); if (!(o > 0)) return;
      const s = sur.filter(x => !x.size || (x.size.length > 2 ? eq === x.size : eq.startsWith(x.size))).map(x => ({ code: x.code, amount: isIncl(x.v) ? 0 : (num(x.v) || 0), included: isIncl(x.v) })).filter(x => x.amount > 0 || x.included);
      out.push({ ...base, equipment: eq, ocean: o, surcharges: s }); };
    for (const c of Object.keys(M).filter(c => /^rate_/.test(M[c]))) mk(M[c].slice(5), row[c]);
    if (cols('rate').length) { const raw = one(row, 'equipment'), eq = normEq(raw), v = one(row, 'rate'); if (num(v) > 0) { if (eq) mk(eq, v); else errs.push(`Row ${line}: container type "${str(raw) || 'empty'}" not recognised`); } }
  });
  return { rates: out, errs };
}
function buildFromAI() {
  const out = [], errs = [];
  (U.ai?.rates || []).forEach((r, i) => {
    const eq = normEq(r.equipment), o = num(r.rate), line = i + 1;
    if (r.currency && !/^(USD|US\$|\$)$/i.test(str(r.currency))) return errs.push(`Rate ${line}: currency ${str(r.currency)} — only USD rates are saved`);
    if (!str(r.pol) || !str(r.pod)) return errs.push(`Rate ${line}: origin or destination missing`);
    if (!eq) return errs.push(`Rate ${line}: container type "${str(r.equipment)}" not recognised`);
    if (!(o > 0)) return errs.push(`Rate ${line}: no ocean freight amount`);
    out.push({ pol_name: str(r.pol), pod_name: str(r.pod), place_of_receipt: str(r.place_of_receipt), final_destination: str(r.final_destination), via: str(r.via), equipment: eq, ocean: o,
      surcharges: (Array.isArray(r.surcharges) ? r.surcharges : []).map(s => ({ code: str(s.code).toUpperCase().slice(0, 12) || 'OTH', amount: num(s.amount) || 0, included: !!s.included })).filter(s => s.amount > 0 || s.included),
      transit_days: int(r.transit_days), free_days_origin: int(r.free_days_origin), free_days_dest: int(r.free_days_dest), commodity: str(r.commodity), valid_from: toISO(r.valid_from), valid_to: toISO(r.valid_to), remarks: str(r.remarks).slice(0, 300), line });
  });
  return { rates: out, errs };
}
async function uReadAI() {
  if (!U.file) return;
  U.busy = 'ai'; renderUpload();
  try {
    const data = await readB64(U.file), media = U.file.type || (U.kind === 'pdf' ? 'application/pdf' : 'image/png');
    const car = carrierOf(U.carrier, U.carrier_other);
    U.ai = await ai('rate_extract', { file: { media_type: media, data }, kind: 'contract', carrier: car?.name || '', today: todayISO() });
    const m = U.ai.meta || {};
    if (!U.contract_no && m.contract_no) U.contract_no = str(m.contract_no).slice(0, 80);
    if (!U.valid_from && toISO(m.valid_from)) U.valid_from = toISO(m.valid_from);
    if (!U.valid_to && toISO(m.valid_to)) U.valid_to = toISO(m.valid_to);
    if (!U.carrier && m.carrier) { U.carrier = matchCarrier(m.carrier) || '__other'; if (U.carrier === '__other') U.carrier_other = str(m.carrier).slice(0, 80); loadRepl(); }
    if (U.ai.truncated) toast('The document was long — the AI may have stopped early. Check the count, or upload the Excel version.', 'err');
  } catch (e) { toast(e.message, 'err'); }
  U.busy = ''; renderUpload();
}
async function uMapAI() {
  const { headers, data } = sheetData(); U.busy = 'map'; renderUpload();
  try {
    const j = await ai('rate_map_columns', { kind: 'contract', fields: FIELDS.filter(f => f[0]).map(([k, l]) => ({ key: k, label: l })), headers: headers.filter(Boolean), samples: data.filter(r => r.some(c => str(c))).slice(0, 8).map(r => Object.fromEntries(headers.map((h, c) => [h, str(r[c])]).filter(([h]) => h))) });
    const keys = new Set(FIELDS.map(f => f[0])); let n = 0;
    headers.forEach((h, c) => { const f = j.mapping?.[h]; if (f != null && keys.has(f)) { if (f) U.map[c] = f; else delete U.map[c]; n++; } });
    toast(n ? 'Columns matched by the AI assistant — check them below' : 'The AI assistant could not match the columns', n ? 'ok' : 'err');
  } catch (e) { toast(e.message, 'err'); }
  U.busy = ''; renderUpload();
}
async function uPorts() {
  const b = U.sheets ? buildFromSheet() : buildFromAI(); U.built = b;
  if (!b.rates.length) { toast(b.errs[0] || 'No rates found — check the column matching', 'err'); renderUpload(); return; }
  const counts = {}; b.rates.forEach(r => { counts[r.pol_name] = (counts[r.pol_name] || 0) + 1; counts[r.pod_name] = (counts[r.pod_name] || 0) + 1; });
  const names = Object.keys(counts), res = {};
  U.busy = 'ports'; renderUpload();
  try { for (let k = 0; k < names.length; k += 800) Object.assign(res, (await api('POST', '/rates/resolve-ports', { names: names.slice(k, k + 800) })).ports); }
  catch (e) { U.busy = ''; toast(e.message, 'err'); renderUpload(); return; }
  U.ports = names.map(n => { const p = res[n.replace(/\s+/g, ' ').trim()] || { matches: [] }; return { name: n, rows: counts[n], matches: p.matches || [], pick: p.pick || '', remembered: !!p.remembered, chosen: p.pick || '', label: p.label || '', changed: false }; })
    .sort((a, b) => (!!a.chosen - !!b.chosen) || b.rows - a.rows);
  U.busy = ''; U.step = 3; renderUpload(); $('#u-ports')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function uFinal() {
  const P = Object.fromEntries((U.ports || []).filter(p => p.chosen).map(p => [p.name, p]));
  const ok = [], waiting = [];
  for (const r of U.built.rates) (P[r.pol_name] && P[r.pod_name] ? ok : waiting).push(r);
  return { ok: ok.map(r => { const { line, ...x } = r; return { ...x, pol: P[r.pol_name].chosen, pol_name: P[r.pol_name].label, pod: P[r.pod_name].chosen, pod_name: P[r.pod_name].label }; }), waiting };
}
async function uSave() {
  const car = carrierOf(U.carrier, U.carrier_other); if (!car) return toast('Choose the carrier (step 1)', 'err');
  if (U.valid_from && U.valid_to && U.valid_from > U.valid_to) return toast('"Valid from" is after "Valid to"', 'err');
  const { ok } = uFinal(); if (!ok.length) return toast('No rates are ready — choose the ports in step 3', 'err');
  if (ok.length > 20000) return toast('More than 20,000 rates — split the sheet into two uploads', 'err');
  U.busy = 'save'; renderUpload();
  try {
    const learn = U.ports.filter(p => p.chosen && (p.changed || (!p.pick && !p.remembered))).map(p => ({ alias: p.name, unlocode: p.chosen }));
    for (let k = 0; k < learn.length; k += 300) await api('POST', '/rates/aliases', { items: learn.slice(k, k + 300) });
    const j = await api('POST', '/rates/sheets', { kind: 'contract', carrier: car.id, carrier_name: car.name, contract_no: U.contract_no, valid_from: U.valid_from, valid_to: U.valid_to,
      source: U.kind, file_name: U.file?.name || '', replaces: [...U.replaces], rates: ok });
    toast(`Saved ${j.rates.toLocaleString('en-US')} rates to the shared library${U.replaces.size ? ' — the earlier version is marked replaced' : ''}`, 'ok');
    U = null; $('#l-q').value = ''; $('#l-st').value = ''; show('library');
  } catch (e) { U.busy = ''; toast(e.message, 'err'); renderUpload(); }
}
function renderUpload() {
  if (view !== 'upload' || !U) return;
  const st = U.step, stepTxt = ['File', 'Match columns', 'Check ports', 'Review & save'];
  $('#u-steps').innerHTML = stepTxt.map((t, i) => `<span class="step ${i + 1 < st ? 'done' : i + 1 === st ? 'on' : ''}"><i>${i + 1 < st ? '✓' : i + 1}</i>${esc(t)}</span>`).join('');
  const f = U.file, rowsN = U.sheets ? Math.max(0, U.sheets[U.si].rows.length - U.hdr - 1) : 0;
  const c1 = `<section class="card"><h2><span class="num">1</span>File &amp; contract</h2>
<label class="drop" id="u-drop"><input type="file" id="u-file" accept=".xlsx,.xlsm,.csv,.txt,.pdf,.png,.jpg,.jpeg,.webp">${f ? `<b>${esc(f.name)}</b> · ${U.sheets ? `${rowsN.toLocaleString('en-US')} rows · sheet "${esc(U.sheets[U.si].name)}"` : U.kind === 'pdf' ? 'PDF — read by the AI assistant' : 'image — read by the AI assistant'}<br><span class="hint">Drop or click to choose another file</span>` : '<b>Choose the rate sheet</b> or drop it here<br><span class="hint">Excel (.xlsx), CSV, PDF or a photo / screenshot</span>'}</label>
<div class="g g2" style="margin-top:14px;gap:12px"><label class="f full"><span>Carrier</span>${carrierSel('u-car', U.carrier)}</label>
${U.carrier === '__other' ? `<label class="f full"><span>Carrier name</span><input id="u-car-o" value="${esc(U.carrier_other)}" placeholder="e.g. Arkas Line"></label>` : ''}
<label class="f full"><span>Contract / amendment no.</span><input data-u="contract_no" value="${esc(U.contract_no)}" placeholder="e.g. 25-118 · amendment 4"></label>
<label class="f"><span>Valid from</span><input type="date" data-u="valid_from" value="${esc(U.valid_from)}"></label><label class="f"><span>Valid to</span><input type="date" data-u="valid_to" value="${esc(U.valid_to)}"></label></div>
${U.repl.length ? `<div style="margin-top:10px"><span class="hint">Active contract sheets of this carrier — tick the ones this upload replaces:</span>${U.repl.map(x => `<label class="chk" style="min-height:30px"><input type="checkbox" data-repl="${x.id}" ${U.replaces.has(x.id) ? 'checked' : ''}><span>${esc(x.contract_no || 'no contract no.')} · ${esc([fmtD(x.valid_from, false), fmtD(x.valid_to)].filter(Boolean).join(' – '))} · ${x.rates.toLocaleString('en-US')} rates</span></label>`).join('')}</div>` : ''}
<p class="hint" style="margin-bottom:0">Dates written in the sheet itself win over these, row by row.</p></section>`;
  let c2;
  if (!f) c2 = '<section class="card"><h2><span class="num">2</span>Match the columns</h2><div class="empty">Choose the file first.</div></section>';
  else if (!U.sheets) c2 = `<section class="card"><h2><span class="num">2</span>Read with the AI assistant</h2>
${U.busy === 'ai' ? '<div class="empty">Reading the document… this can take a minute or two for a long contract.</div>' : U.ai ? `<p style="margin-top:0"><b class="ok-t">✓ ${(U.ai.rates || []).length.toLocaleString('en-US')} rates read</b> from ${esc(f.name)}${U.ai.meta?.carrier ? ` · carrier on the document: <b>${esc(U.ai.meta.carrier)}</b>` : ''}.</p><p class="hint">Figures are copied as written in the document. You check the ports next, and every rate before it is saved.</p>`
  : `<p style="margin-top:0">The AI assistant reads every port pair, container size, ocean freight, surcharge, transit and free time from the ${U.kind === 'pdf' ? 'PDF' : 'image'}. Choose the carrier first if you know it.</p>`}
<div class="tbar" style="margin:12px 0 0"><span class="sp"></span>${U.ai ? '<button class="btn" data-act="u-ai">Read again</button><button class="btn btn-p" data-act="u-ports">Next: check ports →</button>' : `<button class="btn btn-p" data-act="u-ai" ${U.busy ? 'disabled' : ''}>✦ Read with AI</button>`}</div></section>`;
  else {
    const { headers, data } = sheetData(), ex = c => { const r = data.find(r => str(r[c])); return r ? str(r[c]) : ''; };
    c2 = `<section class="card"><h2><span class="num">2</span>Match the columns <span class="r hint">matched automatically — change any that are wrong</span></h2>
<div class="tbar">${U.sheets.length > 1 ? `<label class="f" style="min-width:180px"><span>Sheet</span><select class="tin" id="u-sheet">${U.sheets.map((s, i) => `<option value="${i}" ${i === U.si ? 'selected' : ''}>${esc(s.name)} (${s.rows.length} rows)</option>`).join('')}</select></label>` : ''}
<label class="f" style="width:130px"><span>Header row</span><input class="tin" type="number" min="1" max="50" id="u-hdr" value="${U.hdr + 1}"></label><span class="sp"></span><button class="btn" data-act="u-map-ai" ${U.busy ? 'disabled' : ''}>${U.busy === 'map' ? 'Matching…' : '✦ Match with AI'}</button></div>
<div class="tw scroll" style="border:0"><table class="lt"><thead><tr><th>Column in the sheet</th><th>Means</th><th>Example</th><th></th></tr></thead><tbody>
${headers.map((h, c) => h ? `<tr><td><b>${esc(h)}</b></td><td><select class="tin" data-col="${c}">${FIELDS.map(([k, l]) => `<option value="${k}" ${(U.map[c] || '') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td><td class="hint">${esc(ex(c).slice(0, 40))}</td><td>${U.map[c] ? '<span class="ok-t">✓ matched</span>' : '<span class="hint">ignored</span>'}</td></tr>` : '').join('')}</tbody></table></div>
<div class="tbar" style="margin:12px 0 0"><span class="hint">Rates per container size in separate columns (20' / 40' / 40'HC) or one rate column with a container-type column both work. Surcharge columns keep their name as the code (BAF, LSS…).</span><span class="sp"></span><button class="btn btn-p" data-act="u-ports" ${U.busy ? 'disabled' : ''}>Next: check ports →</button></div></section>`;
  }
  let c3 = '';
  if (U.busy === 'ports') c3 = '<section class="card" id="u-ports"><h2><span class="num">3</span>Check ports</h2><div class="empty">Looking up the port names…</div></section>';
  else if (U.ports) {
    const need = U.ports.filter(p => !p.chosen).length;
    c3 = `<section class="card" id="u-ports"><h2><span class="num">3</span>Check ports <span class="r hint">${U.ports.length} port names · ${U.ports.length - need} recognised${need ? ` · <b class="warn-t">${need} need you</b>` : ''}</span></h2>
<div class="tw scroll" style="border:0"><table class="lt"><thead><tr><th>Name in the sheet</th><th style="min-width:280px">Port</th><th style="min-width:220px">Another port</th><th class="n">Rates</th></tr></thead><tbody>
${U.ports.map((p, i) => { const opts = [...p.matches]; if (p.chosen && !opts.some(m => m.code === p.chosen)) opts.unshift({ code: p.chosen, label: p.label });
  return `<tr><td><b>${esc(p.name)}</b></td><td><select class="tin" data-port="${i}"><option value="">${opts.length ? `— choose (${opts.length} match${opts.length > 1 ? 'es' : ''}) —` : '— no match: type in the next box —'}</option>${opts.map(m => `<option value="${esc(m.code)}" ${m.code === p.chosen ? 'selected' : ''}>${esc(m.label)}${m.port === false ? ' · not a sea port' : ''}</option>`).join('')}</select>
<span class="sm ${p.chosen ? (p.changed || (!p.pick && !p.remembered) ? 'ok-t' : '') : 'warn-t'}">${!p.chosen ? 'please choose' : p.changed || (!p.pick && !p.remembered) ? 'will be remembered for next time' : p.remembered ? 'remembered' : 'recognised'}</span></td>
<td><input class="tin" data-portq="${i}" placeholder="Type to find the port…"></td><td class="n">${p.rows.toLocaleString('en-US')}</td></tr>`; }).join('')}</tbody></table></div>
<div class="tbar" style="margin:12px 0 0"><span class="sp"></span><button class="btn btn-p" data-act="u-review">Next: review →</button></div></section>`;
  }
  let c4 = '';
  if (U.step >= 4 && U.built) {
    const { ok, waiting } = uFinal(), errs = U.built.errs, lanes = new Set(ok.map(r => r.pol + r.pod)).size, car = carrierOf(U.carrier, U.carrier_other);
    c4 = `<section class="card" id="u-review"><h2><span class="num">4</span>Review &amp; save</h2>
<p style="margin-top:0"><b>${ok.length.toLocaleString('en-US')} rates</b> ready on ${lanes} lane${lanes === 1 ? '' : 's'}${car ? ` · ${esc(car.name)}` : ' · <b class="bad-t">choose the carrier in step 1</b>'}${U.contract_no ? ' · ' + esc(U.contract_no) : ''}
${waiting.length ? ` · <span class="warn-t">${waiting.length.toLocaleString('en-US')} wait for a port (not saved)</span>` : ''} · ${errs.length ? `<span class="warn-t">${errs.length} row${errs.length > 1 ? 's' : ''} skipped</span>` : '0 rows skipped'}</p>
${errs.length ? `<details style="margin-bottom:10px"><summary class="hint">Show skipped rows</summary><ul class="hint">${errs.slice(0, 50).map(e => `<li>${esc(e)}</li>`).join('')}${errs.length > 50 ? `<li>… and ${errs.length - 50} more</li>` : ''}</ul></details>` : ''}
<div class="tw scroll" style="border:0"><table class="lt"><thead><tr><th>Origin</th><th>Destination</th><th>Equip.</th><th class="n">Ocean</th><th>Surcharges</th><th class="n">All-in</th><th>Transit</th><th>Free time</th><th>Valid</th></tr></thead><tbody>
${ok.slice(0, 40).map(r => { const allIn = r.ocean + r.surcharges.filter(s => !s.included).reduce((a, s) => a + s.amount, 0);
  return `<tr><td>${codeChip(r.pol)} <span class="sm">${esc(r.pol_name)}</span></td><td>${codeChip(r.pod)} <span class="sm">${esc(r.pod_name)}</span></td><td>${esc(r.equipment)}</td><td class="n amt">${usd(r.ocean)}</td><td><span class="sm" style="color:var(--text)">${esc(surTxt(r.surcharges))}</span></td><td class="n"><b class="mono">${usd(allIn)}</b></td><td>${r.transit_days ?? '—'}</td><td>${freeTxt(r)}</td><td><span class="sm">${esc([fmtD(r.valid_from || U.valid_from, false), fmtD(r.valid_to || U.valid_to)].filter(Boolean).join(' – ') || '—')}</span></td></tr>`; }).join('')}</tbody></table></div>
${ok.length > 40 ? `<p class="hint">First 40 of ${ok.length.toLocaleString('en-US')} shown.</p>` : ''}
<div class="tbar" style="margin:12px 0 0"><span class="sp"></span><button class="btn btn-p" data-act="u-save" ${U.busy || !ok.length ? 'disabled' : ''}>${U.busy === 'save' ? 'Saving…' : `Save ${ok.length.toLocaleString('en-US')} rates to the library`}</button></div></section>`;
  }
  $('#u-out').innerHTML = `<div class="g2c up">${c1}${c2}</div>${c3}${c4}`;
  $$('[data-portq]').forEach(inp => LocPick.attach(inp, { kind: 'port', onPick: (it) => { const p = U.ports[+inp.dataset.portq]; p.chosen = it.unlocode; p.label = LocPick.fmt(it); p.changed = p.chosen !== p.pick; renderUpload(); } }));
}

/* ======================= SAVE A SPOT RATE ======================= */
/* charges a carrier spot quote is usually broken down into — the same codes, "paid at" and basis as Freight Quotation,
 * so the breakup lands under origin / freight / destination when the rate is used in a quotation */
const CHG = [
  ['PUP', 'O', 'Pick-up / pre-carriage trucking'], ['OTHC', 'O', 'Origin terminal handling (THC)'], ['DOC', 'O', 'Export documentation fee', 'bl'],
  ['ISPS', 'O', 'ISPS / port security'], ['SEAL', 'O', 'Seal fee'], ['VGM', 'O', 'VGM / weighing'],
  ['OFR', 'F', 'Ocean freight'], ['BAF', 'F', 'Bunker adjustment (BAF)'], ['EBS', 'F', 'Emergency bunker surcharge'], ['LSS', 'F', 'Low sulphur surcharge'],
  ['PSS', 'F', 'Peak season surcharge'], ['GRI', 'F', 'General rate increase'], ['CAF', 'F', 'Currency adjustment (CAF)'], ['PCS', 'F', 'Port / canal congestion surcharge'],
  ['WRS', 'F', 'War risk / emergency surcharge'], ['IMO', 'F', 'Dangerous goods (IMO) surcharge'], ['OOGS', 'F', 'Out-of-gauge surcharge'], ['AMS', 'F', 'AMS / ENS advance filing', 'bl'],
  ['DTHC', 'D', 'Destination terminal handling'], ['DO', 'D', 'Delivery order / release', 'bl'], ['DEL', 'D', 'Delivery / on-carriage trucking']
].map(([code, sec, name, per]) => ({ code, sec, name, per: per || 'ctr' }));
const CHGM = Object.fromEntries(CHG.map(c => [c.code, c]));
const SEC_L = { O: 'Origin charges', F: 'Freight', D: 'Destination charges' }, SEC_S = { O: 'Origin', F: 'Freight', D: 'Destination' };
const QUICK = ['BAF', 'LSS', 'PSS', 'EBS', 'OTHC', 'DTHC', 'DOC', 'ISPS', 'SEAL'];
const MAX_LINES = 20, MAX_COLS = 6;
const unitOf = eqs => eqs.length && eqs.every(e => e === 'LCL') ? 'Per W/M' : 'Per container';
const cleanCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
/* the freight breakup of a saved rate, grouped by where it is paid (rate detail) */
function bkView(r) {
  const unit = r.equipment === 'LCL' ? 'per W/M' : 'per container';
  const rows = [{ code: 'OFR', desc: 'Ocean freight', sec: 'F', amount: r.ocean }, ...(r.surcharges || []).map(s => ({ ...s, desc: s.desc || CHGM[s.code]?.name || '', sec: s.sec || CHGM[s.code]?.sec || 'F', per: s.per || CHGM[s.code]?.per }))];
  const secs = ['O', 'F', 'D'].filter(k => rows.some(x => x.sec === k));
  const body = secs.map(k => { const xs = rows.filter(x => x.sec === k), sub = xs.reduce((a, x) => a + (x.included ? 0 : +x.amount || 0), 0);
    return `<tr class="bks"><td colspan="3">${SEC_L[k]}</td><td class="n">${secs.length > 1 ? usd(sub) : ''}</td></tr>` + xs.map(x => `<tr><td class="mono">${esc(x.code)}</td><td>${esc(x.desc)}</td><td><span class="sm">${x.per === 'bl' ? 'per B/L' : unit}</span></td><td class="n mono">${x.included ? 'incl.' : usd(x.amount)}</td></tr>`).join(''); }).join('');
  return `<table class="lt bkv"><tbody>${body}</tbody><tfoot><tr><td colspan="3"><b>All-in</b></td><td class="n"><b class="mono">${usd(r.all_in)}</b></td></tr></tfoot></table>`;
}
let SP = null;
const spLine = (code, n) => { const c = CHGM[code] || {}; return { code: code || '', desc: c.name || '', sec: c.sec || 'F', per: c.per || 'ctr', v: Array(n).fill('') }; };
const spNew = () => ({ file: null, preview: '', carrier: '', carrier_other: '', quote_ref: '', valid_from: todayISO(), valid_to: addDays(todayISO(), 7),
  por: '', pol: '', pod: '', fnd: '', via: '', transit: '', free_o: '', free_d: '', commodity: '', remarks: '',
  eqs: ['40HC'], lines: [spLine('OFR', 1)], src: 'manual', busy: false });
function rSpot() { if (!SP) SP = spNew(); renderSpot(); }
/* re-draw after the browser has moved focus (Tab), and put the cursor back where it went */
function spRedraw() {
  setTimeout(() => {
    const a = document.activeElement, d = a?.dataset || {};
    const key = d.spv != null ? `[data-spv="${d.spv}"][data-e="${d.e}"]` : d.spl ? `[data-spl="${d.spl}"][data-i="${d.i}"]` : d.spe != null ? `[data-spe="${d.spe}"]` : a?.id ? '#' + a.id : '';
    renderSpot(); if (key) $(key)?.focus();
  }, 0);
}
/* subtotals of one container column: { O, F, D, all } — null until the ocean freight is entered */
function spTot(i) {
  const o = num(SP.lines[0].v[i]); if (!(o > 0)) return null;
  const t = { O: 0, F: o, D: 0 }; SP.lines.slice(1).forEach(l => { const a = isIncl(l.v[i]) ? 0 : num(l.v[i]); if (a > 0) t[l.sec] += a; });
  t.all = t.O + t.F + t.D; return t;
}
function spTotals() { SP.eqs.forEach((e, i) => { const t = spTot(i); ['O', 'F', 'D', 'all'].forEach(k => { const c = $(`[data-tot="${k}${i}"]`); if (c) c.textContent = usd(t ? t[k] : null); }); }); }
function renderSpot() {
  if (view !== 'spot' || !SP) return;
  $('#sp-prev').innerHTML = SP.file ? `<br><b>${esc(SP.file.name)}</b> attached · <a href="#" data-act="sp-unfile">remove</a>${SP.preview ? `<br><img src="${SP.preview}" alt="Attached quote">` : ''}` : '';
  const f = (lbl, inner, opt) => `<label class="f"><span>${lbl}${opt ? ' <i class="optl">optional</i>' : ''}</span>${inner}</label>`;
  const inp = (k, ph = '', more = '') => `<input data-sp="${k}" id="sp-${k}" value="${esc(SP[k])}" placeholder="${esc(ph)}" ${more}>`;
  $('#sp-form').innerHTML = `<h2><span class="num">2</span>Carrier, routing &amp; validity</h2>
<div class="g g2" style="gap:12px">${f('Carrier', carrierSel('sp-car', SP.carrier))}${f('Carrier quote no.', inp('quote_ref', 'Quote / offer ID on the carrier\'s site', 'maxlength="80"'), 1)}
${SP.carrier === '__other' ? `${f('Carrier name', `<input id="sp-car-o" value="${esc(SP.carrier_other)}">`)}<span></span>` : ''}
${f('Valid from', `<input type="date" data-sp="valid_from" value="${esc(SP.valid_from)}">`)}${f('Valid until', `<input type="date" data-sp="valid_to" value="${esc(SP.valid_to)}">`)}
${f('Place of receipt', inp('por', 'Inland point or door — empty when the rate starts at the port'), 1)}${f('Origin port (POL)', inp('pol', 'Type to find the port…'))}
${f('Destination port (POD)', inp('pod', 'Type to find the port…'))}${f('Final delivery', inp('fnd', 'Inland point or door — empty when the rate ends at the port'), 1)}
${f('Transshipment via', inp('via', 'Empty for a direct service'), 1)}${f('Transit days', inp('transit', '', 'inputmode="numeric"'))}
<div class="g g2" style="gap:8px">${f('Free days origin', inp('free_o', '', 'inputmode="numeric"'))}${f('Free days dest.', inp('free_d', '', 'inputmode="numeric"'))}</div>${f('Commodity', inp('commodity', 'e.g. FAK / general cargo', 'maxlength="120"'), 1)}</div>`;
  const unit = unitOf(SP.eqs), secs = ['O', 'F', 'D'].filter(k => SP.lines.some(l => l.sec === k)), have = new Set(SP.lines.map(l => l.code));
  const sel = (k, j, opts, cur) => `<select class="tin" data-spl="${k}" data-i="${j}" aria-label="${k === 'sec' ? 'Paid at' : 'Basis'}">${opts.map(([v, t]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const cell = (j, i) => `<td class="n"><input class="tin amt" data-spv="${j}" data-e="${i}" value="${esc(SP.lines[j].v[i])}" placeholder="—" aria-label="${esc((SP.lines[j].code || 'Charge') + ' ' + SP.eqs[i])}"></td>`;
  $('#sp-bk').innerHTML = `<h2><span class="num">3</span>Freight breakup</h2><p class="hint" style="margin:-4px 0 12px">All amounts in USD, ${unit.toLowerCase()} unless the basis is per B/L. Type <b>incl</b> when the charge is included in the ocean freight. Charges are grouped by where they are paid, so they land under origin, freight or destination in a quotation.</p>
<div class="tw"><table class="lt bk"><thead><tr><th class="bk-c">Charge</th><th class="bk-s">Paid at</th><th class="bk-s">Basis</th>
${SP.eqs.map((e, i) => `<th class="n bk-e"><div class="eqh"><select class="tin" data-spe="${i}" aria-label="Container type">${EQ.map(x => `<option value="${x}" ${x === e ? 'selected' : ''}>${x}</option>`).join('')}</select>${SP.eqs.length > 1 ? `<button class="btn btn-s btn-g" data-act="sp-coldel" data-i="${i}" aria-label="Remove ${e}">✕</button>` : ''}</div></th>`).join('')}<th class="bk-x"></th></tr></thead><tbody>
<tr><td><b class="mono">OFR</b> <span class="sm" style="display:inline">Ocean freight</span></td><td>Freight</td><td>${unit}</td>${SP.eqs.map((e, i) => cell(0, i)).join('')}<td></td></tr>
${SP.lines.slice(1).map((l, k) => { const j = k + 1; return `<tr><td><div class="bkc"><input class="tin mono" list="sp-codes" data-spl="code" data-i="${j}" value="${esc(l.code)}" placeholder="Code" maxlength="12" aria-label="Charge code"><input class="tin" data-spl="desc" data-i="${j}" value="${esc(l.desc)}" placeholder="Description" maxlength="60" aria-label="Description"></div></td>
<td>${sel('sec', j, [['O', 'Origin'], ['F', 'Freight'], ['D', 'Destination']], l.sec)}</td><td>${sel('per', j, [['ctr', unit], ['bl', 'Per B/L']], l.per)}</td>${SP.eqs.map((e, i) => cell(j, i)).join('')}<td><button class="btn btn-s btn-g" data-act="sp-linedel" data-i="${j}" aria-label="Remove charge">✕</button></td></tr>`; }).join('')}</tbody>
<tfoot>${secs.length > 1 ? secs.map(k => `<tr class="bkt"><td colspan="3">${SEC_L[k]}</td>${SP.eqs.map((e, i) => `<td class="n mono" data-tot="${k}${i}"></td>`).join('')}<td></td></tr>`).join('') : ''}
<tr class="bka"><td colspan="3">All-in</td>${SP.eqs.map((e, i) => `<td class="n"><b class="mono" data-tot="all${i}"></b></td>`).join('')}<td></td></tr></tfoot></table></div>
<datalist id="sp-codes">${CHG.filter(c => c.code !== 'OFR').map(c => `<option value="${c.code}">${esc(c.name)} — ${SEC_S[c.sec].toLowerCase()}</option>`).join('')}</datalist>
<div class="tbar" style="margin:10px 0 0"><span class="hint">Add charge</span>${QUICK.filter(c => !have.has(c)).map(c => `<button class="btn btn-s" data-act="sp-addl" data-code="${c}" title="${esc(CHGM[c].name)}">＋ ${c}</button>`).join('')}<button class="btn btn-s" data-act="sp-addl" data-code="">＋ Other charge</button><span class="sp"></span>${SP.eqs.length < MAX_COLS ? '<button class="btn btn-s" data-act="sp-col">＋ Container type</button>' : ''}</div>
<label class="f" style="margin-top:14px"><span>Remarks (sailing, vessel, conditions)</span><input data-sp="remarks" value="${esc(SP.remarks)}" maxlength="300" placeholder="e.g. vessel MSC Anna 512W, ETD Dec 12 · subject to space and equipment"></label>
<div class="tbar" style="margin:14px 0 0"><span class="sp"></span><button class="btn" data-act="sp-reset">Clear</button><button class="btn btn-p" data-act="sp-save" ${SP.busy ? 'disabled' : ''}>Save spot rate</button></div>`;
  spTotals();
  [['#sp-pol', 'port'], ['#sp-pod', 'port'], ['#sp-via', 'port'], ['#sp-por', 'any'], ['#sp-fnd', 'any']].forEach(([s, kind]) => LocPick.attach($(s), { kind, onPick: (it, inp) => { SP[inp.dataset.sp] = LocPick.fmt(it); } }));
}
async function spFile(file) {
  if (!file) return;
  if (!FILE_OK[file.type] && !/\.(pdf|png|jpe?g|webp|gif)$/i.test(file.name)) return toast('Attach a PDF or an image (PNG, JPG, WEBP)', 'err');
  if (file.size > 4.2e6) return toast('The file is larger than 4 MB', 'err');
  SP.file = file; SP.preview = /^image\//.test(file.type) ? await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.readAsDataURL(file); }) : '';
  renderSpot();
}
async function spAI() {
  const text = $('#sp-text').value.trim(); if (!SP.file && !text) return toast('Paste a screenshot, attach a file or paste the quote text first', 'err');
  SP.busy = true; const btn = $('[data-act="sp-ai"]'); btn.disabled = true; btn.textContent = 'Reading…';
  try {
    const car = carrierOf(SP.carrier, SP.carrier_other), payload = { kind: 'spot', text, carrier: car?.name || '', today: todayISO() };
    if (SP.file) payload.file = { media_type: SP.file.type || 'application/pdf', data: await readB64(SP.file) };
    const j = await ai('rate_extract', payload), rs = (j.rates || []).filter(r => str(r.pol) && str(r.pod));
    if (!rs.length) throw new Error('No rate found in the quote — fill in steps 2 and 3 by hand');
    const lane = r => str(r.pol) + '>' + str(r.pod), first = rs.filter(r => lane(r) === lane(rs[0])), others = new Set(rs.map(lane)).size - 1;
    const r0 = first[0], m = j.meta || {}, eqOf = r => normEq(r.equipment) || '40HC';
    if (!SP.carrier && (m.carrier || payload.carrier)) { SP.carrier = matchCarrier(m.carrier) || (m.carrier ? '__other' : ''); if (SP.carrier === '__other') SP.carrier_other = str(m.carrier).slice(0, 80); }
    SP.quote_ref = str(m.contract_no).slice(0, 80) || SP.quote_ref;
    SP.valid_from = toISO(r0.valid_from) || toISO(m.valid_from) || SP.valid_from; SP.valid_to = toISO(r0.valid_to) || toISO(m.valid_to) || SP.valid_to;
    SP.transit = int(r0.transit_days) || ''; SP.free_o = int(r0.free_days_origin) || ''; SP.free_d = int(r0.free_days_dest) || '';
    SP.por = str(r0.place_of_receipt).slice(0, 80); SP.fnd = str(r0.final_destination).slice(0, 80); SP.via = str(r0.via).slice(0, 80);
    SP.commodity = str(r0.commodity).slice(0, 120); SP.remarks = str(r0.remarks).slice(0, 300);
    /* the breakup: one column per container type, one row per charge code */
    SP.eqs = [...new Set(first.map(eqOf))].slice(0, MAX_COLS);
    SP.lines = [spLine('OFR', SP.eqs.length)];
    for (const r of first) {
      const i = SP.eqs.indexOf(eqOf(r)); if (i < 0) continue;
      if (num(r.rate) > 0 && !SP.lines[0].v[i]) SP.lines[0].v[i] = String(num(r.rate));
      for (const s of r.surcharges || []) {
        const code = cleanCode(s.code); if (!/^[A-Z][A-Z0-9]/.test(code) || code === 'OFR') continue;
        let l = SP.lines.find(x => x.code === code);
        if (!l) {
          if (SP.lines.length > MAX_LINES) continue;
          l = spLine(code, SP.eqs.length);
          if (!CHGM[code]) { l.desc = str(s.name).slice(0, 60); l.sec = { origin: 'O', destination: 'D' }[String(s.where || '').toLowerCase()] || 'F'; l.per = /^(bl|b\/l|bill|shipment)/i.test(String(s.per || '')) ? 'bl' : 'ctr'; }
          SP.lines.push(l);
        }
        if (s.included) l.v[i] = 'incl'; else if (num(s.amount) > 0) l.v[i] = String(num(s.amount));
      }
    }
    SP.src = SP.file ? (/^image\//.test(SP.file.type) ? 'image' : 'pdf') : 'text';
    const res = (await api('POST', '/rates/resolve-ports', { names: [str(r0.pol), str(r0.pod)] })).ports;
    const lbl = n => res[n]?.pick ? res[n].label : n;
    SP.pol = lbl(str(r0.pol)); SP.pod = lbl(str(r0.pod));
    const unsure = [SP.pol, SP.pod].filter(v => !portOf(v)?.code || portOf(v).country).length;
    toast(unsure ? 'Read ✓ — pick the port from the list where it is not recognised, then save' : others ? `Read ✓ — ${others} other lane${others > 1 ? 's' : ''} left out; use "Upload contract sheet" for many lanes` : 'Read ✓ — check the figures, then save', unsure || others ? '' : 'ok');
  } catch (e) { toast(e.message, 'err'); }
  SP.busy = false; btn.disabled = false; btn.textContent = '✦ Read with AI'; renderSpot();
}
async function spSave() {
  const car = carrierOf(SP.carrier, SP.carrier_other); if (!car) return toast('Choose the carrier', 'err');
  const pol = portOf(SP.pol), pod = portOf(SP.pod);
  if (!pol?.code || pol.country || !pod?.code || pod.country) return toast('Pick the origin and destination ports from the list', 'err');
  if (!SP.valid_to || SP.valid_to < todayISO()) return toast('"Valid until" must be today or later', 'err');
  if (SP.valid_from && SP.valid_from > SP.valid_to) return toast('"Valid from" is after "Valid until"', 'err');
  const ofr = SP.lines[0], cols = SP.eqs.map((e, i) => i).filter(i => num(ofr.v[i]) > 0);
  if (!cols.length) return toast('Enter the ocean freight (OFR) for at least one container type', 'err');
  const used = SP.lines.slice(1).filter(l => l.v.some(x => str(x)));
  const noCode = used.find(l => !/^[A-Z][A-Z0-9]{1,11}$/.test(l.code)); if (noCode) return toast('Give every charge a code of 2–12 letters, e.g. BAF', 'err');
  const dup = used.map(l => l.code).find((c, k, a) => a.indexOf(c) !== k); if (dup) return toast(`${dup} is listed twice — keep one row per charge`, 'err');
  for (const [j, l] of SP.lines.entries()) for (const i of SP.eqs.keys()) { const x = str(l.v[i]); if (x && num(x) == null && !(j && isIncl(x))) return toast(`${l.code || 'Charge'} · ${SP.eqs[i]}: enter an amount${j ? ' or "incl"' : ''}`, 'err'); }
  const place = (v, port) => { const s = str(v).slice(0, 80); const p = portOf(s); return !s || (p?.code && p.code === port.code) ? '' : s; };   // the port itself is not an inland point
  SP.busy = true; renderSpot();
  try {
    const rates = cols.map(i => ({ pol: pol.code, pol_name: pol.label || pol.code, pod: pod.code, pod_name: pod.label || pod.code, place_of_receipt: place(SP.por, pol), final_destination: place(SP.fnd, pod),
      via: str(SP.via).slice(0, 80), equipment: SP.eqs[i], ocean: num(ofr.v[i]),
      surcharges: used.map(l => { const x = str(l.v[i]), b = { code: l.code, desc: str(l.desc).slice(0, 60), sec: l.sec, ...(l.per === 'bl' ? { per: 'bl' } : {}) };
        return isIncl(x) ? { ...b, amount: 0, included: true } : num(x) > 0 ? { ...b, amount: num(x), included: false } : null; }).filter(Boolean),
      transit_days: int(SP.transit), free_days_origin: int(SP.free_o), free_days_dest: int(SP.free_d), commodity: str(SP.commodity).slice(0, 120), valid_from: SP.valid_from || null, remarks: str(SP.remarks).slice(0, 300) }));
    await api('POST', '/rates/sheets', { kind: 'spot', carrier: car.id, carrier_name: car.name, contract_no: str(SP.quote_ref).slice(0, 80), valid_from: SP.valid_from || todayISO(), valid_to: SP.valid_to, source: SP.src, file_name: SP.file?.name || '', rates });
    toast(`Spot rate saved — ${car.name} ${pol.code} → ${pod.code}. Everyone can find it in Search now.`, 'ok');
    $('#s-pol').value = SP.pol; $('#s-pod').value = SP.pod; $('#s-por').value = rates[0].place_of_receipt; $('#s-fnd').value = rates[0].final_destination; $('#s-eq').value = SP.eqs[cols[0]]; $('#sp-text').value = '';
    SP = null; show('search'); doSearch();
  } catch (e) { SP.busy = false; toast(e.message, 'err'); renderSpot(); }
}

/* ======================= events (delegated — no inline handlers) ======================= */
document.addEventListener('click', e => {
  const t = e.target;
  const nav = t.closest('[data-v],[data-go]'); if (nav) { e.preventDefault(); show(nav.dataset.v || nav.dataset.go); return; }
  if (t.closest('#modal') && t.id === 'modal') return closeModal();
  const det = t.closest('[data-det]'); if (det) return rateDetail(RES.items[+det.dataset.det]);
  const sh = t.closest('[data-sheet]'); if (sh) { closeModal(); return viewSheet(+sh.dataset.sheet); }
  const del = t.closest('[data-del]'); if (del) return askDelete(+del.dataset.del);
  const ln = t.closest('[data-lane]'); if (ln) { const [a, b, an, bn] = ln.dataset.lane.split('|'); $('#s-pol').value = /\(/.test(an) ? an : a; $('#s-pod').value = /\(/.test(bn) ? bn : b; $('#s-por').value = $('#s-fnd').value = ''; $('#s-eq').value = ''; show('search'); doSearch(); return; }
  const a = t.closest('[data-act]'); if (!a) return; const act = a.dataset.act;
  if (a.tagName === 'A') e.preventDefault();
  ({
    close: closeModal,
    'sel-clear': () => { SEL.clear(); $$('[data-sel]').forEach(x => x.checked = false); renderSelbar(); },
    'to-quote': () => toQuote(!!a.dataset.into),
    'del-go': async () => { try { await api('DELETE', '/rates/sheets/' + a.dataset.id); closeModal(); toast('Deleted from the library', 'ok'); rLibrary(); } catch (err) { toast(err.message, 'err'); } },
    'u-reset': () => { U = uNew(); renderUpload(); },
    'u-ai': uReadAI, 'u-map-ai': uMapAI, 'u-ports': uPorts,
    'u-review': () => { if (U.ports.some(p => !p.chosen)) toast('Rates on ports still to choose are left out — you can save the rest now', ''); U.step = 4; renderUpload(); $('#u-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    'u-save': uSave,
    'sp-ai': spAI, 'sp-save': spSave,
    'sp-addl': () => {
      if (SP.lines.length > MAX_LINES) return toast(`At most ${MAX_LINES} charges besides the ocean freight`, 'err');
      SP.lines.push(spLine(a.dataset.code, SP.eqs.length)); renderSpot();
      $(`[data-spl="code"][data-i="${SP.lines.length - 1}"]`)?.[a.dataset.code ? 'blur' : 'focus']();
      if (a.dataset.code) $(`[data-spv="${SP.lines.length - 1}"][data-e="0"]`)?.focus();
    },
    'sp-linedel': () => { SP.lines.splice(+a.dataset.i, 1); renderSpot(); },
    'sp-col': () => { const e = EQ.find(x => x !== 'LCL' && !SP.eqs.includes(x)); if (!e || SP.eqs.length >= MAX_COLS) return; SP.eqs.push(e); SP.lines.forEach(l => l.v.push('')); renderSpot(); },
    'sp-coldel': () => { const i = +a.dataset.i; SP.eqs.splice(i, 1); SP.lines.forEach(l => l.v.splice(i, 1)); renderSpot(); },
    'sp-reset': () => { SP = spNew(); $('#sp-text').value = ''; renderSpot(); },
    'sp-unfile': () => { SP.file = null; SP.preview = ''; $('#sp-file').value = ''; renderSpot(); }
  }[act] || (() => {}))();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.sel != null) {
    const i = +t.dataset.sel;
    if (t.checked) { if (SEL.size >= 3) { t.checked = false; return toast('Up to 3 carrier options per quotation', 'err'); } SEL.set(i, RES.items[i]); } else SEL.delete(i);
    return renderSelbar();
  }
  if (t.id === 'u-file') return uFile(t.files[0]);
  if (t.id === 'u-car') { U.carrier = t.value; loadRepl(); return; }
  if (t.id === 'u-sheet') { U.si = +t.value; autoMap(); U.ports = null; U.built = null; U.step = 2; return renderUpload(); }
  if (t.id === 'u-hdr') { U.hdr = Math.max(0, Math.min(49, (+t.value || 1) - 1)); mapFromHeaders(); U.ports = null; U.built = null; U.step = 2; return renderUpload(); }
  if (t.dataset.col != null) { if (t.value) U.map[t.dataset.col] = t.value; else delete U.map[t.dataset.col]; U.ports = null; U.built = null; U.step = 2; return renderUpload(); }
  if (t.dataset.repl != null) { const id = +t.dataset.repl; t.checked ? U.replaces.add(id) : U.replaces.delete(id); return; }
  if (t.dataset.port != null) { const p = U.ports[+t.dataset.port], m = [...p.matches, { code: p.chosen, label: p.label }].find(x => x.code === t.value); p.chosen = t.value; p.label = m ? m.label : ''; p.changed = p.chosen !== p.pick; return renderUpload(); }
  if (t.id === 'sp-file') return spFile(t.files[0]);
  if (t.id === 'sp-car') { SP.carrier = t.value; return renderSpot(); }
  if (t.dataset.spe != null && SP) { const i = +t.dataset.spe; if (SP.eqs.some((x, k) => x === t.value && k !== i)) { const v = t.value; t.value = SP.eqs[i]; return toast(`${v} already has a column`, 'err'); } SP.eqs[i] = t.value; return spRedraw(); }
  if (t.dataset.spl && SP) {
    const l = SP.lines[+t.dataset.i]; if (!l) return;
    if (t.dataset.spl === 'code') { l.code = cleanCode(t.value); const c = CHGM[l.code]; if (c) { l.desc = c.name; l.sec = c.sec; l.per = c.per; } return spRedraw(); }
    if (t.dataset.spl === 'sec' || t.dataset.spl === 'per') { l[t.dataset.spl] = t.value; return spRedraw(); }
  }
  if (t.id === 'e-days') return rExpiring();
  if (t.id === 'l-st') return rLibrary();
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.u && U) { U[t.dataset.u] = t.value; if (t.dataset.u === 'contract_no' && U.repl.length) { U.replaces = new Set(U.repl.filter(x => t.value && (x.contract_no || '') === t.value.trim()).map(x => x.id)); $$('[data-repl]').forEach(c => c.checked = U.replaces.has(+c.dataset.repl)); } return; }
  if (t.id === 'u-car-o') { U.carrier_other = t.value; return; }
  if (t.id === 'sp-car-o') { SP.carrier_other = t.value; return; }
  if (t.dataset.sp && SP) { SP[t.dataset.sp] = t.value; return; }
  if (t.dataset.spv != null && SP) { SP.lines[+t.dataset.spv].v[+t.dataset.e] = t.value; return spTotals(); }
  if (t.dataset.spl === 'code' && SP) { SP.lines[+t.dataset.i].code = cleanCode(t.value); return; }
  if (t.dataset.spl === 'desc' && SP) { SP.lines[+t.dataset.i].desc = t.value; return; }
  if (t.id === 'l-q') { clearTimeout(libT); libT = setTimeout(rLibrary, 250); }
});
document.addEventListener('submit', e => { if (e.target.id === 's-form') { e.preventDefault(); doSearch(); } else if (e.target.id === 'h-form') { e.preventDefault(); doHistory(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
/* drag & drop and pasted screenshots */
document.addEventListener('dragover', e => { const d = e.target.closest?.('.drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
document.addEventListener('dragleave', e => { const d = e.target.closest?.('.drop'); if (d) d.classList.remove('over'); });
document.addEventListener('drop', e => { const d = e.target.closest?.('.drop'); if (!d) return; e.preventDefault(); d.classList.remove('over'); const f = e.dataTransfer.files[0]; if (d.id === 'u-drop') uFile(f); else if (d.id === 'sp-drop') spFile(f); });
document.addEventListener('paste', e => {
  if (view !== 'spot' || !SP) return;
  const f = [...(e.clipboardData?.items || [])].find(i => i.kind === 'file' && /^image\//.test(i.type))?.getAsFile();
  if (f) { e.preventDefault(); spFile(new File([f], 'pasted-screenshot.png', { type: f.type })); }
});
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v !== view) show(v); });

/* ======================= boot ======================= */
(async function boot() {
  $('#who').innerHTML = `<b>${esc(ME.name || '')}</b><small>${esc([ME.role_label, ME.team || ''].filter(Boolean).join(' · '))}</small>`;
  $('#s-eq').innerHTML = `<option value="">All equipment</option>${EQ.map(e => `<option value="${e}">${esc(EQ_LABEL[e])} (${e})</option>`).join('')}`;
  $('#h-eq').innerHTML = EQ.map(e => `<option value="${e}" ${e === '40HC' ? 'selected' : ''}>${esc(EQ_LABEL[e])} (${e})</option>`).join('');
  $('#s-eq').value = '40HC'; $('#s-date').value = todayISO();
  ['#s-pol', '#s-pod', '#h-pol', '#h-pod'].forEach(s => LocPick.attach($(s), { kind: 'port' }));
  ['#s-por', '#s-fnd'].forEach(s => LocPick.attach($(s), { kind: 'any' }));
  const last = LS.get('mgl_rate_last', null);
  if (last) { $('#s-pol').value = last.pol || ''; $('#s-pod').value = last.pod || ''; $('#s-por').value = last.por || ''; $('#s-fnd').value = last.fnd || ''; $('#s-eq').value = last.eq ?? '40HC'; $$('[data-view="search"] [data-k]').forEach(x => x.checked = !last.kinds || last.kinds.includes(x.dataset.k)); $('#h-pol').value = last.pol || ''; $('#h-pod').value = last.pod || ''; if (last.eq) $('#h-eq').value = last.eq; }
  if (FOR) {   // the quotation's lane, inland points, container type and cargo-ready date
    $('#s-pol').value = FOR.pol; $('#s-pod').value = FOR.pod; $('#s-por').value = FOR.por; $('#s-fnd').value = FOR.fnd;
    $('#s-eq').value = EQ.includes(FOR.eq) ? FOR.eq : '';
    $('#s-date').value = /^\d{4}-\d{2}-\d{2}$/.test(FOR.date) && FOR.date > todayISO() ? FOR.date : todayISO();
    const box = $('#s-for'); box.hidden = false;
    box.innerHTML = `<span>Finding rates for quotation <b>${esc(FOR.ref)}</b> — tick up to 3 rates and press <b>Add to ${esc(FOR.ref)}</b>.</span><span class="sp"></span><a class="btn btn-s" href="/quotation.html#open=${encodeURIComponent(FOR.ref)}">← Back to the quotation</a>`;
  }
  renderLinks();
  show(location.hash.slice(1) || 'search');
  if (FOR && view === 'search') {
    const a = portOf(FOR.pol), b = portOf(FOR.pod);
    if ((a || b) && !a?.bad && !b?.bad) doSearch();
    else toast('The quotation\'s ports were typed by hand — pick them from the list, then press Search', 'err');
  }
  api('GET', '/carriers').then(j => { PORTAL = Object.fromEntries((j.items || []).filter(x => x.portal_url).map(x => [x.id, x.portal_url])); renderLinks(); }).catch(() => {});
  if (view !== 'library') api('GET', '/rates/sheets').then(j => $('#n-lib').textContent = j.items.length || '').catch(() => {});
  if (view !== 'expiring') api('GET', '/rates/expiring?days=7').then(j => $('#n-exp').textContent = j.items.length || '').catch(() => {});
})();
})();
