/* =====================================================================
 * MGL Documentation — Master B/L (shipping instruction to carrier / INTTRA) + MGL House B/L
 * One shipment record → SI for the carrier + HBL on MGL paper · PostgreSQL /api/bl · AI assisted
 * ===================================================================== */
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const num = x => { const v = parseFloat(String(x ?? '').replace(/[, ]/g, '')); return Number.isFinite(v) ? v : null; };
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('Browser storage is full — switch to PostgreSQL storage in Settings', 'err'); } } };
const pad2 = n => String(n).padStart(2, '0');
const iso = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today = () => iso();
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MONL = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const toDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0) : null; };
const fmtD = s => { const d = toDate(s); return d ? `${pad2(d.getDate())}-${MON[d.getMonth()]}-${d.getFullYear()}` : ''; };
const fmtTS = s => { const d = new Date(s); return isNaN(d) ? '' : `${pad2(d.getDate())}-${MON[d.getMonth()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const hoursTo = s => { const d = toDate(s) || (s ? new Date(s) : null); return d && !isNaN(d) ? (d - new Date()) / 36e5 : null; };
const kg = v => (v == null || v === '' ? '' : (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/,/g, ''));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const firstLine = s => String(s || '').split('\n')[0].trim();
const restLines = s => String(s || '').split('\n').slice(1).filter(l => !/^\s*(EIN|IRS|USCI|TAX ID|VAT|CNPJ|RUC|NIT|GSTIN|IEC)\b/i.test(l)).join('\n').trim();
const UP = s => String(s || '').toUpperCase();
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
let toastT; function toast(m, t = '') { const el = $('#toast'); el.textContent = m; el.className = 'show ' + t; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 3800); }
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };

/* ======================= settings ======================= */
const DEF = { storage: { mode: 'local', url: '', key: '', user: '' }, ai: { endpoint: '', key: '' }, me: '', company: 'MIAMI GLOBAL LINES',
  mglAddress: 'MIAMI GLOBAL LINES\n140 ETHEL ROAD WEST, UNIT S AND T\nPISCATAWAY NEW JERSEY\n08854 UNITED STATES', inttraId: '914669', siEmails: '', partnerEmails: 'riz@miamigloballines.com',
  hblPattern: '{REF} /{POL}/{POD}', issuePlace: 'NIL', originals: 3, preprinted: true, offsetX: 0, offsetY: 0, releaseOffice: 'New York, NY, UNITED STATES', emailCc: '' };
let S = merge(clone(DEF), LS.get('mgl_bl_settings', {}));
if (!LS.get('mgl_bl_settings', null)) { for (const k of ['mgl_dr_settings', 'mgl_crm_settings', 'mgl_settings']) { const o = LS.get(k, null); if (o && o.storage && o.storage.url) { S.storage = { ...S.storage, ...o.storage }; break; } } }
const saveS = () => LS.set('mgl_bl_settings', S);
let DOCS = LS.get('mgl_bl_files', {}), VERS = LS.get('mgl_bl_versions', {}), PENDING = new Set(LS.get('mgl_bl_pending', []));
let cur = null, view = 'dash', etab = 'data', online = null, saveT, flushT, flushing = false, sortK = 'updated', sortD = -1;

/* ======================= data layer ======================= */
const apiOn = () => S.storage?.mode === 'api' && !!(S.storage.url || '').trim();
const apiBase = () => (S.storage.url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
function hdrs(auth) { const h = { 'Content-Type': 'application/json' }; if (apiOn() && S.storage.key) h['X-API-Key'] = S.storage.key; if (S.storage.user || S.me) h['X-User'] = S.storage.user || S.me; if (auth) h.Authorization = auth; return h; }
async function api(method, path, body) { const r = await fetch(apiBase() + '/api' + path, { method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; e.data = j; throw e; } return j; }
const aiEndpoint = () => (S.ai.endpoint || '').trim() || (apiOn() ? apiBase() + '/api/ai' : '');
const aiOn = () => !!aiEndpoint();
async function aiCall(task, payload) { const r = await fetch(aiEndpoint(), { method: 'POST', headers: hdrs(S.ai.key), body: JSON.stringify({ task, app: 'MGL Documentation', payload }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'AI endpoint returned ' + r.status); return j; }
function persist() { LS.set('mgl_bl_files', DOCS); LS.set('mgl_bl_versions', VERS); LS.set('mgl_bl_pending', [...PENDING]); }
function setSaved() { const el = $('#saved'), tm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); el.innerHTML = !apiOn() ? `<b>●</b> Saved in this browser ${tm}` : online === false ? `<b style="color:var(--danger)">●</b> Server offline${PENDING.size ? ` — ${PENDING.size} waiting` : ''}` : PENDING.size ? `<b style="color:#F79009">●</b> Syncing ${PENDING.size}…` : `<b>●</b> Saved to PostgreSQL ${tm}`; }
function touch(o) { if (!o.hbl_no && o.status !== 'Draft' && o.ref) o.hbl_no = hblNo(o); o.updated = new Date().toISOString(); o.issues = checks(o).filter(i => i.lv === 'e').length; DOCS[o.id] = o; if (apiOn()) PENDING.add(o.id); }
function save(now) { clearTimeout(saveT); const go = () => { if (cur) touch(cur); persist(); setSaved(); updateCounts(); if (apiOn()) flush(); }; now ? go() : (saveT = setTimeout(go, 450)); }
async function flush(force = false) {
  if (!apiOn() || flushing || !PENDING.size) return; flushing = true; clearTimeout(flushT);
  try { const ids = [...PENDING];
    for (let i = 0; i < ids.length; i += 50) { const chunk = ids.slice(i, i + 50).map(id => DOCS[id]).filter(Boolean); if (!chunk.length) { ids.slice(i, i + 50).forEach(id => PENDING.delete(id)); continue; }
      try { const r = await api('POST', '/bl/bulk', { records: chunk, versions: Object.fromEntries(chunk.map(o => [o.id, VERS[o.id] ?? null])), force });
        (r.results || []).forEach(x => { if (x.conflict) { PENDING.delete(x.id); toast(`${DOCS[x.id]?.hbl_no || 'A file'} was changed by someone else — loaded the server version`, 'err'); if (x.record) DOCS[x.id] = x.record; VERS[x.id] = x.version; if (cur?.id === x.id) { cur = DOCS[x.id]; if (view === 'edit') renderEditor(); } return; }
          if (x.error) { PENDING.delete(x.id); toast(x.error, 'err'); return; } VERS[x.id] = x.version; PENDING.delete(x.id); }); online = true;
      } catch (e) { if (e.status && e.status < 500) { chunk.forEach(o => PENDING.delete(o.id)); toast('Server rejected: ' + e.message, 'err'); } else { online = false; break; } } }
  } finally { flushing = false; persist(); setSaved(); if (PENDING.size) flushT = setTimeout(() => flush(), 30000); }
}
async function syncFromServer(quiet) {
  if (!apiOn()) return false;
  try { const j = await api('GET', '/bl'), seen = new Set();
    for (const it of j.items || []) { seen.add(it.id); if (PENDING.has(it.id)) continue; DOCS[it.id] = it.record; VERS[it.id] = it.version; }
    for (const id in DOCS) if (!seen.has(id) && !PENDING.has(id) && VERS[id] != null) delete DOCS[id];
    online = true; persist(); setSaved(); if (!quiet) toast(`Loaded ${(j.items || []).length} B/L files from PostgreSQL`, 'ok'); return true;
  } catch (e) { online = false; setSaved(); if (!quiet) toast("Cannot reach the server — working from this browser's copy", 'err'); return false; }
}
const list = () => Object.values(DOCS).filter(o => !o.deleted);
const STATUSES = ['Draft', 'SI submitted', 'MBL draft received', 'MBL approved', 'HBL draft sent', 'HBL approved', 'Released', 'Cancelled'];
const STPILL = { Draft: '', 'SI submitted': 'blue', 'MBL draft received': 'warn', 'MBL approved': 'blue', 'HBL draft sent': 'warn', 'HBL approved': 'blue', Released: 'ok', Cancelled: 'bad' };
const pill = s => `<span class="pill ${STPILL[s] || ''}">${esc(s)}</span>`;
function newFile(seed = {}) {
  const f = { forwarding_agent: S.mglAddress, type_of_move: 'CY/CY', freight_term: 'PREPAID', pkg_type: 'PIECES', currency: 'USD', declared_value: '0', issue_place: S.issuePlace, originals: S.originals, release_type: 'Original', shipment_type: 'FCL', ...(seed.f || {}) };
  return { id: uid(), ref: seed.ref || '', hbl_no: seed.hbl_no || '', mbl_no: '', status: 'Draft', f, ctr: seed.ctr || [], chg: seed.chg || [], si: {}, hbl: {}, events: [{ status: 'Draft', at: new Date().toISOString(), by: S.me || '' }], created: new Date().toISOString(), updated: new Date().toISOString(), source: seed.source || '' };
}

/* ======================= reference data ======================= */
const LOCODE = { 'MIAMI': 'USMIA', 'PORT EVERGLADES': 'USPEF', 'FORT LAUDERDALE': 'USFLL', 'JACKSONVILLE': 'USJAX', 'SAVANNAH': 'USSAV', 'CHARLESTON': 'USCHS', 'NORFOLK': 'USORF', 'BALTIMORE': 'USBAL', 'NEW YORK': 'USNYC', 'NEWARK': 'USEWR', 'PHILADELPHIA': 'USPHL', 'BOSTON': 'USBOS', 'HOUSTON': 'USHOU', 'NEW ORLEANS': 'USMSY', 'MOBILE': 'USMOB', 'LONG BEACH': 'USLGB', 'LOS ANGELES': 'USLAX', 'OAKLAND': 'USOAK', 'SEATTLE': 'USSEA', 'TACOMA': 'USTIW', 'CHICAGO': 'USCHI', 'SALT LAKE': 'USSLC', 'CHARLOTTE': 'USCLT', 'ATLANTA': 'USATL', 'DALLAS': 'USDAL',
  'SHANGHAI': 'CNSHA', 'NINGBO': 'CNNGB', 'QINGDAO': 'CNTAO', 'TIANJIN': 'CNTXG', 'XINGANG': 'CNTXG', 'SHENZHEN': 'CNSZX', 'YANTIAN': 'CNYTN', 'XIAMEN': 'CNXMN', 'DALIAN': 'CNDLC', 'HONG KONG': 'HKHKG', 'BUSAN': 'KRPUS', 'SINGAPORE': 'SGSIN', 'PORT KLANG': 'MYPKG', 'JEBEL ALI': 'AEJEA', 'DUBAI': 'AEDXB', 'NHAVA SHEVA': 'INNSA', 'MUNDRA': 'INMUN', 'CHENNAI': 'INMAA', 'KARACHI': 'PKKHI', 'ROTTERDAM': 'NLRTM', 'ANTWERP': 'BEANR', 'HAMBURG': 'DEHAM', 'BREMERHAVEN': 'DEBRV', 'FELIXSTOWE': 'GBFXT', 'SOUTHAMPTON': 'GBSOU', 'LE HAVRE': 'FRLEH', 'VALENCIA': 'ESVLC', 'BARCELONA': 'ESBCN', 'GENOA': 'ITGOA', 'PIRAEUS': 'GRPIR', 'SANTOS': 'BRSSZ', 'CARTAGENA': 'COCTG', 'BUENAVENTURA': 'COBUN', 'CALLAO': 'PECLL', 'SAN ANTONIO': 'CLSAI', 'MANZANILLO': 'MXZLO', 'PUERTO CORTES': 'HNPCR', 'KINGSTON': 'JMKIN', 'CAUCEDO': 'DOCAU', 'LAGOS': 'NGLOS', 'APAPA': 'NGAPP', 'TEMA': 'GHTEM', 'MOMBASA': 'KEMBA', 'DURBAN': 'ZADUR', 'JEDDAH': 'SAJED', 'DAMMAM': 'SADMM' };
const EU = /\b(NETHERLANDS|BELGIUM|GERMANY|FRANCE|SPAIN|ITALY|GREECE|PORTUGAL|POLAND|IRELAND|SWEDEN|DENMARK|FINLAND|ROTTERDAM|ANTWERP|HAMBURG|BREMERHAVEN|LE HAVRE|VALENCIA|BARCELONA|GENOA|PIRAEUS|NORWAY|SWITZERLAND|GDANSK|KOPER|ALGECIRAS|LA SPEZIA|GIOIA TAURO)\b/i;
const locode = place => { const p = UP(place); const m = /\(([A-Z]{5})\)/.exec(p); if (m) return m[1]; for (const k in LOCODE) if (p.includes(k)) return LOCODE[k]; return ''; };
const CTYPE = { '20GP': "20' Standard", '40GP': "40' Standard", '40HC': "40' High Cube", '45HC': "45' High Cube", '20RF': "20' Reefer", '40RH': "40' Reefer High Cube", '20OT': "20' Open Top", '40OT': "40' Open Top", '20FR': "20' Flat Rack", '40FR': "40' Flat Rack" };
const typeShort = t => { const m = /(20|40|45)\s*'?\s*(GP|DV|DC|HC|HQ|RF|RH|OT|FR|ST)/i.exec(String(t || '')); return m ? `${m[1]} ${m[2].toUpperCase().replace('HQ', 'HC').replace(/DV|DC|ST/, 'GP')}` : UP(t); };
const TARE = { '20GP': 2230, '40GP': 3750, '40HC': 3900, '45HC': 4800, '20RF': 3000, '40RH': 4800, '20OT': 2350, '40OT': 3850, '20FR': 2900, '40FR': 5000 }, MAXCBM = { 20: 33.2, 40: 67.7, '40 HC': 76.3, 45: 86 }, PAYLOAD = { 20: 28200, 40: 28800, 45: 27700 };
const SI_MOVE = ['Port,Ramp,CY/CFS to Port,Ramp,CY/CFS', 'Door to Port,Ramp,CY/CFS', 'Port,Ramp,CY/CFS to Door', 'Door to Door'];
const CHARGE_TYPES = ['Basic Freight', 'Additional Charges', 'Destination Haulage Charges', 'Destination Port Charges', 'Origin Haulage Charges', 'Origin Port Charges', 'All charges'];
const CLAUSES = ['Age of Vessel', 'Caribbean Basin Initiative (CBI)', 'Carrier Reserves the Right to Place Container(s) in Heated Warehouse at a Set Cost', 'Shipper\'s Load, Stow, Weight and Count (SLSWC)', 'Said to Contain (STC)', 'Freight Prepaid as Arranged', 'Freight Collect as Arranged', 'Laden on Board', 'Shipped on Board', 'Container(s) Sealed by Shipper', 'Clean on Board', 'No Solid Wood Packing Material', 'Wood Packing Material Treated (ISPM-15)'];

/* ======================= ISO 6346 / validators ======================= */
const ISO_V = (() => { const m = {}; let v = 10; for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { if (v % 11 === 0) v++; m[c] = v++; } return m; })();
function ctrCheck(v) { const s = UP(v).replace(/[\s\-/]/g, ''); if (!s) return null; if (!/^[A-Z]{3}[UJZR]\d{7}$/.test(s)) return { ok: false, msg: 'should be 4 letters + 7 digits (e.g. OOCU9410650)' }; let sum = 0; for (let i = 0; i < 10; i++) sum += (i < 4 ? ISO_V[s[i]] : +s[i]) * Math.pow(2, i); const cd = (sum % 11) % 10; return +s[10] === cd ? { ok: true } : { ok: false, msg: `check digit should be ${cd}, not ${s[10]}` }; }
const ctrClean = v => UP(v).replace(/[\s\-/]/g, '');
const VAGUE = /\b(GENERAL CARGO|GENERAL MERCHANDISE|FAK|FREIGHT ALL KINDS|CONSOLIDATED CARGO|SAID TO CONTAIN|STC|PARTS|GOODS|MERCHANDISE|PERSONAL EFFECTS|HOUSEHOLD GOODS|SAMPLES|ACCESSORIES|MISC(ELLANEOUS)?|EQUIPMENT|SUPPLIES|CHEMICALS)\b/i;

/* ======================= derived documents ======================= */
const F = (o, k) => o.f[k] ?? '';
function totals(o) { const c = o.ctr.filter(x => x && (x.no || x.pkgs || x.kg)); const n = (k) => c.reduce((a, x) => a + (num(x[k]) || 0), 0); return { units: c.length, pkgs: n('pkgs') || num(o.f.total_pkgs) || 0, kg: n('kg') || num(o.f.total_kg) || 0, cbm: n('cbm') || num(o.f.total_cbm) || 0, net: num(o.f.net_kg) || 0, list: c }; }
const hblNo = o => S.hblPattern.replace('{REF}', o.ref || 'MGL-REF').replace('{POL}', locode(F(o, 'pol')) || 'POL').replace('{POD}', locode(F(o, 'pod')) || 'POD');
/* HBL blocks composed from the shipment data the way MGL types them; any block can be overridden in the HBL tab */
function hblAuto(o) {
  const t = totals(o), c = t.list, term = UP(F(o, 'freight_term') || 'PREPAID');
  const byType = {}; c.forEach(x => { const k = typeShort(x.type) || 'CNTR'; byType[k] = (byType[k] || 0) + 1; });
  const pkgType = UP(F(o, 'pkg_type') || 'PACKAGES');
  const marks = ['CONTAINER NO.', '', ...c.flatMap(x => [`${ctrClean(x.no)}/`, `SEAL # ${x.seal || ''}`, '']), ...(F(o, 'marks') ? [UP(F(o, 'marks'))] : [])].join('\n').replace(/\n+$/, '');
  const pkgs = [Object.entries(byType).map(([k, n]) => `${pad2(n)}x${k}`).join('\n'), '', t.pkgs ? String(t.pkgs) : ''].join('\n').replace(/\n+$/, '');
  const desc = [t.pkgs ? `TOTAL ${t.pkgs} ${pkgType}` : '', ...UP(F(o, 'description')).split('\n').filter(Boolean), '', t.net ? `NET WEIGHT - ${kg(t.net)} KGS` : '', F(o, 'hs_code') ? `HS CODE: ${F(o, 'hs_code')}` : '', '',
    F(o, 'itn') ? `AES - ${UP(F(o, 'itn'))}` : (F(o, 'aes_exemption') ? `AES ${UP(F(o, 'aes_exemption'))}` : ''), '', `FREIGHT ${term}`].join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
  const gross = ['Gross Weight', '', t.kg ? `${kg(t.kg)} KGS` : ''].join('\n'), measure = ['', '', t.cbm ? `${+t.cbm.toFixed(3)} CBM` : ''].join('\n');
  const d = toDate(o.hbl.issue_date || F(o, 'issue_date') || F(o, 'etd') || today());
  const chg = (o.chg || []).filter(x => x.name || x.prepaid || x.collect), sumC = k => chg.reduce((a, x) => a + (num(x[k]) || 0), 0);
  return {
    shipper: UP(F(o, 'shipper')), document_no: F(o, 'document_no') || F(o, 'carrier_bkg'), bl_no: o.hbl_no || hblNo(o), export_refs: F(o, 'export_refs') || F(o, 'carrier_bkg'), mgl_ref: o.ref,
    consignee: UP(F(o, 'consignee')), forwarding_agent: UP(F(o, 'forwarding_agent') || S.mglAddress), place_of_acceptance: UP(F(o, 'place_of_acceptance')),
    delivery_agent: F(o, 'delivery_agent') ? 'FOR CARGO RELEASE PLEASE CONTACT –\n' + UP(F(o, 'delivery_agent')) : '', notify: UP(F(o, 'notify')),
    precarriage: UP(F(o, 'precarriage')), place_of_receipt: UP(F(o, 'place_of_receipt')), vessel: UP([F(o, 'vessel'), F(o, 'voyage')].filter(Boolean).join(' ')), pol: UP(F(o, 'pol')), loading_pier: UP(F(o, 'loading_pier')),
    pod: UP(F(o, 'pod')), transhipment: UP(F(o, 'transhipment')), type_of_move: UP(F(o, 'type_of_move')),
    marks, pkgs, description: desc, gross, measure, declared_value: F(o, 'declared_value') || '0',
    charge_name: chg.map(x => UP(x.name)).join('\n'), charge_prepaid: chg.map(x => x.prepaid ? kg(x.prepaid) : '').join('\n'), charge_collect: chg.map(x => x.collect ? kg(x.collect) : '').join('\n'),
    total_prepaid: chg.length ? kg(sumC('prepaid')) : '0', total_collect: chg.length ? kg(sumC('collect')) : '0',
    signed_as: `${UP(S.company)} AS AGENTS OF THE CARRIER ${UP(F(o, 'carrier'))}`.trim(), issue_md: d ? `${MONL[d.getMonth()]} ${pad2(d.getDate())}` : '', issue_year: d ? String(d.getFullYear()) : '', issue_place: UP(F(o, 'issue_place') || S.issuePlace), issue_blno: (o.hbl_no || hblNo(o)).replace(/\s+/g, '')
  };
}
const hblVals = o => { const a = hblAuto(o), v = {}; for (const k in a) v[k] = o.hbl[k] != null ? o.hbl[k] : a[k]; return v; };
const ORD = ['one (1)', 'two (2)', 'three (3)', 'four (4)', 'five (5)'];
const hblOpts = (o, extra = {}) => ({ company: UP(S.company), originalsWords: ORD[Math.max(0, Math.min(4, (+F(o, 'originals') || 3) - 1))], logo: true, ...extra });
/* SI for the carrier (Master B/L) — INTTRA order; every value defaults from the shipment and can be overridden */
function siAuto(o) {
  const t = totals(o), shipperName = firstLine(F(o, 'shipper'));
  return {
    si_shipper_name: shipperName ? `${UP(S.company)} AS NVOCC FOR ${UP(shipperName)}` : UP(S.company), si_shipper_addr: UP(restLines(F(o, 'shipper'))).replace(/\n/g, ', '),
    si_forwarder_name: `(${S.inttraId}) ${UP(firstLine(S.mglAddress))}`, si_forwarder_addr: UP(restLines(S.mglAddress)),
    si_consignee_name: UP(firstLine(F(o, 'delivery_agent') || F(o, 'consignee'))), si_consignee_addr: UP(restLines(F(o, 'delivery_agent') || F(o, 'consignee'))), si_to_order: '',
    si_notify_name: 'SAME AS CONSIGNEE', si_notify_addr: '',
    si_carrier: F(o, 'carrier'), si_booking: F(o, 'carrier_bkg'), si_shipper_ref: F(o, 'shipper_ref'), si_forwarder_ref: o.ref, si_itn: UP(F(o, 'itn')), si_bl_ref: o.hbl_no || '',
    si_vessel: UP(F(o, 'vessel')), si_voyage: UP(F(o, 'voyage')), si_imo: F(o, 'imo'),
    si_origin: UP(F(o, 'place_of_receipt')), si_origin_print: UP(F(o, 'place_of_receipt')), si_pol: UP(F(o, 'pol')), si_pol_print: UP(F(o, 'pol')), si_pod: UP(F(o, 'pod')), si_pod_print: UP(F(o, 'pod')), si_dest: UP(F(o, 'final_dest')), si_dest_print: UP(F(o, 'final_dest')),
    si_move: /^SD|^DOOR|^D\//i.test(F(o, 'type_of_move')) ? 'Door to Port,Ramp,CY/CFS' : SI_MOVE[0], si_shipment_type: F(o, 'shipment_type') === 'LCL' ? 'LCL (Less than Container Load)' : 'FCL (Full Container Load)',
    si_shipper_tax: F(o, 'shipper_tax'), si_consignee_tax: F(o, 'consignee_tax'), si_notify_tax: F(o, 'notify_tax'), si_ics2: EU.test(F(o, 'pod') + ' ' + F(o, 'final_dest')) ? 'EU, Norway, Northern Ireland or Switzerland' : 'Other countries', si_house_bills: 'Yes — one (MGL HBL ' + (o.hbl_no || hblNo(o)).replace(/\s+/g, '') + ')',
    si_pcin: F(o, 'pcin'), si_csn: F(o, 'csn'), si_acid: F(o, 'acid'),
    si_description: [UP(F(o, 'description')), t.net ? `NET WEIGHT - ${kg(t.net)} KGS` : '', F(o, 'consignee_tax') ? `USCI ${UP(F(o, 'consignee_tax'))}` : ''].filter(Boolean).join('\n'), si_hs: F(o, 'hs_code'), si_scheduleb: F(o, 'schedule_b'), si_ncm: F(o, 'ncm'), si_marks: UP(F(o, 'marks')), si_cus: F(o, 'cus_code'),
    si_pkgs: t.pkgs ? String(t.pkgs) : '', si_pkg_type: F(o, 'pkg_type') ? (UP(F(o, 'pkg_type')).replace(/S$/, '')[0] + UP(F(o, 'pkg_type')).replace(/S$/, '').slice(1).toLowerCase() + 's') : 'Pieces', si_pkg_print: F(o, 'pkg_type') ? UP(F(o, 'pkg_type')).replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase()) : 'Pieces',
    si_total_ctr: String(t.units || ''), si_total_pkgs: t.pkgs ? String(t.pkgs) : '', si_total_kg: t.kg ? t.kg.toFixed(3) : '', si_total_cbm: t.cbm ? t.cbm.toFixed(4) : '',
    si_currency: F(o, 'currency') || 'USD', si_declared: F(o, 'si_declared') || '',
    si_charge_type: 'Basic Freight', si_freight_term: UP(F(o, 'freight_term')) === 'COLLECT' ? 'Collect' : 'Prepaid', si_payer: UP(F(o, 'freight_term')) === 'COLLECT' ? 'Consignee' : 'Forwarder', si_pay_location: '',
    si_clauses: '', si_user_clauses: '', si_release_office: S.releaseOffice, si_release_print: S.releaseOffice, si_issue_date: '',
    si_bl_type: F(o, 'release_type') === 'Seaway/Express' ? 'Seaway/Express' : 'Original', si_freighted: '1', si_unfreighted: '1', si_comments: '',
    si_req_emails: S.siEmails, si_partner_emails: S.partnerEmails, si_name: `${UP(shipperName || 'SHIPMENT')} - ${UP(F(o, 'pod')).split(',')[0]}`.slice(0, 35)
  };
}
const siVal = (o, k) => o.si[k] != null ? o.si[k] : siAuto(o)[k];
const SI_SECTIONS = [
  { t: 'General details — parties', cols: [[['si_shipper_name', 'Shipper', 1, 'ta'], ['si_shipper_addr', 'Address (printed on B/L)', 0, 'ta']], [['si_forwarder_name', 'Forwarder'], ['si_forwarder_addr', 'Address (printed on B/L)', 0, 'ta']], [['si_carrier', 'Carrier', 1], ['si_booking', 'Carrier booking number', 1]]] },
  { t: 'Consignee & notify party', cols: [[['si_consignee_name', 'Consignee', 1, 'ta'], ['si_consignee_addr', 'Address (printed on B/L)', 0, 'ta'], ['si_to_order', 'To order (e.g. TO ORDER OF SHIPPER)']], [['si_notify_name', 'Notify party', 0, 'ta'], ['si_notify_addr', 'Address (printed on B/L)', 0, 'ta']], [['si_shipper_ref', "Shipper's reference number"], ['si_forwarder_ref', "Forwarder's reference number"], ['si_itn', 'Transaction number (ITN / MRN / DU-E)'], ['si_bl_ref', 'B/L reference number']]] },
  { t: 'Transport', cols: [[['si_vessel', 'Vessel', 1], ['si_origin', 'Origin (place of carrier receipt)'], ['si_pol', 'Port of load', 1], ['si_pod', 'Port of discharge', 1], ['si_dest', 'Destination (place of carrier delivery)']], [['si_voyage', 'Voyage'], ['si_origin_print', 'Print on B/L as'], ['si_pol_print', 'Print on B/L as'], ['si_pod_print', 'Print on B/L as'], ['si_dest_print', 'Print on B/L as']], [['si_imo', 'IMO number'], ['si_move', 'Move type', 1, 'sel', SI_MOVE], ['si_shipment_type', 'Shipment type', 0, 'sel', ['FCL (Full Container Load)', 'LCL (Less than Container Load)', 'Break Bulk', 'Roll On Roll Off']]]] },
  { t: 'Customs compliance', cols: [[['si_shipper_tax', 'Shipper government tax ID'], ['si_ics2', 'ICS2 — goods delivered to', 1, 'sel', ['EU, Norway, Northern Ireland or Switzerland', 'United States, Canada, Mexico or Puerto Rico', 'United Arab Emirates', 'Other countries']]], [['si_consignee_tax', 'Consignee government tax ID (USCI)'], ['si_house_bills', 'Have house bill(s) been issued?', 1]], [['si_notify_tax', 'Notify party government tax ID'], ['si_pcin', 'PCIN (India)'], ['si_csn', 'CSN (India)'], ['si_acid', 'ACID / MCIN (Egypt / Lebanon)']]] },
  { t: 'Particulars — cargo (applies to each container)', cols: [[['si_pkgs', 'Package count (outermost)', 1], ['si_pkg_type', 'Package type', 1], ['si_pkg_print', 'Print on B/L as']], [['si_hs', 'HS code'], ['si_scheduleb', 'Schedule B number'], ['si_ncm', 'NCM code(s) (Brazil)'], ['si_cus', 'CUS code']], [['si_description', 'Cargo description', 1, 'ta'], ['si_marks', 'Marks & numbers', 0, 'ta']]] },
  { t: 'Control totals', cols: [[['si_total_ctr', 'Total number of containers'], ['si_total_pkgs', 'Total number of packages']], [['si_total_kg', 'Total shipment weight (KGS)'], ['si_total_cbm', 'Total shipment volume (CBM)']]] },
  { t: "Shipper's declared value & freight charges", cols: [[['si_currency', 'Currency type'], ['si_declared', "Shipper's declared value"]], [['si_charge_type', 'Charge type', 1, 'sel', CHARGE_TYPES], ['si_freight_term', 'Freight term', 1, 'sel', ['Prepaid', 'Collect']]], [['si_payer', 'Payer', 1, 'sel', ['Forwarder', 'Shipper', 'Consignee', 'Main notify party']], ['si_pay_location', 'Payment location']]] },
  { t: 'Documentation & B/L print instructions', cols: [[['si_clauses', 'Clauses (one per line)', 0, 'ta'], ['si_user_clauses', 'User defined clauses', 0, 'ta']], [['si_release_office', 'B/L release office'], ['si_release_print', 'Print on B/L as'], ['si_issue_date', 'Requested date of issue', 0, 'date']], [['si_bl_type', 'B/L type', 0, 'sel', ['Seaway/Express', 'Original', 'House Bill']], ['si_freighted', 'Freighted copies'], ['si_unfreighted', 'Unfreighted copies'], ['si_comments', 'B/L comments (to carrier, not printed)', 0, 'ta']]] },
  { t: 'Notification emails & SI name', cols: [[['si_req_emails', 'SI requestor emails (carrier SI communication)']], [['si_partner_emails', 'Partner notification emails']], [['si_name', 'SI name', 1]]] }
];
function siDoc(o) {
  const v = k => siVal(o, k), sec = SI_SECTIONS.map(s => ({ title: s.t, cols: s.cols.map(col => col.map(([k, l, req]) => [l, v(k), req])) }));
  const ctrRows = totals(o).list.map((c, i) => [String(i + 1), ctrClean(c.no), CTYPE[String(c.type || '').replace(/\s|'/g, '').toUpperCase()] || c.type || '', c.supplier || 'Carrier Supplied', c.seal || '', c.shipper_seal || '', `${c.pkgs || ''} ${v('si_pkg_type')}`, c.kg ? (+c.kg).toFixed(3) + ' KGS' : '', c.cbm ? c.cbm + ' CBM' : '', c.tare ? c.tare + ' KGS' : '', c.wood || '']);
  sec.splice(5, 0, { title: 'Particulars — containers', table: { head: ['#', 'Container number', 'Container type', 'Supplier', 'Carrier seal', 'Shipper seal', 'Packages', 'Gross weight', 'Volume', 'Tare', 'Wood declaration'], rows: ctrRows.length ? ctrRows : [['', '', '', '', '', '', '', '', '', '', '']] } });
  return { title: 'Shipping Instructions — Master B/L', sub: `SI requestor: ${UP(S.company)} · ${v('si_carrier') || 'Carrier'} booking ${v('si_booking') || '—'} · MGL Ref ${o.ref || '—'} · HBL ${(o.hbl_no || hblNo(o)).replace(/\s+/g, '')} · ${fmtD(today())}`, sections: sec, footer: `${UP(S.company)} · Shipping instruction for INTTRA / carrier submission · ${v('si_name')}` };
}

/* ======================= checks (built-in AI) ======================= */
function checks(o) {
  const I = [], add = (lv, msg, k, tab) => I.push({ lv, msg, k, tab }), t = totals(o), f = o.f, draft = o.status === 'Draft';
  [['shipper', 'Shipper / exporter'], ['consignee', 'Consignee'], ['notify', 'Notify party'], ['carrier', 'Carrier'], ['carrier_bkg', 'Carrier booking no.'], ['vessel', 'Vessel'], ['voyage', 'Voyage'], ['pol', 'Port of loading'], ['pod', 'Port of discharge'], ['description', 'Cargo description']].forEach(([k, l]) => { if (!String(f[k] || '').trim()) add(draft ? 'w' : 'e', `${l} is missing`, k, 'data'); });
  if (!o.ref) add('w', 'MGL Ref not set — the file will not link to the job', 'ref', 'data');
  if (f.shipment_type !== 'LCL' && !t.units) add('e', 'No containers entered', 'ctr', 'data');
  const seen = {}; t.list.forEach((c, i) => { const n = ctrClean(c.no); if (!n) add('e', `Container line ${i + 1}: number missing`, 'ctr', 'data'); else { const r = ctrCheck(n); if (r && !r.ok) add('e', `Container ${n}: ${r.msg}`, 'ctr', 'data'); if (seen[n]) add('e', `Container ${n} listed twice`, 'ctr', 'data'); seen[n] = 1; }
    if (!c.seal) add(draft ? 'w' : 'e', `Container ${n || i + 1}: seal number missing`, 'ctr', 'data'); if (!num(c.pkgs)) add('w', `Container ${n || i + 1}: packages missing`, 'ctr', 'data'); if (!num(c.kg)) add('e', `Container ${n || i + 1}: gross weight missing`, 'ctr', 'data');
    const sz = /^(20|40|45)/.exec(String(c.type || '').replace(/\D/g, '').slice(0, 2)) ? String(c.type).replace(/\D/g, '').slice(0, 2) : null; if (sz && num(c.kg) > PAYLOAD[sz]) add('w', `Container ${n}: ${num(c.kg)} kg exceeds typical ${sz}' payload (${PAYLOAD[sz]} kg)`, 'ctr', 'data');
    const cap = /HC|HQ/i.test(c.type || '') ? MAXCBM['40 HC'] : MAXCBM[sz]; if (cap && num(c.cbm) > cap) add('w', `Container ${n}: ${num(c.cbm)} CBM exceeds ${c.type} capacity (~${cap})`, 'ctr', 'data');
    if (num(c.vgm) && num(c.kg) && num(c.vgm) < num(c.kg)) add('e', `Container ${n}: VGM is less than cargo gross weight`, 'ctr', 'data'); });
  if (t.net && t.kg && t.net > t.kg) add('e', `Net weight ${kg(t.net)} is more than gross ${kg(t.kg)}`, 'net_kg', 'data');
  if (f.itn && !/^X\d{14}$/i.test(String(f.itn).replace(/\s/g, ''))) add('e', 'ITN format is X + 14 digits (e.g. X20261119929456)', 'itn', 'data');
  if (!f.itn && !f.aes_exemption) add(draft ? 'w' : 'e', 'ITN / AES number missing (or enter the AES exemption, e.g. NOEEI 30.37(a))', 'itn', 'data');
  if (f.hs_code && !/^\d{4}(\.?\d{2}){1,3}$/.test(String(f.hs_code).replace(/\s/g, ''))) add('w', 'HS code should be 6–10 digits', 'hs_code', 'data');
  if (f.schedule_b && String(f.schedule_b).replace(/\D/g, '').length !== 10) add('w', 'Schedule B number has 10 digits', 'schedule_b', 'data');
  if (f.description && VAGUE.test(f.description) && String(f.description).split(/\s+/).length < 5) add('w', 'Cargo description looks too general for customs (AMS / CBP / destination) — state what the goods are', 'description', 'data');
  if (/CHINA|CN[A-Z]{3}|SHANGHAI|NINGBO|QINGDAO|TIANJIN|XINGANG|SHENZHEN|XIAMEN|DALIAN/i.test(f.pod + ' ' + f.final_dest)) {
    const usci = s => /\b[0-9A-HJ-NPQRTUWXY]{18}\b/.test(String(s || '')); if (!usci(f.consignee_tax) && !usci(f.consignee)) add('e', 'China manifest: consignee USCI (18-character company code) is required', 'consignee_tax', 'data');
    if (!/SAME AS CONSIGNEE/i.test(f.notify || '') && !usci(f.notify_tax) && !usci(f.notify)) add('w', 'China manifest: notify party USCI / company code needed', 'notify_tax', 'data'); }
  if (/^TO ORDER/i.test(firstLine(f.consignee)) && !String(f.notify || '').trim()) add('e', '“To order” consignee needs a notify party', 'notify', 'data');
  if (/^SD|^DOOR/i.test(f.type_of_move || '') && !f.place_of_receipt) add('w', 'Store-door move — enter the place of receipt', 'place_of_receipt', 'data');
  if (EU.test(f.pod + ' ' + f.final_dest) && siVal(o, 'si_ics2') !== 'EU, Norway, Northern Ireland or Switzerland') add('e', 'EU destination — ICS2 answer must be “EU, Norway, Northern Ireland or Switzerland”', 'si_ics2', 'si');
  if (f.doc_cutoff && ['Draft'].includes(o.status)) { const h = hoursTo(f.doc_cutoff); if (h != null && h < 0) add('e', `SI / documentation cut-off passed (${fmtD(f.doc_cutoff)})`, 'doc_cutoff', 'data'); else if (h != null && h < 48) add('w', `SI cut-off in ${Math.round(h)} h — submit to the carrier`, 'doc_cutoff', 'data'); }
  // MBL vs HBL consistency (overrides in the SI must not drift from the shipment)
  [['si_vessel', 'vessel'], ['si_voyage', 'voyage'], ['si_pol', 'pol'], ['si_pod', 'pod']].forEach(([s, k]) => { if (o.si[s] != null && UP(o.si[s]).trim() !== UP(f[k]).trim()) add('w', `Master SI ${s.replace('si_', '').toUpperCase()} “${o.si[s]}” differs from the HBL (“${f[k] || '—'}”)`, s, 'si'); });
  if (o.si.si_total_kg != null && t.kg && Math.abs(num(o.si.si_total_kg) - t.kg) > 0.5) add('e', 'Master SI total weight differs from the containers', 'si_total_kg', 'si');
  if (o.si.si_total_pkgs != null && t.pkgs && num(o.si.si_total_pkgs) !== t.pkgs) add('e', 'Master SI package total differs from the containers', 'si_total_pkgs', 'si');
  BLR.overflow(hblVals(o)).forEach(x => add('w', `HBL: “${x.label}” has ${x.lines} lines — the box holds ${x.max}; shorten or move text to an attached rider`, x.key, 'hbl'));
  const dup = list().filter(x => x.id !== o.id && x.status !== 'Cancelled' && (x.hbl_no || '').replace(/\s/g, '') && (x.hbl_no || '').replace(/\s/g, '') === (o.hbl_no || '').replace(/\s/g, '')); if (dup.length) add('e', `HBL number already used on another file`, 'hbl_no', 'data');
  if (o.status === 'Released' && !o.mbl_no) add('w', 'Released without a master B/L number recorded', 'mbl_no', 'data');
  return I;
}

/* ======================= paste → extract (built-in AI) ======================= */
function extractLocal(text) {
  const T = String(text || ''), f = {}, ctr = [];
  const block = (labels) => { const re = new RegExp(`(?:^|\\n)\\s*(?:${labels})\\s*(?:\\(.*?\\))?\\s*[:\\-]?\\s*\\n?([\\s\\S]*?)(?=\\n\\s*\\n|\\n\\s*(?:shipper|exporter|consignee|consigned to|notify|forwarding agent|vessel|port of|place of|booking|description|marks|container|gross|net|hs code|itn|aes)\\b|$)`, 'i'); const m = re.exec(T); return m ? m[1].trim().split('\n').map(s => s.trim()).filter(Boolean).slice(0, 7).join('\n') : ''; };
  const one = (re, k, fx = x => x.trim()) => { const m = re.exec(T); if (m && m[1] && !f[k]) f[k] = fx(m[1]); };
  f.shipper = block('shipper\\s*/\\s*exporter|shipper|exporter'); f.consignee = block('consignee|consigned to'); f.notify = block('notify party|notify'); f.delivery_agent = block('destination agent|delivery agent|for cargo release(?: please)? contact');
  one(/(?:booking|bkg)\s*(?:no\.?|number|#)?\s*[:#]\s*([A-Z0-9-]*\d[A-Z0-9-]{4,20})/i, 'carrier_bkg');
  { const m = /vessel\s*\/\s*voy(?:age)?\.?\s*[:\-]?\s*([A-Z][A-Z0-9 .'-]{2,30}?)\s*\/\s*([A-Z0-9]{2,10})\b/i.exec(T); if (m) { f.vessel = UP(m[1].trim()); f.voyage = UP(m[2]); } }
  one(/vessel(?:\s*name)?\s*[:\-]\s*([A-Z][A-Z0-9 .'-]{2,30}?)(?=\s*(?:\/|voy|\n|,|$))/i, 'vessel', UP); one(/\bvoy(?:age)?(?:\s*no\.?)?\s*[:\-#]\s*([A-Z0-9]{2,10})/i, 'voyage', UP);
  const PLACE = '([^\\n;]{3,50}?)(?=\\s{2,}|\\t|\\s+(?:POD|POL|port of|final|place)\\b|\\n|$)';
  one(new RegExp('(?:port\\s*of\\s*load(?:ing)?|\\bPOL\\b)\\s*[:\\-]\\s*' + PLACE, 'i'), 'pol', UP); one(new RegExp('(?:port\\s*of\\s*discharge|\\bPOD\\b|port\\s*of\\s*unloading)\\s*[:\\-]\\s*' + PLACE, 'i'), 'pod', UP);
  one(/place\s*of\s*receipt\s*[:\-]\s*([^\n;]{3,50})/i, 'place_of_receipt', UP); one(/(?:final\s*destination|place\s*of\s*delivery)\s*[:\-]\s*([^\n;]{3,50})/i, 'final_dest', UP);
  one(/\b(X\d{14})\b/i, 'itn', UP); one(/\b(?:HS|HTS)\s*(?:code)?\s*[:#]?\s*(\d{4}\.?\d{2}(?:\.?\d{2,4})?)/i, 'hs_code'); one(/schedule\s*b\s*(?:no\.?|number)?\s*[:#]?\s*([\d.]{10,13})/i, 'schedule_b');
  one(/net\s*(?:weight|wt)\.?\s*[:\-]?\s*([\d,]+\.?\d*)\s*(?:kgs?|kilos)/i, 'net_kg', v => v.replace(/,/g, '')); one(/\bUSCI\s*[:#]?\s*([0-9A-Z]{18})/i, 'consignee_tax', UP); one(/\b(?:EIN|IRS)\s*(?:no\.?|#)?\s*[:#]?\s*(\d{2}-?\d{7})/i, 'shipper_tax');
  one(/(?:description of goods|commodity|description)\s*[:\-]\s*([^\n]{3,120})/i, 'description', UP); one(/(?:type of move|move type|service)\s*[:\-]\s*((?:SD|CY|CFS|DOOR|PORT)[\/ A-Z-]{0,12})/i, 'type_of_move', UP);
  const CAR = ['CMA CGM', 'MSC', 'Maersk', 'Hapag-Lloyd', 'ONE', 'Evergreen', 'COSCO', 'OOCL', 'Yang Ming', 'HMM', 'ZIM', 'Wallenius Wilhelmsen', 'Höegh Autoliners', 'Grimaldi', 'Crowley', 'Seaboard', 'King Ocean']; const car = CAR.find(c => new RegExp('\\b' + c.replace(/[-]/g, '[- ]?') + '\\b', 'i').test(T)); if (car) f.carrier = car;
  let m; const re = /\b([A-Z]{3}[UJZ])\s?-?(\d{6})\s?-?(\d)\b/g, seenC = new Set();
  while ((m = re.exec(T))) { const c = m[1] + m[2] + m[3]; if (seenC.has(c)) continue; seenC.add(c); const tail = T.slice(m.index, m.index + 160);
    const st = /\b(20|40|45)\s*'?\s*(GP|DV|DC|HC|HQ|RF|RH|OT|FR|ST)\b/i.exec(tail), seal = /seal\s*(?:no\.?|#)?\s*[:\-#]?\s*([A-Z0-9-]{5,15})/i.exec(tail), w = /([\d,]+\.\d+|\d{3,6})\s*(?:kgs?|kilos)/i.exec(tail), cb = /([\d.]+)\s*(?:cbm|m3)/i.exec(tail), p = /(\d+)\s*(?:pcs|pieces|pkgs|packages|cartons|ctns|pallets|plts|bundles|rolls|drums|bags)/i.exec(tail);
    ctr.push({ no: c, type: st ? st[1] + st[2].toUpperCase().replace('HQ', 'HC').replace(/DV|DC|ST/, 'GP') : '', seal: seal ? seal[1] : '', kg: w ? w[1].replace(/,/g, '') : '', cbm: cb ? cb[1] : '', pkgs: p ? p[1] : '' }); }
  if (!ctr.length) { const gw = /gross\s*(?:weight|wt)\.?\s*[:\-]?\s*([\d,]+\.?\d*)\s*(?:kgs?|kilos)/i.exec(T), cb = /([\d.]+)\s*(?:cbm|m3)/i.exec(T), pk = /(\d+)\s*(pcs|pieces|pkgs|packages|cartons|pallets|bundles|rolls)/i.exec(T); if (gw || pk) ctr.push({ no: '', type: '', seal: '', kg: gw ? gw[1].replace(/,/g, '') : '', cbm: cb ? cb[1] : '', pkgs: pk ? pk[1] : '' }); }
  const pk = /\d+\s*(pcs|pieces|pkgs|packages|cartons|ctns|pallets|plts|bundles|rolls|drums|bags|crates|cases)\b/i.exec(T); if (pk) f.pkg_type = UP({ pcs: 'pieces', ctns: 'cartons', plts: 'pallets', pkgs: 'packages' }[pk[1].toLowerCase()] || pk[1]);
  Object.keys(f).forEach(k => { if (!f[k]) delete f[k]; });
  return { fields: f, ctr };
}

/* ======================= links: booking / dock receipt / CRM ======================= */
const crmOrgs = () => Object.values(LS.get('mgl_crm_orgs', {})).filter(o => o && o.name && !o.deleted);
function partyBlock(o) { const city = [o.city, [o.state, o.postal].filter(Boolean).join(' ')].filter(Boolean).join(', '); return UP([o.name, o.address, [city, o.country].filter(Boolean).join(', ')].filter(Boolean).join('\n')); }
async function bookingList() { let items = []; if (apiOn()) { try { items = (await api('GET', '/bookings')).items.map(x => x.record); } catch (e) {} } const seen = new Set(items.map(b => b && b.ref)); Object.values(LS.get('mgl_bookings', {})).forEach(b => { if (b && !seen.has(b.ref)) items.push(b); }); return items.filter(b => b && b.ref && b.form).sort((a, b) => String(b.ref).localeCompare(a.ref)); }
async function drList() { let items = []; if (apiOn()) { try { items = (await api('GET', '/dr')).items.map(x => x.record); } catch (e) {} } const seen = new Set(items.map(d => d && d.id)); Object.values(LS.get('mgl_dock_receipts', {})).forEach(d => { if (d && !seen.has(d.id)) items.push(d); }); return items.filter(Boolean); }
function fromBooking(b) {
  const d = b.form || {}, conf = Object.entries(b.req || {}).find(([, q]) => q.status === 'Confirmed'), q = conf ? conf[1] : {}, cid = conf ? conf[0] : (d.carriers || [])[0] || '';
  const vv = String(q.vessel || d.vessel || ''), vm = /^(.*?)(?:\s*(?:\/|v\.|voy\.?)\s*([A-Z0-9]+))?$/i.exec(vv) || [];
  const f = { shipper: UP(d.shipper || ''), consignee: UP(d.consignee || ''), notify: UP(d.notify || ''), carrier: cid ? (cid.length <= 4 ? cid.toUpperCase() : cid.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())) : '', carrier_bkg: q.bkg_no || d.carrier_bkg || '',
    vessel: UP((vm[1] || '').trim()), voyage: UP(vm[2] || d.voyage || ''), place_of_receipt: UP(d.receipt || ''), pol: UP(d.pol || ''), pod: UP(d.pod || ''), final_dest: UP(d.delivery || ''), etd: q.etd || d.etd || '',
    description: UP(((d.cargo || [])[0] || {}).desc || d.commodity || ''), hs_code: ((d.cargo || [])[0] || {}).hs || '', shipment_type: d.mode === 'LCL' ? 'LCL' : 'FCL' };
  const ctr = []; (d.containers || []).forEach(c => { const n = Math.max(1, Math.min(30, parseInt(c.qty, 10) || 1)), st = /\((\w+)\)/.exec(c.type || ''); for (let i = 0; i < n; i++) ctr.push({ no: '', type: st ? st[1] : c.type || '', seal: '', pkgs: '', kg: '', cbm: '' }); });
  return { f: Object.fromEntries(Object.entries(f).filter(([, v]) => v)), ctr };
}
function fromDR(r) {
  const f = r.f || {}, rows = (r.rows || []).filter(x => x && Object.values(x).some(Boolean)), out = { vessel: UP(f.vessel || ''), voyage: UP(f.voyage || ''), carrier_bkg: f.booking_no || '', pol: UP(f.pol || ''), pod: UP(f.pod || ''), final_dest: UP(f.final_destination || ''), itn: UP(f.itn || ''), loading_pier: UP(f.loading_pier || f.roro_terminal || ''), doc_cutoff: f.doc_cutoff || '', carrier: f.carrier || '', place_of_receipt: UP(f.place_of_receipt || '') };
  let ctr = []; if (r.kind === 'container') ctr = rows.map(x => ({ no: ctrClean(x.container_no), type: String(x.size_type || '').replace(/\s/g, ''), seal: x.seal_no || '', pkgs: x.pkgs || '', kg: x.gross_kg || '', cbm: x.volume_cbm || '', vgm: x.vgm_kg || '' }));
  else if (r.kind === 'vehicle' && f.container_no) ctr = [{ no: ctrClean(f.container_no), type: String(f.size_type || '').replace(/\s/g, ''), seal: f.seal_no || '', pkgs: String(rows.length), kg: String(rows.reduce((a, x) => a + (num(x.weight_kg) || 0), 0) || ''), cbm: '', vgm: f.vgm_kg || '' }];
  const desc = r.kind !== 'container' && rows.length ? rows.map(x => UP([x.year, x.make || x.make_model, x.model, 'VIN ' + (x.vin || '')].filter(Boolean).join(' '))).join('\n') : '';
  return { f: Object.fromEntries(Object.entries(out).filter(([, v]) => v)), ctr, desc };
}

/* ======================= rendering ======================= */
function show(v) { if (view === 'edit' && v !== 'edit') save(true); view = v; $$('[data-view]').forEach(s => s.hidden = s.dataset.view !== v); $$('.nav a').forEach(a => a.classList.toggle('act', a.dataset.nav === v || (v === 'edit' && a.dataset.nav === 'list'))); document.body.classList.toggle('editing', v === 'edit'); if (v === 'dash') renderDash(); if (v === 'list') renderList(); if (v === 'edit') renderEditor(); if (v === 'settings') renderSettings(); window.scrollTo(0, 0); renderAside(); }
function updateCounts() { const L = list(); $('#cnt-list').textContent = L.filter(o => !['Released', 'Cancelled'].includes(o.status)).length; const due = L.filter(o => o.status === 'Draft' && o.f.doc_cutoff && hoursTo(o.f.doc_cutoff) < 48).length; const el = $('#cnt-due'); el.hidden = !due; el.textContent = due; }
function renderDash() {
  const L = list(), open = L.filter(o => !['Released', 'Cancelled'].includes(o.status)), wk = Date.now() - 7 * 864e5;
  const siDue = open.filter(o => o.status === 'Draft' && o.f.doc_cutoff && hoursTo(o.f.doc_cutoff) < 72).sort((a, b) => String(a.f.doc_cutoff).localeCompare(b.f.doc_cutoff));
  const err = open.map(o => ({ o, e: checks(o).filter(i => i.lv === 'e') })).filter(x => x.e.length);
  $('#d-kpis').innerHTML = [['Open B/L files', open.length, ''], ['SI due < 72 h', siDue.length, siDue.some(o => hoursTo(o.f.doc_cutoff) < 24) ? 'badk' : siDue.length ? 'warnk' : ''], ['MBL drafts to check', L.filter(o => o.status === 'MBL draft received').length, ''], ['HBL awaiting customer', L.filter(o => o.status === 'HBL draft sent').length, ''], ['Released (7 days)', L.filter(o => o.status === 'Released' && (o.events || []).some(e => e.status === 'Released' && new Date(e.at) > wk)).length, ''], ['Files with errors', err.length, err.length ? 'badk' : '']].map(([l, v, c]) => `<div class="kpi ${c}"><small>${l}</small><strong>${v}</strong></div>`).join('');
  $('#d-pipe').innerHTML = STATUSES.map(s => `<button class="stage" data-filter-status="${esc(s)}"><strong>${L.filter(o => o.status === s).length}</strong><span>${pill(s)}</span></button>`).join('<span class="arr">›</span>');
  $('#d-due').innerHTML = siDue.length ? `<table class="rp"><thead><tr><th>SI cut-off</th><th>HBL no.</th><th>Shipper</th><th>Carrier / booking</th><th>Vessel</th></tr></thead><tbody>${siDue.map(o => { const h = hoursTo(o.f.doc_cutoff); return `<tr data-open="${esc(o.id)}" class="${h < 0 ? 'late' : h < 24 ? 'soon' : ''}"><td><b>${h < 0 ? Math.round(-h) + ' h ago' : 'in ' + Math.round(h) + ' h'}</b><br><small>${fmtTS(toDate(o.f.doc_cutoff))}</small></td><td class="mono"><a>${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a></td><td>${esc(firstLine(o.f.shipper))}</td><td>${esc(o.f.carrier || '')} ${esc(o.f.carrier_bkg || '')}</td><td>${esc([o.f.vessel, o.f.voyage].filter(Boolean).join(' '))}</td></tr>`; }).join('')}</tbody></table>` : '<p class="hint">No SI cut-offs in the next 72 hours. 👍</p>';
  $('#d-issues').innerHTML = err.length ? err.slice(0, 10).map(x => `<div class="iss e"><b>!</b><div><a data-open="${esc(x.o.id)}">${esc((x.o.hbl_no || hblNo(x.o)).replace(/\s+/g, ''))}</a> · ${esc(firstLine(x.o.f.shipper))}<br><small>${x.e.slice(0, 3).map(i => esc(i.msg)).join(' · ')}${x.e.length > 3 ? ` · +${x.e.length - 3}` : ''}</small></div></div>`).join('') : '<p class="hint">No blocking errors on open files.</p>';
  $('#d-recent').innerHTML = L.length ? `<table class="rp"><tbody>${L.sort((a, b) => String(b.updated).localeCompare(a.updated)).slice(0, 8).map(o => `<tr data-open="${esc(o.id)}"><td class="mono"><a>${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a></td><td>${esc(firstLine(o.f.shipper))}</td><td>${esc(o.f.carrier || '')}</td><td>${pill(o.status)}</td><td class="hint">${fmtTS(o.updated)}</td></tr>`).join('')}</tbody></table>` : `<div class="empty"><b>No B/L files yet.</b><p>Start from a booking, paste the shipper's instructions, or start blank.</p><button class="btn btn-p" data-act="new">＋ New B/L file</button></div>`;
}
function filtered() {
  const q = ($('#f-q').value || '').toLowerCase().trim(), st = $('#f-status').value;
  let L = list().filter(o => !st || (st === 'open' ? !['Released', 'Cancelled'].includes(o.status) : o.status === st));
  if (q) L = L.filter(o => [o.hbl_no, o.mbl_no, o.ref, o.status, ...Object.values(o.f || {}), ...(o.ctr || []).flatMap(c => [c.no, c.seal])].join(' ').toLowerCase().includes(q));
  const key = o => sortK === 'cutoff' ? o.f.doc_cutoff || '9999' : sortK === 'hbl' ? o.hbl_no || '' : sortK === 'status' ? STATUSES.indexOf(o.status) : sortK === 'shipper' ? firstLine(o.f.shipper) : o.updated;
  return L.sort((a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * sortD; });
}
function renderList() {
  const L = filtered();
  $('#rbody').innerHTML = L.length ? L.map(o => { const t = totals(o), e = checks(o).filter(i => i.lv === 'e').length, h = o.f.doc_cutoff && o.status === 'Draft' ? hoursTo(o.f.doc_cutoff) : null;
    return `<tr data-open="${esc(o.id)}"><td class="mono"><a>${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a>${PENDING.has(o.id) ? ' <small title="Waiting to sync">⟳</small>' : ''}</td><td class="mono">${esc(o.mbl_no || '')}</td><td>${pill(o.status)}</td><td class="mono">${esc(o.ref || '')}</td><td class="ell">${esc(firstLine(o.f.shipper))}</td><td class="ell">${esc(firstLine(o.f.consignee))}</td><td>${esc(o.f.carrier || '')}<br><small class="hint">${esc(o.f.carrier_bkg || '')}</small></td><td>${esc([o.f.vessel, o.f.voyage].filter(Boolean).join(' '))}</td><td>${esc(o.f.pod || '')}</td><td class="n">${t.units}</td><td class="${h != null && h < 0 ? 'late' : h != null && h < 48 ? 'soon' : ''}">${o.f.doc_cutoff ? fmtD(o.f.doc_cutoff) : ''}</td><td>${esc(o.f.release_type || '')}</td><td>${e ? `<span class="pill bad">${e}</span>` : '<span class="pill ok">✓</span>'}</td></tr>`; }).join('')
    : `<tr><td colspan="13"><div class="empty"><b>No B/L files match.</b></div></td></tr>`;
  $('#r-count').textContent = `${L.length} of ${list().length}`;
}
/* ---------- editor ---------- */
const DATA_SECTIONS = [
  { t: 'Parties (as on the House B/L)', n: '1', fields: [['shipper', 'Shipper / exporter (name & address)', 6, 'ta', 'crm'], ['consignee', 'Consigned to', 6, 'ta', 'crm'], ['notify', 'Notify party / intermediate consignee', 6, 'ta', 'crm'], ['delivery_agent', 'Destination agent — “for cargo release please contact”', 6, 'ta', 'crm'], ['shipper_tax', 'Shipper EIN / tax ID', 3], ['consignee_tax', 'Consignee tax ID (USCI for China)', 3], ['notify_tax', 'Notify tax ID', 3], ['shipper_ref', "Shipper's reference", 3], ['forwarding_agent', 'Forwarding agent (MGL)', 12, 'ta']] },
  { t: 'Carrier, booking & routing', n: '2', btn: '<button class="btn btn-s" data-act="from-booking">⚓ Fill from booking</button> <button class="btn btn-s" data-act="from-dr">🧾 Fill from dock receipt</button>', fields: [['carrier', 'Carrier (ocean line)', 3, 'carrier'], ['carrier_bkg', 'Carrier booking no.', 3], ['document_no', 'Document number (HBL box)', 3], ['export_refs', 'Export references', 3], ['precarriage', 'Pre-carriage by', 3], ['place_of_receipt', 'Place of receipt', 3], ['place_of_acceptance', 'Place of acceptance', 3], ['type_of_move', 'Type of move', 3, 'move'], ['vessel', 'Vessel', 3], ['voyage', 'Voyage', 2], ['imo', 'IMO', 1], ['etd', 'ETD', 2, 'date'], ['doc_cutoff', 'SI / doc cut-off', 2, 'datetime'], ['pol', 'Port of loading', 3], ['loading_pier', 'Loading pier / terminal', 3], ['pod', 'Foreign port of unloading', 3], ['final_dest', 'Final destination', 3], ['transhipment', 'For transhipment to', 3], ['shipment_type', 'Shipment type', 3, 'sel', ['FCL', 'LCL', 'Break Bulk', 'RoRo']]] },
  { t: 'Containers', n: '3', containers: true },
  { t: 'Cargo & customs', n: '4', fields: [['description', 'Description of goods (as on B/L)', 8, 'ta'], ['marks', 'Additional marks & numbers', 4, 'ta'], ['pkg_type', 'Package type (outermost)', 3, 'pkg'], ['net_kg', 'Net weight (KGS)', 3, 'num'], ['hs_code', 'HS code', 3], ['schedule_b', 'Schedule B', 3], ['itn', 'ITN (AES)', 3], ['aes_exemption', 'or AES exemption', 3], ['declared_value', 'Declared value (HBL)', 2], ['currency', 'Currency', 1], ['ncm', 'NCM (Brazil)', 3]] },
  { t: 'Freight & issue', n: '5', fields: [['freight_term', 'Freight', 2, 'sel', ['PREPAID', 'COLLECT']], ['release_type', 'Release', 3, 'sel', ['Original', 'Telex release', 'Seaway/Express']], ['originals', 'No. of originals', 2, 'sel', ['1', '2', '3']], ['issue_date', 'Date of issue', 2, 'date'], ['issue_place', 'Place of issue', 3]], charges: true }
];
function inputFor(k, type, opts, v) {
  const a = `data-k="${k}" id="fld-${k}"`, val = v ?? '';
  if (type === 'ta') return `<textarea ${a} rows="${['forwarding_agent', 'marks'].includes(k) ? 3 : k === 'description' ? 4 : 4}">${esc(val)}</textarea>`;
  if (type === 'sel') return `<select ${a}>${opts.map(x => `<option ${String(val) === String(x) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  const typ = type === 'date' ? 'date' : type === 'datetime' ? 'datetime-local' : type === 'num' ? 'number' : 'text', vv = typ === 'date' ? String(val).slice(0, 10) : typ === 'datetime-local' ? String(val).slice(0, 16) : val;
  const list = { carrier: 'dl-carrier', move: 'dl-move', pkg: 'dl-pkg' }[type];
  return `<input ${a} type="${typ}" value="${esc(vv)}"${list ? ` list="${list}"` : ''}${typ === 'number' ? ' step="any"' : ''}>`;
}
function renderEditor() {
  const o = cur, t = totals(o);
  $('#e-no').textContent = (o.hbl_no || hblNo(o)).replace(/\s+/g, ''); $('#e-status').innerHTML = pill(o.status); $('#e-ref').value = o.ref || ''; $('#e-hbl').value = o.hbl_no || ''; $('#e-hbl').placeholder = hblNo(o); $('#e-mbl').value = o.mbl_no || '';
  $('#e-sub').textContent = [firstLine(o.f.shipper), o.f.carrier, o.f.carrier_bkg, [o.f.vessel, o.f.voyage].filter(Boolean).join(' '), [o.f.pol, o.f.pod].filter(Boolean).join(' → ')].filter(Boolean).join(' · ') || 'New B/L file';
  const nx = { Draft: ['SI submitted', '📤 Mark SI submitted'], 'SI submitted': ['MBL draft received', '📥 MBL draft received'], 'MBL draft received': ['MBL approved', '✓ Approve MBL draft'], 'MBL approved': ['HBL draft sent', '✉ HBL draft sent to customer'], 'HBL draft sent': ['HBL approved', '✓ Customer approved HBL'], 'HBL approved': ['Released', '🚢 Release HBL'] }[o.status];
  $('#e-next').hidden = !nx; if (nx) { $('#e-next').textContent = nx[1]; $('#e-next').dataset.to = nx[0]; }
  // data tab
  $('#t-data').innerHTML = DATA_SECTIONS.map(s => `<section class="card fsec"><h2><span class="num">${s.n}</span>${esc(s.t)}${s.btn ? `<span class="r">${s.btn}</span>` : ''}</h2>${s.containers ? ctrEditor(o) : ''}${s.fields ? `<div class="g12">${s.fields.map(([k, l, w, type, opt]) => `<label class="f" style="grid-column:span ${w}" data-f="${k}"><span>${esc(l)}</span>${inputFor(k, type, opt, o.f[k])}${opt === 'crm' ? `<input class="crmpick" data-crm-for="${k}" list="dl-crm" placeholder="🔎 Fill from CRM…">` : ''}</label>`).join('')}</div>` : ''}${s.charges ? chgEditor(o) : ''}</section>`).join('');
  renderSI(); renderHBL(); renderChecks(); renderHistory(); setTab(etab);
}
function ctrEditor(o) {
  const rows = o.ctr.length ? o.ctr : [{}], t = totals(o);
  return `<div class="tw"><table class="rp ted"><thead><tr><th>#</th><th>Container no.</th><th>Type</th><th>Seal no.</th><th class="n">Packages</th><th class="n">Gross kg</th><th class="n">CBM</th><th class="n">Tare kg</th><th class="n">VGM kg</th><th>Supplier</th><th></th></tr></thead><tbody>${rows.map((c, i) => `<tr><td class="n">${i + 1}</td><td><input class="tin mono" data-r="${i}" data-c="no" value="${esc(c.no || '')}" placeholder="OOCU9410650"></td><td><input class="tin" data-r="${i}" data-c="type" value="${esc(c.type || '')}" list="dl-size" style="width:80px"></td><td><input class="tin mono" data-r="${i}" data-c="seal" value="${esc(c.seal || '')}"></td>${['pkgs', 'kg', 'cbm', 'tare', 'vgm'].map(k => `<td><input class="tin n" type="number" step="any" data-r="${i}" data-c="${k}" value="${esc(c[k] ?? '')}"></td>`).join('')}<td><select class="tin" data-r="${i}" data-c="supplier"><option>Carrier Supplied</option><option ${c.supplier === 'Shipper Supplied' ? 'selected' : ''}>Shipper Supplied</option></select></td><td><button class="btn btn-g btn-s" data-act="ctr-del" data-r="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}</tbody>
<tfoot><tr><td></td><td colspan="3"><button class="btn btn-s" data-act="ctr-add">＋ Add container</button> <button class="btn btn-s" data-act="ctr-vgm" title="VGM = gross + tare (method 2)">Σ VGM = gross + tare</button></td><td class="n"><b>${t.pkgs || ''}</b></td><td class="n"><b>${t.kg ? kg(t.kg) : ''}</b></td><td class="n"><b>${t.cbm ? +t.cbm.toFixed(3) : ''}</b></td><td colspan="4" class="hint">${t.units} container(s)</td></tr></tfoot></table></div><div id="ctr-msg" class="rowmsg">${t.list.map(c => { const r = ctrCheck(c.no); return r && !r.ok ? `<span class="pill bad">${esc(ctrClean(c.no))}: ${esc(r.msg)}</span>` : ''; }).join(' ')}</div>`;
}
function chgEditor(o) {
  const rows = o.chg.length ? o.chg : [];
  return `<div class="bsub"><b>Freight / charges printed on the HBL</b> <span class="hint">(leave empty for “FREIGHT ${esc(o.f.freight_term || 'PREPAID')}” only — totals print as 0)</span>${rows.map((c, i) => `<div class="brow"><input class="tin" data-chg="${i}" data-ck="name" value="${esc(c.name || '')}" placeholder="e.g. OCEAN FREIGHT" style="flex:2"><input class="tin" type="number" step="any" data-chg="${i}" data-ck="prepaid" value="${esc(c.prepaid ?? '')}" placeholder="Prepaid"><input class="tin" type="number" step="any" data-chg="${i}" data-ck="collect" value="${esc(c.collect ?? '')}" placeholder="Collect"><button class="btn btn-g btn-s" data-act="chg-del" data-i="${i}">✕</button></div>`).join('')}<button class="btn btn-s" data-act="chg-add" style="align-self:flex-start">＋ Add charge line</button></div>`;
}
function renderSI() {
  const o = cur, auto = siAuto(o);
  $('#t-si-form').innerHTML = SI_SECTIONS.map((s, si) => `<section class="card fsec"><h2><span class="num">${si + 1}</span>${esc(s.t)}</h2><div class="sicols">${s.cols.map(col => `<div>${col.map(([k, l, req, type, opts]) => { const ov = o.si[k] != null, v = ov ? o.si[k] : auto[k];
    const inp = type === 'ta' ? `<textarea data-si="${k}" rows="${k === 'si_description' ? 5 : 3}">${esc(v)}</textarea>` : type === 'sel' ? `<select data-si="${k}">${(opts.includes(v) || !v ? opts : [v, ...opts]).map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` : `<input data-si="${k}" ${type === 'date' ? 'type="date"' : ''} value="${esc(v)}">`;
    return `<label class="f sif ${ov ? 'ov' : ''}"><span>${esc(l)}${req ? '<i class="req">*</i>' : ''}${ov ? ` <a class="reset" data-act="si-reset" data-k="${k}" title="Use the value from the shipment">↺ auto</a>` : ''}<button type="button" class="cp" data-copy="${k}" title="Copy for INTTRA">⧉</button></span>${inp}</label>`; }).join('')}</div>`).join('')}</div>${si === 4 ? siCtrTable(o) : ''}</section>`).join('');
}
function siCtrTable(o) { const d = siDoc(o).sections.find(s => s.table); return `<div class="tw" style="margin-top:10px"><table class="rp"><thead><tr>${d.table.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${d.table.rows.map(r => `<tr>${r.map(c => `<td class="mono">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="hint">Containers come from the Shipment data tab — edit them there so the Master and House B/L always match.</p>`; }
let hblPrevT;
function renderHBL() {
  clearTimeout(hblPrevT); hblPrevT = setTimeout(() => {
    const o = cur; if (!o) return; const v = hblVals(o), a = hblAuto(o), p = o.hbl.print || {};
    $('#hbl-doc').innerHTML = BLR.html(v, previewOpts(o)); fitDoc();
    $('#hbl-blocks').innerHTML = BLR.FIELDS.filter(f => !['charge_prepaid', 'charge_collect'].includes(f.key)).map(f => { const ov = o.hbl[f.key] != null; return `<label class="f hblf ${ov ? 'ov' : ''}" data-hf="${f.key}"><span>${esc(f.label)}${ov ? ` <a class="reset" data-act="hbl-reset" data-k="${f.key}">↺ auto</a>` : ''}<em class="hint">${f.n > 1 ? f.n + ' lines' : '1 line'}</em></span>${f.n > 1 ? `<textarea data-hk="${f.key}" rows="${Math.min(8, f.n)}">${esc(v[f.key])}</textarea>` : `<input data-hk="${f.key}" value="${esc(v[f.key])}">`}</label>`; }).join('');
    const pr = $('#hbl-print'); if (pr) { pr.querySelector('[data-p="copy"]').value = p.copy || 'DRAFT'; pr.querySelector('[data-p="logo"]').checked = p.logo !== undefined ? !!p.logo : !S.preprinted; pr.querySelector('[data-p="copies"]').value = p.copies ?? 0; }
  }, 50);
}
function previewOpts(o) { const p = o.hbl.print || {}, copy = p.copy || 'DRAFT'; return hblOpts(o, { fields: 1, logo: p.logo !== undefined ? !!p.logo : !S.preprinted, stamp: stampOf(copy, 1), watermark: copy === 'DRAFT' ? 'DRAFT' : copy === 'TELEX' ? 'TELEX RELEASED' : copy === 'EXPRESS' ? 'EXPRESS RELEASE' : '' }); }
const stampOf = (copy, i) => copy === 'ORIGINAL' ? (['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH'][i - 1] || '') + ' ORIGINAL' : copy === 'COPY' ? 'COPY — NON NEGOTIABLE' : copy === 'TELEX' ? 'TELEX RELEASED' : copy === 'EXPRESS' ? 'EXPRESS RELEASE' : copy === 'DRAFT' ? 'DRAFT' : '';
function hblPages(o, forPrint) {
  const p = o.hbl.print || {}, copy = p.copy || 'DRAFT', v = hblVals(o), logo = p.logo !== undefined ? !!p.logo : !S.preprinted, pages = [];
  const wm = copy === 'DRAFT' ? 'DRAFT' : copy === 'TELEX' ? 'TELEX RELEASED' : copy === 'EXPRESS' ? 'EXPRESS RELEASE' : '';
  if (copy === 'ORIGINAL') { const n = +F(o, 'originals') || 3; for (let i = 1; i <= n; i++) pages.push({ vals: v, opts: { stamp: stampOf('ORIGINAL', i), logo, sheetName: `Original ${i}` } }); for (let i = 1; i <= (+p.copies || 0); i++) pages.push({ vals: v, opts: { stamp: 'COPY — NON NEGOTIABLE', logo, sheetName: `Copy ${i}` } }); }
  else pages.push({ vals: v, opts: { stamp: stampOf(copy), watermark: wm, logo } });
  return pages;
}
function fitDoc() { const box = $('#hbl-doc'), sh = box?.firstElementChild; if (!sh) return; const W = box.clientWidth - 2, s = Math.min(1.3, W / sh.offsetWidth); sh.style.transform = `scale(${s})`; sh.style.transformOrigin = '0 0'; box.style.height = sh.offsetHeight * s + 'px'; }
function setTab(t) { etab = t; $$('.etab').forEach(b => b.classList.toggle('act', b.dataset.etab === t)); $$('[data-tab]').forEach(p => p.hidden = p.dataset.tab !== t); if (t === 'hbl') setTimeout(fitDoc, 80); if (t === 'si') renderSIPreview(); }
function renderSIPreview() { const el = $('#t-si-prev'); if (el && !el.hidden) el.innerHTML = BLR.siHTML(siDoc(cur)); }
function renderChecks() {
  const I = checks(cur), e = I.filter(i => i.lv === 'e').length, w = I.filter(i => i.lv === 'w').length;
  $('#e-checks').innerHTML = I.length ? I.map(i => `<div class="iss ${i.lv}"><b>${i.lv === 'i' ? 'i' : '!'}</b><span>${esc(i.msg)}</span>${i.k ? `<a data-goto="${i.k}" data-gtab="${i.tab || 'data'}">Fix</a>` : ''}</div>`).join('') : '<div class="iss i"><b>✓</b><span>All checks passed — ready to submit the SI and issue the HBL.</span></div>';
  $('#e-chk-sum').innerHTML = e ? `<span class="pill bad">${e} error${e > 1 ? 's' : ''}</span>` : w ? `<span class="pill warn">${w} warning${w > 1 ? 's' : ''}</span>` : '<span class="pill ok">Ready</span>';
  $$('#t-data .f').forEach(el => el.classList.toggle('has-e', I.some(i => i.lv === 'e' && i.k === el.dataset.f)));
}
function renderHistory() { $('#e-hist').innerHTML = (cur.events || []).slice().reverse().map(e => `<div class="ev"><span>${pill(e.status)}</span><small>${fmtTS(e.at)}${e.by ? ' · ' + esc(e.by) : ''}${e.note ? ' — ' + esc(e.note) : ''}</small></div>`).join(''); }
function gotoField(k, tab) {
  if (k === 'hbl_no' || k === 'mbl_no' || k === 'ref') { $('#e-' + (k === 'ref' ? 'ref' : k === 'hbl_no' ? 'hbl' : 'mbl')).focus(); return; }
  setTab(tab || 'data'); const el = tab === 'si' ? $(`[data-si="${k}"]`) : tab === 'hbl' ? $(`[data-hk="${k}"]`) : k === 'ctr' ? $('#t-data .ted') : $(`#t-data [data-k="${k}"]`); if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => { (el.matches('input,textarea,select') ? el : el.querySelector('input'))?.focus(); }, 300);
  const lab = el.closest('.f'); if (lab) { lab.classList.add('flash'); setTimeout(() => lab.classList.remove('flash'), 1600); }
}
function renderAside() { $$('.aimode').forEach(p => { p.textContent = aiOn() ? 'AI + Built-in' : 'Built-in'; p.className = 'pill aimode ' + (aiOn() ? 'ai' : ''); }); $('#ai-edit').hidden = view !== 'edit'; }
function renderSettings() { $$('[data-s]').forEach(el => { const v = el.dataset.s.split('.').reduce((a, k) => a?.[k], S); if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; }); }

/* ======================= exports ======================= */
const fileBase = (o, kind) => `${kind}_${(o.hbl_no || hblNo(o)).replace(/\s+/g, '').replace(/[^\w.-]+/g, '-')}`;
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const blobB64 = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });
const hblO = o => ({ ...hblOpts(o), title: `House Bill of Lading ${(o.hbl_no || hblNo(o)).replace(/\s+/g, '')}`, offsetX: +S.offsetX * 2.835 || 0, offsetY: +S.offsetY * 2.835 || 0 });
function hblBlob(o, fmt) { const pages = hblPages(o); if (fmt === 'pdf') return BLR.pdf(pages, hblO(o)).output('blob'); if (fmt === 'docx') return BLR.docx(pages, hblO(o)); return BLR.xlsxHBL(pages, hblO(o)); }
function siContainerSheet(o) { const d = siDoc(o).sections.find(s => s.table), B = { l: ['thin', 'D2D8E2'], r: ['thin', 'D2D8E2'], t: ['thin', 'D2D8E2'], b: ['thin', 'D2D8E2'] }, cells = {}; d.table.head.forEach((h, c) => cells[`1,${c + 1}`] = { v: h, st: { b: 1, fill: 'E3E8F0', color: '1B3A6B', border: B } }); d.table.rows.forEach((r, i) => r.forEach((v, c) => cells[`${i + 2},${c + 1}`] = { v, st: { border: B, sz: 10 } })); return { name: 'Containers', cells, colsW: [5, 16, 18, 16, 14, 14, 14, 16, 12, 12, 16], grid: true, page: { landscape: true, paper: 1, fitH: 0 } }; }
function siBlob(o, fmt) { const d = siDoc(o); if (fmt === 'pdf') return BLR.siPDF(d).output('blob'); if (fmt === 'docx') return BLR.siDOCX(d); return BLR.siXLSX(d, [siContainerSheet(o)]); }
function exportDoc(kind, fmt) {
  try { const blob = kind === 'hbl' ? hblBlob(cur, fmt) : siBlob(cur, fmt); downloadBlob(blob, `${fileBase(cur, kind === 'hbl' ? 'HBL' : 'SI')}.${fmt}`); (cur.exports = cur.exports || []).push({ kind, fmt, at: new Date().toISOString(), by: S.me || '' }); save();
    toast(`${kind === 'hbl' ? 'House B/L' : 'Shipping instruction'} — ${fmt === 'docx' ? 'Word' : fmt === 'xlsx' ? 'Excel' : 'PDF'} downloaded`, 'ok'); } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'err'); }
}
function printHBL() { const url = URL.createObjectURL(hblBlob(cur, 'pdf')), w = window.open(url, '_blank'); if (!w) { downloadBlob(hblBlob(cur, 'pdf'), fileBase(cur, 'HBL') + '.pdf'); toast('Pop-up blocked — PDF downloaded; print it at 100% (Actual size)'); } }
function emlFile(to, cc, subject, text, files) {
  const b64 = str => btoa(unescape(encodeURIComponent(str))), wrap = s => s.replace(/.{1,76}/g, '$&\r\n'), B = 'MGL_' + Math.random().toString(36).slice(2), CT = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  return [`To: ${to.join(', ')}`, cc.length ? `Cc: ${cc.join(', ')}` : null, `Subject: =?UTF-8?B?${b64(subject)}?=`, 'X-Unsent: 1', 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`, '', `--${B}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(text)), ...files.flatMap(f => [`--${B}`, `Content-Type: ${CT[f.filename.split('.').pop()]}; name="${f.filename}"`, `Content-Disposition: attachment; filename="${f.filename}"`, 'Content-Transfer-Encoding: base64', '', wrap(f.base64)]), `--${B}--`, ''].filter(l => l !== null).join('\r\n');
}
function emailDialog(kind) {
  const o = cur, f = o.f, hb = (o.hbl_no || hblNo(o)).replace(/\s+/g, ''), t = totals(o);
  const crmE = (() => { const n = firstLine(f.shipper).toLowerCase(); const org = crmOrgs().find(x => x.name.toLowerCase() === n); return org ? ((org.contacts || []).find(c => c.primary)?.email || org.email || '') : ''; })();
  const ctrTxt = t.list.map(c => `  ${ctrClean(c.no)} / ${typeShort(c.type)} / SEAL ${c.seal || '—'} / ${c.pkgs || ''} ${UP(f.pkg_type || 'PKGS')} / ${kg(c.kg)} KGS`).join('\n');
  const subj = kind === 'si' ? `Shipping Instructions — Booking ${f.carrier_bkg || ''} — ${[f.vessel, f.voyage].filter(Boolean).join(' ')} — ${S.company}` : `Draft House B/L ${hb} — ${firstLine(f.shipper)} — ${[f.vessel, f.voyage].filter(Boolean).join(' ')} — please approve`;
  const body = kind === 'si' ? `Dear ${f.carrier || 'Carrier'} Documentation Team,\n\nPlease find attached our shipping instructions for booking ${f.carrier_bkg || '—'}.\n\nVessel / voyage: ${[f.vessel, f.voyage].filter(Boolean).join(' / ')}\nPOL → POD: ${f.pol || '—'} → ${f.pod || '—'}\nContainers:\n${ctrTxt || '  —'}\nITN: ${f.itn || f.aes_exemption || '—'}\nB/L type: ${siVal(o, 'si_bl_type')}\n\nKindly send the draft master B/L for our review.\n\nRegards,\n${S.me || 'Documentation'}\n${S.company}`
    : `Dear Customer,\n\nPlease find attached the draft House Bill of Lading ${hb} for your review.\n\nVessel / voyage: ${[f.vessel, f.voyage].filter(Boolean).join(' ')}\nPOL → POD: ${f.pol || '—'} → ${f.pod || '—'}\nContainers:\n${ctrTxt || '  —'}\n\nPlease check shipper, consignee, notify party, description, weights and marks and confirm or send corrections. The B/L will be issued once approved${f.release_type === 'Telex release' ? ' and released by telex' : ''}.\n\nKind regards,\n${S.me || 'Documentation'}\n${S.company}`;
  modal(kind === 'si' ? '✉ Email SI to carrier' : '✉ Email HBL draft for approval', `<div class="g g2"><label class="f"><span>To *</span><input class="tin" id="em-to" value="${esc(kind === 'hbl' ? crmE : '')}" placeholder="${kind === 'si' ? 'documentation@carrier.com' : 'customer@company.com'}"></label><label class="f"><span>Cc</span><input class="tin" id="em-cc" value="${esc(S.emailCc || '')}"></label></div><label class="f"><span>Subject</span><input class="tin" id="em-sub" value="${esc(subj)}"></label><label class="f" style="margin-top:8px"><span>Message</span><textarea class="tin" id="em-body" rows="12">${esc(body)}</textarea></label>
<div class="tbar" style="margin:8px 0 0"><b style="font-size:13px">Attach:</b><label class="chk"><input type="checkbox" id="em-pdf" checked><span>PDF</span></label><label class="chk"><input type="checkbox" id="em-docx"><span>Word</span></label><label class="chk"><input type="checkbox" id="em-xlsx" ${kind === 'si' ? 'checked' : ''}><span>Excel</span></label></div><p class="hint">${apiOn() ? 'Sent from the MGL server (SMTP); falls back to an email file if the server has no email set up.' : 'Creates an email file with attachments — opens in Outlook / Apple Mail.'}</p>`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="em-send" data-kind="${kind}">✉ ${apiOn() ? 'Send' : 'Create email'}</button>`);
}
async function sendEmail(kind) {
  const em = s => String(s || '').split(/[,;\s]+/).filter(Boolean), to = em($('#em-to').value), cc = em($('#em-cc').value);
  if (!to.length || [...to, ...cc].some(e => !EMAIL_RE.test(e))) { toast('Check the To / Cc email addresses', 'err'); return; }
  const files = [], base = fileBase(cur, kind === 'si' ? 'SI' : 'HBL'), mk = f => kind === 'si' ? siBlob(cur, f) : hblBlob(cur, f);
  for (const f of ['pdf', 'docx', 'xlsx']) if ($('#em-' + f).checked) files.push({ filename: `${base}.${f}`, base64: await blobB64(mk(f)) });
  if (!files.length) { toast('Tick at least one attachment', 'err'); return; }
  const subject = $('#em-sub').value, text = $('#em-body').value, note = `${kind === 'si' ? 'SI emailed' : 'HBL draft emailed'} to ${to.join(', ')}`;
  const after = () => { if (kind === 'hbl' && ['MBL approved', 'MBL draft received', 'SI submitted', 'Draft'].includes(cur.status)) { cur.status = 'HBL draft sent'; logEvent(cur, cur.status, note); } else if (kind === 'si' && cur.status === 'Draft') { cur.status = 'SI submitted'; logEvent(cur, cur.status, note); } else logEvent(cur, cur.status, note); renderEditor(); };
  if (apiOn()) { try { await flush(); await api('POST', `/bl/${encodeURIComponent(cur.id)}/email`, { to, cc, subject, text, kind, attachments: files }); closeModal(); after(); toast('Email sent', 'ok'); return; } catch (e) { if (e.status !== 501) { toast('Send failed: ' + e.message, 'err'); return; } } }
  downloadBlob(new Blob([emlFile(to, cc, subject, text, files)], { type: 'message/rfc822' }), base + '.eml'); closeModal(); after(); toast('Email file downloaded — open it to send', 'ok');
}
function exportRegister(fmt) {
  const L = filtered(), H = ['HBL No.', 'MBL No.', 'Status', 'MGL Ref', 'Shipper', 'Consignee', 'Carrier', 'Carrier booking', 'Vessel', 'Voyage', 'POL', 'POD', 'Containers', 'Container nos.', 'Packages', 'Gross KG', 'CBM', 'ITN', 'Release', 'SI cut-off', 'Errors', 'Updated'];
  const R = L.map(o => { const t = totals(o); return [(o.hbl_no || hblNo(o)).replace(/\s+/g, ''), o.mbl_no || '', o.status, o.ref || '', firstLine(o.f.shipper), firstLine(o.f.consignee), o.f.carrier || '', o.f.carrier_bkg || '', o.f.vessel || '', o.f.voyage || '', o.f.pol || '', o.f.pod || '', t.units, t.list.map(c => ctrClean(c.no)).join(', '), t.pkgs, +t.kg.toFixed(2), +t.cbm.toFixed(3), o.f.itn || '', o.f.release_type || '', o.f.doc_cutoff ? fmtD(o.f.doc_cutoff) : '', checks(o).filter(i => i.lv === 'e').length, fmtTS(o.updated)]; });
  const name = `MGL_BL_Register_${today()}`;
  if (fmt === 'csv') downloadBlob(new Blob(['﻿' + [H, ...R].map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\r\n')], { type: 'text/csv' }), name + '.csv');
  else { const cells = {}, B = { l: ['thin', 'D2D8E2'], r: ['thin', 'D2D8E2'], t: ['thin', 'D2D8E2'], b: ['thin', 'D2D8E2'] }; H.forEach((h, c) => cells[`1,${c + 1}`] = { v: h, st: { b: 1, fill: 'E3E8F0', color: '1B3A6B', border: B } }); R.forEach((r, i) => r.forEach((v, c) => cells[`${i + 2},${c + 1}`] = { v, st: { border: B, sz: 10 } })); downloadBlob(BLR.xlsxBook([{ name: 'B/L register', cells, grid: true, colsW: H.map((h, i) => [26, 18, 18, 16, 30, 30, 14, 16, 18, 10, 18, 18, 10, 30, 10, 12, 10, 18, 14, 12, 7, 14][i]), page: { landscape: true, paper: 1, fitH: 0 } }]), name + '.xlsx'); }
  toast(`Exported ${L.length} file(s)`, 'ok');
}

/* ======================= modal & actions ======================= */
function modal(title, body, foot = '<button class="btn" data-act="close">Close</button>', wide) { $('#m-t').innerHTML = title; $('#m-b').innerHTML = body; $('#m-f').innerHTML = foot; $('#modal .dlg').classList.toggle('wide', !!wide); $('#modal').classList.add('open'); setTimeout(() => $('#m-b input,#m-b textarea')?.focus(), 50); }
function closeModal() { $('#modal').classList.remove('open'); }
function logEvent(o, status, note) { (o.events = o.events || []).push({ status, at: new Date().toISOString(), by: S.me || S.storage.user || '', note: note || '' }); touch(o); persist(); setSaved(); if (apiOn()) flush(); if (cur === o && view === 'edit') renderHistory(); }
function setStatusTo(to, note) {
  const o = cur;
  if (['SI submitted', 'HBL draft sent', 'Released'].includes(to)) { const e = checks(o).filter(i => i.lv === 'e'); if (e.length && !confirm(`${e.length} error(s) still open:\n\n• ${e.slice(0, 6).map(i => i.msg).join('\n• ')}\n\nContinue anyway?`)) return; }
  if (to === 'SI submitted' && !o.si_ref) { const r = prompt('INTTRA / carrier SI reference (optional):', ''); if (r) o.si_ref = r.trim(); }
  if (to === 'MBL approved' && !o.mbl_no) { const r = prompt('Master B/L number from the carrier:', ''); if (r) o.mbl_no = r.trim().toUpperCase(); }
  if (to === 'Released') { if (!o.f.issue_date) o.f.issue_date = today(); if (!o.hbl_no) o.hbl_no = hblNo(o); }
  o.status = to; logEvent(o, to, note); renderEditor(); toast(`Status: ${to}`, 'ok');
}
function openFile(id) { cur = DOCS[id]; if (!cur) return; etab = 'data'; show('edit'); }
function createFile(seed, msg) { const o = newFile(seed); cur = o; touch(o); persist(); if (apiOn()) flush(); updateCounts(); etab = 'data'; show('edit'); if (msg) toast(msg, 'ok'); }
function newDialog() { modal('＋ New B/L file', `<p class="hint" style="margin-top:0">One file holds the Master B/L shipping instruction for the carrier <b>and</b> the MGL House B/L — enter the shipment once.</p><div class="g g3"><button class="kbtn" data-act="nb-go" data-src="booking"><b>⚓ From a booking</b><small>Parties, carrier, vessel, ports and equipment from the Booking module (MGL Ref)</small></button><button class="kbtn" data-act="nb-go" data-src="dr"><b>🧾 From a dock receipt</b><small>Containers, seals, weights, ITN and terminal from the Doc Receipt module</small></button><button class="kbtn ai" data-act="nb-go" data-src="paste"><b>✦ Paste shipper's instructions</b><small>AI reads the shipper's email / invoice / packing list</small></button></div><div style="margin-top:10px"><button class="btn" data-act="nb-go" data-src="blank">📄 Start blank</button></div>`, '<button class="btn" data-act="close">Cancel</button>', true); }
async function bookingPicker(target) {
  const all = await bookingList(), L = all.filter(b => b.form?.mode !== 'TRUCK'), nT = all.length - L.length; if (!L.length) { modal('⚓ Fill from booking', '<p>No ocean / air bookings found in the Booking module. Start blank or paste the instructions.</p>'); return; }
  modal('⚓ Pick the booking (MGL Ref)', `${nT ? `<p class="hint" style="margin:0 0 8px">${nT} trucking booking(s) hidden — US domestic trucking moves on the trucker's bill of lading (BOL), not a master / house B/L.</p>` : ''}<input class="tin" id="pk-q" placeholder="Search MGL Ref, shipper, POL/POD, booking no…" style="margin-bottom:10px"><div class="tw" style="max-height:420px;overflow:auto"><table class="rp"><thead><tr><th>MGL Ref</th><th>Mode</th><th>Shipper</th><th>Route</th><th>Carrier booking</th><th>Status</th></tr></thead><tbody id="pk-body">${L.map(b => { const d = b.form || {}, c = Object.values(b.req || {}).find(q => q.status === 'Confirmed'); return `<tr data-pick-bk="${esc(b.ref)}" data-txt="${esc([b.ref, d.shipper, d.pol, d.pod, c?.bkg_no].join(' ').toLowerCase())}"><td class="mono"><a>${esc(b.ref)}</a></td><td>${esc(d.mode || '')}${d.dir === 'Import' ? ' · Import' : ''}</td><td>${esc(firstLine(d.shipper))}</td><td>${esc([d.pol, d.pod].filter(Boolean).join(' → '))}</td><td>${esc(c?.bkg_no || d.carrier_bkg || '')}</td><td>${esc(b.status || '')}</td></tr>`; }).join('')}</tbody></table></div>`, '<button class="btn" data-act="close">Cancel</button>', true);
  window._pk = { L, target };
}
async function drPicker(target) {
  const L = (await drList()).filter(d => d.status !== 'Cancelled'); if (!L.length) { modal('🧾 Fill from dock receipt', '<p>No dock receipts found. Create one in the Doc Receipt module or enter the containers here.</p>'); return; }
  modal('🧾 Pick the dock receipt', `<input class="tin" id="pk-q" placeholder="Search DR no., booking, exporter, container…" style="margin-bottom:10px"><div class="tw" style="max-height:420px;overflow:auto"><table class="rp"><thead><tr><th>DR no.</th><th>Type</th><th>MGL Ref</th><th>Booking</th><th>Exporter</th><th>Vessel</th><th>Status</th></tr></thead><tbody id="pk-body">${L.map(d => `<tr data-pick-dr="${esc(d.id)}" data-txt="${esc([d.dr_no, d.ref, d.f?.booking_no, d.f?.exporter, ...(d.rows || []).map(r => r.container_no || r.vin)].join(' ').toLowerCase())}"><td class="mono"><a>${esc(d.dr_no || '')}</a></td><td>${esc(d.kind)}</td><td class="mono">${esc(d.ref || '')}</td><td>${esc(d.f?.booking_no || '')}</td><td>${esc(firstLine(d.f?.exporter))}</td><td>${esc([d.f?.vessel, d.f?.voyage].filter(Boolean).join(' '))}</td><td>${esc(d.status)}</td></tr>`).join('')}</tbody></table></div>`, '<button class="btn" data-act="close">Cancel</button>', true);
  window._pk = { L, target };
}
function mergeInto(o, f, ctr, src) {
  let n = 0; for (const [k, v] of Object.entries(f)) if (v && !o.f[k]) { o.f[k] = v; n++; }
  if (ctr && ctr.length) { const have = o.ctr.filter(c => c.no); if (!have.length) { o.ctr = ctr; n += ctr.length; } else ctr.forEach(c => { const x = o.ctr.find(y => ctrClean(y.no) === ctrClean(c.no)); if (x) { for (const k in c) if (c[k] && !x[k]) { x[k] = c[k]; n++; } } else if (c.no) { o.ctr.push(c); n++; } }); }
  return n;
}
function pasteDialog(target) {
  modal("✦ Paste shipper's instructions / documents", `<p class="hint" style="margin-top:0">Paste the shipper's SI email, commercial invoice, packing list, carrier confirmation or the dock receipt text. AI pulls out parties, vessel/voyage, ports, containers with seals and weights, HS code, ITN, net weight and description${aiOn() ? ' — with the server AI for anything unusual' : ''}. You review before anything is filled.</p><textarea class="tin" id="px" rows="13" placeholder="SHIPPER: R & M INTERNATIONAL SALES CORPORATION&#10;2006 SWEDE ROAD, NORRISTOWN, PA 19401&#10;CONSIGNEE: SHANGHAI LIN YUAN TRADE LIMITED COMPANY …&#10;OOCU9410650 40HC SEAL 0187509 40 PIECES 9021.51 KGS 50 CBM&#10;ITN X20261119929456"></textarea>`, `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="px-go">✦ Extract</button>`, true);
  window._px = { target };
}
const FLABEL = Object.fromEntries(DATA_SECTIONS.flatMap(s => (s.fields || []).map(([k, l]) => [k, l])));
async function runExtract() {
  const text = $('#px').value; if (!text.trim()) return; let r = extractLocal(text), via = 'Built-in';
  if (aiOn()) { try { $('[data-act="px-go"]').textContent = '✦ Reading…'; const j = await aiCall('bl_extract', { text, fields: Object.keys(FLABEL), ctrKeys: ['no', 'type', 'seal', 'pkgs', 'kg', 'cbm', 'tare', 'vgm'] }); if (j && (Object.keys(j.fields || {}).length || (j.ctr || []).length)) { r = { fields: { ...r.fields, ...(j.fields || {}) }, ctr: (j.ctr || []).length ? j.ctr : r.ctr }; via = 'AI'; } } catch (e) { toast('Server AI unavailable — used built-in reader', 'err'); } }
  const { target } = window._px, keys = Object.keys(r.fields).filter(k => FLABEL[k] && r.fields[k]);
  if (!keys.length && !r.ctr.length) { $('#m-b').insertAdjacentHTML('beforeend', '<p class="iss w"><b>!</b>Nothing recognised — check the text or fill the form manually.</p>'); $('[data-act="px-go"]').textContent = '✦ Extract'; return; }
  window._px.r = r;
  modal(`✦ Found ${keys.length} field(s) and ${r.ctr.length} container line(s) <span class="pill ${via === 'AI' ? 'ai' : ''}">${via}</span>`, `<p class="hint" style="margin-top:0">Untick anything you don't want.${target ? ' Existing values are only replaced where ticked.' : ''}</p>${keys.map(k => `<label class="ext"><input type="checkbox" data-xk="${k}" ${target && target.f[k] ? '' : 'checked'}><b>${esc(FLABEL[k])}</b><span>${esc(r.fields[k])}${target && target.f[k] && target.f[k] !== r.fields[k] ? `<em class="hint"> (now: ${esc(String(target.f[k]).slice(0, 40))})</em>` : ''}</span></label>`).join('')}${r.ctr.length ? `<label class="ext"><input type="checkbox" data-xk="__ctr" checked><b>Containers</b><span>${r.ctr.map(c => esc([c.no, c.type, c.seal && 'SEAL ' + c.seal, c.pkgs && c.pkgs + ' PKGS', c.kg && c.kg + ' KG', c.cbm && c.cbm + ' CBM'].filter(Boolean).join(' · '))).join('<br>')}</span></label>` : ''}`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="px-apply">Apply to ${target ? 'this file' : 'new file'}</button>`, true);
}
function applyExtract() {
  const { target, r } = window._px, f = {}; $$('[data-xk]').forEach(cb => { if (cb.checked && cb.dataset.xk !== '__ctr') f[cb.dataset.xk] = r.fields[cb.dataset.xk]; }); const ctr = $('[data-xk="__ctr"]')?.checked ? r.ctr : null; closeModal();
  if (target) { Object.assign(target.f, f); if (ctr) mergeInto(target, {}, ctr); save(true); renderEditor(); toast(`Filled ${Object.keys(f).length} field(s)${ctr ? ` and ${ctr.length} container(s)` : ''}`, 'ok'); }
  else createFile({ f, ctr: ctr || [], source: 'paste' }, 'File created — review the data, then the Master SI and HBL are ready');
}
function compareDialog() {
  modal('🔍 Check the carrier\'s Master B/L draft', `<p class="hint" style="margin-top:0">Paste the text of the carrier's draft MBL (copy from the PDF or email). AI compares it with your SI: containers, seals, weights, packages, vessel / voyage, ports, parties, ITN and HS code.</p><textarea class="tin" id="cmp-x" rows="13"></textarea>`, '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="cmp-go">✦ Compare</button>', true);
}
async function runCompare() {
  const T = $('#cmp-x').value, U = UP(T).replace(/\s+/g, ' '), o = cur, t = totals(o), rows = [], has = s => s && U.includes(UP(s).replace(/\s+/g, ' ').trim());
  const numIn = (n, tol = 0.6) => { if (!n) return null; const nums = (UP(T).match(/\d[\d,]*\.?\d*/g) || []).map(x => +x.replace(/,/g, '')); return nums.some(x => Math.abs(x - n) <= tol); };
  const chk = (label, val, ok) => rows.push({ label, val, ok });
  chk('Vessel', siVal(o, 'si_vessel'), has(siVal(o, 'si_vessel'))); chk('Voyage', siVal(o, 'si_voyage'), has(siVal(o, 'si_voyage'))); chk('Port of loading', firstLine(siVal(o, 'si_pol_print')).split(',')[0], has(String(siVal(o, 'si_pol_print')).split(',')[0])); chk('Port of discharge', String(siVal(o, 'si_pod_print')).split(',')[0], has(String(siVal(o, 'si_pod_print')).split(',')[0]));
  chk('Shipper (MGL as NVOCC)', firstLine(siVal(o, 'si_shipper_name')).slice(0, 40), has(UP(S.company)) || has(firstLine(siVal(o, 'si_shipper_name')).slice(0, 18))); chk('Consignee', firstLine(siVal(o, 'si_consignee_name')).slice(0, 40), has(firstLine(siVal(o, 'si_consignee_name')).slice(0, 20)));
  t.list.forEach(c => { const n = ctrClean(c.no); chk(`Container ${n}`, n, U.replace(/[\s-]/g, '').includes(n)); if (c.seal) chk(`Seal ${n}`, c.seal, has(c.seal)); });
  chk('Total packages', String(t.pkgs), numIn(t.pkgs, 0)); chk('Gross weight (kg)', kg(t.kg), numIn(t.kg)); if (t.cbm) chk('Volume (CBM)', String(+t.cbm.toFixed(3)), numIn(t.cbm, 0.05));
  if (o.f.itn) chk('ITN', o.f.itn, has(o.f.itn)); if (o.f.hs_code) chk('HS code', o.f.hs_code, U.replace(/\D/g, '').includes(String(o.f.hs_code).replace(/\D/g, '').slice(0, 6)));
  const bad = rows.filter(r => !r.ok).length; let aiTxt = '';
  if (aiOn()) { try { const j = await aiCall('bl_compare', { si: siDoc(o), draft: T.slice(0, 15000) }); aiTxt = j.text || ''; } catch (e) { aiTxt = /not configured/i.test(e.message) ? '' : 'AI: ' + e.message; } }
  if (cur.status === 'SI submitted') { cur.status = 'MBL draft received'; logEvent(cur, cur.status, `Draft checked: ${bad} difference(s)`); renderEditor(); } else logEvent(cur, cur.status, `MBL draft checked: ${bad} difference(s)`);
  const mb = /\b(?:B\/L|BL|BILL OF LADING)\s*(?:NO\.?|NUMBER|#)\s*[:#]?\s*([A-Z0-9]{8,20})/i.exec(T);
  modal(`🔍 MBL draft check — ${bad ? `<span class="pill bad">${bad} to review</span>` : '<span class="pill ok">all found</span>'}`, `<table class="rp"><thead><tr><th>Item</th><th>Our SI</th><th>In carrier draft</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.label)}</td><td class="mono">${esc(r.val)}</td><td>${r.ok ? '<span class="pill ok">✓ found</span>' : '<span class="pill bad">✗ not found / different</span>'}</td></tr>`).join('')}</tbody></table>${mb && !o.mbl_no ? `<p class="iss i"><b>i</b><span>Master B/L number in the draft: <span class="mono" style="font-weight:700">${esc(mb[1])}</span></span> <button class="btn btn-s" data-act="take-mbl" data-v="${esc(mb[1])}">Use it</button></p>` : ''}${aiTxt ? `<div class="aibox"><b>✦ AI comparison</b><pre>${esc(aiTxt)}</pre></div>` : ''}<p class="hint">“Not found” can also mean the carrier formats the value differently — open the draft and confirm.</p>`,
    `<button class="btn" data-act="close">Close</button>${cur.status === 'MBL draft received' ? `<button class="btn ${bad ? '' : 'btn-p'}" data-act="next" data-to="MBL approved">✓ Approve MBL draft${bad ? ' anyway' : ''}</button>` : ''}`, true);
}
async function aiReview() {
  const I = checks(cur); aiOut(I.length ? I.map(i => `<div class="iss ${i.lv}"><b>${i.lv === 'i' ? 'i' : '!'}</b><span>${esc(i.msg)}</span>${i.k ? `<a data-goto="${i.k}" data-gtab="${i.tab || 'data'}">Fix</a>` : ''}</div>`).join('') : '<div class="iss i"><b>✓</b><span>Built-in check: all good.</span></div>');
  if (!aiOn()) return; $('#ai-out').insertAdjacentHTML('beforeend', '<div class="iss i" id="ai-wait"><b>✦</b><span>Asking the AI documentation supervisor…</span></div>');
  try { const j = await aiCall('bl_review', { shipment: { f: cur.f, containers: totals(cur).list, ref: cur.ref, hbl_no: cur.hbl_no }, hbl: hblVals(cur), checks: I.map(i => i.msg) }); $('#ai-wait').outerHTML = `<div class="aibox"><b>✦ AI review</b><pre>${esc(j.text || '')}</pre></div>`; } catch (e) { $('#ai-wait').outerHTML = `<div class="iss w"><b>!</b><span>AI: ${esc(e.message)}</span></div>`; }
}
async function aiDescribe() {
  const d = cur.f.description || ''; if (!d.trim()) { toast('Enter a description first', 'err'); return; }
  let out = UP(d).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(), tips = [];
  if (VAGUE.test(out) && out.split(/\s+/).length < 5) tips.push('Too general for customs — name the goods (material, use), e.g. “CARBON FIBER SHEETS FOR AEROSPACE USE”.');
  if (!cur.f.hs_code) tips.push('Add the HS code (6 digits minimum; many destinations require it on the B/L).');
  if (aiOn()) { try { const j = await aiCall('bl_describe', { description: d, hs: cur.f.hs_code, pod: cur.f.pod, commodity_hint: cur.f.schedule_b }); if (j.text) out = j.text.trim(); } catch (e) {} }
  aiOut(`<div class="aibox"><b>✦ Suggested B/L description</b><pre>${esc(out)}</pre>${tips.map(t => `<p class="hint" style="margin:4px 0 0">• ${esc(t)}</p>`).join('')}<button class="btn btn-s" data-act="desc-use" style="margin-top:6px">Use this text</button></div>`); window._desc = out;
}
function aiOut(h) { $('#ai-out').innerHTML = h; }
async function aiAsk(q) {
  if (!q.trim()) return; const L = list(), ql = q.toLowerCase();
  const local = () => { const m = /([A-Z]{4}\s?\d{6}-?\d)/i.exec(q); if (m) { const k = ctrClean(m[1]); const hits = L.filter(o => (o.ctr || []).some(c => ctrClean(c.no) === k)); return hits.length ? `${esc(k)} is on ${hits.map(o => `<a data-open="${esc(o.id)}">${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a> (${esc(o.status)})`).join(', ')}.` : `${esc(k)} is not on any B/L file.`; }
    if (/cut.?off|due|urgent/.test(ql)) { const a = L.filter(o => o.status === 'Draft' && o.f.doc_cutoff && hoursTo(o.f.doc_cutoff) < 72); return a.length ? a.map(o => `<a data-open="${esc(o.id)}">${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a> SI cut-off ${fmtD(o.f.doc_cutoff)}`).join('<br>') : 'No SI cut-offs in the next 72 hours.'; }
    if (/draft|approval|pending/.test(ql)) { const a = L.filter(o => ['MBL draft received', 'HBL draft sent'].includes(o.status)); return a.length ? a.map(o => `<a data-open="${esc(o.id)}">${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a> — ${esc(o.status)}`).join('<br>') : 'Nothing waiting for draft approval.'; }
    const words = ql.split(/\s+/).filter(w => w.length > 2), hits = L.filter(o => { const t = [o.hbl_no, o.mbl_no, o.ref, ...Object.values(o.f), ...(o.ctr || []).flatMap(c => [c.no, c.seal])].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
    return hits.length ? `Found ${hits.length}: ` + hits.slice(0, 12).map(o => `<a data-open="${esc(o.id)}">${esc((o.hbl_no || hblNo(o)).replace(/\s+/g, ''))}</a> ${esc(firstLine(o.f.shipper))}`).join(', ') : null; };
  const lo = local();
  if (!aiOn()) { aiOut(`<div class="aibox">${lo || 'Try a container number, HBL / MBL / booking number, shipper name, “cut-offs” or “drafts pending”. Connect the server AI in Settings for free-form questions.'}</div>`); return; }
  aiOut(`${lo ? `<div class="aibox">${lo}</div>` : ''}<div class="iss i" id="ai-wait"><b>✦</b><span>Thinking…</span></div>`);
  try { const data = view === 'edit' && cur ? { file: { status: cur.status, hbl_no: cur.hbl_no, mbl_no: cur.mbl_no, f: cur.f, containers: totals(cur).list }, checks: checks(cur).map(i => i.msg) } : { files: L.slice(0, 200).map(o => ({ hbl: o.hbl_no, mbl: o.mbl_no, status: o.status, shipper: firstLine(o.f.shipper), carrier: o.f.carrier, booking: o.f.carrier_bkg, vessel: o.f.vessel, pod: o.f.pod, cutoff: o.f.doc_cutoff, containers: (o.ctr || []).map(c => c.no) })) };
    const j = await aiCall('bl_ask', { question: q, ...data, today: today() }); $('#ai-wait').outerHTML = `<div class="aibox"><b>✦ AI</b><pre>${esc(j.text || '')}</pre></div>`; } catch (e) { $('#ai-wait').outerHTML = `<div class="iss w"><b>!</b><span>AI: ${esc(e.message)}</span></div>`; }
}
function inttraPanel() {
  const o = cur, rows = SI_SECTIONS.flatMap(s => [{ h: s.t }, ...s.cols.flat().map(([k, l]) => ({ k, l, v: siVal(o, k) }))]);
  const ctr = totals(o).list;
  modal('⧉ INTTRA entry assistant', `<p class="hint" style="margin-top:0">Follows the INTTRA “Create Shipping Instruction” screen top to bottom. Click <b>Copy</b> and paste into the matching INTTRA box. Ticks stay while this window is open.</p><div class="tw" style="max-height:60vh;overflow:auto"><table class="rp inttra"><tbody>${rows.map(r => r.h ? `<tr class="h"><td colspan="3">${esc(r.h)}</td></tr>` : `<tr><td>${esc(r.l)}</td><td><pre>${esc(r.v || '')}</pre></td><td>${r.v ? `<button class="btn btn-s" data-copyv="${esc(r.v)}">Copy</button>` : ''}</td></tr>`).join('')}
<tr class="h"><td colspan="3">Particulars — one row per container</td></tr>${ctr.map((c, i) => `<tr><td>Container ${i + 1}</td><td><pre>${esc([ctrClean(c.no), CTYPE[String(c.type || '').replace(/\s|'/g, '').toUpperCase()] || c.type, 'Seal ' + (c.seal || ''), (c.pkgs || '') + ' ' + siVal(o, 'si_pkg_type'), (c.kg ? (+c.kg).toFixed(3) + ' K' : ''), (c.cbm ? c.cbm + ' CBM' : '')].join('\n'))}</pre></td><td><button class="btn btn-s" data-copyv="${esc(ctrClean(c.no))}">No.</button> <button class="btn btn-s" data-copyv="${esc(c.seal || '')}">Seal</button> <button class="btn btn-s" data-copyv="${esc(c.kg || '')}">KG</button></td></tr>`).join('')}</tbody></table></div>
<p class="hint">Direct INTTRA (e2open) API submission is prepared on the server (<code>POST /api/bl/:id/inttra</code>) — it switches on when MGL's INTTRA API credentials are added to the server settings.</p>`, `<button class="btn" data-act="close">Close</button><button class="btn" data-act="inttra-api">⇪ Submit via INTTRA API</button><button class="btn btn-p" data-act="next" data-to="SI submitted">📤 Mark SI submitted</button>`, true);
}

/* ======================= events ======================= */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-nav],[data-act],[data-open],[data-goto],[data-etab],[data-pick-bk],[data-pick-dr],[data-filter-status],[data-hkey],[data-copy],[data-copyv],#rtable th[data-k]');
  if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  if (t.matches('a,button,[data-nav]')) e.preventDefault();
  if (t.dataset.nav) { show(t.dataset.nav); return; }
  if (t.dataset.open) { closeModal(); openFile(t.dataset.open); return; }
  if (t.dataset.goto) { if (view === 'edit') gotoField(t.dataset.goto, t.dataset.gtab); return; }
  if (t.dataset.etab) { setTab(t.dataset.etab); return; }
  if (t.dataset.hkey) { const el = $(`[data-hk="${t.dataset.hkey}"]`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => el.focus(), 250); const l = el.closest('.f'); l.classList.add('flash'); setTimeout(() => l.classList.remove('flash'), 1500); } return; }
  if (t.dataset.copy || t.dataset.copyv != null) { const v = t.dataset.copyv != null ? t.dataset.copyv : siVal(cur, t.dataset.copy); try { await navigator.clipboard.writeText(v); } catch (x) { const ta = document.createElement('textarea'); ta.value = v; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } t.classList.add('done'); toast('Copied — paste into INTTRA', 'ok'); return; }
  if (t.dataset.pickBk) { const { L, target } = window._pk, b = L.find(x => x.ref === t.dataset.pickBk), s = fromBooking(b); closeModal(); if (target) { const n = mergeInto(target, s.f, s.ctr); target.ref = target.ref || b.ref; save(true); renderEditor(); toast(`Filled ${n} value(s) from booking ${b.ref}`, 'ok'); } else createFile({ ...s, ref: b.ref, source: 'booking ' + b.ref }, `Created from booking ${b.ref}`); return; }
  if (t.dataset.pickDr) { const { L, target } = window._pk, d = L.find(x => x.id === t.dataset.pickDr), s = fromDR(d); closeModal(); const o = target || newFile({ ref: d.ref }); const n = mergeInto(o, s.f, s.ctr); if (s.desc && !o.f.description) o.f.description = s.desc; if (!o.ref && d.ref) o.ref = d.ref; if (!o.f.shipper && d.f?.exporter) o.f.shipper = UP(d.f.exporter); if (!o.f.consignee && d.f?.consignee) o.f.consignee = UP(d.f.consignee); if (!o.f.notify && d.f?.notify) o.f.notify = UP(d.f.notify);
    if (target) { save(true); renderEditor(); toast(`Filled ${n} value(s) from ${d.dr_no}`, 'ok'); } else { cur = o; touch(o); persist(); if (apiOn()) flush(); etab = 'data'; show('edit'); toast(`Created from dock receipt ${d.dr_no}`, 'ok'); } return; }
  if (t.dataset.filterStatus) { show('list'); $('#f-status').value = t.dataset.filterStatus; renderList(); return; }
  if (t.matches('#rtable th[data-k]')) { const k = t.dataset.k; sortD = sortK === k ? -sortD : (k === 'updated' ? -1 : 1); sortK = k; renderList(); return; }
  const a = t.dataset.act;
  if (a === 'close') closeModal();
  else if (a === 'new') newDialog();
  else if (a === 'nb-go') { const s = t.dataset.src; if (s === 'blank') { closeModal(); createFile({}); } else if (s === 'booking') bookingPicker(null); else if (s === 'dr') drPicker(null); else pasteDialog(null); }
  else if (a === 'from-booking') bookingPicker(cur); else if (a === 'from-dr') drPicker(cur);
  else if (a === 'paste') { if (view === 'edit') pasteDialog(cur); else pasteDialog(null); }
  else if (a === 'px-go') runExtract(); else if (a === 'px-apply') applyExtract();
  else if (a === 'exp') exportDoc(t.dataset.kind, t.dataset.fmt);
  else if (a === 'print') printHBL();
  else if (a === 'email') emailDialog(t.dataset.kind); else if (a === 'em-send') sendEmail(t.dataset.kind);
  else if (a === 'next') { closeModal(); setStatusTo(t.dataset.to || $('#e-next').dataset.to); }
  else if (a === 'set-status') modal('Change status', `<div class="kinds">${STATUSES.map(s => `<label class="kcard"><input type="radio" name="st" value="${s}" ${cur.status === s ? 'checked' : ''}><span>${pill(s)}</span></label>`).join('')}</div><label class="f" style="margin-top:10px"><span>Note</span><input class="tin" id="st-note" placeholder="e.g. carrier amended weight, customer requested correction"></label>`, '<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="st-go">Save</button>');
  else if (a === 'st-go') { const s = $('[name=st]:checked').value, note = $('#st-note').value; closeModal(); if (s !== cur.status) setStatusTo(s, note); }
  else if (a === 'ctr-add') { cur.ctr.push({ type: cur.ctr.at(-1)?.type || '' }); save(); renderEditor(); }
  else if (a === 'ctr-del') { cur.ctr.splice(+t.dataset.r, 1); save(); renderEditor(); }
  else if (a === 'ctr-vgm') { let n = 0; cur.ctr.forEach(c => { const tare = num(c.tare) || TARE[String(c.type || '').replace(/\s|'/g, '').toUpperCase()]; if (num(c.kg) && tare) { if (!c.tare) c.tare = tare; c.vgm = Math.round((num(c.kg) + tare) * 100) / 100; n++; } }); save(true); renderEditor(); toast(n ? `VGM calculated for ${n} container(s) (method 2 — use actual tare from the door)` : 'Enter gross weight and container type first', n ? 'ok' : 'err'); }
  else if (a === 'chg-add') { cur.chg.push({ name: '', prepaid: '', collect: '' }); save(); renderEditor(); }
  else if (a === 'chg-del') { cur.chg.splice(+t.dataset.i, 1); save(); renderEditor(); }
  else if (a === 'si-reset') { delete cur.si[t.dataset.k]; save(); renderSI(); renderChecks(); }
  else if (a === 'hbl-reset') { delete cur.hbl[t.dataset.k]; save(); renderHBL(); renderChecks(); }
  else if (a === 'si-preview') { const p = $('#t-si-prev'), fm = $('#t-si-form'); const on = p.hidden; p.hidden = !on; fm.hidden = on; t.textContent = on ? '✎ Edit SI' : '👁 Preview SI document'; if (on) renderSIPreview(); }
  else if (a === 'inttra') inttraPanel();
  else if (a === 'inttra-api') { if (!apiOn()) { toast('Connect the PostgreSQL server first (Settings)', 'err'); return; } try { await flush(); const j = await api('POST', `/bl/${encodeURIComponent(cur.id)}/inttra`, { si: siDoc(cur), containers: totals(cur).list }); toast('Submitted to INTTRA: ' + (j.reference || 'OK'), 'ok'); cur.si_ref = j.reference || cur.si_ref; closeModal(); setStatusTo('SI submitted', 'Submitted via INTTRA API'); } catch (x) { toast(x.status === 501 ? 'INTTRA API is not configured on the server yet — use the copy assistant' : 'INTTRA: ' + x.message, 'err'); } }
  else if (a === 'compare') compareDialog(); else if (a === 'cmp-go') runCompare();
  else if (a === 'take-mbl') { cur.mbl_no = t.dataset.v; save(true); $('#e-mbl').value = cur.mbl_no; t.closest('.iss').remove(); toast('Master B/L number saved', 'ok'); }
  else if (a === 'ai-review') { if (view === 'edit') aiReview(); }
  else if (a === 'ai-desc') { if (view === 'edit') aiDescribe(); }
  else if (a === 'desc-use') { cur.f.description = window._desc; save(true); renderEditor(); toast('Description updated', 'ok'); }
  else if (a === 'dup') { const o = newFile({ f: { ...clone(cur.f), itn: '', doc_cutoff: cur.f.doc_cutoff }, ctr: [], ref: cur.ref }); cur = o; touch(o); persist(); if (apiOn()) flush(); renderEditor(); toast('Copied parties and routing — add containers (new HBL)', 'ok'); }
  else if (a === 'del') { if (!confirm(`Delete B/L file ${(cur.hbl_no || hblNo(cur)).replace(/\s+/g, '')}? This cannot be undone. (Tip: use status “Cancelled” to keep a record.)`)) return; const id = cur.id; delete DOCS[id]; PENDING.delete(id); persist(); if (apiOn() && VERS[id] != null) api('DELETE', '/bl/' + encodeURIComponent(id)).catch(x => toast('Server delete failed: ' + x.message, 'err')); delete VERS[id]; cur = null; show('list'); toast('Deleted', 'ok'); }
  else if (a === 'reg-csv') exportRegister('csv'); else if (a === 'reg-xlsx') exportRegister('xlsx');
  else if (a === 'blank') modal('⬇ Blank forms', `<p class="hint" style="margin-top:0">Empty MGL House B/L on the exact layout, for hand-filling or as a template.</p><div style="display:flex;gap:8px;flex-wrap:wrap">${['pdf', 'docx', 'xlsx'].map(f => `<button class="btn" data-act="blank-go" data-fmt="${f}">${f === 'docx' ? 'Word' : f.toUpperCase()}</button>`).join('')}</div><label class="chk" style="margin-top:10px"><input type="checkbox" id="bl-logo" checked><span>Include MGL logo (untick for preprinted paper)</span></label>`);
  else if (a === 'blank-go') { const logo = $('#bl-logo').checked, pages = [{ vals: {}, opts: { logo } }], o = { company: UP(S.company), originalsWords: 'three (3)', title: 'MGL House Bill of Lading (blank)' }; const fmt = t.dataset.fmt; downloadBlob(fmt === 'pdf' ? BLR.pdf(pages, o).output('blob') : fmt === 'docx' ? BLR.docx(pages, o) : BLR.xlsxHBL(pages, o), `MGL_House_BL_blank.${fmt}`); }
  else if (a === 'backup') downloadBlob(new Blob([JSON.stringify({ app: 'MGL Documentation', exported: new Date().toISOString(), files: DOCS }, null, 1)], { type: 'application/json' }), `MGL_BL_backup_${today()}.json`);
  else if (a === 'st-test') { saveSettingsFromForm(); try { const h = await api('GET', '/health'); online = true; toast(`Connected — PostgreSQL OK${h.smtp ? ' · email OK' : ''}`, 'ok'); } catch (x) { online = false; toast('Connection failed: ' + x.message, 'err'); } setSaved(); }
  else if (a === 'st-sync') { saveSettingsFromForm(); await syncFromServer(); updateCounts(); }
  else if (a === 'st-upload') { saveSettingsFromForm(); if (!apiOn()) { toast('Choose “PostgreSQL server” and enter the API URL first', 'err'); return; } list().forEach(o => PENDING.add(o.id)); persist(); await flush(); toast(PENDING.size ? `${PENDING.size} still waiting` : 'All files uploaded', PENDING.size ? 'err' : 'ok'); }
  else if (a === 'ai-test') { saveSettingsFromForm(); if (!aiOn()) { toast('Built-in AI active. Connect PostgreSQL (server with ANTHROPIC_API_KEY) for server AI.'); return; } try { const j = await aiCall('ping', {}); toast(j.configured === false ? 'Server reached, but ANTHROPIC_API_KEY is not set' : 'AI connected', j.configured === false ? 'err' : 'ok'); } catch (x) { toast('AI: ' + x.message, 'err'); } }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'f-q' || el.id === 'f-status') { renderList(); return; }
  if (el.id === 'pk-q') { const q = el.value.toLowerCase(); $$('#pk-body tr').forEach(tr => tr.hidden = q && !tr.dataset.txt.includes(q)); return; }
  if (el.dataset.s) { saveSettingsFromForm(); return; }
  if (!cur || view !== 'edit') return;
  if (el.id === 'e-ref' || el.id === 'e-hbl') { if (el.id === 'e-ref') cur.ref = el.value.trim().toUpperCase(); else cur.hbl_no = el.value.toUpperCase(); $('#e-hbl').placeholder = hblNo(cur); $('#e-no').textContent = (cur.hbl_no || hblNo(cur)).replace(/\s+/g, ''); save(); renderHBL(); renderChecks(); if (etab === 'si') renderSI(); return; }
  if (el.id === 'e-mbl') { cur.mbl_no = el.value.trim().toUpperCase(); save(); return; }
  if (el.dataset.k && el.closest('#t-data')) { cur.f[el.dataset.k] = el.value; save(); renderChecks(); renderHBL(); if (['pol', 'pod'].includes(el.dataset.k)) $('#e-hbl').placeholder = hblNo(cur); return; }
  if (el.dataset.c != null && el.dataset.r != null) { const i = +el.dataset.r; while (cur.ctr.length <= i) cur.ctr.push({}); cur.ctr[i][el.dataset.c] = el.value; save(); renderChecks(); renderHBL(); return; }
  if (el.dataset.chg != null) { cur.chg[+el.dataset.chg][el.dataset.ck] = el.value; save(); renderHBL(); return; }
  if (el.dataset.si) { cur.si[el.dataset.si] = el.value; el.closest('.f').classList.add('ov'); save(); renderChecks(); return; }
  if (el.dataset.hk) { cur.hbl[el.dataset.hk] = el.value; el.closest('.f').classList.add('ov'); save(); clearTimeout(hblPrevT); hblPrevT = setTimeout(() => { $('#hbl-doc').innerHTML = BLR.html(hblVals(cur), previewOpts(cur)); fitDoc(); }, 120); renderChecks(); return; }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.classList.contains('crmpick')) { const k = el.dataset.crmFor, org = crmOrgs().find(x => x.name.toLowerCase() === el.value.trim().toLowerCase()); if (org) { cur.f[k] = partyBlock(org); const tax = org.comp?.tax_id || org.tax_id; if (tax) { const tk = { shipper: 'shipper_tax', consignee: 'consignee_tax', notify: 'notify_tax' }[k]; if (tk && !cur.f[tk]) cur.f[tk] = tax; } save(true); renderEditor(); toast('Filled from CRM', 'ok'); } el.value = ''; return; }
  if (el.dataset.c === 'no' && cur) { const v = ctrClean(el.value); el.value = v; cur.ctr[+el.dataset.r].no = v; save(); renderEditor(); return; }
  if (el.dataset.p && cur) { const p = cur.hbl.print = cur.hbl.print || {}; p[el.dataset.p] = el.type === 'checkbox' ? el.checked : el.value; save(); renderHBL(); return; }
  if (el.id === 'restore' && el.files[0]) { const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); let n = 0; for (const k in (d.files || {})) { DOCS[k] = d.files[k]; if (apiOn()) PENDING.add(k); n++; } persist(); flush(true); updateCounts(); show('list'); toast(`Restored ${n} file(s)`, 'ok'); } catch (x) { toast('Not a valid MGL B/L backup', 'err'); } }; fr.readAsText(el.files[0]); el.value = ''; }
});
$('#ai-ask').addEventListener('submit', e => { e.preventDefault(); aiAsk($('#ai-q').value); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); if ((e.ctrlKey || e.metaKey) && e.key === 's' && view === 'edit') { e.preventDefault(); save(true); toast('Saved', 'ok'); } if ((e.ctrlKey || e.metaKey) && e.key === 'p' && view === 'edit') { e.preventDefault(); printHBL(); } });
window.addEventListener('resize', () => { if (view === 'edit' && etab === 'hbl') fitDoc(); });
window.addEventListener('beforeunload', () => { if (view === 'edit') save(true); });
function saveSettingsFromForm() { $$('[data-s]').forEach(el => { const p = el.dataset.s.split('.'); let o = S; for (let i = 0; i < p.length - 1; i++) o = o[p[i]] = o[p[i]] || {}; o[p.at(-1)] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; }); saveS(); setSaved(); renderAside(); }

/* ======================= init ======================= */
/* links from Shipment Tracking: #find=MGL-… opens that job's B/L file (or lists them when there are several) */
function findRef() {
  const m = /^#find=([A-Za-z0-9-]{4,30})$/.exec(location.hash); if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  const ref = m[1].toUpperCase(), L = list().filter(o => String(o.ref || '').toUpperCase() === ref);
  if (L.length === 1) return openFile(L[0].id);
  show('list'); $('#f-q').value = ref; renderList(); if (!L.length) toast(`No B/L file for ${ref} in your scope`, 'err');
}
(async function init() {
  try { await document.fonts.load('9px Carlito'); } catch (e) {}
  $('#dl-crm').innerHTML = crmOrgs().slice(0, 3000).map(o => `<option value="${esc(o.name)}">${esc((o.types || []).join(', '))}${o.city ? ' · ' + esc(o.city) : ''}</option>`).join('');
  $('#f-status').innerHTML = `<option value="">All statuses</option><option value="open">Open (not released)</option>${STATUSES.map(s => `<option>${s}</option>`).join('')}`;
  setSaved(); updateCounts(); show('dash');
  if (apiOn()) syncFromServer(true).then(() => { flush(); updateCounts(); if (view === 'dash') renderDash(); if (view === 'list') renderList(); findRef(); });
  else findRef();
})();
/* header search: Enter opens the list view filtered by the typed text (no inline handler, so the strict CSP applies) */
document.getElementById('gsearch')?.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const t = e.currentTarget; document.querySelector(`[data-nav=${t.dataset.gnav}]`)?.click(); setTimeout(() => { const q = document.getElementById('f-q'); if (q) { q.value = t.value; q.dispatchEvent(new Event('input', { bubbles: true })); } }, 50); });
