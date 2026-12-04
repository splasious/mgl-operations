/* Miami Global Line — Freight Quotation & Job File (single MGL Ref across all modules) */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = x => parseFloat(String(x ?? '').replace(/,/g, '')) || 0;
const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const clone = o => JSON.parse(JSON.stringify(o));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Browser storage is full or blocked — export a backup from Reports', 'err'); return false; } }
};
const iso = d => { const z = new Date(d); z.setMinutes(z.getMinutes() - z.getTimezoneOffset()); return z.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const addDays = (s, n) => { const d = new Date((s || today()) + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const fmtD = s => { if (!s) return ''; const d = new Date(s + 'T12:00:00'); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
const daysTo = s => s ? Math.round((new Date(s + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5) : null;
const money = (v, c = 'USD') => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: c || 'USD', minimumFractionDigits: 2 }).format(v || 0); } catch (e) { return (c || '') + ' ' + r2(v || 0).toFixed(2); } };
const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? undefined : a[k], o);
const setP = (o, p, v) => { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach(k => { if (a[k] == null || typeof a[k] !== 'object') a[k] = {}; a = a[k]; }); a[ks.at(-1)] = v; };

/* ======================= reference data ======================= */
const MODES = {
  FCL: { name: 'FCL Container', scopes: ['Port to Port (CY/CY)', 'Door to Port (SD/CY)', 'Port to Door (CY/SD)', 'Door to Door (SD/SD)'], eq: ["20' Dry (20GP)", "40' Dry (40GP)", "40' High Cube (40HC)", "45' High Cube (45HC)", "20' Reefer (20RF)", "40' Reefer HC (40RH)", "20' Tank (20TK)"], eqTitle: 'Containers', defEq: "40' High Cube (40HC)" },
  LCL: { name: 'LCL Consolidation', scopes: ['CFS to CFS', 'Door to CFS', 'CFS to Door', 'Door to Door'] },
  OOG: { name: 'OOG (Out of Gauge)', scopes: ['Port to Port (CY/CY)', 'Door to Port (SD/CY)', 'Port to Door (CY/SD)', 'Door to Door (SD/SD)'], eq: ["20' Open Top (20OT)", "40' Open Top (40OT)", "40' HC Open Top (40OH)", "20' Flat Rack (20FR)", "40' Flat Rack (40FR)", "40' Collapsible Flat Rack (40FC)", "40' Platform (40PL)"], eqTitle: 'OOG equipment', defEq: "40' Flat Rack (40FR)" },
  BB: { name: 'Breakbulk', scopes: ['Port to Port (FIO / liner terms)', 'Door to Port', 'Port to Door', 'Door to Door'] },
  RORO: { name: 'RoRo', scopes: ['Port to Port', 'Door to Port', 'Port to Door', 'Door to Door'], eq: ['Car / sedan', 'SUV / pickup', 'Van', 'Truck / tractor head', 'Trailer', 'Bus / coach', 'Excavator / construction', 'Agricultural machinery', 'Boat on trailer', 'Static cargo on Mafi', 'Other'], eqTitle: 'RoRo units', defEq: 'SUV / pickup' },
  AIR: { name: 'Air Freight', scopes: ['Airport to Airport', 'Door to Airport', 'Airport to Door', 'Door to Door'] },
  TRUCK: { name: 'Trucking (USA)', scopes: ['FTL — Full truckload', 'LTL — Less than truckload', 'Drayage — port / rail container', 'Flatbed / heavy haul', 'Expedited / hot shot'], eq: ["53' Dry van", "53' Reefer", "48' Flatbed", 'Step deck', 'RGN / lowboy', "Box truck (26')", 'Sprinter / cargo van', "20' Container on chassis", "40' Container on chassis", "45' Container on chassis", "Hot shot (40' gooseneck)"], eqTitle: 'Trucks / trailers', defEq: "53' Dry van" }
};
/* Direction: international modes are Export (from the USA) or Import (into the USA); Trucking is domestic US. */
const DIRS = ['Export', 'Import'];
const isTruck = q => q.mode === 'TRUCK';
const isImp = q => !isTruck(q) && q.dir === 'Import';
const dirOf = q => isTruck(q) ? 'Domestic' : (q.dir === 'Import' ? 'Import' : 'Export');
const modeName = q => isTruck(q) ? MODES.TRUCK.name : `${MODES[q.mode].name} · ${dirOf(q)}`;
const truckKind = sc => /^LTL/i.test(sc || '') ? 'LTL' : /^Dray/i.test(sc || '') ? 'DRAY' : /^Flat/i.test(sc || '') ? 'FLAT' : /^Exped/i.test(sc || '') ? 'EXP' : 'FTL';
/* field labels change with the mode (trucking uses pick-up / delivery, air uses airports) */
function LB(q) {
  if (isTruck(q)) return { receipt: 'Pick-up address', pol: 'Pick-up (city, state / ZIP)', pod: 'Delivery (city, state / ZIP)', delivery: 'Delivery address', carrier: 'Trucking company', via: 'Extra stops', free_o: 'Free loading time (hours)', free_d: 'Free unloading time (hours)', ready: 'Pick-up date', fu: 'hours', polPh: 'e.g. Doral, FL 33166', podPh: 'e.g. Atlanta, GA 30336', from: 'Pick-up', to: 'Delivery' };
  const air = q.mode === 'AIR', imp = isImp(q);
  return { receipt: 'Place of receipt', pol: air ? 'Airport of departure' : 'Port of loading', pod: air ? 'Airport of destination' : 'Port of discharge', delivery: 'Final delivery', carrier: air ? 'Airline' : 'Carrier', via: air ? 'Via (hub airport)' : 'Via (T/S port)',
    free_o: air ? 'Free storage origin (days)' : 'Free time origin (days)', free_d: air ? 'Free storage destination (days)' : 'Free time destination (days)', ready: 'Cargo ready date', fu: 'days',
    polPh: air ? (imp ? 'e.g. PVG — Shanghai Pudong' : 'e.g. MIA — Miami Intl') : (imp ? 'e.g. Shanghai (CNSHA)' : 'e.g. Miami (USMIA)'), podPh: air ? (imp ? 'e.g. MIA — Miami Intl' : 'e.g. DXB — Dubai Intl') : (imp ? 'e.g. Miami (USMIA)' : 'e.g. Jebel Ali (AEJEA)'), from: 'Origin', to: 'Destination' };
}
const SEC = { O: 'Origin charges', F: 'Freight & surcharges', D: 'Destination charges' };
const SEC_T = { O: 'Pick-up charges', F: 'Line haul & surcharges', D: 'Delivery charges' };
const secN = (s, q = R.quote) => (isTruck(q) ? SEC_T : SEC)[s];
const BASIS = ['Per container', 'Per W/M', 'Per CBM', 'Per ton', 'Per KG', 'Per unit', 'Per truck', 'Per mile', 'Per hour', 'Per day', 'Per B/L', 'Per AWB', 'Per shipment', 'Lump sum'];
const CUR = ['USD', 'EUR', 'GBP', 'AED', 'INR', 'CNY', 'CAD', 'MXN'];
const CC = [
  ['PUP', 'O', 'Pick-up / pre-carriage trucking', 'Per truck'], ['OTHC', 'O', 'Origin terminal handling (THC)', 'Per container'], ['DOC', 'O', 'Export documentation fee', 'Per B/L'],
  ['AES', 'O', 'AES / EEI export filing', 'Per shipment'], ['ISPS', 'O', 'ISPS / port security', 'Per container'], ['SEAL', 'O', 'Seal fee', 'Per container'], ['VGM', 'O', 'VGM / weighing', 'Per container'],
  ['CCX', 'O', 'Export customs clearance', 'Per shipment'], ['CFSO', 'O', 'Origin CFS receiving', 'Per W/M'], ['LASH', 'O', 'Lashing, securing & dunnage', 'Per unit'], ['PERM', 'O', 'Oversize permit / escort', 'Per truck'],
  ['STVO', 'O', 'Stevedoring (origin)', 'Per ton'], ['TITLE', 'O', 'Vehicle title validation (CBP)', 'Per unit'], ['WHF', 'O', 'Wharfage', 'Per unit'], ['SCR', 'O', 'Air cargo screening (TSA)', 'Per KG'],
  ['OHC', 'O', 'Origin airport handling', 'Per KG'], ['AWB', 'O', 'Air waybill fee', 'Per AWB'],
  ['OFR', 'F', 'Ocean freight', 'Per container'], ['BAF', 'F', 'Bunker adjustment (BAF)', 'Per container'], ['LSS', 'F', 'Low sulphur surcharge', 'Per container'], ['PSS', 'F', 'Peak season surcharge', 'Per container'],
  ['WRS', 'F', 'War risk / emergency surcharge', 'Per container'], ['OOGS', 'F', 'Out-of-gauge surcharge', 'Per container'], ['HLS', 'F', 'Heavy lift surcharge', 'Per ton'],
  ['AFR', 'F', 'Air freight', 'Per KG'], ['FSC', 'F', 'Fuel surcharge (air)', 'Per KG'], ['SSC', 'F', 'Security surcharge (air)', 'Per KG'], ['INS', 'F', 'Cargo insurance (all-risk)', 'Lump sum'],
  ['DTHC', 'D', 'Destination terminal handling', 'Per container'], ['DO', 'D', 'Delivery order / release', 'Per B/L'], ['CCI', 'D', 'Import customs clearance', 'Per shipment'],
  ['CFSD', 'D', 'Destination CFS / devanning', 'Per W/M'], ['DHC', 'D', 'Destination airport handling', 'Per KG'], ['STVD', 'D', 'Stevedoring (destination)', 'Per ton'], ['DEL', 'D', 'Delivery trucking', 'Per truck'],
  // import (into the USA)
  ['ISF', 'D', 'ISF 10+2 filing', 'Per shipment'], ['CBOND', 'D', 'Customs bond (single entry)', 'Per shipment'], ['PGA', 'D', 'FDA / USDA / PGA filing', 'Per shipment'],
  ['CEXAM', 'D', 'CBP exam / inspection (at cost)', 'Lump sum'], ['DUTY', 'D', 'Duties & taxes (advanced at cost)', 'Lump sum'], ['IDOC', 'D', 'Import handling & documentation', 'Per B/L'],
  // trucking & drayage
  ['LH', 'F', 'Line haul (trucking)', 'Per truck'], ['FSCT', 'F', 'Fuel surcharge (trucking)', 'Per truck'], ['TONU', 'F', 'Truck ordered not used (TONU)', 'Per truck'],
  ['HAZT', 'F', 'Hazmat surcharge (trucking)', 'Per truck'], ['TOLL', 'F', 'Tolls / scale tickets', 'Lump sum'], ['CHAS', 'F', 'Chassis rental', 'Per day'],
  ['PREP', 'O', 'Pre-pull / yard pull', 'Per container'], ['PIER', 'O', 'Pier pass / clean truck fee', 'Per container'], ['DETO', 'O', 'Detention at pick-up (after free time)', 'Per hour'], ['LIFTO', 'O', 'Liftgate at pick-up', 'Per shipment'],
  ['DETD', 'D', 'Detention at delivery (after free time)', 'Per hour'], ['LIFT', 'D', 'Liftgate at delivery', 'Per shipment'], ['LUMP', 'D', 'Lumper / unloading', 'Per shipment'],
  ['INSD', 'D', 'Inside / residential delivery', 'Per shipment'], ['STOP', 'D', 'Additional stop', 'Per shipment'], ['YARD', 'D', 'Yard storage', 'Per day']
].map(([code, sec, name, basis]) => ({ code, sec, name, basis }));
const CCM = Object.fromEntries(CC.map(c => [c.code, c]));
const TPL = {
  FCL: ['PUP', 'OTHC', 'DOC', 'AES', 'ISPS', 'SEAL', 'VGM', 'OFR', 'BAF', 'LSS', 'PSS', 'DTHC', 'DO', 'DEL'],
  LCL: ['PUP', 'CFSO', 'DOC', 'AES', ['OFR', 'Per W/M'], ['BAF', 'Per W/M'], 'CFSD', 'DO', 'DEL'],
  OOG: ['PUP', 'PERM', 'OTHC', 'LASH', 'DOC', 'AES', 'ISPS', 'OFR', 'BAF', 'OOGS', 'DTHC', 'DO', 'DEL'],
  BB: ['PUP', 'PERM', 'STVO', 'LASH', ['WHF', 'Per ton'], 'DOC', 'AES', ['OFR', 'Per W/M'], ['BAF', 'Per W/M'], 'HLS', 'STVD', 'DO', 'DEL'],
  RORO: ['PUP', 'TITLE', 'WHF', 'DOC', 'AES', ['OFR', 'Per unit'], ['BAF', 'Per unit'], ['DTHC', 'Per unit'], 'DO', 'DEL'],
  AIR: ['PUP', 'SCR', 'OHC', ['AWB', 'Per AWB'], 'AES', 'AFR', 'FSC', 'SSC', 'DHC', 'CCI', 'DEL']
};
/* Import into the USA: no AES / export docs; ISF (ocean), customs clearance and bond at destination */
const TPL_IMP = {
  FCL: ['PUP', 'OTHC', 'OFR', 'BAF', 'LSS', 'DTHC', 'DO', 'ISF', 'CCI', 'CBOND', 'IDOC', 'DEL', 'CHAS'],
  LCL: ['PUP', 'CFSO', ['OFR', 'Per W/M'], ['BAF', 'Per W/M'], 'CFSD', 'DO', 'ISF', 'CCI', 'CBOND', 'IDOC', 'DEL'],
  OOG: ['PUP', 'OTHC', 'LASH', 'OFR', 'BAF', 'OOGS', 'DTHC', 'DO', 'ISF', 'CCI', 'CBOND', 'IDOC', 'DEL'],
  BB: ['PUP', 'STVO', ['OFR', 'Per W/M'], ['BAF', 'Per W/M'], 'HLS', 'STVD', 'DO', 'ISF', 'CCI', 'CBOND', 'IDOC', 'DEL'],
  RORO: ['PUP', ['OFR', 'Per unit'], ['BAF', 'Per unit'], ['DTHC', 'Per unit'], 'DO', 'ISF', 'CCI', 'CBOND', 'IDOC', 'DEL'],
  AIR: ['PUP', 'OHC', ['AWB', 'Per AWB'], 'AFR', 'FSC', 'SSC', 'DHC', 'CCI', 'CBOND', 'IDOC', 'DEL']
};
/* Trucking (US domestic) by service type */
const TPL_TRUCK = {
  FTL: ['LH', 'FSCT', 'DETO', 'DETD'],
  LTL: [['LH', 'Per shipment'], ['FSCT', 'Per shipment'], 'LIFT', 'INSD'],
  DRAY: [['LH', 'Per container'], ['FSCT', 'Per container'], 'PIER', 'CHAS', 'PREP', 'DETD'],
  FLAT: ['LH', 'FSCT', ['PERM', 'Per truck'], 'TOLL', 'DETO', 'DETD'],
  EXP: ['LH', 'FSCT']
};
const TRUCK_ONLY = new Set(['LH', 'FSCT', 'TONU', 'HAZT', 'TOLL', 'DETO', 'LIFTO', 'LIFT', 'LUMP', 'INSD', 'STOP']);
const TRUCK_OK = new Set([...TRUCK_ONLY, 'CHAS', 'PREP', 'PIER', 'DETD', 'YARD', 'PERM', 'INS', 'OTH']);
const tplFor = q => isTruck(q) ? TPL_TRUCK[truckKind(q.scope)] : isImp(q) ? TPL_IMP[q.mode] : TPL[q.mode];
const CARRIERS = ['J.B. Hunt', 'Schneider', 'Landstar', 'XPO (LTL)', 'Old Dominion (LTL)', 'Estes (LTL)', 'MSC', 'Maersk', 'CMA CGM', 'COSCO', 'Hapag-Lloyd', 'ONE', 'Evergreen', 'HMM', 'Yang Ming', 'ZIM', 'Seaboard Marine', 'Crowley', 'King Ocean', 'BBC Chartering', 'AAL Shipping', 'SAL Heavy Lift', 'Wallenius Wilhelmsen', 'Höegh Autoliners', 'Grimaldi', 'ARC', 'American Airlines Cargo', 'Delta Cargo', 'United Cargo', 'LATAM Cargo', 'Avianca Cargo', 'Emirates SkyCargo', 'Qatar Airways Cargo', 'Lufthansa Cargo', 'Turkish Cargo', 'Atlas Air'];
const DEF_TERMS = [
  'Rates are valid until the date shown and subject to space and equipment availability at the time of booking.',
  'Rates are subject to carrier GRI, PSS, bunker and currency adjustments unless stated as fixed.',
  'Rates exclude duties, taxes, inspections, storage, demurrage and detention unless itemised above.',
  'Free time as stated; thereafter carrier and terminal tariffs apply at cost.',
  'Cargo insurance is not included unless quoted. We strongly recommend all-risk cover.',
  'Overweight, out-of-gauge and dangerous goods are subject to carrier acceptance and may attract surcharges.',
  'Air freight is charged on the greater of actual or volumetric weight (1 CBM = 167 kg).',
  'All services are provided subject to our standard terms and conditions of service, available on request.'
];
const DEF_S = { prefix: 'MGL', nextSeq: 1, digits: '5', resetYearly: true, lastYear: null,
  company: { name: 'Miami Global Lines', addr: '140 Ethel Rd West, Unit S&T\nPiscataway, NJ, 08854, USA', phone: '', email: '', web: 'www.miamigloballines.com', lic: '', bank: '' },
  marginTarget: 12, validity: { FCL: 14, LCL: 14, OOG: 14, BB: 21, RORO: 14, AIR: 7, TRUCK: 7 }, base: 'USD',
  fx: { USD: 1, EUR: 1.08, GBP: 1.27, AED: 0.2723, INR: 0.0119, CNY: 0.138, CAD: 0.72, MXN: 0.05 },
  qb: { env: 'sandbox', realm: '', endpoint: '', key: '', defItem: 'Freight Services', map: {} }, ai: { endpoint: '', key: '' },
  storage: { mode: 'local', url: '', key: '', user: '' }, paper: 'letter', emailCc: '' };

/* ======================= state ======================= */
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };
let S = merge(clone(DEF_S), LS.get('mgl_settings', {}));
let FILES = LS.get('mgl_files', {});
let R = null, view = 'quote', saveT, sortK = 'ref', sortD = -1;
let VERS = LS.get('mgl_versions', {}), PENDING = new Set(LS.get('mgl_pending', [])), online = null, flushing = false, flushT;
const saveS = () => LS.set('mgl_settings', S);
const addrLines = a => String(a || '').split(/\r?\n/).map(z => z.trim()).filter(Boolean);
const webUrl = w => /^https?:\/\//i.test(w) ? w : 'https://' + String(w).trim().replace(/^\/+/, '');
// The first default address ("Miami, Florida, USA") was a placeholder: settings that still hold it move to the office address and website.
function upgradeCompany(s) { const c = s.company || (s.company = {}); if (String(c.addr || '').trim() !== 'Miami, Florida, USA') return false; c.addr = DEF_S.company.addr; if (!c.web) c.web = DEF_S.company.web; return true; }
if (upgradeCompany(S)) saveS();

function refFor(n, d = new Date()) {
  return `${(S.prefix || 'MGL').trim().toUpperCase()}-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${String(n).padStart(+S.digits || 5, '0')}`;
}
function allocRef() {
  const y = new Date().getFullYear();
  if (S.resetYearly && S.lastYear && S.lastYear !== y) S.nextSeq = 1;
  S.lastYear = y;
  let n = Math.max(1, parseInt(S.nextSeq) || 1), ref = refFor(n);
  while (FILES[ref]) ref = refFor(++n);
  S.nextSeq = n + 1; saveS(); return ref;
}
function blank(ref) {
  const m = 'FCL';
  return { ref, created: today(), updated: new Date().toISOString(),
    client: { terms: 'Net 30' },
    quote: { rev: 1, date: today(), valid: addDays(today(), num(S.validity[m]) || 14), status: 'Draft', rate_type: 'Spot', currency: S.base || 'USD', mode: m, dir: 'Export', scope: MODES[m].scopes[0], routing: 'Direct', frequency: 'Weekly', equipment: [{ qty: 1, type: MODES[m].defEq }], charges: [], terms: DEF_TERMS.map(t => ({ on: true, t })), revs: [] },
    job: { stage: 'QUOTATION' } };
}
/* ======================= data layer: browser cache + PostgreSQL API ======================= */
const apiOn = () => S.storage?.mode === 'api' && !!(S.storage.url || '').trim();
const apiBase = () => (S.storage.url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
function hdrs(auth) { const h = { 'Content-Type': 'application/json' }; if (apiOn() && S.storage.key) h['X-API-Key'] = S.storage.key; if (S.storage.user) h['X-User'] = S.storage.user; if (auth) h.Authorization = auth; return h; }
let UNLOADING = false;
async function api(method, path, body) {
  const r = await fetch(apiBase() + '/api' + path, { method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined, keepalive: UNLOADING });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.data = j; throw e; }
  return j;
}
const qbEndpoint = () => (S.qb.endpoint || '').trim() || (apiOn() ? apiBase() + '/api/qbo' : '');
const aiEndpoint = () => (S.ai.endpoint || '').trim() || (apiOn() ? apiBase() + '/api/ai' : '');
function calcFor(rec) {
  const t = totals(rec), x = metrics(rec), qc = rec.quote.currency;
  const pack = (q) => { const rr = { ...rec, quote: q }, tt = totals(rr), xx = metrics(rr); return { rev: q.rev, sell: tt.sell, buy: tt.buy, profit: tt.profit, margin: tt.margin, sellUSD: r2(conv(tt.sell, q.currency, 'USD')), profitUSD: r2(conv(tt.profit, q.currency, 'USD')), chargeable: xx.chg, wm: xx.wm, teu: xx.teu, lines: (q.charges || []).map(r => { const a = lineAmt(r, rr); return { qty: a.qty, auto: String(r.qty ?? '').trim() === '', amtSell: a.sell, amtBuy: a.buy }; }) }; };
  return { ...pack(rec.quote), revs: (rec.quote.revs || []).map(pack) };
}
function setStatus() {
  const el = $('#saved'), tm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (!apiOn()) el.innerHTML = `<b>●</b> Saved in this browser ${tm}`;
  else if (online === false) el.innerHTML = `<b style="color:var(--danger)">●</b> Server offline${PENDING.size ? ` — ${PENDING.size} change(s) waiting` : ''}`;
  else if (PENDING.size) el.innerHTML = `<b style="color:#F79009">●</b> Syncing ${PENDING.size}…`;
  else el.innerHTML = `<b>●</b> Saved to PostgreSQL ${tm}`;
}
function persistLocal() { LS.set('mgl_files', FILES); LS.set('mgl_versions', VERS); LS.set('mgl_pending', [...PENDING]); }
const DIRTY = {}; let flushAgain = false;   // DIRTY counts edits per quote, so an edit made during an upload is sent too
function save(now) {
  clearTimeout(saveT); saveT = null;
  const go = () => { saveT = null; if (!R) return; DIRTY[R.ref] = (DIRTY[R.ref] || 0) + 1; R.updated = new Date().toISOString(); FILES[R.ref] = R; if (apiOn()) PENDING.add(R.ref); persistLocal(); LS.set('mgl_last', R.ref); setStatus(); refreshLists(); if (apiOn()) flush(); };
  now ? go() : (saveT = setTimeout(go, 400));
  save.go = go;
}
/* leaving the page: write any edit still waiting and send it with keepalive so it is not lost */
function flushOnLeave() { if (!R) return; if (saveT) { clearTimeout(saveT); save.go?.(); } if (apiOn() && PENDING.size) { UNLOADING = true; flush(); } }
window.addEventListener('pagehide', flushOnLeave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnLeave(); else UNLOADING = false; });
async function flush(force = false) {
  if (!apiOn() || !PENDING.size) return;
  if (flushing) { flushAgain = true; return; }
  flushing = true; flushAgain = false; clearTimeout(flushT);
  try {
    for (const ref of [...PENDING]) {
      const rec = FILES[ref]; if (!rec) { PENDING.delete(ref); continue; }
      const mark = DIRTY[ref];
      try {
        const r = await api('PUT', '/quotations/' + encodeURIComponent(ref), { record: rec, calc: calcFor(rec), version: VERS[ref] ?? null, force });
        VERS[ref] = r.version; online = true;
        if (DIRTY[ref] === mark) PENDING.delete(ref); else flushAgain = true;   // edited while uploading -> send again
      } catch (e) {
        if (e.status === 409) { PENDING.delete(ref); conflict(ref, e.data); continue; }
        if (e.status && e.status < 500) { PENDING.delete(ref); toast(`Server rejected ${ref}: ${e.message}`, 'err'); continue; }
        online = false; break;
      }
    }
  } finally { flushing = false; persistLocal(); setStatus(); if (PENDING.size) { if (flushAgain && online !== false) { flushAgain = false; flushT = setTimeout(() => flush(), 50); } else flushT = setTimeout(() => flush(), 30000); } }
}
function conflict(ref, data) {
  modal('Changed by someone else', `<p><b class="mono">${esc(ref)}</b> was updated on the server by another user after you opened it.</p><p class="hint">Choose which version to keep. The other one is not lost — revisions and the audit log stay in PostgreSQL.</p>`,
    `<button class="btn" data-act="cf-server" data-ref="${esc(ref)}">Load server version</button><button class="btn btn-p" data-act="cf-mine" data-ref="${esc(ref)}">Keep mine (overwrite)</button>`);
  $('#modal')._cf = data;
}
async function syncFromServer(quiet) {
  if (!apiOn()) return false;
  try {
    const j = await api('GET', '/quotations');
    for (const it of j.items || []) { if (PENDING.has(it.ref)) continue; FILES[it.ref] = it.record; VERS[it.ref] = it.version; }
    online = true; persistLocal(); refreshLists(); setStatus();
    if (!quiet) toast(`Loaded ${(j.items || []).length} quotation(s) from PostgreSQL`, 'ok');
    return true;
  } catch (e) { online = false; setStatus(); if (!quiet) toast('Cannot reach the server — working from this browser\'s copy', 'err'); return false; }
}
async function newRef(mode) {
  if (!apiOn()) return allocRef();
  const j = await api('POST', '/mgl-refs', { prefix: S.prefix, digits: +S.digits || 5, resetYearly: !!S.resetYearly, mode });
  online = true; return j.ref;
}

/* ======================= metrics & charges ======================= */
function metrics(rec = R) {
  const q = rec.quote, m = q.mode, eq = q.equipment || [];
  const cont = ['FCL', 'OOG'].includes(m) ? eq.reduce((s, e) => s + num(e.qty), 0) : 0;
  const teu = ['FCL', 'OOG'].includes(m) ? eq.reduce((s, e) => s + num(e.qty) * (/^20/.test(e.type) ? 1 : /^4/.test(e.type) ? 2 : 0), 0) : 0;
  const units = m === 'RORO' ? eq.reduce((s, e) => s + num(e.qty), 0) : 0;
  const trucks = m === 'TRUCK' ? eq.reduce((s, e) => s + num(e.qty), 0) : 0;
  const kg = num(q.gross), cbm = num(q.vol), wm = r2(Math.max(kg / 1000, cbm));
  const chg = Math.ceil(Math.max(kg, cbm * 166.67) * 2) / 2;
  return { m, cont, teu, units, trucks, miles: num(q.miles), kg, cbm, wm, chg, pcs: num(q.pcs) };
}
function autoQty(basis, rec = R) {
  const x = metrics(rec);
  switch (basis) {
    case 'Per container': return x.m === 'RORO' ? (x.units || 1) : x.m === 'TRUCK' ? (x.trucks || 1) : (x.cont || 1);
    case 'Per truck': return ['FCL', 'OOG'].includes(x.m) ? (x.cont || 1) : x.m === 'TRUCK' ? (x.trucks || 1) : 1;
    case 'Per mile': return r2((x.miles || 1) * (x.trucks || 1));
    case 'Per W/M': return Math.max(x.m === 'LCL' ? 1 : 0, x.wm) || 1;
    case 'Per CBM': return x.cbm || 1;
    case 'Per ton': return r2(x.kg / 1000) || 1;
    case 'Per KG': return (x.m === 'AIR' ? x.chg : x.kg) || 1;
    case 'Per unit': return x.m === 'RORO' ? (x.units || 1) : x.m === 'TRUCK' ? (x.trucks || 1) : (x.pcs || x.cont || 1);
    default: return 1;
  }
}
const fx = c => num(S.fx[c]) || 1;
const effQty = (row, rec = R) => String(row.qty ?? '').trim() !== '' ? num(row.qty) : autoQty(row.basis, rec);
const conv = (v, from, to) => v * fx(from) / fx(to);
function lineAmt(row, rec = R) { const q = effQty(row, rec), qc = rec.quote.currency; return { sell: r2(q * conv(num(row.sell), row.cur, qc)), buy: r2(q * conv(num(row.buy), row.cur, qc)), qty: q }; }
function totals(rec = R) { return totalsOf(rec.quote.charges, rec); }
/* charges of carrier option i (0 = proposed = quote charges) */
const optCharges = (q, i) => i > 0 ? (q.options?.[i]?.charges || []) : (q.charges || []);
const optPriced = (q, i) => i === 0 || Array.isArray(q.options?.[i]?.charges);
function totalsOf(arr, rec = R) {
  const t = { O: { sell: 0, buy: 0 }, F: { sell: 0, buy: 0 }, D: { sell: 0, buy: 0 }, sell: 0, buy: 0 };
  (arr || []).forEach(r => { const a = lineAmt(r, rec); t[r.sec].sell += a.sell; t[r.sec].buy += a.buy; t.sell += a.sell; t.buy += a.buy; });
  t.sell = r2(t.sell); t.buy = r2(t.buy); t.profit = r2(t.sell - t.buy); t.margin = t.sell ? r2(t.profit / t.sell * 100) : 0; return t;
}
const qno = (rec = R) => `${rec.ref}-Q${rec.quote.rev || 1}`;
function qStatus(rec = R) { const s = rec.quote.status || 'Draft'; return (['Draft', 'Sent'].includes(s) && daysTo(rec.quote.valid) < 0) ? 'Expired' : s; }
const lane = (rec = R) => `${rec.quote.pol || '—'} → ${rec.quote.pod || '—'}`;
function eqSummary(rec = R) {
  const q = rec.quote, x = metrics(rec);
  if (['FCL', 'OOG', 'RORO'].includes(q.mode)) return (q.equipment || []).filter(e => e.type).map(e => `${e.qty || 1}x${(String(e.type).match(/\((.+)\)/) || [, e.type])[1]}`).join(' + ');
  if (q.mode === 'TRUCK') return [(q.equipment || []).filter(e => e.type).map(e => `${e.qty || 1} x ${e.type}`).join(' + '), x.miles && `${x.miles.toLocaleString()} miles`].filter(Boolean).join(' · ');
  if (q.mode === 'AIR') return x.chg ? `${x.pcs ? x.pcs + ' pcs · ' : ''}${x.chg} kg chargeable` : '';
  return x.wm ? `${x.wm} W/M (${x.kg} kg / ${x.cbm} CBM)` : '';
}

/* ======================= rendering: quotation ======================= */
function fillBound(scope = document) {
  $$('[data-b]', scope).forEach(el => {
    const v = getP(R, el.dataset.b);
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
  });
  $$('[data-ro]').forEach(el => el.value = el.dataset.ro === 'ref' ? R.ref : qno());
}
function renderScope() {
  const sel = $('[data-b="quote.scope"]'), m = MODES[R.quote.mode];
  sel.innerHTML = m.scopes.map(s => `<option>${esc(s)}</option>`).join('');
  if (!m.scopes.includes(R.quote.scope)) R.quote.scope = m.scopes[0];
  sel.value = R.quote.scope;
}
function renderMode() {
  const q = R.quote, m = q.mode, M = MODES[m], tr = isTruck(q), L = LB(q);
  $$('[name=qmode]').forEach(r => r.checked = r.value === m);
  renderScope();
  $('#eq-wrap').hidden = !M.eq; $('#eq-title').textContent = M.eqTitle || '';
  $$('[data-dir]').forEach(b => { b.classList.toggle('on', !tr && dirOf(q) === b.dataset.dir); b.disabled = tr; });
  $('#dir-note').textContent = tr ? 'Trucking is a domestic US move — no export or import filing applies.' : isImp(q) ? 'Import into the USA — ISF (ocean), customs entry and bond are priced at destination.' : 'Export from the USA — AES/EEI filing and export documents apply.';
  $$('.tr-only').forEach(e => e.hidden = !tr); $$('.not-tr').forEach(e => e.hidden = tr);
  $('[data-lbl="quote.pol"]').innerHTML = esc(L.pol) + '<b>*</b>';
  $('[data-lbl="quote.pod"]').innerHTML = esc(L.pod) + '<b>*</b>';
  $('[data-b="quote.pol"]').placeholder = L.polPh; $('[data-b="quote.pod"]').placeholder = L.podPh;
  ['receipt', 'delivery', 'carrier', 'via', 'free_o', 'free_d', 'ready'].forEach(k => { const e = $(`[data-lbl="quote.${k}"]`); if (e) e.textContent = L[k]; });
  const ph = (k, t) => { const e = $(`[data-b="quote.${k}"]`); if (e) e.placeholder = t; }, hint = (k, t) => { const e = $(`[data-b="quote.${k}"]`)?.closest('label')?.querySelector('.hint'); if (e) e.textContent = t; };
  ph('receipt', tr ? 'Street address, city, ZIP' : 'Door / city / CFS'); ph('delivery', tr ? 'Street address, city, ZIP' : 'Door / city'); ph('via', tr ? 'e.g. Orlando, FL' : 'e.g. Algeciras');
  ph('free_o', tr ? 'e.g. 2' : 'e.g. 5'); ph('free_d', tr ? 'e.g. 2' : 'e.g. 14'); ph('transit', tr ? 'e.g. 2' : 'e.g. 28');
  hint('free_o', tr ? 'Then detention per hour' : 'Detention / storage'); hint('free_d', tr ? 'Then detention per hour' : 'Demurrage + detention');
  if (typeof renderOpts === 'function' && $('#opt-list')) renderOpts();
  renderEq(); renderPk();
}
function renderEq() {
  const M = MODES[R.quote.mode]; if (!M.eq) return;
  R.quote.equipment = (R.quote.equipment || []).filter(e => M.eq.includes(e.type) || !e.type);
  if (!R.quote.equipment.length) R.quote.equipment = [{ qty: 1, type: M.defEq }];
  $('#eq-rows').innerHTML = R.quote.equipment.map((e, i) => `<div class="eqrow" data-ei="${i}"><input class="tin" type="number" min="1" data-e="qty" value="${esc(e.qty)}" aria-label="Quantity"><select class="tin" data-e="type" aria-label="Equipment type">${M.eq.map(t => `<option ${t === e.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><button class="rm" data-act="rm-eq" title="Remove" ${R.quote.equipment.length < 2 ? 'hidden' : ''}>✕</button></div>`).join('');
}
/* ---------- air: pieces & dimensions -> pieces, CBM, dimensions text and (when every line has a weight) gross weight ---------- */
const PK_IN = 2.54, PK_LB = 0.45359237, VOL_KG = 166.67;     // VOL_KG: kg per CBM at the IATA divisor 6000 (the factor metrics() uses)
const r3 = x => Math.round((x + Number.EPSILON) * 1000) / 1000, r1 = x => Math.round((x + Number.EPSILON) * 10) / 10;
const blankPk = () => ({ pcs: '', l: '', w: '', h: '', wt: '' });
const PK_KEYS = ['pcs', 'l', 'w', 'h', 'wt'];
const nTxt = v => String(num(v));
function pkCalc(q) {
  const inch = q.pkUnit === 'in', f = inch ? PK_IN : 1, fw = inch ? PK_LB : 1, unit = inch ? 'in' : 'cm', wu = inch ? 'lb' : 'kg';
  const rows = (q.pkgs || []).map(p => {
    const pcs = num(p.pcs), l = num(p.l) * f, w = num(p.w) * f, h = num(p.h) * f, ok = pcs > 0 && l > 0 && w > 0 && h > 0, cbm = ok ? r3(pcs * l * w * h / 1e6) : 0;
    return { p, pcs, l, w, h, ok, cbm, vkg: r1(cbm * VOL_KG), wt: num(p.wt) * fw, kg: pcs * num(p.wt) * fw, any: PK_KEYS.some(k => String(p[k] ?? '').trim()) };
  });
  const ok = rows.filter(r => r.ok), cbm = r3(ok.reduce((t, r) => t + r.cbm, 0)),   // total = the line CBMs as shown, so the table adds up
    allWt = ok.length > 0 && ok.every(r => r.wt > 0);
  const dims = ok.map(r => `${r.pcs} pcs @ ${nTxt(r.p.l)} x ${nTxt(r.p.w)} x ${nTxt(r.p.h)} ${unit}${num(r.p.wt) ? `, ${nTxt(r.p.wt)} ${wu} each` : ''}`).join('; ');
  return { rows, ok, n: ok.length, pcs: ok.reduce((t, r) => t + r.pcs, 0), cbm, vkg: r1(cbm * VOL_KG), kg: allWt ? r1(ok.reduce((t, r) => t + r.kg, 0)) : null, someWt: ok.some(r => r.wt > 0), dims, unit, wu };
}
const pkOn = q => q.mode === 'AIR';
/* copy the totals into the cargo fields; those fields turn read-only while the lines drive them */
function pkSync() {
  const q = R.quote, on = pkOn(q), k = on ? pkCalc(q) : null, drive = on && k.n > 0;
  if (drive) { q.pcs = String(k.pcs); q.vol = String(k.cbm); q.dims = k.dims; if (k.kg != null) q.gross = String(k.kg); }
  [['pcs', drive], ['vol', drive], ['dims', drive], ['gross', drive && k.kg != null]].forEach(([f, lock]) => {
    const el = $(`[data-b="quote.${f}"]`); if (!el) return;
    if (lock) el.value = q[f] ?? '';
    el.readOnly = lock; el.title = lock ? 'Worked out from Pieces & dimensions' : '';
  });
}
function pkFoot(k) {
  return `<tr><td></td><td class="n amt">${k.pcs || '—'}</td><td colspan="3" class="n" style="color:var(--muted);font-weight:600">Totals${k.n ? ` · ${k.n} size${k.n > 1 ? 's' : ''}` : ''}</td><td class="n amt">${k.kg != null ? k.kg.toLocaleString() + ' kg' : k.someWt ? '<span style="color:var(--muted);font-weight:500">add on every line</span>' : '—'}</td><td class="n amt">${k.n ? k.cbm.toFixed(3) : '—'}</td><td class="n amt">${k.n ? k.vkg.toLocaleString() : '—'}</td><td></td></tr>`;
}
function renderPk() {
  const q = R.quote, on = pkOn(q); $('#pk-wrap').hidden = !on;
  if (!on) { pkSync(); return; }
  if (!Array.isArray(q.pkgs) || !q.pkgs.length) q.pkgs = [blankPk()];
  const k = pkCalc(q), U = { l: k.unit, w: k.unit, h: k.unit, wt: k.wu }, lab = { l: 'Length', w: 'Width', h: 'Height', wt: 'Weight / piece' };
  $('#pk-unit').value = k.unit;
  $$('[data-pkh]').forEach(th => th.textContent = `${lab[th.dataset.pkh]} (${U[th.dataset.pkh]})`);
  const inp = (i, f, v, step) => `<input class="tin" type="number" min="0" step="${step}" inputmode="decimal" data-pk="${f}" value="${esc(v ?? '')}" aria-label="${lab[f] || 'Pieces'}, line ${i + 1}">`;
  $('#pk-rows').innerHTML = q.pkgs.map((p, i) => { const r = k.rows[i];
    return `<tr data-pi="${i}"><td class="pk-i">${i + 1}</td><td class="n">${inp(i, 'pcs', p.pcs, 1)}</td><td class="n">${inp(i, 'l', p.l, 'any')}</td><td class="n">${inp(i, 'w', p.w, 'any')}</td><td class="n">${inp(i, 'h', p.h, 'any')}</td><td class="n">${inp(i, 'wt', p.wt, 'any')}</td><td class="n amt pk-cbm">${r.ok ? r.cbm.toFixed(3) : '—'}</td><td class="n amt pk-vkg">${r.ok ? r.vkg.toLocaleString() : '—'}</td><td><button class="rm" data-act="rm-pk" title="Remove line ${i + 1}" aria-label="Remove line ${i + 1}" ${q.pkgs.length < 2 ? 'hidden' : ''}>✕</button></td></tr>`; }).join('');
  $('#pk-foot').innerHTML = pkFoot(k);
  pkSync();
}
/* after typing in a line: refresh the worked-out cells only, so the cursor stays put */
function pkUpdate() {
  const q = R.quote, k = pkCalc(q);
  $$('#pk-rows tr').forEach((tr, i) => { const r = k.rows[i]; if (!r) return; tr.querySelector('.pk-cbm').textContent = r.ok ? r.cbm.toFixed(3) : '—'; tr.querySelector('.pk-vkg').textContent = r.ok ? r.vkg.toLocaleString() : '—'; });
  $('#pk-foot').innerHTML = pkFoot(k);
  pkSync(); renderMetrics(); updCharges(); renderSummary(); save();
}
/* ---------- carrier options & sailing schedule ---------- */
const blankSail = () => ({ vessel: '', voyage: '', cutoff: '', etd: '', eta: '' });
const MAX_SAIL = 4, MAX_OPT = 6;
const RATE_MODES = ['FCL', 'LCL', 'OOG'];   // the modes Rate Search holds rates for
function optsOf(q) {
  if (!Array.isArray(q.options) || !q.options.length) q.options = [{ carrier: q.carrier || '', service: '', transit: q.transit || '', free_d: q.free_d || '', rate: '', note: '', sailings: [blankSail(), blankSail()] }];
  q.options.forEach((o, i) => { if (!Array.isArray(o.sailings)) o.sailings = [];
    if (o.service != null) { const sv = String(o.service || '').trim(), m = sv.match(/T\/S via\s+(.+)/i);
      if (i) { if (!o.routing) o.routing = m ? 'Transshipment' : 'Direct'; if (m && !o.via) o.via = m[1].trim(); }
      const extra = sv.replace(/^(Direct|T\/S via\s+[^—·-]+)\s*[—·-]?\s*/i, '').trim(); if (extra && !String(o.note || '').includes(extra)) o.note = [extra, o.note].filter(Boolean).join(' · ');
      delete o.service; }
    if (i && !o.routing) o.routing = 'Direct'; });
  return q.options;
}
const sailDays = s => s.etd && s.eta ? Math.round((new Date(s.eta) - new Date(s.etd)) / 864e5) : null;
const sailFilled = s => !!(s.vessel || s.voyage || s.etd || s.eta || s.cutoff);
/* options worth printing: the proposed one if it has sailings, plus every alternative with a carrier or sailing */
/* carrier options that have their own charges (option 1 always) */
function pricedOpts(q) { if (isTruck(q)) return [{ i: 0, carrier: q.carrier }]; const O = Array.isArray(q.options) && q.options.length ? q.options : [{}]; return O.map((o, i) => ({ ...o, i, carrier: i ? o.carrier : (q.carrier || o.carrier) })).filter(o => o.i === 0 || (Array.isArray(o.charges) && totalsOf(o.charges).sell > 0)); }
const optTotalTxt = (q, i) => { if (!optPriced(q, i)) return q.options?.[i]?.rate ? 'Rate: ' + q.options[i].rate : ''; const t = totalsOf(optCharges(q, i)); return t.sell ? `Total ${money(t.sell, q.currency)}` : ''; };
/* quote laid out carrier by carrier: each block = one carrier option with its charges and its schedule */
const OPT_KEYS = ['carrier', 'routing', 'via', 'frequency', 'transit', 'free_o', 'free_d'];
const optVal = (q, i, k) => (i ? q.options?.[i]?.[k] : q[k]) ?? '';
function quoteBlocks(q) {
  if (!Array.isArray(q.options) || !q.options.length) return [{ i: 0, carrier: q.carrier, sailings: [], arr: q.charges || [], main: true, note: '' }];
  return q.options.map((o, i) => ({ ...o, ...Object.fromEntries(OPT_KEYS.map(k => [k, optVal(q, i, k)])), i, main: i === 0, sailings: isTruck(q) ? [] : (o.sailings || []).filter(sailFilled), arr: i ? (Array.isArray(o.charges) ? o.charges : null) : (q.charges || []) }))
    .filter(b => b.main || b.carrier || b.sailings.length || (b.arr && totalsOf(b.arr).sell));
}
const blockTitle = b => `Option ${b.i + 1}: ${b.carrier || '—'}${b.main ? (R?.quote?.status === 'Accepted' ? ' (accepted)' : ' (proposed)') : ''}`;
const blockInfo = (q, b) => { const tr = isTruck(q), fu = LB(q).fu; return [!tr && (b.routing === 'Transshipment' ? (b.via ? 'T/S via ' + b.via : 'Transshipment') : b.routing), !tr && b.frequency && b.frequency + ' service', b.transit && `${b.transit} days transit`, b.free_o && `${b.free_o} ${fu} free ${tr ? 'loading' : 'at origin'}`, b.free_d && `${b.free_d} ${fu} free ${tr ? 'unloading' : 'at destination'}`, b.note].filter(Boolean).join(' · '); };
/* carrier fields exactly as on the form: label/value pairs, same order */
const blockFields = (q, b) => { const tr = isTruck(q), LL = LB(q);
  return [[LL.carrier, b.carrier], ...(tr ? [] : [['Routing', b.routing], [LL.via, b.routing === 'Transshipment' ? b.via : (b.via || '')], ['Frequency', b.frequency]]),
    [tr ? 'Transit time' : 'Transit time (days)', b.transit], [LL.free_o, b.free_o], [LL.free_d, b.free_d], ['Remarks', b.note]].map(([l, v]) => [l, String(v ?? '').trim() || '-']); };
function schedOpts(q) { const O = Array.isArray(q.options) ? q.options : []; const out = O.map((o, i) => ({ ...o, i, carrier: i === 0 ? (q.carrier || o.carrier) : o.carrier, sailings: (o.sailings || []).filter(sailFilled) })).filter((o, k) => o.sailings.length || (k > 0 && o.carrier)); return out.length && (out.length > 1 || out[0].sailings.length) ? out : []; }
const FREQ = ['Weekly', 'Twice weekly', 'Daily', 'Fortnightly', 'Monthly', 'On request'];
const CHG_HEAD = '<thead><tr><th style="width:96px">Charge</th><th>Description</th><th style="width:112px">Basis</th><th class="n" style="width:66px">Qty</th><th style="width:72px">Cur</th><th class="n int" style="width:86px">Buy</th><th class="n" style="width:86px">Sell</th><th class="n" style="width:106px">Amount</th><th class="n int" style="width:92px">Profit</th><th style="width:36px"></th></tr></thead>';
function renderOpts() {
  const q = R.quote, tr = isTruck(q), air = q.mode === 'AIR', O = optsOf(q), LL = LB(q), cv = $('#clientview')?.checked;
  $('#opt-title').textContent = tr ? 'Truckers, rates & service' : air ? 'Airlines, rates & flight schedule' : 'Carriers, rates & sailing schedule';
  const add = $('[data-act="opt-add"]'); add.textContent = tr ? '＋ Add next best trucker' : air ? '＋ Add next best airline' : '＋ Add next best carrier'; add.disabled = O.length >= MAX_OPT;
  const fr = $('[data-act="find-rates"]'); if (fr) fr.hidden = !RATE_MODES.includes(q.mode);
  const L = air ? { v: 'Flight no.', vo: 'Routing / aircraft', vph: 'e.g. EK 214', voph: 'e.g. MIA-DXB, B777F', co: 'Cargo cut-off', sl: 'flight', sch: 'Flight schedule' } : { v: 'Vessel', vo: 'Voyage', vph: 'e.g. MSC ANNA', voph: 'e.g. 447W', co: 'Cut-off (CY / docs)', sl: 'sailing', sch: 'Sailing schedule' };
  const bind = (i, k) => i ? `data-o="${k}"` : `data-b="quote.${k}"`, v = (i, k) => esc(optVal(q, i, k));
  const fld = (i, k, lab, extra = '', hint = '') => `<label class="f"><span>${lab}</span><input class="tin" ${bind(i, k)} value="${v(i, k)}" ${extra}>${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  $('#opt-list').innerHTML = O.map((o, i) => `<div class="opt${i ? '' : ' main'}${cv ? ' client' : ''}" data-oi="${i}">
<div class="opt-bar"><span class="opt-badge">Option ${i + 1} · ${i ? 'Alternative' : R.quote.status === 'Accepted' ? '✓ Accepted by client' : 'Proposed'}</span><b class="opt-name">${v(i, 'carrier') || (i ? '' : '')}</b><span class="sp"></span><span class="opt-sum"></span>${i ? `<button type="button" class="btn btn-s" data-act="opt-main" title="Make this option 1 (proposed)">★ Make proposed</button><button type="button" class="btn btn-s" data-act="opt-up" ${i > 1 ? '' : 'disabled'} title="Move up">↑</button><button type="button" class="rm" data-act="opt-rm" title="Remove this option" aria-label="Remove option ${i + 1}">✕</button>` : ''}</div>
<div class="g g4">${fld(i, 'carrier', LL.carrier + '<b>*</b>', `list="carrierlist" placeholder="${tr ? 'e.g. J.B. Hunt' : air ? 'e.g. Emirates SkyCargo' : 'e.g. MSC'}"`)}
${tr ? '' : `<label class="f"><span>Routing</span><select class="tin" ${bind(i, 'routing')}>${['Direct', 'Transshipment'].map(x => `<option ${x === (optVal(q, i, 'routing') || 'Direct') ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
${fld(i, 'via', air ? 'Via (hub airport)' : 'Via (T/S port)', `placeholder="${air ? 'e.g. DXB' : 'e.g. Algeciras'}"`)}
<label class="f"><span>Frequency</span><select class="tin" ${bind(i, 'frequency')}><option value=""></option>${FREQ.map(x => `<option ${x === optVal(q, i, 'frequency') ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`}
${fld(i, 'transit', 'Transit time (days)', `type="number" min="0" placeholder="${tr ? 'e.g. 2' : 'e.g. 28'}"`)}
${fld(i, 'free_o', LL.free_o, `type="number" min="0" placeholder="${tr ? 'e.g. 2' : 'e.g. 5'}"`, tr ? 'Then detention per hour' : 'Detention / storage')}
${fld(i, 'free_d', LL.free_d, `type="number" min="0" placeholder="${tr ? 'e.g. 2' : 'e.g. 14'}"`, tr ? 'Then detention per hour' : 'Demurrage + detention')}
<label class="f"${tr ? ' style="grid-column:span 1"' : ''}><span>Remarks</span><input class="tin" data-o="note" value="${esc(o.note)}" placeholder="${i ? 'e.g. Faster transit, limited space' : 'e.g. Space confirmed on first sailing'}"></label></div>
<div class="opt-sub"><span>Charges${O.length > 1 ? ' — ' + esc(optVal(q, i, 'carrier') || 'option ' + (i + 1)) : ''}</span><span class="sp"></span><button type="button" class="btn btn-d btn-s" data-act="template">Load standard charges</button>${i ? '<button type="button" class="btn btn-s" data-act="chg-copy">⧉ Copy from option 1</button>' : ''}<button type="button" class="btn btn-s" data-act="ai-charges">✦ Suggest from past quotes</button></div>
<div class="tw"><table class="lt chgt${cv ? ' client' : ''}" data-oi="${i}">${CHG_HEAD}<tbody></tbody></table></div>
${tr ? '' : `<div class="opt-sub"><span>${L.sch}${O.length > 1 ? ' — ' + esc(optVal(q, i, 'carrier') || 'option ' + (i + 1)) : ''}</span></div>
<table class="sail"><thead><tr><th>#</th><th>${L.v}</th><th>${L.vo}</th><th>${L.co}</th><th>ETD</th><th>ETA</th><th style="text-align:right">Transit</th><th></th></tr></thead><tbody>${o.sailings.map((s, k) => { const d = sailDays(s); return `<tr data-si="${k}"><td>${k + 1}</td><td><input class="tin" data-sl="vessel" value="${esc(s.vessel)}" placeholder="${L.vph}" aria-label="${L.v} ${k + 1}"></td><td><input class="tin" data-sl="voyage" value="${esc(s.voyage)}" placeholder="${L.voph}" aria-label="${L.vo} ${k + 1}"></td><td><input class="tin" type="date" data-sl="cutoff" value="${esc(s.cutoff)}" aria-label="Cut-off ${k + 1}"></td><td><input class="tin" type="date" data-sl="etd" value="${esc(s.etd)}" aria-label="ETD ${k + 1}"></td><td><input class="tin" type="date" data-sl="eta" value="${esc(s.eta)}" aria-label="ETA ${k + 1}"></td><td class="tt">${d != null ? d + ' days' : ''}</td><td><button type="button" class="rm" data-act="sl-rm" title="Remove ${L.sl}" aria-label="Remove ${L.sl} ${k + 1}">✕</button></td></tr>`; }).join('')}</tbody></table>
${o.sailings.length < MAX_SAIL ? `<button type="button" class="linkbtn addsl" data-act="sl-add">＋ Add ${L.sl}</button>` : ''}`}</div>`).join('');
  renderCharges();
}
/* Door pick-up / delivery in the service scope -> offer the trucking lines (on every carrier option that has charges) */
function scopeNeeds() {
  const q = R.quote; if (isTruck(q)) return { add: [], drop: [] };
  const doorO = /^Door/i.test(q.scope || ''), doorD = /to Door/i.test(q.scope || ''), imp = isImp(q);
  const want = [...(doorO ? ['PUP'] : []), ...(doorD ? ['DEL'] : []), ...(doorD && !imp ? ['CCI'] : [])];
  const unwanted = [...(!doorO ? ['PUP'] : []), ...(!doorD ? ['DEL'] : []), ...(!doorD && !imp ? ['CCI'] : [])];
  const sets = [q.charges || [], ...(q.options || []).slice(1).filter(o => Array.isArray(o.charges)).map(o => o.charges)];
  return { add: want.filter(c => sets.some(a => !a.some(r => r.code === c))), drop: unwanted.filter(c => sets.some(a => a.some(r => r.code === c))), sets };
}
function scopeChanged() {
  const el = $('#scope-sug'), n = scopeNeeds(), nm = c => CCM[c]?.name || c;
  // empty (unpriced) lines that no longer fit the scope are removed quietly
  if (n.drop.length) n.sets.forEach(a => { for (let k = a.length - 1; k >= 0; k--) if (n.drop.includes(a[k].code) && !num(a[k].sell) && !num(a[k].buy)) a.splice(k, 1); });
  const n2 = scopeNeeds(), multi = (R.quote.options || []).filter((o, i) => i && Array.isArray(o.charges)).length;
  if (!n2.add.length && !n2.drop.length) { el.hidden = true; renderCharges(); return; }
  el.hidden = false;
  el.innerHTML = n2.add.length
    ? `<span>🚚 <b>${esc(R.quote.scope)}</b> — add ${n2.add.map(c => `<b>${esc(nm(c))}</b>`).join(' and ')} to the charges${multi ? ` of all ${multi + 1} carrier options` : ''}?</span><span class="sp"></span><button type="button" class="btn btn-p btn-s" data-act="scope-add">＋ Add to quote</button><button type="button" class="btn btn-s" data-act="scope-no">Not now</button>`
    : `<span>Scope is now <b>${esc(R.quote.scope)}</b> but the quote still has priced ${n2.drop.map(c => `<b>${esc(nm(c))}</b>`).join(' and ')}.</span><span class="sp"></span><button type="button" class="btn btn-s" data-act="scope-drop">Remove ${n2.drop.length > 1 ? 'them' : 'it'}</button><button type="button" class="btn btn-s" data-act="scope-no">Keep</button>`;
  renderCharges();
}
function renderMetrics() {
  const x = metrics(), m = x.m, cells = [];
  if (['FCL', 'OOG'].includes(m)) cells.push(['Containers', x.cont], ['TEU', x.teu, 1]);
  if (m === 'RORO') cells.push(['Units', x.units, 1]);
  if (m === 'TRUCK') cells.push(['Trucks', x.trucks], ['Distance', x.miles ? x.miles.toLocaleString() + ' mi' : '—', 1], ['Gross weight', `${x.kg.toLocaleString()} kg · ${Math.round(x.kg * 2.20462).toLocaleString()} lb`]);
  else cells.push(['Gross weight', x.kg.toLocaleString() + ' kg'], ['Volume', x.cbm + ' CBM']);
  if (['LCL', 'BB'].includes(m)) cells.push(['Freight tons (W/M)', x.wm, 1]);
  if (m === 'AIR') cells.push(['Volumetric (÷6000)', Math.round(x.cbm * 166.67).toLocaleString() + ' kg'], ['Chargeable weight', x.chg.toLocaleString() + ' kg', 1]);
  $('#metrics').innerHTML = cells.map(([k, v, h]) => `<div class="${h ? 'hl' : ''}"><small>${k}</small><strong>${v}</strong></div>`).join('');
}
function codeOpts(sec, cur) {
  const tr = isTruck(R.quote), list = CC.filter(c => c.sec === sec && (c.code === cur || (tr ? TRUCK_OK.has(c.code) : !TRUCK_ONLY.has(c.code))));
  /* a code from elsewhere (a carrier's own surcharge from Rate Search, or a standard code under another heading) stays shown as it is */
  const own = cur && cur !== 'OTH' && !list.some(c => c.code === cur) ? `<option value="${esc(cur)}" selected>${esc(cur)}${CCM[cur] ? ' — ' + esc(CCM[cur].name) : ''}</option>` : '';
  return own + list.map(c => `<option value="${esc(c.code)}" ${c.code === cur ? 'selected' : ''}> ${esc(c.code)} — ${esc(c.name)}</option>`).join('') + `<option value="OTH" ${cur === 'OTH' ? 'selected' : ''}>OTH — Other</option>`; }
let CHG = 0;   // carrier option that toolbar actions (standard charges, suggestions) apply to
const arrOf = i => { const q = R.quote; if (i > 0 && q.options?.[i]) return (q.options[i].charges ||= []); return q.charges; };
function chgArr() { return arrOf(CHG); }
function renderCharges() {
  const qc = R.quote.currency;
  $$('.chgt[data-oi]').forEach(tb => {
    const oi = +tb.dataset.oi, ch = arrOf(oi); let h = '';
    for (const sec of ['O', 'F', 'D']) {
      h += `<tr class="sec"><td colspan="10">${secN(sec)} <button class="btn btn-g btn-s" data-act="add-chg" data-sec="${sec}" style="margin-left:8px">＋ Add line</button></td></tr>`;
      ch.forEach((r, i) => { if (r.sec !== sec) return;
        h += `<tr data-i="${i}"><td><select class="tin" data-c="code">${codeOpts(sec, r.code)}</select></td><td><input class="tin" data-c="desc" value="${esc(r.desc)}"></td>
<td><select class="tin" data-c="basis">${BASIS.map(b => `<option ${b === r.basis ? 'selected' : ''}>${b}</option>`).join('')}</select></td>
<td class="n"><input class="tin" data-c="qty" value="${esc(r.qty ?? '')}" inputmode="decimal"></td>
<td><select class="tin" data-c="cur">${CUR.map(c => `<option ${c === r.cur ? 'selected' : ''}>${c}</option>`).join('')}</select></td>
<td class="n int"><input class="tin" data-c="buy" value="${esc(r.buy ?? '')}" inputmode="decimal" placeholder="0.00"></td>
<td class="n"><input class="tin" data-c="sell" value="${esc(r.sell ?? '')}" inputmode="decimal" placeholder="0.00"></td>
<td class="n amt"></td><td class="n mg int"></td><td><button class="rm" data-act="rm-chg" title="Remove line">✕</button></td></tr>`; });
      h += `<tr class="sub" data-sub="${sec}"><td colspan="7" class="n">Subtotal ${secN(sec).toLowerCase()}</td><td class="n amt"></td><td class="n mg int"></td><td></td></tr>`;
    }
    h += `<tr class="sec" data-sub="T"><td colspan="7" class="n" style="font-size:13.5px">TOTAL (${qc})</td><td class="n amt" style="font-size:14px"></td><td class="n mg int"></td><td></td></tr>`;
    $('tbody', tb).innerHTML = h;
  });
  updCharges();
}
function updCharges() {
  const qc = R.quote.currency;
  $$('.chgt[data-oi]').forEach(tb => {
    const oi = +tb.dataset.oi, arr = arrOf(oi);
    $$('tr[data-i]', tb).forEach(tr => {
      const r = arr[+tr.dataset.i]; if (!r) return; const a = lineAmt(r);
      $('[data-c=qty]', tr).placeholder = 'auto ' + autoQty(r.basis);
      $('.amt', tr).textContent = money(a.sell, qc);
      const p = r2(a.sell - a.buy); const mg = $('.mg', tr); mg.textContent = money(p, qc); mg.classList.toggle('neg', p < 0);
    });
    const t = totalsOf(arr);
    ['O', 'F', 'D'].forEach(s => { const tr = $(`tr[data-sub="${s}"]`, tb); $('.amt', tr).textContent = money(t[s].sell, qc); $('.mg', tr).textContent = money(t[s].sell - t[s].buy, qc); });
    const tr = $('tr[data-sub="T"]', tb); $('.amt', tr).textContent = money(t.sell, qc); $('.mg', tr).textContent = `${money(t.profit, qc)} · ${t.margin}%`; $('.mg', tr).classList.toggle('neg', t.profit < 0);
    const sum = $(`.opt[data-oi="${oi}"] .opt-sum`);
    if (sum) sum.innerHTML = t.sell ? `Total ${money(t.sell, qc)}<span class="int ${t.profit < 0 ? 'neg' : ''}"> · Profit ${money(t.profit, qc)} (${t.margin}%)</span>` : 'Not priced yet';
  });
}
function renderTerms() {
  $('#terms').innerHTML = (R.quote.terms || []).map((t, i) => `<div class="trow" data-ti="${i}"><input type="checkbox" data-t="on" ${t.on ? 'checked' : ''} aria-label="Include term"><input type="text" class="tin" data-t="t" value="${esc(t.t)}"><button class="rm" data-act="rm-term" title="Remove">✕</button></div>`).join('');
}
function renderSummary() {
  const q = R.quote, t = totals(), x = metrics(), qc = q.currency, tgt = num(S.marginTarget) || 12, st = qStatus(), dl = daysTo(q.valid);
  $('#refv').textContent = R.ref;
  $('#s-mode').textContent = `${modeName(q)} · ${qno()}`;
  $('#s-from').textContent = q.pol || 'Origin'; $('#s-to').textContent = q.pod || 'Destination';
  $('#s-meta').textContent = [q.carrier, q.transit && `~${q.transit} days`, q.scope].filter(Boolean).join(' · ') || 'Fill routing to see the lane';
  const row = (k, v, c = '') => `<div class="sr ${c}"><span>${k}</span><strong>${v}</strong></div>`;
  const pc = st === 'Accepted' ? 'ok' : ['Rejected', 'Expired'].includes(st) ? 'bad' : st === 'Sent' ? 'blue' : '';
  $('#s-rows').innerHTML = row('Client', esc(R.client.company || '—')) + row('Status', `<span class="pill ${pc}">${st}</span>`) +
    row('Valid until', q.valid ? `${fmtD(q.valid)} ${dl != null ? `<span class="pill ${dl < 0 ? 'bad' : dl <= 3 ? 'warn' : ''}">${dl < 0 ? 'expired' : dl + 'd'}</span>` : ''}` : '—') +
    row('Equipment', esc(eqSummary() || '—')) + row('Sell', money(t.sell, qc), 'big') + row('Buy', money(t.buy, qc)) + row('Profit', money(t.profit, qc));
  const w = Math.max(0, Math.min(100, t.margin / (tgt * 2) * 100));
  $('#s-mbar').style.width = w + '%'; $('#s-mbar').style.background = t.margin < 0 ? 'var(--danger)' : t.margin < tgt ? '#F79009' : 'var(--ok)';
  $('#s-mtgt').style.left = '50%';
  $('#s-mtxt').innerHTML = `Margin <b>${t.margin}%</b> · target ${tgt}%` + (t.sell && t.margin < tgt ? ' — <span style="color:var(--warn)">below target</span>' : '');
  const p = $('#qstatus-pill'); p.textContent = st; p.className = 'pill ' + pc;
  $('[data-ro=qno]').value = qno();
}
function progress() {
  const q = R.quote, c = R.client, t = totals(), x = metrics(), st = qStatus();
  const errs = healthCheck().filter(i => i.lv === 'e').length;
  return [
    ['c-client', 'Client & route', c.company && c.email && q.pol && q.pod ? 'done' : (c.company || q.pol) ? 'prog' : '', [c.company, q.pol && q.pod && `${q.pol} → ${q.pod}`].filter(Boolean).join(' · ') || 'Who and where'],
    ['c-cargo', 'Cargo', q.commodity && (x.cont || x.units || x.kg || x.cbm) ? 'done' : q.commodity ? 'prog' : '', eqSummary() || q.commodity || 'What is moving'],
    ['c-carriers', 'Pricing', t.sell ? (t.margin < 0 ? 'bad' : 'done') : q.charges.length ? 'prog' : '', t.sell ? `${money(t.sell, q.currency)} · ${t.margin}%` : 'Buy & sell rates'],
    ['check', 'Checked', !t.sell ? '' : errs ? 'bad' : 'done', !t.sell ? 'Run quote check' : errs ? `${errs} issue(s) to fix` : 'No blocking issues'],
    ['send', 'Sent', ['Sent', 'Accepted', 'Rejected'].includes(q.status) ? 'done' : '', q.sent_at ? 'Sent ' + fmtD(q.sent_at.slice(0, 10)) + (q.sent_log?.length ? ` · ${q.sent_log.at(-1).to}` : '') : ['Accepted', 'Rejected'].includes(q.status) ? 'Done' : 'Email PDF to client'],
    ['outcome', 'Outcome', st === 'Accepted' ? 'done' : ['Rejected', 'Expired'].includes(st) ? 'bad' : st === 'Sent' ? 'prog' : '', st === 'Accepted' ? (q.handoff_at ? 'Won · handed to Booking' : 'Won') + (q.accepted?.carrier ? ' · ' + q.accepted.carrier : '') : ['Rejected', 'Expired'].includes(st) ? st : 'Awaiting client']
  ];
}
function renderStages() {
  $('#stages').innerHTML = progress().map(([k, n, c, sub], i) => `<button class="stg ${c}" data-step="${k}"><i>${c === 'done' ? '✓' : c === 'bad' ? '!' : i + 1}</i><span><b>${n}</b><small>${esc(sub)}</small></span></button>`).join('');
}
function renderAll() {
  fillBound(); renderMode(); renderMetrics(); renderOpts(); renderCharges(); renderTerms(); renderSummary(); renderStages();
  $('#clientview').checked = false; $$('.chgt, .opt').forEach(e => e.classList.remove('client'));
}
function load(ref) {
  if (!FILES[ref]) return toast('MGL Ref not found', 'err');
  CHG = 0; if ($('#scope-sug')) $('#scope-sug').hidden = true; R = FILES[ref]; R.client ||= {}; R.quote.charges ||= []; R.quote.terms ||= []; R.quote.revs ||= [];
  LS.set('mgl_last', ref); renderAll(); $('#saved').textContent = 'Opened ' + ref;
}
function refreshLists() {
  const all = Object.values(FILES).sort((a, b) => b.ref.localeCompare(a.ref));
  $('#reflist').innerHTML = all.map(f => `<option value="${esc(f.ref)}">${esc((f.client.company || 'No client') + ' · ' + lane(f) + ' · ' + f.quote.mode)}</option>`).join('');
  $('#clientlist').innerHTML = [...new Set(all.map(f => f.client.company).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('');
}

/* ======================= views ======================= */
function show(v) {
  view = v;
  $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  $$('.nav a').forEach(a => a.classList.toggle('act', a.dataset.nav === v));
  document.body.classList.toggle('wide', ['reports', 'settings'].includes(v));
  if (v === 'reports') renderReports();
  if (v === 'settings') renderSettings();
  renderStages(); window.scrollTo({ top: 0 });
}

/* ======================= validation ======================= */
function validateQuote() {
  const errs = [];
  $$('.invalid').forEach(e => e.classList.remove('invalid'));
  $$('[data-view=quote] [data-req]').forEach(el => { if (!String(el.value).trim()) { el.closest('.f').classList.add('invalid'); errs.push(el.closest('.f').querySelector('span').textContent.replace('*', '')); } });
  if (!totals().sell) errs.push('At least one sell rate');
  if (errs.length) { show('quote'); const f = $('.invalid'); f && f.scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('Please complete: ' + errs.slice(0, 3).join(', ') + (errs.length > 3 ? '…' : ''), 'err'); }
  return errs;
}

/* ======================= quotation document ======================= */
function docHTML(type = 'quote', rec = R) {
  const q = rec.quote, c = rec.client, co = S.company, qc = q.currency, t = totals(rec), x = metrics(rec), air = q.mode === 'AIR';
  const logo = $('.brandlogo')?.src || '';
  const head = `<div class="lh"><div class="brand">${logo ? `<img src="${logo}" alt="${esc(co.name)}">` : `<h2>${esc(co.name)}</h2>`}${addrLines(co.addr).length ? `<div>${addrLines(co.addr).map(esc).join('<br>')}</div>` : ''}${co.phone || co.email ? `<div>${esc([co.phone, co.email].filter(Boolean).join(' · '))}</div>` : ''}${co.web ? `<div><a href="${esc(webUrl(co.web))}" target="_blank" rel="noopener">${esc(co.web)}</a></div>` : ''}${co.lic ? `<div style="font-size:11px;color:#667085">${esc(co.lic)}</div>` : ''}</div>
<div class="t"><h3>FREIGHT QUOTATION</h3><div class="mono"><b>${qno(rec)}</b></div><div>MGL Ref: <span class="mono">${esc(rec.ref)}</span></div><div>Date: ${fmtD(q.date)}</div><div><b>Valid until: ${fmtD(q.valid)}</b></div></div></div>`;
  const parties = `<div class="two"><div class="box"><h4>Prepared for</h4><b>${esc(c.company || '')}</b><br>${esc(c.contact || '')}${c.contact ? '<br>' : ''}${esc(c.addr || '').replace(/\n/g, '<br>')}<br>${esc(c.email || '')} ${esc(c.phone || '')}</div>
<div class="box"><h4>Shipment</h4><b>${esc(modeName(q))}</b> · ${esc(q.scope || '')}${q.incoterm ? ` · ${esc(q.incoterm)} ${esc(q.inco_place || '')}` : ''}<br>${esc(q.commodity || '')}${q.hs ? ` (HS ${esc(q.hs)})` : ''}${q.dg ? ` · <b>DG</b> class ${esc(q.imo || '?')} ${esc(q.un || '')}` : ''}<br>${esc(eqSummary(rec))}${x.kg ? ` · ${x.kg.toLocaleString()} kg` : ''}${x.cbm ? ` · ${x.cbm} CBM` : ''}${q.dims ? `<br>${esc(q.dims)}` : ''}</div></div>`;
  const kv = (k, v) => v ? `<div><small>${k}</small>${esc(v)}</div>` : '';
  const pad4 = h => h + '<div></div>'.repeat((4 - (h.match(/<div><small>/g) || []).length % 4) % 4);   // full rows, so the grid stays rectangular
  const LL = LB(q), tr = isTruck(q);
  const MB = quoteBlocks(q), byCarrier = MB.length > 1 || MB.some(b => b.sailings.length);   // carrier details then print inside each carrier block
  const route = `<div class="kv">${pad4(`${kv(LL.receipt, q.receipt)}${kv(LL.pol, q.pol)}${kv(LL.pod, q.pod)}${kv(LL.delivery, q.delivery)}${tr ? kv('Distance', q.miles && q.miles + ' miles') + kv('Extra stops', q.via) : ''}${byCarrier ? '' : `${kv(LL.carrier, q.carrier)}${tr ? '' : kv('Routing', q.routing === 'Transshipment' && q.via ? 'T/S via ' + q.via : q.routing)}${kv('Transit time', q.transit && q.transit + ' days (est.)')}${tr ? '' : kv('Frequency', q.frequency)}${kv(tr ? 'Free loading time' : 'Free time origin', q.free_o && q.free_o + ' ' + LL.fu)}${kv(tr ? 'Free unloading time' : 'Free time destination', q.free_d && q.free_d + ' ' + LL.fu)}`}${kv(tr ? 'Pick-up date' : 'Cargo ready', fmtD(q.ready))}${kv('Rate type', q.rate_type)}`)}</div>`;
  const airS = q.mode === 'AIR';
  const chgTable = (arr, title) => { const tt = totalsOf(arr, rec); let rows = '';
    for (const s of ['O', 'F', 'D']) {
      const L = arr.filter(r => r.sec === s && num(r.sell)); if (!L.length) continue;
      rows += `<tr><td colspan="5" style="font-weight:700;background:#F2F5FB">${secN(s, q)}</td></tr>` + L.map(r => { const a = lineAmt(r, rec); return `<tr><td>${esc(r.desc || CCM[r.code]?.name || r.code)}</td><td>${esc(r.basis)}</td><td class="n">${a.qty}</td><td class="n">${money(num(r.sell), r.cur)}${r.cur !== qc ? `<br><small style="color:#667085">@ ${r2(fx(r.cur) / fx(qc) * 10000) / 10000}</small>` : ''}</td><td class="n">${money(a.sell, qc)}</td></tr>`; }).join('') +
        `<tr class="st"><td colspan="4" class="n">Subtotal</td><td class="n">${money(tt[s].sell, qc)}</td></tr>`;
    }
    return `${title ? `<div style="font-weight:700;margin:10px 0 6px">${title}</div>` : ''}<table><thead><tr><th>Charge</th><th>Basis</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount (${qc})</th></tr></thead><tbody>${rows}<tr class="gt"><td colspan="4" class="n">TOTAL (${qc})${title ? ' — ' + title.replace(/^Charges — /, '') : ''}</td><td class="n">${money(tt.sell, qc)}</td></tr></tbody></table>`; };
  const BL = quoteBlocks(q), multi = BL.length > 1 || BL.some(b => b.sailings.length);
  const schedTable = b => b.sailings.length ? `<div style="font-weight:600;margin:8px 0 4px;color:#475467">${airS ? 'Flight schedule' : 'Sailing schedule'} — ${esc(b.carrier || '')}</div><table class="sched"><thead><tr><th>${airS ? 'Flight' : 'Vessel / voyage'}</th><th>Cut-off</th><th>ETD</th><th>ETA</th><th class="n">Transit</th></tr></thead><tbody>${b.sailings.map(sl => `<tr><td>${esc([sl.vessel, sl.voyage].filter(Boolean).join(' / ') || '—')}</td><td>${esc(fmtD(sl.cutoff) || '')}</td><td>${esc(fmtD(sl.etd) || '')}</td><td>${esc(fmtD(sl.eta) || '')}</td><td class="n">${sailDays(sl) != null ? sailDays(sl) + ' days' : ''}</td></tr>`).join('')}</tbody></table>` : '';
  const charges = !multi ? chgTable(q.charges, '') : BL.map(b => { const tt = b.arr ? totalsOf(b.arr, rec) : null;
    return `<div style="margin:14px 0 6px;padding:8px 12px;border-radius:6px;background:${b.main ? '#005AAA' : '#0F1E3D'};color:#fff;display:flex;justify-content:space-between;gap:12px;font-weight:700"><span>${esc(blockTitle(b))}</span><span>${tt && tt.sell ? 'Total ' + money(tt.sell, qc) : 'Rate on request'}</span></div><div class="kv" style="margin:4px 0 8px">${pad4(blockFields(q, b).map(([l, v]) => `<div><small>${esc(l)}</small>${esc(v)}</div>`).join(''))}</div>${tt && tt.sell ? chgTable(b.arr, '') : ''}${schedTable(b)}`; }).join('');
  const terms = (q.terms || []).filter(x => x.on && x.t.trim());
  return `<div class="qdoc">${head}${parties}${route}${charges}
${q.notes ? `<div class="box" style="margin-bottom:12px"><h4>Notes</h4>${esc(q.notes).replace(/\n/g, '<br>')}</div>` : ''}
${terms.length ? `<div><b>Terms &amp; conditions</b><ol>${terms.map(x => `<li>${esc(x.t)}</li>`).join('')}</ol></div>` : ''}
<p style="margin-top:12px">To confirm, reply quoting <b class="mono">${qno(rec)}</b> with your ${isTruck(q) ? "pick-up date and address" : "cargo ready date"}. Payment terms: ${esc(c.terms || 'as agreed')}.</p>
<div class="sign"><div>For ${esc(co.name)}${q.sales ? ' — ' + esc(q.sales) : ''}</div><div>Accepted by client (name, signature, date)</div></div></div>`;
}
function printDoc(html, title) {
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print', 'err');
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${$('style').textContent}body{background:#fff;padding:24px}.qdoc{border:0;max-width:900px;margin:0 auto}@media print{body{padding:0}@page{margin:14mm}}</style></head><body>${html}</body></html>`);
  w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 400);
}
function plainQuote(short) {
  const q = R.quote, c = R.client, t = totals(), qc = q.currency, first = (c.contact || '').split(' ')[0];
  const L = [`Dear ${first || 'Sir/Madam'},`, '', `Thank you for your inquiry. Please find our quotation ${qno()} for ${q.commodity || 'your cargo'} from ${q.pol || '—'} to ${q.pod || '—'} by ${isTruck(q) ? 'truck' : MODES[q.mode].name + ' (' + dirOf(q).toLowerCase() + ')'}${eqSummary() ? ` (${eqSummary()})` : ''}.`, ''];
  L.push(`• Service: ${[q.scope, q.carrier, q.routing === 'Transshipment' && q.via ? 'T/S via ' + q.via : q.routing].filter(Boolean).join(' · ')}`);
  if (q.transit) L.push(`• Transit time: approx. ${q.transit} days${q.frequency ? ' · ' + q.frequency + ' service' : ''}`);
  const fu = LB(q).fu; if (q.free_o || q.free_d) L.push(`• Free time: ${[q.free_o && `${q.free_o} ${fu} ${isTruck(q) ? 'loading' : 'origin'}`, q.free_d && `${q.free_d} ${fu} ${isTruck(q) ? 'unloading' : 'destination'}`].filter(Boolean).join(' / ')}`);
  L.push(`• Total${pricedOpts(q).length > 1 ? ` (option 1 — ${q.carrier || 'proposed'})` : ''}: ${money(t.sell, qc)}`, `• Valid until: ${fmtD(q.valid)}`);
  const BL = quoteBlocks(q), multi = BL.length > 1 || BL.some(b => b.sailings.length);
  if (multi) L.push('', BL.length > 1 ? 'Carrier options:' : 'Rates & schedule:');
  BL.forEach(b => { if (!multi && short) return; const tt = b.arr ? totalsOf(b.arr) : null;
    if (multi) { L.push('', `${blockTitle(b).toUpperCase()} — ${tt && tt.sell ? 'TOTAL ' + money(tt.sell, qc) : 'RATE ON REQUEST'}`); blockFields(q, b).forEach(([l, v]) => L.push(`  ${l}: ${v}`)); }
    if (!short && tt && tt.sell) { if (!multi) L.push('', 'Charges:'); for (const sc of ['O', 'F', 'D']) { const rows = b.arr.filter(r => r.sec === sc && num(r.sell)); if (!rows.length) continue; L.push(`  ${secN(sc, q)}`); rows.forEach(r => { const a = lineAmt(r); L.push(`   - ${r.desc || r.code}: ${a.qty} x ${money(num(r.sell), r.cur)} ${r.basis.toLowerCase()} = ${money(a.sell, qc)}`); }); } }
    if (b.sailings.length) { L.push(`  ${q.mode === 'AIR' ? 'Flights' : 'Sailings'}:`); b.sailings.forEach((sl, k) => L.push(`   ${k + 1}) ${[sl.vessel, sl.voyage].filter(Boolean).join(' / ') || 'TBA'}${sl.cutoff ? ' — cut-off ' + fmtD(sl.cutoff) : ''}${sl.etd ? ' — ETD ' + fmtD(sl.etd) : ''}${sl.eta ? ' — ETA ' + fmtD(sl.eta) : ''}${sailDays(sl) != null ? ` (${sailDays(sl)} days)` : ''}`)); }
  });
  if (!short) {
    const tr = q.terms.filter(x => x.on).map(x => x.t); if (tr.length) { L.push('', 'Terms:'); tr.forEach((x, i) => L.push(`  ${i + 1}. ${x}`)); }
  }
  if (q.notes) L.push('', q.notes);
  L.push('', `To proceed, simply reply "Confirmed" quoting ${qno()} with your ${isTruck(q) ? 'pick-up date and address' : 'cargo ready date'} and we will secure ${isTruck(q) ? 'a truck' : 'space'}.`, '', 'Best regards,', q.sales || '', S.company.name, [S.company.phone, S.company.email].filter(Boolean).join(' · '));
  return L.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}
const subj = () => `${isTruck(R.quote) ? 'Trucking' : 'Freight'} Quotation ${qno()} | ${lane()} | ${modeName(R.quote)}`;

/* ======================= PDF quotation ======================= */
const pdfTxt = v => String(v ?? '').replace(/→/g, '->').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/[✓✦]/g, '').replace(/[  ]/g, ' ').replace(/[^\x00-\xFF€–—‘’“”•…]/g, '');
const nfmt = v => (+v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pdfName = (rec = R) => `${qno(rec)} Quotation ${pdfTxt(rec.client.company || '').replace(/[^\w .-]/g, '').trim().slice(0, 40)}`.trim().replace(/\s+/g, ' ') + '.pdf';
function buildPDF(rec = R) {
  if (!window.jspdf?.jsPDF) throw new Error('PDF engine not loaded');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: S.paper === 'a4' ? 'a4' : 'letter', compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
  const q = rec.quote, c = rec.client, co = S.company, qc = q.currency, t = totals(rec), x = metrics(rec), air = q.mode === 'AIR';
  const BLUE = [0, 90, 170], NAVY = [15, 30, 61], GREY = [102, 112, 133], LINE = [222, 226, 233], SOFT = [242, 246, 251], GRID = [208, 213, 221];
  doc.setProperties({ title: `Freight Quotation ${qno(rec)}`, subject: `${lane(rec)} — ${modeName(q)}`, author: co.name, creator: 'MGL Freight Quotation' });
  const T = (str, X, Y, o = {}) => doc.text(pdfTxt(str), X, Y, o);
  const font = (st = 'normal', sz = 9, col = NAVY) => { doc.setFont('helvetica', st); doc.setFontSize(sz); doc.setTextColor(...col); };
  let y = M;
  const ensure = h => { if (y + h > H - 56) { doc.addPage(); y = M; } };
  // --- letterhead
  const logo = $('.brandlogo')?.src;
  if (logo) { try { doc.addImage(logo, 'PNG', M, M - 8, 150, 52); } catch (e) { font('bold', 18); T(co.name, M, M + 20); } } else { font('bold', 18); T(co.name, M, M + 20); }
  let ly = M + 58;
  const headLine = (l, col = GREY, url) => { font('normal', 8.5, col); doc.splitTextToSize(pdfTxt(l), 260).forEach(p => { if (url && doc.textWithLink) doc.textWithLink(p, M, ly, { url }); else T(p, M, ly); ly += 11; }); };
  addrLines(co.addr).forEach(l => headLine(l));
  if (co.phone || co.email) headLine([co.phone, co.email].filter(Boolean).join('  |  '));
  if (co.web) headLine(co.web, BLUE, webUrl(co.web));
  if (co.lic) headLine(co.lic);
  font('bold', 17, BLUE); T('FREIGHT QUOTATION', W - M, M + 8, { align: 'right' });
  font('bold', 11, NAVY); T(qno(rec), W - M, M + 26, { align: 'right' });
  let ry = M + 42;
  [['MGL Ref', rec.ref], ['Date', fmtD(q.date)], ['Valid until', fmtD(q.valid), 1], ['Prepared by', q.sales]].forEach(([k, v, b]) => { if (!v) return; font(b ? 'bold' : 'normal', 9, b ? NAVY : GREY); T(`${k}:  `, W - M - doc.getTextWidth(pdfTxt(v)) - (b ? 0 : 0), ry, { align: 'right' }); font(b ? 'bold' : 'normal', 9, NAVY); T(v, W - M, ry, { align: 'right' }); ry += 12; });
  y = Math.max(ly, ry) + 4; doc.setDrawColor(...BLUE); doc.setLineWidth(1.6); doc.line(M, y, W - M, y); y += 14;
  // --- two boxes
  const bw = (W - 2 * M - 12) / 2;
  const boxLines = (arr) => arr.filter(a => a && a[0]).flatMap(([txt, st]) => doc.splitTextToSize(pdfTxt(txt), bw - 20).map(l => [l, st]));
  font('normal', 9);
  const L1 = boxLines([[c.company, 'bold'], [c.contact], ...String(c.addr || '').split('\n').map(a => [a]), [[c.email, c.phone].filter(Boolean).join('  |  ')]]);
  const ship = [modeName(q), q.scope, q.incoterm && `${q.incoterm} ${q.inco_place || ''}`.trim()].filter(Boolean).join(' · ');
  const L2 = boxLines([[ship, 'bold'], [`${q.commodity || ''}${q.hs ? ` (HS ${q.hs})` : ''}`], [q.dg ? `Dangerous goods: IMO class ${q.imo || '?'} ${q.un || ''}` : ''], [[eqSummary(rec), x.kg && `${x.kg.toLocaleString()} kg`, x.cbm && `${x.cbm} CBM`].filter(Boolean).join(' · ')], [q.dims]]);
  const bh = 30 + Math.max(L1.length, L2.length) * 12;
  [[M, 'PREPARED FOR', L1], [M + bw + 12, 'SHIPMENT', L2]].forEach(([bx, title, L]) => {
    doc.setDrawColor(...LINE); doc.setLineWidth(0.8); doc.roundedRect(bx, y, bw, bh, 4, 4);
    font('bold', 7.5, GREY); T(title, bx + 10, y + 15);
    L.forEach(([l, st], k) => { font(st || 'normal', 9, NAVY); T(l, bx + 10, y + 29 + k * 12); });
  });
  y += bh + 14;
  // --- routing grid
  const LL = LB(q), tr = isTruck(q);
  const MB0 = quoteBlocks(q), byCarrier = MB0.length > 1 || MB0.some(b => b.sailings.length);
  const kv = [[LL.receipt, q.receipt], [LL.pol, q.pol], [LL.pod, q.pod], [LL.delivery, q.delivery], ...(tr ? [['Distance', q.miles && `${q.miles} miles`], ['Extra stops', q.via]] : []),
    ...(byCarrier ? [] : [[LL.carrier, q.carrier], ...(tr ? [] : [['Routing', q.routing === 'Transshipment' && q.via ? 'T/S via ' + q.via : q.routing], ['Frequency', q.frequency]]), ['Transit time', q.transit && `${q.transit} days (est.)`],
    [tr ? 'Free loading time' : 'Free time origin', q.free_o && `${q.free_o} ${LL.fu}`], [tr ? 'Free unloading time' : 'Free time destination', q.free_d && `${q.free_d} ${LL.fu}`]]), [tr ? 'Pick-up date' : 'Cargo ready', fmtD(q.ready)], ['Rate type', q.rate_type]].filter(a => a[1]);
  // label / value cells, 4 to a row, in a light grey grid (routing details here, and each carrier option below)
  const fieldGrid = fields => {
    const cw = (W - 2 * M) / 4, P = 7;
    for (let k = 0; k < fields.length; k += 4) {
      const row = fields.slice(k, k + 4);
      font('bold', 7); const labs = row.map(([lab]) => doc.splitTextToSize(pdfTxt(String(lab).toUpperCase()), cw - 2 * P).slice(0, 2));
      font('normal', 9); const vals = row.map(([, val]) => doc.splitTextToSize(pdfTxt(val), cw - 2 * P).slice(0, 2));
      const lh = Math.max(1, ...labs.map(a => a.length)), vh = Math.max(1, ...vals.map(a => a.length)), vy = 23 + (lh - 1) * 8.5, rh = vy - 3 + vh * 10.5;
      ensure(rh);
      doc.setDrawColor(...GRID); doc.setLineWidth(0.6);
      for (let j = 0; j < 4; j++) doc.rect(M + j * cw, y, cw, rh);
      row.forEach((_, j) => { const x = M + j * cw + P;
        font('bold', 7, GREY); labs[j].forEach((ln, n) => T(ln, x, y + 11 + n * 8.5));
        font('normal', 9, NAVY); vals[j].forEach((ln, n) => T(ln, x, y + vy + n * 10.5)); });
      y += rh;
    }
  };
  fieldGrid(kv); y += 10;
  // --- carrier by carrier: option header, its charges, then its sailing schedule
  const BL = quoteBlocks(q), multi = BL.length > 1 || BL.some(b => b.sailings.length), PO = BL.filter(b => b.arr);
  const chgPDF = (arr, ttl) => { const tt = totalsOf(arr, rec), body = [];
    for (const sc of ['O', 'F', 'D']) {
      const rows = arr.filter(r => r.sec === sc && num(r.sell)); if (!rows.length) continue;
      body.push([{ content: pdfTxt(secN(sc, q)), colSpan: 5, styles: { fillColor: SOFT, fontStyle: 'bold', textColor: NAVY } }]);
      rows.forEach(r => { const a = lineAmt(r, rec); body.push([pdfTxt(r.desc || CCM[r.code]?.name || r.code), r.basis, String(a.qty), (r.cur !== qc ? r.cur + ' ' : '') + nfmt(num(r.sell)), nfmt(a.sell)]); });
      body.push([{ content: 'Subtotal', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } }, { content: nfmt(tt[sc].sell), styles: { fontStyle: 'bold' } }]);
    }
    doc.autoTable({ startY: y, margin: { left: M, right: M, bottom: 60 }, theme: 'plain',
      head: [['Charge', 'Basis', 'Qty', 'Rate', `Amount (${qc})`]], body,
      foot: [[{ content: pdfTxt(`TOTAL (${qc})${ttl ? ' — ' + ttl : ''}`), colSpan: 4, styles: { halign: 'right' } }, nfmt(tt.sell)]], showFoot: 'lastPage',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 5, bottom: 5, left: 6, right: 6 }, textColor: NAVY, lineColor: LINE, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold', fontSize: 8.5, lineWidth: 0 },
      footStyles: { fillColor: [230, 239, 248], textColor: NAVY, fontStyle: 'bold', fontSize: ttl ? 10 : 11, lineWidth: 0 },
      columnStyles: { 0: { cellWidth: 'auto' }, 1: { cellWidth: 92 }, 2: { cellWidth: 46, halign: 'right' }, 3: { cellWidth: 92, halign: 'right' }, 4: { cellWidth: 96, halign: 'right' } },
      didParseCell: d => { if (d.section === 'head' && d.column.index >= 2) d.cell.styles.halign = 'right'; if (d.section === 'foot' && d.column.index === 4) d.cell.styles.halign = 'right'; } });
    y = doc.lastAutoTable.finalY + 8; };
  const schedPDF = b => {
    ensure(50); font('bold', 8.5, GREY); T(`${q.mode === 'AIR' ? 'FLIGHT' : 'SAILING'} SCHEDULE — ${String(b.carrier || '').toUpperCase()}`, M, y + 6); y += 10;
    doc.autoTable({ startY: y, margin: { left: M, right: M, bottom: 60 }, theme: 'plain', head: [[q.mode === 'AIR' ? 'Flight' : 'Vessel / voyage', 'Cut-off', 'ETD', 'ETA', 'Transit']],
      body: b.sailings.map(sl => [pdfTxt([sl.vessel, sl.voyage].filter(Boolean).join(' / ') || '-'), fmtD(sl.cutoff) || '', fmtD(sl.etd) || '', fmtD(sl.eta) || '', sailDays(sl) != null ? sailDays(sl) + ' days' : '']),
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 4, bottom: 4, left: 6, right: 6 }, textColor: NAVY, lineColor: LINE, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: [230, 239, 248], textColor: NAVY, fontStyle: 'bold', fontSize: 8, lineWidth: 0 }, columnStyles: { 1: { cellWidth: 78 }, 2: { cellWidth: 78 }, 3: { cellWidth: 78 }, 4: { cellWidth: 60, halign: 'right' } },
      didParseCell: d => { if (d.section === 'head' && d.column.index === 4) d.cell.styles.halign = 'right'; } });
    y = doc.lastAutoTable.finalY + 8; };
  y += 4;
  if (!multi) chgPDF(q.charges, '');
  else BL.forEach(b => {
    const tt = b.arr ? totalsOf(b.arr, rec) : null, bf = blockFields(q, b);
    ensure(120);
    doc.setFillColor(...(b.main ? BLUE : NAVY)); doc.roundedRect(M, y, W - 2 * M, 22, 3, 3, 'F');
    font('bold', 10, [255, 255, 255]); T(blockTitle(b).toUpperCase(), M + 10, y + 14.5);
    T(tt && tt.sell ? `TOTAL ${qc} ${nfmt(tt.sell)}` : 'RATE ON REQUEST', W - M - 10, y + 14.5, { align: 'right' }); y += 22;
    y += 6; fieldGrid(bf); y += 8;
    if (tt && tt.sell) chgPDF(b.arr, `Option ${b.i + 1}: ${b.carrier || '-'}`);
    if (b.sailings.length) schedPDF(b);
    y += 8;
  });
  y += 4;
  const curs = [...new Set(PO.flatMap(o => optCharges(q, o.i)).filter(r => num(r.sell) && r.cur !== qc).map(r => r.cur))];
  if (curs.length) { font('italic', 7.5, GREY); T(`Converted to ${qc} at: ${curs.map(cu => `1 ${cu} = ${r2(fx(cu) / fx(qc) * 10000) / 10000} ${qc}`).join(', ')}`, M, y - 2); y += 14; }
  // --- notes
  const para = (title, text, size = 8.8) => {
    if (!String(text || '').trim()) return;
    const lines = doc.splitTextToSize(pdfTxt(text), W - 2 * M);
    ensure(24 + Math.min(lines.length, 3) * 11); font('bold', 9.5, NAVY); T(title, M, y); y += 13;
    font('normal', size, NAVY); lines.forEach(l => { ensure(11); T(l, M, y); y += 11; }); y += 8;
  };
  para('Notes', q.notes);
  const terms = (q.terms || []).filter(z => z.on && String(z.t).trim());
  if (terms.length) {
    ensure(40); font('bold', 9.5, NAVY); T('Terms & conditions', M, y); y += 13;
    terms.forEach((z, k) => { const ls = doc.splitTextToSize(pdfTxt(z.t), W - 2 * M - 16); ensure(ls.length * 10.5 + 2); font('normal', 8, [52, 64, 84]); T(`${k + 1}.`, M, y); ls.forEach(l => { T(l, M + 14, y); y += 10.5; }); y += 1.5; });
    y += 8;
  }
  ensure(80); font('normal', 9, NAVY);
  doc.splitTextToSize(pdfTxt(`To confirm, simply reply quoting ${qno(rec)} with your ${isTruck(q) ? "pick-up date and address" : "cargo ready date"}. Payment terms: ${c.terms || 'as agreed'}.`), W - 2 * M).forEach(l => { T(l, M, y); y += 12; });
  y += 34; doc.setDrawColor(152, 162, 179); doc.setLineWidth(0.6);
  doc.line(M, y, M + bw - 10, y); doc.line(M + bw + 22, y, W - M, y);
  font('normal', 8, GREY); T(`For ${co.name}${q.sales ? ' — ' + q.sales : ''}`, M, y + 11); T('Accepted by client (name, signature, date)', M + bw + 22, y + 11);
  // --- footer on every page
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p); doc.setDrawColor(...LINE); doc.setLineWidth(0.6); doc.line(M, H - 40, W - M, H - 40);
    font('normal', 7.5, GREY); T([co.name, addrLines(co.addr).join(', '), co.phone, co.email].filter(Boolean).join('  ·  '), M, H - 28);
    T(`${qno(rec)}  ·  Page ${p} of ${n}`, W - M, H - 28, { align: 'right' });
  }
  return doc;
}
function pdfBlob(rec = R) { return buildPDF(rec).output('blob'); }
function blobToB64(blob) { return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); }); }
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function openPDF() { try { const u = URL.createObjectURL(pdfBlob()); const w = window.open(u, '_blank'); if (!w) downloadBlob(pdfBlob(), pdfName()); } catch (e) { toast('PDF error: ' + e.message, 'err'); } }

/* ======================= email with PDF attachment ======================= */
const emails = s => String(s || '').split(/[,;\s]+/).map(z => z.trim()).filter(Boolean);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let SMTP_OK = null;
async function smtpReady() { if (!apiOn()) return false; try { const h = await api('GET', '/health'); SMTP_OK = !!h.smtp; } catch (e) { SMTP_OK = false; } return SMTP_OK; }
function emlFile(to, cc, subject, text, pdfB64, fname) {
  const b64 = str => btoa(unescape(encodeURIComponent(str)));
  const wrap = s => s.replace(/.{1,76}/g, '$&\r\n');
  const B = 'MGL_' + Math.random().toString(36).slice(2);
  const ascii = /^[\x20-\x7e]+$/.test(fname) ? fname.replace(/"/g, '') : null;
  const nameP = ascii ? `name="${ascii}"` : `name="=?UTF-8?B?${b64(fname)}?="`, fileP = ascii ? `filename="${ascii}"` : `filename*=UTF-8''${encodeURIComponent(fname)}`;
  return [`To: ${to.join(', ')}`, cc.length ? `Cc: ${cc.join(', ')}` : null, `Subject: =?UTF-8?B?${b64(subject)}?=`, 'X-Unsent: 1', 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`, '',
    `--${B}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(text)),
    `--${B}`, `Content-Type: application/pdf; ${nameP}`, `Content-Disposition: attachment; ${fileP}`, 'Content-Transfer-Encoding: base64', '', wrap(pdfB64), `--${B}--`, ''].filter(l => l !== null).join('\r\n');
}
async function emailDialog() {
  if (validateQuote().length) return;
  const q = R.quote, c = R.client, fname = pdfName();
  let size = '';
  try { size = Math.max(1, Math.round(pdfBlob().size / 1024)) + ' KB'; } catch (e) { toast('PDF error: ' + e.message, 'err'); return; }
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob(['x'], { type: 'application/pdf' })], 'x.pdf', { type: 'application/pdf' })] }));
  const body = `${plainQuote(true)}\n\nPlease find our quotation ${qno()} attached as PDF.`;
  modal(`✉ Email quotation ${qno()}`, `
<div class="g g2"><label class="f"><span>To<b>*</b></span><input class="tin" id="em-to" value="${esc(c.email || '')}" placeholder="client@company.com"></label>
<label class="f"><span>Cc</span><input class="tin" id="em-cc" value="${esc(S.emailCc || '')}" placeholder="sales@…, ops@… (comma separated)"></label>
<label class="f full"><span>Subject</span><input class="tin" id="em-s" value="${esc(subj())}"></label>
<label class="f full"><span>Message</span><textarea class="tin" id="em-b" rows="9">${esc(body)}</textarea></label></div>
<div class="att"><span class="pdfic">PDF</span><div style="flex:1;min-width:0"><b>${esc(fname)}</b><small>${size} · attached automatically</small></div><button class="btn btn-s" data-act="pdf-view">Preview</button><button class="btn btn-s" data-act="pdf-dl">Download</button></div>
<label class="chk" style="min-height:0;margin:10px 0 4px"><input type="checkbox" id="em-mark" checked><span>Mark quotation as <b>Sent</b> when I send it</span></label>
<div class="subhead">How do you want to send it?</div>
<div class="sendopts">
 <button class="sendopt" data-act="em-server" id="opt-server" ${apiOn() ? '' : 'disabled'}><b>⚡ Send now from MGL server</b><small id="opt-server-s">${apiOn() ? 'Checking email server…' : 'Needs PostgreSQL server mode with SMTP set up'}</small></button>
 <button class="sendopt" data-act="em-eml"><b>📨 Open in Outlook with PDF attached</b><small>Downloads a ready draft (.eml). Open it — Outlook / Apple Mail shows it with the PDF attached. Press Send.</small></button>
 ${canShare ? `<button class="sendopt" data-act="em-share"><b>📤 Share…</b><small>Phone / Windows share sheet: Outlook, Gmail app, WhatsApp, Teams.</small></button>` : ''}
 <button class="sendopt" data-act="em-web"><b>🌐 Gmail / web mail</b><small>Downloads the PDF and opens a pre-filled email. Drag the PDF in from Downloads.</small></button>
</div>`, '');
  if (apiOn()) { const ok = await smtpReady(); const el = $('#opt-server'); if (!el) return; el.disabled = !ok; $('#opt-server-s').textContent = ok ? 'Sends immediately with the PDF attached. A copy is logged on the job.' : 'Email server (SMTP) not set up on the API yet — see README'; }
}
function emailForm() {
  const to = emails($('#em-to').value), cc = emails($('#em-cc').value);
  const bad = [...to, ...cc].filter(e => !EMAIL_RE.test(e));
  if (!to.length) { toast('Enter the client email', 'err'); $('#em-to').focus(); return null; }
  if (bad.length) { toast('Check email address: ' + bad[0], 'err'); return null; }
  return { to, cc, subject: $('#em-s').value.trim() || subj(), text: $('#em-b').value, mark: $('#em-mark').checked };
}
function markSent(f, method) {
  const q = R.quote;
  q.sent_log = [...(q.sent_log || []), { at: new Date().toISOString(), to: f.to.join(', '), cc: f.cc.join(', '), method, file: pdfName() }];
  if (f.mark) { if (['Draft', 'On hold', 'Expired'].includes(q.status) || !q.status) q.status = 'Sent'; q.sent_at = new Date().toISOString(); }
  save(true); renderAll();
}
async function sendVia(method) {
  const f = emailForm(); if (!f) return;
  const fname = pdfName(); let blob;
  try { blob = pdfBlob(); } catch (e) { toast('PDF error: ' + e.message, 'err'); return; }
  if (method === 'server') {
    toast('Sending…');
    try { const r = await api('POST', '/email', { mglRef: R.ref, quoteNo: qno(), to: f.to, cc: f.cc, subject: f.subject, text: f.text, replyTo: S.company.email || undefined, filename: fname, pdfBase64: await blobToB64(blob) });
      markSent(f, 'server'); closeModal(); toast(`Sent to ${f.to.join(', ')} with ${fname}`, 'ok'); }
    catch (e) { toast('Not sent: ' + e.message, 'err'); }
    return;
  }
  if (method === 'eml') { downloadBlob(new Blob([emlFile(f.to, f.cc, f.subject, f.text, await blobToB64(blob), fname)], { type: 'message/rfc822' }), qno() + '.eml'); markSent(f, 'outlook-draft'); closeModal(); toast('Draft downloaded — open it to send from Outlook / Apple Mail', 'ok'); return; }
  if (method === 'share') {
    try { await navigator.share({ files: [new File([blob], fname, { type: 'application/pdf' })], title: f.subject, text: f.text }); markSent(f, 'share'); closeModal(); toast('Shared', 'ok'); }
    catch (e) { if (e.name !== 'AbortError') toast('Share failed: ' + e.message, 'err'); }
    return;
  }
  if (method === 'web') {
    downloadBlob(blob, fname);
    const mt = `mailto:${f.to.map(encodeURIComponent).join(',').replace(/%40/g, '@')}?${f.cc.length ? 'cc=' + encodeURIComponent(f.cc.join(',')) + '&' : ''}subject=${encodeURIComponent(f.subject)}&body=${encodeURIComponent(f.text)}`;
    setTimeout(() => { location.href = mt; }, 400); markSent(f, 'webmail'); closeModal(); toast(`PDF downloaded — attach "${fname}" to the email`, 'ok');
  }
}

/* ======================= modal & toast ======================= */
function modal(title, body, foot = '') { $('#m-t').textContent = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot + '<button class="btn" data-act="close">Close</button>'; $('#modal').classList.add('open'); }
const closeModal = () => $('#modal').classList.remove('open');
function toast(msg, type = '') { const t = $('#toast'); t.textContent = msg; t.className = 'show ' + type; clearTimeout(t._h); t._h = setTimeout(() => t.className = '', 3400); }
function copy(text) { (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast('Copied', 'ok')).catch(() => { const a = document.createElement('textarea'); a.value = text; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); toast('Copied', 'ok'); } catch (e) { toast('Copy failed', 'err'); } a.remove(); }); }
function download(name, text, type = 'text/plain') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); }

/* ======================= charges helpers ======================= */
function newLine(code, basisOverride) {
  const c = CCM[code] || { sec: 'O', name: '', basis: 'Lump sum' };
  return { sec: c.sec, code, desc: c.name, basis: basisOverride || c.basis, qty: '', cur: R.quote.currency || 'USD', buy: '', sell: '' };
}
function applyTemplate() {
  const q = R.quote, tr = isTruck(q), imp = isImp(q), doorO = /^Door/i.test(q.scope || ''), doorD = /to Door/i.test(q.scope || '');
  const C = chgArr(), have = new Set(C.map(r => r.code)); let added = 0;
  tplFor(q).forEach(it => {
    const [code, b] = Array.isArray(it) ? it : [it];
    if (!tr) { if ((code === 'PUP' || code === 'PERM') && !doorO) return; if (['DEL', 'CHAS'].includes(code) && !doorD) return; if (code === 'CCI' && !doorD && !imp) return; }
    if (have.has(code)) return;
    C.push(newLine(code, b)); added++;
  });
  if (tr && q.dg && !have.has('HAZT')) { C.push(newLine('HAZT')); added++; }
  if (q.ins && !have.has('INS')) { const l = newLine('INS'); l.desc = 'Cargo insurance (all-risk, % of CIF value)'; C.push(l); added++; }
  C.sort((a, b) => 'OFD'.indexOf(a.sec) - 'OFD'.indexOf(b.sec));
  renderCharges(); renderSummary(); renderStages(); save();
  return added;
}
function rateMemory() {
  const q = R.quote, norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const others = Object.values(FILES).filter(f => f.ref !== R.ref && f.quote.mode === q.mode && dirOf(f.quote) === dirOf(q) && f.quote.charges?.some(c => num(c.sell)));
  const score = f => (norm(f.quote.pol) === norm(q.pol) && q.pol ? 2 : 0) + (norm(f.quote.pod) === norm(q.pod) && q.pod ? 2 : 0) + (f.quote.status === 'Accepted' ? 1 : 0);
  const best = others.map(f => [score(f), f]).filter(([s]) => s >= 2).sort((a, b) => b[0] - a[0] || b[1].updated.localeCompare(a[1].updated))[0];
  if (!best) return null;
  const src = best[1]; let filled = 0;
  const C = chgArr(); if (!C.length) applyTemplate();
  src.quote.charges.forEach(sc => {
    let tgt = C.find(r => r.code === sc.code && r.code !== 'OTH' && !num(r.sell) && !num(r.buy));
    if (!tgt && !C.some(r => r.code === sc.code)) { tgt = newLine(sc.code, sc.basis); tgt.desc = sc.desc; C.push(tgt); }
    if (tgt) { tgt.buy = sc.buy; tgt.sell = sc.sell; tgt.cur = sc.cur; tgt.basis = sc.basis; filled++; }
  });
  C.sort((a, b) => 'OFD'.indexOf(a.sec) - 'OFD'.indexOf(b.sec));
  renderCharges(); renderSummary(); save();
  return { src, filled, exact: best[0] >= 4 };
}

/* ======================= AI assistant ======================= */
const aiOn = () => !!aiEndpoint();
async function aiCall(task, payload) {
  const r = await fetch(aiEndpoint(), { method: 'POST', headers: hdrs(S.ai.key), body: JSON.stringify({ task, app: 'MGL Freight Quotation', payload }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'AI endpoint returned ' + r.status); return j;
}
function aiOut(html) { $('#ai-out').innerHTML = html; }
function parseInquiry(txt) {
  const F = {}, t = ' ' + txt.replace(/\r/g, '') + ' ', lo = t.toLowerCase();
  const em = t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); if (em) F['client.email'] = em[0];
  const eqre = /(\d+)\s*[x×*]\s*(20|40|45)\s*'?\s*(?:ft|foot|')?\s*(gp|dv|dc|dry|st|hc|hq|high\s*cube|rf|reefer|rh|ot|open\s*top|fr|flat\s*rack|pl|platform)?/gi;
  const eqs = []; let m;
  while ((m = eqre.exec(t))) { const sz = m[2], k = (m[3] || '').toLowerCase().replace(/\s/g, '');
    let type = sz === '20' ? "20' Dry (20GP)" : sz === '45' ? "45' High Cube (45HC)" : "40' Dry (40GP)";
    if (/hc|hq|highcube/.test(k)) type = sz === '45' ? "45' High Cube (45HC)" : "40' High Cube (40HC)";
    if (/rf|reefer|rh/.test(k)) type = sz === '20' ? "20' Reefer (20RF)" : "40' Reefer HC (40RH)";
    if (/ot|opentop/.test(k)) type = sz === '20' ? "20' Open Top (20OT)" : "40' Open Top (40OT)";
    if (/fr|flatrack/.test(k)) type = sz === '20' ? "20' Flat Rack (20FR)" : "40' Flat Rack (40FR)";
    if (/pl|platform/.test(k)) type = "40' Platform (40PL)";
    eqs.push({ qty: +m[1], type }); }
  let mode = null;
  const truckSig = /\b(ftl|ltl|truck ?load|dry van|53 ?(?:'|ft|foot)|flatbed|step ?deck|box truck|hot ?shot|drayage|dray|lowboy|rgn)\b/.test(lo), oceanSig = /\b(ocean|vessel|sailing|port of loading|pol|pod|cbm|teu)\b/.test(lo);
  if (truckSig && !oceanSig && !/\b(air ?freight|by air|awb)\b/.test(lo)) { mode = 'TRUCK';
    const te = [["53' Reefer", /reefer|temperature/], ["48' Flatbed", /flatbed/], ['Step deck', /step ?deck/], ['RGN / lowboy', /lowboy|rgn/], ["Box truck (26')", /box truck/], ["Hot shot (40' gooseneck)", /hot ?shot/], ["40' Container on chassis", /drayage|dray|container/], ["53' Dry van", /./]].find(([, re]) => re.test(lo));
    const nt = lo.match(/(\d+)\s*(?:x\s*)?(?:trucks?|loads?|vans?|trailers?)\b/); F['quote.equipment'] = [{ qty: nt ? +nt[1] : 1, type: te[0] }];
    F['quote.scope'] = /\bltl\b/.test(lo) ? 'LTL' : /dray/.test(lo) ? 'Drayage' : /flatbed|step ?deck|lowboy|rgn|heavy/.test(lo) ? 'Flatbed' : /hot ?shot|expedit/.test(lo) ? 'Expedited' : 'FTL';
    const mi = t.match(/([\d][\d,]*)\s*(?:miles|mi)\b/i); if (mi) F['quote.miles'] = String(num(mi[1])); }
  else if (/\b(air ?freight|by air|airport|awb|air shipment)\b/.test(lo)) mode = 'AIR';
  else if (/\b(ro-?ro|vehicles?|cars?|suv|vin|excavator|tractor)\b/.test(lo) && !eqs.length) mode = 'RORO';
  else if (/\b(break ?bulk|project cargo|heavy lift|vessel charter)\b/.test(lo)) mode = 'BB';
  else if (eqs.some(e => /OT|FR|PL/.test(e.type)) || /\b(oog|out of gauge|over ?height|over ?width|flat ?rack|open ?top)\b/.test(lo)) mode = 'OOG';
  else if (eqs.length) mode = 'FCL';
  else if (/\b(lcl|consol|less than container)\b/.test(lo) || /\bcbm\b/.test(lo)) mode = 'LCL';
  if (mode) F['quote.mode'] = mode;
  if (mode !== 'TRUCK' && /\b(import|imports|importing|inbound|arriving|into the us|into usa|to the us)\b/.test(lo)) F['quote.dir'] = 'Import';
  if (eqs.length && mode !== 'TRUCK') F['quote.equipment'] = eqs;
  const place = "([A-Za-z][A-Za-z .,'()/-]{1,40}?)";
  const ft = t.match(new RegExp(`\\bfrom\\s+${place}\\s+(?:to|-+>|→)\\s+${place}(?=\\s*(?:[\\n.;!?]|,\\s|\\bby\\b|\\bvia\\b|\\bon\\b|\\bfor\\b|\\bwith\\b|\\bready\\b|$))`, 'i'));
  if (ft) { F['quote.pol'] = ft[1].trim().replace(/,$/, ''); F['quote.pod'] = ft[2].trim().replace(/,$/, ''); }
  const pol = t.match(/\b(?:pol|port of loading|origin|aod|airport of departure)\s*[:\-]\s*([^\n,;]+)/i); if (pol) F['quote.pol'] = pol[1].trim();
  const pod = t.match(/\b(?:pod|port of discharge|destination|aoa|airport of destination)\s*[:\-]\s*([^\n,;]+)/i); if (pod) F['quote.pod'] = pod[1].trim();
  const w = t.match(/([\d][\d,.]*)\s*(kgs?|kilos?|kilograms?|mts?|tons?|tonnes?|lbs?|pounds)\b/i);
  if (w) { let v = num(w[1]); const u = w[2].toLowerCase(); if (/^(mt|ton|tonne)/.test(u)) v *= 1000; if (/^(lb|pound)/.test(u)) v *= 0.4536; F['quote.gross'] = String(Math.round(v)); }
  const v = t.match(/([\d][\d,.]*)\s*(cbm|m3|m³|cubic met)/i); if (v) F['quote.vol'] = String(num(v[1]));
  const p = t.match(/(\d+)\s*(pcs|pieces|pallets|plts|cartons|ctns|crates|packages|pkgs|units)\b/i); if (p) F['quote.pcs'] = p[1];
  const inc = t.match(/\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/); if (inc) F['quote.incoterm'] = inc[1];
  const com = t.match(/\b(?:commodity|cargo|goods|product)\s*[:\-]\s*([^\n.;]+)/i); if (com) F['quote.commodity'] = com[1].trim();
  const hs = t.match(/\b(?:hs|hts|hs code)\s*[:#]?\s*(\d{4}(?:\.?\d{2}){0,3})/i); if (hs) F['quote.hs'] = hs[1];
  if (/\b(dg|dangerous goods|hazardous|haz|imo class|un\s?\d{4})\b/i.test(t)) { F['quote.dg'] = true; const un = t.match(/\bUN\s?(\d{4})/i); if (un) F['quote.un'] = 'UN' + un[1]; const im = t.match(/\b(?:imo|class)\s*(\d(?:\.\d)?)/i); if (im) F['quote.imo'] = im[1]; }
  const rd = t.match(/\bready\s*(?:on|by|from|date)?\s*[:\-]?\s*(\d{1,2}[\/\-. ][A-Za-z0-9]{1,9}[\/\-. ]\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2}(?:,? \d{4})?|\d{4}-\d{2}-\d{2})/i);
  if (rd) { if (/^\d{4}-\d{2}-\d{2}$/.test(rd[1])) F['quote.ready'] = rd[1]; else { const d = new Date(rd[1]); if (!isNaN(d)) { if (!/\d{4}/.test(rd[1])) d.setFullYear(new Date().getFullYear()); F['quote.ready'] = iso(d); } } }
  const sig = t.match(/(?:[Rr]egards|[Tt]hanks|[Tt]hank you|[Bb]est|[Cc]heers)[,!.]?[ \t]*\n+[ \t]*([A-Z][a-zA-Z.'-]+(?:[ \t][A-Z][a-zA-Z.'-]+){0,2})[ \t]*(?:\n+[ \t]*([^\n]{2,60}))?/);
  if (sig) { F['client.contact'] = sig[1].trim(); if (sig[2] && !/@|\+?\d{6,}/.test(sig[2])) F['client.company'] = sig[2].trim(); }
  if (/\b(door to door|door-to-door)\b/i.test(t)) F['quote.scope'] = 'Door to Door';
  else if (/\b(pick ?up|collect(?:ion)? from)\b/i.test(t)) F['quote.scope'] = 'Door to Port';
  return F;
}
const LBL = { 'quote.dir': 'Direction', 'quote.miles': 'Distance (miles)', 'client.email': 'Client email', 'client.contact': 'Contact', 'client.company': 'Company', 'quote.mode': 'Mode', 'quote.equipment': 'Equipment', 'quote.pol': 'Origin port', 'quote.pod': 'Destination port', 'quote.gross': 'Gross weight (kg)', 'quote.vol': 'Volume (CBM)', 'quote.pcs': 'Pieces', 'quote.incoterm': 'Incoterm', 'quote.commodity': 'Commodity', 'quote.hs': 'HS code', 'quote.dg': 'Dangerous goods', 'quote.un': 'UN number', 'quote.imo': 'IMO class', 'quote.ready': 'Cargo ready', 'quote.scope': 'Service scope' };
function showExtract(F, src) {
  const keys = Object.keys(F);
  if (!keys.length) return $('#ai-ext').innerHTML = '<div class="empty">Nothing recognised. Try including ports, equipment (e.g. 2x40HC), weight and commodity.</div>';
  $('#ai-ext').innerHTML = `<div class="subhead">Found ${keys.length} field(s) · ${src}</div>` + keys.map(k => { const v = F[k]; const s = k === 'quote.equipment' ? v.map(e => `${e.qty} x ${e.type}`).join(', ') : k === 'quote.mode' ? MODES[v]?.name : v === true ? 'Yes' : v; return `<label class="ext"><input type="checkbox" checked data-k="${k}"><span>${LBL[k] || k}</span><b>${esc(s)}</b></label>`; }).join('');
  $('#ai-ext')._F = F; $('#m-f').querySelector('[data-act=ai-apply]').disabled = false;
}
function applyExtract() {
  const F = $('#ai-ext')._F || {}; let n = 0;
  $$('#ai-ext input:checked').forEach(c => { const k = c.dataset.k; let v = F[k];
    if (k === 'quote.mode') { if (MODES[v]) { setMode(v, true); n++; } return; }
    if (k === 'quote.scope') { const sc = MODES[R.quote.mode].scopes.find(s => s.toLowerCase().startsWith(String(v).toLowerCase().split(' ')[0]) && s.toLowerCase().includes(String(v).toLowerCase().split(' ').pop())); if (sc) { R.quote.scope = sc; n++; } return; }
    setP(R, k, v); n++; });
  if (F['quote.mode'] && F['quote.equipment']) R.quote.equipment = F['quote.equipment'];
  closeModal(); renderAll(); save(); show('quote');
  toast(`Applied ${n} field(s) from the inquiry — please review`, 'ok');
  aiOut(`<div class="iss i"><b>✓</b><div>Applied ${n} field(s) from the inquiry. Next: <a data-act="ai-charges">suggest charges</a>.</div></div>`);
}
function healthCheck() {
  const q = R.quote, c = R.client, t = totals(), x = metrics(), I = [], add = (lv, msg, fix) => I.push({ lv, msg, fix });
  const has = code => q.charges.some(r => r.code === code && (num(r.sell) || num(r.buy)));
  [['client.company', 'Client company is missing'], ['client.email', 'Client email is missing'], ['quote.pol', isTruck(q) ? 'Pick-up location is missing' : 'Origin port / airport is missing'], ['quote.pod', isTruck(q) ? 'Delivery location is missing' : 'Destination port / airport is missing'], ['quote.commodity', 'Commodity is missing'], ['quote.valid', 'Validity date is missing']].forEach(([p, m]) => { if (!String(getP(R, p) || '').trim()) add('e', m, p); });
  if (!q.charges.length) add('e', 'No charges yet — load standard charges for this mode', '#c-carriers');
  else if (!t.sell) add('e', 'All sell rates are zero', '#c-carriers');
  const lossy = q.charges.filter(r => num(r.sell) && num(r.buy) > num(r.sell)).map(r => r.code); if (lossy.length) add('e', `Selling below cost on: ${lossy.join(', ')}`, '#c-carriers');
  const nobuy = q.charges.filter(r => num(r.sell) && !num(r.buy)).map(r => r.code); if (nobuy.length) add('w', `No buy rate on ${nobuy.join(', ')} — margin may be overstated`, '#c-carriers');
  const unpriced = q.charges.filter(r => !num(r.sell) && num(r.buy)).map(r => r.code); if (unpriced.length) add('e', `Cost with no sell rate (you would absorb it): ${unpriced.join(', ')}`, '#c-carriers');
  if (t.sell && t.margin < 0) add('e', `Negative margin (${t.margin}%)`, '#c-carriers'); else if (t.sell && t.margin < num(S.marginTarget)) add('w', `Margin ${t.margin}% is below the ${S.marginTarget}% target`, '#c-carriers');
  const dl = daysTo(q.valid); if (dl != null && dl < 0) add('e', 'Validity date has passed — revise before sending', 'quote.valid'); else if (dl != null && dl > 31 && q.rate_type === 'Spot') add('w', 'Spot rate valid for over 31 days — carriers rarely hold spot rates that long', 'quote.valid');
  if (['FCL', 'OOG'].includes(q.mode) && !x.cont) add('e', 'No containers entered', '#c-cargo');
  if (q.mode === 'AIR' && !(x.kg && x.cbm)) add('w', 'Enter both weight and volume — air is charged on chargeable weight', 'quote.vol');
  if (q.mode === 'AIR') { const k = pkCalc(q); k.rows.forEach((r, i) => { if (r.any && !r.ok) add('w', `Pieces & dimensions line ${i + 1} is incomplete — enter pieces, length, width and height`, '#c-cargo'); });
    if (k.someWt && k.kg == null) add('w', 'Weight per piece is on some lines only — add it to every line, or the gross weight stays as typed', '#c-cargo'); }
  if (['LCL', 'BB'].includes(q.mode) && !(x.kg || x.cbm)) add('w', 'Enter weight and volume — W/M charges depend on them', 'quote.gross');
  if (q.mode === 'OOG' && !q.dims) add('w', 'OOG needs cargo dimensions — carriers will not confirm without them', 'quote.dims');
  if (q.dg && !(q.imo && q.un)) add('e', 'DG ticked but IMO class / UN number missing', 'quote.imo');
  if (!q.dg && /lithium|batter|paint|perfume|aerosol|chemical|resin|adhesive|fuel|solvent|gas cylinder/i.test(q.commodity || '')) add('w', `"${q.commodity}" may be dangerous goods — confirm with the shipper (MSDS)`, 'quote.dg');
  const US = /\b(us|usa|united states|miami|everglades|houston|savannah|new york|newark|charleston|jacksonville|baltimore|norfolk|los angeles|long beach|oakland|seattle|tacoma|new orleans|mobile|tampa|jfk|mia|lax|ord|atl|iah|dfw)\b|\(US[A-Z0-9]{3}\)/i;
  const tr = isTruck(q), imp = isImp(q), hasC = c => q.charges.some(r => r.code === c);
  const usExport = !tr && !imp && US.test(q.pol || ''), usImport = imp && US.test(q.pod || '');
  if (!tr && imp && US.test(q.pol || '') && !US.test(q.pod || '')) add('w', 'Marked as Import but the origin looks like a US port — should this be Export?', 'quote.pol');
  if (!tr && !imp && US.test(q.pod || '') && q.pod && !US.test(q.pol || '')) add('w', 'Destination looks like a US port — should this quote be marked Import?', 'quote.pod');
  if (imp && q.mode !== 'AIR' && !hasC('ISF')) add('w', 'Ocean import into the USA: ISF 10+2 must be filed 24 hours before loading at origin — no ISF line', '#c-carriers');
  if (imp && !hasC('CCI')) add('w', 'Import: customs clearance not quoted — confirm the consignee uses their own customs broker', '#c-carriers');
  if (imp && hasC('CCI') && !hasC('CBOND')) add('w', 'Import entry needs a customs bond — quote a single-entry bond or confirm the importer has a continuous bond', '#c-carriers');
  if (imp && /lithium|food|cosmetic|medical|drug|supplement|seed|plant|meat|fish|wood|pallet/i.test(q.commodity || '') && !hasC('PGA')) add('w', `"${q.commodity}" may need FDA / USDA (PGA) filing on import`, '#c-carriers');
  if (imp && q.incoterm && /^(CPT|CIP|CFR|CIF|DAP|DPU|DDP)$/.test(q.incoterm) && q.charges.some(r => r.sec === 'O' && num(r.sell))) add('w', `${q.incoterm}: origin charges are usually paid by the overseas seller — check before billing the importer`, '#c-carriers');
  if (imp && q.incoterm === 'DDP') add('w', 'DDP import: the seller pays US duties — make sure the importer of record is agreed', 'quote.incoterm');
  if (tr) {
    if (!x.trucks) add('e', 'No truck / trailer entered', '#c-cargo');
    if (!x.miles) add('w', 'Distance (miles) not entered — per-mile rates and transit depend on it', 'quote.miles');
    if (truckKind(q.scope) === 'LTL' && !x.kg) add('w', 'LTL is priced on weight and freight class — enter the gross weight', 'quote.gross');
    if (truckKind(q.scope) === 'DRAY' && !(q.equipment || []).some(e => /Container/.test(e.type))) add('w', 'Drayage service but no container-on-chassis equipment selected', '#c-cargo');
    if (x.kg > 20400 && !/Flatbed|Step|RGN|Hot/i.test((q.equipment || []).map(e => e.type).join())) add('w', `${Math.round(x.kg * 2.20462).toLocaleString()} lb is above the usual 45,000 lb legal payload for a dry van — check overweight permits`, 'quote.gross');
    if (q.dg && !hasC('HAZT')) add('w', 'Hazmat load: no hazmat surcharge line, and the trucker needs a hazmat endorsement', '#c-carriers');
    if (!hasC('LH')) add('w', 'No line haul (LH) charge on a trucking quote', '#c-carriers');
  }
  if (!tr && Array.isArray(q.options)) {
    const td = today(), air = q.mode === 'AIR';
    q.options.forEach((o, i) => {
      const nm = `Option ${i + 1}${o.carrier ? ' (' + o.carrier + ')' : ''}`;
      if (i > 0 && !o.carrier && (o.sailings || []).some(sailFilled)) add('w', `${nm}: alternative ${air ? 'airline' : 'carrier'} name is missing`, '#c-carriers');
      if (i > 0 && (o.carrier || (o.sailings || []).some(sailFilled))) {
        if (!Array.isArray(o.charges)) add('w', `${nm}: no charges yet — price it in its card under Carriers, rates & sailing schedule`, '#c-carriers');
        else { const tt = totalsOf(o.charges), sig = a => JSON.stringify((a || []).map(r => [r.code, num(r.buy), num(r.sell), String(r.qty ?? ''), r.cur]));
          if (!tt.sell) add('w', `${nm}: charges not priced yet`, '#c-carriers');
          else {
            if (tt.profit < 0) add('e', `${nm}: negative margin (${tt.margin}%)`, '#c-carriers'); else if (tt.margin < num(S.marginTarget)) add('w', `${nm}: margin ${tt.margin}% is below the ${S.marginTarget}% target`, '#c-carriers');
            const lossy = o.charges.filter(r => num(r.sell) && num(r.buy) > num(r.sell)).map(r => r.code); if (lossy.length) add('e', `${nm}: selling below cost on ${lossy.join(', ')}`, '#c-carriers');
            const unp = o.charges.filter(r => !num(r.sell) && num(r.buy)).map(r => r.code); if (unp.length) add('e', `${nm}: cost with no sell rate on ${unp.join(', ')}`, '#c-carriers');
            if (sig(o.charges) === sig(q.charges)) add('w', `${nm}: charges are identical to option 1 — update this carrier's rates`, '#c-carriers');
          } } }
      (o.sailings || []).filter(sailFilled).forEach((sl, k) => {
        const w = `${nm} ${air ? 'flight' : 'sailing'} ${k + 1}`;
        if (sl.etd && sl.etd < td) add('w', `${w}: ETD ${fmtD(sl.etd)} is in the past`, '#c-carriers');
        if (sl.etd && sl.eta && sl.eta <= sl.etd) add('e', `${w}: ETA is not after ETD`, '#c-carriers');
        if (sl.cutoff && sl.etd && sl.cutoff > sl.etd) add('w', `${w}: cut-off is after the ETD`, '#c-carriers');
        if (q.ready && sl.etd && sl.etd < q.ready) add('w', `${w}: departs before the cargo ready date (${fmtD(q.ready)})`, '#c-carriers');
        if (q.valid && sl.etd && sl.etd > q.valid) add('w', `${w}: departs after the quote expires (${fmtD(q.valid)})`, '#c-carriers');
      });
    });
  }
  if (usExport && !has('AES') && !q.charges.some(r => r.code === 'AES')) add('w', 'US export: AES/EEI filing is usually required (value over $2,500 per Schedule B, or licensable) — no AES line', '#c-carriers');
  if (q.mode === 'RORO' && usExport && !q.charges.some(r => r.code === 'TITLE')) add('w', 'US RoRo export: CBP title validation (72 hrs before loading) — no TITLE line', '#c-carriers');
  if (!tr && /^Door/i.test(q.scope || '') && !q.charges.some(r => r.code === 'PUP')) add('w', 'Door pick-up in scope but no pick-up trucking line', '#c-carriers');
  if (!tr && /to Door/i.test(q.scope || '') && !q.charges.some(r => r.code === 'DEL')) add('w', 'Door delivery in scope but no delivery line', '#c-carriers');
  if (q.ins && !q.charges.some(r => r.code === 'INS')) add('w', 'Insurance ticked but no insurance line', '#c-carriers');
  if (!['AIR', 'TRUCK'].includes(q.mode) && !q.transit) add('w', 'Transit time not stated — clients compare on it', 'quote.transit');
  if (['FCL', 'OOG', 'RORO'].includes(q.mode) && !q.free_d) add('w', 'Destination free time not stated — common source of disputes', 'quote.free_d');
  if (!imp && !tr && q.incoterm && /^(EXW|FCA|FAS|FOB)$/.test(q.incoterm) && q.charges.some(r => r.sec === 'D' && num(r.sell)) && !/to Door/i.test(q.scope)) add('w', `${q.incoterm}: destination charges are usually for the buyer — check who you are quoting`, '#c-carriers');
  const fit = new Set(tplFor(q).map(x => Array.isArray(x) ? x[0] : x).concat(tr ? [...TRUCK_OK] : ['OTH', 'INS', 'CCX', 'CCI', 'PUP', 'DEL', 'PERM', 'PSS', 'WRS', 'LSS'], imp ? ['PGA', 'CEXAM', 'DUTY', 'YARD', 'PIER', 'DETD', 'CHAS', 'PREP'] : []));
  if (!tr && !imp) ['AES', 'DOC', 'CCX', 'TITLE'].forEach(c => fit.add(c));
  const odd = [...new Set(q.charges.filter(r => !fit.has(r.code)).map(r => r.code))]; if (odd.length) add('w', `${odd.join(', ')} not usual for ${modeName(q)} — mode or direction changed after pricing?`, '#c-carriers');
  if (imp && q.charges.some(r => ['AES', 'CCX', 'TITLE', 'DOC'].includes(r.code))) add('w', 'Export-only charges (AES / export clearance / export docs) on an import quote', '#c-carriers');
  const curs = [...new Set(q.charges.map(r => r.cur))].filter(cu => !num(S.fx[cu])); if (curs.length) add('e', `No exchange rate for ${curs.join(', ')}`, 'settings');
  if (!q.sales) add('w', 'Sales person not set (used for reports and signature)', 'quote.sales');
  if (!I.length) add('i', 'All checks passed — ready to send.');
  return I;
}
function renderIssues(I) {
  const icon = { e: '!', w: '!', i: '✓' };
  aiOut(`<div class="subhead" style="margin:0">Quote check · ${I.filter(i => i.lv === 'e').length} error(s), ${I.filter(i => i.lv === 'w').length} warning(s)</div>` +
    I.map(i => `<div class="iss ${i.lv}"><b>${icon[i.lv]}</b><div style="flex:1">${esc(i.msg)}</div>${i.fix ? `<a data-fix="${esc(i.fix)}">Fix</a>` : ''}</div>`).join(''));
}
function fixGo(target) {
  if (target === 'settings') return show('settings');
  show('quote');
  const el = target.startsWith('#') ? $(target) : $(`[data-b="${target}"]`);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (el.focus && !target.startsWith('#')) setTimeout(() => el.focus(), 300); }
}

/* ======================= QuickBooks ======================= */
function qbItem(code) { const v = (S.qb.map?.[code] || '').trim() || S.qb.defItem || 'Freight Services'; return /^\d+$/.test(v) ? { value: v } : { name: v }; }
function qbEstimate() {
  const q = R.quote, c = R.client, qc = q.currency;
  return { CustomerRef: c.qb_id ? { value: String(c.qb_id), name: c.company } : { name: c.company }, DocNumber: qno().slice(0, 21), TxnDate: q.date, ExpirationDate: q.valid, CurrencyRef: { value: qc },
    BillEmail: c.email ? { Address: c.email } : undefined, TxnStatus: q.status === 'Accepted' ? 'Accepted' : q.status === 'Rejected' ? 'Rejected' : 'Pending',
    CustomerMemo: { value: (q.notes || `Quotation ${qno()} — ${lane()}`).slice(0, 1000) }, PrivateNote: `MGL Ref ${R.ref} | ${q.mode} | ${lane()} | ${eqSummary()}`.slice(0, 4000),
    Line: q.charges.filter(r => num(r.sell)).map(r => { const a = lineAmt(r), unit = r2(conv(num(r.sell), r.cur, qc)); return { DetailType: 'SalesItemLineDetail', Amount: r2(a.qty * unit), Description: `${r.code} — ${r.desc} (${r.basis})`, SalesItemLineDetail: { ItemRef: qbItem(r.code), Qty: a.qty, UnitPrice: unit } }; }) };
}
async function qbPush(kind) {
  if (!R.client.company) return toast('Add the client company first', 'err');
  if (kind === 'estimate' && !totals().sell) return toast('Add sell rates first', 'err');
  const body = { action: 'createEstimate', environment: S.qb.env, realmId: S.qb.realm, mglRef: R.ref, payload: qbEstimate() };
  const json = JSON.stringify(body, null, 2);
  const manual = note => modal(`QuickBooks ${kind} payload`, `<p class="note">${note}</p><pre class="code">${esc(json)}</pre>`, `<button class="btn" data-copy="qb">Copy JSON</button>`);
  const ep = qbEndpoint();
  if (!ep) { manual('QuickBooks is not connected yet — an API administrator connects it in API & Integrations → QuickBooks. Meanwhile, copy the Estimate below into QuickBooks by hand.'); $('#m-f [data-copy]').onclick = () => copy(json); return; }
  toast('Sending to QuickBooks…');
  try {
    const r = await fetch(ep, { method: 'POST', headers: hdrs(S.qb.key), body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || data.message || ('HTTP ' + r.status));
    const id = data.Estimate?.Id || data.id || data.Id || '';
    R.quote.qb_est_id = id;
    save(true); renderAll(); toast(`Estimate posted to QuickBooks${id ? ' — ID ' + id : ''}`, 'ok');
  } catch (e) { manual(`Could not reach the middleware: ${esc(e.message)}. Nothing was posted. You can copy the payload below and post it manually.`); $('#m-f [data-copy]').onclick = () => copy(json); }
}

/* ======================= reports ======================= */
function reportRows() {
  return Object.values(FILES).map(f => { const t = totals(f), q = f.quote, usd = v => conv(v, q.currency, 'USD');
    return { ref: f.ref, qno: qno(f), date: q.date || f.created, valid: q.valid || '', client: f.client.company || '', mode: q.mode, lane: lane(f), pol: q.pol || '', pod: q.pod || '', carrier: q.carrier || '',
      qstatus: qStatus(f), sell: t.sell, buy: t.buy, profit: t.profit, margin: t.margin, cur: q.currency, sellUSD: usd(t.sell), profitUSD: usd(t.profit), sales: q.sales || '', qb: q.qb_est_id || '', eq: eqSummary(f), rev: q.rev || 1, days: daysTo(q.valid) }; });
}
function filtered() {
  const qv = $('#rq').value.toLowerCase(), md = $('#rmode').value, sg = $('#rstage').value, fr = $('#rfrom').value, to = $('#rto').value;
  return reportRows().filter(r => {
    if (qv && !`${r.ref} ${r.client} ${r.lane} ${r.carrier} ${r.sales} ${r.eq}`.toLowerCase().includes(qv)) return false;
    if (md && r.mode !== md) return false; if (fr && r.date < fr) return false; if (to && r.date > to) return false;
    if (sg === 'open' && !['Draft', 'Sent', 'On hold'].includes(r.qstatus)) return false;
    if (sg === 'expiring' && !(['Draft', 'Sent'].includes(r.qstatus) && r.days != null && r.days >= 0 && r.days <= 3)) return false;
    if (sg && !['open', 'expiring'].includes(sg) && r.qstatus !== sg) return false;
    return true; }).sort((a, b) => { const x = a[sortK], y = b[sortK]; return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * sortD; });
}
function renderReports() {
  const rows = filtered(), U = v => money(v, 'USD').replace('.00', '');
  const won = rows.filter(r => r.qstatus === 'Accepted'), lost = rows.filter(r => ['Rejected', 'Expired'].includes(r.qstatus));
  const K = [['Quotations', rows.length], ['Open', rows.filter(r => ['Draft', 'Sent', 'On hold'].includes(r.qstatus)).length], ['Expiring ≤ 3 days', rows.filter(r => ['Draft', 'Sent'].includes(r.qstatus) && r.days != null && r.days >= 0 && r.days <= 3).length],
    ['Win rate', (won.length + lost.length) ? Math.round(won.length / (won.length + lost.length) * 100) + '%' : '—'], ['Quoted value (USD)', U(rows.reduce((s, r) => s + r.sellUSD, 0))],
    ['Won value (USD)', U(won.reduce((s, r) => s + r.sellUSD, 0))], ['Won profit (USD)', U(won.reduce((s, r) => s + r.profitUSD, 0))], ['Avg margin (won)', won.length ? r2(won.reduce((s, r) => s + r.margin, 0) / won.length) + '%' : '—']];
  $('#kpis').innerHTML = K.map(([k, v]) => `<div class="kpi"><small>${k}</small><strong>${v}</strong></div>`).join('');
  const pc = s => s === 'Accepted' ? 'ok' : ['Rejected', 'Expired'].includes(s) ? 'bad' : s === 'Sent' ? 'blue' : '';
  $('#rbody').innerHTML = rows.length ? rows.map(r => `<tr><td class="ref" data-open="${esc(r.ref)}">${esc(r.ref)}</td><td>Q${esc(r.rev)}</td><td>${fmtD(r.date)}</td><td>${fmtD(r.valid)}</td><td>${esc(r.client)}</td><td>${esc(r.mode)}</td><td>${esc(r.lane)}</td><td>${esc(r.eq)}</td><td>${esc(r.carrier)}</td><td><span class="pill ${pc(r.qstatus)}">${esc(r.qstatus)}</span></td><td class="n">${money(r.sell, r.cur)}</td><td class="n">${money(r.buy, r.cur)}</td><td class="n" style="color:${r.profit < 0 ? 'var(--danger)' : ''}">${money(r.profit, r.cur)}</td><td class="n">${esc(r.margin)}%</td><td>${esc(r.sales)}</td><td>${esc(r.qb) || '—'}</td></tr>`).join('') : `<tr><td colspan="16"><div class="empty">No quotations match these filters.</div></td></tr>`;
  $('#rcount').textContent = `${rows.length} of ${Object.keys(FILES).length} quotations`;
}
function exportCSV() {
  const rows = filtered(), cols = ['ref', 'qno', 'date', 'valid', 'client', 'mode', 'pol', 'pod', 'eq', 'carrier', 'qstatus', 'cur', 'sell', 'buy', 'profit', 'margin', 'sellUSD', 'profitUSD', 'sales', 'qb'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  download(`MGL-quotation-register-${today()}.csv`, [cols.join(','), ...rows.map(r => cols.map(c => q(typeof r[c] === 'number' ? r2(r[c]) : r[c])).join(','))].join('\n'), 'text/csv');
}

/* ======================= settings ======================= */
function renderSettings() {
  $('#fx').innerHTML = CUR.map(c => `<label class="f"><span>1 ${c} =</span><input type="number" step="any" data-s="fx.${c}" ${c === 'USD' ? 'readonly' : ''}><small class="hint">USD</small></label>`).join('');
  /* QuickBooks item mapping now lives in API & Integrations */
  if ($('#qbmap')) $('#qbmap').innerHTML = CC.concat([{ code: 'OTH', name: 'Other' }]).map(c => `<label class="f"><span> ${esc(c.code)} · ${esc(c.name)}</span><input data-s="qb.map.${esc(c.code)}" placeholder="${esc(S.qb.defItem || 'QB item name or ID')}"></label>`).join('');
  $$('[data-s]').forEach(el => { const v = getP(S, el.dataset.s); if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; });
  $('#refpreview').textContent = apiOn() ? 'issued by PostgreSQL (mgl.next_mgl_ref)' : refFor(Math.max(1, parseInt(S.nextSeq) || 1));
  $('#st-note').hidden = !apiOn();
  $('#ai-pill').textContent = (S.ai.endpoint || '').trim() ? 'AI connected' : apiOn() ? 'AI via server' : 'Built-in'; $('#ai-pill').className = 'pill ' + (aiOn() ? 'ok' : '');
}

/* ======================= mode & misc ======================= */
function setMode(m, quiet) {
  const q = R.quote; if (q.mode === m) return;
  q.mode = m; const M = MODES[m];
  if (M.eq) q.equipment = [{ qty: 1, type: M.defEq }];
  if (m === 'TRUCK') { q.incoterm = ''; q.inco_place = ''; if (!(q.terms || []).some(t => /accessorial/i.test(t.t))) (q.terms ||= []).push({ on: true, t: TRUCK_TERM }); }
  if (q.status === 'Draft') q.valid = addDays(q.date || today(), num(S.validity[m]) || 14);
  renderMode(); fillBound($('#c-head')); renderMetrics(); updCharges(); renderSummary(); renderStages(); save();
  if (!quiet) toast(`${modeName(q)} selected — validity set to ${fmtD(q.valid)}${q.charges.length ? '. Review charges for this mode.' : ''}`);
}
const TRUCK_TERM = 'Trucking rates are based on the stated distance, weight and equipment, with standard free loading/unloading time. Accessorials (detention, layover, lumper, TONU, re-delivery) are billed as incurred.';
function setDir(d) {
  const q = R.quote; if (isTruck(q) || dirOf(q) === d) return;
  q.dir = d; renderMode(); renderCharges(); renderSummary(); renderStages(); save();
  toast(`${d} quote${q.charges.length ? ' — use "Load standard charges" to add the ' + d.toLowerCase() + ' lines (export-only lines are flagged by the quote check)' : ''}`);
}
async function newJob(fromRec) {
  if (R) save(true);
  let ref;
  try { ref = await newRef(fromRec?.quote?.mode || 'FCL'); }
  catch (e) { online = false; setStatus(); toast('Cannot get a new MGL Ref — the PostgreSQL server is unreachable. Numbers are issued only by the server to avoid duplicates.', 'err'); return; }
  const rec = blank(ref);
  if (fromRec) { rec.client = clone(fromRec.client); const q = clone(fromRec.quote); Object.assign(rec.quote, q, { rev: 1, date: today(), valid: addDays(today(), num(S.validity[q.mode]) || 14), status: 'Draft', revs: [], qb_est_id: '', sent_at: '' }); }
  FILES[ref] = rec; R = rec; save(true); renderAll(); show('quote');
  toast(`New quotation ${ref} created${fromRec ? ' from ' + fromRec.ref : ''}`, 'ok');
}
function clientMemory(name) {
  const prev = Object.values(FILES).filter(f => f.ref !== R.ref && (f.client.company || '').toLowerCase() === name.toLowerCase()).sort((a, b) => b.updated.localeCompare(a.updated))[0];
  if (!prev) return; let n = 0;
  ['contact', 'email', 'phone', 'addr', 'terms', 'qb_id'].forEach(k => { if (!R.client[k] && prev.client[k]) { R.client[k] = prev.client[k]; n++; } });
  if (n) { fillBound($('#c-client')); toast(`Client details filled from ${prev.ref}`, 'ok'); }
}
/* move option i to the top (proposed / accepted): its carrier fields and charges become the quote's main data */
function makeMain(i, quiet) { const q = R.quote, O = optsOf(q); if (!(i > 0)) return;
  const priced = Array.isArray(O[i].charges) && O[i].charges.length; OPT_KEYS.forEach(k => O[0][k] = q[k] ?? ''); O[0].charges = q.charges; [O[0], O[i]] = [O[i], O[0]];
  OPT_KEYS.forEach(k => { q[k] = O[0][k] ?? ''; delete O[0][k]; }); q.charges = priced ? O[0].charges : clone(O[i].charges); delete O[0].charges; CHG = 0;
  renderOpts(); renderSummary(); renderStages(); save();
  if (!quiet) toast(`${O[0].carrier || 'Option ' + (i + 1)} is now the proposed carrier${priced ? ' — its charges are now the main quote' : ' — it had no charges of its own, so option 1’s charges were kept'}`, 'ok'); }
/* record which carrier the client accepted (always option 1 after makeMain) */
function markAccepted(origNo) { const q = R.quote, s = isTruck(q) ? null : (optsOf(q)[0].sailings || []).find(sailFilled);
  q.status = 'Accepted'; q.accepted = { carrier: q.carrier || '', option: origNo || q.accepted?.option || 1, total: totals().sell, currency: q.currency || 'USD',
    sailing: s ? [s.vessel, s.voyage].filter(Boolean).join(' / ') + (s.etd ? ' · ETD ' + s.etd : '') : '', at: new Date().toISOString(), by: S.me || q.sales || '' }; }
function acceptDialog() { const q = R.quote, O = optsOf(q), list = O.map((o, i) => ({ i, c: optVal(q, i, 'carrier') })).filter(x => x.i === 0 || x.c || (O[x.i].charges || []).length);
  if (list.length < 2) { markAccepted(1); save(true); renderAll(); toast(`${qno()} accepted${q.carrier ? ' — ' + q.carrier : ''}. Booking and Invoice will use these rates.`, 'ok'); return; }
  modal('Client accepted which carrier?', `<p class="hint" style="margin-top:0">The accepted option becomes Option 1. Booking (carrier, sailing) and Invoice (charges) pull from it; the other options stay on file.</p>
  ${list.map(({ i, c }) => { const s = (O[i].sailings || []).find(sailFilled); return `<label class="acc-opt"><input type="radio" name="acc" value="${i}" ${i === 0 ? 'checked' : ''}>
    <b>Option ${i + 1}: ${esc(c || '(no carrier)')}</b> <span>${esc(optTotalTxt(q, i))}</span>
    <small>${esc([optVal(q, i, 'routing') === 'Transshipment' && optVal(q, i, 'via') ? 'T/S ' + optVal(q, i, 'via') : optVal(q, i, 'routing'), optVal(q, i, 'transit') ? optVal(q, i, 'transit') + ' days' : '', s ? [s.vessel, s.voyage].filter(Boolean).join(' / ') + (s.etd ? ' · ETD ' + fmtD(s.etd) : '') : ''].filter(Boolean).join(' · '))}</small></label>`; }).join('')}`,
  '<button class="btn btn-p" data-act="accept-go">Mark accepted</button>'); }
function toBookingDraft() {
  const q = R.quote, x = metrics();
  const modeMap = { FCL: 'FCL', LCL: 'FCL', OOG: 'OOG', BB: 'BB', RORO: 'RORO', AIR: 'AIR', TRUCK: 'TRUCK' };
  const d = { mode: modeMap[q.mode], dir: dirOf(q), carriers: [], move_type: q.mode === 'TRUCK' ? q.scope : q.mode === 'AIR' ? 'Airport to Airport' : (q.scope || '').startsWith('Door') ? ((q.scope || '').includes('to Door') ? 'Door to Door (SD/SD)' : 'Door to Port (SD/CY)') : (q.scope || '').includes('to Door') ? 'Port to Door (CY/SD)' : 'Port to Port (CY/CY)',
    receipt: q.receipt || q.pol, delivery: q.delivery || q.pod, pol: q.pol, pod: q.pod, dep_date: q.ready || '', fwd_ref: R.ref, shipper: [R.client.company, R.client.addr].filter(Boolean).join('\n'), forwarder: 'MIAMI GLOBAL LINES',
    contract: q.rate_type === 'Contract' ? '' : '', contact_name: q.sales || '', contact_email: S.company.email || '', notify_me: true,
    containers: q.mode === 'FCL' ? q.equipment.map(e => ({ qty: e.qty, type: e.type })) : [{}], oog: q.mode === 'OOG' ? q.equipment.map(e => ({ qty: e.qty, type: e.type, notes: q.dims })) : [{}],
    roro: q.mode === 'RORO' ? q.equipment.map(e => ({ qty: e.qty, type: e.type })) : [{}], bb: q.mode === 'BB' ? [{ desc: q.commodity, pcs: q.pcs, notes: q.dims }] : [{}],
    air: q.mode === 'AIR' ? (() => { const k = pkCalc(q); return k.n ? k.ok.map(r => ({ pcs: String(r.pcs), l: String(r1(r.l)), w: String(r1(r.w)), h: String(r1(r.h)), wt: r.wt ? String(r1(r.wt)) : '' })) : [{ pcs: q.pcs }]; })() : [{}], truck: q.mode === 'TRUCK' ? q.equipment.map(e => ({ qty: e.qty, type: e.type, miles: q.miles || '', stops: q.via || '' })) : [{}],
    ...(() => { const s = isTruck(q) ? null : (optsOf(q)[0].sailings || []).find(sailFilled); return s ? { vessel: s.vessel || '', voyage: s.voyage || '', etd: s.etd || '', eta: s.eta || '' } : {}; })(),
    carrier_name: q.carrier || '', pickup_addr: q.mode === 'TRUCK' ? q.receipt || '' : '', delivery_addr: q.mode === 'TRUCK' ? q.delivery || '' : '', comments: `Ref quotation ${qno()}.${q.mode === 'LCL' ? ' LCL shipment: ' + x.wm + ' W/M.' : ''}`,
    cargo: [{ hs: q.hs || '', desc: q.commodity || '', gross: q.gross || '', wunit: 'KG', vol: q.vol || '', vunit: 'CBM', pkgs: q.pcs || '', haz: !!q.dg, un: q.un || '', imo: q.imo || '' }] };
  LS.set('mgl_draft', d);
  R.quote.handoff_at = new Date().toISOString(); R.job = { ...(R.job || {}), stage: 'BOOKING' };
  save(true); renderAll();
  toast(`${R.ref} handed off — the Booking module will open with this job pre-filled`, 'ok');
}

/* ======================= events ======================= */
document.addEventListener('click', e => { const b = e.target.closest('[data-dir]'); if (b && R && !b.disabled) setDir(b.dataset.dir); });
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.b) { setP(R, el.dataset.b, el.type === 'checkbox' ? el.checked : el.value); el.closest('.invalid')?.classList.remove('invalid');
    const p = el.dataset.b;
    if (/^quote\.(gross|vol|pcs|miles)$/.test(p)) { renderMetrics(); updCharges(); }
    if (p === 'quote.currency') renderCharges();
    if (p === 'quote.scope') scopeChanged();
    if (p === 'quote.carrier') { const nm = $('.opt[data-oi="0"] .opt-name'); if (nm) nm.textContent = el.value; }
    renderSummary(); renderStages(); save(); }
  if (el.dataset.o || el.dataset.sl) { const oi = +el.closest('[data-oi]').dataset.oi, o = optsOf(R.quote)[oi];
    if (el.dataset.o) { o[el.dataset.o] = el.value; if (el.dataset.o === 'carrier') { const nm = $(`.opt[data-oi="${oi}"] .opt-name`); if (nm) nm.textContent = el.value; } }
    else { const tr = el.closest('[data-si]'), s = o.sailings[+tr.dataset.si]; s[el.dataset.sl] = el.value; if (['etd', 'eta'].includes(el.dataset.sl)) { const d = sailDays(s); tr.querySelector('.tt').textContent = d != null ? d + ' days' : ''; } }
    renderSummary(); save(); }
  if (el.dataset.pk) { const i = +el.closest('[data-pi]').dataset.pi; if (R.quote.pkgs?.[i]) { R.quote.pkgs[i][el.dataset.pk] = el.value; pkUpdate(); } }
  if (el.id === 'pk-unit') { R.quote.pkUnit = el.value === 'in' ? 'in' : 'cm'; renderPk(); pkUpdate(); }
  if (el.dataset.e) { const i = +el.closest('[data-ei]').dataset.ei; R.quote.equipment[i][el.dataset.e] = el.dataset.e === 'qty' ? el.value : el.value; renderMetrics(); updCharges(); renderSummary(); save(); }
  if (el.dataset.c) { const r = arrOf(+el.closest('.chgt').dataset.oi)[+el.closest('tr').dataset.i], k = el.dataset.c;
    if (k === 'code') { const c = CCM[el.value]; const oldDef = CCM[r.code]?.name; r.code = el.value; if (c) { if (!r.desc || r.desc === oldDef) { r.desc = c.name; el.closest('tr').querySelector('[data-c=desc]').value = c.name; } r.basis = c.basis; el.closest('tr').querySelector('[data-c=basis]').value = c.basis; } }
    else r[k] = el.value;
    updCharges(); renderSummary(); renderStages(); save(); }
  if (el.dataset.t) { const t = R.quote.terms[+el.closest('[data-ti]').dataset.ti]; t[el.dataset.t] = el.type === 'checkbox' ? el.checked : el.value; save(); }
  if (el.dataset.s) { let v = el.type === 'checkbox' ? el.checked : el.value; setP(S, el.dataset.s, v); saveS(); if (/^storage\./.test(el.dataset.s)) { online = null; setStatus(); $('#st-note').hidden = !apiOn(); } $('#refpreview').textContent = apiOn() ? 'issued by PostgreSQL (mgl.next_mgl_ref)' : refFor(Math.max(1, parseInt(S.nextSeq) || 1)); $('#ai-pill').textContent = (S.ai.endpoint || '').trim() ? 'AI connected' : apiOn() ? 'AI via server' : 'Built-in'; $('#ai-pill').className = 'pill ' + (aiOn() ? 'ok' : ''); if (/^fx\./.test(el.dataset.s)) { updCharges(); renderSummary(); } }
  if (['rq', 'rmode', 'rstage', 'rfrom', 'rto'].includes(el.id)) renderReports();
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.name === 'qmode') setMode(el.value);
  if (el.dataset.b === 'quote.dg' || el.dataset.b === 'quote.ins') renderSummary();
  if (el.dataset.b === 'quote.date' && R.quote.status === 'Draft') { R.quote.valid = addDays(R.quote.date, num(S.validity[R.quote.mode]) || 14); fillBound($('#c-head')); renderSummary(); save(); }
  if (el.dataset.b === 'client.company' && el.value.trim()) clientMemory(el.value.trim());
  if (el.id === 'clientview') $$('.chgt, .opt').forEach(e => e.classList.toggle('client', el.checked));
  if (el.id === 'openref' && el.value.trim()) { const v = el.value.trim().toUpperCase(); const hit = FILES[v] ? v : Object.values(FILES).find(f => f.ref.includes(v) || (f.client.company || '').toUpperCase().includes(v) || lane(f).toUpperCase().includes(v))?.ref; if (hit) { save(true); load(hit); show('quote'); } else toast('No job matches "' + el.value + '"', 'err'); el.value = ''; }
  if (el.id === 'imp' && el.files[0]) { const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); const files = d.files || d; let n = 0; for (const k in files) if (files[k]?.ref && files[k]?.quote) { FILES[k] = files[k]; if (apiOn()) PENDING.add(k); n++; } if (d.settings) { S = merge(clone(DEF_S), d.settings); upgradeCompany(S); } saveS(); persistLocal(); refreshLists(); renderReports(); flush(true); toast(`Restored ${n} quotation(s)`, 'ok'); } catch (err) { toast('Not a valid MGL backup file', 'err'); } }; fr.readAsText(el.files[0]); el.value = ''; }
});
document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-nav]'); if (nav) { e.preventDefault(); show(nav.dataset.nav); return; }
  const fix = e.target.closest('[data-fix]'); if (fix) { fixGo(fix.dataset.fix); return; }
  const stp = e.target.closest('[data-step]'); if (stp) { const k = stp.dataset.step; show('quote'); if (k === 'check') renderIssues(healthCheck()); else if (k === 'send') emailDialog(); else if (k === 'outcome') document.querySelector('.aside .sum').scrollIntoView({ behavior: 'smooth' }); else fixGo('#' + k); return; }
  const op = e.target.closest('[data-open]'); if (op) { save(true); load(op.dataset.open); show('quote'); return; }
  const th = e.target.closest('.rp th[data-k]'); if (th) { const k = th.dataset.k; sortD = sortK === k ? -sortD : 1; sortK = k; renderReports(); return; }
  if (e.target === $('#modal')) return closeModal();
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  switch (a) {
    case 'close': closeModal(); break;
    case 'new': await newJob(); break;
    case 'duplicate': await newJob(R); break;
    case 'cf-server': { const d = $('#modal')._cf; const ref = b.dataset.ref; if (d?.record) { FILES[ref] = d.record; VERS[ref] = d.version; persistLocal(); if (R.ref === ref) load(ref); } closeModal(); toast('Server version loaded', 'ok'); break; }
    case 'cf-mine': { const d = $('#modal')._cf; const ref = b.dataset.ref; VERS[ref] = d?.version; PENDING.add(ref); closeModal(); await flush(true); toast('Your version saved to the server', 'ok'); break; }
    case 'st-test': if (!apiOn()) { toast('Choose "PostgreSQL server" and enter the API URL first', 'err'); break; }
      try { const h = await api('GET', '/health'); online = true; setStatus(); toast(`Connected ✓ — ${h.jobs} job(s) in PostgreSQL`, 'ok'); } catch (e) { online = false; setStatus(); toast('Connection failed: ' + e.message, 'err'); } break;
    case 'st-sync': if (await syncFromServer()) { if (R && FILES[R.ref]) load(R.ref); renderReports(); } break;
    case 'st-upload': { if (!apiOn()) { toast('Switch to PostgreSQL server first', 'err'); break; } const refs = Object.keys(FILES); refs.forEach(r => PENDING.add(r)); toast(`Uploading ${refs.length} quotation(s)…`); await flush(true); toast(PENDING.size ? `${PENDING.size} could not be uploaded — server offline?` : `Uploaded ${refs.length} quotation(s) to PostgreSQL`, PENDING.size ? 'err' : 'ok'); break; }
    case 'st-pushset': try { await api('PUT', '/settings', { settings: S }); toast('Company-wide settings saved to server', 'ok'); } catch (e) { toast('Failed: ' + e.message, 'err'); } break;
    case 'st-pullset': try { const j = await api('GET', '/settings'); if (j.settings) { const keep = { storage: S.storage, qb: { key: S.qb.key }, ai: { key: S.ai.key } }; S = merge(merge(clone(DEF_S), j.settings), keep); upgradeCompany(S); saveS(); renderSettings(); renderAll(); toast('Company-wide settings loaded', 'ok'); } else toast('No shared settings on the server yet'); } catch (e) { toast('Failed: ' + e.message, 'err'); } break;
    case 'copyref': copy(R.ref); break;
    case 'revise': { const snap = clone(R.quote); delete snap.revs; R.quote.revs = [...(R.quote.revs || []), { ...snap, archived: new Date().toISOString() }]; R.quote.rev = (R.quote.rev || 1) + 1; R.quote.status = 'Draft'; R.quote.date = today(); R.quote.valid = addDays(today(), num(S.validity[R.quote.mode]) || 14); R.quote.qb_est_id = ''; R.quote.sent_at = ''; R.quote.sent_log = []; save(true); renderAll(); toast(`Revision ${qno()} created — ${R.ref}-Q${R.quote.rev - 1} kept in history`, 'ok'); break; }
    case 'add-pk': R.quote.pkgs = [...(R.quote.pkgs || []), blankPk()]; renderPk(); $(`#pk-rows tr[data-pi="${R.quote.pkgs.length - 1}"] [data-pk="pcs"]`)?.focus(); save(); break;
    case 'rm-pk': R.quote.pkgs.splice(+b.closest('[data-pi]').dataset.pi, 1); renderPk(); pkUpdate(); break;
    case 'add-eq': R.quote.equipment.push({ qty: 1, type: MODES[R.quote.mode].eq[0] }); renderEq(); renderMetrics(); updCharges(); renderSummary(); save(); break;
    case 'scope-add': { const n = scopeNeeds(); let k = 0; n.sets.forEach(a => { n.add.forEach(c => { if (!a.some(r => r.code === c)) { a.push(newLine(c)); k++; } }); a.sort((x, y) => 'OFD'.indexOf(x.sec) - 'OFD'.indexOf(y.sec)); });
      $('#scope-sug').hidden = true; renderOpts(); renderSummary(); renderStages(); save(); toast(`Added ${k} line(s) — enter the buy and sell rates for each carrier`, 'ok'); $('#c-carriers').scrollIntoView({ behavior: 'smooth', block: 'start' }); break; }
    case 'scope-drop': { const n = scopeNeeds(); n.sets.forEach(a => { for (let k = a.length - 1; k >= 0; k--) if (n.drop.includes(a[k].code)) a.splice(k, 1); }); $('#scope-sug').hidden = true; renderCharges(); renderOpts(); renderSummary(); renderStages(); save(); break; }
    case 'scope-no': $('#scope-sug').hidden = true; break;
    case 'find-rates': {   /* Rate Search with this quotation's lane, inland points, container type and cargo-ready date; "Add to …" brings the rates back here */
      const q = R.quote; if (!RATE_MODES.includes(q.mode) || R.ref === 'OFFLINE') break;
      if (!String(q.pol || '').trim() && !String(q.pod || '').trim()) { toast('Fill in the port of loading or discharge first', 'err'); $('[data-b="quote.pod"]')?.focus(); break; }
      const codes = [...new Set((q.equipment || []).map(e => (/\(([A-Z0-9]{4})\)$/.exec(e.type || '') || [])[1]).filter(Boolean))];
      const inland = (v, port) => { v = String(v || '').trim(); return v && v !== String(port || '').trim() && !/\d/.test(v.replace(/\([^)]*\)/g, '')) ? v.slice(0, 120) : ''; };   // a door address (house number) is not searched
      const u = new URLSearchParams({ for: R.ref, pol: q.pol || '', pod: q.pod || '', por: inland(q.receipt, q.pol), fnd: inland(q.delivery, q.pod), eq: q.mode === 'LCL' ? 'LCL' : codes.length === 1 ? codes[0] : '', date: q.ready || '' });
      /* wait until the server has this version — coming back with an older one would look like someone else's change */
      save(true); for (let i = 0; i < 50 && online !== false && (flushing || PENDING.has(R.ref)); i++) await new Promise(ok => setTimeout(ok, 120));
      location.href = '/rates.html?' + u + '#search'; break;
    }
    case 'opt-add': { const q = R.quote, O = optsOf(q); if (O.length >= MAX_OPT) break; O.push({ carrier: '', routing: 'Direct', via: '', frequency: q.frequency || '', transit: '', free_o: q.free_o || '', free_d: '', note: '', sailings: isTruck(q) ? [] : [blankSail(), blankSail()], charges: clone(q.charges || []) }); renderOpts(); save(); $(`.opt[data-oi="${O.length - 1}"] [data-o=carrier]`)?.focus(); toast('Option added with a copy of option 1’s charges — update the rates that differ for this carrier', 'ok'); $(`[data-oi="${O.length - 1}"] [data-o=carrier]`)?.focus(); break; }
    case 'opt-rm': { const i = +b.closest('[data-oi]').dataset.oi; const O = optsOf(R.quote); if (i > 0 && (!(O[i].carrier || O[i].sailings.some(sailFilled)) || confirm(`Remove option ${i + 1}${O[i].carrier ? ' (' + O[i].carrier + ')' : ''} and its charges?`))) { O.splice(i, 1); if (CHG >= i) CHG = Math.max(0, CHG - (CHG === i ? CHG : 1)); renderOpts(); renderCharges(); renderSummary(); save(); } break; }
    case 'opt-up': { const i = +b.closest('[data-oi]').dataset.oi, O = optsOf(R.quote); if (i > 1) { [O[i - 1], O[i]] = [O[i], O[i - 1]]; if (CHG === i) CHG--; else if (CHG === i - 1) CHG++; renderOpts(); renderCharges(); save(); } break; }
    case 'opt-main': { const i = +b.closest('[data-oi]').dataset.oi, acc = R.quote.accepted;
        if (i > 0 && R.quote.status === 'Accepted' && acc && !confirm(`The client accepted ${acc.carrier || 'option ' + acc.option}. Make ${optsOf(R.quote)[i].carrier || 'option ' + (i + 1)} the accepted carrier instead? Booking and Invoice will use it.`)) break;
        makeMain(i); if (i > 0 && R.quote.status === 'Accepted') { markAccepted(i + 1); save(true); renderAll(); } break; }
    case 'chg-copy': CHG = +b.closest('[data-oi]').dataset.oi; if (CHG > 0 && (!chgArr().some(r => num(r.sell) || num(r.buy)) || confirm('Replace this carrier’s charges with a copy of option 1’s charges?'))) { R.quote.options[CHG].charges = clone(R.quote.charges || []); renderCharges(); renderOpts(); save(); } break;
    case 'sl-add': { const o = optsOf(R.quote)[+b.closest('[data-oi]').dataset.oi]; if (o.sailings.length < MAX_SAIL) { o.sailings.push(blankSail()); renderOpts(); save(); } break; }
    case 'sl-rm': { const o = optsOf(R.quote)[+b.closest('[data-oi]').dataset.oi]; o.sailings.splice(+b.closest('[data-si]').dataset.si, 1); renderOpts(); save(); break; }
    case 'rm-eq': R.quote.equipment.splice(+b.closest('[data-ei]').dataset.ei, 1); renderEq(); renderMetrics(); updCharges(); renderSummary(); save(); break;
    case 'template': { const oc = b.closest('[data-oi]'); CHG = oc ? +oc.dataset.oi : 0; const n = applyTemplate(); toast(n ? `Added ${n} standard ${modeName(R.quote)} charge line(s) for ${R.quote.scope}` : 'All standard lines are already on this quote'); break; }
    case 'add-chg': { const A = arrOf(+b.closest('.chgt').dataset.oi); A.push({ ...newLine('OTH'), sec: b.dataset.sec, desc: '', basis: 'Lump sum' }); A.sort((x, y) => 'OFD'.indexOf(x.sec) - 'OFD'.indexOf(y.sec)); renderCharges(); save(); break; }
    case 'rm-chg': arrOf(+b.closest('.chgt').dataset.oi).splice(+b.closest('tr').dataset.i, 1); renderCharges(); renderSummary(); renderStages(); save(); break;
    case 'add-term': R.quote.terms.push({ on: true, t: '' }); renderTerms(); $('#terms .trow:last-child input[type=text]').focus(); save(); break;
    case 'rm-term': R.quote.terms.splice(+b.closest('[data-ti]').dataset.ti, 1); renderTerms(); save(); break;
    case 'preview': if (validateQuote().length) break;
      modal(`Quotation ${qno()}`, docHTML('quote'), `<button class="btn" data-act="q-copy">Copy as text</button><button class="btn" data-act="q-print">Print</button><button class="btn" data-act="pdf">⬇ Download PDF</button><button class="btn btn-d" data-act="q-sent">Mark as sent</button><button class="btn btn-p" data-act="q-mail">✉ Email with PDF</button>`); break;
    case 'q-print': printDoc(docHTML('quote'), qno()); break;
    case 'email': await emailDialog(); break;
    case 'pdf': if (validateQuote().length) break; try { downloadBlob(pdfBlob(), pdfName()); toast('PDF downloaded: ' + pdfName(), 'ok'); } catch (e) { toast('PDF error: ' + e.message, 'err'); } break;
    case 'pdf-view': openPDF(); break;
    case 'pdf-dl': try { downloadBlob(pdfBlob(), pdfName()); } catch (e) { toast('PDF error: ' + e.message, 'err'); } break;
    case 'em-server': await sendVia('server'); break;
    case 'em-eml': await sendVia('eml'); break;
    case 'em-share': await sendVia('share'); break;
    case 'em-web': await sendVia('web'); break;
    case 'q-copy': copy(subj() + '\n\n' + plainQuote(false)); break;
    case 'q-mail': await emailDialog(); break;
    case 'q-sent': R.quote.status = 'Sent'; R.quote.sent_at = new Date().toISOString(); save(true); closeModal(); renderAll(); toast(`${qno()} marked as sent`, 'ok'); break;
    case 'accept': if (!optsOf(R.quote).some((o, i) => totalsOf(optCharges(R.quote, i)).sell)) { toast('Add sell rates before accepting', 'err'); break; } acceptDialog(); break;
    case 'accept-go': { const i = +($('input[name=acc]:checked')?.value || 0); closeModal(); if (i > 0) makeMain(i, true);
      if (!totals().sell) { toast('That option has no sell rates yet — price it first', 'err'); renderAll(); break; }
      markAccepted(i + 1); save(true); renderAll(); toast(`${qno()} accepted — ${R.quote.carrier || 'option ' + (i + 1)}. Booking and Invoice will use this carrier’s rates.`, 'ok'); break; }
    case 'to-booking': if (!R.quote.pol || !R.quote.pod) { toast('Add origin and destination first', 'err'); show('quote'); break; } if (qStatus() !== 'Accepted') { toast('Mark the quotation as accepted first', 'err'); break; } toBookingDraft(); break;
    case 'qb-estimate': await qbPush('estimate'); break;
    case 'qb-test': { const ep = qbEndpoint(); if (!ep) { toast('Use the PostgreSQL server or enter a middleware URL first', 'err'); break; } try { const r = await fetch(ep, { method: 'POST', headers: hdrs(S.qb.key), body: JSON.stringify({ action: 'ping', environment: S.qb.env, realmId: S.qb.realm }) }); const j = await r.json().catch(() => ({})); toast(r.ok ? 'QuickBooks connected ✓' : 'QuickBooks: ' + (j.error || 'HTTP ' + r.status), r.ok ? 'ok' : 'err'); } catch (err) { toast('Cannot reach QuickBooks endpoint: ' + err.message, 'err'); } break; }
    case 'ai-test': if (!aiOn()) { toast('Use the PostgreSQL server or enter an AI endpoint URL first', 'err'); break; } try { const j = await aiCall('ping', {}); toast(j.configured === false ? 'Server reachable, but AI key not set on the server' : 'AI assistant connected ✓', j.configured === false ? 'err' : 'ok'); } catch (err) { toast('AI endpoint error: ' + err.message, 'err'); } break;
    case 'exp-csv': exportCSV(); break;
    case 'exp-json': download(`MGL-backup-${today()}.json`, JSON.stringify({ exported: new Date().toISOString(), settings: S, files: FILES }, null, 2), 'application/json'); break;
    /* --- AI --- */
    case 'ai-inquiry': modal('✦ Read client inquiry', `<p class="hint" style="margin-top:0">Paste the client's email or message. The assistant pulls out mode, ports, equipment, weight, volume, commodity, Incoterm, DG and contact details — you choose what to apply.</p><textarea class="tin" id="ai-txt" rows="9" placeholder="e.g. Hi, please quote 2x40HC from Miami to Jebel Ali, FOB, approx 18,500 kgs of auto parts, ready Dec 10. Regards, Ahmed Khan / Gulf Auto Trading LLC — ahmed@gulfauto.ae"></textarea><div id="ai-ext" style="margin-top:12px"></div>`, `<button class="btn btn-d" data-act="ai-extract">✦ Extract details</button><button class="btn btn-p" data-act="ai-apply" disabled>Apply selected</button>`); setTimeout(() => $('#ai-txt').focus(), 50); break;
    case 'ai-extract': { const txt = $('#ai-txt').value.trim(); if (!txt) { toast('Paste the inquiry first', 'err'); break; } let F = parseInquiry(txt), src = 'built-in reader';
      if (aiOn()) { try { b.disabled = true; b.textContent = 'Reading…'; const r = await aiCall('extract_inquiry', { text: txt, fields: Object.keys(LBL), modes: Object.keys(MODES), equipmentTypes: MODES.FCL.eq.concat(MODES.OOG.eq, MODES.TRUCK.eq) }); if (r.fields) { F = { ...F, ...r.fields }; src = 'AI + built-in reader'; } } catch (err) { src = 'built-in reader (AI unavailable)'; } b.disabled = false; b.textContent = '✦ Extract details'; }
      showExtract(F, src); break; }
    case 'ai-apply': applyExtract(); break;
    case 'ai-charges': { show('quote'); const oc = b.closest('[data-oi]'); CHG = oc ? +oc.dataset.oi : 0; const res = rateMemory();
      if (res) { aiOut(`<div class="iss i"><b>✓</b><div>Filled ${res.filled} rate(s) from <a data-open="${esc(res.src.ref)}">${esc(res.src.ref)}</a> (${esc(lane(res.src))}, ${fmtD(res.src.quote.date)}${res.src.quote.status === 'Accepted' ? ', <strong>won</strong>' : ''}). ${res.exact ? '' : 'Partial lane match — '}Re-check today's carrier rates before sending.</div></div>`); toast(`Rates pre-filled from ${res.src.ref}`, 'ok'); }
      else { const n = applyTemplate(); aiOut(`<div class="iss w"><b>i</b><div>No previous ${modeName(R.quote)} quote on this lane yet, so I loaded the standard charge structure${n ? ` (${n} lines)` : ''}. Enter buy rates and the sell rates — next time this lane will pre-fill automatically.</div></div>`); }
      (oc || document.getElementById('c-carriers')).scrollIntoView({ behavior: 'smooth' }); break; }
    case 'ai-check': renderIssues(healthCheck()); break;
    case 'ai-email': { let txt = plainQuote(false), src = 'Built-in draft';
      if (aiOn()) { try { toast('Asking AI to draft…'); const r = await aiCall('draft_quote_email', { quote: R, totals: totals(), company: S.company, defaultDraft: txt }); if (r.text) { txt = r.text; src = 'AI draft'; } } catch (err) { src = 'Built-in draft (AI unavailable)'; } }
      modal(`✦ Cover email — ${src}`, `<label class="f"><span>Subject</span><input class="tin" id="em-s" value="${esc(subj())}"></label><div style="height:10px"></div><label class="f"><span>Message (edit freely)</span><textarea class="tin" id="em-b" rows="16">${esc(txt)}</textarea></label><div style="margin-top:8px"><button class="btn btn-s" data-act="em-short">Make it shorter</button> <button class="btn btn-s" data-act="em-long">Detailed with charges</button></div>`, `<button class="btn" data-act="em-copy">Copy</button><button class="btn btn-p" data-act="em-use">Use in email with PDF →</button>`); break; }
    case 'em-short': $('#em-b').value = plainQuote(true); break;
    case 'em-long': $('#em-b').value = plainQuote(false); break;
    case 'em-copy': copy($('#em-s').value + '\n\n' + $('#em-b').value); break;
    case 'em-use': { const txt = $('#em-b').value, sj = $('#em-s').value; await emailDialog(); if ($('#em-b')) { $('#em-b').value = txt + `\n\nPlease find our quotation ${qno()} attached as PDF.`; $('#em-s').value = sj; } break; }
    case 'em-send': location.href = `mailto:${encodeURIComponent(R.client.email || '').replace(/%40/g, '@')}?subject=${encodeURIComponent($('#em-s').value)}&body=${encodeURIComponent($('#em-b').value)}`; break;
  }
});
$('#ai-ask').addEventListener('submit', async e => {
  e.preventDefault(); const qv = $('#ai-q').value.trim(); if (!qv) return;
  if (!aiOn()) { aiOut(`<div class="iss w"><b>i</b><div>Free-form questions need an AI endpoint (Settings → AI assistant). The four buttons above work offline right now.</div></div>`); return; }
  aiOut('<div class="iss i"><b>…</b><div>Thinking…</div></div>');
  try { const r = await aiCall('ask', { question: qv, quote: R, totals: totals(), metrics: metrics(), checks: healthCheck() }); aiOut(`<div class="iss i"><b>✦</b><div style="white-space:pre-wrap">${esc(r.text || JSON.stringify(r))}</div></div>`); $('#ai-q').value = ''; }
  catch (err) { aiOut(`<div class="iss e"><b>!</b><div>${esc(err.message)}</div></div>`); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(true); toast('Saved', 'ok'); } });

/* ======================= boot ======================= */
$('#carrierlist').innerHTML = CARRIERS.map(c => `<option value="${esc(c)}">`).join('');
renderSettings();
/* UN/LOCODE look-up on the routing fields: sea ports for ocean modes, airports for air, US locations for trucking pick-up / delivery */
function locKind(k) {
  const q = R?.quote; if (!q || !apiOn()) return null;
  if (isTruck(q)) return k === 'pol' || k === 'pod' ? { kind: 'any', country: 'US' } : null;
  if (k === 'pol' || k === 'pod' || k === 'via') return q.mode === 'AIR' ? 'air' : 'port';
  return 'any';
}
if (window.LocPick) ['receipt', 'pol', 'pod', 'delivery', 'via'].forEach(k => LocPick.attach($(`[data-b="quote.${k}"]`), { kind: () => locKind(k) }));
/* ======================= from Rate Search & History ======================= */
/* The rate page leaves up to 3 chosen rates in localStorage and opens /quotation.html#from-rates: a new quotation is created with the
   lane, carrier, transit / free time and buy rates filled in (selling rates are yours) — or, after "Find rates" in a quotation,
   /quotation.html#add-rates: the rates go into that quotation (addRates). */
function ratePick() {
  const h = location.hash; if (h !== '#from-rates' && h !== '#add-rates') return null;
  history.replaceState(null, '', location.pathname + location.search);
  const p = LS.get('mgl_rate_pick', null); try { localStorage.removeItem('mgl_rate_pick'); } catch (e) {}
  if (!(p && Date.now() - p.at < 30 * 60e3 && Array.isArray(p.rates) && p.rates.length)) return null;
  p.into = h === '#add-rates' && typeof p.for === 'string' ? p.for : null;
  return p;
}
/* "← Back to the quotation" from Rate Search: /quotation.html#open=MGL-… */
function openRef() {
  const m = /^#open=(.+)$/.exec(location.hash); if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  try { return decodeURIComponent(m[1]); } catch (e) { return null; }
}
/* rates chosen for THIS quotation: option 1 is filled only while it has no carrier and no prices; the others become carrier options
   (up to MAX_OPT), each with option 1's other charges (origin, destination…) except those the rate prices itself.
   Nothing already typed is overwritten, and a rate already in the quotation is not added twice. */
function addRates(p) {
  const q = R.quote, O = optsOf(q), fr = fromRates(p), nq = fr.quote, rs = p.rates.slice(0, 3), r0 = rs[0];
  const low = v => String(v || '').trim().toLowerCase(), priced = cs => (cs || []).some(c => num(c.buy) || num(c.sell));
  const cd = v => (/\(([A-Z]{2}[A-Z0-9]{3})\)\s*$/.exec(v || '') || [])[1] || '';
  const eqc = new Set((q.equipment || []).map(e => (/\(([A-Z0-9]{4})\)$/.exec(e.type || '') || [])[1]).filter(Boolean));
  const warn = [];
  if ((q.mode === 'LCL') !== (r0.equipment === 'LCL')) warn.push(r0.equipment === 'LCL' ? 'LCL rates on a container quotation' : 'container rates on an LCL quotation');
  else if (r0.equipment !== 'LCL' && eqc.size && !eqc.has(r0.equipment)) warn.push(`the rates are for ${r0.equipment}`);
  if (cd(q.pol) && r0.pol && cd(q.pol) !== r0.pol) warn.push(`loading port ${r0.pol}`);
  if (cd(q.pod) && r0.pod && cd(q.pod) !== r0.pod) warn.push(`discharge port ${r0.pod}`);
  const has = r => [{ carrier: q.carrier, charges: q.charges }, ...O.slice(1)].some(o => low(o.carrier) === low(r.carrier_name) && (o.charges || []).some(c => c.code === 'OFR' && num(c.buy) === num(r.ocean)));
  const others = codes => clone((q.charges || []).filter(c => c.sec !== 'F' && !codes.has(c.code)));
  let added = 0, dup = 0, full = 0;
  rs.forEach((r, k) => {
    if (has(r)) { dup++; return; }
    const opt = k ? nq.options[k] : { carrier: nq.carrier, routing: nq.routing, via: nq.via, transit: nq.transit, free_o: nq.free_o, free_d: nq.free_d, charges: nq.charges };
    const codes = new Set(opt.charges.map(c => c.code));
    if (!String(q.carrier || '').trim() && !priced(q.charges)) {   // option 1 still empty
      ['carrier', 'routing', 'via', 'transit', 'free_o', 'free_d'].forEach(key => q[key] = opt[key] ?? '');
      q.charges = [...others(codes), ...opt.charges]; q.rate_type = r.source === 'contract' ? 'Contract' : 'Spot'; added++; return;
    }
    if (O.length >= MAX_OPT) { full++; return; }
    O.push({ carrier: opt.carrier, routing: opt.routing, via: opt.via, frequency: '', transit: opt.transit, free_o: opt.free_o, free_d: opt.free_d, note: '', rate: '', sailings: [blankSail(), blankSail()], charges: [...others(codes), ...opt.charges] });
    added++;
  });
  const msg = [];
  if (added) {
    ['pol', 'pod', 'receipt', 'delivery'].forEach(k => { if (!String(q[k] || '').trim() && nq[k]) q[k] = nq[k]; });
    q.internal = [q.internal, nq.internal].filter(Boolean).join('\n');
    if (fr.valid && fr.valid >= today() && fr.valid < q.valid) { q.valid = fr.valid; msg.push('valid until shortened to ' + fmtD(fr.valid) + ', when a rate ends'); }
    save(true); renderAll();
  }
  if (dup) msg.push(`${dup} already in this quotation`);
  if (full) msg.push(`${full} not added — ${MAX_OPT} carrier options at most`);
  if (warn.length) msg.push('check: ' + warn.join(', '));
  toast((added ? `${added} carrier option${added === 1 ? '' : 's'} added from Rate Search — fill in the selling prices` : 'No rates added') + (msg.length ? ' · ' + msg.join(' · ') : ''), added && !warn.length ? 'ok' : 'err');
  return added > 0;
}
function fromRates(p) {
  const rs = p.rates.slice(0, 3), r0 = rs[0], lcl = r0.equipment === 'LCL', basis = lcl ? 'Per W/M' : 'Per container';
  const eqOf = code => { for (const m of ['FCL', 'OOG']) { const e = (MODES[m].eq || []).find(x => x.endsWith('(' + code + ')')); if (e) return { mode: m, type: e }; } return lcl ? { mode: 'LCL' } : { mode: 'FCL', type: MODES.FCL.defEq }; };
  const e0 = eqOf(r0.equipment);
  const lbl = (name, code) => !name ? (code || '') : /\([A-Z]{2}[A-Z0-9]{3}\)$/.test(name) ? name : code ? `${name} (${code})` : name;
  /* the rate's freight breakup: where each charge is paid and per B/L come from Rate Search when it was saved there */
  const line = (code, buy, desc, s = {}) => { const c = CCM[code]; return { sec: ['O', 'F', 'D'].includes(s.sec) ? s.sec : c ? c.sec : 'F', code, desc: desc || (c ? c.name : s.desc || code + ' surcharge'),
    basis: s.per === 'bl' ? 'Per B/L' : c && c.basis !== 'Per container' ? c.basis : basis, qty: '', cur: 'USD', buy: String(buy), sell: '' }; };
  const charges = r => [line('OFR', r.ocean, 'Ocean freight'), ...(r.surcharges || []).filter(s => !s.included && +s.amount > 0).map(s => line(String(s.code).toUpperCase().slice(0, 12), s.amount, '', s))];
  const src = r => (r.source === 'history' ? `past MGL quote ${r.quote_date || ''}` : r.source === 'contract' ? `contract ${r.contract_no || ''}`.trim() : 'spot quote') + (r.source !== 'history' && r.valid_to ? `, valid to ${r.valid_to}` : '');
  const route = r => r.via ? 'Transshipment' : 'Direct', s = v => v == null ? '' : String(v);
  const q = { mode: e0.mode, dir: 'Export', scope: MODES[e0.mode].scopes[0], rate_type: r0.source === 'contract' ? 'Contract' : 'Spot', currency: 'USD',
    pol: lbl(r0.pol_name, r0.pol), pod: lbl(r0.pod_name, r0.pod), receipt: r0.place_of_receipt || '', delivery: r0.final_destination || '',
    carrier: r0.carrier_name || '', routing: route(r0), via: r0.via || '', transit: s(r0.transit_days), free_o: s(r0.free_days_origin), free_d: s(r0.free_days_dest),
    commodity: r0.commodity && !/^(fak|general cargo|all)$/i.test(r0.commodity) ? r0.commodity : '', ready: p.date || '', charges: charges(r0),
    internal: 'From Rate Search: ' + rs.map(r => `${r.carrier_name} ${src(r)} — all-in USD ${r.all_in}`).join(' | ') };
  if (e0.type) q.equipment = [{ qty: 1, type: e0.type }];
  if (rs.length > 1) q.options = [{ sailings: [] }, ...rs.slice(1).map(r => ({ carrier: r.carrier_name || '', routing: route(r), via: r.via || '', frequency: '', transit: s(r.transit_days), free_o: s(r.free_days_origin), free_d: s(r.free_days_dest), charges: charges(r), rate: '', note: '', sailings: [] }))];
  return { ref: 'Rate Search', client: { terms: 'Net 30' }, quote: q, valid: rs.map(r => r.valid_to).filter(Boolean).sort()[0] || '' };
}
(async function boot() {
  const pick = ratePick(), want = openRef();
  if (apiOn()) await syncFromServer(true);
  let toCarriers = false;
  if (pick?.into) {   // back from "Find rates" with rates for an existing quotation
    if (FILES[pick.into]) { load(pick.into); toCarriers = addRates(pick); }
    else toast(`Quotation ${pick.into} was not found — the rates were not added`, 'err');
  } else if (pick) { const fr = fromRates(pick); await newJob(fr); if (R && fr.valid && fr.valid >= today() && fr.valid < R.quote.valid) { R.quote.valid = fr.valid; renderAll(); save(true); } }
  const last = want && FILES[want] ? want : LS.get('mgl_last', null);
  if (R) { /* new quotation from Rate Search, or rates added to one */ }
  else if (last && FILES[last]) load(last);
  else { const any = Object.keys(FILES).sort().pop(); if (any) load(any); else await newJob(); }
  if (!R) { R = blank('OFFLINE'); renderAll(); toast('Server unreachable and no copy in this browser — check your connection and try again', 'err'); }
  refreshLists(); show('quote'); setStatus();
  if (toCarriers) $('#c-carriers')?.scrollIntoView({ block: 'start' });
  if (apiOn() && PENDING.size) flush();
  window.addEventListener('online', () => flush());
})();
window.MGLQ = { buildPDF, pdfName, emlFile, plainQuote, docHTML: typeof docHTML === "function" ? docHTML : null, get R() { return R; }, FILES: () => FILES, totals, metrics, parseInquiry, healthCheck, qbEstimate, calcFor, load, newJob, flush, pending: () => [...PENDING] };
})();
