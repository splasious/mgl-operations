/* =====================================================================
 * AES / ITN — the EEI rules, in one place (server and browser use this same file)
 * ---------------------------------------------------------------------
 * Electronic Export Information under 15 CFR Part 30 (Foreign Trade Regulations), entered in the order of
 * ACE AESDirect: 1 Shipment · 2 Parties · 3 Commodities (+ used vehicles) · 4 Transportation (+ equipment).
 * - normalize(w): the worksheet as stored (trimmed, capped, numbers as numbers)
 * - check(w, ctx): every problem with the field it belongs to — e = must fix before sending, w = check, i = note
 * - deadline(w, ctx): latest time to have the ITN (15 CFR 30.4(b); used vehicles 72 h, 19 CFR 192.2)
 * - exemptions(w): the NOEEI legends the shipment qualifies for (30.37(a) value, 30.36 Canada)
 * - eei(w, meta): the filing as sent to the AES provider ("mgl-eei/1" JSON, upper case like AES)
 * The code lists hold the values MGL uses; anything else valid can still be typed.
 * ===================================================================== */
(function (root, factory) { const X = factory(); if (typeof module === 'object' && module.exports) module.exports = X; else root.AESRULES = X; })(this, function () {
'use strict';
const MOT = { 10: 'Vessel, non-container', 11: 'Vessel, container', 12: 'Border, water-borne', 20: 'Rail, non-container', 21: 'Rail, container', 30: 'Truck, non-container',
  31: 'Truck, container', 32: 'Auto', 33: 'Pedestrian', 34: 'Road, other', 40: 'Air, non-container', 41: 'Air, container', 50: 'Mail', 60: 'Passenger, hand-carried', 70: 'Fixed transport installation' };
const VESSEL = ['10', '11', '12'], AIR = ['40', '41'], RAIL = ['20', '21'], TRUCK = ['30', '31', '32', '33', '34'], CONTAINER = ['11', '21', '31', '41'];
/* Schedule D ports of export MGL uses most (any 4-digit Schedule D code can be typed) */
const PORTS = { 5201: 'Miami, FL (seaport)', 5203: 'Port Everglades, FL', 5204: 'West Palm Beach, FL', 5206: 'Miami International Airport, FL', 1801: 'Tampa, FL', 1803: 'Jacksonville, FL',
  1703: 'Savannah, GA', 1601: 'Charleston, SC', 1401: 'Norfolk, VA', 1303: 'Baltimore, MD', 1101: 'Philadelphia, PA', 4601: 'Newark, NJ', 1001: 'New York, NY', 4701: 'JFK Airport, NY',
  '0401': 'Boston, MA', 2002: 'New Orleans, LA', 5301: 'Houston, TX', 2304: 'Laredo, TX', 5501: 'Dallas–Fort Worth, TX', 2704: 'Los Angeles, CA', 2709: 'Long Beach, CA', 3001: 'Seattle, WA', 3002: 'Tacoma, WA' };
const EIC = { OS: 'All other exports', HH: 'Household and personal effects', HV: 'Personally-owned vehicles', TE: 'Temporary exports (not by carnet)', CH: 'Goods donated for charity', LV: 'Low value (licensed items)' };
const ID_TYPE = { E: 'EIN (IRS employer number)', D: 'DUNS', T: 'Foreign entity reference' };
const CONSIGNEE_TYPE = { D: 'Direct consumer', G: 'Government entity', R: 'Reseller', O: 'Other / unknown' };
const UOM = { X: 'No quantity', NO: 'Number', KG: 'Kilograms', T: 'Metric tons', L: 'Liters', M: 'Meters', M2: 'Square meters', M3: 'Cubic meters', DOZ: 'Dozens', PRS: 'Pairs', GR: 'Grams', BBL: 'Barrels' };
const LICENSE = { C33: 'NLR — no license required' };
const INBOND = { 70: 'Not in-bond' };
const RESPONSES = { ACCEPTED: 'Accepted', WARNING: 'Accepted with warning', VERIFY: 'Accepted — verify', COMPLIANCE: 'Compliance alert', INFORMATIONAL: 'Informational', FATAL: 'Rejected (fatal error)' };
const EMBARGO = ['CU', 'IR', 'KP', 'SY'], RESTRICTED = ['RU', 'BY'];
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR VI GU AS MP'.split(' ');
const COUNTRIES = Object.fromEntries('AD Andorra|AE United Arab Emirates|AF Afghanistan|AG Antigua and Barbuda|AI Anguilla|AL Albania|AM Armenia|AO Angola|AR Argentina|AT Austria|AU Australia|AW Aruba|AZ Azerbaijan|BA Bosnia and Herzegovina|BB Barbados|BD Bangladesh|BE Belgium|BF Burkina Faso|BG Bulgaria|BH Bahrain|BI Burundi|BJ Benin|BM Bermuda|BN Brunei|BO Bolivia|BQ Bonaire, Sint Eustatius and Saba|BR Brazil|BS Bahamas|BT Bhutan|BW Botswana|BY Belarus|BZ Belize|CA Canada|CD Congo (Kinshasa)|CF Central African Republic|CG Congo (Brazzaville)|CH Switzerland|CI Côte d’Ivoire|CL Chile|CM Cameroon|CN China|CO Colombia|CR Costa Rica|CU Cuba|CV Cabo Verde|CW Curaçao|CY Cyprus|CZ Czechia|DE Germany|DJ Djibouti|DK Denmark|DM Dominica|DO Dominican Republic|DZ Algeria|EC Ecuador|EE Estonia|EG Egypt|ER Eritrea|ES Spain|ET Ethiopia|FI Finland|FJ Fiji|FR France|GA Gabon|GB United Kingdom|GD Grenada|GE Georgia|GF French Guiana|GH Ghana|GI Gibraltar|GM Gambia|GN Guinea|GP Guadeloupe|GQ Equatorial Guinea|GR Greece|GT Guatemala|GW Guinea-Bissau|GY Guyana|HK Hong Kong|HN Honduras|HR Croatia|HT Haiti|HU Hungary|ID Indonesia|IE Ireland|IL Israel|IN India|IQ Iraq|IR Iran|IS Iceland|IT Italy|JM Jamaica|JO Jordan|JP Japan|KE Kenya|KG Kyrgyzstan|KH Cambodia|KM Comoros|KN Saint Kitts and Nevis|KP North Korea|KR South Korea|KW Kuwait|KY Cayman Islands|KZ Kazakhstan|LA Laos|LB Lebanon|LC Saint Lucia|LK Sri Lanka|LR Liberia|LS Lesotho|LT Lithuania|LU Luxembourg|LV Latvia|LY Libya|MA Morocco|MC Monaco|MD Moldova|ME Montenegro|MG Madagascar|MK North Macedonia|ML Mali|MM Burma (Myanmar)|MN Mongolia|MO Macau|MQ Martinique|MR Mauritania|MS Montserrat|MT Malta|MU Mauritius|MV Maldives|MW Malawi|MX Mexico|MY Malaysia|MZ Mozambique|NA Namibia|NC New Caledonia|NE Niger|NG Nigeria|NI Nicaragua|NL Netherlands|NO Norway|NP Nepal|NZ New Zealand|OM Oman|PA Panama|PE Peru|PF French Polynesia|PG Papua New Guinea|PH Philippines|PK Pakistan|PL Poland|PT Portugal|PY Paraguay|QA Qatar|RE Réunion|RO Romania|RS Serbia|RU Russia|RW Rwanda|SA Saudi Arabia|SB Solomon Islands|SC Seychelles|SD Sudan|SE Sweden|SG Singapore|SI Slovenia|SK Slovakia|SL Sierra Leone|SN Senegal|SO Somalia|SR Suriname|SS South Sudan|ST São Tomé and Príncipe|SV El Salvador|SX Sint Maarten|SY Syria|SZ Eswatini|TC Turks and Caicos Islands|TD Chad|TG Togo|TH Thailand|TJ Tajikistan|TL Timor-Leste|TM Turkmenistan|TN Tunisia|TO Tonga|TR Türkiye|TT Trinidad and Tobago|TW Taiwan|TZ Tanzania|UA Ukraine|UG Uganda|UY Uruguay|UZ Uzbekistan|VC Saint Vincent and the Grenadines|VE Venezuela|VG British Virgin Islands|VN Vietnam|VU Vanuatu|WS Samoa|YE Yemen|ZA South Africa|ZM Zambia|ZW Zimbabwe'.split('|').map(x => [x.slice(0, 2), x.slice(3)]));
const NOEEI = { '30.37(a)': 'NOEEI 30.37(a)', '30.36': 'NOEEI 30.36' };
/* ACE field lengths (longer text is cut by AES or refused) */
const MAX = { name: 30, address: 32, city: 25, contact: 33, description: 45, conveyance: 23, equip: 14, seal: 15, title: 15, transport_ref: 30 };

/* ---------------- worksheet ---------------- */
const PARTY_KEYS = ['name', 'id_type', 'id_no', 'contact', 'phone', 'email', 'address1', 'address2', 'city', 'state', 'postal', 'country', 'consignee_type', 'crm_org_id'];
const ROLES = ['usppi', 'consignee', 'intermediate', 'agent', 'fppi'];
const S = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const U = (v, n) => S(v, n).toUpperCase();
const num = v => { if (v === '' || v == null) return null; const x = parseFloat(String(v).replace(/[,$\s]/g, '')); return Number.isFinite(x) ? x : null; };
const digits = v => String(v ?? '').replace(/\D/g, '');
function normalize(w) {
  w = w && typeof w === 'object' ? w : {};
  const s = w.shipment || {}, out = { shipment: {
    filing_type: s.filing_type === 'routed' ? 'routed' : 'standard', related: s.related === 'Y' ? 'Y' : s.related === 'N' ? 'N' : '', hazmat: s.hazmat === 'Y' ? 'Y' : 'N',
    state_origin: U(s.state_origin, 2), country_dest: U(s.country_dest, 2), inbond: S(s.inbond, 2) || '70', inbond_no: U(s.inbond_no, 15), ftz: U(s.ftz, 12),
    mot: S(s.mot, 2), port_export: digits(s.port_export).slice(0, 4), port_unlading: digits(s.port_unlading).slice(0, 5), depart_date: /^\d{4}-\d{2}-\d{2}$/.test(s.depart_date || '') ? s.depart_date : '',
    depart_time: /^\d{2}:\d{2}$/.test(s.depart_time || '') ? s.depart_time : '', carrier_scac: U(s.carrier_scac, 4).replace(/[^A-Z0-9]/g, ''), vessel: U(s.vessel, 40), voyage: U(s.voyage, 20),
    transport_ref: U(s.transport_ref, 40), exemption: S(s.exemption, 40), note: S(s.note, 500) } };
  for (const r of ROLES) { const p = w[r] || {}; out[r] = {}; for (const k of PARTY_KEYS) out[r][k] = S(p[k], k === 'email' ? 120 : 80); out[r].country = U(out[r].country, 2); out[r].state = U(out[r].state, 3); }
  out.usppi.country = out.usppi.country || 'US'; out.agent.country = out.agent.country || 'US';
  out.lines = (Array.isArray(w.lines) ? w.lines : []).slice(0, 99).map(l => ({ eic: U(l.eic, 2) || 'OS', schedule_b: digits(l.schedule_b).slice(0, 10), description: S(l.description, 60),
    qty1: num(l.qty1), uom1: U(l.uom1, 3), qty2: num(l.qty2), uom2: U(l.uom2, 3), weight_kg: num(l.weight_kg), value_usd: num(l.value_usd) == null ? null : Math.round(num(l.value_usd)),
    origin: l.origin === 'F' ? 'F' : 'D', license_type: U(l.license_type, 3) || 'C33', license_no: U(l.license_no, 20), eccn: U(l.eccn, 10), used_vehicle: !!l.used_vehicle }))
    .filter(l => l.schedule_b || l.description || l.value_usd != null || l.used_vehicle);
  out.vehicles = (Array.isArray(w.vehicles) ? w.vehicles : []).slice(0, 300).map(v => ({ line_no: Math.max(1, parseInt(v.line_no, 10) || 1), id_type: v.id_type === 'P' ? 'P' : 'V',
    vin: U(v.vin, 25).replace(/[^A-Z0-9]/g, ''), year: parseInt(v.year, 10) || null, make_model: S(v.make_model, 60), title_no: U(v.title_no, 25), title_state: U(v.title_state, 3), value_usd: num(v.value_usd) == null ? null : Math.round(num(v.value_usd)) }))
    .filter(v => v.vin || v.title_no || v.make_model);
  out.equipment = (Array.isArray(w.equipment) ? w.equipment : []).slice(0, 200).map(e => ({ equip_no: U(e.equip_no, 20).replace(/[^A-Z0-9]/g, ''), seal_no: U(e.seal_no, 20) })).filter(e => e.equip_no || e.seal_no);
  return out;
}

/* ---------------- identifiers ---------------- */
/* VIN check digit (position 9) — required on North American VINs (first character 1–5) */
function vinCheck(vin) {
  vin = String(vin || '').toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return /[IOQ]/.test(vin) && vin.length === 17 ? 'letters I, O and Q are never used in a VIN' : 'a VIN has 17 letters and digits';
  if (!/^[1-5]/.test(vin)) return null;
  const T = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 }, W = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  const sum = [...vin].reduce((a, ch, i) => a + (/\d/.test(ch) ? +ch : T[ch]) * W[i], 0), c = sum % 11 === 10 ? 'X' : String(sum % 11);
  return c === vin[8] ? null : `check digit does not match (should be ${c}) — a digit was probably typed wrong`;
}
/* ISO 6346 container number check digit */
function containerCheck(no) {
  if (!/^[A-Z]{4}\d{7}$/.test(no)) return /^[A-Z]{4}\d{6}$/.test(no) ? null : 'a container number is 4 letters + 7 digits';
  const val = ch => { if (/\d/.test(ch)) return +ch; const v = ch.charCodeAt(0) - 55; return v + Math.floor((v - 1) / 10); };
  const sum = [...no.slice(0, 10)].reduce((a, ch, i) => a + val(ch) * 2 ** i, 0);
  return (sum % 11) % 10 === +no[10] ? null : 'check digit does not match';
}
const isVessel = m => VESSEL.includes(m), isAir = m => AIR.includes(m);

/* ---------------- deadline: when the ITN must be in hand ---------------- */
function hoursBefore(mot, used) {
  if (used) return { h: 72, rule: 'Used vehicles: the ITN with the vehicle documents to CBP 72 hours before export (19 CFR 192.2)' };
  if (isVessel(mot)) return { h: 24, rule: 'Vessel: 24 hours before the cargo is loaded (15 CFR 30.4(b)(2))' };
  if (isAir(mot)) return { h: 2, rule: 'Air: 2 hours before departure (15 CFR 30.4(b)(2))' };
  if (TRUCK.includes(mot)) return { h: 1, rule: 'Truck: 1 hour before the truck reaches the border (15 CFR 30.4(b)(2))' };
  if (RAIL.includes(mot)) return { h: 2, rule: 'Rail: 2 hours before the train reaches the border (15 CFR 30.4(b)(2))' };
  return { h: 2, rule: 'Other modes: 2 hours before export (15 CFR 30.4(b)(2))' };
}
const addH = (at, h) => { const d = new Date(at + ':00Z'); d.setUTCHours(d.getUTCHours() - h); return d.toISOString().slice(0, 16); };
/* ctx.cutoff: the earliest cut-off on the dock receipt ('YYYY-MM-DDTHH:MM'); the ITN is due by the earlier of the two */
function deadline(w, ctx = {}) {
  const s = w.shipment || {}, used = (w.vehicles || []).length > 0 || (w.lines || []).some(l => l.used_vehicle);
  if (!s.depart_date) return null;
  const dep = s.depart_date + 'T' + (s.depart_time || '00:00'), { h, rule } = hoursBefore(s.mot, used), legal = addH(dep, h);
  const okCut = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(ctx.cutoff || '') && ctx.cutoff < legal;
  /* a cut-off more than 3 weeks before departure belongs to an earlier sailing (the DR was not updated after a roll) */
  const stale = okCut && Date.parse(dep + ':00Z') - Date.parse(ctx.cutoff + ':00Z') > 21 * 864e5, cut = okCut && !stale ? ctx.cutoff : null;
  return { at: cut || legal, legal, rule, by_cutoff: !!cut, depart: dep, stale_cutoff: stale ? ctx.cutoff : null };
}

/* ---------------- exemptions: is EEI needed at all? ---------------- */
function exemptions(w) {
  const s = w.shipment || {}, lines = w.lines || [], why = [];
  const licensed = lines.some(l => l.license_type && l.license_type !== 'C33'), used = (w.vehicles || []).length > 0 || lines.some(l => l.used_vehicle);
  const bySb = {}; for (const l of lines) bySb[l.schedule_b || '?'] = (bySb[l.schedule_b || '?'] || 0) + (l.value_usd || 0);
  const over = Object.entries(bySb).filter(([, v]) => v > 2500);
  if (used) why.push('used self-propelled vehicles always need EEI (15 CFR 30.2)');
  if (licensed) why.push('a line needs an export license');
  if (EMBARGO.includes(s.country_dest)) why.push('the destination is under embargo / sanctions');
  if (s.filing_type === 'routed') why.push('routed export transactions are filed');
  const out = [];
  if (!why.length && lines.length && !over.length) out.push({ legend: NOEEI['30.37(a)'], text: 'Each Schedule B number is $2,500 or less and no license is needed (15 CFR 30.37(a))' });
  if (!why.length && s.country_dest === 'CA') out.push({ legend: NOEEI['30.36'], text: 'Exports to Canada of goods that need no license (15 CFR 30.36)' });
  return { allowed: out, blockers: why, over: over.map(([sb, v]) => ({ schedule_b: sb, value: v })) };
}

/* ---------------- the checks ---------------- */
/* ctx: { srn, now: 'YYYY-MM-DDTHH:MM' (New York), cutoff, sent: bool } */
function check(w, ctx = {}) {
  const out = [], add = (lv, step, f, msg) => out.push({ lv, step, f, msg });
  const s = w.shipment || {}, mot = s.mot, exempt = !!s.exemption;
  const need = (p, f, step, label) => { if (!S(p)) add('e', step, f, label + ' is missing'); };
  const long = (v, n, step, f, label) => { if (S(v).length > n) add('w', step, f, `${label} is longer than ACE allows (${n} characters) — shorten it`); };
  /* 1 · shipment */
  if (ctx.srn != null && !/^[A-Z0-9]{1,17}$/.test(ctx.srn)) add('e', 1, 'srn', 'Shipment Reference Number: 1–17 letters and digits');
  if (!/^[A-Z]{2}$/.test(s.country_dest || '')) add('e', 1, 'shipment.country_dest', 'Country of ultimate destination is missing');
  else if (s.country_dest === 'US') add('e', 1, 'shipment.country_dest', 'The country of ultimate destination cannot be the United States');
  else if (!COUNTRIES[s.country_dest]) add('w', 1, 'shipment.country_dest', `Country code ${s.country_dest} is not in MGL's list — check it (ISO 2-letter code)`);
  if (EMBARGO.includes(s.country_dest)) add('e', 1, 'shipment.country_dest', `${COUNTRIES[s.country_dest]} is under US embargo / sanctions — stop: Management and a compliance review (BIS / OFAC license) before anything is filed`);
  else if (RESTRICTED.includes(s.country_dest)) add('w', 1, 'shipment.country_dest', `${COUNTRIES[s.country_dest]}: wide US export controls apply — check every line for a license requirement before filing`);
  if (exempt) {
    const ex = exemptions(w);
    if (!ex.allowed.some(x => x.legend === s.exemption)) add('e', 1, 'shipment.exemption', `${s.exemption} does not apply: ${ex.blockers.concat(ex.over.length ? [`Schedule B ${ex.over.map(o => o.schedule_b + ' is $' + o.value.toLocaleString('en-US')).join(', ')} (over $2,500)`] : [], s.exemption === NOEEI['30.36'] && s.country_dest !== 'CA' ? ['the destination is not Canada'] : []).join('; ') || 'check the shipment'} — file EEI instead`);
  }
  if (!exempt) {
    if (!STATES.includes(s.state_origin || '')) add('e', 1, 'shipment.state_origin', 'State of origin (2-letter US state where the goods start their journey to the port) is missing');
    if (!['Y', 'N'].includes(s.related)) add('e', 1, 'shipment.related', 'Related parties: answer Yes or No (USPPI and ultimate consignee related by 10% ownership or more?)');
    if (s.inbond && s.inbond !== '70' && !s.inbond_no) add('e', 1, 'shipment.inbond_no', 'In-bond shipments need the in-bond entry number');
    if (s.inbond && !/^\d{2}$/.test(s.inbond)) add('e', 1, 'shipment.inbond', 'In-bond code is 2 digits (70 = not in-bond)');
    if (s.hazmat === 'Y') add('i', 1, 'shipment.hazmat', 'Hazardous materials: make sure the dangerous goods declaration matches the commodity lines');
  }
  /* 2 · parties */
  const party = (r, label, step, opt) => {
    const p = w[r] || {}, any = PARTY_KEYS.some(k => k !== 'country' && k !== 'id_type' && k !== 'consignee_type' && S(p[k]));
    if (opt && !any) return;
    need(p.name, r + '.name', step, label + ' name'); long(p.name, MAX.name, step, r + '.name', label + ' name');
    need(p.address1, r + '.address1', step, label + ' address'); long(p.address1, MAX.address, step, r + '.address1', label + ' address'); long(p.address2, MAX.address, step, r + '.address2', label + ' address line 2');
    need(p.city, r + '.city', step, label + ' city'); long(p.city, MAX.city, step, r + '.city', label + ' city');
    if (!/^[A-Z]{2}$/.test(p.country || '')) add('e', step, r + '.country', label + ' country is missing');
    return p;
  };
  if (!exempt) {
    const u = party('usppi', 'USPPI', 2);
    if (u) {
      if (u.country !== 'US') add('e', 2, 'usppi.country', 'The USPPI is the US seller / exporter — its address must be in the United States');
      if (!STATES.includes(u.state)) add('e', 2, 'usppi.state', 'USPPI state is missing');
      if (!/^\d{5}(\d{4})?$/.test(digits(u.postal))) add('e', 2, 'usppi.postal', 'USPPI ZIP code: 5 or 9 digits');
      if (!['E', 'D'].includes(u.id_type)) add('e', 2, 'usppi.id_type', 'USPPI ID type: EIN or DUNS');
      if (!/^\d{9}$/.test(digits(u.id_no))) add('e', 2, 'usppi.id_no', `USPPI ${u.id_type === 'D' ? 'DUNS' : 'EIN'} must be 9 digits`);
      if (!S(u.contact)) add('e', 2, 'usppi.contact', 'USPPI contact name is missing'); else if (S(u.contact).split(' ').length < 2) add('w', 2, 'usppi.contact', 'USPPI contact: first and last name');
      if (digits(u.phone).length < 10) add('e', 2, 'usppi.phone', 'USPPI contact phone (10 digits) is missing');
    }
    const c = party('consignee', 'Ultimate consignee', 2);
    if (c) {
      if (!CONSIGNEE_TYPE[c.consignee_type]) add('e', 2, 'consignee.consignee_type', 'Ultimate consignee type: direct consumer, government, reseller or other');
      if (c.country && s.country_dest && c.country !== s.country_dest) add('w', 2, 'consignee.country', `The consignee is in ${COUNTRIES[c.country] || c.country} but the destination is ${COUNTRIES[s.country_dest] || s.country_dest} — the country of ultimate destination is where the goods are finally used`);
      if (/^(TO ORDER|ORDER OF|TO THE ORDER)/i.test(c.name || '')) add('e', 2, 'consignee.name', '"To order" is not an ultimate consignee — enter the real buyer / end user');
    }
    party('intermediate', 'Intermediate consignee', 2, true);
    const a = w.agent || {};
    if (S(a.name) || S(a.id_no)) {
      need(a.name, 'agent.name', 2, 'Authorized agent name');
      if (!/^\d{9}$/.test(digits(a.id_no))) add('e', 2, 'agent.id_no', 'Authorized agent (MGL) EIN must be 9 digits — set it once in AES / ITN → Settings');
      if (!S(a.contact)) add('w', 2, 'agent.contact', 'Authorized agent contact name is missing');
    } else add('w', 2, 'agent.name', 'Authorized agent (MGL as filer) is empty — fill MGL\'s details once in AES / ITN → Settings');
    if (s.filing_type === 'routed') party('fppi', 'FPPI (foreign principal party)', 2);
  }
  /* 3 · commodities */
  const lines = w.lines || [], veh = w.vehicles || [];
  if (!lines.length) add('e', 3, 'lines', 'Add at least one commodity line');
  const seen = {};
  lines.forEach((l, k) => {
    const f = x => `lines.${k}.${x}`, L = `Line ${k + 1}`, step = 3;
    if (!/^\d{10}$/.test(l.schedule_b)) add('e', step, f('schedule_b'), `${L}: Schedule B / HTS number must be 10 digits`);
    if (!S(l.description)) add('e', step, f('description'), `${L}: commodity description is missing`); else long(l.description, MAX.description, step, f('description'), `${L}: description`);
    if (!EIC[l.eic] && !/^[A-Z]{2}$/.test(l.eic)) add('e', step, f('eic'), `${L}: export information code (e.g. OS)`);
    if (l.uom1 !== 'X' && !(l.qty1 > 0)) add('e', step, f('qty1'), `${L}: quantity is missing (or choose unit X — no quantity)`);
    if (l.qty1 != null && !Number.isInteger(l.qty1)) add('w', step, f('qty1'), `${L}: AES quantities are whole numbers`);
    if (!/^[A-Z0-9]{1,3}$/.test(l.uom1 || '')) add('e', step, f('uom1'), `${L}: unit of measure is missing (from the Schedule B number)`);
    if (!(l.value_usd >= 1)) add('e', step, f('value_usd'), `${L}: value in whole US dollars is missing`);
    if ([...VESSEL, ...AIR, ...RAIL, '30', '31'].includes(mot) && !(l.weight_kg >= 1)) add('e', step, f('weight_kg'), `${L}: shipping weight (kg) is missing`);
    if (l.weight_kg != null && l.weight_kg > 0 && l.weight_kg < 1) add('w', step, f('weight_kg'), `${L}: AES weight is in whole kilograms`);
    if (l.license_type !== 'C33' && !l.license_no) add('e', step, f('license_no'), `${L}: license number (or license exception symbol) is missing for license type ${l.license_type}`);
    if (l.license_type !== 'C33' && !l.eccn) add('w', step, f('eccn'), `${L}: ECCN is missing for a licensed line`);
    if (l.eccn && !/^([0-9][A-E][0-9]{3}[A-Z0-9.]*|EAR99)$/.test(l.eccn)) add('w', step, f('eccn'), `${L}: ECCN looks wrong (e.g. 5A992 or EAR99)`);
    if (l.used_vehicle && !/^87(0[1-5]|11)/.test(l.schedule_b)) add('w', step, f('schedule_b'), `${L}: used vehicles are usually Schedule B 8703 / 8704 / 8711 — check the number`);
    const vs = veh.filter(v => v.line_no === k + 1);
    if (l.used_vehicle && !vs.length) add('e', step, f('used_vehicle'), `${L}: add the used vehicles (VIN, title number, title state)`);
    if (l.used_vehicle && l.uom1 === 'NO' && l.qty1 && vs.length && l.qty1 !== vs.length) add('w', step, f('qty1'), `${L}: quantity ${l.qty1} but ${vs.length} vehicle${vs.length > 1 ? 's' : ''} listed`);
    const vv = vs.reduce((a, v) => a + (v.value_usd || 0), 0); if (vv && l.value_usd && vv !== l.value_usd) add('w', step, f('value_usd'), `${L}: line value $${l.value_usd.toLocaleString('en-US')} but the vehicles add up to $${vv.toLocaleString('en-US')}`);
    const key = [l.schedule_b, l.origin, l.license_type, l.license_no, l.eic, l.used_vehicle].join('|');
    if (l.schedule_b && seen[key] != null) add('w', step, f('schedule_b'), `${L}: same Schedule B, origin and license as line ${seen[key] + 1} — AES expects them combined on one line`); else seen[key] = k;
  });
  const vins = {};
  veh.forEach((v, k) => {
    const f = x => `vehicles.${k}.${x}`, V = `Vehicle ${k + 1}`;
    if (!lines[v.line_no - 1]?.used_vehicle) add('e', 3, f('line_no'), `${V}: belongs to line ${v.line_no}, which is not marked as used vehicles`);
    if (v.id_type === 'V') { const why = vinCheck(v.vin); if (!v.vin) add('e', 3, f('vin'), `${V}: VIN is missing`); else if (why) add('e', 3, f('vin'), `${V}: VIN ${v.vin} — ${why}`); }
    else if (!v.vin) add('e', 3, f('vin'), `${V}: product ID is missing`);
    if (v.vin && vins[v.vin] != null) add('e', 3, f('vin'), `${V}: VIN ${v.vin} is listed twice (also vehicle ${vins[v.vin] + 1})`); else if (v.vin) vins[v.vin] = k;
    if (!v.title_no) add('e', 3, f('title_no'), `${V}: title number is missing`); else long(v.title_no, MAX.title, 3, f('title_no'), `${V}: title number`);
    if (!v.title_state) add('e', 3, f('title_state'), `${V}: title state is missing`); else if (!/^[A-Z]{2}$/.test(v.title_state)) add('w', 3, f('title_state'), `${V}: title state is a 2-letter code`);
    if (v.year && (v.year < 1900 || v.year > new Date().getFullYear() + 1)) add('w', 3, f('year'), `${V}: model year ${v.year} looks wrong`);
  });
  /* 4 · transportation */
  if (!exempt) {
    if (!MOT[mot]) add('e', 4, 'shipment.mot', 'Mode of transport is missing');
    if (!/^\d{4}$/.test(s.port_export || '')) add('e', 4, 'shipment.port_export', 'Port of export (4-digit Schedule D code, e.g. 5201 Miami) is missing');
    if (isVessel(mot) && !/^\d{5}$/.test(s.port_unlading || '')) add('e', 4, 'shipment.port_unlading', 'Port of unlading (5-digit Schedule K code of the foreign port) is required for vessel shipments');
    else if (isAir(mot) && !s.port_unlading) add('w', 4, 'shipment.port_unlading', 'Port of unlading (airport code) is missing');
    if (!s.depart_date) add('e', 4, 'shipment.depart_date', 'Date of export (planned departure) is missing');
    if ([...VESSEL, ...AIR, ...RAIL, '30', '31'].includes(mot)) {
      if (!s.carrier_scac) add('e', 4, 'shipment.carrier_scac', `Carrier ${isAir(mot) ? 'IATA code' : 'SCAC'} is missing`);
      else if (isVessel(mot) && !/^[A-Z]{4}$/.test(s.carrier_scac)) add('e', 4, 'shipment.carrier_scac', 'Ocean carrier SCAC is 4 letters (e.g. MAEU, MSCU)');
      else if (isAir(mot) && !/^[A-Z0-9]{2,3}$/.test(s.carrier_scac)) add('e', 4, 'shipment.carrier_scac', 'Airline code is 2–3 characters');
    }
    if (isVessel(mot)) { if (!s.vessel) add('e', 4, 'shipment.vessel', 'Conveyance (vessel) name is missing'); else long(s.vessel, MAX.conveyance, 4, 'shipment.vessel', 'Vessel name'); }
    if ((isVessel(mot) || isAir(mot)) && !s.transport_ref) add('e', 4, 'shipment.transport_ref', `Transportation reference (${isAir(mot) ? 'air waybill' : 'carrier booking'} no.) is missing`);
    const eq = w.equipment || [];
    if (mot === '11' && !eq.length) add('e', 4, 'equipment', 'Containerized vessel cargo: add the container number(s)');
    else if (CONTAINER.includes(mot) && !eq.length) add('w', 4, 'equipment', 'Containerized shipment: add the container number(s)');
    eq.forEach((e, k) => {
      const why = e.equip_no ? containerCheck(e.equip_no) : 'is missing';
      if (why) add(e.equip_no && /check digit/.test(why) ? 'w' : 'e', 4, `equipment.${k}.equip_no`, `Container ${k + 1}: ${e.equip_no || ''} ${why}`.replace('  ', ' '));
      if (!e.seal_no && mot === '11') add('w', 4, `equipment.${k}.seal_no`, `Container ${k + 1}: seal number is missing`);
      else long(e.seal_no, MAX.seal, 4, `equipment.${k}.seal_no`, `Container ${k + 1}: seal`);
    });
  }
  /* timing */
  const dl = deadline(w, ctx);
  if (dl && ctx.now && !ctx.sent && !exempt) {
    if (dl.depart < ctx.now) add('e', 4, 'shipment.depart_date', 'The departure date has passed — EEI is filed before departure (MGL does not file post-departure); check the date or speak to Management');
    else if (dl.at < ctx.now) add('w', 4, 'shipment.depart_date', `Late: the ITN was due by ${dl.at.replace('T', ' ')} — ${dl.rule}. File now and tell the carrier / terminal`);
  }
  if (dl && dl.stale_cutoff && !ctx.sent) add('w', 4, 'shipment.depart_date', `The dock receipt cut-off (${dl.stale_cutoff.replace('T', ' ')}) is more than 3 weeks before departure — probably from an earlier sailing. Update the cut-offs on the dock receipt`);
  const ex = exemptions(w);
  if (!exempt && ex.allowed.length && lines.length) add('i', 1, 'shipment.exemption', `EEI may not be needed: ${ex.allowed.map(x => x.legend).join(' or ')} — ${ex.allowed[0].text}. Filing anyway is allowed.`);
  const order = { e: 0, w: 1, i: 2 };
  return out.sort((a, b) => order[a.lv] - order[b.lv] || a.step - b.step);
}

/* ---------------- the filing as sent ---------------- */
function eei(w, meta = {}) {
  const s = w.shipment, P = p => p && S(p.name) ? { name: U(p.name, 60), id_type: p.id_type || undefined, id: digits(p.id_no) || undefined, contact: U(p.contact, 60) || undefined, phone: digits(p.phone) || undefined,
    email: S(p.email) || undefined, address1: U(p.address1, 60), address2: U(p.address2, 60) || undefined, city: U(p.city, 40), state: U(p.state, 3) || undefined, postal: S(p.postal, 12) || undefined,
    country: p.country, consignee_type: p.consignee_type || undefined } : undefined;
  const body = { schema: 'mgl-eei/1', environment: meta.environment || 'test', action: meta.action || 'add',
    filer: P(w.agent) ? { id_type: 'E', id: digits(w.agent.id_no), name: U(w.agent.name, 60) } : undefined,
    shipment: { srn: meta.srn, itn: meta.itn || undefined, filing_option: '2', routed: s.filing_type === 'routed', related: s.related === 'Y', hazmat: s.hazmat === 'Y',
      mot: s.mot, port_export: s.port_export, port_unlading: s.port_unlading || undefined, country_destination: s.country_dest, state_origin: s.state_origin, departure_date: s.depart_date,
      carrier_id: s.carrier_scac || undefined, conveyance: s.vessel || undefined, transport_ref: s.transport_ref || undefined, inbond_code: s.inbond || '70', inbond_no: s.inbond_no || undefined,
      ftz: s.ftz || undefined, cancel_reason: meta.action === 'cancel' ? S(meta.reason, 200) || 'Shipment not exported' : undefined },
    parties: { usppi: P(w.usppi), ultimate_consignee: P(w.consignee), intermediate_consignee: P(w.intermediate), authorized_agent: P(w.agent), fppi: s.filing_type === 'routed' ? P(w.fppi) : undefined },
    commodities: (w.lines || []).map((l, k) => ({ line: k + 1, eic: l.eic, schedule_b: l.schedule_b, description: U(l.description, 45), qty1: l.qty1 ?? undefined, uom1: l.uom1, qty2: l.qty2 ?? undefined, uom2: l.uom2 || undefined,
      weight_kg: l.weight_kg != null ? Math.max(1, Math.round(l.weight_kg)) : undefined, value_usd: l.value_usd, origin: l.origin, license_type: l.license_type, license_no: l.license_no || undefined, eccn: l.eccn || undefined,
      used_vehicles: l.used_vehicle ? (w.vehicles || []).filter(v => v.line_no === k + 1).map(v => ({ id_type: v.id_type, id: v.vin, title_no: v.title_no, title_state: v.title_state })) : undefined })),
    equipment: (w.equipment || []).map(e => ({ number: e.equip_no, seal: e.seal_no || undefined })),
    reference: { mgl_ref: meta.mgl_ref, filing_id: meta.filing_id }, callback_url: meta.callback_url || undefined };
  return JSON.parse(JSON.stringify(body));   // drops the undefined keys
}
/* the part of the worksheet that AES sees — a change here after acceptance means a correction is due */
function content(w) { const b = eei(w, {}); delete b.environment; delete b.action; delete b.reference; delete b.callback_url; return b; }

return { MOT, PORTS, EIC, ID_TYPE, CONSIGNEE_TYPE, UOM, LICENSE, INBOND, RESPONSES, EMBARGO, RESTRICTED, STATES, COUNTRIES, NOEEI, MAX, ROLES, PARTY_KEYS, VESSEL, AIR, CONTAINER,
  normalize, check, deadline, exemptions, eei, content, vinCheck, containerCheck, hoursBefore };
});
