/* =====================================================================
 * AES / ITN — Electronic Export Information for every export (15 CFR Part 30)
 * ---------------------------------------------------------------------
 * The flow:  prepare → second check → send → AES answers → ITN on the dock receipt and House B/L
 *   1 · Every export job with a dock receipt or a confirmed booking and no filing yet is listed under "To prepare".
 *       A new filing is filled from Booking (carrier, vessel, ETD, booking no.), Dock Receipt (exporter, consignee,
 *       VINs, titles, containers, cut-offs), Documentation (B/L parties, containers & seals, Schedule B),
 *       CRM (EIN, address, contact) and Shipment Tracking (port codes) — and MGL's own agent details from Settings.
 *   2 · The checks (server/aes-rules.js, the same file the page runs) must show no errors; a second person checks it.
 *   3 · Send: keyed into ACE AESDirect by staff (the module records it), or through the AES provider API
 *       (server/integrations/aes.js). AES's answer comes back by the same call, a signed call-back or polling.
 *   4 · Accepted: the ITN is written to the linked dock receipt and House B/L. A later change (rolled vessel, new VIN,
 *       new value) asks for a correction; a cancelled booking asks for a cancellation (15 CFR 30.9).
 * Filings that were sent are kept 5 years (15 CFR 30.10); what was sent and what AES answered is never rewritten.
 * ===================================================================== */
'use strict';
const crypto = require('crypto');
const R = require('./aes-rules');

const TZ = 'America/New_York';
const REF_RE = /^[A-Z0-9]{2,8}-\d{4}-\d{3,8}$/, SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const BOSS = ['director', 'management'];
const OPEN_ST = ['draft', 'ready', 'sent', 'rejected', 'amend_needed', 'cancel_sent'];
const LABEL = { draft: 'Draft', ready: 'Checked — ready to send', sent: 'Sent — waiting for AES', accepted: 'Accepted', rejected: 'Rejected', amend_needed: 'Correction due',
  cancel_sent: 'Cancellation sent', cancelled: 'Cancelled', exempt: 'No EEI (exempt)' };
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const txt = (v, n) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); return s || null; };
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const nowNY = (plusMs = 0) => { const p = Object.fromEntries(FMT.formatToParts(new Date(Date.now() + plusMs)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
const hoursUntil = at => (Date.parse(at + 'Z') - Date.parse(nowNY() + 'Z')) / 36e5;
const ts16 = v => v ? (v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString() : String(v)).slice(0, 16).replace(' ', 'T') : null;
const fmtDT = at => at ? new Date(String(at).slice(0, 10) + 'T12:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }) + (String(at).slice(11, 16) && String(at).slice(11, 16) !== '00:00' ? ' ' + String(at).slice(11, 16) : '') : '';
const contentHash = w => sha(JSON.stringify(R.content(w)));

/* ---------- from MGL's records to AES codes ---------- */
const PORT_BY_LOCODE = { USMIA: '5201', USPEF: '5203', USPBI: '5204', USTPA: '1801', USJAX: '1803', USSAV: '1703', USCHS: '1601', USORF: '1401', USBAL: '1303', USPHL: '1101',
  USEWR: '4601', USNYC: '4601', USBOS: '0401', USMSY: '2002', USHOU: '5301', USLAX: '2704', USLGB: '2709', USSEA: '3001', USTIW: '3002' };
const PORT_BY_NAME = [[/everglades|fort lauderdale/i, '5203'], [/west palm/i, '5204'], [/miami/i, '5201'], [/jacksonville|jaxport|blount/i, '1803'], [/tampa/i, '1801'], [/savannah/i, '1703'],
  [/charleston/i, '1601'], [/norfolk|virginia/i, '1401'], [/baltimore/i, '1303'], [/philadelphia/i, '1101'], [/newark|elizabeth|new york|bayonne/i, '4601'], [/boston/i, '0401'],
  [/new orleans/i, '2002'], [/houston/i, '5301'], [/long beach/i, '2709'], [/los angeles/i, '2704'], [/tacoma/i, '3002'], [/seattle/i, '3001']];
const SCAC_BY_NAME = [[/maersk/i, 'MAEU'], [/\bmsc\b|mediterranean/i, 'MSCU'], [/cma|cgm/i, 'CMDU'], [/hapag/i, 'HLCU'], [/\bone\b|ocean network/i, 'ONEY'], [/evergreen/i, 'EGLV'],
  [/cosco/i, 'COSU'], [/oocl/i, 'OOLU'], [/yang ?ming/i, 'YMLU'], [/\bhmm\b|hyundai/i, 'HDMU'], [/\bzim\b/i, 'ZIMU'], [/hamburg s/i, 'SUDU'], [/\bapl\b/i, 'APLU'], [/seaboard/i, 'SMLU']];
const MOT_BY_MODE = { FCL: '11', LCL: '11', OOG: '11', RORO: '10', BB: '10', AIR: '40', FTL: '30', LTL: '30', TRUCK: '30' };
const COUNTRY_BY_NAME = Object.fromEntries([...Object.entries(R.COUNTRIES).map(([c, n]) => [n.toLowerCase(), c]), ['usa', 'US'], ['u.s.a.', 'US'], ['united states', 'US'],
  ['uae', 'AE'], ['u.a.e.', 'AE'], ['uk', 'GB'], ['england', 'GB'], ['turkey', 'TR'], ['ivory coast', 'CI'], ['cote d\'ivoire', 'CI'], ['burma', 'MM'], ['myanmar', 'MM'], ['russian federation', 'RU']]);
const digits = v => String(v ?? '').replace(/\D/g, '');
/* "ACME AUTO LLC\n100 NW 1ST ST\nMIAMI, FL 33101\nUSA\nEIN 59-1234567\nTEL 305 555 1212" → party fields */
function parseParty(text) {
  const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean), p = { name: lines[0] || '' };
  const rest = [];
  for (const l of lines.slice(1)) {
    let m;
    if ((m = /\b(?:EIN|IRS(?:\s*NO)?|TAX\s*ID|FED(?:ERAL)?\s*(?:TAX\s*)?ID)\s*(?:NO\.?|#)?\s*[:#.]?\s*(\d{2}-?\d{7})\b/i.exec(l))) { p.id_type = 'E'; p.id_no = digits(m[1]); continue; }
    if ((m = /\bDUNS\s*(?:NO\.?|#)?\s*[:#.]?\s*(\d{2}-?\d{3}-?\d{4})\b/i.exec(l))) { p.id_type = p.id_type || 'D'; p.id_no = p.id_no || digits(m[1]); continue; }
    if ((m = /\b(?:TEL|PHONE|PH|MOB|CELL)\.?\s*[:#.]?\s*([+\d][\d\s().-]{6,})/i.exec(l))) { p.phone = p.phone || m[1].trim(); const e = /([^\s@,;]+@[^\s@,;]+\.[a-z]{2,})/i.exec(l); if (e) p.email = e[1]; continue; }
    if ((m = /([^\s@,;]+@[^\s@,;]+\.[a-z]{2,})/i.exec(l))) { p.email = p.email || m[1]; continue; }
    if ((m = /^(?:ATTN|CONTACT|C\/O)\s*[:.]?\s*(.+)$/i.exec(l))) { p.contact = m[1]; continue; }
    if (/^(USCI|VAT|RUC|NIT|CNPJ|TIN|GSTIN|IEC|NTN|TRN)\b/i.test(l)) continue;
    rest.push(l);
  }
  const last = rest[rest.length - 1];
  if (last && COUNTRY_BY_NAME[last.toLowerCase().replace(/[.]+$/, '')]) { p.country = COUNTRY_BY_NAME[last.toLowerCase().replace(/[.]+$/, '')]; rest.pop(); }
  for (let k = rest.length - 1; k >= 0; k--) {
    const m = /^(.+?),?\s+([A-Z]{2})\.?,?\s+(\d{5}(?:-?\d{4})?)(?:,?\s*(USA|US|U\.S\.A\.))?$/i.exec(rest[k]);
    if (m && R.STATES.includes(m[2].toUpperCase())) { p.city = m[1].replace(/,$/, ''); p.state = m[2].toUpperCase(); p.postal = m[3]; p.country = p.country || 'US'; rest.splice(k, 1); break; }
    const c = /^(.+?),\s*([A-Za-z .']+)$/.exec(rest[k]);
    if (c && COUNTRY_BY_NAME[c[2].toLowerCase().trim()]) { p.city = c[1]; p.country = p.country || COUNTRY_BY_NAME[c[2].toLowerCase().trim()]; rest.splice(k, 1); break; }
  }
  if (rest[0]) p.address1 = rest[0]; if (rest[1]) p.address2 = rest.slice(1).join(' ');
  if (!p.city && rest.length >= 2 && !p.address2) { /* "STREET\nCITY" */ }
  return p;
}
const fill = (dst, src) => { for (const [k, v] of Object.entries(src || {})) if (v != null && v !== '' && (dst[k] == null || dst[k] === '')) dst[k] = v; return dst; };

module.exports = function aes(app, { pool, wrap, tx, CFG, EMAIL, hit }) {
  const ALS = require('./auth').ALS;
  const P = require('./integrations/aes')(CFG, { notPublic: require('./integrations/config').notPublic });
  async function sysTx(fn) {
    const c = await ALS.exit(() => pool.connect());
    try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { c.release(); }
  }
  const ev = (db, id, kind, text, actor) => db.query('INSERT INTO mgl.aes_event (filing_id, kind, text, actor) VALUES ($1,$2,$3,$4)', [id, kind, String(text || '').slice(0, 1000), actor || null]);
  const audit = (db, ref, action, detail, actor) => db.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, action, JSON.stringify(detail || {}), actor || null]);

  /* ================= MGL's own details (authorized agent) ================= */
  const DEF_CO = { agent: { name: 'MIAMI GLOBAL LINES', id_type: 'E', id_no: '', contact: '', phone: '', email: '', address1: '', address2: '', city: 'MIAMI', state: 'FL', postal: '', country: 'US' },
    state_origin: 'FL', srn_prefix: 'MGL', file_all: false };
  async function company(db = pool) {
    const r = await db.query("SELECT value FROM mgl.app_setting WHERE key = 'aes_company'").catch(() => ({ rows: [] }));
    const v = r.rows[0]?.value || {};
    return { ...DEF_CO, ...v, agent: { ...DEF_CO.agent, ...(v.agent || {}) } };
  }
  function cleanCompany(b) {
    const a = b.agent || {}, agent = {};
    for (const k of ['name', 'contact', 'phone', 'email', 'address1', 'address2', 'city', 'postal']) agent[k] = txt(a[k], k === 'email' ? 120 : 60) || '';
    agent.name = agent.name.toUpperCase(); agent.id_type = 'E'; agent.id_no = digits(a.id_no).slice(0, 9); agent.state = String(a.state || '').toUpperCase().slice(0, 2); agent.country = 'US';
    if (agent.id_no && agent.id_no.length !== 9) throw bad("MGL's EIN must be 9 digits");
    if (agent.state && !R.STATES.includes(agent.state)) throw bad('Choose the state');
    if (agent.email && !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(agent.email)) throw bad('Check the email address');
    const so = String(b.state_origin || 'FL').toUpperCase(); if (!R.STATES.includes(so)) throw bad('Choose the default state of origin');
    const px = String(b.srn_prefix || 'MGL').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (px.length < 1 || px.length > 5) throw bad('SRN prefix: 1–5 letters or digits');
    return { agent, state_origin: so, srn_prefix: px, file_all: !!b.file_all };
  }

  /* ================= prefill: everything MGL already knows about the shipment ================= */
  async function crmFind(db, name) {
    const n = String(name || '').trim(); if (n.length < 3) return null;
    const r = await db.query(`SELECT o.id, o.name, o.legal_name, o.tax_id, o.address, o.city, o.state, o.postal, o.country, o.phone, o.email,
        (SELECT c.name FROM mgl.crm_contact c WHERE c.org_id = o.id ORDER BY c.is_primary DESC, c.name LIMIT 1) AS contact,
        (SELECT coalesce(c.phone, c.mobile) FROM mgl.crm_contact c WHERE c.org_id = o.id ORDER BY c.is_primary DESC, c.name LIMIT 1) AS contact_phone
      FROM mgl.crm_org o WHERE lower(o.name) = lower($1) OR lower(o.legal_name) = lower($1) OR lower(o.name) = lower(regexp_replace($1, '[,.]?\\s+(LLC|INC|CORP|CO|LTD|S\\.?A\\.?)\\.?$', '', 'i'))
      ORDER BY (lower(o.name) = lower($1)) DESC LIMIT 1`, [n]).catch(() => ({ rows: [] }));
    const o = r.rows[0]; if (!o) return null;
    const country = /^[A-Z]{2}$/i.test(o.country || '') ? o.country.toUpperCase() : COUNTRY_BY_NAME[String(o.country || '').toLowerCase()] || '';
    const ein = digits(o.tax_id);
    return { crm_org_id: o.id, name: o.legal_name || o.name, id_type: ein.length === 9 && country === 'US' ? 'E' : '', id_no: ein.length === 9 && country === 'US' ? ein : '', contact: o.contact || '',
      phone: o.contact_phone || o.phone || '', email: o.email || '', address1: String(o.address || '').split('\n')[0] || '', address2: String(o.address || '').split('\n').slice(1).join(' '),
      city: o.city || '', state: String(o.state || '').toUpperCase().slice(0, 2), postal: o.postal || '', country };
  }
  const portExport = (code, name, mode) => mode === 'AIR' && /miami/i.test(name || '') ? '5206' : PORT_BY_LOCODE[code] || (PORT_BY_NAME.find(([re]) => re.test(name || '')) || [])[1] || '';
  async function countryOf(db, code, ...texts) {
    if (/^[A-Z]{2}[A-Z0-9]{3}$/.test(code || '') && code.slice(0, 2) !== 'US' && R.COUNTRIES[code.slice(0, 2)]) return code.slice(0, 2);
    for (const t of texts) {
      const s = String(t || ''); if (!s) continue;
      const m = /\(([A-Z]{2})[A-Z0-9]{3}\)/.exec(s.toUpperCase()); if (m && m[1] !== 'US' && R.COUNTRIES[m[1]] && !COUNTRY_BY_NAME[m[0].slice(1, -1).toLowerCase()]) return m[1];   // a UN/LOCODE like (NGAPP), not a place name like (APAPA)
      const tail = s.split(/[,\n]/).map(x => x.trim().toLowerCase()).filter(Boolean).pop(); if (tail && COUNTRY_BY_NAME[tail] && COUNTRY_BY_NAME[tail] !== 'US') return COUNTRY_BY_NAME[tail];
      const city = s.split(/[,(\n]/)[0].trim().toLowerCase();
      if (city.length >= 3) {
        const r = await pool.sys('SELECT country_code FROM mgl.v_location WHERE is_port AND lower(name) = $1 AND country_code <> \'US\' ORDER BY n_functions DESC LIMIT 1', [city]).catch(() => ({ rows: [] }));
        if (r.rows[0]) return r.rows[0].country_code;
      }
    }
    return '';
  }
  /* Port of unlading (Schedule K): the foreign port this shipment goes to, and the codes AES already accepted from MGL —
     for the same port (UN/LOCODE from tracking, else the port name + country) and for other ports in the same country.
     Read across branches on purpose: only port names and codes leave here, never refs or parties. */
  const POD_SQL = `coalesce(nullif(trim(b.pod), ''), nullif(trim(d.pod), ''), nullif(trim(l.pod), ''), nullif(trim(b.payload->'form'->>'pod'), ''), j.destination, '')`;
  const podKey = p => String(p || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(',')[0].replace(/[^a-z0-9]+/g, ' ').trim();
  async function unlading(ref, { dr_id = null, bl_id = null, mot = '', country = '' } = {}) {
    const [cur, used] = await Promise.all([
      pool.sys(`SELECT ${POD_SQL} AS pod, t.pod_code FROM mgl.job j LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref LEFT JOIN mgl.dock_receipt d ON d.id = $2
          LEFT JOIN mgl.bl_file l ON l.id = $3 LEFT JOIN mgl.track_shipment t ON t.mgl_ref = j.mgl_ref WHERE j.mgl_ref = $1`, [ref, dr_id, bl_id]).then(r => r.rows[0] || {}),
      pool.sys(`SELECT f.port_unlading AS code, f.country_dest AS country, f.mot, ${POD_SQL} AS pod, t.pod_code FROM mgl.aes_filing f JOIN mgl.job j ON j.mgl_ref = f.mgl_ref
          LEFT JOIN mgl.booking b ON b.mgl_ref = f.mgl_ref LEFT JOIN mgl.dock_receipt d ON d.id = f.dr_id LEFT JOIN mgl.bl_file l ON l.id = f.bl_id LEFT JOIN mgl.track_shipment t ON t.mgl_ref = f.mgl_ref
          WHERE f.itn IS NOT NULL AND f.port_unlading ~ '^[0-9]{5}$' ORDER BY f.itn_at DESC NULLS LAST LIMIT 5000`).then(r => r.rows)]);
    const pod = String(cur.pod || '').split('\n')[0].trim().slice(0, 80), key = podKey(pod), group = m => R.VESSEL.includes(m) ? 'v' : R.AIR.includes(m) ? 'a' : '';
    const known = {}, same = {}, ctry = {};
    for (const u of used) {
      const name = String(u.pod || '').split('\n')[0].trim().slice(0, 80), k = known[u.code] = known[u.code] || { code: u.code, n: 0, names: {}, country: u.country || '' };
      k.n++; if (name) k.names[name] = (k.names[name] || 0) + 1;
      if (group(mot) && group(u.mot) && group(u.mot) !== group(mot)) continue;
      const hit = (cur.pod_code && u.pod_code === cur.pod_code) || (key && podKey(u.pod) === key && (!country || !u.country || u.country === country));
      if (hit) same[u.code] = (same[u.code] || 0) + 1; else if (country && u.country === country) ctry[u.code] = (ctry[u.code] || 0) + 1;
    }
    const label = c => Object.entries(known[c].names).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const list = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([code, n]) => ({ code, n, pod: label(code) }));
    return { pod, pod_code: cur.pod_code || '', same: list(same), country: list(ctry).filter(x => !same[x.code]),
      known: Object.fromEntries(Object.values(known).sort((a, b) => b.n - a.n).slice(0, 400).map(k => [k.code, [label(k.code), k.n]])) };
  }
  /* the worksheet for a new filing (nothing is saved here) */
  async function prefill(db, ref, { dr_id, bl_id } = {}) {
    const j = (await db.query(`SELECT j.mgl_ref, j.mode, j.origin, j.destination, j.direction, c.company FROM mgl.job j LEFT JOIN mgl.client c ON c.id = j.client_id WHERE j.mgl_ref = $1`, [ref])).rows[0];
    if (!j) throw bad('No job with this MGL Ref in your scope', 404);
    const [bk, drs, bls, tr, co] = await Promise.all([
      db.query(`SELECT b.id, b.status, b.mode, b.pol, b.pod, b.place_of_delivery, b.shipper, b.consignee, b.commodity, b.etd::text AS etd, b.confirmed_carrier, b.carrier_booking_no,
          b.payload->'form' AS form, r.carrier_name, r.vessel, r.confirmed_etd::text AS confirmed_etd, r.carrier_booking_no AS rq_booking_no
        FROM mgl.booking b LEFT JOIN LATERAL (SELECT q.carrier_name, q.vessel, q.confirmed_etd, q.carrier_booking_no FROM mgl.booking_request q WHERE q.booking_id = b.id AND q.status IN ('Confirmed', 'Rolled')
          ORDER BY (q.status = 'Confirmed') DESC, q.responded_at DESC NULLS LAST LIMIT 1) r ON true WHERE b.mgl_ref = $1`, [ref]).then(r => r.rows[0] || null),
      db.query(`SELECT d.id, d.dr_no, d.kind, d.status, d.booking_no, d.carrier, d.vessel, d.voyage, d.pol, d.pod, d.final_destination, d.payload->'f' AS f,
          to_char(d.port_cutoff, 'YYYY-MM-DD"T"HH24:MI') AS port_cutoff, to_char(d.doc_cutoff, 'YYYY-MM-DD"T"HH24:MI') AS doc_cutoff, to_char(d.title_cutoff, 'YYYY-MM-DD"T"HH24:MI') AS title_cutoff,
          (SELECT json_agg(json_build_object('vin', i.vin, 'year', i.year, 'make_model', i.make_model, 'title_no', i.title_no, 'container_no', i.container_no, 'seal_no', i.seal_no, 'packages', i.packages,
            'commodity', i.commodity, 'weight_kg', i.weight_kg) ORDER BY i.line_no) FROM mgl.dock_receipt_item i WHERE i.dr_id = d.id) AS items
        FROM mgl.dock_receipt d WHERE d.mgl_ref = $1 AND d.status <> 'Cancelled' ORDER BY d.updated_at DESC`, [ref]).then(r => r.rows),
      db.query(`SELECT f.id, f.hbl_no, f.status, f.carrier, f.carrier_booking_no, f.vessel, f.voyage, f.pol, f.pod, f.final_destination, f.etd::text AS etd, f.shipper, f.consignee, f.gross_kg, f.packages, f.hs_code,
          f.payload->'f' AS f, (SELECT json_agg(json_build_object('no', c.container_no, 'seal', c.seal_no, 'kg', c.gross_kg) ORDER BY c.line_no) FROM mgl.bl_container c WHERE c.bl_id = f.id) AS ctr
        FROM mgl.bl_file f WHERE f.mgl_ref = $1 AND f.status <> 'Cancelled' ORDER BY f.updated_at DESC`, [ref]).then(r => r.rows),
      db.query('SELECT pol_code, pod_code FROM mgl.track_shipment WHERE mgl_ref = $1', [ref]).then(r => r.rows[0] || null).catch(() => null),
      company(db)]);
    const dr = (dr_id ? drs.find(x => x.id === dr_id) : null) || (dr_id ? null : drs[0]) || null;
    const bl = (bl_id ? bls.find(x => x.id === bl_id) : null) || (bl_id ? null : bls[0]) || null;
    if (dr_id && !dr) throw bad('That dock receipt is not under this MGL Ref', 404);
    if (bl_id && !bl) throw bad('That B/L file is not under this MGL Ref', 404);
    const F = dr?.f || {}, B = bl?.f || {}, form = bk?.form || {}, src = {};
    const mode = (bk?.mode || j.mode || '').toUpperCase();
    const vehicles = dr && ['vehicle', 'roro'].includes(dr.kind) ? (dr.items || []).filter(x => x.vin || x.make_model) : [];
    /* parties */
    const exporterText = F.exporter || B.shipper || bk?.shipper || form.shipper || '', consigneeText = F.consignee || B.consignee || bk?.consignee || form.consignee || '';
    const usppi = parseParty(exporterText), consignee = parseParty(consigneeText);
    src.usppi = F.exporter ? 'Dock receipt ' + dr.dr_no : B.shipper ? 'B/L ' + (bl.hbl_no || '') : exporterText ? 'Booking' : '';
    src.consignee = F.consignee ? 'Dock receipt ' + dr.dr_no : B.consignee ? 'B/L ' + (bl.hbl_no || '') : consigneeText ? 'Booking' : '';
    const [cu, cc] = await Promise.all([crmFind(db, usppi.name), crmFind(db, consignee.name)]);
    if (cu) { fill(usppi, cu); src.usppi += ' + CRM'; } if (cc) { fill(consignee, cc); src.consignee += ' + CRM'; }
    usppi.country = usppi.country || 'US'; if (!usppi.id_type && usppi.id_no) usppi.id_type = 'E'; if (!usppi.id_type) usppi.id_type = 'E';
    consignee.consignee_type = consignee.consignee_type || (vehicles.length ? 'R' : '');
    /* shipment & transportation */
    const pol = bk?.pol || dr?.pol || bl?.pol || form.pol || j.origin || '', pod = bk?.pod || dr?.pod || bl?.pod || form.pod || j.destination || '';
    const finalDest = bk?.place_of_delivery || dr?.final_destination || bl?.final_destination || '';
    const country = consignee.country && consignee.country !== 'US' ? consignee.country : await countryOf(db, tr?.pod_code, finalDest, pod);
    consignee.country = consignee.country || country;
    const motCode = dr ? (dr.kind === 'roro' ? '10' : '11') : MOT_BY_MODE[mode] || (mode ? '' : '11');
    const un = await unlading(ref, { dr_id: dr?.id || null, bl_id: bl?.id || null, mot: motCode, country }).catch(() => null), unl = R.VESSEL.includes(motCode) ? un?.same[0]?.code || '' : '';   // only sea exports report it
    const carrierName = bk?.carrier_name || bk?.confirmed_carrier || dr?.carrier || bl?.carrier || '';
    const scac = (SCAC_BY_NAME.find(([re]) => re.test(carrierName)) || [])[1] || (carrierName ? (await db.query("SELECT upper(scac) AS s FROM mgl.crm_org WHERE scac ~ '^[A-Za-z]{4}$' AND (lower(name) = lower($1) OR lower(name) LIKE lower($1) || ' %') LIMIT 1", [carrierName]).catch(() => ({ rows: [] }))).rows[0]?.s : '') || '';
    const cut = [dr?.doc_cutoff, vehicles.length ? dr?.title_cutoff : null].filter(Boolean).sort()[0] || dr?.port_cutoff || null;
    const shipment = { filing_type: 'standard', related: '', hazmat: /^(y|yes|true)$/i.test(String(F.hazardous || '')) || F.un_no ? 'Y' : 'N', state_origin: usppi.state && R.STATES.includes(usppi.state) ? usppi.state : co.state_origin,
      country_dest: country, inbond: '70', mot: motCode, port_export: portExport(tr?.pol_code, pol, mode), port_unlading: unl,
      depart_date: bk?.confirmed_etd || bk?.etd || (bl?.etd || '').slice(0, 10) || (/^\d{4}-\d{2}-\d{2}/.test(form.etd || '') ? form.etd.slice(0, 10) : ''), depart_time: '',
      carrier_scac: scac, vessel: bk?.vessel || dr?.vessel || bl?.vessel || '', voyage: dr?.voyage || bl?.voyage || form.voyage || '',
      transport_ref: bk?.rq_booking_no || bk?.carrier_booking_no || dr?.booking_no || bl?.carrier_booking_no || '', exemption: '' };
    src.shipment = [bk && 'Booking', dr && 'Dock receipt ' + dr.dr_no, bl && 'B/L ' + (bl.hbl_no || ''), tr?.pod_code && 'Tracking', unl && 'MGL’s accepted filings (port of unlading)'].filter(Boolean).join(' · ');
    /* commodities, vehicles, equipment */
    let lines = [], veh = [], equipment = [];
    if (vehicles.length) {
      veh = vehicles.map(v => ({ line_no: 1, id_type: v.vin && String(v.vin).replace(/\W/g, '').length === 17 ? 'V' : 'P', vin: String(v.vin || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), year: v.year || null,
        make_model: v.make_model || '', title_no: v.title_no || '', title_state: '', value_usd: null }));
      const kg = vehicles.reduce((a, v) => a + (+v.weight_kg || 0), 0);
      lines = [{ eic: 'OS', schedule_b: '', description: 'USED PASSENGER MOTOR VEHICLES', qty1: veh.length, uom1: 'NO', weight_kg: kg || null, value_usd: null, origin: 'D', license_type: 'C33', used_vehicle: true }];
      src.lines = 'Dock receipt ' + dr.dr_no + ' (VINs, titles, weights)';
    } else {
      const sb = digits(B.schedule_b).length === 10 ? digits(B.schedule_b) : digits(B.hs_code || bl?.hs_code).length === 10 ? digits(B.hs_code || bl?.hs_code) : '';
      const desc = String(B.description || '').split('\n')[0] || (dr?.items || []).map(x => x.commodity).filter(Boolean)[0] || bk?.commodity || form.commodity || '';
      const kg = +bl?.gross_kg || (dr?.items || []).reduce((a, x) => a + (+x.weight_kg || 0), 0) || null, val = parseFloat(String(B.declared_value || '').replace(/[,$\s]/g, ''));
      if (desc || sb) lines = [{ eic: 'OS', schedule_b: sb, description: String(desc).toUpperCase().slice(0, 45), qty1: null, uom1: '', weight_kg: kg, value_usd: val > 0 ? Math.round(val) : null, origin: 'D', license_type: 'C33', used_vehicle: false }];
      src.lines = lines.length ? (bl ? 'B/L ' + (bl.hbl_no || '') : dr ? 'Dock receipt ' + dr.dr_no : 'Booking') : '';
    }
    if (bl?.ctr?.length) { equipment = bl.ctr.filter(c => c.no).map(c => ({ equip_no: c.no, seal_no: c.seal || '' })); src.equipment = 'B/L ' + (bl.hbl_no || ''); }
    else if (dr?.kind === 'container') { equipment = (dr.items || []).filter(x => x.container_no).map(x => ({ equip_no: x.container_no, seal_no: x.seal_no || '' })); src.equipment = 'Dock receipt ' + dr.dr_no; }
    else if (dr?.kind === 'vehicle' && F.container_no) { equipment = [{ equip_no: F.container_no, seal_no: F.seal_no || '' }]; src.equipment = 'Dock receipt ' + dr.dr_no; }
    const w = R.normalize({ shipment, usppi, consignee, intermediate: {}, agent: co.agent, fppi: {}, lines, vehicles: veh, equipment });
    return { w, cutoff: cut, src, dr_id: dr?.id || null, bl_id: bl?.id || null, booking_id: bk?.id || null, job: j,
      sources: { drs: drs.map(d => ({ id: d.id, dr_no: d.dr_no, kind: d.kind, status: d.status, exporter: String(d.f?.exporter || '').split('\n')[0], units: (d.items || []).length })),
        bls: bls.map(b => ({ id: b.id, hbl_no: b.hbl_no, status: b.status, shipper: String(b.shipper || '').split('\n')[0] })), booking: bk ? { status: bk.status } : null } };
  }

  /* ================= saving ================= */
  function derived(w, cutoff, srn, sent) {
    const issues = R.check(w, { srn, now: nowNY(), cutoff, sent }), dl = R.deadline(w, { cutoff }), s = w.shipment;
    return { issues, dl, cols: { usppi_name: w.usppi.name || null, consignee_name: w.consignee.name || null, country_dest: s.country_dest || null, mot: s.mot || null, port_export: s.port_export || null,
      port_unlading: s.port_unlading || null, carrier_scac: s.carrier_scac || null, vessel: s.vessel || null, voyage: s.voyage || null, transport_ref: s.transport_ref || null,
      depart_at: s.depart_date ? s.depart_date + 'T' + (s.depart_time || '00:00') : null, cutoff_at: cutoff || null, deadline_at: dl ? dl.at : null, lines: w.lines.length, vehicles: w.vehicles.length,
      value_usd: w.lines.reduce((a, l) => a + (l.value_usd || 0), 0) || null, weight_kg: w.lines.reduce((a, l) => a + (l.weight_kg || 0), 0) || null,
      errors: issues.filter(x => x.lv === 'e').length, warnings: issues.filter(x => x.lv === 'w').length } };
  }
  async function writeParts(c, id, w) {
    for (const t of ['aes_party', 'aes_line', 'aes_vehicle', 'aes_equipment']) await c.query(`DELETE FROM mgl.${t} WHERE filing_id = $1`, [id]);
    for (const role of R.ROLES) { const p = w[role]; if (!p || !p.name) continue;
      await c.query(`INSERT INTO mgl.aes_party (filing_id, role, name, id_type, id_no, contact, phone, email, address1, address2, city, state, postal, country, consignee_type, crm_org_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [id, role, p.name, p.id_type || null, p.id_no || null, p.contact || null, p.phone || null, p.email || null, p.address1 || null,
        p.address2 || null, p.city || null, p.state || null, p.postal || null, p.country || null, p.consignee_type || null, p.crm_org_id || null]); }
    for (const [k, l] of w.lines.entries()) await c.query(`INSERT INTO mgl.aes_line (filing_id, line_no, eic, schedule_b, description, qty1, uom1, qty2, uom2, weight_kg, value_usd, origin, license_type, license_no, eccn, used_vehicle)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [id, k + 1, l.eic, l.schedule_b || null, l.description || null, l.qty1, l.uom1 || null, l.qty2, l.uom2 || null, l.weight_kg, l.value_usd, l.origin,
      l.license_type || null, l.license_no || null, l.eccn || null, !!l.used_vehicle]);
    for (const [k, v] of w.vehicles.entries()) await c.query(`INSERT INTO mgl.aes_vehicle (filing_id, seq, line_no, id_type, vin, year, make_model, title_no, title_state, value_usd) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, k + 1, v.line_no, v.id_type, v.vin || null, v.year, v.make_model || null, v.title_no || null, v.title_state || null, v.value_usd]);
    for (const [k, e] of w.equipment.entries()) await c.query('INSERT INTO mgl.aes_equipment (filing_id, seq, equip_no, seal_no) VALUES ($1,$2,$3,$4)', [id, k + 1, e.equip_no || null, e.seal_no || null]);
  }
  async function create(ref, opts, user) {
    const pf = await prefill(pool, ref, opts), co = await company();
    return tx(async c => {
      const n = (await c.query("SELECT nextval('mgl.aes_srn_seq') AS v")).rows[0].v;
      const srn = (co.srn_prefix + nowNY().slice(2, 4) + String(n).padStart(6, '0')).slice(0, 17);
      const w = pf.w, d = derived(w, pf.cutoff, srn, false), cols = Object.keys(d.cols);
      const r = await c.query(`INSERT INTO mgl.aes_filing (mgl_ref, srn, source, dr_id, bl_id, booking_id, payload, hash, created_by, updated_by, ${cols.join(', ')})
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9, ${cols.map((k, i) => '$' + (i + 10)).join(', ')}) RETURNING id`,
        [ref, srn, opts.dr_id ? 'dr' : opts.bl_id ? 'bl' : pf.dr_id ? 'dr' : pf.booking_id ? 'booking' : 'manual', pf.dr_id, pf.bl_id, pf.booking_id, JSON.stringify({ w, src: pf.src }), contentHash(w), user, ...cols.map(k => d.cols[k])]);
      const id = r.rows[0].id;
      await writeParts(c, id, w);
      await ev(c, id, 'created', `Prepared from ${[pf.src.shipment, pf.src.lines].filter(Boolean).join(' · ') || 'scratch'} — SRN ${srn}`, user);
      await audit(c, ref, 'AES_CREATED', { srn, dr_id: pf.dr_id, bl_id: pf.bl_id }, user);
      return { id: +id, srn };
    });
  }
  /* status after the content changed */
  function nextStatus(f, hash) {
    if (f.status === 'accepted' && hash !== f.accepted_hash) return 'amend_needed';
    if (f.status === 'amend_needed' && hash === f.accepted_hash) return 'accepted';
    if (f.status === 'ready' && hash !== f.checked_hash) return 'draft';
    return f.status;
  }

  /* ================= ITN on the dock receipt and House B/L ================= */
  async function targets(db, f) {
    const only = (await db.query("SELECT count(*)::int AS n FROM mgl.aes_filing WHERE mgl_ref = $1 AND status <> 'cancelled'", [f.mgl_ref])).rows[0].n <= 1;
    const pick = async (id, sql) => id ? [id] : only ? (await db.query(sql, [f.mgl_ref])).rows.map(r => r.id).filter((x, _, a) => a.length === 1) : [];
    return { drs: await pick(f.dr_id, "SELECT id FROM mgl.dock_receipt WHERE mgl_ref = $1 AND status <> 'Cancelled'"), bls: await pick(f.bl_id, "SELECT id FROM mgl.bl_file WHERE mgl_ref = $1 AND status <> 'Cancelled'") };
  }
  /* mode: { itn } · { exemption } · { clear: itn } */
  async function writeBack(db, f, mode, actor) {
    const t = await targets(db, f), done = [];
    const setF = (obj) => `payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('f', coalesce(payload->'f', '{}'::jsonb) || ${obj})`;
    for (const id of t.drs) {
      const r = mode.clear
        ? await db.query(`UPDATE mgl.dock_receipt SET itn = NULL, ${setF("jsonb_build_object('itn', '')")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND itn = $2 RETURNING dr_no`, [id, mode.clear, actor])
        : mode.itn ? await db.query(`UPDATE mgl.dock_receipt SET itn = $2, ${setF("jsonb_build_object('itn', $2::text, 'aes_exemption', '')")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND itn IS DISTINCT FROM $2 RETURNING dr_no`, [id, mode.itn, actor])
        /* the dock receipt has one "ITN / AES no." box: an exemption legend is printed there (and remembered, so it can be taken out again) */
        : mode.exemption ? await db.query(`UPDATE mgl.dock_receipt SET itn = $2, ${setF("jsonb_build_object('itn', $2::text, 'aes_exemption', $2::text)")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND (itn IS NULL OR itn = '' OR itn LIKE 'NOEEI%') AND itn IS DISTINCT FROM $2 RETURNING dr_no`, [id, mode.exemption, actor])
        : mode.unexempt ? await db.query(`UPDATE mgl.dock_receipt SET itn = NULL, ${setF("jsonb_build_object('itn', '', 'aes_exemption', '')")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND itn = $2 RETURNING dr_no`, [id, mode.unexempt, actor])
        : { rows: [] };
      if (r.rows[0]) done.push('dock receipt ' + r.rows[0].dr_no);
    }
    for (const id of t.bls) {
      const r = mode.clear
        ? await db.query(`UPDATE mgl.bl_file SET itn = NULL, ${setF("jsonb_build_object('itn', '')")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND itn = $2 RETURNING hbl_no`, [id, mode.clear, actor])
        : mode.itn ? await db.query(`UPDATE mgl.bl_file SET itn = $2, ${setF("jsonb_build_object('itn', $2::text, 'aes_exemption', '')")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND itn IS DISTINCT FROM $2 RETURNING hbl_no`, [id, mode.itn, actor])
        : mode.exemption ? await db.query(`UPDATE mgl.bl_file SET ${setF("jsonb_build_object('itn', '', 'aes_exemption', $2::text)")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND itn IS NULL AND coalesce(payload->'f'->>'aes_exemption', '') <> $2 RETURNING hbl_no`, [id, mode.exemption, actor])
        : mode.unexempt ? await db.query(`UPDATE mgl.bl_file SET ${setF("jsonb_build_object('aes_exemption', '')")}, version = version + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND payload->'f'->>'aes_exemption' = $2 RETURNING hbl_no`, [id, mode.unexempt, actor])
        : { rows: [] };
      if (r.rows[0]) done.push('House B/L ' + (r.rows[0].hbl_no || ''));
    }
    if (done.length) await ev(db, f.id, 'writeback', `${mode.clear ? 'ITN ' + mode.clear + ' removed from' : mode.itn ? 'ITN ' + mode.itn + ' written to' : mode.unexempt ? mode.unexempt + ' removed from' : mode.exemption + ' written to'} ${done.join(' and ')}`, actor);
    return done;
  }

  /* ================= AES's answer (API, call-back, polling, or typed from ACE) ================= */
  async function applyAnswer(db, f, a, via, actor, raw) {
    if (!a.kind) return { stored: false };
    const last = (await db.query('SELECT id, action, hash FROM mgl.aes_transmission WHERE filing_id = $1 ORDER BY sent_at DESC, id DESC LIMIT 1', [f.id])).rows[0] || null;
    const action = a.action || last?.action || 'add';
    const ins = await db.query(`INSERT INTO mgl.aes_response (filing_id, transmission_id, kind, for_action, code, message, itn, via, ext_id, raw, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (ext_id) WHERE ext_id IS NOT NULL DO NOTHING RETURNING id`, [f.id, last?.id || null, a.kind, action, a.code, a.message || null, a.itn, via, a.ext_id, raw ? JSON.stringify(raw).slice(0, 20000) : null, actor]);
    if (!ins.rowCount) return { stored: false, duplicate: true };
    const word = R.RESPONSES[a.kind] || a.kind;
    if (a.kind === 'INFORMATIONAL' && !a.itn) { await ev(db, f.id, 'answer', `${word}${a.message ? ': ' + a.message : ''} (${via === 'ace' ? 'typed from ACE' : via})`, actor); return { stored: true, status: f.status }; }
    if (a.itn && (await db.query('SELECT 1 FROM mgl.aes_filing WHERE itn = $1 AND id <> $2', [a.itn, f.id])).rowCount) {
      await ev(db, f.id, 'warning', `AES answered with ITN ${a.itn}, which already belongs to another MGL filing — not applied; check ACE`, actor); return { stored: true, status: f.status };
    }
    let status = f.status, set = { response: a.kind, response_msg: a.message || null, next_poll_at: null };
    if (a.kind === 'FATAL') status = action === 'add' ? 'rejected' : action === 'replace' ? 'amend_needed' : (f.hash === f.accepted_hash ? 'accepted' : 'amend_needed');
    else if (action === 'cancel') status = 'cancelled';
    else {
      const itn = a.itn || f.itn;
      if (!itn) { await ev(db, f.id, 'answer', `${word} without an ITN — ask the provider / check ACE`, actor); return { stored: true }; }
      if (f.itn && a.itn && f.itn !== a.itn) await ev(db, f.id, 'warning', `AES answered with ITN ${a.itn}, but this filing has ITN ${f.itn} — check ACE`, actor);
      Object.assign(set, { itn, itn_at: f.itn ? f.itn_at : new Date(), accepted_hash: last?.hash || f.sent_hash || f.hash });
      status = (last?.hash || f.sent_hash) === f.hash ? 'accepted' : 'amend_needed';
    }
    set.status = status;
    const cols = Object.keys(set);
    await db.query(`UPDATE mgl.aes_filing SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now(), version = version + 1 WHERE id = $1`, [f.id, ...cols.map(k => set[k])]);
    await ev(db, f.id, 'answer', `${word}${a.itn ? ' — ITN ' + a.itn : ''}${a.code ? ' [' + a.code + ']' : ''}${a.message ? ': ' + a.message : ''} (${via === 'ace' ? 'typed from ACE' : via})`, actor);
    await audit(db, f.mgl_ref, 'AES_ANSWER', { srn: f.srn, kind: a.kind, itn: a.itn, action, via }, actor);
    if (status === 'accepted' || status === 'amend_needed') { if (set.itn && a.kind !== 'FATAL' && action !== 'cancel') await writeBack(db, f, { itn: set.itn }, actor || 'AES'); }
    if (status === 'cancelled' && f.itn) await writeBack(db, f, { clear: f.itn }, actor || 'AES');
    return { stored: true, status };
  }

  /* ================= sending ================= */
  const origin = req => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  async function send(req, id, b) {
    const action = ['add', 'replace', 'cancel'].includes(b.action) ? b.action : null; if (!action) throw bad('Choose add, replace or cancel');
    const c = await P.conf(), channel = c.channel;
    if (channel === 'api' && !c.url) throw bad('The AES provider API is not set up — API & Integrations → AES / ITN (or switch the channel to ACE)', 501);
    const prep = await tx(async db => {
      const f = (await db.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      const w = R.normalize(f.payload.w), hash = contentHash(w);
      if (f.status === 'sent' || f.status === 'cancel_sent') throw bad('Waiting for AES to answer the last transmission', 409);
      if (action === 'add' && !['draft', 'ready', 'rejected'].includes(f.status)) throw bad(`This filing is ${LABEL[f.status].toLowerCase()} — ${f.itn ? 'send a correction (replace) instead' : 'it cannot be sent again'}`, 409);
      if (action === 'replace' && !(['accepted', 'amend_needed'].includes(f.status) && f.itn)) throw bad('A correction is sent for an accepted filing (with an ITN)', 409);
      if (action === 'cancel' && !(['accepted', 'amend_needed'].includes(f.status) && f.itn)) throw bad('Only an accepted filing (with an ITN) can be cancelled — a draft can simply be deleted', 409);
      const reason = txt(b.reason, 200);
      if (action === 'cancel' && !reason) throw bad('Give the reason for the cancellation (e.g. booking cancelled — goods not exported)');
      const co = await company(db); w.agent = fill({ ...w.agent }, co.agent);
      if (action !== 'cancel') {
        const errs = R.check(w, { srn: f.srn, now: nowNY(), cutoff: ts16(f.cutoff_at) }).filter(x => x.lv === 'e');
        if (errs.length) throw bad(`Fix ${errs.length} error${errs.length > 1 ? 's' : ''} first: ${errs.slice(0, 3).map(x => x.msg).join(' · ')}`);
        if (f.checked_hash !== hash && !b.skip_check) throw bad('A second person has not checked this version — ask a colleague to check it, or confirm sending without the second check', 428);
      }
      if (b.confirm_env !== c.env) throw bad(`Confirm the AES environment (${c.env}) to send`, 428);
      const body = R.eei(w, { srn: f.srn, itn: action === 'add' ? null : f.itn, action, environment: c.env, mgl_ref: f.mgl_ref, filing_id: f.id, reason,
        callback_url: channel === 'api' && c.secret ? origin(req) + '/api/aes/callback' : undefined });
      const tx_ = (await db.query(`INSERT INTO mgl.aes_transmission (filing_id, srn, action, channel, environment, body, hash, second_check, checked_by, outcome, sent_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [f.id, f.srn, action, channel, c.env, JSON.stringify(body), action === 'cancel' ? sha(JSON.stringify(body)) : hash,
        f.checked_hash === hash, f.checked_hash === hash ? f.checked_by : null, channel === 'ace' ? 'recorded' : 'pending', req.user])).rows[0].id;
      await db.query(`UPDATE mgl.aes_filing SET status = $2, channel = $3, sent_by = $4, sent_at = now(), sent_hash = CASE WHEN $5 THEN sent_hash ELSE $6 END, cancel_reason = coalesce($7, cancel_reason),
          next_poll_at = NULL, polls = 0, updated_at = now(), version = version + 1 WHERE id = $1`, [f.id, action === 'cancel' ? 'cancel_sent' : 'sent', channel, req.user, action === 'cancel', hash, action === 'cancel' ? reason : null]);
      await ev(db, f.id, 'sent', `${{ add: 'Filing', replace: 'Correction', cancel: 'Cancellation' }[action]} ${channel === 'ace' ? 'keyed into ACE AESDirect' : 'sent to the AES provider'} (${c.env})${f.checked_hash === hash || action === 'cancel' ? '' : ' — without a second check'}${reason ? ': ' + reason : ''}`, req.user);
      await audit(db, f.mgl_ref, 'AES_SENT', { srn: f.srn, action, channel, environment: c.env, second_check: f.checked_hash === hash }, req.user);
      return { f: { ...f, status: action === 'cancel' ? 'cancel_sent' : 'sent', sent_hash: action === 'cancel' ? f.sent_hash : hash, hash }, body, txId: tx_ };
    });
    if (channel === 'ace') {
      if (b.answer && b.answer.kind) { const a = cleanAnswer(b.answer); await tx(async db => { const f = (await db.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; await applyAnswer(db, f, { ...a, action }, 'ace', req.user); }); }
      return { channel, action };
    }
    /* provider API: outside the transaction (no row is locked while waiting) */
    let out;
    try { out = await P.send(prep.body); } catch (e) { out = { ok: false, error: e.message }; }
    await tx(async db => {
      await db.query('UPDATE mgl.aes_transmission SET outcome = $2, http_status = $3, provider_ref = $4, message = $5, done_at = now() WHERE id = $1',
        [prep.txId, out.ok ? 'sent' : 'failed', out.http || null, out.answer?.ref || null, out.ok ? (out.answer?.message || null) : out.error]);
      const f = (await db.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!out.ok) {   // not delivered: back to where it was, so it can be sent again
        const back = action === 'add' ? (f.checked_hash === f.hash ? 'ready' : 'draft') : f.hash === f.accepted_hash ? 'accepted' : 'amend_needed';
        await db.query('UPDATE mgl.aes_filing SET status = $2, updated_at = now(), version = version + 1 WHERE id = $1', [id, back]);
        await ev(db, id, 'failed', 'Not delivered: ' + out.error, req.user);
        return;
      }
      if (out.answer?.ref) await db.query('UPDATE mgl.aes_filing SET provider_ref = $2 WHERE id = $1', [id, out.answer.ref]);
      if (out.answer?.kind) await applyAnswer(db, { ...f, provider_ref: out.answer.ref || f.provider_ref }, { ...out.answer, action }, 'api', req.user, out.answer);
      else await db.query("UPDATE mgl.aes_filing SET next_poll_at = now() + interval '2 minutes', updated_at = now() WHERE id = $1", [id]);
    });
    if (!out.ok) throw bad(out.error, 502);
    return { channel, action, answer: out.answer?.kind || null };
  }
  function cleanAnswer(a) {
    const kind = String(a.kind || '').toUpperCase(); if (!R.RESPONSES[kind]) throw bad('Choose the AES response');
    const itn = String(a.itn || '').toUpperCase().replace(/\s/g, '');
    if (itn && !/^X\d{14}$/.test(itn)) throw bad('The ITN is X followed by 14 digits (e.g. X20261206123456)');
    if (kind !== 'FATAL' && kind !== 'INFORMATIONAL' && !itn) throw bad('Enter the ITN from the ACE screen');
    return { kind, itn: itn || null, code: txt(a.code, 20), message: txt(a.message, 1000), ext_id: null };
  }

  /* ================= polling for answers (provider API) ================= */
  const BACKOFF = [2, 3, 5, 10, 15, 30, 60];   // minutes; then every hour, for 3 days
  async function pollDue(budgetMs = 20000) {
    const t0 = Date.now(), c = await P.conf(); if (c.channel !== 'api') return { polled: 0 };
    const due = (await pool.sys("SELECT * FROM mgl.aes_filing WHERE next_poll_at <= now() AND status IN ('sent', 'cancel_sent') AND provider_ref IS NOT NULL ORDER BY next_poll_at LIMIT 25")).rows;
    let polled = 0;
    for (const f of due) {
      if (Date.now() - t0 > budgetMs) break;
      polled++;
      let r; try { r = await P.status(f.provider_ref); } catch (e) { r = { ok: false, error: e.message }; }
      await sysTx(async db => {
        const cur = (await db.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [f.id])).rows[0];
        if (!cur || !['sent', 'cancel_sent'].includes(cur.status)) return;
        if (r && r.ok && r.answer.kind) { await applyAnswer(db, cur, r.answer, 'poll', 'AES provider', r.answer); return; }
        const n = cur.polls + 1, mins = BACKOFF[n - 1] || 60;
        await db.query(`UPDATE mgl.aes_filing SET polls = $2, next_poll_at = CASE WHEN $2 > 80 THEN NULL ELSE now() + make_interval(mins => $3) END WHERE id = $1`, [f.id, n, mins]);
        if (n === 81) await ev(db, f.id, 'warning', 'No answer from the AES provider after 3 days — check with the provider or ACE', 'system');
        if (r && !r.ok && n % 10 === 1) await ev(db, f.id, 'warning', 'Status check failed: ' + r.error, 'system');
      });
    }
    return { polled };
  }
  let round = null;
  const refresh = budget => round || (round = pollDue(budget).catch(e => { console.error('AES poll:', e.message); return { polled: 0 }; }).finally(() => { round = null; }));

  /* ================= needs attention ================= */
  function attention(f, x) {
    const out = [], add = (key, level, text, hint) => out.push({ key, level, text, hint: hint || '', handled: !!f.handled?.[key], handled_by: f.handled?.[key]?.name || f.handled?.[key]?.by || null });
    const open = !['accepted', 'exempt', 'cancelled'].includes(f.status), dl = ts16(f.deadline_at), dep = ts16(f.depart_at);
    if (open && f.status !== 'cancel_sent' && dl) {
      const h = hoursUntil(dl);
      if (h < 0) add('late:' + dl, 'high', `ITN overdue — was due ${fmtDT(dl)}`, 'File now and tell the carrier / terminal');
      else if (h <= 24) add('due:' + dl, 'high', `ITN due ${fmtDT(dl)} (in ${Math.max(1, Math.round(h))} h)`, f.status === 'ready' ? 'Checked — send it' : f.errors ? `${f.errors} error${f.errors > 1 ? 's' : ''} to fix` : 'Ask a colleague for the second check');
      else if (h <= 72 && f.status === 'draft') add('soon:' + dl, 'med', `ITN due ${fmtDT(dl)}`, f.errors ? `${f.errors} error${f.errors > 1 ? 's' : ''} to fix` : 'Ready for the second check');
    }
    if (f.status === 'rejected') add('fatal:' + (f.response_msg || '').slice(0, 40), 'high', 'Rejected by AES (fatal error) — no ITN', f.response_msg || 'Fix and send again');
    if (f.status === 'amend_needed') add('amend:' + (f.hash || '').slice(0, 12), 'high', 'Changed after AES accepted it — send the correction', 'Correct "as soon as known" (15 CFR 30.9)');
    if (['VERIFY', 'COMPLIANCE'].includes(f.response) && f.status === 'accepted') add('resp:' + f.response + ':' + (f.itn || ''), 'med', `${R.RESPONSES[f.response]} — ${f.response_msg || 'check the data'}`, 'Verify and correct if needed (15 CFR 30.9)');
    if (['sent', 'cancel_sent'].includes(f.status) && f.sent_at) {
      const h = (Date.now() - new Date(f.sent_at)) / 36e5;
      if (f.channel === 'ace' && h > 1) add('noans:' + new Date(f.sent_at).toISOString().slice(0, 13), 'med', 'Keyed into ACE — AES\'s answer not recorded yet', 'Record the response and ITN from the ACE screen');
      if (f.channel === 'api' && h > 2) add('noans:' + new Date(f.sent_at).toISOString().slice(0, 13), 'med', `No answer from AES ${Math.round(h)} h after sending`, 'Check with the provider');
    }
    if (x.booking_status && ['Cancelled', 'Declined'].includes(x.booking_status) && ['accepted', 'amend_needed'].includes(f.status)) add('bkcancel', 'high', `Booking ${x.booking_status.toLowerCase()} — cancel the EEI if the goods will not be exported`, '15 CFR 30.9');
    if (['accepted', 'amend_needed', 'draft', 'ready', 'rejected'].includes(f.status)) {
      const nv = String(x.bk_vessel || '').toUpperCase().trim(), ne = x.bk_etd;
      if (nv && f.vessel && nv !== String(f.vessel).toUpperCase().trim()) add('vsl:' + nv, f.itn ? 'high' : 'med', `Booking now on ${nv} (filing says ${f.vessel})`, f.itn ? 'Update and send the correction' : 'Update the worksheet');
      if (ne && dep && ne !== dep.slice(0, 10)) add('etd:' + ne, f.itn ? 'med' : 'low', `Booking ETD now ${fmtDT(ne)} (filing says ${fmtDT(dep)})`, f.itn ? 'Update the date of export and send the correction' : 'Update the worksheet');
      if (x.rolled_at && (!f.itn_at || new Date(x.rolled_at) > new Date(f.itn_at)) && f.itn) add('roll:' + new Date(x.rolled_at).toISOString().slice(0, 10), 'high', 'Rolled to another vessel (Tracking) — correct the EEI', 'Vessel / date of export');
      const fv = new Set(x.vins || []), dv = new Set((x.dr_vins || []).map(v => String(v).toUpperCase().replace(/[^A-Z0-9]/g, '')).filter(Boolean));
      const extra = [...dv].filter(v => !fv.has(v)), gone = [...fv].filter(v => !dv.has(v));
      if (x.dr_vins && (extra.length || gone.length)) add('vins:' + sha([...dv].sort().join(',')).slice(0, 10), f.itn ? 'high' : 'med', `Dock receipt ${x.dr_no || ''} VINs differ: ${extra.length ? extra.length + ' not on the filing' : ''}${extra.length && gone.length ? ', ' : ''}${gone.length ? gone.length + ' no longer on the dock receipt' : ''}`, extra.concat(gone).slice(0, 6).join(', '));
    }
    if (open && x.departed_at) add('dep:' + String(x.departed_at).slice(0, 10), 'high', `Vessel departed ${fmtDT(ts16(x.departed_at))} (Tracking) without an accepted ITN`, 'Speak to Management — late filing');
    if (x.bl_status === 'Released' && !['accepted', 'amend_needed', 'exempt'].includes(f.status)) add('blrel', 'high', `House B/L ${x.hbl_no || ''} released without an ITN`, 'The B/L must show the ITN (or the exemption)');
    if (x.dup_vins?.length) add('dup:' + x.dup_vins.join(','), 'high', `VIN also on another open filing: ${x.dup_vins.slice(0, 3).join(', ')}`, 'One EEI per vehicle');
    if (x.poa === 'missing' && open) add('poa', 'med', `No written authorization from ${f.usppi_name || 'the USPPI'} on file`, 'AES / ITN → Authorizations (15 CFR 30.3(f))');
    if (x.poa === 'expired' && open) add('poa-exp', 'med', `Written authorization from ${f.usppi_name || 'the USPPI'} has expired`, 'AES / ITN → Authorizations');
    if (x.second_check === false && ['accepted', 'sent'].includes(f.status)) add('nocheck:' + (f.sent_hash || '').slice(0, 10), 'low', 'Sent without a second check', 'Have someone review it');
    return out.sort((a, b) => a.handled - b.handled || ({ high: 0, med: 1, low: 2 }[a.level] - { high: 0, med: 1, low: 2 }[b.level]));
  }
  /* everything attention() needs, for many filings at once */
  async function extras(db, rows) {
    if (!rows.length) return new Map();
    const ids = rows.map(r => r.id), refs = [...new Set(rows.map(r => r.mgl_ref))];
    const [x, vins, dup, poa, chk] = await Promise.all([
      db.query(`SELECT f.id, b.status AS booking_status, coalesce(r.confirmed_etd, b.etd)::text AS bk_etd, nullif(trim(coalesce(r.vessel, b.payload->'form'->>'vessel')), '') AS bk_vessel,
          d.dr_no, (SELECT array_agg(i.vin) FROM mgl.dock_receipt_item i WHERE i.dr_id = d.id AND coalesce(i.vin, '') <> '') AS dr_vins, d.kind AS dr_kind,
          bl.hbl_no, bl.status AS bl_status,
          (SELECT max(e.local_at) FROM mgl.track_event e WHERE e.mgl_ref = f.mgl_ref AND e.milestone = 'DEPARTED' AND e.classifier = 'ACT') AS departed_at,
          (SELECT max(e.reported_at) FROM mgl.track_event e WHERE e.mgl_ref = f.mgl_ref AND e.milestone = 'ROLLED') AS rolled_at
        FROM mgl.aes_filing f LEFT JOIN mgl.booking b ON b.mgl_ref = f.mgl_ref
        LEFT JOIN LATERAL (SELECT q.vessel, q.confirmed_etd FROM mgl.booking_request q WHERE q.booking_id = b.id AND q.status IN ('Confirmed', 'Rolled') ORDER BY (q.status = 'Confirmed') DESC, q.responded_at DESC NULLS LAST LIMIT 1) r ON true
        LEFT JOIN mgl.dock_receipt d ON d.id = f.dr_id LEFT JOIN mgl.bl_file bl ON bl.id = f.bl_id WHERE f.id = ANY($1::bigint[])`, [ids]).then(r => r.rows),
      db.query('SELECT filing_id, array_agg(vin) AS vins FROM mgl.aes_vehicle WHERE filing_id = ANY($1::bigint[]) AND vin IS NOT NULL GROUP BY filing_id', [ids]).then(r => r.rows),
      pool.sys(`SELECT a.filing_id, array_agg(DISTINCT a.vin) AS vins FROM mgl.aes_vehicle a JOIN mgl.aes_vehicle o ON o.vin = a.vin AND o.filing_id <> a.filing_id
          JOIN mgl.aes_filing f2 ON f2.id = o.filing_id AND f2.status NOT IN ('cancelled', 'exempt') WHERE a.filing_id = ANY($1::bigint[]) AND length(a.vin) >= 11 GROUP BY a.filing_id`, [ids]).then(r => r.rows),
      db.query(`SELECT p.filing_id, (SELECT CASE WHEN bool_or(z.expires_on IS NULL OR z.expires_on >= current_date) THEN 'ok' ELSE 'expired' END FROM mgl.aes_poa z
          WHERE z.revoked_at IS NULL AND ((p.id_no IS NOT NULL AND z.usppi_id = p.id_no) OR lower(z.usppi_name) = lower(p.name))) AS poa
        FROM mgl.aes_party p JOIN mgl.aes_filing f ON f.id = p.filing_id WHERE p.role = 'usppi' AND p.filing_id = ANY($1::bigint[])
          AND EXISTS (SELECT 1 FROM mgl.aes_party a WHERE a.filing_id = p.filing_id AND a.role = 'agent')`, [ids]).then(r => r.rows),
      db.query('SELECT DISTINCT ON (filing_id) filing_id, second_check FROM mgl.aes_transmission WHERE filing_id = ANY($1::bigint[]) ORDER BY filing_id, sent_at DESC', [ids]).then(r => r.rows)]);
    const m = new Map(x.map(r => [String(r.id), { ...r, dr_vins: ['vehicle', 'roro'].includes(r.dr_kind) ? r.dr_vins || [] : null }]));
    for (const v of vins) Object.assign(m.get(String(v.filing_id)) || {}, { vins: v.vins });
    for (const v of dup) Object.assign(m.get(String(v.filing_id)) || {}, { dup_vins: v.vins });
    for (const v of poa) Object.assign(m.get(String(v.filing_id)) || {}, { poa: v.poa || 'missing' });
    for (const v of chk) Object.assign(m.get(String(v.filing_id)) || {}, { second_check: v.second_check });
    void refs;
    return m;
  }
  const brief = (f, att) => ({ id: +f.id, ref: f.mgl_ref, srn: f.srn, status: f.status, status_label: LABEL[f.status], response: f.response, itn: f.itn, exemption: f.exemption, channel: f.channel,
    usppi: f.usppi_name, consignee: f.consignee_name, customer: f.customer || null, country: f.country_dest, mot: f.mot, port_export: f.port_export, carrier: f.carrier_scac, vessel: f.vessel,
    transport_ref: f.transport_ref, depart_at: ts16(f.depart_at), deadline_at: ts16(f.deadline_at), lines: f.lines, vehicles: f.vehicles, value_usd: f.value_usd == null ? null : +f.value_usd,
    errors: f.errors, warnings: f.warnings, checked_by: f.checked_by, sent_at: f.sent_at, itn_at: f.itn_at, updated_at: f.updated_at, updated_by: f.updated_by, attention: att });

  /* exports that need a filing and have none yet */
  async function toPrepare(db) {
    return (await db.query(`SELECT j.mgl_ref AS ref, j.mode, c.company AS customer, b.status AS booking_status, coalesce(r.confirmed_etd, b.etd)::text AS etd, b.pol, b.pod, b.shipper,
        (SELECT json_agg(json_build_object('id', d.id, 'dr_no', d.dr_no, 'kind', d.kind, 'status', d.status, 'exporter', d.exporter, 'cutoff', to_char(least(d.doc_cutoff, d.title_cutoff), 'YYYY-MM-DD"T"HH24:MI'))
          ORDER BY d.updated_at DESC) FROM mgl.dock_receipt d WHERE d.mgl_ref = j.mgl_ref AND d.status <> 'Cancelled') AS drs,
        (SELECT json_agg(json_build_object('id', x.id, 'hbl_no', x.hbl_no, 'status', x.status)) FROM mgl.bl_file x WHERE x.mgl_ref = j.mgl_ref AND x.status <> 'Cancelled') AS bls
      FROM mgl.job j LEFT JOIN mgl.client c ON c.id = j.client_id LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref
      LEFT JOIN LATERAL (SELECT q.confirmed_etd FROM mgl.booking_request q WHERE q.booking_id = b.id AND q.status IN ('Confirmed', 'Rolled') ORDER BY (q.status = 'Confirmed') DESC, q.responded_at DESC NULLS LAST LIMIT 1) r ON true
      WHERE coalesce(j.direction, 'EXPORT') = 'EXPORT' AND coalesce(j.stage, '') <> 'CLOSED'
        AND NOT EXISTS (SELECT 1 FROM mgl.aes_filing f WHERE f.mgl_ref = j.mgl_ref AND f.status <> 'cancelled')
        AND NOT EXISTS (SELECT 1 FROM mgl.dock_receipt d WHERE d.mgl_ref = j.mgl_ref AND d.status <> 'Cancelled' AND coalesce(d.itn, '') <> '')
        AND NOT EXISTS (SELECT 1 FROM mgl.bl_file x WHERE x.mgl_ref = j.mgl_ref AND x.status <> 'Cancelled' AND (coalesce(x.itn, '') <> '' OR coalesce(x.payload->'f'->>'aes_exemption', '') <> ''))
        AND (EXISTS (SELECT 1 FROM mgl.dock_receipt d WHERE d.mgl_ref = j.mgl_ref AND d.status <> 'Cancelled')
          OR (b.status IN ('Confirmed', 'Rolled') AND coalesce(b.mode, j.mode, '') NOT IN ('FTL', 'LTL')))
        AND (coalesce(r.confirmed_etd, b.etd, current_date) >= current_date - 14   -- sailing soon or just sailed
          OR EXISTS (SELECT 1 FROM mgl.dock_receipt d WHERE d.mgl_ref = j.mgl_ref AND d.status <> 'Cancelled' AND d.updated_at >= now() - interval '30 days'))   -- cargo moving now, even if the booking ETD is stale
      ORDER BY coalesce(r.confirmed_etd, b.etd) NULLS LAST, j.mgl_ref LIMIT 300`)).rows;
  }

  /* ================= routes ================= */
  const okRef = ref => { const r = String(ref || '').trim().toUpperCase(); if (!REF_RE.test(r)) throw bad('Invalid MGL Ref'); return r; };
  const okFid = v => { const x = parseInt(v, 10); if (!(x > 0) || String(x) !== String(v)) throw bad('Invalid filing id'); return x; };
  const optId = v => v == null || v === '' ? null : SAFE_ID.test(String(v)) ? String(v) : (() => { throw bad('Invalid record id'); })();
  async function loadOne(id) {
    const f = (await pool.query(`SELECT f.*, j.direction, c.company AS customer FROM mgl.aes_filing f JOIN mgl.job j ON j.mgl_ref = f.mgl_ref LEFT JOIN mgl.client c ON c.id = j.client_id WHERE f.id = $1`, [id])).rows[0];
    if (!f) throw bad('Filing not found in your scope', 404);
    return f;
  }

  app.get('/api/aes', wrap(async (req, res) => {
    const view = ['open', 'done', 'all'].includes(req.query.view) ? req.query.view : 'open';
    const rows = (await pool.query(`SELECT f.*, c.company AS customer FROM mgl.aes_filing f JOIN mgl.job j ON j.mgl_ref = f.mgl_ref LEFT JOIN mgl.client c ON c.id = j.client_id
      WHERE ($1 = 'all' OR ($1 = 'open' AND (f.status = ANY($2::text[]) OR (f.status = 'accepted' AND coalesce(f.depart_at, now()) >= now() - interval '21 days')))
        OR ($1 = 'done' AND f.status IN ('accepted', 'exempt', 'cancelled')))
      ORDER BY (f.status = ANY($2::text[])) DESC, f.deadline_at NULLS LAST, f.id DESC LIMIT 2000`, [view, OPEN_ST])).rows;
    const X = await extras(pool, rows), items = rows.map(f => brief(f, attention(f, X.get(String(f.id)) || {})));
    const [prep, counts, c, co] = await Promise.all([view === 'done' ? [] : toPrepare(pool),
      pool.query("SELECT status, count(*)::int AS n FROM mgl.aes_filing GROUP BY status").then(r => Object.fromEntries(r.rows.map(x => [x.status, x.n]))), P.conf(), company()]);
    res.json({ view, items, to_prepare: prep, counts, now: nowNY(), channel: c.channel, environment: c.env, api_ready: c.channel === 'ace' || !!c.url, agent_ready: /^\d{9}$/.test(co.agent.id_no || ''), me: req.user, boss: BOSS.includes(req.auth.role) });
  }));
  /* the records under a job a filing can be prepared from */
  app.get('/api/aes/sources', wrap(async (req, res) => {
    const ref = okRef(req.query.ref), pf = await prefill(pool, ref, {});
    const filings = (await pool.query('SELECT id::int AS id, srn, status, usppi_name, itn FROM mgl.aes_filing WHERE mgl_ref = $1 ORDER BY id', [ref])).rows;
    res.json({ ref, customer: pf.job.company, ...pf.sources, filings });
  }));
  app.post('/api/aes', wrap(async (req, res) => {
    const b = req.body || {}, ref = okRef(b.mgl_ref);
    const out = await create(ref, { dr_id: optId(b.dr_id), bl_id: optId(b.bl_id) }, req.user);
    res.status(201).json({ ok: true, ...out });
  }));
  /* CRM search for a party */
  app.get('/api/aes/crm', wrap(async (req, res) => {
    const q = String(req.query.q || '').replace(/[%_\\]/g, '').trim().slice(0, 60); if (q.length < 2) return res.json({ items: [] });
    const r = await pool.query(`SELECT id, name, legal_name, city, country, tax_id FROM mgl.crm_org WHERE status <> 'Archived' AND (name ILIKE '%' || $1 || '%' OR legal_name ILIKE '%' || $1 || '%' OR tax_id = $1)
      ORDER BY (name ILIKE $1 || '%') DESC, name LIMIT 12`, [q]);
    const items = [];
    for (const o of r.rows) items.push({ id: o.id, name: o.name, city: o.city, country: o.country, has_id: digits(o.tax_id).length === 9, party: await crmFind(pool, o.name) });
    res.json({ items });
  }));
  /* written authorizations (POA) */
  app.get('/api/aes/poa', wrap(async (req, res) => {
    const r = await pool.query(`SELECT p.id::int AS id, p.usppi_name, p.usppi_id, p.crm_org_id, p.kind, to_char(p.signed_on, 'YYYY-MM-DD') AS signed_on, to_char(p.expires_on, 'YYYY-MM-DD') AS expires_on, p.note, p.created_by, p.created_at, p.revoked_by, p.revoked_at,
        (p.expires_on IS NOT NULL AND p.expires_on < current_date) AS expired, (SELECT count(*)::int FROM mgl.aes_party a JOIN mgl.aes_filing f ON f.id = a.filing_id WHERE a.role = 'usppi' AND f.status NOT IN ('cancelled')
        AND ((p.usppi_id IS NOT NULL AND a.id_no = p.usppi_id) OR lower(a.name) = lower(p.usppi_name))) AS filings FROM mgl.aes_poa p ORDER BY p.revoked_at IS NOT NULL, lower(p.usppi_name), p.signed_on DESC LIMIT 1000`);
    const missing = (await pool.query(`SELECT DISTINCT ON (lower(a.name)) a.name, a.id_no FROM mgl.aes_party a JOIN mgl.aes_filing f ON f.id = a.filing_id WHERE a.role = 'usppi' AND f.status NOT IN ('cancelled', 'exempt')
        AND EXISTS (SELECT 1 FROM mgl.aes_party g WHERE g.filing_id = a.filing_id AND g.role = 'agent')
        AND NOT EXISTS (SELECT 1 FROM mgl.aes_poa z WHERE z.revoked_at IS NULL AND (z.expires_on IS NULL OR z.expires_on >= current_date) AND ((a.id_no IS NOT NULL AND z.usppi_id = a.id_no) OR lower(z.usppi_name) = lower(a.name)))
      ORDER BY lower(a.name) LIMIT 300`)).rows;
    res.json({ items: r.rows, missing });
  }));
  app.post('/api/aes/poa', wrap(async (req, res) => {
    const b = req.body || {}, name = txt(b.usppi_name, 120); if (!name) throw bad('Enter the USPPI (exporter) name');
    const id = digits(b.usppi_id); if (id && id.length !== 9) throw bad('EIN / DUNS has 9 digits');
    const signed = /^\d{4}-\d{2}-\d{2}$/.test(b.signed_on || '') ? b.signed_on : null; if (!signed) throw bad('Enter the date it was signed');
    const exp = /^\d{4}-\d{2}-\d{2}$/.test(b.expires_on || '') ? b.expires_on : null; if (exp && exp < signed) throw bad('The expiry date is before the signing date');
    const r = await pool.query(`INSERT INTO mgl.aes_poa (usppi_name, usppi_id, crm_org_id, kind, signed_on, expires_on, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [name.toUpperCase(), id || null, optId(b.crm_org_id), b.kind === 'Written authorization' ? 'Written authorization' : 'POA', signed, exp, txt(b.note, 300), req.user]);
    await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES (NULL,$1,$2,$3)', ['AES_POA_ADDED', JSON.stringify({ usppi: name, signed_on: signed, expires_on: exp }), req.user]);
    res.status(201).json({ ok: true, id: +r.rows[0].id });
  }));
  app.post('/api/aes/poa/:id/revoke', wrap(async (req, res) => {
    const id = okFid(req.params.id);
    const r = await pool.query('UPDATE mgl.aes_poa SET revoked_at = now(), revoked_by = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING usppi_name', [id, req.user]);
    if (!r.rowCount) throw bad('Authorization not found', 404);
    await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES (NULL,$1,$2,$3)', ['AES_POA_REVOKED', JSON.stringify({ usppi: r.rows[0].usppi_name }), req.user]);
    res.json({ ok: true });
  }));
  /* MGL's agent details (Management) */
  app.get('/api/aes/settings', wrap(async (req, res) => {
    const c = await P.conf();
    res.json({ company: await company(), channel: c.channel, environment: c.env, api: { url_set: !!c.url, status_set: !!c.status_url, key_set: !!c.key, callback_set: !!c.secret },
      callback_url: origin(req) + '/api/aes/callback', can_edit: req.auth.role === 'management', api_admin: req.auth.role === 'management' && !!req.auth.api_admin });
  }));
  app.put('/api/aes/settings', wrap(async (req, res) => {
    if (req.auth.role !== 'management') throw bad('Only Management can change the AES settings', 403);
    const v = cleanCompany(req.body || {});
    await pool.query(`INSERT INTO mgl.app_setting (key, value, updated_by) VALUES ('aes_company', $1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, [JSON.stringify(v), req.user]);
    await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES (NULL,$1,$2,$3)', ['AES_SETTINGS', JSON.stringify({ agent: v.agent.name, ein_set: !!v.agent.id_no, srn_prefix: v.srn_prefix }), req.user]);
    res.json({ ok: true, company: v });
  }));
  /* the scheduled call (also asks the provider for answers still missing) */
  app.get('/api/aes/cron', wrap(async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret) { const got = String(req.get('authorization') || ''), want = 'Bearer ' + secret; if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return res.status(401).json({ error: 'Not allowed' }); }
    else if (!(await hit(pool, 'aes-cron', 3, 1800))) return res.status(429).json({ error: 'Already ran recently' });
    res.json({ ok: true, ...(await refresh(45000)) });
  }));
  app.post('/api/aes/refresh', wrap(async (req, res) => {
    if (!(await hit(pool, 'aes-refresh:' + req.auth.id, 30, 900))) return res.json({ ok: true, skipped: true });
    res.json({ ok: true, ...(await refresh(15000)) });
  }));
  /* signed call-back from the AES provider (no session: the HMAC signature is the proof) */
  app.post('/api/aes/callback', async (req, res) => {
    try {
      if (!(await hit(pool, 'aes-cb:' + (req.ip || 'x'), 600, 3600))) return res.status(429).json({ error: 'Too many requests' });
      const c = await P.conf();
      if (!c.secret) return res.status(503).json({ error: 'Call-backs are not set up' });
      if (!P.verify(req.rawBody, req.get('x-mgl-timestamp'), req.get('x-mgl-signature'), c.secret)) return res.status(401).json({ error: 'Bad signature' });
      const a = P.answer(req.body);
      const f = (await pool.sys('SELECT * FROM mgl.aes_filing WHERE ($1::text IS NOT NULL AND provider_ref = $1) OR ($2::text IS NOT NULL AND srn = $2) ORDER BY (provider_ref = $1) DESC NULLS LAST LIMIT 1', [a.ref, a.srn])).rows[0];
      if (!f) return res.status(404).json({ error: 'Unknown filing' });
      if (!a.kind) { await pool.sys('INSERT INTO mgl.aes_event (filing_id, kind, text, actor) VALUES ($1,$2,$3,$4)', [f.id, 'callback', 'Provider update: ' + (a.message || 'still processing'), 'AES provider']); return res.json({ ok: true, stored: false }); }
      const out = await sysTx(async db => {
        const cur = (await db.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [f.id])).rows[0];
        if (a.ref && !cur.provider_ref) await db.query('UPDATE mgl.aes_filing SET provider_ref = $2 WHERE id = $1', [f.id, a.ref]);
        return applyAnswer(db, cur, a, 'callback', 'AES provider', req.body);
      });
      res.json({ ok: true, stored: out.stored, duplicate: !!out.duplicate });
    } catch (e) { const id = crypto.randomBytes(4).toString('hex'); console.error('[' + id + '] AES call-back:', e.message); res.status(500).json({ error: 'Server error (ref ' + id + ')' }); }
  });

  /* one filing, with everything the page shows */
  app.get('/api/aes/:id', wrap(async (req, res) => {
    const id = okFid(req.params.id), f = await loadOne(id), w = R.normalize(f.payload.w);
    const [X, tx_, resp, evs, links, c, co, un] = await Promise.all([extras(pool, [f]),
      pool.query('SELECT id, action, channel, environment, body, hash, second_check, checked_by, outcome, http_status, provider_ref, message, sent_by, sent_at, done_at FROM mgl.aes_transmission WHERE filing_id = $1 ORDER BY sent_at DESC, id DESC', [id]).then(r => r.rows),
      pool.query('SELECT id, transmission_id, kind, for_action, code, message, itn, via, received_at, recorded_by FROM mgl.aes_response WHERE filing_id = $1 ORDER BY received_at DESC, id DESC', [id]).then(r => r.rows),
      pool.query('SELECT kind, text, actor, at FROM mgl.aes_event WHERE filing_id = $1 ORDER BY at DESC, id DESC LIMIT 200', [id]).then(r => r.rows),
      Promise.all([
        pool.query("SELECT id, dr_no, kind, status, itn FROM mgl.dock_receipt WHERE mgl_ref = $1 AND status <> 'Cancelled' ORDER BY updated_at DESC", [f.mgl_ref]).then(r => r.rows),
        pool.query("SELECT id, hbl_no, status, itn, payload->'f'->>'aes_exemption' AS aes_exemption FROM mgl.bl_file WHERE mgl_ref = $1 AND status <> 'Cancelled' ORDER BY updated_at DESC", [f.mgl_ref]).then(r => r.rows),
        pool.query('SELECT status FROM mgl.booking WHERE mgl_ref = $1', [f.mgl_ref]).then(r => r.rows[0] || null),
        pool.query('SELECT status FROM mgl.track_shipment WHERE mgl_ref = $1', [f.mgl_ref]).then(r => r.rows[0] || null).catch(() => null),
        pool.query('SELECT id, srn, status, itn FROM mgl.aes_filing WHERE mgl_ref = $1 AND id <> $2 ORDER BY id', [f.mgl_ref, id]).then(r => r.rows)]),
      P.conf(), company(), unlading(f.mgl_ref, { dr_id: f.dr_id, bl_id: f.bl_id, mot: w.shipment.mot, country: w.shipment.country_dest }).catch(e => { console.error('AES unlading:', e.message); return null; })]);
    const x = X.get(String(id)) || {}, t = await targets(pool, f);
    w.agent = fill({ ...w.agent }, co.agent);
    const issues = R.check(w, { srn: f.srn, now: nowNY(), cutoff: ts16(f.cutoff_at), sent: !!f.sent_at });
    res.json({ filing: { ...brief(f, attention(f, x)), version: f.version, w, src: f.payload.src || {}, hash: f.hash, checked_hash: f.checked_hash, accepted_hash: f.accepted_hash, sent_hash: f.sent_hash,
        checked_at: f.checked_at, sent_by: f.sent_by, provider_ref: f.provider_ref, response_msg: f.response_msg, cancel_reason: f.cancel_reason, note: f.note, created_by: f.created_by, created_at: f.created_at,
        cutoff_at: ts16(f.cutoff_at), dr_id: f.dr_id, bl_id: f.bl_id, booking_id: f.booking_id, poa: x.poa || null, deadline: R.deadline(w, { cutoff: ts16(f.cutoff_at) }), exemptions: R.exemptions(w) },
      issues, transmissions: tx_, responses: resp, events: evs, writes_to: t,
      links: { drs: links[0], bls: links[1], booking: links[2], tracking: links[3], other_filings: links[4] }, unlading: un,
      channel: c.channel, environment: c.env, api_ready: c.channel === 'ace' || !!c.url, agent: co.agent, me: req.user, now: nowNY() });
  }));
  /* save the worksheet */
  app.put('/api/aes/:id', wrap(async (req, res) => {
    const id = okFid(req.params.id), b = req.body || {};
    const out = await tx(async c => {
      const f = (await c.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      if (b.version != null && +b.version !== +f.version) return { conflict: true, version: f.version };
      if (['cancelled', 'cancel_sent'].includes(f.status)) throw bad('A cancelled filing is kept as it was sent', 409);
      const w = R.normalize(b.w), co = await company(c); w.agent = fill({ ...w.agent }, co.agent);
      if (f.status !== 'exempt') w.shipment.exemption = '';   // the exemption is recorded with its own action
      else w.shipment.exemption = f.exemption || '';
      const hash = contentHash(w), d = derived(w, ts16(f.cutoff_at), f.srn, !!f.sent_at), status = nextStatus(f, hash), cols = Object.keys(d.cols);
      const links = {}; for (const k of ['dr_id', 'bl_id']) if (k in b) links[k] = optId(b[k]);
      if (links.dr_id && !(await c.query('SELECT 1 FROM mgl.dock_receipt WHERE id = $1 AND mgl_ref = $2', [links.dr_id, f.mgl_ref])).rowCount) throw bad('That dock receipt is not under this MGL Ref');
      if (links.bl_id && !(await c.query('SELECT 1 FROM mgl.bl_file WHERE id = $1 AND mgl_ref = $2', [links.bl_id, f.mgl_ref])).rowCount) throw bad('That B/L file is not under this MGL Ref');
      const lk = Object.keys(links), vals = [...cols.map(k => d.cols[k]), ...lk.map(k => links[k])];
      const r = await c.query(`UPDATE mgl.aes_filing SET payload = jsonb_set(payload, '{w}', $2::jsonb), hash = $3, status = $4, note = $5, updated_by = $6, updated_at = now(), version = version + 1,
          checked_by = CASE WHEN $4 = 'draft' AND status = 'ready' THEN NULL ELSE checked_by END,
          ${[...cols, ...lk].map((k, i) => `${k} = $${i + 7}`).join(', ')} WHERE id = $1 RETURNING version`,
        [id, JSON.stringify(w), hash, status, txt(b.note, 1000), req.user, ...vals]);
      await writeParts(c, id, w);
      if (status !== f.status) await ev(c, id, 'status', status === 'amend_needed' ? 'Changed after AES accepted it — a correction is due' : status === 'draft' ? 'Changed after the second check — needs checking again' : `Now ${LABEL[status]}`, req.user);
      if (lk.length) await ev(c, id, 'link', `Linked to ${lk.map(k => (k === 'dr_id' ? 'dock receipt' : 'B/L') + (links[k] ? '' : ' (none)')).join(' and ')}`, req.user);
      return { version: r.rows[0].version, status, errors: d.cols.errors, warnings: d.cols.warnings };
    });
    if (out.conflict) return res.status(409).json({ error: 'Someone else saved this filing — reload to see their changes', conflict: true, version: out.version });
    res.json({ ok: true, ...out });
  }));
  /* fresh values from Booking / Dock Receipt / B/L / CRM (the page fills only empty fields, or what the user picks) */
  app.get('/api/aes/:id/prefill', wrap(async (req, res) => {
    const f = await loadOne(okFid(req.params.id));
    const pf = await prefill(pool, f.mgl_ref, { dr_id: f.dr_id, bl_id: f.bl_id });
    res.json({ w: pf.w, src: pf.src, cutoff: pf.cutoff });
  }));
  /* second check: someone other than the last person who changed it */
  app.post('/api/aes/:id/check', wrap(async (req, res) => {
    const id = okFid(req.params.id);
    const out = await tx(async c => {
      const f = (await c.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      if (req.body?.version != null && +req.body.version !== +f.version) throw bad('The filing changed since you opened it — reload and check again', 409);
      const w = R.normalize(f.payload.w), hash = contentHash(w), co = await company(c); w.agent = fill({ ...w.agent }, co.agent);
      if (f.updated_by === req.user && process.env.AES_SELF_CHECK !== '1') throw bad('The second check is done by someone other than the person who prepared or last changed it', 403);
      const errs = R.check(w, { srn: f.srn, now: nowNY(), cutoff: ts16(f.cutoff_at), sent: !!f.sent_at }).filter(x => x.lv === 'e');
      if (errs.length) throw bad(`Fix ${errs.length} error${errs.length > 1 ? 's' : ''} first: ${errs.slice(0, 2).map(x => x.msg).join(' · ')}`);
      const status = ['draft', 'rejected'].includes(f.status) ? 'ready' : f.status;
      await c.query('UPDATE mgl.aes_filing SET checked_by = $2, checked_at = now(), checked_hash = $3, status = $4, updated_at = now(), version = version + 1 WHERE id = $1', [id, req.user, hash, status]);
      await ev(c, id, 'checked', 'Second check done' + (txt(req.body?.note, 300) ? ': ' + txt(req.body.note, 300) : ''), req.user);
      await audit(c, f.mgl_ref, 'AES_CHECKED', { srn: f.srn }, req.user);
      return { status };
    });
    res.json({ ok: true, ...out });
  }));
  app.post('/api/aes/:id/send', wrap(async (req, res) => {
    if (!(await hit(pool, 'aes-send:' + req.auth.id, 60, 3600))) return res.status(429).json({ error: 'Too many AES transmissions this hour' });
    res.json({ ok: true, ...(await send(req, okFid(req.params.id), req.body || {})) });
  }));
  /* AES's answer typed from the ACE screen */
  app.post('/api/aes/:id/response', wrap(async (req, res) => {
    const id = okFid(req.params.id), a = cleanAnswer(req.body || {});
    const out = await tx(async db => {
      const f = (await db.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      if (!f.sent_at) throw bad('Record the answer after the filing was keyed into ACE (Send → ACE)', 409);
      if (a.itn) { const o = (await pool.sys('SELECT srn FROM mgl.aes_filing WHERE itn = $1 AND id <> $2', [a.itn, id])).rows[0]; if (o) throw bad(`ITN ${a.itn} already belongs to filing ${o.srn}`, 409); }
      return applyAnswer(db, f, { ...a, action: req.body?.action }, 'ace', req.user);
    });
    res.json({ ok: true, ...out });
  }));
  /* no EEI: record the exemption (the legend goes on the House B/L) */
  app.post('/api/aes/:id/exempt', wrap(async (req, res) => {
    const id = okFid(req.params.id), legend = String(req.body?.legend || '');
    const out = await tx(async c => {
      const f = (await c.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      if (f.sent_at || f.itn) throw bad('This filing was sent to AES — cancel it instead', 409);
      const w = R.normalize(f.payload.w), ex = R.exemptions(w);
      if (req.body?.undo) {
        if (f.status !== 'exempt') return { status: f.status };
        w.shipment.exemption = '';
        await c.query("UPDATE mgl.aes_filing SET status = 'draft', exemption = NULL, payload = jsonb_set(payload, '{w}', $2::jsonb), updated_by = $3, updated_at = now(), version = version + 1 WHERE id = $1", [id, JSON.stringify(w), req.user]);
        await writeBack(c, f, { unexempt: f.exemption }, req.user);
        await ev(c, id, 'exempt', 'Exemption removed — EEI will be filed', req.user);
        return { status: 'draft' };
      }
      if (!ex.allowed.some(x => x.legend === legend)) throw bad(`${legend || 'This exemption'} does not apply: ${ex.blockers.join('; ') || (ex.over.length ? 'a Schedule B number is over $2,500' : 'check the shipment')}`);
      w.shipment.exemption = legend;
      await c.query("UPDATE mgl.aes_filing SET status = 'exempt', exemption = $2, payload = jsonb_set(payload, '{w}', $3::jsonb), checked_by = NULL, updated_by = $4, updated_at = now(), version = version + 1 WHERE id = $1",
        [id, legend, JSON.stringify(w), req.user]);
      const done = await writeBack(c, f, { exemption: legend }, req.user);
      await ev(c, id, 'exempt', `No EEI filed: ${legend}`, req.user);
      await audit(c, f.mgl_ref, 'AES_EXEMPT', { srn: f.srn, legend, written_to: done }, req.user);
      return { status: 'exempt', written_to: done };
    });
    res.json({ ok: true, ...out });
  }));
  /* write the ITN to the dock receipt / B/L again (after linking them, or if someone removed it there) */
  app.post('/api/aes/:id/writeback', wrap(async (req, res) => {
    const id = okFid(req.params.id);
    const done = await tx(async c => {
      const f = (await c.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      if (f.itn && ['accepted', 'amend_needed'].includes(f.status)) return writeBack(c, f, { itn: f.itn }, req.user);
      if (f.status === 'exempt' && f.exemption) return writeBack(c, f, { exemption: f.exemption }, req.user);
      throw bad('Nothing to write yet — no ITN or exemption', 409);
    });
    res.json({ ok: true, written_to: done });
  }));
  app.post('/api/aes/:id/handled', wrap(async (req, res) => {
    const id = okFid(req.params.id), key = String(req.body?.key || '').slice(0, 160), on = req.body?.on !== false;
    if (!key) throw bad('Which item?');
    const r = await pool.query(on ? `UPDATE mgl.aes_filing SET handled = handled || jsonb_build_object($2::text, jsonb_build_object('by', $3::text, 'name', $4::text, 'at', now())) WHERE id = $1 RETURNING id`
      : 'UPDATE mgl.aes_filing SET handled = handled - $2::text WHERE id = $1 RETURNING id', on ? [id, key, req.user, req.auth.name || req.user] : [id, key]);
    if (!r.rowCount) throw bad('Filing not found in your scope', 404);
    res.json({ ok: true });
  }));
  app.delete('/api/aes/:id', wrap(async (req, res) => {
    const id = okFid(req.params.id);
    await tx(async c => {
      const f = (await c.query('SELECT * FROM mgl.aes_filing WHERE id = $1 FOR UPDATE', [id])).rows[0]; if (!f) throw bad('Filing not found in your scope', 404);
      if (f.sent_at || f.itn) throw bad('A filing that was sent is kept for 5 years (15 CFR 30.10) — cancel it instead', 409);
      if (f.status === 'exempt' && f.exemption) await writeBack(c, f, { unexempt: f.exemption }, req.user);
      await c.query('DELETE FROM mgl.aes_filing WHERE id = $1', [id]);
      await audit(c, f.mgl_ref, 'AES_DELETED', { srn: f.srn }, req.user);
    });
    res.json({ ok: true });
  }));

  return { test: () => P.test(), refresh, prefill, parseParty };
};
module.exports.parseParty = parseParty;
