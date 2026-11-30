/* =====================================================================
 * MGL Dashboard + Management Report System
 * Pulls Freight Quotation · Booking · Doc Receipt · CRM from PostgreSQL (/api/mis/data)
 * ===================================================================== */
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = v => { const x = parseFloat(String(v ?? '').replace(/[, $]/g, '')); return Number.isFinite(x) ? x : 0; };
const clone = o => JSON.parse(JSON.stringify(o));
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const pad2 = n => String(n).padStart(2, '0');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today = () => iso(new Date());
const D = s => { if (!s) return null; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)); if (m && String(s).length <= 10) return new Date(+m[1], +m[2] - 1, +m[3]); const d = new Date(s); return isNaN(d) ? null : d; };
const ym = s => { const d = D(s); return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` : ''; };
const ld = s => { if (!s) return ''; const t = String(s); if (t.length <= 10) return t; const d = new Date(t); return isNaN(d) ? t.slice(0, 10) : iso(d); };
const ymLabel = k => k ? `${MON[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}` : '';
const fmtD = s => { const d = D(s); return d ? `${pad2(d.getDate())}-${MON[d.getMonth()]}-${String(d.getFullYear()).slice(2)}` : ''; };
const usd = (v, dec = 0) => (v < 0 ? '-' : '') + '$' + Math.abs(+v || 0).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const usdK = v => { const a = Math.abs(v); return (v < 0 ? '-$' : '$') + (a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(0) + 'k' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'k' : Math.round(a)); };
const pct = (v, d = 1) => v == null || !isFinite(v) ? '—' : v.toFixed(d) + '%';
const int = v => Math.round(+v || 0).toLocaleString('en-US');
const first = s => String(s || '').split('\n')[0].trim();
const daysBetween = (a, b) => (D(b) - D(a)) / 864e5;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 3600); }

/* ======================= settings ======================= */
const DEF = { source: 'auto', storage: { url: '', key: '', user: '' }, ai: { endpoint: '', key: '' }, me: '', company: 'Miami Global Lines', fiscalStart: 1, dormantDays: 90, alertMargin: 12, concentration: 30, emailTo: '' };
let S = Object.assign(clone(DEF), LS.get('mgl_mis_settings', {}));
S.storage = Object.assign({}, DEF.storage, S.storage); S.ai = Object.assign({}, DEF.ai, S.ai);
if (!LS.get('mgl_mis_settings', null)) { for (const k of ['mgl_dr_settings', 'mgl_crm_settings', 'mgl_bk_settings', 'mgl_settings']) { const o = LS.get(k, null); if (o && o.storage && o.storage.url) { S.storage = { ...S.storage, url: o.storage.url, key: o.storage.key || '', user: o.storage.user || '' }; break; } } }
const saveS = () => LS.set('mgl_mis_settings', S);
const apiBase = () => (S.storage.url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
const apiReady = () => !!apiBase();
function hdrs(auth) { const h = { 'Content-Type': 'application/json' }; if (S.storage.key) h['X-API-Key'] = S.storage.key; if (S.storage.user || S.me) h['X-User'] = S.storage.user || S.me; if (auth) h.Authorization = auth; return h; }
async function api(method, path, body) { const r = await fetch(apiBase() + '/api' + path, { method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; throw e; } return j; }
const aiEndpoint = () => (S.ai.endpoint || '').trim() || (SRC === 'api' ? apiBase() + '/api/ai' : '');
const aiOn = () => !!aiEndpoint();
async function aiCall(task, payload) { const r = await fetch(aiEndpoint(), { method: 'POST', headers: hdrs(S.ai.key), body: JSON.stringify({ task, app: 'MGL MIS', payload }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'AI endpoint returned ' + r.status); return j; }

/* ======================= data model ======================= */
let SCOPE = null, PEOPLE = [];
const FXU = c => ({ USD: 1, EUR: 1.08, GBP: 1.27, AED: 0.2723, INR: 0.0119, CNY: 0.138, CAD: 0.72, MXN: 0.05 })[c || 'USD'] || 1;
let DATA = null, SRC = 'none', LOADED_AT = null, TARGETS = {}, REPORTS = LS.get('mgl_mis_reports', []), PINS = LS.get('mgl_mis_pins', ['k:exec_rev', 'p:rev_month', 'p:top_customers', 'p:carrier_score']);
const won = q => q.status === 'Accepted';
const lostS = q => ['Rejected', 'Expired'].includes(q.status);
const laneOf = (a, b) => `${a || '—'} → ${b || '—'}`;
function finish(d) {
  // enrich + cross-link
  d.quotes.forEach(q => { q.lane = laneOf(q.pol, q.pod); q.month = ym(q.date); q.margin = q.sell ? q.profit / q.sell * 100 : 0; q.won = won(q) ? 1 : 0; q.decided = (won(q) || lostS(q)) ? 1 : 0; });
  d.bookings.forEach(b => { b.lane = laneOf(b.pol, b.pod); b.month = ym(b.date); });
  d.requests.forEach(r => { r.month = ym(r.date); r.reply_h = r.sent && r.resp ? Math.max(0, (new Date(r.resp) - new Date(r.sent)) / 36e5) : null; r.confirmed = r.status === 'Confirmed' ? 1 : 0; });
  d.receipts.forEach(r => { r.month = ym(r.date); r.dwell = r.received && r.delivered ? Math.max(0, daysBetween(r.received, r.delivered)) : r.received && r.status === 'Received at warehouse' ? Math.max(0, daysBetween(r.received, new Date())) : null; });
  d.orgs.forEach(o => { o.month = ym(o.date); o.type = (o.types || [])[0] || 'OTHER'; o.days_idle = o.last_activity ? Math.round(daysBetween(o.last_activity, new Date())) : null; o.is_customer = (o.types || []).includes('CUSTOMER') ? 1 : 0; });
  d.invoices = (d.invoices || []).map(x => (x.month = ym(x.date), x));
  d.activities.forEach(a => { a.month = ym(a.date); a.overdue = a.type === 'Task' && !a.done && a.due && D(a.due) < D(today()) ? 1 : 0; });
  const byRef = {}; const J = r => byRef[r] = byRef[r] || { ref: r };
  d.jobs.forEach(j => Object.assign(J(j.ref), j));
  d.quotes.forEach(q => { const j = J(q.ref); if (!j.quote_no || q.rev >= (j.rev || 0)) Object.assign(j, { quote_no: q.qno, quote_status: q.status, sell: q.sell, profit: q.profit, margin: q.margin, rev: q.rev, mode: j.mode || q.mode, client: j.client || q.client, pol: j.pol || q.pol, pod: j.pod || q.pod, sales: j.sales || q.sales, date: j.date || q.date }); });
  d.bookings.forEach(b => Object.assign(J(b.ref), { booking_status: b.status, carrier: b.carrier, bkg_no: b.bkg_no, etd: b.etd, mode: J(b.ref).mode || b.mode, client: J(b.ref).client || b.shipper, pol: J(b.ref).pol || b.pol, pod: J(b.ref).pod || b.pod, date: J(b.ref).date || b.date }));
  d.receipts.forEach(r => { if (!r.ref) return; const j = J(r.ref); if (!j.dr_no || r.status !== 'Cancelled') Object.assign(j, { dr_no: r.dr_no, dr_status: r.status, dr_units: r.units, dr_cutoff: r.cutoff, date: j.date || r.date }); });
  d.jobs = Object.values(byRef).map(j => { if (!j.team) { const s = d.quotes.find(q => q.ref === j.ref) || d.bookings.find(x => x.ref === j.ref); if (s) { j.team = s.team; j.emp = s.emp; } } j.stage = j.stage || (j.dr_status === 'Delivered to terminal' ? 'DOC_RECEIPT' : j.dr_no ? 'DOC_RECEIPT' : j.booking_status ? 'BOOKING' : 'QUOTATION'); j.lane = laneOf(j.pol, j.pod); j.month = ym(j.date); j.sell = N(j.sell); j.profit = N(j.profit); return j; });
  return d;
}
const DIRL = (c, m) => m === 'TRUCK' || c === 'DOMESTIC' ? 'Domestic' : c === 'IMPORT' ? 'Import' : 'Export';
const MODEN = { FCL: 'FCL', LCL: 'LCL', OOG: 'OOG', BB: 'Breakbulk', BREAKBULK: 'Breakbulk', RORO: 'RoRo', AIR: 'Air', TRUCK: 'Trucking (USA)' };
function fromServer(j) {
  const q = (j.quotes || []).map(x => ({ dir: DIRL(x.direction, x.mode), ref: x.mgl_ref, qno: x.quote_no, rev: N(x.rev), status: x.effective_status || x.status, date: ld(x.quote_date) || ld(x.created_at), valid: ld(x.valid_until), client: x.client || x.client_name || '', country: x.client_country || '', mode: x.mode || '', pol: x.pol || '', pod: x.pod || '', carrier: x.carrier || '', sell: N(x.total_sell_usd), profit: N(x.profit_usd), buy: N(x.total_sell_usd) - N(x.profit_usd), teu: N(x.teu), kg: N(x.chargeable_kg || x.gross_kg), sales: x.sales_person || '', sent: x.sent_at, transit: N(x.transit_days), commodity: x.commodity || '' }));
  const b = (j.bookings || []).map(x => ({ dir: DIRL(x.direction, x.mode), ref: x.mgl_ref, status: x.status, mode: x.mode || '', pol: x.pol || '', pod: x.pod || '', shipper: first(x.shipper), consignee: first(x.consignee), carrier: x.confirmed_carrier || '', bkg_no: x.carrier_booking_no || '', etd: ld(x.etd), teu: N(x.teu), kg: N(x.gross_kg), asked: N(x.carriers_asked), date: ld(x.created_at), first_sent: x.first_sent_at, by: x.created_by }));
  const rq = (j.requests || []).map(x => ({ ref: x.mgl_ref, carrier: x.carrier_name || x.carrier_id, channel: x.channel, status: x.status, sent: x.sent_at, resp: x.responded_at, date: ld(x.sent_at), bkg_no: x.carrier_booking_no }));
  const r = (j.receipts || []).map(x => ({ dr_no: x.dr_no, kind: x.kind, status: x.status, ref: x.mgl_ref, date: ld(x.date_issued) || ld(x.created_at), booking_no: x.booking_no, exporter: x.exporter || '', carrier: x.carrier || '', vessel: x.vessel || '', pod: x.pod || '', terminal: x.terminal || '', cutoff: x.port_cutoff, doc_cutoff: x.doc_cutoff, units: N(x.units), kg: N(x.gross_kg), trucker: x.trucker || '', received: ld(x.received_at), delivered: ld(x.delivered_at), issues: N(x.issues) }));
  const o = (j.orgs || []).map(x => ({ code: x.code, name: x.name, types: x.types || [], status: x.status, rating: N(x.rating) || null, owner: x.owner || '', city: x.city || '', country: x.country || '', insurance_exp: ld(x.insurance_exp), contract_exp: ld(x.contract_exp), last_activity: ld(x.last_activity), date: ld(x.created_at), contact: x.main_contact || '' }));
  const a = (j.activities || []).map(x => ({ company: x.company, type: x.type, subject: x.subject, due: ld(x.due), done: !!x.done, date: ld(x.at), by: x.by_user || '' }));
  const jobs = (j.jobs || []).map(x => ({ dir: DIRL(x.direction, x.mode), ref: x.mgl_ref, stage: x.stage, mode: x.mode, client: x.client, pol: x.pol, pod: x.pod, sales: x.sales_person, date: ld(x.created_at) }));
  TARGETS = {}; (j.targets || []).forEach(t => { (TARGETS[t.period] = TARGETS[t.period] || {})[t.metric] = N(t.value); });
  const OWN = {}; (j.owners || []).forEach(x => { OWN[x.mgl_ref] = { team: x.team_name || 'Unassigned', emp: x.owner_name || 'Unassigned' }; });
  const tag = x => { const o = OWN[x.ref] || { team: 'Unassigned', emp: 'Unassigned' }; x.team = o.team; x.emp = o.emp; return x; };
  [q, b, rq, r, jobs].forEach(arr => arr.forEach(tag));
  const JM = Object.fromEntries(jobs.map(x => [x.ref, x.mode])); r.forEach(x => { x.dir = 'Export'; if (JM[x.ref] && x.mode === undefined) x.mode = JM[x.ref]; });   // dock receipts are export cargo
  const inv = (j.invoices || []).map(x => { const due = ld(x.due_date), late = due && N(x.balance) > 0 && ['Approved', 'Sent', 'Partially paid'].includes(x.status) ? Math.round(daysBetween(due, new Date())) : null, sign = x.inv_type === 'Credit note' ? -1 : 1;
    return { inv_no: x.inv_no, ref: x.mgl_ref, status: late > 0 ? 'Overdue' : x.status, date: ld(x.inv_date), due, client: x.customer || '', total: sign * Math.abs(N(x.total)) * FXU(x.currency), balance: N(x.balance) * FXU(x.currency), paid: N(x.paid) * FXU(x.currency), profit: N(x.profit) * FXU(x.currency), overdue: late > 0 ? 1 : 0,
      aging: late == null ? (N(x.balance) > 0 ? 'Not yet sent' : 'Settled') : late <= 0 ? 'Current' : late <= 30 ? '1–30 days' : late <= 60 ? '31–60 days' : late <= 90 ? '61–90 days' : '90+ days', team: x.team_name || 'Unassigned', emp: x.owner_name || 'Unassigned' }; });
  SCOPE = j.scope || null; PEOPLE = j.people || [];
  return finish({ quotes: q, bookings: b, requests: rq, receipts: r, orgs: o, activities: a, jobs, compliance: j.compliance || [], invoices: inv });
}
function fromBrowser() {
  const files = LS.get('mgl_files', {}), bk = LS.get('mgl_bookings', {}), dr = LS.get('mgl_dock_receipts', {}), crm = LS.get('mgl_crm_orgs', {});
  const q = Object.values(files).map(f => { const qq = f.quote || {}; let sell = 0, buy = 0; (qq.charges || []).forEach(c => { const n = N(c.qty) || 1; sell += n * N(c.sell); buy += n * N(c.buy); });
    const st = ['Draft', 'Sent'].includes(qq.status) && qq.valid && D(qq.valid) < D(today()) ? 'Expired' : qq.status || 'Draft';
    return { dir: qq.mode === 'TRUCK' ? 'Domestic' : qq.dir === 'Import' ? 'Import' : 'Export', ref: f.ref, qno: `${f.ref}-Q${qq.rev || 1}`, rev: qq.rev || 1, status: st, date: qq.date || f.created, valid: qq.valid, client: f.client?.company || '', country: f.client?.country || '', mode: qq.mode || '', pol: qq.pol || '', pod: qq.pod || '', carrier: qq.carrier || '', sell, buy, profit: sell - buy, teu: (qq.equipment || []).reduce((a, e) => a + N(e.qty) * (/^20/.test(e.type) ? 1 : /^4/.test(e.type) ? 2 : 0), 0), kg: N(qq.gross), sales: qq.sales || '', sent: qq.sent_at, transit: N(qq.transit), commodity: qq.commodity || '' }; });
  const rq = []; const b = Object.values(bk).map(x => { const d = x.form || {}; const conf = Object.entries(x.req || {}).find(([, r]) => r.status === 'Confirmed');
    Object.entries(x.req || {}).forEach(([id, r]) => rq.push({ ref: x.ref, carrier: id.toUpperCase(), channel: r.channel || 'EMAIL', status: r.status || 'Not sent', sent: r.sent_at, resp: r.resp_at, date: String(r.sent_at || '').slice(0, 10) }));
    return { dir: d.mode === 'TRUCK' ? 'Domestic' : d.dir === 'Import' ? 'Import' : 'Export', ref: x.ref, status: x.status || 'Draft', mode: d.mode || '', pol: d.pol || '', pod: d.pod || '', shipper: first(d.shipper), consignee: first(d.consignee), carrier: conf ? conf[0].toUpperCase() : '', bkg_no: conf ? conf[1].bkg_no : '', etd: conf ? conf[1].etd : d.etd, teu: (d.containers || []).reduce((a, c) => a + N(c.qty) * (/20/.test(c.type) ? 1 : 2), 0), kg: (d.cargo || []).reduce((a, c) => a + N(c.gross), 0), asked: (d.carriers || []).length, date: String(x.created || x.updated || '').slice(0, 10) }; });
  const r = Object.values(dr).map(x => { const f = x.f || {}, rows = (x.rows || []).filter(z => z && Object.values(z).some(Boolean));
    return { dr_no: x.dr_no, kind: x.kind, status: x.status, ref: x.ref || f.forwarder_ref || '', date: f.date_issued || String(x.created || '').slice(0, 10), booking_no: f.booking_no, exporter: first(f.exporter), carrier: f.carrier || '', vessel: f.vessel || '', pod: f.pod || '', terminal: f.loading_pier || f.roro_terminal || '', cutoff: f.port_cutoff || f.cargo_cutoff, doc_cutoff: f.doc_cutoff, units: rows.length, kg: rows.reduce((a, z) => a + N(z.weight_kg || z.gross_kg), 0), trucker: f.trucker || '', received: f.recv_date, delivered: f.deliv_date, issues: N(x.issues) }; });
  const acts = []; const o = Object.values(crm).filter(x => !x.deleted).map(x => { (x.acts || []).forEach(a => acts.push({ company: x.name, type: a.type, subject: a.subject, due: a.due, done: !!a.done, date: String(a.at || '').slice(0, 10), by: a.by || '' }));
    const last = (x.acts || []).map(a => a.at).filter(Boolean).sort().pop();
    return { code: x.code, name: x.name, types: x.types || [], status: x.status, rating: N(x.rating) || null, owner: x.owner || '', city: x.city || '', country: x.country || '', insurance_exp: x.comp?.insurance_exp, contract_exp: x.comp?.contract_exp, last_activity: last, date: x.created, contact: (x.contacts || [])[0]?.name || '' }; });
  const comp = []; o.forEach(x => [['insurance_exp', 'Insurance'], ['contract_exp', 'Contract']].forEach(([k, l]) => { if (x[k]) { const dl = Math.round(daysBetween(today(), x[k])); if (dl <= 90) comp.push({ code: x.code, name: x.name, types: x.types, document: l, expires: x[k], days_left: dl }); } }));
  TARGETS = LS.get('mgl_mis_targets', {});
  return finish({ quotes: q, bookings: b, requests: rq, receipts: r, orgs: o, activities: acts, jobs: [], compliance: comp });
}
/* realistic demo data (deterministic) so the system can be evaluated before live data exists */
function demoData() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)], wpick = (a, w) => { let t = rnd() * w.reduce((x, y) => x + y, 0); for (let i = 0; i < a.length; i++) { t -= w[i]; if (t <= 0) return a[i]; } return a[0]; };
  const CUST = ['ABC Exports LLC', 'Sunrise Auto Traders', 'Gulf Trading Co.', 'Andes Machinery SA', 'Caribe Foods Inc', 'Atlas Medical Supply', 'Lone Star Motors', 'Brickell Electronics', 'Orinoco Petro Parts', 'Global Paper Corp', 'Delta Agro Export', 'Keystone Tires', 'Pan-American Steel', 'Coral Gables Pharma', 'Everglades Marine', 'Doral Wholesale', 'Tampa Lumber Co', 'Nassau Building Supply'];
  const CW = [14, 12, 11, 8, 8, 6, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2];
  const LANES = [['Miami, FL', 'Jebel Ali, UAE'], ['Miami, FL', 'Santos, BR'], ['Savannah, GA', 'Rotterdam, NL'], ['Miami, FL', 'Cartagena, CO'], ['Houston, TX', 'Jebel Ali, UAE'], ['Jacksonville, FL', 'Lagos, NG'], ['Miami, FL', 'Puerto Cortes, HN'], ['Miami (MIA)', 'Dubai (DXB)'], ['New York, NY', 'Nhava Sheva, IN'], ['Jacksonville, FL', 'Tema, GH']];
  const MODES = ['FCL', 'FCL', 'FCL', 'FCL', 'LCL', 'AIR', 'RORO', 'RORO', 'OOG', 'BREAKBULK'];
  const CARR = ['MSC', 'Maersk', 'CMA CGM', 'Hapag-Lloyd', 'ONE', 'Höegh Autoliners', 'Grimaldi', 'Emirates SkyCargo'];
  const SALES = ['Sayed Haider', 'Maria Lopez', 'Rahul Mehta', 'Kevin Brooks'];
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth() - 17, 1), days = Math.round((now - start) / 864e5);
  const q = [], b = [], rq = [], r = [], o = [], a = []; let n = 0, drn = 0;
  for (let i = 0; i < 640; i++) {
    const d = new Date(start.getTime() + Math.pow(rnd(), 0.8) * days * 864e5), dd = iso(d), m = pick(MODES), ln = m === 'AIR' ? LANES[7] : pick(LANES), cl = wpick(CUST, CW), sales = pick(SALES);
    const seasonal = 1 + 0.18 * Math.sin((d.getMonth() + 2) / 12 * Math.PI * 2), growth = 0.85 + 0.35 * (d - start) / (now - start);
    const teu = m === 'FCL' ? wpick([1, 2, 4, 6, 10], [30, 35, 20, 10, 5]) * 2 : m === 'OOG' ? 2 : 0;
    const sell = Math.round((m === 'FCL' ? teu * (1100 + rnd() * 900) : m === 'AIR' ? 2500 + rnd() * 9000 : m === 'RORO' ? 1800 + rnd() * 5200 : m === 'LCL' ? 600 + rnd() * 1800 : 6000 + rnd() * 14000) * seasonal * growth);
    const mg = Math.max(0.04, Math.min(0.32, 0.15 + (rnd() - 0.5) * 0.16 - (sales === 'Kevin Brooks' ? 0.04 : 0) - (cl === 'ABC Exports LLC' ? 0.03 : 0)));
    const age = (now - d) / 864e5, valid = iso(new Date(d.getTime() + 14 * 864e5));
    let st = age < 6 ? wpick(['Draft', 'Sent'], [1, 3]) : wpick(['Accepted', 'Rejected', 'Expired', 'Sent', 'On hold'], [40 + (sales === 'Maria Lopez' ? 10 : 0), 22, 18, age < 16 ? 30 : 2, 3]);
    if (st === 'Sent' && age > 14) st = 'Expired';
    n++; const ref = `MGL-${String(d.getFullYear()).slice(2)}${pad2(d.getMonth() + 1)}-${String(n).padStart(5, '0')}`;
    q.push({ ref, qno: ref + '-Q1', rev: 1, status: st, date: dd, valid, client: cl, country: 'United States', mode: m, pol: ln[0], pod: ln[1], carrier: m === 'AIR' ? 'Emirates SkyCargo' : m === 'RORO' ? pick(['Höegh Autoliners', 'Grimaldi']) : pick(CARR.slice(0, 5)), sell, profit: Math.round(sell * mg), buy: Math.round(sell * (1 - mg)), teu, kg: Math.round(2000 + rnd() * 20000), sales, sent: dd, transit: 18 + Math.round(rnd() * 20), commodity: pick(['Auto parts', 'Used vehicles', 'Machinery', 'Foodstuff', 'Medical supplies', 'Tires', 'Paper rolls']) });
    if (st === 'Accepted') {
      const bd = new Date(d.getTime() + (1 + rnd() * 4) * 864e5); if (bd > now) continue;
      const carriersAsked = 1 + Math.floor(rnd() * 3), opts = [...CARR].sort(() => rnd() - 0.5).slice(0, carriersAsked); let confirmedBy = '';
      opts.forEach((c, k) => { const s2 = wpick(['Confirmed', 'Declined', 'Rolled', 'Sent'], [c === 'ONE' ? 40 : c === 'MSC' ? 70 : 60, c === 'ONE' ? 30 : 12, c === 'CMA CGM' ? 14 : 5, 8]); const fin = confirmedBy ? 'Cancelled' : s2; if (fin === 'Confirmed') confirmedBy = c;
        const sent = new Date(bd.getTime() + k * 36e5), resp = fin === 'Sent' ? null : new Date(sent.getTime() + (c === 'Maersk' ? 3 : c === 'ONE' ? 30 : 10) * 36e5 * (0.4 + rnd()));
        rq.push({ ref, carrier: c, channel: pick(['EMAIL', 'EMAIL', 'INTTRA', 'API']), status: fin, sent: sent.toISOString(), resp: resp && resp < now ? resp.toISOString() : null, date: iso(sent) }); });
      const bst = confirmedBy ? (rnd() < 0.05 ? 'Rolled' : 'Confirmed') : (now - bd) / 864e5 < 3 ? 'Awaiting carrier' : 'Declined';
      const etd = new Date(bd.getTime() + (7 + rnd() * 14) * 864e5);
      b.push({ ref, status: bst, mode: m, pol: ln[0], pod: ln[1], shipper: cl, consignee: 'Consignee ' + ln[1].split(',')[0], carrier: confirmedBy, bkg_no: confirmedBy ? confirmedBy.slice(0, 3).toUpperCase() + Math.floor(1e6 + rnd() * 9e6) : '', etd: iso(etd), teu, kg: Math.round(2000 + rnd() * 20000), asked: carriersAsked, date: iso(bd) });
      if (confirmedBy && ['FCL', 'RORO', 'OOG'].includes(m) && m !== 'AIR') {
        const kind = m === 'RORO' ? 'roro' : (rnd() < 0.35 ? 'vehicle' : 'container'), cut = new Date(etd.getTime() - 3 * 864e5), rcv = new Date(cut.getTime() - (1 + rnd() * 6) * 864e5);
        const delivered = cut < now ? new Date(Math.min(cut.getTime() + (rnd() < 0.92 ? -rnd() * 1.5 : rnd() * 1.2) * 864e5, now.getTime())) : null; drn++;
        const st2 = delivered ? 'Delivered to terminal' : rcv < now ? 'Received at warehouse' : 'Issued';
        r.push({ dr_no: 'MGL-DR-' + String(drn).padStart(6, '0'), kind, status: rnd() < 0.02 ? 'Cancelled' : st2, ref, date: iso(new Date(rcv.getTime() - 2 * 864e5)), booking_no: b.at(-1).bkg_no, exporter: cl, carrier: confirmedBy, vessel: pick(['MSC ANNA', 'MAERSK KENTUCKY', 'CMA CGM ROSSINI', 'HOEGH TRIGGER', 'GRANDE TEXAS']), pod: ln[1], terminal: pick(['SFCT – Port Miami', 'POMTOC – Port Miami', 'Blount Island – JAX', 'Garden City – SAV', 'Bayport – HOU']), cutoff: cut.toISOString().slice(0, 16), units: kind === 'container' ? Math.max(1, teu / 2) : 1 + Math.floor(rnd() * 4), kg: Math.round(3000 + rnd() * 18000), trucker: pick(['Sunshine Drayage', 'Port City Trucking', 'Magic City Haulers']), received: rcv < now ? iso(rcv) : null, delivered: delivered ? iso(delivered) : null, issues: rnd() < 0.15 ? 1 + Math.floor(rnd() * 3) : 0 });
      }
    }
  }
  const TYPES = ['CUSTOMER', 'CARRIER', 'NVOCC', 'AGENT', 'BROKER', 'TRUCKER', 'WAREHOUSE', 'INSURER', 'AIRLINE'];
  CUST.forEach((c, i) => { const last = q.filter(x => x.client === c).map(x => x.date).sort().pop(); o.push({ code: 'ORG-' + String(i + 1).padStart(6, '0'), name: c, types: ['CUSTOMER'], status: i > 15 ? 'Prospect' : 'Active', rating: 3 + Math.floor(rnd() * 3), owner: pick(SALES), city: pick(['Miami', 'Doral', 'Hialeah', 'Tampa', 'Orlando']), country: 'United States', last_activity: i % 5 === 4 ? iso(new Date(now.getTime() - (100 + rnd() * 120) * 864e5)) : last, date: iso(new Date(start.getTime() + rnd() * days * 864e5)) }); });
  for (let i = 0; i < 70; i++) { const t = pick(TYPES.slice(1)); const exp = rnd() < 0.3 ? iso(new Date(now.getTime() + (-20 + rnd() * 110) * 864e5)) : null;
    o.push({ code: 'ORG-' + String(o.length + 1).padStart(6, '0'), name: `${pick(['Atlantic', 'Pinnacle', 'Bayside', 'Coastal', 'Summit', 'Harbor', 'Eagle', 'Meridian', 'Tropic', 'Northstar'])} ${pick(['Logistics', 'Freight', 'Transport', 'Cargo', 'Shipping', 'Lines'])} ${t === 'TRUCKER' ? 'Trucking' : ''}`.trim() + ' ' + (i + 1), types: [t], status: wpick(['Active', 'Onboarding', 'On hold', 'Prospect'], [70, 10, 5, 15]), rating: 2 + Math.floor(rnd() * 4), owner: pick(SALES), city: pick(['Miami', 'Houston', 'Savannah', 'Dubai', 'Santos', 'Cartagena', 'Rotterdam', 'Lagos']), country: pick(['United States', 'United States', 'United Arab Emirates', 'Brazil', 'Colombia', 'Netherlands', 'Nigeria']), insurance_exp: ['TRUCKER', 'WAREHOUSE', 'BROKER'].includes(t) ? exp : null, contract_exp: ['CARRIER', 'AGENT', 'NVOCC'].includes(t) ? exp : null, last_activity: iso(new Date(now.getTime() - rnd() * 200 * 864e5)), date: iso(new Date(start.getTime() + rnd() * days * 864e5)) }); }
  for (let i = 0; i < 900; i++) { const dd = new Date(start.getTime() + rnd() * days * 864e5), t = wpick(['Call', 'Email', 'Meeting', 'Note', 'Task'], [30, 35, 8, 15, 12]); a.push({ company: pick(o).name, type: t, subject: t === 'Task' ? pick(['Send rate sheet', 'Renew COI', 'Follow up on quote', 'Collect W-9']) : pick(['Rate request', 'Booking follow-up', 'Service review', 'Intro call']), due: t === 'Task' ? iso(new Date(dd.getTime() + 7 * 864e5)) : null, done: t === 'Task' ? rnd() < 0.8 : true, date: iso(dd), by: pick(SALES) }); }
  const comp = []; o.forEach(x => [['insurance_exp', 'Insurance certificate'], ['contract_exp', 'Contract']].forEach(([k, l]) => { if (x[k]) { const dl = Math.round(daysBetween(today(), x[k])); if (dl <= 90) comp.push({ code: x.code, name: x.name, types: x.types, document: l, expires: x[k], days_left: dl }); } }));
  TARGETS = {}; for (let k = 0; k < 18; k++) { const d = new Date(now.getFullYear(), now.getMonth() - 12 + k, 1); TARGETS[ym(iso(d))] = { revenue: 165000, gp: 25000, margin: 15, win_rate: 45, bookings: 24 }; }
  return finish({ quotes: q, bookings: b, requests: rq, receipts: r, orgs: o, activities: a, jobs: [], compliance: comp });
}
async function loadData(quiet) {
  const want = S.source === 'auto' ? (apiReady() ? 'api' : 'browser') : S.source;
  setConn('loading');
  try {
    if (want === 'api') { const j = await api('GET', '/mis/data'); DATA = fromServer(j); SRC = 'api'; try { const rr = await api('GET', '/mis/reports'); if (rr.items) mergeServerReports(rr.items); } catch (e) {} }
    else if (want === 'demo') { DATA = demoData(); SRC = 'demo'; }
    else { DATA = fromBrowser(); SRC = 'browser'; }
  } catch (e) {
    if (!quiet) toast('Cannot reach the PostgreSQL API — showing this browser\'s data. ' + e.message, 'err');
    DATA = fromBrowser(); SRC = 'browser-fallback';
  }
  LOADED_AT = new Date(); setConn(); fillFilterLists(); render();
}
function setConn(st) {
  const el = $('#conn'), tm = LOADED_AT ? LOADED_AT.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  el.innerHTML = st === 'loading' ? '<b style="color:#F79009">●</b> Loading…' : SRC === 'api' ? `<b>●</b> PostgreSQL · ${tm}` : SRC === 'demo' ? `<b style="color:#7C3AED">●</b> Demo data` : SRC === 'browser-fallback' ? `<b style="color:var(--danger)">●</b> Server offline · browser data` : `<b style="color:#F79009">●</b> This browser · ${tm}`;
  $('#demo-banner').hidden = SRC !== 'demo';
}

/* ======================= period & global filters ======================= */
let F = Object.assign({ period: 'last_12m', from: '', to: '', mode: '', dir: '', sales: '', client: '', team: '', emp: '' }, LS.get('mgl_mis_filters', {}));
function fyStart(d) { const m = (+S.fiscalStart || 1) - 1; return new Date(d.getMonth() >= m ? d.getFullYear() : d.getFullYear() - 1, m, 1); }
function range(p = F.period, ref = new Date()) {
  const y = ref.getFullYear(), m = ref.getMonth(), t = new Date(y, m, ref.getDate());
  switch (p) {
    case 'this_month': return [new Date(y, m, 1), t];
    case 'last_month': return [new Date(y, m - 1, 1), new Date(y, m, 0)];
    case 'qtd': return [new Date(y, m - (m % 3), 1), t];
    case 'last_q': { const qs = m - (m % 3); return [new Date(y, qs - 3, 1), new Date(y, qs, 0)]; }
    case 'ytd': return [fyStart(ref), t];
    case 'last_90': return [new Date(t.getTime() - 89 * 864e5), t];
    case 'last_12m': return [new Date(y, m - 11, 1), t];
    case 'custom': return [D(F.from) || new Date(y, m, 1), D(F.to) || t];
    default: return [new Date(2000, 0, 1), t];
  }
}
function prevRange() { const [a, b] = range(); if (F.period === 'this_month' || F.period === 'last_month') return [new Date(a.getFullYear(), a.getMonth() - 1, 1), new Date(a.getFullYear(), a.getMonth(), Math.min(b.getDate(), new Date(a.getFullYear(), a.getMonth(), 0).getDate()))]; const len = b - a; return [new Date(a.getTime() - len - 864e5), new Date(a.getTime() - 864e5)]; }
const PERIODS = { this_month: 'This month', last_month: 'Last month', qtd: 'Quarter to date', last_q: 'Last quarter', ytd: 'Year to date', last_90: 'Last 90 days', last_12m: 'Last 12 months', all: 'All time', custom: 'Custom…' };
const periodLabel = () => { const [a, b] = range(); return `${PERIODS[F.period] || ''} (${fmtD(iso(a))} – ${fmtD(iso(b))})`; };
const inR = (s, r) => { const d = D(s); return d && d >= r[0] && d <= new Date(r[1].getTime() + 864e5 - 1); };
function gf(rows, r = range(), field = 'date') {
  return rows.filter(x => (!r || inR(x[field], r)) && (!F.mode || x.mode === F.mode || x.mode === undefined) && (!F.dir || x.dir === F.dir || x.dir === undefined) && (!F.sales || x.sales === F.sales || x.sales === undefined) && (!F.team || x.team === F.team || x.team === undefined) && (!F.emp || x.emp === F.emp || x.emp === undefined) && (!F.client || [x.client, x.shipper, x.exporter, x.company, x.name].some(v => v && String(v).toLowerCase().includes(F.client.toLowerCase()))));
}
function months(r = range()) { const out = []; let d = new Date(r[0].getFullYear(), r[0].getMonth(), 1); while (d <= r[1] && out.length < 60) { out.push(ym(iso(d))); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); } return out; }

/* ======================= KPI engine ======================= */
function kpis(r = range()) {
  const Q = gf(DATA.quotes, r), W = Q.filter(won), dec = Q.filter(q => won(q) || lostS(q)), B = gf(DATA.bookings, r), R = gf(DATA.receipts, r), RQ = gf(DATA.requests, r);
  const rev = W.reduce((a, q) => a + q.sell, 0), gp = W.reduce((a, q) => a + q.profit, 0);
  const openQ = DATA.quotes.filter(q => q.status === 'Sent' && (!q.valid || D(q.valid) >= D(today())) && (!F.mode || q.mode === F.mode) && (!F.dir || q.dir === F.dir) && (!F.sales || q.sales === F.sales));
  const conf = B.filter(b => b.status === 'Confirmed');
  const replies = RQ.filter(x => x.reply_h != null);
  const cust = new Set(W.map(q => q.client)), dl = R.filter(x => x.status === 'Delivered to terminal');
  const onTime = dl.filter(x => x.delivered && x.cutoff && D(x.delivered) <= D(x.cutoff)).length;
  return {
    revenue: rev, gp, margin: rev ? gp / rev * 100 : null, quotes: Q.length, quoted: Q.reduce((a, q) => a + q.sell, 0), won: W.length,
    win_rate: dec.length ? W.length / dec.length * 100 : null, pipeline: openQ.reduce((a, q) => a + q.sell, 0), pipelineN: openQ.length,
    bookings: B.length, confirmed: conf.length, teu: conf.reduce((a, b) => a + b.teu, 0), conf_rate: B.length ? conf.length / B.length * 100 : null,
    reply_h: replies.length ? replies.reduce((a, x) => a + x.reply_h, 0) / replies.length : null,
    receipts: R.length, units: R.reduce((a, x) => a + x.units, 0), delivered: dl.length, on_time: dl.length ? onTime / dl.length * 100 : null,
    customers: cust.size, avg_deal: W.length ? rev / W.length : null, new_customers: gf(DATA.orgs, r).filter(o => o.is_customer).length
  };
}
function target(metric, r = range()) { const ms = months(r); let t = 0, any = false; ms.forEach(m => { const v = TARGETS[m]?.[metric]; if (v != null) { any = true; t += +v; } }); if (!any) return null; return ['margin', 'win_rate'].includes(metric) ? t / ms.filter(m => TARGETS[m]?.[metric] != null).length : t; }
function monthly(metric, ms) {
  return ms.map(m => { const Q = DATA.quotes.filter(q => q.month === m && (!F.mode || q.mode === F.mode) && (!F.dir || q.dir === F.dir) && (!F.sales || q.sales === F.sales) && (!F.client || q.client.toLowerCase().includes(F.client.toLowerCase()))), W = Q.filter(won);
    const rev = W.reduce((a, q) => a + q.sell, 0), gp = W.reduce((a, q) => a + q.profit, 0), dec = Q.filter(q => won(q) || lostS(q)).length;
    return metric === 'revenue' ? rev : metric === 'gp' ? gp : metric === 'margin' ? (rev ? gp / rev * 100 : null) : metric === 'win_rate' ? (dec ? W.length / dec * 100 : null) : metric === 'quoted' ? Q.reduce((a, q) => a + q.sell, 0)
      : metric === 'bookings' ? DATA.bookings.filter(b => b.month === m && (!F.mode || b.mode === F.mode) && (!F.dir || b.dir === F.dir)).length : metric === 'teu' ? DATA.bookings.filter(b => b.month === m && b.status === 'Confirmed').reduce((a, b) => a + b.teu, 0) : metric === 'receipts' ? DATA.receipts.filter(x => x.month === m).length : 0; });
}
function forecast(vals, ahead = 3) { const pts = vals.map((v, i) => [i, v]).filter(p => p[1] != null); const n = pts.length; if (n < 4) return null; const sx = pts.reduce((a, p) => a + p[0], 0), sy = pts.reduce((a, p) => a + p[1], 0), sxx = pts.reduce((a, p) => a + p[0] * p[0], 0), sxy = pts.reduce((a, p) => a + p[0] * p[1], 0); const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), a = (sy - b * sx) / n; return Array.from({ length: ahead }, (_, k) => Math.max(0, a + b * (vals.length + k))); }
const sum = (a, f) => a.reduce((s, x) => s + (typeof f === 'function' ? f(x) : x[f] || 0), 0);
function groupBy(rows, key, f) { const m = new Map(); rows.forEach(x => { const k = (typeof key === 'function' ? key(x) : x[key]) || '(blank)'; if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return [...m.entries()].map(([k, v]) => ({ k, rows: v, ...(f ? f(v) : {}) })); }

/* ======================= insights & alerts (built-in AI) ======================= */
function insights() {
  const r = range(), pr = prevRange(), k = kpis(r), p = kpis(pr), out = [], chg = (a, b) => b ? (a - b) / Math.abs(b) * 100 : null;
  const dr = chg(k.revenue, p.revenue); if (dr != null) out.push({ lv: dr >= 0 ? 'ok' : 'w', t: `Won revenue ${usdK(k.revenue)} is <b>${dr >= 0 ? 'up' : 'down'} ${Math.abs(dr).toFixed(0)}%</b> vs the previous period (${usdK(p.revenue)}); gross profit ${usdK(k.gp)} (${dr >= 0 ? '' : ''}${pct(chg(k.gp, p.gp), 0)}).` });
  if (k.margin != null && p.margin != null && Math.abs(k.margin - p.margin) >= 1) out.push({ lv: k.margin < p.margin ? 'w' : 'ok', t: `Margin ${k.margin < p.margin ? 'fell' : 'improved'} from ${pct(p.margin)} to <b>${pct(k.margin)}</b>.` });
  if (k.margin != null && k.margin < +S.alertMargin) out.push({ lv: 'e', t: `Average margin ${pct(k.margin)} is below the ${S.alertMargin}% alert level.` });
  const tr = target('revenue', r); if (tr) out.push({ lv: k.revenue >= tr ? 'ok' : 'w', t: `Revenue is at <b>${Math.round(k.revenue / tr * 100)}%</b> of target (${usdK(tr)}).` });
  if (k.win_rate != null && p.win_rate != null && Math.abs(k.win_rate - p.win_rate) >= 3) out.push({ lv: k.win_rate < p.win_rate ? 'w' : 'ok', t: `Win rate ${k.win_rate < p.win_rate ? 'dropped' : 'rose'} to <b>${pct(k.win_rate, 0)}</b> (was ${pct(p.win_rate, 0)}).` });
  const W = gf(DATA.quotes, r).filter(won), byC = groupBy(W, 'client', v => ({ s: sum(v, 'sell') })).sort((a, b) => b.s - a.s), tot = sum(W, 'sell');
  if (byC.length && tot && byC[0].s / tot * 100 >= +S.concentration) out.push({ lv: 'w', t: `Customer concentration: <b>${esc(byC[0].k)}</b> is ${Math.round(byC[0].s / tot * 100)}% of won revenue — diversification risk.` });
  const top5 = byC.slice(0, 5).reduce((a, x) => a + x.s, 0); if (tot && byC.length > 5) out.push({ lv: 'i', t: `Top 5 customers bring ${Math.round(top5 / tot * 100)}% of revenue.` });
  const lowM = groupBy(W, 'client', v => ({ s: sum(v, 'sell'), g: sum(v, 'profit') })).filter(x => x.s > tot * 0.05 && x.g / x.s * 100 < +S.alertMargin); if (lowM.length) out.push({ lv: 'w', t: `Low-margin key accounts: ${lowM.slice(0, 3).map(x => `${esc(x.k)} (${pct(x.g / x.s * 100)})`).join(', ')}.` });
  if (k.pipeline) out.push({ lv: 'i', t: `Open pipeline: ${k.pipelineN} sent quotation(s) worth <b>${usdK(k.pipeline)}</b>. ${DATA.quotes.filter(q => q.status === 'Sent' && q.valid && daysBetween(today(), q.valid) >= 0 && daysBetween(today(), q.valid) <= 3).length} expire in 3 days — follow up.` });
  const RQ = gf(DATA.requests, r), sc = groupBy(RQ.filter(x => ['Confirmed', 'Declined', 'Rolled'].includes(x.status)), 'carrier', v => ({ n: v.length, c: v.filter(x => x.status === 'Confirmed').length })).filter(x => x.n >= 5).sort((a, b) => a.c / a.n - b.c / b.n);
  if (sc.length) out.push({ lv: sc[0].c / sc[0].n < 0.6 ? 'w' : 'i', t: `Weakest carrier confirmation: <b>${esc(sc[0].k)}</b> ${Math.round(sc[0].c / sc[0].n * 100)}% of ${sc[0].n} requests${sc.length > 1 ? `; best ${esc(sc.at(-1).k)} ${Math.round(sc.at(-1).c / sc.at(-1).n * 100)}%` : ''}.` });
  const cutRisk = DATA.receipts.filter(x => !['Delivered to terminal', 'Cancelled'].includes(x.status) && x.cutoff && (D(x.cutoff) - new Date()) / 36e5 < 72); if (cutRisk.length) out.push({ lv: 'e', t: `<b>${cutRisk.length}</b> dock receipt(s) with a port cut-off within 72 h not yet delivered.` });
  if (k.on_time != null) out.push({ lv: k.on_time < 90 ? 'w' : 'ok', t: `Cut-off compliance: ${pct(k.on_time, 0)} of delivered receipts made the port cut-off.` });
  const dorm = DATA.orgs.filter(o => o.is_customer && o.status === 'Active' && (o.days_idle == null || o.days_idle > +S.dormantDays)); if (dorm.length) out.push({ lv: 'w', t: `${dorm.length} active customer(s) with no activity for ${S.dormantDays}+ days: ${dorm.slice(0, 3).map(o => esc(o.name)).join(', ')}${dorm.length > 3 ? '…' : ''}.` });
  const exp = DATA.compliance.filter(c => c.days_left < 0), soon = DATA.compliance.filter(c => c.days_left >= 0 && c.days_left <= 30); if (exp.length || soon.length) out.push({ lv: exp.length ? 'e' : 'w', t: `Vendor compliance: ${exp.length} expired, ${soon.length} expiring in 30 days (insurance / contracts).` });
  const fc = forecast(monthly('revenue', months([new Date(new Date().getFullYear(), new Date().getMonth() - 12, 1), new Date(new Date().getFullYear(), new Date().getMonth(), 0)])));
  if (fc) out.push({ lv: 'i', t: `Trend forecast (linear, last 12 full months): next 3 months ≈ <b>${fc.map(usdK).join(' · ')}</b>.` });
  return out;
}

/* ======================= datasets for the report builder ======================= */
const DS = {
  quotes: { name: 'Quotations', date: 'date', dims: { team: 'Team', emp: 'Employee', month: 'Month', quarter: 'Quarter', status: 'Status', mode: 'Mode', dir: 'Direction', client: 'Customer', lane: 'Lane', pol: 'POL', pod: 'POD', carrier: 'Carrier', sales: 'Sales person', country: 'Country', commodity: 'Commodity' }, nums: { sell: 'Sell (USD)', profit: 'Profit (USD)', buy: 'Cost (USD)', margin: 'Margin %', teu: 'TEU', kg: 'Weight (kg)', won: 'Won (count)', transit: 'Transit days' }, cols: ['qno', 'date', 'status', 'client', 'mode', 'lane', 'carrier', 'sales', 'sell', 'profit', 'margin'] },
  bookings: { name: 'Bookings', date: 'date', dims: { team: 'Team', emp: 'Employee', month: 'Month', quarter: 'Quarter', status: 'Status', mode: 'Mode', dir: 'Direction', carrier: 'Carrier', shipper: 'Shipper', lane: 'Lane', pol: 'POL', pod: 'POD' }, nums: { teu: 'TEU', kg: 'Weight (kg)', asked: 'Carriers asked' }, cols: ['ref', 'date', 'status', 'shipper', 'mode', 'lane', 'carrier', 'bkg_no', 'etd', 'teu'] },
  requests: { name: 'Carrier booking requests', date: 'date', dims: { month: 'Month', carrier: 'Carrier', status: 'Status', channel: 'Channel' }, nums: { reply_h: 'Reply time (h)', confirmed: 'Confirmed (count)' }, cols: ['ref', 'date', 'carrier', 'channel', 'status', 'reply_h'] },
  receipts: { name: 'Dock receipts', date: 'date', dims: { team: 'Team', emp: 'Employee', month: 'Month', quarter: 'Quarter', kind: 'Type', status: 'Status', carrier: 'Carrier', terminal: 'Terminal', pod: 'POD', exporter: 'Exporter', trucker: 'Trucker' }, nums: { units: 'Units', kg: 'Weight (kg)', issues: 'Open issues', dwell: 'Warehouse dwell (days)' }, cols: ['dr_no', 'date', 'kind', 'status', 'exporter', 'carrier', 'vessel', 'terminal', 'cutoff', 'units'] },
  orgs: { name: 'CRM companies', date: 'date', dims: { type: 'Company type', status: 'Status', country: 'Country', city: 'City', owner: 'Account owner', rating: 'Rating', month: 'Month added' }, nums: { days_idle: 'Days since activity', rating: 'Rating' }, cols: ['code', 'name', 'type', 'status', 'country', 'owner', 'last_activity', 'days_idle'] },
  activities: { name: 'CRM activities', date: 'date', dims: { month: 'Month', type: 'Type', by: 'User', company: 'Company', done: 'Done' }, nums: { overdue: 'Overdue (count)' }, cols: ['date', 'type', 'company', 'subject', 'due', 'done', 'by'] },
  invoices: { name: 'Invoices & receivables', date: 'date', dims: { team: 'Team', emp: 'Employee', month: 'Month', status: 'Status', client: 'Customer', aging: 'Aging bucket' }, nums: { total: 'Invoiced (USD)', balance: 'Open balance (USD)', paid: 'Paid (USD)', profit: 'Profit (USD)', overdue: 'Overdue (count)' }, cols: ['inv_no', 'date', 'status', 'client', 'emp', 'team', 'total', 'balance', 'due'] },
  jobs: { name: 'Jobs (MGL Ref 360)', date: 'date', dims: { team: 'Team', emp: 'Employee', month: 'Month', stage: 'Stage', mode: 'Mode', dir: 'Direction', client: 'Customer', sales: 'Sales person', lane: 'Lane', quote_status: 'Quote status', booking_status: 'Booking status', dr_status: 'Receipt status', carrier: 'Carrier' }, nums: { sell: 'Sell (USD)', profit: 'Profit (USD)', dr_units: 'Receipt units' }, cols: ['ref', 'date', 'stage', 'client', 'mode', 'lane', 'quote_status', 'booking_status', 'dr_status', 'sell', 'profit'] }
};
const COLL = { ref: 'MGL Ref', qno: 'Quote no.', date: 'Date', status: 'Status', client: 'Customer', mode: 'Mode', lane: 'Lane', carrier: 'Carrier', sales: 'Sales', sell: 'Sell USD', profit: 'Profit USD', margin: 'Margin %', shipper: 'Shipper', bkg_no: 'Carrier booking', etd: 'ETD', teu: 'TEU', channel: 'Channel', reply_h: 'Reply (h)', dr_no: 'DR no.', kind: 'Type', exporter: 'Exporter', vessel: 'Vessel', terminal: 'Terminal', cutoff: 'Port cut-off', units: 'Units', code: 'Code', name: 'Company', type: 'Type', country: 'Country', owner: 'Owner', last_activity: 'Last activity', days_idle: 'Days idle', company: 'Company', subject: 'Subject', due: 'Due', done: 'Done', by: 'By', stage: 'Stage', quote_status: 'Quote', booking_status: 'Booking', dr_status: 'Receipt' };
const MONEY = new Set(['sell', 'profit', 'buy']), PCTF = new Set(['margin']);
const dimVal = (x, d) => d === 'quarter' ? (x.date ? `${String(x.date).slice(0, 4)} Q${Math.floor((+String(x.date).slice(5, 7) - 1) / 3) + 1}` : '') : d === 'done' ? (x.done ? 'Done' : 'Open') : x[d] == null || x[d] === '' ? '(blank)' : String(x[d]);
function runSpec(sp) {
  const ds = DS[sp.dataset]; if (!ds) return { cols: [], rows: [] };
  const r = sp.period && sp.period !== 'global' ? (sp.period === 'all' ? null : range(sp.period)) : range();
  let rows = gf(DATA[sp.dataset], r, ds.date);
  (sp.filters || []).forEach(fl => { if (!fl.field) return; const v = String(fl.value ?? '').toLowerCase(); rows = rows.filter(x => { const xv = fl.field in (ds.nums || {}) && !(fl.field in ds.dims) ? N(x[fl.field]) : String(dimVal(x, fl.field)).toLowerCase(); switch (fl.op) { case 'ne': return xv != v; case 'contains': return String(xv).includes(v); case 'gt': return N(x[fl.field]) > N(fl.value); case 'lt': return N(x[fl.field]) < N(fl.value); case 'in': return v.split(',').map(s => s.trim()).includes(String(xv)); default: return String(xv) === v; } }); });
  const gb = (sp.groupBy || []).filter(Boolean), ms = (sp.measures && sp.measures.length ? sp.measures : [{ agg: 'count', field: '' }]);
  const mLabel = m => m.agg === 'count' ? 'Count' : `${{ sum: 'Total', avg: 'Average', min: 'Min', max: 'Max' }[m.agg]} ${ds.nums[m.field] || m.field}`;
  if (!gb.length && sp.chart === 'table' && sp.detail) return { cols: ds.cols.map(c => ({ k: c, label: COLL[c] || c, money: MONEY.has(c), pct: PCTF.has(c) })), rows: rows.slice(0, 5000), detail: true, n: rows.length };
  const agg = (v, m) => { if (m.agg === 'count') return v.length; const xs = v.map(x => x[m.field]).filter(z => z != null && z !== '').map(Number); if (m.field === 'margin' && m.agg === 'avg') { const s = sum(v, 'sell'); return s ? sum(v, 'profit') / s * 100 : null; } if (!xs.length) return null; return m.agg === 'sum' ? xs.reduce((a, b) => a + b, 0) : m.agg === 'avg' ? xs.reduce((a, b) => a + b, 0) / xs.length : m.agg === 'min' ? Math.min(...xs) : Math.max(...xs); };
  const keyOf = x => gb.map(d => dimVal(x, d)).join('\u0001');
  const groups = new Map(); rows.forEach(x => { const k = keyOf(x); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); });
  let out = [...groups.entries()].map(([k, v]) => { const o = {}; k.split('\u0001').forEach((p, i) => { if (gb[i]) o['d' + i] = p; }); ms.forEach((m, i) => o['m' + i] = agg(v, m)); o._n = v.length; return o; });
  const timeDim = gb[0] === 'month' || gb[0] === 'quarter';
  out.sort((a, b) => timeDim ? String(a.d0).localeCompare(b.d0) * (sp.sort === 'desc' && !timeDim ? -1 : 1) : (sp.sort === 'asc' ? 1 : -1) * ((a.m0 ?? -Infinity) - (b.m0 ?? -Infinity)));
  if (sp.limit && !timeDim) out = out.slice(0, +sp.limit);
  const cols = [...gb.map((d, i) => ({ k: 'd' + i, label: ds.dims[d] || d, dim: d })), ...ms.map((m, i) => ({ k: 'm' + i, label: mLabel(m), num: true, money: MONEY.has(m.field) && m.agg !== 'count', pct: PCTF.has(m.field) && m.agg !== 'count' }))];
  return { cols, rows: out, n: rows.length };
}
function fmtCell(c, v) { if (v == null || v === '') return ''; if (c.dim === 'month' || c.k === 'month') return ymLabel(v); if (c.money) return usd(v); if (c.pct) return pct(+v); if (c.num || typeof v === 'number') return (Math.abs(v) < 100 && v % 1 ? (+v).toFixed(1) : int(v)); if (/^(date|etd|due|last_activity|cutoff)$/.test(c.k)) return fmtD(v); return String(v); }
function chartFor(res, sp, o = {}) {
  if (!res.rows.length) return '<p class="empty">No data for this selection.</p>';
  const c0 = res.cols[0], mcols = res.cols.filter(c => c.num), fm = mcols[0]?.money ? usdK : mcols[0]?.pct ? (v => pct(v, 0)) : CH.fmtShort;
  if (sp.chart === 'table' || res.detail || !c0 || c0.num) return '';
  if (sp.chart === 'kpi') { const v = res.rows.reduce((a, x) => a + (+x.m0 || 0), 0); return `<div class="bigkpi"><strong>${fm(v)}</strong><span>${esc(mcols[0]?.label || '')}</span></div>`; }
  const twoDims = res.cols[1] && !res.cols[1].num;
  if (twoDims) { const cats = [...new Set(res.rows.map(r => r.d0))], serTot = groupBy(res.rows, 'd1', v => ({ t: sum(v, 'm0') })).sort((a, b) => b.t - a.t), keep = serTot.slice(0, 6).map(x => x.k), hasOther = serTot.length > 6;
    const series = [...keep, ...(hasOther ? ['Other'] : [])].map(s => ({ name: s, values: cats.map(c => sum(res.rows.filter(r => r.d0 === c && (s === 'Other' ? !keep.includes(r.d1) : r.d1 === s)), 'm0')) }));
    const lab = c0.dim === 'month' ? cats.map(ymLabel) : cats; return sp.chart === 'line' ? CH.line(lab, series, { ...o, fmt: fm }) : sp.chart === 'hbar' ? CH.hbar(lab, series, { ...o, fmt: fm, stacked: true }) : CH.bar(lab, series, { ...o, fmt: fm, stacked: true, rot: lab.length > 8 && c0.dim !== 'month' }); }
  const cats = res.rows.map(r => c0.dim === 'month' ? ymLabel(r.d0) : r.d0), series = mcols.slice(0, sp.chart === 'donut' ? 1 : 3).map(c => ({ name: c.label, values: res.rows.map(r => r[c.k] ?? 0) }));
  if (mcols.length > 1 && new Set(mcols.map(c => c.money ? 'm' : c.pct ? 'p' : 'n')).size > 1 && sp.chart !== 'table') series.splice(1); // one axis only
  if (sp.chart === 'donut') return CH.donut(res.rows.map(r => ({ name: c0.dim === 'month' ? ymLabel(r.d0) : r.d0, value: +r.m0 || 0 })), { fmt: fm, centerLabel: mcols[0].label });
  if (sp.chart === 'line') return CH.line(cats, series, { ...o, fmt: fm });
  if (sp.chart === 'hbar' || (!sp.chart && c0.dim !== 'month')) return CH.hbar(cats.slice(0, 25), series.map(s => ({ ...s, values: s.values.slice(0, 25) })), { ...o, fmt: fm });
  return CH.bar(cats, series, { ...o, fmt: fm, labels: series.length === 1, rot: cats.length > 8 && c0.dim !== 'month' });
}
function tableHTML(res, limit = 500) {
  if (!res.rows.length) return '';
  const num = c => c.num || c.money || c.pct || ['sell', 'profit', 'teu', 'units', 'reply_h', 'days_idle'].includes(c.k);
  return `<div class="tw rt"><table class="rp"><thead><tr>${res.cols.map(c => `<th class="${num(c) ? 'n' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${res.rows.slice(0, limit).map(r => `<tr${r.ref ? ` data-job="${esc(r.ref)}"` : ''}>${res.cols.map(c => `<td class="${num(c) ? 'n' : ''}">${esc(fmtCell(c, r[c.k]))}</td>`).join('')}</tr>`).join('')}</tbody>
${res.cols.some(c => c.num && !c.pct) && !res.detail ? `<tfoot><tr>${res.cols.map((c, i) => `<td class="${num(c) ? 'n' : ''}">${i === 0 ? 'Total' : c.num && !c.pct && !/^(Average|Min|Max)/.test(c.label) ? esc(fmtCell(c, sum(res.rows, c.k))) : ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div>${res.rows.length > limit ? `<p class="hint">Showing ${limit} of ${res.rows.length} rows — export for all.</p>` : ''}`;
}

/* ======================= prebuilt report library ======================= */
const P = (id, cat, name, desc, spec) => ({ id, cat, name, desc, spec, prebuilt: true });
const PREBUILT = [
  P('rev_month', 'Sales & profit', 'Revenue & gross profit by month', 'Accepted quotations — sell and profit, USD', { dataset: 'quotes', filters: [{ field: 'status', op: 'eq', value: 'Accepted' }], groupBy: ['month'], measures: [{ agg: 'sum', field: 'sell' }, { agg: 'sum', field: 'profit' }], chart: 'bar' }),
  P('margin_month', 'Sales & profit', 'Margin % by month', 'Weighted margin on won business', { dataset: 'quotes', filters: [{ field: 'status', op: 'eq', value: 'Accepted' }], groupBy: ['month'], measures: [{ agg: 'avg', field: 'margin' }], chart: 'line' }),
  P('top_customers', 'Sales & profit', 'Customer profitability (top 15)', 'Won revenue, profit and margin by customer', { dataset: 'quotes', filters: [{ field: 'status', op: 'eq', value: 'Accepted' }], groupBy: ['client'], measures: [{ agg: 'sum', field: 'profit' }, { agg: 'sum', field: 'sell' }, { agg: 'avg', field: 'margin' }, { agg: 'count', field: '' }], chart: 'hbar', sort: 'desc', limit: 15 }),
  P('lane_profit', 'Sales & profit', 'Lane profitability', 'Profit and margin by trade lane', { dataset: 'quotes', filters: [{ field: 'status', op: 'eq', value: 'Accepted' }], groupBy: ['lane'], measures: [{ agg: 'sum', field: 'profit' }, { agg: 'avg', field: 'margin' }, { agg: 'sum', field: 'teu' }, { agg: 'count', field: '' }], chart: 'hbar', sort: 'desc', limit: 15 }),
  P('mode_mix', 'Sales & profit', 'Revenue by shipment mode', 'FCL · LCL · Air · RoRo · OOG · Breakbulk · Trucking', { dataset: 'quotes', filters: [{ field: 'status', op: 'eq', value: 'Accepted' }], groupBy: ['mode'], measures: [{ agg: 'sum', field: 'sell' }, { agg: 'sum', field: 'profit' }, { agg: 'avg', field: 'margin' }], chart: 'donut', sort: 'desc' }),
  P('sales_perf', 'Sales & profit', 'Sales performance by rep', 'Quotes, wins and profit per sales person', { dataset: 'quotes', groupBy: ['sales'], measures: [{ agg: 'sum', field: 'won' }, { agg: 'count', field: '' }, { agg: 'sum', field: 'sell' }], chart: 'hbar', sort: 'desc' }),
  P('win_loss', 'Sales & profit', 'Quotation win / loss by month', 'Status of every quotation issued', { dataset: 'quotes', groupBy: ['month', 'status'], measures: [{ agg: 'count', field: '' }], chart: 'bar' }),
  P('quotes_expiring', 'Sales & profit', 'Open quotations (follow-up list)', 'Sent and still valid — chase these', { dataset: 'quotes', period: 'all', filters: [{ field: 'status', op: 'eq', value: 'Sent' }], chart: 'table', detail: true }),
  P('carrier_score', 'Operations', 'Carrier performance scorecard', 'Requests, confirmations and reply time per carrier', { dataset: 'requests', groupBy: ['carrier'], measures: [{ agg: 'sum', field: 'confirmed' }, { agg: 'count', field: '' }, { agg: 'avg', field: 'reply_h' }], chart: 'hbar', sort: 'desc' }),
  P('bookings_status', 'Operations', 'Bookings by status & month', 'Confirmed, awaiting, rolled, declined', { dataset: 'bookings', groupBy: ['month', 'status'], measures: [{ agg: 'count', field: '' }], chart: 'bar' }),
  P('teu_carrier', 'Operations', 'TEU by carrier', 'Confirmed container volume per line', { dataset: 'bookings', filters: [{ field: 'status', op: 'eq', value: 'Confirmed' }], groupBy: ['carrier'], measures: [{ agg: 'sum', field: 'teu' }, { agg: 'count', field: '' }], chart: 'hbar', sort: 'desc' }),
  P('etd_upcoming', 'Operations', 'Bookings list (sailing schedule)', 'Every booking with carrier, booking no. and ETD', { dataset: 'bookings', chart: 'table', detail: true }),
  P('dr_status', 'Documentation', 'Dock receipts by status & type', 'Vehicle · RoRo · Container', { dataset: 'receipts', groupBy: ['kind', 'status'], measures: [{ agg: 'count', field: '' }], chart: 'bar' }),
  P('dr_terminal', 'Documentation', 'Units delivered by terminal', 'Throughput per terminal', { dataset: 'receipts', groupBy: ['terminal'], measures: [{ agg: 'sum', field: 'units' }, { agg: 'count', field: '' }, { agg: 'avg', field: 'dwell' }], chart: 'hbar', sort: 'desc' }),
  P('dr_dwell', 'Documentation', 'Warehouse dwell time by exporter', 'Average days between receipt and delivery to terminal', { dataset: 'receipts', groupBy: ['exporter'], measures: [{ agg: 'avg', field: 'dwell' }, { agg: 'count', field: '' }], chart: 'hbar', sort: 'desc', limit: 15 }),
  P('dr_list', 'Documentation', 'Dock receipt register', 'All receipts with cut-offs', { dataset: 'receipts', chart: 'table', detail: true }),
  P('crm_types', 'Customers & vendors', 'CRM companies by type', 'Customers and every vendor type', { dataset: 'orgs', period: 'all', groupBy: ['type'], measures: [{ agg: 'count', field: '' }], chart: 'hbar', sort: 'desc' }),
  P('crm_country', 'Customers & vendors', 'Vendor network by country', 'Where your partners are', { dataset: 'orgs', period: 'all', filters: [{ field: 'type', op: 'ne', value: 'customer' }], groupBy: ['country', 'type'], measures: [{ agg: 'count', field: '' }], chart: 'hbar', sort: 'desc', limit: 40 }),
  P('crm_dormant', 'Customers & vendors', 'Dormant customers', 'Customers with no activity for 90+ days', { dataset: 'orgs', period: 'all', filters: [{ field: 'type', op: 'eq', value: 'customer' }, { field: 'days_idle', op: 'gt', value: '90' }], chart: 'table', detail: true }),
  P('crm_activity', 'Customers & vendors', 'Team activity by user', 'Calls, emails, meetings and tasks', { dataset: 'activities', groupBy: ['by', 'type'], measures: [{ agg: 'count', field: '' }], chart: 'hbar', sort: 'desc' }),
  P('team_perf', 'Teams & people', 'Team performance', 'Quotes, wins, revenue and gross profit by team', { dataset: 'quotes', groupBy: ['team'], measures: [{ agg: 'count', field: '' }, { agg: 'sum', field: 'won' }, { agg: 'sum', field: 'sell' }, { agg: 'sum', field: 'profit' }], chart: 'hbar', sort: 'desc' }),
  P('emp_perf', 'Teams & people', 'Employee performance (won business)', 'Won revenue, gross profit and margin per employee', { dataset: 'quotes', filters: [{ field: 'status', op: 'eq', value: 'Accepted' }], groupBy: ['emp'], measures: [{ agg: 'sum', field: 'profit' }, { agg: 'sum', field: 'sell' }, { agg: 'avg', field: 'margin' }, { agg: 'count', field: '' }], chart: 'hbar', sort: 'desc' }),
  P('emp_pipeline', 'Teams & people', 'Open jobs by employee & stage', 'Workload across Quotation → Invoicing', { dataset: 'jobs', period: 'all', groupBy: ['emp', 'stage'], measures: [{ agg: 'count', field: '' }], chart: 'hbar', sort: 'desc' }),
  P('ar_emp', 'Teams & people', 'Receivables by employee', 'Open balance and overdue invoices per person', { dataset: 'invoices', period: 'all', groupBy: ['emp'], measures: [{ agg: 'sum', field: 'balance' }, { agg: 'sum', field: 'overdue' }], chart: 'hbar', sort: 'desc' }),
  P('ar_aging', 'Teams & people', 'Receivables aging by team', 'Open invoice balances by age', { dataset: 'invoices', period: 'all', groupBy: ['team', 'aging'], measures: [{ agg: 'sum', field: 'balance' }], chart: 'bar' }),
  P('job_stage', 'Jobs', 'Job pipeline by stage', 'Every MGL Ref by its current stage', { dataset: 'jobs', groupBy: ['stage'], measures: [{ agg: 'count', field: '' }, { agg: 'sum', field: 'sell' }], chart: 'hbar', sort: 'desc' }),
  P('job_list', 'Jobs', 'Job register (MGL Ref 360)', 'Quote, booking and receipt status per job', { dataset: 'jobs', chart: 'table', detail: true })
];
const allReports = () => [...PREBUILT, ...REPORTS];
const findReport = id => allReports().find(r => r.id === id);
function mergeServerReports(items) { const ids = new Set(REPORTS.map(r => r.id)); items.forEach(x => { const r = { id: x.id, cat: 'My reports', name: x.name, desc: x.description || '', spec: x.spec, owner: x.owner, pinned: x.pinned }; const i = REPORTS.findIndex(z => z.id === x.id); if (i >= 0) REPORTS[i] = r; else REPORTS.push(r); }); LS.set('mgl_mis_reports', REPORTS); }

/* ======================= views ======================= */
const FULL = { w: 980, h: 290 }, HALF = { w: 470, h: 250, labelW: 140 };
let view = 'exec', curReport = null, builder = null;
function show(v) { view = v; $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v); $$('.nav a').forEach(a => a.classList.toggle('act', a.dataset.nav === v)); $('.filters').hidden = ['settings', 'targets'].includes(v); render(); window.scrollTo(0, 0); }
function render() {
  if (!DATA) return; $('#f-label').textContent = periodLabel();
  ({ exec: rExec, sales: rSales, ops: rOps, docs: rDocs, crm: rCrm, jobs: rJobs, library: rLibrary, report: rReport, builder: rBuilder, mydash: rMy, targets: rTargets, settings: rSettings }[view] || (() => {}))();
}
const card = (title, body, o = {}) => `<section class="card ${o.cls || ''}" ${o.id ? `id="${esc(o.id)}"` : ''}><h2>${o.num ? `<span class="num">${o.num}</span>` : ''}${title}<span class="r">${o.right || ''}${o.rid ? `<button class="btn btn-g btn-s" data-act="open-report" data-id="${esc(o.rid)}" title="Open full report">Report ›</button>` : ''}${o.table ? `<button class="btn btn-g btn-s" data-act="toggle-table" title="Show data table">⊞ Table</button>` : ''}</span></h2>${body}${o.table ? `<div class="tblv" hidden>${o.table}</div>` : ''}</section>`;
function kpiTile(label, val, prev, fmt, o = {}) {
  const d = prev != null && prev !== 0 && val != null ? (val - prev) / Math.abs(prev) * 100 : null, good = o.inverse ? d < 0 : d > 0;
  const tg = o.target != null ? `<div class="tg"><div class="tgb"><b style="width:${Math.min(100, Math.max(0, val / o.target * 100))}%" class="${val >= o.target ? 'ok' : ''}"></b></div><small>${Math.round(val / o.target * 100)}% of target ${fmt(o.target)}</small></div>` : '';
  return `<div class="kpi" ${o.id ? `data-kpi="${esc(o.id)}"` : ''}><small>${label}</small><strong>${val == null ? '—' : fmt(val)}</strong>${d != null && isFinite(d) ? `<span class="dl ${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}%<em> vs prev.</em></span>` : prev != null ? '<span class="dl"><em>no prior data</em></span>' : ''}${o.spark ? `<div class="sp">${o.spark}</div>` : ''}${tg}</div>`;
}
function insightList(list) { return list.length ? list.map(i => `<div class="iss ${i.lv === 'e' ? 'e' : i.lv === 'w' ? 'w' : 'i'}"><b>${i.lv === 'ok' ? '✓' : i.lv === 'i' ? 'i' : '!'}</b><span>${i.t}</span></div>`).join('') : '<p class="hint">Nothing unusual in this period.</p>'; }
function quickTable(cols, rows, o = {}) { return `<div class="tw"><table class="rp ${o.cls || ''}"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''}">${c.l}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr${r._job ? ` data-job="${esc(r._job)}"` : ''}>${cols.map(c => `<td class="${c.n ? 'n' : ''} ${c.cls ? c.cls(r) : ''}">${c.f ? c.f(r) : esc(r[c.k] ?? '')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="hint">No data</td></tr>`}</tbody></table></div>`; }

function rExec() {
  const r = range(), pr = prevRange(), k = kpis(r), p = kpis(pr), ms = months(r).slice(-12);
  const revM = monthly('revenue', ms), gpM = monthly('gp', ms), mgM = monthly('margin', ms), tRev = ms.map(m => TARGETS[m]?.revenue ?? null);
  $('#x-kpis').innerHTML = [
    kpiTile('Won revenue', k.revenue, p.revenue, usdK, { target: target('revenue', r), spark: CH.spark(revM), id: 'revenue' }),
    kpiTile('Gross profit', k.gp, p.gp, usdK, { target: target('gp', r), spark: CH.spark(gpM, { color: CH.PAL[1] }) }),
    kpiTile('Margin', k.margin, p.margin, v => pct(v), { target: target('margin', r) }),
    kpiTile('Win rate', k.win_rate, p.win_rate, v => pct(v, 0), { target: target('win_rate', r) }),
    kpiTile('Open pipeline', k.pipeline, null, usdK, {}).replace('</small>', ` · ${k.pipelineN} quotes</small>`),
    kpiTile('Bookings confirmed', k.confirmed, p.confirmed, int, { target: target('bookings', r) }),
    kpiTile('TEU booked', k.teu, p.teu, int),
    kpiTile('Dock receipts', k.receipts, p.receipts, int).replace('</small>', ` · ${int(k.units)} units</small>`),
    kpiTile('Cut-off compliance', k.on_time, p.on_time, v => pct(v, 0)),
    kpiTile('Active customers', k.customers, p.customers, int)].join('');
  const curM = ym(today()), fullN = ms.at(-1) === curM ? ms.length - 1 : ms.length, fc = forecast(revM.slice(0, fullN));
  $('#x-trend').innerHTML = card('Revenue &amp; gross profit by month', CH.bar(ms.map(ymLabel), [{ name: 'Won revenue', values: revM }, { name: 'Gross profit', values: gpM }], { ...FULL, fmt: usdK, lines: tRev.some(v => v != null) ? [{ name: 'Revenue target', values: tRev, dash: true, color: '#191919' }] : [] }),
    { num: '1', rid: 'rev_month', table: quickTable([{ l: 'Month', f: (x) => x.m }, { l: 'Revenue', n: 1, f: x => usd(x.r) }, { l: 'Gross profit', n: 1, f: x => usd(x.g) }, { l: 'Margin', n: 1, f: x => pct(x.mg) }, { l: 'Target', n: 1, f: x => x.t == null ? '' : usd(x.t) }], ms.map((m, i) => ({ m: ymLabel(m), r: revM[i], g: gpM[i], mg: mgM[i], t: tRev[i] }))) });
  const fcCats = ms.slice(0, fullN).map(ymLabel); const fcVals = revM.slice(0, fullN); let dashFrom;
  if (fc) { dashFrom = fcVals.length - 1; const last = ms[fullN - 1]; for (let i = 1; i <= 3; i++) { const d = new Date(+last.slice(0, 4), +last.slice(5) - 1 + i, 1); fcCats.push(ymLabel(ym(iso(d)))); fcVals.push(Math.round(fc[i - 1])); } }
  $('#x-margin').innerHTML = card('Margin % trend', CH.line(ms.map(ymLabel), [{ name: 'Margin %', values: mgM.map(v => v == null ? null : +v.toFixed(1)) }], { ...HALF, fmt: v => v.toFixed(0) + '%', zero: false }), { num: '2', rid: 'margin_month' })
    + card('Revenue forecast <span class="pill ai">✦ AI trend</span>', fc ? CH.line(fcCats, [{ name: 'Won revenue', values: fcVals, dashFrom }], { ...HALF, fmt: usdK }) + `<p class="hint" style="margin:6px 0 0">Full months only; dashed = linear trend for the next 3 months. Indicative only.</p>` : '<p class="hint">Needs at least 4 months of data.</p>', { num: '3' });
  const Q = gf(DATA.quotes, r), W = Q.filter(won), B = gf(DATA.bookings, r), R = gf(DATA.receipts, r);
  $('#x-funnel').innerHTML = card('Job funnel — quote to terminal', CH.funnel([{ name: 'Quotations', value: Q.length, sub: usdK(sum(Q, 'sell')) }, { name: 'Sent to client', value: Q.filter(q => q.status !== 'Draft').length }, { name: 'Accepted', value: W.length, sub: usdK(sum(W, 'sell')) }, { name: 'Booked (confirmed)', value: B.filter(b => b.status === 'Confirmed').length }, { name: 'Dock receipt issued', value: R.filter(x => x.status !== 'Cancelled').length }, { name: 'Delivered to terminal', value: R.filter(x => x.status === 'Delivered to terminal').length }], { w: 560 }), { num: '4', rid: 'job_stage' });
  const mm = groupBy(W, 'mode', v => ({ s: sum(v, 'sell') })).map(x => ({ name: x.k, value: x.s }));
  $('#x-mix').innerHTML = card('Revenue by mode', CH.donut(mm, { fmt: usdK, center: usdK(k.revenue), centerLabel: 'won revenue' }), { num: '5', rid: 'mode_mix' });
  const tc = groupBy(W, 'client', v => ({ s: sum(v, 'sell'), g: sum(v, 'profit') })).sort((a, b) => b.g - a.g).slice(0, 8);
  const tl = groupBy(W, 'lane', v => ({ s: sum(v, 'sell'), g: sum(v, 'profit') })).sort((a, b) => b.g - a.g).slice(0, 8);
  $('#x-top').innerHTML = card('Top customers by gross profit', CH.hbar(tc.map(x => x.k), [{ name: 'Gross profit', values: tc.map(x => x.g) }], { ...HALF, fmt: usdK }), { num: '6', rid: 'top_customers', table: quickTable([{ l: 'Customer', k: 'k' }, { l: 'Revenue', n: 1, f: x => usd(x.s) }, { l: 'Profit', n: 1, f: x => usd(x.g) }, { l: 'Margin', n: 1, f: x => pct(x.s ? x.g / x.s * 100 : null) }], tc) })
    + card('Top lanes by gross profit', CH.hbar(tl.map(x => x.k), [{ name: 'Gross profit', values: tl.map(x => x.g) }], { ...HALF, fmt: usdK, labelW: 190 }), { num: '7', rid: 'lane_profit', table: quickTable([{ l: 'Lane', k: 'k' }, { l: 'Revenue', n: 1, f: x => usd(x.s) }, { l: 'Profit', n: 1, f: x => usd(x.g) }, { l: 'Margin', n: 1, f: x => pct(x.s ? x.g / x.s * 100 : null) }], tl) });
  $('#x-ins').innerHTML = insightList(insights());
  $('#x-alerts').innerHTML = alertsHTML();
}
function alertsHTML() {
  const now = new Date(), A = [];
  DATA.receipts.filter(x => !['Delivered to terminal', 'Cancelled'].includes(x.status) && x.cutoff).forEach(x => { const h = (D(x.cutoff) - now) / 36e5; if (h < 72) A.push({ lv: h < 0 ? 'e' : 'w', t: `Cut-off ${h < 0 ? 'passed' : 'in ' + Math.round(h) + ' h'}: ${esc(x.dr_no)} · ${esc(x.exporter)} · ${esc(x.vessel || '')}`, job: x.ref, h }); });
  DATA.bookings.filter(b => b.status === 'Awaiting carrier' && daysBetween(b.date, today()) > 2).forEach(b => A.push({ lv: 'w', t: `Booking waiting ${Math.round(daysBetween(b.date, today()))} days for carrier: ${esc(b.ref)} · ${esc(b.shipper)}`, job: b.ref, h: 100 }));
  DATA.quotes.filter(q => q.status === 'Sent' && q.valid && daysBetween(today(), q.valid) >= 0 && daysBetween(today(), q.valid) <= 3).forEach(q => A.push({ lv: 'i', t: `Quote expires ${fmtD(q.valid)}: ${esc(q.qno)} · ${esc(q.client)} · ${usdK(q.sell)}`, job: q.ref, h: 200 }));
  DATA.compliance.filter(c => c.days_left <= 14).forEach(c => A.push({ lv: c.days_left < 0 ? 'e' : 'w', t: `${esc(c.document)} ${c.days_left < 0 ? 'expired' : 'expires in ' + c.days_left + ' d'}: ${esc(c.name)}`, h: 300 }));
  DATA.activities.filter(a => a.overdue).slice(0, 20).forEach(a => A.push({ lv: 'w', t: `Overdue task: ${esc(a.subject)} · ${esc(a.company)} (${esc(a.by)})`, h: 400 }));
  A.sort((a, b) => a.h - b.h);
  $('#cnt-alerts').hidden = !A.length; $('#cnt-alerts').textContent = A.length;
  return A.length ? A.slice(0, 14).map(a => `<div class="iss ${a.lv}"${a.job ? ` data-job="${esc(a.job)}"` : ''}><b>${a.lv === 'i' ? 'i' : '!'}</b><span>${a.t}</span>${a.job ? '<a>Open ›</a>' : ''}</div>`).join('') + (A.length > 14 ? `<p class="hint">+${A.length - 14} more</p>` : '') : '<p class="hint">No alerts. 👍</p>';
}
function rSales() {
  const r = range(), Q = gf(DATA.quotes, r), W = Q.filter(won), ms = months(r).slice(-12);
  const st = ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired', 'On hold'];
  $('#s-kpis').innerHTML = [kpiTile('Quotations issued', Q.length, gf(DATA.quotes, prevRange()).length, int), kpiTile('Quoted value', sum(Q, 'sell'), sum(gf(DATA.quotes, prevRange()), 'sell'), usdK), kpiTile('Won', W.length, null, int), kpiTile('Average deal', W.length ? sum(W, 'sell') / W.length : null, null, usdK), kpiTile('Avg. margin (won)', sum(W, 'sell') ? sum(W, 'profit') / sum(W, 'sell') * 100 : null, null, v => pct(v))].join('');
  $('#s-status').innerHTML = card('Quotations by status per month', CH.bar(ms.map(ymLabel), st.map(s => ({ name: s, values: ms.map(m => Q.filter(q => q.month === m && q.status === s).length) })).filter(s => s.values.some(Boolean)), { ...FULL, stacked: true, fmt: int }), { num: '1', rid: 'win_loss' });
  const reps = groupBy(Q, 'sales', v => { const w = v.filter(won), dec = v.filter(q => won(q) || lostS(q)).length; return { n: v.length, w: w.length, wr: dec ? w.length / dec * 100 : null, s: sum(w, 'sell'), g: sum(w, 'profit') }; }).sort((a, b) => b.g - a.g);
  $('#s-reps').innerHTML = card('Sales performance by rep', quickTable([{ l: 'Sales person', k: 'k' }, { l: 'Quotes', n: 1, f: x => int(x.n) }, { l: 'Won', n: 1, f: x => int(x.w) }, { l: 'Win rate', n: 1, f: x => pct(x.wr, 0) }, { l: 'Revenue', n: 1, f: x => usd(x.s) }, { l: 'Gross profit', n: 1, f: x => usd(x.g) }, { l: 'Margin', n: 1, f: x => pct(x.s ? x.g / x.s * 100 : null), cls: x => x.s && x.g / x.s * 100 < +S.alertMargin ? 'neg' : '' }], reps), { num: '2', rid: 'sales_perf' });
  const bins = [0, 5, 10, 15, 20, 25, 30], hist = bins.map((b, i) => W.filter(q => q.margin >= b && (i === bins.length - 1 || q.margin < bins[i + 1])).length);
  $('#s-hist').innerHTML = card('Margin distribution — won quotations', CH.bar(bins.map((b, i) => i === bins.length - 1 ? `${b}%+` : `${b}–${bins[i + 1]}%`), [{ name: 'Quotations', values: hist }], { ...HALF, fmt: int, labels: true }), { num: '3' });
  const open = DATA.quotes.filter(q => q.status === 'Sent' && (!q.valid || D(q.valid) >= D(today()))).sort((a, b) => String(a.valid).localeCompare(b.valid));
  $('#s-open').innerHTML = card(`Open quotations to follow up <span class="pill blue">${open.length} · ${usdK(sum(open, 'sell'))}</span>`, quickTable([{ l: 'Quote', f: x => `<a class="mono">${esc(x.qno)}</a>` }, { l: 'Customer', k: 'client' }, { l: 'Lane', k: 'lane' }, { l: 'Mode', k: 'mode' }, { l: 'Sales', k: 'sales' }, { l: 'Value', n: 1, f: x => usd(x.sell) }, { l: 'Valid until', f: x => fmtD(x.valid), cls: x => daysBetween(today(), x.valid) <= 3 ? 'warnc' : '' }], open.slice(0, 25).map(x => ({ ...x, _job: x.ref }))), { num: '4', rid: 'quotes_expiring' });
  const lost = Q.filter(lostS), lc = groupBy(lost, 'client', v => ({ n: v.length, s: sum(v, 'sell') })).sort((a, b) => b.s - a.s).slice(0, 8);
  $('#s-lost').innerHTML = card('Lost &amp; expired value by customer', CH.hbar(lc.map(x => x.k), [{ name: 'Lost value', values: lc.map(x => x.s) }], { ...HALF, fmt: usdK }), { num: '5' });
}
function rOps() {
  const r = range(), B = gf(DATA.bookings, r), RQ = gf(DATA.requests, r), ms = months(r).slice(-12), k = kpis(r);
  $('#o-kpis').innerHTML = [kpiTile('Booking requests', B.length, gf(DATA.bookings, prevRange()).length, int), kpiTile('Confirmed', k.confirmed, null, int), kpiTile('Confirmation rate', k.conf_rate, kpis(prevRange()).conf_rate, v => pct(v, 0)), kpiTile('Avg. carrier reply', k.reply_h, kpis(prevRange()).reply_h, v => v.toFixed(1) + ' h', { inverse: true }), kpiTile('TEU confirmed', k.teu, null, int), kpiTile('Rolled', B.filter(b => b.status === 'Rolled').length, null, int)].join('');
  const sts = ['Confirmed', 'Awaiting carrier', 'Rolled', 'Declined', 'Draft', 'Cancelled'];
  $('#o-month').innerHTML = card('Bookings by month and status', CH.bar(ms.map(ymLabel), sts.map(s => ({ name: s, values: ms.map(m => B.filter(b => b.month === m && b.status === s).length) })).filter(s => s.values.some(Boolean)), { ...FULL, stacked: true, fmt: int }), { num: '1', rid: 'bookings_status' });
  const sc = groupBy(RQ, 'carrier', v => { const dec = v.filter(x => ['Confirmed', 'Declined', 'Rolled'].includes(x.status)), c = v.filter(x => x.status === 'Confirmed').length, rh = v.filter(x => x.reply_h != null); return { n: v.length, c, d: v.filter(x => x.status === 'Declined').length, ro: v.filter(x => x.status === 'Rolled').length, rate: dec.length ? c / dec.length * 100 : null, rh: rh.length ? sum(rh, 'reply_h') / rh.length : null }; }).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  const TEU = groupBy(B.filter(b => b.status === 'Confirmed'), 'carrier', v => ({ t: sum(v, 'teu') }));
  $('#o-score').innerHTML = card('Carrier scorecard', quickTable([{ l: 'Carrier', k: 'k' }, { l: 'Requests', n: 1, f: x => int(x.n) }, { l: 'Confirmed', n: 1, f: x => int(x.c) }, { l: 'Declined', n: 1, f: x => int(x.d) }, { l: 'Rolled', n: 1, f: x => int(x.ro) }, { l: 'Confirmation', n: 1, f: x => x.rate == null ? '—' : `<span class="bar-in"><i style="width:${x.rate}%"></i></span> ${pct(x.rate, 0)}`, cls: x => x.rate != null && x.rate < 60 ? 'neg' : '' }, { l: 'Avg reply', n: 1, f: x => x.rh == null ? '—' : x.rh.toFixed(1) + ' h' }, { l: 'TEU', n: 1, f: x => int(TEU.find(t => t.k === x.k)?.t || 0) }], sc), { num: '2', rid: 'carrier_score' });
  $('#o-reply').innerHTML = card('Average reply time by carrier (hours)', CH.hbar(sc.filter(x => x.rh != null).sort((a, b) => a.rh - b.rh).map(x => x.k), [{ name: 'Hours', values: sc.filter(x => x.rh != null).sort((a, b) => a.rh - b.rh).map(x => +x.rh.toFixed(1)) }], { ...HALF, fmt: v => v.toFixed(1) + ' h' }), { num: '3' }) + (() => { const t = TEU.filter(x => x.k && x.k !== '(blank)').sort((a, b) => b.t - a.t).slice(0, 8); return card('TEU confirmed by carrier', CH.hbar(t.map(x => x.k), [{ name: 'TEU', values: t.map(x => x.t) }], { ...HALF, fmt: int }), { num: '4', rid: 'teu_carrier' }); })();
  const up = DATA.bookings.filter(b => b.status === 'Confirmed' && b.etd && daysBetween(today(), b.etd) >= 0 && daysBetween(today(), b.etd) <= 21).sort((a, b) => String(a.etd).localeCompare(b.etd));
  $('#o-etd').innerHTML = card(`Sailing in the next 21 days <span class="pill blue">${up.length}</span>`, quickTable([{ l: 'ETD', f: x => fmtD(x.etd) }, { l: 'MGL Ref', f: x => `<a class="mono">${esc(x.ref)}</a>` }, { l: 'Shipper', k: 'shipper' }, { l: 'Carrier', k: 'carrier' }, { l: 'Booking', k: 'bkg_no' }, { l: 'Lane', k: 'lane' }, { l: 'TEU', n: 1, f: x => int(x.teu) }, { l: 'Dock receipt', f: x => { const d = DATA.receipts.find(z => z.ref === x.ref); return d ? `<span class="pill ${d.status === 'Delivered to terminal' ? 'ok' : 'warn'}">${esc(d.status)}</span>` : (x.mode === 'AIR' ? '' : '<span class="pill bad">None yet</span>'); } }], up.slice(0, 30).map(x => ({ ...x, _job: x.ref }))), { num: '5', rid: 'etd_upcoming' });
}
function rDocs() {
  const r = range(), R = gf(DATA.receipts, r), dl = R.filter(x => x.status === 'Delivered to terminal'), k = kpis(r), dw = R.filter(x => x.dwell != null);
  $('#d-kpis').innerHTML = [kpiTile('Receipts issued', R.length, gf(DATA.receipts, prevRange()).length, int), kpiTile('Units', k.units, kpis(prevRange()).units, int), kpiTile('Delivered to terminal', dl.length, null, int), kpiTile('Cut-off compliance', k.on_time, kpis(prevRange()).on_time, v => pct(v, 0)), kpiTile('Avg. warehouse dwell', dw.length ? sum(dw, 'dwell') / dw.length : null, null, v => v.toFixed(1) + ' d', { inverse: true }), kpiTile('With open issues', R.filter(x => x.issues > 0 && x.status !== 'Delivered to terminal').length, null, int)].join('');
  const kinds = ['vehicle', 'roro', 'container'], sts = ['Draft', 'Issued', 'Received at warehouse', 'Delivered to terminal', 'Cancelled'];
  $('#d-status').innerHTML = card('Receipts by type and status', CH.bar(kinds.map(x => ({ vehicle: 'Vehicle', roro: 'RoRo', container: 'Container' }[x])), sts.map(s => ({ name: s, values: kinds.map(kd => R.filter(x => x.kind === kd && x.status === s).length) })).filter(s => s.values.some(Boolean)), { ...HALF, stacked: true, fmt: int }), { num: '1', rid: 'dr_status' });
  const tm = groupBy(R, 'terminal', v => ({ u: sum(v, 'units') })).sort((a, b) => b.u - a.u).slice(0, 8);
  $('#d-term').innerHTML = card('Units by terminal', CH.hbar(tm.map(x => x.k), [{ name: 'Units', values: tm.map(x => x.u) }], { ...HALF, fmt: int, labelW: 170 }), { num: '2', rid: 'dr_terminal' });
  const open = DATA.receipts.filter(x => !['Delivered to terminal', 'Cancelled'].includes(x.status)).sort((a, b) => String(a.cutoff || '9').localeCompare(b.cutoff || '9'));
  $('#d-open').innerHTML = card(`Open receipts — cut-off watch <span class="pill blue">${open.length}</span>`, quickTable([{ l: 'Cut-off', f: x => { const h = x.cutoff ? (D(x.cutoff) - new Date()) / 36e5 : null; return x.cutoff ? `${fmtD(x.cutoff)} <small class="hint">${String(x.cutoff).slice(11, 16)}</small>${h != null && h < 72 ? `<br><b class="${h < 0 ? 'neg' : 'warnc'}">${h < 0 ? 'passed' : Math.round(h) + ' h left'}</b>` : ''}` : '—'; } }, { l: 'DR no.', f: x => `<a class="mono">${esc(x.dr_no)}</a>` }, { l: 'Type', k: 'kind' }, { l: 'Status', f: x => `<span class="pill ${x.status === 'Received at warehouse' ? 'warn' : 'blue'}">${esc(x.status)}</span>` }, { l: 'Exporter', k: 'exporter' }, { l: 'Vessel', k: 'vessel' }, { l: 'Terminal', k: 'terminal' }, { l: 'Units', n: 1, f: x => int(x.units) }, { l: 'Issues', n: 1, f: x => x.issues ? `<span class="pill bad">${x.issues}</span>` : '' }], open.slice(0, 30).map(x => ({ ...x, _job: x.ref }))), { num: '3', rid: 'dr_list' });
  const ms = months(r).slice(-12); $('#d-month').innerHTML = card('Units received per month', CH.bar(ms.map(ymLabel), kinds.map(kd => ({ name: { vehicle: 'Vehicle', roro: 'RoRo', container: 'Container' }[kd], values: ms.map(m => sum(DATA.receipts.filter(x => x.month === m && x.kind === kd), 'units')) })), { ...FULL, stacked: true, fmt: int }), { num: '4' });
}
function rCrm() {
  const O = DATA.orgs, cust = O.filter(o => o.is_customer), vend = O.filter(o => !o.is_customer), r = range();
  const dorm = cust.filter(o => o.status === 'Active' && (o.days_idle == null || o.days_idle > +S.dormantDays)), od = DATA.activities.filter(a => a.overdue);
  $('#c-kpis').innerHTML = [kpiTile('Customers', cust.length, null, int), kpiTile('Vendors &amp; partners', vend.length, null, int), kpiTile('New companies (period)', gf(O, r).length, gf(O, prevRange()).length, int), kpiTile('Dormant customers', dorm.length, null, int), kpiTile('Compliance expiring ≤ 30 d', DATA.compliance.filter(c => c.days_left <= 30).length, null, int), kpiTile('Overdue tasks', od.length, null, int)].join('');
  const W = gf(DATA.quotes, r).filter(won), cs = groupBy(W, 'client', v => ({ s: sum(v, 'sell') })).sort((a, b) => b.s - a.s), tot = sum(W, 'sell');
  const top = cs.slice(0, 5).map(x => ({ name: x.k, value: x.s })); if (cs.length > 5) top.push({ name: 'Other', value: tot - sum(cs.slice(0, 5), 's') });
  $('#c-conc').innerHTML = card('Revenue concentration', CH.donut(top, { fmt: usdK, center: tot ? Math.round(sum(cs.slice(0, 5), 's') / tot * 100) + '%' : '—', centerLabel: 'top 5 share' }), { num: '1', rid: 'top_customers' });
  const ty = groupBy(O, 'type', v => ({ n: v.length, a: v.filter(o => o.status === 'Active').length })).sort((a, b) => b.n - a.n);
  $('#c-types').innerHTML = card('Companies by type', CH.hbar(ty.map(x => x.k), [{ name: 'Active', values: ty.map(x => x.a) }, { name: 'Other status', values: ty.map(x => x.n - x.a) }], { ...HALF, fmt: int, stacked: true }), { num: '2', rid: 'crm_types' });
  $('#c-comp').innerHTML = card('Vendor compliance — expiring in 90 days', quickTable([{ l: 'Expires', f: x => fmtD(x.expires) }, { l: 'Days', n: 1, f: x => `<b class="${x.days_left < 0 ? 'neg' : x.days_left <= 30 ? 'warnc' : ''}">${x.days_left}</b>` }, { l: 'Company', k: 'name' }, { l: 'Type', f: x => esc([].concat(x.types || []).join(', ')) }, { l: 'Document', k: 'document' }], DATA.compliance.slice(0, 30)), { num: '3' });
  $('#c-dorm').innerHTML = card(`Dormant customers (${S.dormantDays}+ days) — win-back list`, quickTable([{ l: 'Customer', k: 'name' }, { l: 'Owner', k: 'owner' }, { l: 'Last activity', f: x => x.last_activity ? fmtD(x.last_activity) : 'never' }, { l: 'Days', n: 1, f: x => x.days_idle ?? '—' }, { l: 'Lifetime revenue', n: 1, f: x => usd(sum(DATA.quotes.filter(q => won(q) && q.client === x.name), 'sell')) }], dorm.sort((a, b) => sum(DATA.quotes.filter(q => won(q) && q.client === b.name), 'sell') - sum(DATA.quotes.filter(q => won(q) && q.client === a.name), 'sell')).slice(0, 20)), { num: '4', rid: 'crm_dormant' });
  const ac = groupBy(gf(DATA.activities, r), 'by', v => ({ n: v.length })).sort((a, b) => b.n - a.n), types = ['Call', 'Email', 'Meeting', 'Task', 'Note'];
  $('#c-act').innerHTML = card('Team activity by user', CH.hbar(ac.map(x => x.k), types.map(t => ({ name: t, values: ac.map(x => x.rows.filter(a => a.type === t).length) })), { ...FULL, fmt: int, stacked: true }), { num: '5', rid: 'crm_activity' });
}
let jobQ = '';
function rJobs() {
  let J = gf(DATA.jobs, F.period === 'all' ? null : range());
  if (jobQ) { const q = jobQ.toLowerCase(); J = J.filter(j => Object.values(j).join(' ').toLowerCase().includes(q)); }
  J.sort((a, b) => String(b.date).localeCompare(a.date));
  const stp = (s, ok) => s ? `<span class="pill ${ok}">${esc(s)}</span>` : '<span class="hint">—</span>';
  $('#j-count').textContent = `${J.length} job(s)`;
  $('#j-body').innerHTML = J.slice(0, 400).map(j => `<tr data-job="${esc(j.ref)}"><td class="mono"><a>${esc(j.ref)}</a></td><td>${fmtD(j.date)}</td><td>${esc(j.client || '')}</td><td>${esc(j.mode || '')}</td><td>${esc(j.lane)}</td><td>${stp(j.quote_status, j.quote_status === 'Accepted' ? 'ok' : lostS({ status: j.quote_status }) ? 'bad' : 'blue')}</td><td class="n">${j.sell ? usd(j.sell) : ''}</td><td class="n ${j.sell && j.profit / j.sell * 100 < +S.alertMargin ? 'neg' : ''}">${j.sell ? pct(j.profit / j.sell * 100) : ''}</td><td>${stp(j.booking_status, j.booking_status === 'Confirmed' ? 'ok' : j.booking_status === 'Declined' ? 'bad' : 'warn')}</td><td>${stp(j.dr_status, j.dr_status === 'Delivered to terminal' ? 'ok' : 'warn')}</td><td><span class="stage s-${esc(j.stage)}">${esc(String(j.stage || '').replace('_', ' '))}</span></td></tr>`).join('') || '<tr><td colspan="11" class="hint">No jobs</td></tr>';
}
function job360(ref) {
  const j = DATA.jobs.find(x => x.ref === ref) || { ref }, Q = DATA.quotes.filter(q => q.ref === ref), B = DATA.bookings.filter(b => b.ref === ref), RQ = DATA.requests.filter(x => x.ref === ref), R = DATA.receipts.filter(x => x.ref === ref);
  const org = DATA.orgs.find(o => o.name && j.client && o.name.toLowerCase() === String(j.client).toLowerCase());
  const step = (on, t, s) => `<div class="tl ${on ? 'on' : ''}"><i></i><div><b>${t}</b><small>${s || ''}</small></div></div>`;
  modal(`Job 360 · <span class="mono">${esc(ref)}</span>`, `<div class="tline">${step(Q.length, 'Quotation', Q.map(q => `${esc(q.qno)} · ${esc(q.status)}`).join('<br>'))}${step(B.length, 'Booking', B.map(b => `${esc(b.status)}${b.carrier ? ' · ' + esc(b.carrier) + ' ' + esc(b.bkg_no) : ''}`).join('<br>'))}${step(R.length, 'Dock receipt', R.map(x => `${esc(x.dr_no)} · ${esc(x.status)}`).join('<br>'))}${step(R.some(x => x.status === 'Delivered to terminal'), 'At terminal', R.find(x => x.delivered)?.delivered ? fmtD(R.find(x => x.delivered).delivered) : '')}${step(false, 'Invoicing', 'QuickBooks — next module')}</div>
<div class="g2c" style="margin-top:14px"><div><h4>Commercial</h4>${quickTable([{ l: 'Quote', k: 'qno' }, { l: 'Date', f: x => fmtD(x.date) }, { l: 'Status', k: 'status' }, { l: 'Sell', n: 1, f: x => usd(x.sell) }, { l: 'Profit', n: 1, f: x => usd(x.profit) }, { l: 'Margin', n: 1, f: x => pct(x.margin) }], Q, { cls: 'sm' })}
<p class="hint">${[j.client, j.mode, j.lane, j.sales ? 'Sales: ' + j.sales : ''].filter(Boolean).map(esc).join(' · ')}</p>${org ? `<p class="hint">CRM: <b>${esc(org.code || '')}</b> ${esc(org.status)} · owner ${esc(org.owner || '—')} · last activity ${org.last_activity ? fmtD(org.last_activity) : '—'}</p>` : ''}</div>
<div><h4>Carriers asked</h4>${quickTable([{ l: 'Carrier', k: 'carrier' }, { l: 'Channel', k: 'channel' }, { l: 'Status', k: 'status' }, { l: 'Reply', n: 1, f: x => x.reply_h == null ? '' : x.reply_h.toFixed(1) + ' h' }], RQ, { cls: 'sm' })}
<h4 style="margin-top:12px">Dock receipts</h4>${quickTable([{ l: 'DR no.', k: 'dr_no' }, { l: 'Type', k: 'kind' }, { l: 'Status', k: 'status' }, { l: 'Cut-off', f: x => fmtD(x.cutoff) }, { l: 'Units', n: 1, k: 'units' }], R, { cls: 'sm' })}</div></div>
<p class="hint" style="margin-top:12px">Open the record in its module: <a href="index.html" target="_blank">Quotation</a> · <a href="booking.html" target="_blank">Booking</a> · <a href="doc-receipt.html" target="_blank">Dock receipt</a> · <a href="crm.html" target="_blank">CRM</a></p>`, '<button class="btn" data-act="close">Close</button>', true);
}
/* --- library, report view, builder --- */
function rLibrary() {
  const q = ($('#lib-q').value || '').toLowerCase(), cats = [...new Set(allReports().map(r => r.cat))];
  $('#lib-body').innerHTML = cats.map(c => { const rs = allReports().filter(r => r.cat === c && (!q || (r.name + ' ' + r.desc).toLowerCase().includes(q))); if (!rs.length) return '';
    return `<section class="card"><h2>${esc(c)} <span class="r hint">${rs.length} report(s)</span></h2><div class="libgrid">${rs.map(r => `<button class="libc" data-act="open-report" data-id="${esc(r.id)}"><b>${esc(r.name)}</b><span>${esc(r.desc || DS[r.spec.dataset]?.name || '')}</span><em>${{ bar: '▥ Bar', hbar: '☰ Ranking', line: '⟋ Trend', donut: '◔ Share', table: '⊞ Table', kpi: '# KPI' }[r.spec.chart] || '▥'} · ${esc(DS[r.spec.dataset]?.name || '')}${PINS.includes('p:' + r.id) ? ' · 📌' : ''}</em></button>`).join('')}</div></section>`; }).join('');
}
function rReport() {
  const rep = curReport; if (!rep) { show('library'); return; }
  const res = runSpec(rep.spec);
  $('#rp-title').textContent = rep.name; $('#rp-desc').textContent = `${rep.desc || ''} · ${DS[rep.spec.dataset].name} · ${rep.spec.period && rep.spec.period !== 'global' ? PERIODS[rep.spec.period] : periodLabel()} · ${int(res.n)} record(s)`;
  $('#rp-pin').textContent = PINS.includes('p:' + rep.id) ? '📌 Unpin from My dashboard' : '📌 Pin to My dashboard';
  $('#rp-edit').textContent = rep.prebuilt ? '✎ Customise (copy)' : '✎ Edit';
  $('#rp-del').hidden = !!rep.prebuilt;
  const ch = chartFor(res, rep.spec, { ...FULL, labelW: 220 });
  $('#rp-chart').innerHTML = ch ? `<section class="card">${ch}</section>` : '';
  $('#rp-table').innerHTML = `<section class="card" style="padding:0">${tableHTML(res) || '<p class="empty">No data for this selection.</p>'}</section>`;
  $('#rp-ai').innerHTML = '';
}
function rBuilder() {
  if (!builder) builder = { id: null, name: 'New report', spec: { dataset: 'quotes', groupBy: ['month'], measures: [{ agg: 'sum', field: 'sell' }], filters: [], chart: 'bar', period: 'global', sort: 'desc', limit: 20 } };
  const sp = builder.spec, ds = DS[sp.dataset];
  const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  $('#b-form').innerHTML = `<div class="g g4"><label class="f span2"><span>Report name</span><input id="b-name" value="${esc(builder.name)}"></label><label class="f"><span>Data source</span><select data-b="dataset">${opt(Object.fromEntries(Object.entries(DS).map(([k, v]) => [k, v.name])), sp.dataset)}</select></label><label class="f"><span>Period</span><select data-b="period">${opt({ global: 'Use dashboard period', ...PERIODS }, sp.period || 'global')}</select></label>
<label class="f"><span>Group by</span><select data-b="g0"><option value="">(none — total)</option>${opt(ds.dims, sp.groupBy[0])}</select></label><label class="f"><span>Then by (series)</span><select data-b="g1"><option value="">(none)</option>${opt(ds.dims, sp.groupBy[1])}</select></label><label class="f"><span>Chart</span><select data-b="chart">${opt({ bar: '▥ Columns', hbar: '☰ Ranking (bars)', line: '⟋ Trend line', donut: '◔ Share (donut)', table: '⊞ Table only', kpi: '# Single number' }, sp.chart)}</select></label><label class="f"><span>Sort / top N</span><div style="display:flex;gap:6px"><select data-b="sort" style="flex:1">${opt({ desc: 'Highest first', asc: 'Lowest first' }, sp.sort)}</select><input type="number" data-b="limit" value="${sp.limit || ''}" placeholder="all" style="width:70px"></div></label></div>
<div class="bsub"><b>Measures</b>${sp.measures.map((m, i) => `<div class="brow"><select data-m="${i}" data-mk="agg">${opt({ count: 'Count of records', sum: 'Total of', avg: 'Average of', min: 'Minimum of', max: 'Maximum of' }, m.agg)}</select>${m.agg !== 'count' ? `<select data-m="${i}" data-mk="field">${opt(ds.nums, m.field)}</select>` : ''}<button class="btn btn-g btn-s" data-act="b-mdel" data-i="${i}" ${sp.measures.length < 2 ? 'disabled' : ''}>✕</button></div>`).join('')}<button class="btn btn-s" data-act="b-madd">＋ Add measure</button></div>
<div class="bsub"><b>Filters</b>${(sp.filters || []).map((fl, i) => `<div class="brow"><select data-fl="${i}" data-fk="field">${opt({ ...ds.dims, ...ds.nums }, fl.field)}</select><select data-fl="${i}" data-fk="op">${opt({ eq: 'is', ne: 'is not', contains: 'contains', in: 'is one of (a, b)', gt: '>', lt: '<' }, fl.op)}</select><input data-fl="${i}" data-fk="value" value="${esc(fl.value)}" list="dl-${esc(fl.field)}" placeholder="value"><button class="btn btn-g btn-s" data-act="b-fdel" data-i="${i}">✕</button></div>`).join('')}<button class="btn btn-s" data-act="b-fadd">＋ Add filter</button></div>
<datalist id="dl-${esc((sp.filters || [])[0]?.field || 'x')}">${[...new Set(DATA[sp.dataset].map(x => dimVal(x, (sp.filters || [])[0]?.field || 'x')))].slice(0, 200).map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  const res = runSpec(sp); const ch = chartFor(res, sp, { ...FULL, labelW: 200 });
  $('#b-prev').innerHTML = (ch ? `<section class="card">${ch}</section>` : '') + `<section class="card" style="padding:0">${tableHTML(res, 200) || '<p class="empty">No data for this selection.</p>'}</section>`;
}
function rMy() {
  const W = PINS.map(p => { if (p === 'k:exec_rev') return { id: p, html: `<div class="kpis">${(() => { const k = kpis(), pk = kpis(prevRange()); return [kpiTile('Won revenue', k.revenue, pk.revenue, usdK), kpiTile('Gross profit', k.gp, pk.gp, usdK), kpiTile('Margin', k.margin, pk.margin, v => pct(v)), kpiTile('Win rate', k.win_rate, pk.win_rate, v => pct(v, 0))].join(''); })()}</div>`, raw: true };
    const r = findReport(p.slice(2)); if (!r) return null; const res = runSpec(r.spec); const ch = chartFor(res, r.spec, HALF);
    return { id: p, html: card(esc(r.name), (ch || tableHTML(res, 12) || '<p class="empty">No data</p>'), { rid: r.id, right: `<button class="btn btn-g btn-s" data-act="unpin" data-p="${esc(p)}" title="Remove">✕</button>` }) }; }).filter(Boolean);
  $('#my-body').innerHTML = W.length ? W.map(w => w.raw ? `<div class="mywide">${w.html}<button class="btn btn-g btn-s unpin" data-act="unpin" data-p="${esc(w.id)}">✕</button></div>` : `<div>${w.html}</div>`).join('') : '<section class="card"><p class="empty">Nothing pinned yet. Open any report and click <b>📌 Pin to My dashboard</b>.</p></section>';
}
const TMETRICS = [['revenue', 'Won revenue (USD)'], ['gp', 'Gross profit (USD)'], ['margin', 'Margin %'], ['win_rate', 'Win rate %'], ['bookings', 'Bookings confirmed'], ['teu', 'TEU booked'], ['receipts', 'Dock receipts'], ['new_customers', 'New customers']];
let tYear = new Date().getFullYear();
function rTargets() {
  const ms = Array.from({ length: 12 }, (_, i) => `${tYear}-${pad2(i + 1)}`);
  $('#t-year').textContent = tYear;
  $('#t-body').innerHTML = `<table class="rp tgt"><thead><tr><th>Metric</th>${ms.map(m => `<th class="n">${MON[+m.slice(5) - 1]}</th>`).join('')}<th class="n">Year</th></tr></thead><tbody>${TMETRICS.map(([k, l]) => `<tr><td><b>${l}</b></td>${ms.map(m => `<td><input class="tin" type="number" step="any" data-t="${m}|${k}" value="${TARGETS[m]?.[k] ?? ''}"></td>`).join('')}<td class="n"><b>${(() => { const v = ms.map(m => TARGETS[m]?.[k]).filter(x => x != null); return !v.length ? '' : ['margin', 'win_rate'].includes(k) ? pct(sum(v, x => +x) / v.length) : k === 'revenue' || k === 'gp' ? usdK(sum(v, x => +x)) : int(sum(v, x => +x)); })()}</b></td></tr>`).join('')}
<tr class="actual"><td><i>Actual won revenue</i></td>${ms.map(m => `<td class="n">${D(m + '-01') <= new Date() ? usdK(monthly('revenue', [m])[0]) : ''}</td>`).join('')}<td></td></tr></tbody></table>`;
}
function rSettings() { $$('[data-s]').forEach(el => { const v = el.dataset.s.split('.').reduce((a, k) => a?.[k], S); el.value = v ?? ''; }); $('#st-info').innerHTML = DATA ? `Loaded ${int(DATA.quotes.length)} quotations · ${int(DATA.bookings.length)} bookings · ${int(DATA.receipts.length)} dock receipts · ${int(DATA.orgs.length)} CRM companies · ${int(DATA.activities.length)} activities` : ''; }
function fillFilterLists() {
  const modes = [...new Set(DATA.quotes.map(q => q.mode).concat(DATA.bookings.map(b => b.mode)).filter(Boolean))].sort(), sales = [...new Set(DATA.quotes.map(q => q.sales).filter(Boolean))].sort();
  $('#f-mode').innerHTML = '<option value="">All modes</option>' + modes.map(m => `<option value="${esc(m)}" ${F.mode === m ? 'selected' : ''}>${esc(MODEN[m] || m)}</option>`).join('');
  $('#f-dir').value = F.dir || '';
  $('#f-sales').innerHTML = '<option value="">All sales</option>' + sales.map(m => `<option ${F.sales === m ? 'selected' : ''}>${esc(m)}</option>`).join('');
  $('#f-period').innerHTML = Object.entries(PERIODS).map(([k, l]) => `<option value="${k}" ${F.period === k ? 'selected' : ''}>${l}</option>`).join('');
  const teams = [...new Set([...PEOPLE.map(p => p.team).filter(Boolean), ...DATA.jobs.map(j => j.team).filter(Boolean)])].sort(), emps = [...new Set([...PEOPLE.filter(p => !F.team || p.team === F.team).map(p => p.name), ...DATA.jobs.filter(j => !F.team || j.team === F.team).map(j => j.emp).filter(Boolean)])].sort();
  if (F.team && !teams.includes(F.team)) F.team = ''; if (F.emp && !emps.includes(F.emp)) F.emp = '';
  $('#f-team').innerHTML = '<option value="">All teams</option>' + teams.map(m => `<option ${F.team === m ? 'selected' : ''}>${esc(m)}</option>`).join('');
  $('#f-emp').innerHTML = '<option value="">Everyone</option>' + emps.map(m => `<option ${F.emp === m ? 'selected' : ''}>${esc(m)}</option>`).join('');
  $('#f-team-l').hidden = !SCOPE || SCOPE.role !== 'management'; $('#f-emp-l').hidden = !SCOPE || SCOPE.role === 'employee';
  $('#f-scope').innerHTML = SCOPE ? `<span class="pill scope" title="Data you are allowed to see">${esc(SCOPE.label)}</span>` : '';
  $('#f-client').value = F.client || ''; $('#f-from').value = F.from || ''; $('#f-to').value = F.to || ''; $('#f-custom').hidden = F.period !== 'custom';
  $('#dl-clients').innerHTML = [...new Set(DATA.quotes.map(q => q.client).filter(Boolean))].sort().map(c => `<option value="${esc(c)}">`).join('');
}

/* ======================= AI: ask, commentary, NL → report ======================= */
function aiData() {
  const r = range(), k = kpis(r), p = kpis(prevRange()), W = gf(DATA.quotes, r).filter(won), ms = months(r).slice(-12);
  const top = (rows, key, val) => groupBy(rows, key, v => ({ v: sum(v, val) })).sort((a, b) => b.v - a.v).slice(0, 10).map(x => [x.k, Math.round(x.v)]);
  return { period: periodLabel(), filters: { mode: F.mode, direction: F.dir, sales: F.sales, client: F.client }, kpis: k, previous: p, targets: { revenue: target('revenue', r), gp: target('gp', r), margin: target('margin', r), win_rate: target('win_rate', r) },
    monthly: ms.map(m => ({ m, revenue: Math.round(monthly('revenue', [m])[0]), gp: Math.round(monthly('gp', [m])[0]), quotes: DATA.quotes.filter(q => q.month === m).length })),
    top_customers_gp: top(W, 'client', 'profit'), top_lanes_gp: top(W, 'lane', 'profit'), by_mode: top(W, 'mode', 'sell'), by_sales_gp: top(W, 'sales', 'profit'),
    carriers: groupBy(gf(DATA.requests, r), 'carrier', v => ({ n: v.length, c: v.filter(x => x.status === 'Confirmed').length })).map(x => [x.k, x.n, x.c]),
    alerts: insights().map(i => i.t.replace(/<[^>]+>/g, '')), compliance_expiring: DATA.compliance.length, dormant_customers: DATA.orgs.filter(o => o.is_customer && o.days_idle > +S.dormantDays).length };
}
function nlSpec(text) {
  const t = text.toLowerCase(), sp = { dataset: 'quotes', groupBy: [], measures: [], filters: [], chart: 'bar', period: 'global', sort: 'desc', limit: 15 };
  if (/booking|teu|rolled|sailing|etd/.test(t)) sp.dataset = 'bookings'; if (/carrier.*(reply|confirm|score|request)|reply time|confirmation rate/.test(t)) sp.dataset = 'requests'; if (/dock|receipt|terminal|dwell|cut.?off|warehouse|vin/.test(t)) sp.dataset = 'receipts'; if (/vendor|crm|compan|trucker|agent|broker/.test(t) && !/revenue|profit/.test(t)) sp.dataset = 'orgs'; if (/activit|call|meeting|task/.test(t)) sp.dataset = 'activities'; if (/job|mgl ref|stage|pipeline/.test(t) && !/quote/.test(t)) sp.dataset = 'jobs';
  const ds = DS[sp.dataset];
  const tp = t; const t2 = t.replace(/(this|last|previous) (month|quarter|year)|year to date|ytd|(last|past) \d+ (days|months)|all time/g, ' ');
  const dimWords = { month: /month|monthly|trend|over time/, quarter: /quarter/, client: /customer|client|account/, lane: /lane|route|trade/, carrier: /carrier|line\b|airline/, sales: /sales ?(person|rep)|rep\b|salesman|by sales/, mode: /mode|fcl|lcl|air|roro/, status: /status|win.?loss|stage/, pod: /destination|pod/, pol: /origin|pol\b/, terminal: /terminal/, kind: /type of receipt|vehicle vs|kind/, exporter: /exporter/, type: /type/, country: /country/, by: /user|by person/, stage: /stage/, commodity: /commodit/, trucker: /trucker/ };
  const hits = Object.entries(dimWords).filter(([d, re]) => d in ds.dims && re.test(t2)).map(([d]) => ({ d, i: t2.search(dimWords[d]) })).sort((a, b) => a.i - b.i).map(x => x.d);
  sp.groupBy = [...new Set(hits)].slice(0, 2);
  const numWords = { profit: /profit|gp\b|gross/, margin: /margin/, sell: /revenue|sales value|sell|turnover|value/, teu: /teu/, units: /units|vehicles/, dwell: /dwell/, reply_h: /reply|response time/, kg: /weight|kg/, days_idle: /idle|dormant/, won: /won|wins/ };
  const nm = Object.entries(numWords).filter(([n, re]) => n in ds.nums && re.test(t)).map(([n]) => n);
  sp.measures = nm.length ? nm.slice(0, 3).map(n => ({ agg: /average|avg|mean/.test(t) || n === 'margin' || n === 'dwell' || n === 'reply_h' ? 'avg' : 'sum', field: n })) : [{ agg: 'count', field: '' }];
  if (/won|accepted|revenue|profit|margin/.test(t) && sp.dataset === 'quotes' && !/win.?loss|status/.test(t)) sp.filters.push({ field: 'status', op: 'eq', value: 'Accepted' });
  const top = /top (\d+)/.exec(t); if (top) sp.limit = +top[1]; if (/bottom|lowest|worst/.test(t)) sp.sort = 'asc';
  if (/this month/.test(t)) sp.period = 'this_month'; else if (/last month/.test(t)) sp.period = 'last_month'; else if (/year to date|ytd|this year/.test(t)) sp.period = 'ytd'; else if (/last quarter/.test(t)) sp.period = 'last_q'; else if (/quarter/.test(t) && !sp.groupBy.includes('quarter')) sp.period = 'qtd'; else if (/90 days|3 months/.test(t)) sp.period = 'last_90'; else if (/12 months|last year|yearly/.test(t)) sp.period = 'last_12m'; else if (/all time|ever/.test(t)) sp.period = 'all';
  const md = /\b(fcl|lcl|air|roro|oog|breakbulk|truck)(?:ing)?\b/.exec(t); if (md && 'mode' in ds.dims && !sp.groupBy.includes('mode')) sp.filters.push({ field: 'mode', op: 'eq', value: md[1] === 'breakbulk' ? 'BB' : md[1].toUpperCase() });
  const dr = /\b(import|export|domestic)s?\b/.exec(t); if (dr && 'dir' in ds.dims && !sp.groupBy.includes('dir')) sp.filters.push({ field: 'dir', op: 'eq', value: dr[1][0].toUpperCase() + dr[1].slice(1) });
  sp.chart = /pie|donut|share|mix/.test(t) ? 'donut' : /table|list/.test(t) && !sp.groupBy.length ? 'table' : sp.groupBy[0] === 'month' || sp.groupBy[0] === 'quarter' ? (/line|trend/.test(t) ? 'line' : 'bar') : sp.groupBy.length ? 'hbar' : 'kpi';
  if (sp.chart === 'table' && !sp.groupBy.length) sp.detail = true;
  return { name: text.replace(/^\w/, c => c.toUpperCase()).slice(0, 80), spec: sp };
}
async function aiBuild(text) {
  if (!text.trim()) return; let out = nlSpec(text), via = 'Built-in';
  if (aiOn()) { try { const j = await aiCall('mis_build_report', { text, datasets: Object.fromEntries(Object.entries(DS).map(([k, v]) => [k, { dims: v.dims, nums: v.nums }])) }); if (j && j.dataset && DS[j.dataset]) { out = { name: j.name || out.name, spec: { dataset: j.dataset, groupBy: (j.groupBy || []).filter(d => d in DS[j.dataset].dims).slice(0, 2), measures: (j.measures || []).filter(m => m.agg === 'count' || m.field in DS[j.dataset].nums), filters: j.filters || [], chart: j.chart || 'bar', period: j.period && j.period !== 'all' ? j.period : (j.period || 'global'), sort: j.sort || 'desc', limit: j.limit || 15 } }; if (!out.spec.measures.length) out.spec.measures = [{ agg: 'count', field: '' }]; via = 'AI'; } } catch (e) { toast('Server AI unavailable — used the built-in report writer', 'err'); } }
  builder = { id: null, name: out.name, spec: out.spec }; show('builder'); toast(`${via} built the report — adjust anything, then Save`, 'ok');
}
async function askAI(q) {
  if (!q.trim()) return; const out = $('#ai-out');
  const local = () => { const t = q.toLowerCase(), k = kpis(); if (/revenue|sales/.test(t) && !/by|per|top/.test(t)) return `Won revenue ${periodLabel()}: <b>${usd(k.revenue)}</b>, gross profit ${usd(k.gp)} (${pct(k.margin)}).`; if (/win rate/.test(t)) return `Win rate: <b>${pct(k.win_rate, 0)}</b> (${k.won} won of decided quotes).`; if (/margin/.test(t) && !/by|per/.test(t)) return `Margin: <b>${pct(k.margin)}</b>.`; if (/pipeline|open quote/.test(t)) return `Open pipeline: ${k.pipelineN} quotes worth <b>${usd(k.pipeline)}</b>.`; if (/cut.?off|urgent|alert/.test(t)) return alertsHTML(); return null; };
  const lo = local();
  if (/^(show|chart|plot|graph|report|top|list|compare)\b|\bby\b|\bper\b/i.test(q) && !lo) { aiBuild(q); return; }
  if (!aiOn()) { out.innerHTML = `<div class="aibox">${lo || 'Try: “revenue this month”, “win rate”, “top 10 customers by profit”, “TEU by carrier last quarter”, “dwell time by terminal”. Connect the server AI in Settings for free-form questions.'}</div>`; return; }
  out.innerHTML = `${lo ? `<div class="aibox">${lo}</div>` : ''}<div class="iss i" id="ai-wait"><b>✦</b><span>Thinking…</span></div>`;
  try { const j = await aiCall('mis_ask', { question: q, data: aiData() }); $('#ai-wait').outerHTML = `<div class="aibox"><b>✦ AI</b><pre>${esc(j.text || '')}</pre></div>`; } catch (e) { $('#ai-wait').outerHTML = `<div class="iss w"><b>!</b><span>AI: ${esc(e.message)}</span></div>`; }
}
async function commentary(target) {
  const el = $(target); el.innerHTML = '<div class="iss i"><b>✦</b><span>Writing management commentary…</span></div>';
  const builtin = () => { const k = kpis(), p = kpis(prevRange()), ins = insights(); return `${S.company} — ${periodLabel()}\n\nHeadline: won revenue ${usd(k.revenue)} (${p.revenue ? ((k.revenue - p.revenue) / p.revenue * 100 >= 0 ? '+' : '') + ((k.revenue - p.revenue) / p.revenue * 100).toFixed(0) + '% vs previous period' : 'no prior period'}), gross profit ${usd(k.gp)} at ${pct(k.margin)} margin; win rate ${pct(k.win_rate, 0)}.\n\n${ins.map(i => '• ' + i.t.replace(/<[^>]+>/g, '')).join('\n')}\n\nActions:\n• Follow up the ${k.pipelineN} open quotations (${usd(k.pipeline)}), starting with those expiring this week.\n• Review pricing on low-margin accounts and lanes below ${S.alertMargin}%.\n• Clear cut-off risks and overdue compliance documents before they block shipments.`; };
  let text = builtin(), via = 'Built-in';
  if (aiOn()) { try { const j = await aiCall('mis_insights', { period: periodLabel(), data: aiData() }); if (j.text) { text = j.text; via = 'AI'; } } catch (e) { toast('Server AI unavailable — built-in commentary', 'err'); } }
  el.innerHTML = `<div class="aibox"><b>✦ ${via} management commentary</b><pre>${esc(text)}</pre></div>`; return text;
}

/* ======================= exports ======================= */
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const fname = s => String(s).replace(/[^\w.-]+/g, '_').replace(/_+/g, '_');
function resToRows(res) { return [res.cols.map(c => c.label), ...res.rows.map(r => res.cols.map(c => { const v = r[c.k]; if (c.dim === 'month') return ymLabel(v); if (typeof v === 'number') return c.pct ? +v.toFixed(2) : +v.toFixed(2); return v == null ? '' : String(v); }))]; }
function exportReport(rep, fmt) {
  const res = runSpec(rep.spec), rows = resToRows(res), base = `MGL_${fname(rep.name)}_${new Date().toISOString().slice(0, 10)}`;
  if (fmt === 'csv') downloadBlob(new Blob(['﻿' + rows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\r\n')], { type: 'text/csv' }), base + '.csv');
  if (fmt === 'xlsx') downloadBlob(XLSXLite.writeXLSX([{ name: rep.name.slice(0, 28).replace(/[\\/?*[\]:]/g, ' '), rows, widths: rows[0].map((h, i) => Math.max(12, Math.min(40, Math.max(...rows.slice(0, 200).map(r => String(r[i] ?? '').length)) + 2))) }, { name: 'About', rows: [['Report', rep.name], ['Description', rep.desc || ''], ['Data', DS[rep.spec.dataset].name], ['Period', rep.spec.period && rep.spec.period !== 'global' ? PERIODS[rep.spec.period] : periodLabel()], ['Filters', [F.mode, F.sales, F.client, ...(rep.spec.filters || []).map(f => `${f.field} ${f.op} ${f.value}`)].filter(Boolean).join('; ') || 'none'], ['Source', SRC === 'api' ? 'PostgreSQL' : SRC], ['Generated', new Date().toLocaleString()], ['By', S.me || S.storage.user || '']], widths: [16, 70] }]), base + '.xlsx');
  if (fmt === 'pdf') reportPDF([rep]).then(doc => downloadBlob(doc.output('blob'), base + '.pdf'));
}
function pdfHeader(doc, title, sub) {
  const W = doc.internal.pageSize.getWidth(); doc.setFillColor(15, 30, 61); doc.rect(0, 0, W, 54, 'F');
  doc.setFillColor(255, 255, 255); doc.roundedRect(22, 8, 118, 38, 4, 4, 'F'); try { doc.addImage(window.MGL_LOGO, 'PNG', 28, 11, 104, 32); } catch (e) {}
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(title, W - 28, 25, { align: 'right' }); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(sub, W - 28, 39, { align: 'right' });
}
function pdfFooter(doc) { const n = doc.getNumberOfPages(), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(120); doc.text(`${S.company} · Management Report System · ${SRC === 'demo' ? 'DEMO DATA · ' : ''}Generated ${new Date().toLocaleString()}`, 28, H - 16); doc.text(`Page ${i} of ${n}`, W - 28, H - 16, { align: 'right' }); } }
async function chartImg(rep) { const res = runSpec(rep.spec), html = chartFor(res, rep.spec, { w: 900, h: 300, labelW: 200 }); if (!html) return null; const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:-5000px;top:0;width:900px'; box.innerHTML = html; document.body.appendChild(box); const svg = box.querySelector('svg'); const img = svg ? await CH.svgToPng(svg) : null; if (img) img.legend = $$('.ch-leg span', box).map(sp => ({ name: sp.textContent, color: sp.querySelector('i').style.backgroundColor })); box.remove(); return img; }
function pdfLegend(doc, img, y) { if (!img || !img.legend || !img.legend.length) return y; let x = 28; doc.setFontSize(8.5); img.legend.forEach(l => { const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(l.color) || [0, 25, 25, 25]; doc.setFillColor(+m[1], +m[2], +m[3]); doc.rect(x, y - 7, 8, 8, 'F'); doc.setTextColor(50); doc.text(l.name, x + 12, y); x += doc.getTextWidth(l.name) + 28; }); return y + 12; }
function pdfTable(doc, res, y) { const rows = resToRows(res); doc.autoTable({ startY: y, head: [rows[0]], body: rows.slice(1, 400).map(r => r.map((v, i) => typeof v === 'number' ? (res.cols[i].money ? usd(v) : res.cols[i].pct ? pct(v) : (Math.abs(v) < 100 && v % 1 ? v.toFixed(1) : int(v))) : v)), theme: 'grid', styles: { fontSize: 7.5, cellPadding: 3, lineColor: [226, 232, 240] }, headStyles: { fillColor: [227, 232, 240], textColor: [27, 58, 107], fontStyle: 'bold' }, columnStyles: Object.fromEntries(res.cols.map((c, i) => [i, c.num ? { halign: 'right' } : {}])), margin: { left: 28, right: 28 } }); return doc.lastAutoTable.finalY; }
async function reportPDF(reps, o = {}) {
  const { jsPDF } = window.jspdf, landscape = o.landscape !== false, doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: landscape ? 'landscape' : 'portrait' }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  for (let i = 0; i < reps.length; i++) { const rep = reps[i]; if (i) doc.addPage(); pdfHeader(doc, rep.name, `${rep.spec.period && rep.spec.period !== 'global' ? PERIODS[rep.spec.period] : periodLabel()}${F.dir ? ' · ' + F.dir : ''}${F.mode ? ' · ' + F.mode : ''}${F.sales ? ' · ' + F.sales : ''}`);
    let y = 74; doc.setTextColor(80); doc.setFontSize(9); doc.text(rep.desc || '', 28, y); y += 12;
    const img = await chartImg(rep); y = pdfLegend(doc, img, y + 4); if (img) { const w = Math.min(W - 56, img.w * 0.9), h = w * img.h / img.w, hh = Math.min(h, H * 0.45); doc.addImage(img.src, 'PNG', 28, y, hh / h * w, hh); y += hh + 12; }
    const res = runSpec(rep.spec); if (res.rows.length) pdfTable(doc, res, y); }
  pdfFooter(doc); return doc;
}
async function managementPack() {
  toast('Building the management pack…');
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), k = kpis(), p = kpis(prevRange());
  pdfHeader(doc, 'Monthly Management Pack', periodLabel());
  doc.setTextColor(15, 30, 61); doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.text(`${S.company} — Management Report`, 28, 96); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90); doc.text(`${periodLabel()}${F.mode ? ' · Mode ' + F.mode : ''}${F.sales ? ' · ' + F.sales : ''}${SRC === 'demo' ? ' · DEMO DATA' : ''}`, 28, 114);
  const tiles = [['Won revenue', usd(k.revenue), p.revenue], ['Gross profit', usd(k.gp), p.gp], ['Margin', pct(k.margin), null], ['Win rate', pct(k.win_rate, 0), null], ['Open pipeline', usd(k.pipeline), null], ['Bookings confirmed', int(k.confirmed), p.confirmed], ['TEU', int(k.teu), null], ['Dock receipts', int(k.receipts), null], ['Cut-off compliance', pct(k.on_time, 0), null], ['Active customers', int(k.customers), null]];
  tiles.forEach((t, i) => { const cw = (W - 56 - 4 * 10) / 5, x = 28 + (i % 5) * (cw + 10), y = 132 + Math.floor(i / 5) * 62; doc.setDrawColor(226, 232, 240); doc.setFillColor(247, 249, 252); doc.roundedRect(x, y, cw, 52, 5, 5, 'FD'); doc.setFontSize(7.5); doc.setTextColor(102); doc.text(t[0].toUpperCase(), x + 10, y + 16); doc.setFontSize(15); doc.setTextColor(25); doc.setFont('helvetica', 'bold'); doc.text(t[1], x + 10, y + 38); doc.setFont('helvetica', 'normal'); });
  const text = await commentary('#pack-ai');
  doc.setFontSize(9); doc.setTextColor(40); const lines = doc.splitTextToSize(text.replace(/[^\x00-\xFF•–—’‘“”…]/g, ''), W - 56); doc.text(lines.slice(0, 26), 28, 272, { lineHeightFactor: 1.35 });
  const sections = ['rev_month', 'margin_month', 'top_customers', 'lane_profit', 'mode_mix', 'sales_perf', 'win_loss', 'carrier_score', 'bookings_status', 'dr_status', 'dr_terminal', 'crm_types'].map(findReport);
  for (const rep of sections) { doc.addPage(); pdfHeader(doc, rep.name, periodLabel()); let y = 74; doc.setTextColor(80); doc.setFontSize(9); doc.text(rep.desc || '', 28, y); y += 10; const img = await chartImg(rep); y = pdfLegend(doc, img, y + 4); if (img) { const w = Math.min(W - 56, img.w * 0.95), h = w * img.h / img.w, hh = Math.min(h, H * 0.48); doc.addImage(img.src, 'PNG', 28, y, hh / h * w, hh); y += hh + 10; } const res = runSpec(rep.spec); if (res.rows.length) pdfTable(doc, { ...res, rows: res.rows.slice(0, 18) }, y); }
  doc.addPage(); pdfHeader(doc, 'Alerts & compliance', periodLabel()); const al = insights().map(i => i.t.replace(/<[^>]+>/g, '')); doc.autoTable({ startY: 74, head: [['Insight / alert']], body: al.map(x => [x]), theme: 'grid', styles: { fontSize: 8.5 }, headStyles: { fillColor: [227, 232, 240], textColor: [27, 58, 107] }, margin: { left: 28, right: 28 } });
  if (DATA.compliance.length) doc.autoTable({ startY: doc.lastAutoTable.finalY + 14, head: [['Company', 'Document', 'Expires', 'Days left']], body: DATA.compliance.slice(0, 40).map(c => [c.name, c.document, fmtD(c.expires), c.days_left]), theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: [227, 232, 240], textColor: [27, 58, 107] }, margin: { left: 28, right: 28 } });
  pdfFooter(doc); return doc;
}
async function packXLSX() {
  const sheets = [];
  const k = kpis(), p = kpis(prevRange());
  sheets.push({ name: 'Summary', rows: [['MGL Management Report', ''], ['Period', periodLabel()], ['Source', SRC], ['', ''], ['KPI', 'This period', 'Previous period'], ...[['Won revenue (USD)', 'revenue'], ['Gross profit (USD)', 'gp'], ['Margin %', 'margin'], ['Win rate %', 'win_rate'], ['Quotations', 'quotes'], ['Open pipeline (USD)', 'pipeline'], ['Bookings', 'bookings'], ['Bookings confirmed', 'confirmed'], ['TEU', 'teu'], ['Dock receipts', 'receipts'], ['Units', 'units'], ['Cut-off compliance %', 'on_time'], ['Active customers', 'customers']].map(([l, key]) => [l, k[key] == null ? '' : +(+k[key]).toFixed(2), p[key] == null ? '' : +(+p[key]).toFixed(2)]), ['', ''], ['Insights', ''], ...insights().map(i => [i.t.replace(/<[^>]+>/g, ''), ''])], widths: [60, 16, 16] });
  ['rev_month', 'top_customers', 'lane_profit', 'mode_mix', 'sales_perf', 'carrier_score', 'bookings_status', 'dr_terminal', 'crm_types', 'job_list'].forEach(id => { const r = findReport(id), res = runSpec(r.spec), rows = resToRows(res); sheets.push({ name: r.name.slice(0, 28).replace(/[\\/?*[\]:&]/g, ' '), rows, widths: rows[0].map(() => 18) }); });
  downloadBlob(XLSXLite.writeXLSX(sheets), `MGL_Management_Pack_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
const blobB64 = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });

/* ======================= modal ======================= */
function modal(title, body, foot = '<button class="btn" data-act="close">Close</button>', wide) { $('#m-t').innerHTML = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot; $('#modal .dlg').classList.toggle('wide', !!wide); $('#modal').classList.add('open'); }
function closeModal() { $('#modal').classList.remove('open'); }
function emailDialog(kind) {
  modal('✉ Email report', `<div class="g g2"><label class="f"><span>To *</span><input class="tin" id="em-to" value="${esc(S.emailTo || '')}" placeholder="owner@miamigloballines.com, ops@…"></label><label class="f"><span>Cc</span><input class="tin" id="em-cc"></label></div><label class="f"><span>Subject</span><input class="tin" id="em-sub" value="${esc(kind === 'pack' ? `${S.company} management pack — ${periodLabel()}` : `${curReport?.name} — ${periodLabel()}`)}"></label><label class="f" style="margin-top:8px"><span>Message</span><textarea class="tin" id="em-body" rows="6">Please find attached the ${kind === 'pack' ? 'management pack' : 'report “' + (curReport?.name || '') + '”'} for ${periodLabel()}.\n\nKey figures: won revenue ${usd(kpis().revenue)}, gross profit ${usd(kpis().gp)} (${pct(kpis().margin)}), win rate ${pct(kpis().win_rate, 0)}.\n\nRegards,\n${S.me || ''}</textarea></label><div class="tbar" style="margin:8px 0 0"><label class="chk"><input type="checkbox" id="em-pdf" checked><span>PDF</span></label><label class="chk"><input type="checkbox" id="em-xlsx" checked><span>Excel</span></label></div><p class="hint">${SRC === 'api' ? 'Sent from the MGL server (SMTP).' : 'Without the server, the files download and your mail app opens.'}</p>`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="em-send" data-kind="${kind}">✉ Send</button>`);
}
async function sendEmail(kind) {
  const em = s => String(s || '').split(/[,;\s]+/).filter(Boolean), to = em($('#em-to').value), cc = em($('#em-cc').value), re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!to.length || [...to, ...cc].some(e => !re.test(e))) { toast('Check the email addresses', 'err'); return; }
  const subject = $('#em-sub').value, text = $('#em-body').value, files = [], base = kind === 'pack' ? `MGL_Management_Pack_${today()}` : `MGL_${fname(curReport.name)}_${today()}`;
  toast('Preparing attachments…');
  if ($('#em-pdf').checked) { const doc = kind === 'pack' ? await managementPack() : await reportPDF([curReport]); files.push({ filename: base + '.pdf', base64: doc.output('datauristring').split(',')[1], blob: doc.output('blob') }); }
  if ($('#em-xlsx').checked && kind !== 'pack') { const res = runSpec(curReport.spec), rows = resToRows(res), b = XLSXLite.writeXLSX([{ name: 'Report', rows, widths: rows[0].map(() => 18) }]); files.push({ filename: base + '.xlsx', base64: await blobB64(b), blob: b }); }
  if (SRC === 'api') { try { await api('POST', '/mis/email', { to, cc, subject, text, attachments: files.map(f => ({ filename: f.filename, base64: f.base64 })) }); closeModal(); toast('Report emailed', 'ok'); return; } catch (e) { if (e.status !== 501) { toast('Send failed: ' + e.message, 'err'); return; } } }
  files.forEach(f => downloadBlob(f.blob, f.filename)); location.href = `mailto:${to.join(',')}?cc=${cc.join(',')}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text + '\n\n(Attach the downloaded file(s).)')}`; closeModal();
}

/* ======================= events ======================= */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-nav],[data-act],[data-job]');
  if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  if (t.matches('a,button,[data-nav]') && !t.matches('a[target]')) e.preventDefault();
  if (t.dataset.nav) { show(t.dataset.nav); return; }
  if (t.dataset.job && !t.dataset.act) { if (t.closest('#modal')) return; job360(t.dataset.job); return; }
  const a = t.dataset.act;
  if (a === 'close') closeModal();
  else if (a === 'refresh') loadData();
  else if (a === 'open-report') { curReport = findReport(t.dataset.id); show('report'); }
  else if (a === 'toggle-table') { const c = t.closest('.card'), tv = $('.tblv', c); tv.hidden = !tv.hidden; t.classList.toggle('on', !tv.hidden); }
  else if (a === 'rp-exp') exportReport(curReport, t.dataset.fmt);
  else if (a === 'rp-pin' || a === 'unpin') { const p = a === 'unpin' ? t.dataset.p : 'p:' + curReport.id; PINS = PINS.includes(p) ? PINS.filter(x => x !== p) : [...PINS, p]; LS.set('mgl_mis_pins', PINS); if (a === 'unpin') rMy(); else { rReport(); toast(PINS.includes(p) ? 'Pinned to My dashboard' : 'Unpinned', 'ok'); } if (SRC === 'api' && !curReport?.prebuilt && curReport) api('PUT', '/mis/reports/' + encodeURIComponent(curReport.id), { name: curReport.name, description: curReport.desc, spec: curReport.spec, pinned: PINS.includes('p:' + curReport.id) }).catch(() => {}); }
  else if (a === 'rp-edit') { builder = { id: curReport.prebuilt ? null : curReport.id, name: curReport.prebuilt ? curReport.name + ' (custom)' : curReport.name, spec: clone(curReport.spec) }; if (!builder.spec.period) builder.spec.period = 'global'; if (!builder.spec.measures) builder.spec.measures = [{ agg: 'count', field: '' }]; if (!builder.spec.groupBy) builder.spec.groupBy = []; show('builder'); }
  else if (a === 'rp-del') { if (!confirm(`Delete report “${curReport.name}”?`)) return; REPORTS = REPORTS.filter(r => r.id !== curReport.id); LS.set('mgl_mis_reports', REPORTS); if (SRC === 'api') api('DELETE', '/mis/reports/' + encodeURIComponent(curReport.id)).catch(() => {}); PINS = PINS.filter(p => p !== 'p:' + curReport.id); LS.set('mgl_mis_pins', PINS); show('library'); toast('Deleted', 'ok'); }
  else if (a === 'rp-ai') { const res = runSpec(curReport.spec); const el = $('#rp-ai'); const top = res.rows.slice(0, 3).map(r => res.cols.map(c => fmtCell(c, r[c.k])).join(' · ')); const builtin = `${curReport.name}: ${res.rows.length} row(s) from ${int(res.n)} record(s). ${top.length ? 'Top: ' + top.join(' | ') + '.' : ''}`; el.innerHTML = `<div class="aibox"><b>✦ Explain</b><pre>${esc(builtin)}</pre></div>`; if (aiOn()) { try { const j = await aiCall('mis_ask', { question: `Explain this report for management in 3-5 bullets and give one recommendation: ${curReport.name}`, data: { columns: res.cols.map(c => c.label), rows: resToRows(res).slice(1, 60), period: periodLabel() } }); el.innerHTML = `<div class="aibox"><b>✦ AI explanation</b><pre>${esc(j.text || '')}</pre></div>`; } catch (x) { } } }
  else if (a === 'rp-email') emailDialog('report');
  else if (a === 'pack-pdf') { const doc = await managementPack(); downloadBlob(doc.output('blob'), `MGL_Management_Pack_${today()}.pdf`); toast('Management pack downloaded', 'ok'); }
  else if (a === 'pack-xlsx') { packXLSX(); toast('Excel pack downloaded', 'ok'); }
  else if (a === 'pack-email') emailDialog('pack');
  else if (a === 'em-send') sendEmail(t.dataset.kind);
  else if (a === 'ai-comment') commentary('#x-ai');
  else if (a === 'new-report') { builder = null; show('builder'); }
  else if (a === 'b-madd') { builder.spec.measures.push({ agg: 'sum', field: Object.keys(DS[builder.spec.dataset].nums)[0] }); rBuilder(); }
  else if (a === 'b-mdel') { builder.spec.measures.splice(+t.dataset.i, 1); rBuilder(); }
  else if (a === 'b-fadd') { (builder.spec.filters = builder.spec.filters || []).push({ field: Object.keys(DS[builder.spec.dataset].dims)[1] || 'status', op: 'eq', value: '' }); rBuilder(); }
  else if (a === 'b-fdel') { builder.spec.filters.splice(+t.dataset.i, 1); rBuilder(); }
  else if (a === 'b-save') { builder.name = $('#b-name').value.trim() || 'My report'; const id = builder.id || 'u-' + uid(); const rep = { id, cat: 'My reports', name: builder.name, desc: `${DS[builder.spec.dataset].name} · custom`, spec: clone(builder.spec) }; const i = REPORTS.findIndex(r => r.id === id); if (i >= 0) REPORTS[i] = rep; else REPORTS.push(rep); builder.id = id; LS.set('mgl_mis_reports', REPORTS);
    if (SRC === 'api') { try { await api('PUT', '/mis/reports/' + encodeURIComponent(id), { name: rep.name, description: rep.desc, spec: rep.spec, shared: true, pinned: PINS.includes('p:' + id) }); toast('Report saved to PostgreSQL — shared with the team', 'ok'); } catch (x) { toast('Saved in this browser (server: ' + x.message + ')', 'err'); } } else toast('Report saved', 'ok');
    curReport = rep; show('report'); }
  else if (a === 'b-ai') aiBuild($('#b-nl').value);
  else if (a === 't-prev') { tYear--; rTargets(); } else if (a === 't-next') { tYear++; rTargets(); }
  else if (a === 't-save') { const items = $$('[data-t]').map(i => { const [period, metric] = i.dataset.t.split('|'); return { period, metric, value: i.value === '' ? null : +i.value }; }); items.forEach(x => { TARGETS[x.period] = TARGETS[x.period] || {}; if (x.value == null) delete TARGETS[x.period][x.metric]; else TARGETS[x.period][x.metric] = x.value; }); LS.set('mgl_mis_targets', TARGETS);
    if (SRC === 'api') { try { await api('PUT', '/mis/targets', { items }); toast('Targets saved to PostgreSQL', 'ok'); } catch (x) { toast('Server: ' + x.message, 'err'); } } else toast('Targets saved', 'ok'); rTargets(); }
  else if (a === 't-copy') { const ms = Array.from({ length: 12 }, (_, i) => `${tYear}-${pad2(i + 1)}`); TMETRICS.forEach(([k]) => { const v = $(`[data-t="${ms[0]}|${k}"]`).value; if (v !== '') ms.slice(1).forEach(m => { const el = $(`[data-t="${m}|${k}"]`); if (el.value === '') el.value = v; }); }); toast('January copied into empty months — review, then Save'); }
  else if (a === 'st-save') { saveSettingsFromForm(); await loadData(); toast('Settings saved', 'ok'); }
  else if (a === 'st-test') { saveSettingsFromForm(); try { const h = await api('GET', '/health'); toast(`Connected — ${h.jobs} jobs · ${h.crm_orgs ?? 0} CRM companies${h.smtp ? ' · email OK' : ''}`, 'ok'); } catch (x) { toast('Connection failed: ' + x.message, 'err'); } }
  else if (a === 'ai-test') { saveSettingsFromForm(); if (!aiOn()) { toast('Built-in AI active. Connect PostgreSQL (with ANTHROPIC_API_KEY on the server) for server AI.'); return; } try { const j = await aiCall('ping', {}); toast(j.configured === false ? 'Server reached, ANTHROPIC_API_KEY not set' : 'AI connected', j.configured === false ? 'err' : 'ok'); } catch (x) { toast('AI: ' + x.message, 'err'); } }
  else if (a === 'demo') { S.source = 'demo'; saveS(); loadData(); }
  else if (a === 'live') { S.source = 'auto'; saveS(); loadData(); }
  else if (a === 'print') window.print();
});
document.addEventListener('change', e => {
  const el = e.target;
  if (['f-period', 'f-mode', 'f-dir', 'f-sales', 'f-from', 'f-to', 'f-team', 'f-emp'].includes(el.id)) { if (el.id === 'f-team') { F.team = el.value; F.emp = ''; fillFilterLists(); } F.emp = $('#f-emp').value; F.period = $('#f-period').value; F.mode = $('#f-mode').value; F.dir = $('#f-dir').value; F.sales = $('#f-sales').value; F.from = $('#f-from').value; F.to = $('#f-to').value; $('#f-custom').hidden = F.period !== 'custom'; LS.set('mgl_mis_filters', F); render(); }
  if (el.dataset.b && builder) { const k = el.dataset.b, sp = builder.spec; if (k === 'dataset') { builder.spec = { dataset: el.value, groupBy: [Object.keys(DS[el.value].dims)[0]], measures: [{ agg: 'count', field: '' }], filters: [], chart: 'bar', period: sp.period, sort: 'desc', limit: 20 }; } else if (k === 'g0' || k === 'g1') { sp.groupBy[k === 'g0' ? 0 : 1] = el.value; sp.groupBy = sp.groupBy.filter((x, i) => x || i === 0 && false); if (!sp.groupBy[0]) sp.groupBy = []; sp.detail = !sp.groupBy.length && sp.chart === 'table'; } else if (k === 'limit') sp.limit = el.value ? +el.value : null; else { sp[k] = el.value; if (k === 'chart') sp.detail = !sp.groupBy.length && el.value === 'table'; } builder.name = $('#b-name').value; rBuilder(); }
  if (el.dataset.m != null && builder) { const m = builder.spec.measures[+el.dataset.m]; m[el.dataset.mk] = el.value; if (m.agg !== 'count' && !m.field) m.field = Object.keys(DS[builder.spec.dataset].nums)[0]; builder.name = $('#b-name').value; rBuilder(); }
  if (el.dataset.fl != null && builder) { builder.spec.filters[+el.dataset.fl][el.dataset.fk] = el.value; builder.name = $('#b-name').value; rBuilder(); }
});
let qT; document.addEventListener('input', e => { const el = e.target; if (el.id === 'f-client') { clearTimeout(qT); qT = setTimeout(() => { F.client = el.value.trim(); LS.set('mgl_mis_filters', F); render(); }, 300); } if (el.id === 'j-q') { jobQ = el.value; rJobs(); } if (el.id === 'lib-q') rLibrary(); });
$('#ai-ask').addEventListener('submit', e => { e.preventDefault(); askAI($('#ai-q').value); });
$('#b-nlform').addEventListener('submit', e => { e.preventDefault(); aiBuild($('#b-nl').value); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
function saveSettingsFromForm() { $$('[data-s]').forEach(el => { const p = el.dataset.s.split('.'); let o = S; for (let i = 0; i < p.length - 1; i++) o = o[p[i]] = o[p[i]] || {}; o[p.at(-1)] = el.type === 'number' ? +el.value : el.value; }); saveS(); }

/* ======================= init ======================= */
CH.bindTips(document);
$$('[data-suggest]').forEach(b => b.addEventListener('click', () => { $('#ai-q').value = b.dataset.suggest; askAI(b.dataset.suggest); }));
loadData(true);
setInterval(() => { if (SRC === 'api' && document.visibilityState === 'visible') loadData(true); }, 10 * 60 * 1000);
