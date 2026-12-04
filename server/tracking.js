/* =====================================================================
 * SHIPMENT TRACKING — milestones for every confirmed booking, from the empty container leaving the depot
 * until the empty is back at the line's yard after delivery.
 * ---------------------------------------------------------------------
 * Where updates come from:
 *   A · MGL's own records — the booking's ETD / ETA and vessel, dock receipts (received at warehouse, delivered
 *       to terminal) — and updates staff type in (with a date, place and containers).
 *   B · Carrier track & trace APIs (DCSA Track & Trace events), set up per carrier in API & Integrations.
 *       Shipments are checked every 4 hours while someone has Shipment Tracking open, and once a day by the
 *       scheduled call (GET /api/tracking/cron).
 * A carrier's terminal gate-in also marks the dock receipt "Delivered to terminal" once every container on it is in.
 * Customer emails are optional: off until turned on for a customer (or one shipment); one email per update,
 * never at night (22:00–06:00 New York time), and never about events older than 3 days.
 * ===================================================================== */
'use strict';
const crypto = require('crypto');

const TZ = 'America/New_York';
const REF_RE = /^[A-Z0-9]{2,8}-\d{4}-\d{3,8}$/, CODE_RE = /^[A-Z]{2}[A-Z0-9]{3}$/, CTR_RE = /^[A-Z]{4}[0-9]{6,7}$/, ISO = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
const BOSS = ['director', 'management'];
const SEA = ['FCL', 'LCL', 'OOG', 'BB', 'RORO'];
const MILESTONES = ['EMPTY_OUT', 'WAREHOUSE', 'GATE_IN', 'LOADED', 'DEPARTED', 'TRANSSHIP', 'ARRIVED', 'DISCHARGED', 'PICKED_UP', 'DELIVERED', 'EMPTY_RETURNED', 'ROLLED', 'OTHER'];
const LABEL = { EMPTY_OUT: 'Empty picked up', WAREHOUSE: 'Received at warehouse', GATE_IN: 'Gated in at terminal', LOADED: 'Loaded on vessel', DEPARTED: 'Departed',
  TRANSSHIP: 'Transshipment', ARRIVED: 'Arrived', DISCHARGED: 'Discharged', PICKED_UP: 'Picked up (full)', DELIVERED: 'Delivered', EMPTY_RETURNED: 'Empty returned to line',
  ROLLED: 'Rolled to another vessel', OTHER: 'Update' };
/* the steps shown for each mode: containers go all the way to the empty returned; LCL / RoRo / break-bulk end at delivery */
const STEPS_FCL = ['EMPTY_OUT', 'GATE_IN', 'LOADED', 'DEPARTED', 'ARRIVED', 'DISCHARGED', 'PICKED_UP', 'DELIVERED', 'EMPTY_RETURNED'];
const STEPS_LOOSE = ['GATE_IN', 'LOADED', 'DEPARTED', 'ARRIVED', 'DISCHARGED', 'DELIVERED'];
const stepsFor = mode => ['LCL', 'BB', 'RORO'].includes(mode) ? STEPS_LOOSE : STEPS_FCL;
const labelFor = (k, mode) => k === 'GATE_IN' && (mode === 'RORO' || mode === 'BB') ? 'Received at terminal' : k === 'GATE_IN' && mode === 'LCL' ? 'Received at CFS / terminal' : LABEL[k] || k;
const VESSEL = new Set(['DEPARTED', 'ARRIVED', 'TRANSSHIP']);          // the vessel's moves: they apply to every container
const PRIO = { carrier: 4, manual: 3, dock_receipt: 2, booking: 1 };
const SOURCE = { carrier: 'Carrier', manual: 'Staff', dock_receipt: 'Dock receipt', booking: 'Booking' };
const EMAIL_EVENTS = ['EMPTY_OUT', 'GATE_IN', 'LOADED', 'DEPARTED', 'TRANSSHIP', 'ARRIVED', 'DISCHARGED', 'PICKED_UP', 'DELIVERED', 'EMPTY_RETURNED', 'ETA', 'ROLLED'];
const DEFAULT_EVENTS = ['DEPARTED', 'ARRIVED', 'ETA', 'ROLLED'];

const txt = (v, n) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); return s || null; };
const bad = m => Object.assign(new Error(m), { status: 400 });
const normCtr = v => { const s = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return CTR_RE.test(s) ? s : null; };
const normV = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
/* ISO 6346 check digit of a container number (11 characters) */
function checkDigitOk(no) {
  if (no.length !== 11) return true;
  const val = ch => { if (/\d/.test(ch)) return +ch; let v = ch.charCodeAt(0) - 55; return v + Math.floor((v - 1) / 10); };   // A=10, skipping 11, 22, 33
  const sum = [...no.slice(0, 10)].reduce((a, ch, i) => a + val(ch) * 2 ** i, 0);
  return (sum % 11) % 10 === +no[10];
}

/* ---------- time: event times are wall-clock at the place ("2026-12-12T14:30"); "now" is New York time ---------- */
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const nowNY = (plusMs = 0) => { const p = Object.fromEntries(FMT.formatToParts(new Date(Date.now() + plusMs)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
const days = (a, b) => Math.round((Date.parse(String(b).slice(0, 10) + 'T00:00Z') - Date.parse(String(a).slice(0, 10) + 'T00:00Z')) / 864e5);
const hoursUntil = at => (Date.parse(at + 'Z') - Date.parse(nowNY() + 'Z')) / 36e5;
const fmtDay = at => at ? new Date(String(at).slice(0, 10) + 'T12:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtDT = at => at ? fmtDay(at) + (String(at).slice(11, 16) && String(at).slice(11, 16) !== '00:00' ? ', ' + String(at).slice(11, 16) : '') : '';
function parseDT(v) {
  const s = String(v || '').trim(), m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (!m || +s.slice(0, 4) < 2000 || +s.slice(0, 4) > 2100 || isNaN(Date.parse(m[1] + 'T00:00Z'))) return null;
  const utc = m[3] ? new Date(s.replace(' ', 'T')) : null;
  return { local: m[1] + 'T' + (m[2] || '00:00'), utc: utc && !isNaN(utc) ? utc : null };
}

module.exports = function tracking(app, { pool, wrap, tx, CFG, EMAIL, hit }) {
  const ALS = require('./auth').ALS;
  const sys = { query: (t, p) => pool.sys(t, p) };                     // system work (sync, carrier checks, emails): outside any user's scope
  async function sysTx(fn) {
    const c = await ALS.exit(() => pool.connect());
    try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { c.release(); }
  }
  const auditSys = (ref, action, detail, actor) => pool.sys('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, action, JSON.stringify(detail || {}), actor]).catch(() => {});

  /* ================= loading ================= */
  /* shipments with what Booking and Documentation know; "effective" values: typed here first, else from those modules */
  async function loadShips(db, { refs = null, status = null } = {}) {
    const r = await db.query(`SELECT t.mgl_ref, t.status, t.origin, t.carrier_id AS t_carrier_id, t.carrier_name AS t_carrier_name, t.booking_no AS t_booking_no, t.mbl_no AS t_mbl_no,
        t.pol_code, t.pod_code, t.email_on, t.email_to, t.email_events, t.email_set, t.handled, t.last_check_at, t.last_check_ok, t.last_check_msg, t.next_check_at, t.completed_at, t.note,
        t.created_by, t.created_at, t.updated_at,
        j.mode AS job_mode, j.client_id, j.direction, j.origin AS job_origin, j.destination AS job_destination, j.sales_person, c.company AS customer,
        b.id AS booking_id, b.status AS booking_status, b.mode AS bk_mode, b.place_of_receipt, b.pol, b.pod, b.place_of_delivery, b.etd::text AS bk_etd,
        b.confirmed_carrier, b.carrier_booking_no, b.shipper, b.consignee, b.created_by AS bk_created_by,
        r.carrier_id AS rq_carrier_id, r.carrier_name AS rq_carrier_name, coalesce(nullif(trim(r.vessel), ''), nullif(trim(b.payload->'form'->>'vessel'), '')) AS bk_vessel,
        nullif(trim(b.payload->'form'->>'voyage'), '') AS bk_voyage,
        bl.mbl_no AS bl_mbl_no, bl.hbl_no, bl.status AS bl_status, bl.vessel AS bl_vessel, bl.voyage AS bl_voyage
      FROM mgl.track_shipment t JOIN mgl.job j ON j.mgl_ref = t.mgl_ref
      LEFT JOIN mgl.client c ON c.id = j.client_id
      LEFT JOIN mgl.booking b ON b.mgl_ref = t.mgl_ref
      LEFT JOIN LATERAL (SELECT q.carrier_id, q.carrier_name, q.vessel FROM mgl.booking_request q WHERE q.booking_id = b.id AND q.status IN ('Confirmed', 'Rolled')
        ORDER BY (q.status = 'Confirmed') DESC, q.responded_at DESC NULLS LAST LIMIT 1) r ON true
      LEFT JOIN LATERAL (SELECT f.mbl_no, f.hbl_no, f.status, f.vessel, f.voyage FROM mgl.bl_file f WHERE f.mgl_ref = t.mgl_ref AND f.status <> 'Cancelled' ORDER BY f.updated_at DESC LIMIT 1) bl ON true
      WHERE ($1::text[] IS NULL OR t.mgl_ref = ANY($1::text[])) AND ($2::text IS NULL OR $2 = 'all' OR t.status = $2)
        AND ($2::text IS DISTINCT FROM 'completed' OR t.completed_at > now() - interval '400 days')
      ORDER BY t.status = 'active' DESC, coalesce(b.etd, t.created_at::date) DESC, t.mgl_ref DESC LIMIT 1500`, [refs, refs ? null : status || 'active']);
    return r.rows.map(s => ({ ...s, mode: s.bk_mode || s.job_mode, carrier_id: s.t_carrier_id || s.rq_carrier_id || null, carrier_name: s.t_carrier_name || s.rq_carrier_name || s.confirmed_carrier || null,
      booking_no: s.t_booking_no || s.carrier_booking_no || null, mbl_no: s.t_mbl_no || s.bl_mbl_no || null, pol: s.pol || s.job_origin, pod: s.pod || s.job_destination, handled: s.handled || {} }));
  }
  const groupBy = (rows, k = 'mgl_ref') => { const m = new Map(); for (const r of rows) { if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); } return m; };
  async function eventsOf(db, refs) {
    if (!refs.length) return new Map();
    return groupBy((await db.query(`SELECT id, mgl_ref, container_no, milestone, classifier, to_char(local_at, 'YYYY-MM-DD"T"HH24:MI') AS at, utc_at, location, place, vessel, voyage, code, label,
        source, ext_id, note, reported_at, created_by FROM mgl.track_event WHERE mgl_ref = ANY($1::text[]) ORDER BY local_at, id`, [refs])).rows);
  }
  /* containers: on the B/Ls, the container dock receipts, typed here or reported by the carrier */
  async function containersOf(db, refs) {
    if (!refs.length) return new Map();
    return groupBy((await db.query(`SELECT x.mgl_ref, x.no AS container_no, max(x.size_type) AS size_type, max(x.seal_no) AS seal_no, array_agg(DISTINCT x.src) AS sources
      FROM (SELECT f.mgl_ref, upper(regexp_replace(c.container_no, '[^A-Za-z0-9]', '', 'g')) AS no, c.container_type AS size_type, c.seal_no, 'bl' AS src
              FROM mgl.bl_container c JOIN mgl.bl_file f ON f.id = c.bl_id WHERE f.mgl_ref = ANY($1::text[]) AND f.status <> 'Cancelled'
            UNION ALL SELECT d.mgl_ref, upper(regexp_replace(i.container_no, '[^A-Za-z0-9]', '', 'g')), i.size_type, i.seal_no, 'dr'
              FROM mgl.dock_receipt_item i JOIN mgl.dock_receipt d ON d.id = i.dr_id WHERE d.mgl_ref = ANY($1::text[]) AND d.kind = 'container' AND d.status <> 'Cancelled'
            UNION ALL SELECT mgl_ref, container_no, size_type, seal_no, source FROM mgl.track_container WHERE mgl_ref = ANY($1::text[])) x
      WHERE x.no ~ '^[A-Z]{4}[0-9]{6,7}$' GROUP BY x.mgl_ref, x.no ORDER BY x.mgl_ref, x.no`, [refs])).rows);
  }
  async function extrasOf(db, refs) {
    if (!refs.length) return { drs: new Map(), bls: new Map() };
    const [d, b] = await Promise.all([
      db.query(`SELECT id, mgl_ref, dr_no, kind, status, to_char(port_cutoff, 'YYYY-MM-DD"T"HH24:MI') AS port_cutoff FROM mgl.dock_receipt WHERE mgl_ref = ANY($1::text[]) AND status NOT IN ('Draft', 'Cancelled')`, [refs]),
      db.query(`SELECT id, mgl_ref, hbl_no, mbl_no, status FROM mgl.bl_file WHERE mgl_ref = ANY($1::text[]) AND status <> 'Cancelled'`, [refs])]);
    return { drs: groupBy(d.rows), bls: groupBy(b.rows) };
  }

  /* ================= the picture of one shipment ================= */
  function summarize(s, evs, ctrs) {
    const mode = s.mode, steps = stepsFor(mode), idx = Object.fromEntries(steps.map((k, i) => [k, i]));
    const act = evs.filter(e => e.classifier === 'ACT');
    const known = new Map(ctrs.map(c => [c.container_no, c]));
    for (const e of evs) if (e.container_no && !known.has(e.container_no) && !VESSEL.has(e.milestone)) known.set(e.container_no, { container_no: e.container_no, sources: [e.source] });
    const units = known.size ? [...known.keys()] : [''];
    const reach = Object.fromEntries(units.map(u => [u, -1])), at = Object.fromEntries(units.map(u => [u, {}])), when = {};
    for (const e of act) {
      const i = idx[e.milestone];
      const targets = (!e.container_no || VESSEL.has(e.milestone)) ? units : units.includes(e.container_no) ? [e.container_no] : [];
      for (const u of targets) { if (i != null && reach[u] < i) reach[u] = i; if (!at[u][e.milestone] || e.at > at[u][e.milestone]) at[u][e.milestone] = e.at; }
      if (!when[e.milestone] || e.at > when[e.milestone]) when[e.milestone] = e.at;
    }
    const byRep = (a, b) => new Date(a.reported_at) - new Date(b.reported_at) || a.id - b.id;
    const latestEst = k => evs.filter(e => e.milestone === k && e.classifier !== 'ACT').sort(byRep).pop() || null;
    const n = units.length;
    const out = steps.map((k, i) => {
      const done = units.filter(u => reach[u] >= i).length, own = act.some(e => e.milestone === k), est = done === n ? null : latestEst(k);
      return { k, label: labelFor(k, mode), done, total: n, state: done === n ? 'done' : done ? 'partial' : 'todo', at: when[k] || null, implied: done > 0 && !own,
        plan: est ? est.at : null, plan_kind: est ? est.classifier : null };
    });
    const nextI = out.findIndex(x => x.state !== 'done'); if (nextI >= 0 && out[nextI].state === 'todo') out[nextI].state = 'next';
    const cur = [...out].reverse().find(x => x.state === 'done') || null, ahead = [...out].reverse().find(x => x.state === 'partial') || null;   // e.g. Discharged · 1 of 3 empty returned
    const firstAct = k => act.filter(e => e.milestone === k).sort((a, b) => a.at < b.at ? -1 : 1)[0] || null;
    const lastAct = k => act.filter(e => e.milestone === k).sort((a, b) => a.at < b.at ? -1 : 1).pop() || null;
    const pick = (k, first) => { const a = first ? firstAct(k) : lastAct(k); if (a) return { at: a.at, kind: 'ACT', source: a.source }; const e = latestEst(k); return e ? { at: e.at, kind: e.classifier, source: e.source } : null; };
    const etd = pick('DEPARTED', true), eta = pick('ARRIVED', false);
    const hist = evs.filter(e => e.milestone === 'ARRIVED' && e.classifier !== 'ACT').sort(byRep);
    const etaHist = []; for (const e of hist) if (!etaHist.length || etaHist[etaHist.length - 1].at.slice(0, 10) !== e.at.slice(0, 10)) etaHist.push({ at: e.at, reported_at: e.reported_at, source: e.source });
    const etaFirst = etaHist[0]?.at || null;
    const vev = [...evs].filter(e => (e.milestone === 'DEPARTED' || e.milestone === 'LOADED' || e.milestone === 'ROLLED') && e.vessel)
      .sort((a, b) => (a.classifier === 'ACT') - (b.classifier === 'ACT') || byRep(a, b)).pop();
    const via = []; for (const e of evs) if (e.milestone === 'TRANSSHIP' && e.location && e.location !== s.pol_code && e.location !== s.pod_code && !via.includes(e.location)) via.push(e.location);
    return {
      mode, steps: out, stage: cur ? { k: cur.k, label: cur.label, at: cur.at } : null, ahead: ahead ? { k: ahead.k, label: ahead.label, at: ahead.at, done: ahead.done, total: ahead.total } : null,
      next: nextI >= 0 ? out[nextI] : null, complete: nextI === -1,
      units: units.map(u => ({ ...(known.get(u) || { container_no: u || null }), container_no: u || null, reached: reach[u] >= 0 ? steps[reach[u]] : null,
        steps: steps.map((k, i) => ({ k, done: reach[u] >= i, at: at[u][k] || null })) })),
      etd, eta, eta_first: etaFirst, eta_slip: eta && eta.kind !== 'ACT' && etaFirst ? days(etaFirst, eta.at) : 0, eta_history: etaHist,
      vessel: vev?.vessel || s.bk_vessel || s.bl_vessel || null, voyage: vev?.voyage || s.bk_voyage || s.bl_voyage || null,
      route: { receipt: s.place_of_receipt || null, pol: s.pol || null, pol_code: s.pol_code, via, pod: s.pod || null, pod_code: s.pod_code, delivery: s.place_of_delivery || null },
      rolls: act.filter(e => e.milestone === 'ROLLED'), last_update: evs.length ? evs.reduce((a, e) => (new Date(e.reported_at) > new Date(a) ? e.reported_at : a), evs[0].reported_at) : null,
      _at: at, _reach: reach, _idx: idx
    };
  }

  /* "needs attention" — each item has a key; once someone marks it handled it stays quiet (a new date makes a new key) */
  function attention(s, sum, x) {
    const out = [], add = (key, level, text, hint) => out.push({ key, level, text, hint: hint || '', handled: !!s.handled?.[key], handled_by: s.handled?.[key]?.name || s.handled?.[key]?.by || null });
    if (s.status !== 'active') return out;
    const st = k => sum.steps.find(z => z.k === k), all = k => st(k)?.state === 'done';
    const departed = !!sum.etd && sum.etd.kind === 'ACT', arrived = !!sum.eta && sum.eta.kind === 'ACT', now = nowNY();
    for (const e of sum.rolls) add('roll:' + e.id, 'high', `Rolled — ${e.label || 'moved to another vessel'}`, 'Tell the customer and check the new cut-off');
    if (s.booking_status === 'Rolled' && !sum.rolls.length) add('bkroll', 'high', 'Booking is marked Rolled — confirm the new vessel and ETD in Booking', '');
    if (!departed && !all('GATE_IN')) for (const d of x.drs || []) {
      if (!d.port_cutoff || d.status === 'Delivered to terminal') continue;
      const h = hoursUntil(d.port_cutoff);
      if (h <= 24) add(`cut:${d.id}:${d.port_cutoff}`, 'high', h < 0 ? `Port cut-off passed (${fmtDT(d.port_cutoff)}) — ${d.dr_no || 'dock receipt'} not delivered to the terminal` : `Port cut-off ${fmtDT(d.port_cutoff)} — ${d.dr_no || 'dock receipt'} not delivered to the terminal yet`, 'Check with the trucker');
    }
    if (!arrived && sum.eta_slip >= 1) add('slip:' + sum.eta.at.slice(0, 10), 'med', `ETA moved ${sum.eta_slip} day${sum.eta_slip > 1 ? 's' : ''} later — now ${fmtDay(sum.eta.at)} (first ${fmtDay(sum.eta_first)})`, 'Let the customer know');
    if (!departed && sum.etd && days(sum.etd.at, now) >= 1) add('nodep:' + sum.etd.at.slice(0, 10), 'med', `Departure not confirmed — planned ${fmtDay(sum.etd.at)}`, 'Check with the carrier, or add the departure');
    if (departed && !arrived && sum.eta && days(sum.eta.at, now) >= 1) add('noarr:' + sum.eta.at.slice(0, 10), 'med', `Arrival not confirmed — ETA was ${fmtDay(sum.eta.at)}`, 'Check with the carrier, or add the arrival');
    const bl = (x.bls || []).find(b => b.hbl_no) || (x.bls || [])[0];
    if (departed && bl && bl.status !== 'Released' && days(sum.etd.at, now) >= 2) add('hbl', 'low', `B/L ${bl.hbl_no || ''} not released — departed ${days(sum.etd.at, now)} days ago`.replace('  ', ' '), 'Documentation');
    const I = sum._idx, units = sum.units.filter(u => u.container_no);
    if (I.DISCHARGED != null && I.PICKED_UP != null) {
      const dem = units.filter(u => sum._reach[u.container_no] === I.DISCHARGED && sum._at[u.container_no].DISCHARGED && days(sum._at[u.container_no].DISCHARGED, now) >= 5);
      if (dem.length) add('dem:' + dem.map(u => u.container_no).join(','), 'med', `${dem.length} container${dem.length > 1 ? 's' : ''} discharged ${days(sum._at[dem[0].container_no].DISCHARGED, now)}+ days ago and not picked up — demurrage risk`, dem.map(u => u.container_no).join(', '));
    }
    if (I.EMPTY_RETURNED != null) {
      const det = units.filter(u => { const r = sum._reach[u.container_no], a = sum._at[u.container_no]; const out_ = a.PICKED_UP || a.DELIVERED; return r >= I.PICKED_UP && r < I.EMPTY_RETURNED && out_ && days(out_, now) >= 7; });
      if (det.length) add('det:' + det.map(u => u.container_no).join(','), 'med', `${det.length} empty container${det.length > 1 ? 's' : ''} not returned to the line 7+ days after pick-up — detention risk`, det.map(u => u.container_no).join(', '));
    }
    if (s.last_check_ok === false && s.last_check_at) add('chk:' + new Date(s.last_check_at).toISOString().slice(0, 10), 'low', `Carrier update failed — ${s.last_check_msg || 'no answer'}`, 'API & Integrations');
    return out.sort((a, b) => a.handled - b.handled || ({ high: 0, med: 1, low: 2 }[a.level] - { high: 0, med: 1, low: 2 }[b.level]));
  }

  async function build(db, ships) {
    const refs = ships.map(s => s.mgl_ref);
    const [E, C, X] = await Promise.all([eventsOf(db, refs), containersOf(db, refs), extrasOf(db, refs)]);
    const done = [];
    const items = ships.map(s => {
      const evs = E.get(s.mgl_ref) || [], sum = summarize(s, evs, C.get(s.mgl_ref) || []);
      if (sum.complete && s.status === 'active') { done.push(s.mgl_ref); s.status = 'completed'; }
      return { s, evs, sum, att: attention(s, sum, { drs: X.drs.get(s.mgl_ref) || [], bls: X.bls.get(s.mgl_ref) || [] }), x: { drs: X.drs.get(s.mgl_ref) || [], bls: X.bls.get(s.mgl_ref) || [] } };
    });
    if (done.length) await pool.sys("UPDATE mgl.track_shipment SET status = 'completed', completed_at = now(), updated_at = now() WHERE mgl_ref = ANY($1::text[]) AND status = 'active'", [done]).catch(e => console.error('tracking complete:', e.message));
    return items;
  }
  const brief = ({ s, sum, att }) => ({
    ref: s.mgl_ref, status: s.status, origin: s.origin, customer: s.customer || null, mode: s.mode, direction: s.direction, carrier_id: s.carrier_id, carrier: s.carrier_name, booking_no: s.booking_no, mbl_no: s.mbl_no,
    hbl_no: s.hbl_no || null, booking_status: s.booking_status || null, pol: s.pol, pod: s.pod, pol_code: s.pol_code, pod_code: s.pod_code, via: sum.route.via, vessel: sum.vessel, voyage: sum.voyage,
    etd: sum.etd, eta: sum.eta, eta_slip: sum.eta_slip, stage: sum.stage, ahead: sum.ahead, next: sum.next ? { k: sum.next.k, label: sum.next.label, plan: sum.next.plan } : null,
    steps: sum.steps.map(x => ({ k: x.k, label: x.label, state: x.state, done: x.done, total: x.total, at: x.at, plan: x.plan })), containers: sum.units.filter(u => u.container_no).length, container_nos: sum.units.filter(u => u.container_no).map(u => u.container_no),
    attention: att, last_update: sum.last_update, last_check_at: s.last_check_at, last_check_ok: s.last_check_ok, completed_at: s.completed_at });

  /* ================= A · records from Booking and Dock Receipt ================= */
  let syncAt = 0, syncing = null;
  function sync(force) {
    if (syncing) return syncing;
    if (!force && Date.now() - syncAt < 60000) return Promise.resolve();
    syncAt = Date.now();
    syncing = syncRecords().catch(e => console.error('tracking sync:', e.message)).finally(() => { syncing = null; });
    return syncing;
  }
  const STOP_NOTE = 'Stopped: the booking was cancelled or declined';
  async function syncRecords() {
    /* every confirmed (or rolled) sea booking is tracked; cancelled / declined ones stop (and start again if confirmed again) */
    await pool.sys(`INSERT INTO mgl.track_shipment (mgl_ref, origin, created_by)
      SELECT b.mgl_ref, 'booking', 'system' FROM mgl.booking b WHERE b.status IN ('Confirmed', 'Rolled') AND b.mode = ANY($1::text[]) AND (b.etd IS NULL OR b.etd >= current_date - 60)
      ON CONFLICT (mgl_ref) DO NOTHING`, [SEA]);
    await pool.sys(`UPDATE mgl.track_shipment t SET status = 'stopped', note = $1, updated_at = now() FROM mgl.booking b
      WHERE b.mgl_ref = t.mgl_ref AND t.status = 'active' AND t.origin = 'booking' AND b.status IN ('Cancelled', 'Declined')`, [STOP_NOTE]);
    await pool.sys(`UPDATE mgl.track_shipment t SET status = 'active', note = NULL, next_check_at = NULL, updated_at = now() FROM mgl.booking b
      WHERE b.mgl_ref = t.mgl_ref AND t.status = 'stopped' AND t.note = $1 AND b.status IN ('Confirmed', 'Rolled')`, [STOP_NOTE]);
    /* port codes (UN/LOCODE) from the booking's port names — found again when the names change */
    const pr = (await pool.sys(`SELECT t.mgl_ref, coalesce(b.pol, j.origin, '') AS pol, coalesce(b.pod, j.destination, '') AS pod FROM mgl.track_shipment t JOIN mgl.job j ON j.mgl_ref = t.mgl_ref
      LEFT JOIN mgl.booking b ON b.mgl_ref = t.mgl_ref WHERE t.status = 'active' AND t.ports_from IS DISTINCT FROM coalesce(b.pol, j.origin, '') || ' → ' || coalesce(b.pod, j.destination, '') LIMIT 60`)).rows;
    for (const p of pr) {
      const [a, b] = await Promise.all([portCode(p.pol), portCode(p.pod)]);
      await pool.sys('UPDATE mgl.track_shipment SET pol_code = coalesce($2, pol_code), pod_code = coalesce($3, pod_code), ports_from = $4 WHERE mgl_ref = $1', [p.mgl_ref, a, b, p.pol + ' → ' + p.pod]);
    }
    /* the booking's ETD / ETA (planned) with its vessel — each new date is kept, so the ETA history shows every change */
    await pool.sys(`WITH s AS (
        SELECT t.mgl_ref, t.pol_code, t.pod_code, b.pol, b.pod, b.updated_at, coalesce(r.confirmed_etd, b.etd) AS etd,
          CASE WHEN b.payload->'form'->>'eta' ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN (b.payload->'form'->>'eta')::date END AS eta,
          nullif(trim(coalesce(r.vessel, b.payload->'form'->>'vessel')), '') AS vessel, nullif(trim(b.payload->'form'->>'voyage'), '') AS voyage
        FROM mgl.track_shipment t JOIN mgl.booking b ON b.mgl_ref = t.mgl_ref
        LEFT JOIN LATERAL (SELECT q.vessel, q.confirmed_etd FROM mgl.booking_request q WHERE q.booking_id = b.id AND q.status IN ('Confirmed', 'Rolled')
          ORDER BY (q.status = 'Confirmed') DESC, q.responded_at DESC NULLS LAST LIMIT 1) r ON true
        WHERE t.status = 'active'),
      w AS (SELECT mgl_ref, 'DEPARTED' AS ms, etd::timestamp AS at, pol_code AS loc, left(pol, 120) AS place, left(vessel, 80) AS vessel, left(voyage, 30) AS voyage, 'bk:etd:' || etd AS ext, updated_at FROM s WHERE etd IS NOT NULL
        UNION ALL SELECT mgl_ref, 'ARRIVED', eta::timestamp, pod_code, left(pod, 120), left(vessel, 80), left(voyage, 30), 'bk:eta:' || eta, updated_at FROM s WHERE eta IS NOT NULL),
      del AS (DELETE FROM mgl.track_event e USING s WHERE e.mgl_ref = s.mgl_ref AND e.source = 'booking' AND NOT EXISTS (SELECT 1 FROM w WHERE w.mgl_ref = e.mgl_ref AND w.ms = e.milestone))
      INSERT INTO mgl.track_event (mgl_ref, milestone, classifier, local_at, location, place, vessel, voyage, source, ext_id, reported_at)
      SELECT mgl_ref, ms, 'PLN', at, loc, place, vessel, voyage, 'booking', ext, updated_at FROM w
      ON CONFLICT (mgl_ref, ext_id) WHERE ext_id IS NOT NULL DO UPDATE SET location = EXCLUDED.location, place = EXCLUDED.place, vessel = EXCLUDED.vessel, voyage = EXCLUDED.voyage,
        reported_at = CASE WHEN EXISTS (SELECT 1 FROM mgl.track_event o WHERE o.mgl_ref = track_event.mgl_ref AND o.source = 'booking' AND o.milestone = track_event.milestone AND o.reported_at > track_event.reported_at)
          THEN greatest(track_event.reported_at, EXCLUDED.reported_at) ELSE track_event.reported_at END
      WHERE EXISTS (SELECT 1 FROM mgl.track_event o WHERE o.mgl_ref = track_event.mgl_ref AND o.source = 'booking' AND o.milestone = track_event.milestone AND o.reported_at > track_event.reported_at)
        OR (track_event.location, track_event.place, track_event.vessel, track_event.voyage) IS DISTINCT FROM (EXCLUDED.location, EXCLUDED.place, EXCLUDED.vessel, EXCLUDED.voyage)`);
    /* dock receipts: received at the warehouse, and delivered to the terminal (per container on container receipts) */
    await pool.sys(`WITH d AS (
        SELECT r.id, r.mgl_ref, r.kind, r.status, r.dr_no, left(r.terminal, 120) AS terminal, r.received_at, r.updated_at,
          coalesce(r.delivered_at, r.updated_at AT TIME ZONE '${TZ}') AS del_at
        FROM mgl.dock_receipt r JOIN mgl.track_shipment t ON t.mgl_ref = r.mgl_ref AND t.status = 'active'
        WHERE r.status IN ('Received at warehouse', 'Delivered to terminal') OR (r.status <> 'Cancelled' AND r.received_at IS NOT NULL)),
      c AS (SELECT d.id, upper(regexp_replace(i.container_no, '[^A-Za-z0-9]', '', 'g')) AS no FROM d JOIN mgl.dock_receipt_item i ON i.dr_id = d.id WHERE d.kind = 'container'),
      w AS (SELECT d.mgl_ref, c.no AS ctr, 'GATE_IN' AS ms, d.del_at AS at, d.terminal AS place, 'dr:' || d.id || ':' || coalesce(c.no, 'all') AS ext, d.dr_no, d.updated_at
          FROM d LEFT JOIN c ON c.id = d.id AND c.no ~ '^[A-Z]{4}[0-9]{6,7}$' WHERE d.status = 'Delivered to terminal'
        UNION ALL SELECT d.mgl_ref, NULL, 'WAREHOUSE', coalesce(d.received_at, d.updated_at AT TIME ZONE '${TZ}'), NULL, 'dr:' || d.id || ':wh', d.dr_no, d.updated_at FROM d
          WHERE d.received_at IS NOT NULL OR d.status = 'Received at warehouse'),
      del AS (DELETE FROM mgl.track_event e USING mgl.track_shipment t WHERE e.mgl_ref = t.mgl_ref AND t.status = 'active' AND e.source = 'dock_receipt'
        AND NOT EXISTS (SELECT 1 FROM w WHERE w.mgl_ref = e.mgl_ref AND w.ext = e.ext_id))
      INSERT INTO mgl.track_event (mgl_ref, container_no, milestone, classifier, local_at, place, source, ext_id, note, reported_at)
      SELECT mgl_ref, ctr, ms, 'ACT', at, place, 'dock_receipt', ext, 'Dock receipt ' || coalesce(dr_no, ''), updated_at FROM w
      ON CONFLICT (mgl_ref, ext_id) WHERE ext_id IS NOT NULL DO UPDATE SET local_at = EXCLUDED.local_at, place = EXCLUDED.place, note = EXCLUDED.note, reported_at = EXCLUDED.reported_at
      WHERE (track_event.local_at, track_event.place, track_event.note) IS DISTINCT FROM (EXCLUDED.local_at, EXCLUDED.place, EXCLUDED.note)`);
    /* nothing heard for 45 days after arrival: closed */
    await pool.sys(`UPDATE mgl.track_shipment t SET status = 'completed', completed_at = now(), note = coalesce(t.note, 'Closed automatically 45 days after arrival'), updated_at = now()
      WHERE t.status = 'active' AND EXISTS (SELECT 1 FROM mgl.track_event e WHERE e.mgl_ref = t.mgl_ref AND e.milestone = 'ARRIVED' AND e.classifier = 'ACT' AND e.local_at < now() - interval '45 days')
        AND NOT EXISTS (SELECT 1 FROM mgl.track_event e WHERE e.mgl_ref = t.mgl_ref AND e.reported_at > now() - interval '45 days')`);
  }
  /* "Port Everglades (USPEF)", "USPEF", "Jebel Ali, AE", "Savannah, GA" → UN/LOCODE (null when not sure) */
  async function portCode(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim(); if (!t) return null;
    const exists = async c => (await pool.sys('SELECT 1 FROM mgl.v_location WHERE unlocode = $1', [c]).catch(() => ({ rowCount: 0 }))).rowCount > 0;
    const inParens = (/\(([A-Z]{2}[A-Z0-9]{3})\)/.exec(t.toUpperCase()) || [])[1], whole = CODE_RE.test(t.toUpperCase()) ? t.toUpperCase() : null;
    for (const c of [inParens, whole]) if (c && await exists(c)) return c;
    const alias = (await pool.sys('SELECT unlocode FROM mgl.port_alias WHERE alias = ANY($1::text[]) LIMIT 1', [[t.toLowerCase(), t.replace(/\(.*?\)/g, '').trim().toLowerCase()]]).catch(() => ({ rows: [] }))).rows[0];
    if (alias) return alias.unlocode;
    const base = t.replace(/\(.*?\)/g, ' ').trim(), m = /^(.*?)(?:,\s*|\s)([A-Za-z]{2})\.?$/.exec(base);
    const name = (m ? m[1] : base.split(',')[0]).replace(/\b(port of|port)\b/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase(), tail = m ? m[2].toUpperCase() : null;
    if (name.length < 3) return null;
    const r = await pool.sys(`SELECT unlocode FROM mgl.v_location WHERE is_port AND (lower(name) = $1 OR lower(regexp_replace(name, '\\s*\\(.*\\)\\s*$', '')) = $1)
      AND ($2::text IS NULL OR country_code = $2 OR (country_code = 'US' AND subdivision = $2)) ORDER BY n_functions DESC, (country_code = 'US') DESC LIMIT 1`, [name, tail]).catch(() => ({ rows: [] }));
    return r.rows[0]?.unlocode || null;
  }

  /* ================= B · carrier track & trace (DCSA events) ================= */
  const tokens = new Map();
  async function carrierConf(ck) {
    const g = k => CFG.get(`carrier.${ck}.${k}`), url = await g('track_url'); if (!url) return null;
    return { ck, url, auth: (await g('track_auth')) || 'bearer', header: await g('track_header'), key: await g('track_key'), header2: await g('track_header2'), key2: await g('track_key2'),
      token_url: await g('track_token_url'), client_id: await g('track_client_id') };
  }
  const refused = m => Object.assign(new Error(m), { refused: true });
  async function authHeaders(c) {
    const h = {};
    if (c.auth === 'oauth') {
      if (!c.token_url || !c.client_id || !c.key) throw refused('The OAuth token address, client ID and secret are all needed');
      const sig = sha(c.token_url + '|' + c.client_id + '|' + c.key), t = tokens.get(c.ck);
      if (t && t.sig === sig && t.exp > Date.now()) h.Authorization = 'Bearer ' + t.token;
      else {
        const r = await fetch(c.token_url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.client_id, client_secret: c.key }).toString() });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.access_token) throw refused(`The carrier's sign-in refused the client ID / secret (HTTP ${r.status})`);
        tokens.set(c.ck, { token: String(j.access_token), sig, exp: Date.now() + Math.max(60, (+j.expires_in || 3600) - 60) * 1000 });
        h.Authorization = 'Bearer ' + j.access_token;
      }
    } else if (c.auth === 'header') { if (c.key) h[c.header || 'Consumer-Key'] = c.key; }
    else if (c.auth !== 'none' && c.key) h.Authorization = 'Bearer ' + c.key;
    if (c.auth !== 'none' && c.header2 && c.key2) h[c.header2] = c.key2;
    return h;
  }
  /* one search (booking no., MBL no. or container no.) — follows DCSA's Next-Page-Cursor for up to 10 pages */
  async function fetchEvents(c, params) {
    const headers = { Accept: 'application/json', ...(await authHeaders(c)) }, all = [];
    let next = null;
    for (let page = 0; page < 10; page++) {
      const u = next ? new URL(next) : new URL(c.url);
      if (!next) for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
      const r = await fetch(u, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
      if (r.status === 404) break;
      if (r.status === 401 || r.status === 403) { tokens.delete(c.ck); throw refused(`The carrier refused MGL's key (HTTP ${r.status})`); }
      if (r.status >= 300 && r.status < 400) throw new Error(`The track & trace address redirects elsewhere (HTTP ${r.status}) — save the final address`);
      if (!r.ok) throw new Error(`The carrier's server answered HTTP ${r.status}`);
      const body = await r.text(); if (body.length > 8e6) throw new Error('The carrier sent too much data');
      let j; try { j = JSON.parse(body || '[]'); } catch (e) { throw new Error('The carrier did not answer with JSON — check the address'); }
      const list = Array.isArray(j) ? j : Array.isArray(j?.events) ? j.events : Array.isArray(j?.data) ? j.data : [];
      all.push(...list.slice(0, 3000));
      const cur = r.headers.get('next-page-cursor'), link = r.headers.get('next-page');
      if (cur) { const n = new URL(c.url); for (const [k, v] of Object.entries(params)) n.searchParams.set(k, v); n.searchParams.set('cursor', cur); next = n.href; }
      else if (link && /^https:\/\//i.test(link) && new URL(link).origin === new URL(c.url).origin) next = link;
      else break;
      if (all.length >= 3000) break;
    }
    return all;
  }
  /* DCSA events → MGL milestones. The load / discharge ports decide what a move means: a laden gate-in before loading is the terminal
     gate-in; a laden gate-out after discharge at the port of discharge is the pick-up; an empty gate-in after that is the empty back at the line. */
  function classify(raw, s) {
    const ev = [];
    for (const e of raw.slice(0, 3000)) {
      if (!e || typeof e !== 'object') continue;
      let type = String(e.eventType || '').toUpperCase();
      if (!type) type = e.equipmentEventTypeCode ? 'EQUIPMENT' : e.transportEventTypeCode ? 'TRANSPORT' : '';
      if (type !== 'EQUIPMENT' && type !== 'TRANSPORT') continue;
      const code = String((type === 'EQUIPMENT' ? e.equipmentEventTypeCode : e.transportEventTypeCode) || '').toUpperCase().slice(0, 4);
      const t = parseDT(e.eventDateTime); if (!code || !t) continue;
      const tc = e.transportCall && typeof e.transportCall === 'object' ? e.transportCall : {}, el = e.eventLocation && typeof e.eventLocation === 'object' ? e.eventLocation : {};
      const loc = [el.UNLocationCode, tc.UNLocationCode, tc.location?.UNLocationCode, e.UNLocationCode].map(v => String(v || '').toUpperCase().trim()).find(v => CODE_RE.test(v)) || null;
      const cls = String(e.eventClassifierCode || 'ACT').toUpperCase();
      const created = parseDT(e.eventCreatedDateTime);
      const id = txt(e.eventID || e.eventId, 100);
      ev.push({ type, code, cls: ['ACT', 'EST', 'PLN'].includes(cls) ? cls : 'ACT', empty: String(e.emptyIndicatorCode || '').toUpperCase() === 'EMPTY',
        ctr: type === 'EQUIPMENT' ? normCtr(e.equipmentReference) : null, loc,
        place: txt(el.locationName || tc.location?.locationName || el.facilityCode || tc.facilityCode, 120),
        vessel: txt(tc.vessel?.vesselName || e.vessel?.vesselName || tc.vesselName, 80),
        voyage: txt(tc.exportVoyageNumber || tc.carrierExportVoyageNumber || tc.importVoyageNumber || tc.carrierImportVoyageNumber || tc.carrierVoyageNumber, 30),
        local: t.local, utc: t.utc, ts: t.utc ? +t.utc : Date.parse(t.local + 'Z'), rep: created?.utc || null,
        ext: id ? 'c:' + id : 'h:' + sha([type, code, cls, e.equipmentReference, loc, e.eventDateTime, e.emptyIndicatorCode].join('|')).slice(0, 24) });
    }
    ev.sort((a, b) => a.ts - b.ts);
    const real = ev.filter(x => x.cls === 'ACT'), est = ev.filter(x => x.cls !== 'ACT');
    const firstOf = (list, f) => list.find(f), lastOf = (list, f) => [...list].reverse().find(f);
    const inPol = (firstOf(real, x => x.code === 'LOAD' && !x.empty && x.loc) || firstOf(real, x => x.code === 'DEPA' && x.loc) || firstOf(est, x => (x.code === 'DEPA' || (x.code === 'LOAD' && !x.empty)) && x.loc))?.loc || null;
    const inPod = (lastOf(real, x => x.code === 'DISC' && !x.empty && x.loc) || lastOf(est, x => (x.code === 'ARRI' || x.code === 'DISC') && x.loc) || lastOf(real, x => x.code === 'ARRI' && x.loc))?.loc || null;
    let pol = s.pol_code, pod = s.pod_code;
    if (!pol || (inPol && !ev.some(x => (x.code === 'LOAD' || x.code === 'DEPA') && x.loc === pol))) pol = inPol || pol;
    if (!pod || (inPod && !ev.some(x => (x.code === 'DISC' || x.code === 'ARRI') && x.loc === pod))) pod = inPod || pod;
    const loadAt = {}, discAt = {};
    for (const x of real) if (x.ctr && !x.empty) {
      if (x.code === 'LOAD' && (!pol || x.loc === pol) && loadAt[x.ctr] == null) loadAt[x.ctr] = x.ts;
      if (x.code === 'DISC' && (!pod || x.loc === pod)) discAt[x.ctr] = x.ts;
    }
    const phase = x => {
      const d = x.ctr ? discAt[x.ctr] : null, l = x.ctr ? loadAt[x.ctr] : null;
      if (d != null && x.ts >= d) return 'import';
      if (l != null && x.ts > l) return x.loc && x.loc === pod && pod !== pol ? 'import' : 'transit';
      if (l != null) return 'export';
      return x.loc && pod && x.loc === pod && pod !== pol ? 'import' : 'export';
    };
    const out = [];
    for (const x of ev) {
      const L = x.place || x.loc || 'another port', ph = phase(x);
      let ms = null, label = null;
      if (x.type === 'TRANSPORT') {
        if (x.code === 'DEPA') { if (!pol || x.loc === pol || !x.loc) ms = 'DEPARTED'; else if (x.loc !== pod) { ms = 'TRANSSHIP'; label = `Departed ${L}`; } }
        else if (x.code === 'ARRI') { if (!pod || x.loc === pod || !x.loc) ms = 'ARRIVED'; else if (x.loc !== pol) { ms = 'TRANSSHIP'; label = `Arrived at ${L}`; } }
      } else switch (x.code) {
        case 'LOAD': if (x.empty) { ms = 'OTHER'; label = 'Empty loaded'; } else if (!pol || x.loc === pol || !x.loc) ms = 'LOADED'; else { ms = 'TRANSSHIP'; label = `Loaded at ${L}`; } break;
        case 'DISC': if (x.empty) { ms = 'OTHER'; label = 'Empty discharged'; } else if (!pod || x.loc === pod || !x.loc) ms = 'DISCHARGED'; else { ms = 'TRANSSHIP'; label = `Discharged at ${L}`; } break;
        case 'GTOT': if (x.empty) { if (ph === 'export') ms = 'EMPTY_OUT'; else { ms = 'OTHER'; label = `Empty gated out at ${L}`; } } else if (ph === 'import') ms = 'PICKED_UP'; else { ms = 'OTHER'; label = `Gated out (full) at ${L}`; } break;
        case 'GTIN': if (x.empty) { if (ph === 'import') ms = 'EMPTY_RETURNED'; else { ms = 'OTHER'; label = `Empty gated in at ${L}`; } } else if (ph === 'export' && (!pol || !x.loc || x.loc === pol)) ms = 'GATE_IN'; else { ms = 'OTHER'; label = `Gated in (full) at ${L}`; } break;
        case 'PICK': if (x.empty) { ms = 'OTHER'; label = ph === 'import' ? 'Empty collected from the consignee' : `Empty picked up at ${L}`; } else if (ph === 'import') ms = 'PICKED_UP'; else { ms = 'OTHER'; label = 'Picked up from the shipper'; } break;
        case 'DROP': if (x.empty) ms = ph === 'export' ? 'EMPTY_OUT' : 'EMPTY_RETURNED'; else if (ph === 'import') ms = 'DELIVERED'; else { ms = 'OTHER'; label = `Dropped off at ${L}`; } break;
        case 'STRP': if (ph === 'import') ms = 'DELIVERED'; else { ms = 'OTHER'; label = 'Unpacked'; } break;
        case 'STUF': ms = 'OTHER'; label = 'Packed (stuffed)'; break;
        case 'INSP': ms = 'OTHER'; label = 'Inspected'; break;
        case 'RSEA': ms = 'OTHER'; label = 'Resealed'; break;
        case 'RMVD': ms = 'OTHER'; label = 'Removed from the voyage'; break;
        default: ms = 'OTHER'; label = 'Carrier update ' + x.code;
      }
      if (!ms) continue;
      out.push({ container_no: x.type === 'TRANSPORT' ? null : x.ctr, milestone: ms, classifier: x.cls, local_at: x.local, utc_at: x.utc, location: x.loc, place: x.place,
        vessel: x.vessel, voyage: x.voyage, code: x.code, label, ext_id: x.ext, reported_at: x.rep || new Date() });
    }
    return { rows: out, pol, pod };
  }
  /* store what the carrier said (once per event), spot a roll, and mark dock receipts delivered when every container is in */
  async function storeCarrier(s, res) {
    return sysTx(async c => {
      const ref = s.mgl_ref;
      const prev = (await c.query(`SELECT vessel FROM mgl.track_event WHERE mgl_ref = $1 AND source = 'carrier' AND milestone = 'DEPARTED' AND classifier <> 'ACT' AND vessel IS NOT NULL ORDER BY reported_at DESC, id DESC LIMIT 1`, [ref])).rows[0]?.vessel;
      const gone = (await c.query(`SELECT 1 FROM mgl.track_event WHERE mgl_ref = $1 AND milestone IN ('DEPARTED', 'LOADED') AND classifier = 'ACT' LIMIT 1`, [ref])).rowCount > 0;
      const byExt = new Map(res.rows.map(r => [r.ext_id, r])), rows = [...byExt.values()];
      let added = 0;
      for (let k = 0; k < rows.length; k += 500) {
        const p = rows.slice(k, k + 500), col = f => p.map(f);
        const r = await c.query(`INSERT INTO mgl.track_event (mgl_ref, container_no, milestone, classifier, local_at, utc_at, location, place, vessel, voyage, code, label, source, ext_id, reported_at)
          SELECT $1, u.ctr, u.ms, u.cl, u.la, u.ua, u.loc, u.pl, u.ve, u.vo, u.co, u.lb, 'carrier', u.ext, u.rep
          FROM unnest($2::text[], $3::text[], $4::text[], $5::timestamp[], $6::timestamptz[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::timestamptz[])
            AS u(ctr, ms, cl, la, ua, loc, pl, ve, vo, co, lb, ext, rep)
          ON CONFLICT (mgl_ref, ext_id) WHERE ext_id IS NOT NULL DO UPDATE SET container_no = EXCLUDED.container_no, milestone = EXCLUDED.milestone, classifier = EXCLUDED.classifier,
            local_at = EXCLUDED.local_at, utc_at = EXCLUDED.utc_at, location = EXCLUDED.location, place = EXCLUDED.place, vessel = EXCLUDED.vessel, voyage = EXCLUDED.voyage, label = EXCLUDED.label
          WHERE (track_event.container_no, track_event.milestone, track_event.classifier, track_event.local_at, track_event.location, track_event.place, track_event.vessel, track_event.voyage, track_event.label)
            IS DISTINCT FROM (EXCLUDED.container_no, EXCLUDED.milestone, EXCLUDED.classifier, EXCLUDED.local_at, EXCLUDED.location, EXCLUDED.place, EXCLUDED.vessel, EXCLUDED.voyage, EXCLUDED.label)
          RETURNING (xmax = 0) AS ins`,
          [ref, col(r => r.container_no), col(r => r.milestone), col(r => r.classifier), col(r => r.local_at), col(r => r.utc_at), col(r => r.location), col(r => r.place), col(r => r.vessel),
            col(r => r.voyage), col(r => r.code), col(r => r.label), col(r => r.ext_id), col(r => r.reported_at)]);
        added += r.rows.filter(x => x.ins).length;
      }
      const ctrs = [...new Set(rows.map(r => r.container_no).filter(Boolean))];
      if (ctrs.length) await c.query(`INSERT INTO mgl.track_container (mgl_ref, container_no, source, created_by) SELECT $1, unnest($2::text[]), 'carrier', 'carrier' ON CONFLICT DO NOTHING`, [ref, ctrs]);
      if (res.pol || res.pod) await c.query('UPDATE mgl.track_shipment SET pol_code = coalesce(pol_code, $2), pod_code = coalesce(pod_code, $3) WHERE mgl_ref = $1', [ref, res.pol, res.pod]);
      /* rolled: the carrier's planned departure moved to another vessel before anything was loaded */
      const dep = rows.filter(r => r.milestone === 'DEPARTED' && r.classifier !== 'ACT' && r.vessel).sort((a, b) => new Date(a.reported_at) - new Date(b.reported_at) || (a.local_at < b.local_at ? -1 : 1)).pop();
      const nowActs = rows.some(r => (r.milestone === 'DEPARTED' || r.milestone === 'LOADED') && r.classifier === 'ACT');
      if (!gone && !nowActs && prev && dep && normV(prev) !== normV(dep.vessel)) {
        const ins = await c.query(`INSERT INTO mgl.track_event (mgl_ref, milestone, classifier, local_at, location, vessel, voyage, label, source, ext_id) VALUES ($1, 'ROLLED', 'ACT', $2, $3, $4, $5, $6, 'carrier', $7)
          ON CONFLICT (mgl_ref, ext_id) WHERE ext_id IS NOT NULL DO NOTHING RETURNING id`, [ref, nowNY(), dep.location, dep.vessel, dep.voyage, `Moved from ${prev} to ${dep.vessel}`, 'roll:' + sha(normV(prev) + '>' + normV(dep.vessel)).slice(0, 24)]);
        if (ins.rowCount) added++;
      }
      /* write-back: a container dock receipt becomes "Delivered to terminal" once the carrier reports every container on it gated in */
      const dr = (await c.query(`WITH g AS (SELECT container_no, max(local_at) AS at FROM mgl.track_event WHERE mgl_ref = $1 AND source = 'carrier' AND milestone = 'GATE_IN' AND classifier = 'ACT' AND container_no IS NOT NULL GROUP BY container_no),
          d AS (SELECT d.id, max(g.at) AS at, bool_and(g.at IS NOT NULL) AS all_in FROM mgl.dock_receipt d
            JOIN mgl.dock_receipt_item i ON i.dr_id = d.id AND coalesce(i.container_no, '') <> ''
            LEFT JOIN g ON g.container_no = upper(regexp_replace(i.container_no, '[^A-Za-z0-9]', '', 'g'))
            WHERE d.mgl_ref = $1 AND d.kind = 'container' AND d.status IN ('Issued', 'Received at warehouse') GROUP BY d.id)
        UPDATE mgl.dock_receipt r SET status = 'Delivered to terminal', delivered_at = d.at, version = r.version + 1, updated_by = 'Shipment Tracking', updated_at = now(),
          payload = r.payload || jsonb_build_object('status', 'Delivered to terminal', 'f', coalesce(r.payload->'f', '{}'::jsonb) || jsonb_build_object('deliv_date', to_char(d.at, 'YYYY-MM-DD'), 'deliv_time', to_char(d.at, 'HH24:MI')))
        FROM d WHERE r.id = d.id AND d.all_in RETURNING r.id, r.dr_no, to_char(d.at, 'YYYY-MM-DD HH24:MI') AS at`, [ref])).rows;
      for (const x of dr) {
        await c.query('INSERT INTO mgl.dock_receipt_event (dr_id, status, note, actor) VALUES ($1, $2, $3, $4)', [x.id, 'Delivered to terminal', `Gate-in reported by the carrier on ${x.at} (Shipment Tracking)`, 'Shipment Tracking']);
        await c.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, 'DR_DELIVERED_BY_TRACKING', JSON.stringify({ dr_no: x.dr_no, at: x.at }), 'Shipment Tracking']);
      }
      return { added, dr: dr.map(x => x.dr_no) };
    });
  }
  /* ask the carrier about one shipment */
  async function checkOne(ref) {
    const s = (await loadShips(sys, { refs: [ref] }))[0]; if (!s) return { ok: false, message: 'Not found' };
    const done = async (ok, msg, hours) => { await pool.sys('UPDATE mgl.track_shipment SET last_check_at = now(), last_check_ok = $2, last_check_msg = $3, next_check_at = now() + make_interval(hours => $4) WHERE mgl_ref = $1', [ref, ok, String(msg).slice(0, 300), hours]); return { ok: ok !== false, message: msg }; };
    const ck = s.carrier_id ? CFG.carrierKey(s.carrier_id) : null;
    if (!ck) return done(null, 'No carrier chosen yet — updates come from MGL records and staff', 12);
    const conf = await carrierConf(ck);
    if (!conf) return done(null, `No track & trace connection for ${s.carrier_name || ck} yet — updates come from MGL records and staff`, 12);
    const ctrs = ((await containersOf(sys, [ref])).get(ref) || []).map(c => c.container_no);
    const tries = [];
    if (s.booking_no) tries.push({ carrierBookingReference: s.booking_no });
    if (s.mbl_no) tries.push({ transportDocumentReference: s.mbl_no });
    if (!tries.length) for (const c of ctrs.slice(0, 6)) tries.push({ equipmentReference: c });
    if (!tries.length) return done(null, 'Add the carrier booking no., MBL no. or a container no. so the carrier can be asked', 12);
    let events = [];
    try {
      for (const p of tries) { const list = await fetchEvents(conf, p); events.push(...list); if (list.length && !p.equipmentReference) break; }
    } catch (e) {
      const m = e.refused ? e.message : e.name === 'TimeoutError' ? 'The carrier did not answer within 15 seconds' : e.cause ? `Could not reach the carrier (${e.cause.code || e.cause.message})` : e.message;
      CFG.status('track.' + ck, false, m); return done(false, m, 2);
    }
    CFG.status('track.' + ck, true, 'Events received');
    if (!events.length) return done(true, 'The carrier has no events for this shipment yet', 4);
    const out = await storeCarrier(s, classify(events, s));
    return done(true, `${events.length} carrier event${events.length > 1 ? 's' : ''} · ${out.added} new${out.dr.length ? ' · dock receipt ' + out.dr.join(', ') + ' marked delivered' : ''}`, 4);
  }
  /* due checks, one runner at a time across servers (advisory lock), within a time budget */
  async function runDue(budgetMs) {
    const until = Date.now() + budgetMs, c = await ALS.exit(() => pool.connect());
    let checked = 0;
    try {
      if (!(await c.query('SELECT pg_try_advisory_lock(7342016) AS ok')).rows[0].ok) return { checked: 0, busy: true };
      try {
        while (Date.now() < until - 2000) {
          const r = await c.query(`UPDATE mgl.track_shipment SET next_check_at = now() + interval '20 minutes' WHERE mgl_ref = (SELECT mgl_ref FROM mgl.track_shipment
            WHERE status = 'active' AND (next_check_at IS NULL OR next_check_at <= now()) ORDER BY next_check_at NULLS FIRST LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING mgl_ref`);
          if (!r.rowCount) break;
          await checkOne(r.rows[0].mgl_ref).catch(e => console.error('tracking check', r.rows[0].mgl_ref, e.message));
          checked++;
        }
      } finally { await c.query('SELECT pg_advisory_unlock(7342016)').catch(() => {}); }
    } finally { c.release(); }
    return { checked };
  }
  /* API & Integrations → Test (track & trace): reachable with this key? nothing is stored */
  async function test(carrierId) {
    const ck = CFG.carrierKey(carrierId), conf = await carrierConf(ck);
    if (!conf) return { ok: false, message: 'No track & trace address set' };
    try {
      const headers = { Accept: 'application/json', ...(await authHeaders(conf)) }, u = new URL(conf.url);
      u.searchParams.set('carrierBookingReference', 'MGLTEST0000'); u.searchParams.set('limit', '1');
      const r = await fetch(u, { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
      const out = r.status === 401 || r.status === 403 ? { ok: false, message: `Reached the server, but it refused the key (HTTP ${r.status})` }
        : r.status >= 300 && r.status < 400 ? { ok: false, message: `The address redirects elsewhere (HTTP ${r.status}) — save the final address` }
        : r.status >= 500 ? { ok: false, message: `The carrier's server answered with an error (HTTP ${r.status})` }
        : r.status === 404 ? { ok: true, message: 'Reached the server (HTTP 404) — key accepted; if real shipments find nothing, check the address is the events address' }
        : { ok: true, message: `Reached track & trace (HTTP ${r.status}) — key accepted` };
      CFG.status('track.' + ck, out.ok, out.message); return out;
    } catch (e) {
      const m = e.refused ? e.message : 'Could not reach the address: ' + (e.name === 'TimeoutError' ? 'no answer within 10 seconds' : e.cause?.code || e.cause?.message || e.message);
      CFG.status('track.' + ck, false, m); return { ok: false, message: m };
    }
  }
  async function trackCarriers() {
    const out = [];
    for (const id of await CFG.carrierIds()) if (await CFG.get(`carrier.${id}.track_url`)) out.push(id);
    return out;
  }

  /* ================= customer emails ================= */
  /* who gets them: set on the shipment, else the customer's defaults; off until someone turns them on */
  async function emailSettings(db, ships) {
    const ids = [...new Set(ships.map(s => s.client_id).filter(Boolean))];
    const [tc, crm] = ids.length ? await Promise.all([
      db.query('SELECT client_id, email_on, email_to, email_events, updated_by, updated_at FROM mgl.track_customer WHERE client_id = ANY($1::bigint[])', [ids]),
      db.query(`SELECT c.id, c.email, (SELECT ct.email FROM mgl.crm_org o JOIN mgl.crm_contact ct ON ct.org_id = o.id WHERE lower(o.name) = lower(c.company) AND ct.email LIKE '%@%' ORDER BY ct.is_primary DESC LIMIT 1) AS contact,
          (SELECT o.email FROM mgl.crm_org o WHERE lower(o.name) = lower(c.company) AND o.email LIKE '%@%' LIMIT 1) AS org FROM mgl.client c WHERE c.id = ANY($1::bigint[])`, [ids]).catch(() => ({ rows: [] }))])
      : [{ rows: [] }, { rows: [] }];
    const T = new Map(tc.rows.map(r => [String(r.client_id), r])), S = new Map(crm.rows.map(r => [String(r.id), [r.contact, r.org, r.email].find(e => EMAIL_RE.test(e || '')) || null]));
    const out = new Map();
    for (const s of ships) {
      const d = T.get(String(s.client_id)), suggested = S.get(String(s.client_id)) || null;
      out.set(s.mgl_ref, s.email_set ? { on: s.email_on, to: s.email_to || [], events: s.email_events || DEFAULT_EVENTS, from: 'shipment', suggested }
        : d ? { on: d.email_on, to: d.email_to || [], events: d.email_events || DEFAULT_EVENTS, from: 'customer', suggested, updated_by: d.updated_by }
        : { on: false, to: [], events: DEFAULT_EVENTS, from: 'none', suggested });
    }
    return out;
  }
  const quiet = () => { const h = +nowNY().slice(11, 13); return h >= 22 || h < 6; };
  function compose(s, sum, evs, kind, key) {
    const route = [sum.route.pol || sum.route.pol_code, ...sum.route.via, sum.route.pod || sum.route.pod_code].filter(Boolean).join(' → ');
    const lines = [], ctrs = sum.units.filter(u => u.container_no);
    let head, subj;
    if (kind === 'ETA') { const was = sum.eta_history.length > 1 ? sum.eta_history[sum.eta_history.length - 2].at : null; subj = 'New ETA ' + fmtDay(sum.eta?.at); head = `The estimated arrival has changed: now ${fmtDay(sum.eta?.at)}${was ? ` (it was ${fmtDay(was)})` : ''}.`; }
    else if (kind === 'ROLLED') { const e = evs.find(x => 'roll:' + x.id === key) || sum.rolls[sum.rolls.length - 1]; subj = 'Moved to another vessel'; head = `Your cargo was moved to another vessel${e?.label ? ' — ' + e.label : ''}. We will confirm the new departure.`; }
    else {
      const e = evs.filter(x => x.milestone === kind && x.classifier === 'ACT').sort((a, b) => (a.at < b.at ? -1 : 1)).pop(), st = sum.steps.find(x => x.k === kind);
      subj = labelFor(kind, s.mode); head = `${e?.label || labelFor(kind, s.mode)}${e ? ' — ' + fmtDT(e.at) : ''}${e && (e.place || e.location) ? ' at ' + [e.place, e.location && e.place !== e.location ? `(${e.location})` : ''].filter(Boolean).join(' ') : ''}`;
      if (st && ctrs.length > 1 && !VESSEL.has(kind)) { const d = sum.units.filter(u => u.container_no && u.steps.find(x => x.k === kind)?.done).map(u => u.container_no); lines.push(`Containers: ${d.slice(0, 20).join(', ')}${d.length > 20 ? ' …' : ''} (${d.length} of ${ctrs.length})`); }
    }
    if (ctrs.length === 1) lines.push('Container: ' + ctrs[0].container_no);
    const subject = `${s.mgl_ref} · ${subj}${s.booking_no ? ' · Booking ' + s.booking_no : ''}`.slice(0, 200);
    const text = ['Hello,', '', `Shipment update for ${s.mgl_ref}${s.hbl_no ? ` (B/L ${s.hbl_no})` : ''}${s.booking_no ? ` · carrier booking ${s.booking_no}` : ''}:`, '', '  ' + head, ...lines.map(l => '  ' + l),
      ...(sum.vessel ? [`  Vessel: ${sum.vessel}${sum.voyage ? ' / voyage ' + sum.voyage : ''}`] : []), '',
      ...(route ? ['Route: ' + route] : []), ...(sum.etd ? [`${sum.etd.kind === 'ACT' ? 'Departed' : 'ETD'}: ${fmtDay(sum.etd.at)}`] : []), ...(sum.eta ? [`${sum.eta.kind === 'ACT' ? 'Arrived' : 'ETA'}: ${fmtDay(sum.eta.at)}`] : []), '',
      'This is an automatic update from Miami Global Lines. Reply to this email with any questions.', '', 'Miami Global Lines'].join('\n');
    return { subject, text };
  }
  /* queue: one email per update; recent events only (a first carrier answer full of history does not send a pile of emails) */
  async function queueEmails() {
    const refs = (await pool.sys(`SELECT DISTINCT e.mgl_ref FROM mgl.track_event e JOIN mgl.track_shipment t ON t.mgl_ref = e.mgl_ref
      WHERE e.reported_at > now() - interval '72 hours' AND (t.status = 'active' OR t.completed_at > now() - interval '3 days') LIMIT 500`)).rows.map(r => r.mgl_ref);
    if (!refs.length) return 0;
    const ships = await loadShips(sys, { refs }), items = await build(sys, ships), set = await emailSettings(sys, ships);
    const lastEta = new Map((await pool.sys(`SELECT DISTINCT ON (mgl_ref) mgl_ref, key FROM mgl.track_email WHERE mgl_ref = ANY($1::text[]) AND kind = 'ETA' AND status = 'sent' ORDER BY mgl_ref, sent_at DESC`, [refs])).rows.map(r => [r.mgl_ref, r.key.slice(4)]));
    const cutoff = nowNY(-72 * 36e5), fresh = e => new Date(e.reported_at) > Date.now() - 72 * 36e5, recent = e => fresh(e) && e.at >= cutoff;
    const rows = [];
    for (const { s, evs, sum } of items) {
      const st = set.get(s.mgl_ref); if (!st?.on || !st.to.length) continue;
      const want = new Set(st.events), steps = new Set([...stepsFor(s.mode), 'TRANSSHIP']);
      for (const k of want) {
        if (!steps.has(k)) continue;
        const acts = evs.filter(e => e.milestone === k && e.classifier === 'ACT'); if (!acts.length) continue;
        if (!acts.some(recent) || acts.some(e => e.at < cutoff)) continue;                  // already happened before: no news
        rows.push([s.mgl_ref, 'm:' + k, k, st.to, VESSEL.has(k) ? 30 : 120]);
      }
      if (want.has('ETA') && sum.eta && sum.eta.kind !== 'ACT') {
        const base = lastEta.get(s.mgl_ref) || sum.eta_first, latest = evs.filter(e => e.milestone === 'ARRIVED' && e.classifier !== 'ACT').sort((a, b) => new Date(a.reported_at) - new Date(b.reported_at)).pop();
        if (base && latest && fresh(latest) && Math.abs(days(base, sum.eta.at)) >= 1) rows.push([s.mgl_ref, 'eta:' + sum.eta.at.slice(0, 10), 'ETA', st.to, 30]);
      }
      if (want.has('ROLLED')) for (const e of sum.rolls) if (fresh(e)) rows.push([s.mgl_ref, 'roll:' + e.id, 'ROLLED', st.to, 30]);
    }
    let n = 0;
    for (const [ref, key, kind, to, mins] of rows) n += (await pool.sys(`INSERT INTO mgl.track_email (mgl_ref, key, kind, to_list, send_after) VALUES ($1,$2,$3,$4, now() + make_interval(mins => $5)) ON CONFLICT (mgl_ref, key) DO NOTHING`, [ref, key, kind, to.slice(0, 10), mins])).rowCount;
    return n;
  }
  /* send what is due — checked again at send time (the update may have been deleted, the ETA moved again, emails turned off) */
  async function sendDue(max = 40) {
    if (quiet()) return { sent: 0, quiet: true };
    const due = (await pool.sys(`UPDATE mgl.track_email SET send_after = now() + interval '15 minutes' WHERE id IN (SELECT id FROM mgl.track_email WHERE status = 'pending' AND send_after <= now()
      ORDER BY send_after LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING id, mgl_ref, key, kind`, [max])).rows;
    if (!due.length) return { sent: 0 };
    const refs = [...new Set(due.map(d => d.mgl_ref))], ships = await loadShips(sys, { refs }), items = new Map((await build(sys, ships)).map(x => [x.s.mgl_ref, x])), set = await emailSettings(sys, ships);
    const ready = await EMAIL.configured(), from = ready ? await EMAIL.from() : null;
    const mark = (id, status, info, subject, to) => pool.sys(`UPDATE mgl.track_email SET status = $2, info = $3, subject = coalesce($4, subject), to_list = coalesce($5, to_list), sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1`, [id, status, String(info || '').slice(0, 300) || null, subject || null, to || null]);
    let sent = 0;
    for (const d of due) {
      const it = items.get(d.mgl_ref), st = set.get(d.mgl_ref);
      if (!it || !st) { await mark(d.id, 'cancelled', 'Shipment no longer tracked'); continue; }
      const { s, evs, sum } = it;
      const why = s.status === 'stopped' ? 'Tracking stopped' : !st.on ? 'Customer emails were turned off' : !st.to.length ? 'No customer email address' : !st.events.includes(d.kind) ? 'This update is no longer chosen'
        : d.kind === 'ETA' ? (!sum.eta || sum.eta.kind === 'ACT' || sum.eta.at.slice(0, 10) !== d.key.slice(4) ? 'The ETA changed again' : null)
        : d.kind === 'ROLLED' ? (!sum.rolls.some(e => 'roll:' + e.id === d.key) ? 'The update was removed' : null)
        : !evs.some(e => e.milestone === d.kind && e.classifier === 'ACT') ? 'The update was removed' : null;
      if (why) { await mark(d.id, 'cancelled', why); continue; }
      const m = compose(s, sum, evs, d.kind, d.key), to = st.to.filter(e => EMAIL_RE.test(e)).slice(0, 10);
      if (!ready) { await mark(d.id, 'not_sent', 'Email is not set up yet (API & Integrations → Email)', m.subject, to); continue; }
      try {
        const replyTo = [s.bk_created_by, s.sales_person, s.created_by].find(e => EMAIL_RE.test(e || ''));
        const info = await EMAIL.send({ from, to: to.join(', '), replyTo, subject: m.subject, text: m.text });
        await mark(d.id, 'sent', info?.messageId ? 'Message ' + String(info.messageId).slice(0, 120) : 'Sent', m.subject, to); sent++;
        await auditSys(d.mgl_ref, 'TRACK_EMAIL_SENT', { kind: d.kind, to, subject: m.subject }, 'Shipment Tracking');
      } catch (e) { await mark(d.id, 'failed', e.message, m.subject, to); }
    }
    return { sent };
  }

  /* one background round: records, due carrier checks, emails */
  let round = null;
  function refresh(budgetMs) {
    if (round) return round;
    round = (async () => {
      await sync(true);
      const r = await runDue(budgetMs).catch(e => { console.error('tracking checks:', e.message); return { checked: 0 }; });
      const queued = await queueEmails().catch(e => { console.error('tracking emails:', e.message); return 0; });
      const m = await sendDue().catch(e => { console.error('tracking send:', e.message); return { sent: 0 }; });
      return { checked: r.checked, busy: !!r.busy, queued, sent: m.sent, quiet: !!m.quiet };
    })().finally(() => { round = null; });
    return round;
  }

  /* ================= routes ================= */
  const okRef = ref => { if (!REF_RE.test(ref || '')) throw bad('Invalid MGL Ref'); return ref; };
  const one = async ref => (await loadShips(pool, { refs: [okRef(ref)] }))[0] || null;
  const notTracked = async (res, ref) => {
    const j = (await pool.query('SELECT mode FROM mgl.job WHERE mgl_ref = $1', [ref])).rows[0];
    return res.status(404).json({ error: j ? 'This job is not tracked yet' : 'Job not found in your scope', can_track: !!j && (!j.mode || SEA.includes(j.mode)) });
  };
  const audit = (ref, action, detail, user) => pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, action, JSON.stringify(detail || {}), user]);

  /* the scheduled call (Vercel cron, daily on Hobby): Authorization: Bearer CRON_SECRET when that is set; answers with counts only */
  app.get('/api/tracking/cron', wrap(async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret) { const got = String(req.get('authorization') || ''), want = 'Bearer ' + secret; if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return res.status(401).json({ error: 'Not allowed' }); }
    else if (!(await hit(pool, 'track-cron', 3, 1800))) return res.status(429).json({ error: 'Already ran recently' });
    res.json({ ok: true, ...(await refresh(45000)) });
  }));
  /* the page asks for a round while it is open (every 15 min) */
  app.post('/api/tracking/refresh', wrap(async (req, res) => {
    if (!(await hit(pool, 'track-refresh:' + req.auth.id, 20, 900))) return res.json({ ok: true, skipped: true });
    res.json({ ok: true, ...(await refresh(20000)) });
  }));

  app.get('/api/tracking', wrap(async (req, res) => {
    await sync();
    const view = ['active', 'completed', 'stopped', 'all'].includes(req.query.status) ? req.query.status : 'active';
    const ships = await loadShips(pool, { status: view }), es = await emailSettings(pool, ships);
    const items = (await build(pool, ships)).map(it => ({ ...brief(it), email_on: !!es.get(it.s.mgl_ref)?.on }));
    const counts = Object.fromEntries((await pool.query("SELECT status, count(*)::int AS n FROM mgl.track_shipment WHERE status <> 'completed' OR completed_at > now() - interval '400 days' GROUP BY status")).rows.map(r => [r.status, r.n]));
    res.json({ items, counts, view, today: nowNY().slice(0, 10), now: nowNY(), email_ready: await EMAIL.configured(), track_carriers: await trackCarriers(), me: req.user, boss: BOSS.includes(req.auth.role) });
  }));

  /* each customer's default tracking emails */
  app.get('/api/tracking/customers', wrap(async (req, res) => {
    const q = String(req.query.q || '').replace(/[%_\\]/g, '').trim().slice(0, 60);
    const r = await pool.query(`SELECT c.id, c.company, tc.email_on, tc.email_to, tc.email_events, tc.updated_by, tc.updated_at,
        (SELECT count(*)::int FROM mgl.track_shipment t JOIN mgl.job j2 ON j2.mgl_ref = t.mgl_ref WHERE j2.client_id = c.id AND t.status = 'active') AS active
      FROM mgl.client c LEFT JOIN mgl.track_customer tc ON tc.client_id = c.id
      WHERE EXISTS (SELECT 1 FROM mgl.job j WHERE j.client_id = c.id) AND ($1 = '' OR c.company ILIKE '%' || $1 || '%')
      ORDER BY (tc.client_id IS NOT NULL) DESC, c.company LIMIT 300`, [q]);
    const sug = await emailSettings(pool, r.rows.map(x => ({ mgl_ref: String(x.id), client_id: x.id })));
    res.json({ items: r.rows.map(x => ({ ...x, suggested: sug.get(String(x.id))?.suggested || null })), events: EMAIL_EVENTS, defaults: DEFAULT_EVENTS });
  }));
  const cleanEmails = (list, max = 10) => {
    const out = [...new Set((Array.isArray(list) ? list : String(list || '').split(/[,;\s]+/)).map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
    if (out.length > max) throw bad(`At most ${max} email addresses`);
    const wrong = out.find(e => !EMAIL_RE.test(e) || e.length > 120); if (wrong) throw bad(`Check the email address ${wrong.slice(0, 60)}`);
    return out;
  };
  const cleanEvents = list => { const out = [...new Set((Array.isArray(list) ? list : []).map(String))].filter(k => EMAIL_EVENTS.includes(k)); return out; };
  app.put('/api/tracking/customers/:id', wrap(async (req, res) => {
    const id = +req.params.id; if (!Number.isInteger(id)) throw bad('Bad customer id');
    if (!BOSS.includes(req.auth.role) && !(await pool.query('SELECT 1 FROM mgl.job WHERE client_id = $1 LIMIT 1', [id])).rowCount) return res.status(404).json({ error: 'Customer not found in your scope' });
    const b = req.body || {}, to = cleanEmails(b.email_to), ev = cleanEvents(b.email_events), on = !!b.email_on;
    if (on && !to.length) throw bad('Add at least one email address, or turn the emails off');
    const c = (await pool.query('SELECT company FROM mgl.client WHERE id = $1', [id])).rows[0]; if (!c) return res.status(404).json({ error: 'Customer not found' });
    await pool.query(`INSERT INTO mgl.track_customer (client_id, email_on, email_to, email_events, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5, now())
      ON CONFLICT (client_id) DO UPDATE SET email_on = EXCLUDED.email_on, email_to = EXCLUDED.email_to, email_events = EXCLUDED.email_events, updated_by = EXCLUDED.updated_by, updated_at = now()`, [id, on, to, ev, req.user]);
    await audit(null, 'TRACK_CUSTOMER_EMAILS', { company: c.company, on, to, events: ev }, req.user);
    res.json({ ok: true });
  }));

  /* start tracking a job by hand (no confirmed booking in the system, an import, a co-loader's container …) */
  app.post('/api/tracking', wrap(async (req, res) => {
    const b = req.body || {}, ref = okRef(String(b.mgl_ref || '').trim().toUpperCase());
    const j = (await pool.query('SELECT mode FROM mgl.job WHERE mgl_ref = $1', [ref])).rows[0];
    if (!j) return res.status(404).json({ error: 'No job with this MGL Ref in your scope' });
    if (j.mode && !SEA.includes(j.mode)) throw bad('Tracking is for sea shipments (FCL, LCL, OOG, break-bulk, RoRo)');
    const cur = (await pool.query('SELECT status FROM mgl.track_shipment WHERE mgl_ref = $1', [ref])).rows[0];
    if (cur && cur.status === 'active') return res.status(409).json({ error: 'This job is already tracked', ref });
    const f = cleanShip(b);
    await tx(async c => {
      if (cur) await c.query("UPDATE mgl.track_shipment SET status = 'active', completed_at = NULL, next_check_at = NULL, note = NULL, updated_at = now() WHERE mgl_ref = $1", [ref]);
      else await c.query('INSERT INTO mgl.track_shipment (mgl_ref, origin, created_by) VALUES ($1, $2, $3)', [ref, 'manual', req.user]);
      const cols = Object.keys(f); if (cols.length) await c.query(`UPDATE mgl.track_shipment SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE mgl_ref = $1`, [ref, ...cols.map(k => f[k])]);
      for (const no of ctrList(b.containers)) await c.query(`INSERT INTO mgl.track_container (mgl_ref, container_no, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [ref, no, req.user]);
      await c.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, 'TRACK_STARTED', JSON.stringify({ ...f, containers: ctrList(b.containers) }), req.user]);
    });
    syncAt = 0;
    res.status(201).json({ ok: true, ref });
  }));
  const ctrList = list => { const out = [...new Set((Array.isArray(list) ? list : String(list || '').split(/[,;\s]+/)).map(normCtr).filter(Boolean))]; if (out.length > 60) throw bad('At most 60 containers'); return out; };
  /* shipment settings people may type: carrier, booking no., MBL no., port codes, notes */
  function cleanShip(b) {
    const f = {}, idOk = v => /^[A-Za-z0-9 ._\/-]{1,40}$/.test(v);
    if ('carrier_id' in b) { const v = String(b.carrier_id || '').trim().toLowerCase(); if (v && !/^[a-z0-9_-]{1,40}$/.test(v)) throw bad('Choose the carrier'); f.carrier_id = v || null; }
    if ('carrier_name' in b) f.carrier_name = txt(b.carrier_name, 80);
    for (const k of ['booking_no', 'mbl_no']) if (k in b) { const v = String(b[k] || '').trim(); if (v && !idOk(v)) throw bad(k === 'booking_no' ? 'Check the carrier booking no.' : 'Check the MBL no.'); f[k] = v ? v.toUpperCase() : null; }
    for (const k of ['pol_code', 'pod_code']) if (k in b) { const v = String(b[k] || '').trim().toUpperCase(); if (v && !CODE_RE.test(v)) throw bad('Port codes are UN/LOCODEs, e.g. USMIA'); f[k] = v || null; }
    if ('note' in b) f.note = txt(b.note, 300);
    return f;
  }

  app.get('/api/tracking/:ref', wrap(async (req, res) => {
    const ref = okRef(req.params.ref); await sync();
    const s = await one(ref); if (!s) return notTracked(res, ref);
    const [it] = await build(pool, [s]);
    if (req.query.brief) return res.json(brief(it));
    const [set, emails, links, ck] = await Promise.all([
      emailSettings(pool, [s]).then(m => m.get(ref)),
      pool.query('SELECT id, key, kind, subject, to_list, status, info, send_after, sent_at, created_at FROM mgl.track_email WHERE mgl_ref = $1 ORDER BY created_at DESC LIMIT 60', [ref]).then(r => r.rows),
      Promise.all([
        pool.query('SELECT quote_no, status FROM mgl.quotation WHERE mgl_ref = $1 AND is_current', [ref]).then(r => r.rows[0] || null).catch(() => null),
        pool.query('SELECT status FROM mgl.booking WHERE mgl_ref = $1', [ref]).then(r => r.rows[0] || null),
        pool.query('SELECT id, dr_no, kind, status, to_char(port_cutoff, \'YYYY-MM-DD"T"HH24:MI\') AS port_cutoff FROM mgl.dock_receipt WHERE mgl_ref = $1 ORDER BY created_at', [ref]).then(r => r.rows),
        pool.query('SELECT id, hbl_no, mbl_no, status FROM mgl.bl_file WHERE mgl_ref = $1 ORDER BY created_at', [ref]).then(r => r.rows),
        pool.query('SELECT id, inv_no, status FROM mgl.invoice WHERE mgl_ref = $1 ORDER BY created_at', [ref]).then(r => r.rows).catch(() => [])]),
      s.carrier_id ? carrierConf(CFG.carrierKey(s.carrier_id)).then(c => !!c) : false]);
    const boss = BOSS.includes(req.auth.role), win = new Map();
    for (const e of it.evs) if (e.classifier === 'ACT' && e.milestone !== 'OTHER') { const k = (e.container_no || '*') + '|' + e.milestone, w = win.get(k); if (!w || PRIO[e.source] > PRIO[w.source]) win.set(k, e); }
    const events = [...it.evs].reverse().map(e => ({ id: e.id, container_no: e.container_no, milestone: e.milestone, label: e.label || labelFor(e.milestone, s.mode), classifier: e.classifier, at: e.at,
      location: e.location, place: e.place, vessel: e.vessel, voyage: e.voyage, code: e.code, source: e.source, source_label: SOURCE[e.source], note: e.note, reported_at: e.reported_at, created_by: e.source === 'manual' ? e.created_by : null,
      dup: e.classifier === 'ACT' && e.milestone !== 'OTHER' && win.get((e.container_no || '*') + '|' + e.milestone) !== e,
      can_delete: e.source === 'manual' && (e.created_by === req.user || boss) }));
    const sum = { ...it.sum }; delete sum._at; delete sum._reach; delete sum._idx;
    res.json({ ship: { ...brief(it), note: s.note, created_by: s.created_by, created_at: s.created_at, shipper: s.shipper, consignee: s.consignee, place_of_receipt: s.place_of_receipt, place_of_delivery: s.place_of_delivery,
        t_carrier_id: s.t_carrier_id, t_carrier_name: s.t_carrier_name, t_booking_no: s.t_booking_no, t_mbl_no: s.t_mbl_no, last_check_msg: s.last_check_msg, next_check_at: s.next_check_at,
        email_set: s.email_set, email_on: s.email_on, email_to: s.email_to, email_events: s.email_events, client_id: s.client_id },
      summary: sum, events, attention: it.att, email: set, emails,
      links: { quotation: links[0], booking: links[1], drs: links[2], bls: links[3], invoices: links[4] },
      carrier_api: ck, track_carriers: await trackCarriers(), email_ready: await EMAIL.configured(), email_events: EMAIL_EVENTS, milestones: MILESTONES.map(k => ({ k, label: labelFor(k, s.mode) })),
      me: req.user, boss, now: nowNY() });
  }));

  /* what the customer would receive (preview) */
  app.get('/api/tracking/:ref/email-preview', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), s = await one(ref); if (!s) return notTracked(res, ref);
    const [it] = await build(pool, [s]);
    const kind = EMAIL_EVENTS.includes(req.query.kind) ? req.query.kind : (it.sum.stage?.k || 'DEPARTED');
    res.json({ kind, ...compose(s, it.sum, it.evs, kind, ''), to: (await emailSettings(pool, [s])).get(ref)?.to || [] });
  }));

  /* settings: carrier / booking / MBL / ports typed here, customer emails for this shipment, stop / complete / restart */
  app.put('/api/tracking/:ref', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), s = await one(ref); if (!s) return notTracked(res, ref);
    const b = req.body || {}, f = cleanShip(b);
    if ('email_set' in b) {
      f.email_set = !!b.email_set;
      if (f.email_set) { f.email_on = !!b.email_on; f.email_to = cleanEmails(b.email_to); f.email_events = cleanEvents(b.email_events); if (f.email_on && !f.email_to.length) throw bad('Add at least one email address, or turn the emails off'); }
    }
    if ('status' in b) {
      if (!['active', 'stopped', 'completed'].includes(b.status)) throw bad('Unknown status');
      f.status = b.status; f.completed_at = b.status === 'completed' ? new Date() : null;
      if (b.status === 'active') f.next_check_at = null;
    }
    if (['carrier_id', 'booking_no', 'mbl_no'].some(k => k in f)) f.next_check_at = null;   // check the carrier again soon
    const cols = Object.keys(f); if (!cols.length && !b.save_default) throw bad('Nothing to save');
    await tx(async c => {
      if (cols.length) await c.query(`UPDATE mgl.track_shipment SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE mgl_ref = $1`, [ref, ...cols.map(k => f[k])]);
      if ('pol_code' in f || 'pod_code' in f)   // typed codes stay until the booking's port names change
        await c.query(`UPDATE mgl.track_shipment t SET ports_from = coalesce(b.pol, j.origin, '') || ' → ' || coalesce(b.pod, j.destination, '') FROM mgl.job j LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref WHERE j.mgl_ref = t.mgl_ref AND t.mgl_ref = $1`, [ref]);
      if (b.save_default && s.client_id && f.email_set) await c.query(`INSERT INTO mgl.track_customer (client_id, email_on, email_to, email_events, updated_by) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (client_id) DO UPDATE SET email_on = EXCLUDED.email_on, email_to = EXCLUDED.email_to, email_events = EXCLUDED.email_events, updated_by = EXCLUDED.updated_by, updated_at = now()`, [s.client_id, f.email_on, f.email_to, f.email_events, req.user]);
      if (f.status === 'stopped') await c.query("UPDATE mgl.track_email SET status = 'cancelled', info = 'Tracking stopped' WHERE mgl_ref = $1 AND status = 'pending'", [ref]);
      await c.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, 'TRACK_SETTINGS', JSON.stringify({ ...f, save_default: !!b.save_default }), req.user]);
    });
    res.json({ ok: true });
  }));

  /* ask the carrier now */
  app.post('/api/tracking/:ref/check', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), s = await one(ref); if (!s) return notTracked(res, ref);
    if (!(await hit(pool, 'track-check:' + req.auth.id, 30, 900))) return res.status(429).json({ error: 'Too many checks — please wait a few minutes' });
    res.json(await checkOne(ref));
  }));

  /* updates typed by staff */
  app.post('/api/tracking/:ref/events', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), s = await one(ref); if (!s) return notTracked(res, ref);
    const b = req.body || {}, ms = String(b.milestone || '').toUpperCase();
    if (!MILESTONES.includes(ms)) throw bad('Choose what happened');
    const cls = b.classifier === 'EST' ? 'EST' : 'ACT';
    const day = ISO.test(b.date || '') && !isNaN(Date.parse(b.date + 'T00:00Z')) ? b.date : null; if (!day) throw bad('Enter the date');
    const tm = /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '') ? b.time : '00:00';
    if (cls === 'ACT' && day > nowNY(864e5).slice(0, 10)) throw bad('An actual date cannot be in the future — choose "Estimated" for a plan');
    if (day < '2000-01-01' || day > '2100-01-01') throw bad('Check the date');
    const loc = String(b.location || '').trim().toUpperCase(); if (loc && !CODE_RE.test(loc)) throw bad('The place code is a UN/LOCODE, e.g. USMIA — or leave it empty');
    const label = ms === 'OTHER' ? txt(b.label, 100) : ms === 'ROLLED' ? (txt(b.label, 100) || (txt(b.vessel, 80) ? `Moved to ${txt(b.vessel, 80)}` : null)) : null;
    if (ms === 'OTHER' && !label) throw bad('Say what happened');
    const ctrs = VESSEL.has(ms) || ms === 'ROLLED' ? [] : ctrList(b.containers);
    for (const no of ctrs) if (!checkDigitOk(no) && !b.force) return res.status(400).json({ error: `Container ${no}: the check digit does not match — check the number`, check_digit: no });
    const rows = await tx(async c => {
      const ids = [];
      for (const no of ctrs.length ? ctrs : [null]) {
        if (no) await c.query('INSERT INTO mgl.track_container (mgl_ref, container_no, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [ref, no, req.user]);
        ids.push((await c.query(`INSERT INTO mgl.track_event (mgl_ref, container_no, milestone, classifier, local_at, location, place, vessel, voyage, label, source, note, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'manual',$11,$12) RETURNING id`, [ref, no, ms, cls, day + 'T' + tm, loc || null, txt(b.place, 120), txt(b.vessel, 80), txt(b.voyage, 30), label, txt(b.note, 300), req.user])).rows[0].id);
      }
      await c.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) VALUES ($1,$2,$3,$4)', [ref, 'TRACK_UPDATE_ADDED', JSON.stringify({ milestone: ms, classifier: cls, at: day + ' ' + tm, containers: ctrs, place: txt(b.place, 120) }), req.user]);
      return ids;
    });
    res.status(201).json({ ok: true, ids: rows });
  }));
  app.delete('/api/tracking/:ref/events/:id', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), id = +req.params.id; if (!Number.isInteger(id)) throw bad('Bad id');
    const e = (await pool.query('SELECT id, milestone, source, created_by, to_char(local_at, \'YYYY-MM-DD HH24:MI\') AS at, container_no FROM mgl.track_event WHERE id = $1 AND mgl_ref = $2', [id, ref])).rows[0];
    if (!e) return res.status(404).json({ error: 'Not found' });
    if (e.source !== 'manual') return res.status(403).json({ error: 'Only updates typed by staff can be deleted — the others come from the carrier, Booking or Dock Receipt' });
    if (e.created_by !== req.user && !BOSS.includes(req.auth.role)) return res.status(403).json({ error: 'Only the person who added it, a Team Director or Management can delete it' });
    await pool.query('DELETE FROM mgl.track_event WHERE id = $1', [id]);
    await audit(ref, 'TRACK_UPDATE_DELETED', e, req.user);
    res.json({ ok: true });
  }));

  /* containers typed here (those on dock receipts and B/Ls come from there) */
  app.post('/api/tracking/:ref/containers', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), s = await one(ref); if (!s) return notTracked(res, ref);
    const b = req.body || {}, no = normCtr(b.container_no); if (!no) throw bad('A container number is 4 letters and 7 digits, e.g. MSCU1234566');
    if (!checkDigitOk(no) && !b.force) return res.status(400).json({ error: `The check digit of ${no} does not match — check the number`, check_digit: no });
    await pool.query(`INSERT INTO mgl.track_container (mgl_ref, container_no, size_type, seal_no, created_by) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (mgl_ref, container_no) DO UPDATE SET size_type = coalesce(EXCLUDED.size_type, track_container.size_type), seal_no = coalesce(EXCLUDED.seal_no, track_container.seal_no)`,
      [ref, no, txt(b.size_type, 12), txt(b.seal_no, 30), req.user]);
    await audit(ref, 'TRACK_CONTAINER_ADDED', { container_no: no }, req.user);
    await pool.query('UPDATE mgl.track_shipment SET next_check_at = NULL WHERE mgl_ref = $1 AND next_check_at > now()', [ref]);
    res.status(201).json({ ok: true, container_no: no });
  }));
  app.delete('/api/tracking/:ref/containers/:no', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), no = normCtr(req.params.no); if (!no) throw bad('Bad container number');
    const r = await pool.query("DELETE FROM mgl.track_container WHERE mgl_ref = $1 AND container_no = $2 AND source = 'manual' RETURNING container_no", [ref, no]);
    if (!r.rowCount) return res.status(404).json({ error: 'Only containers typed here can be removed — the others are on a dock receipt, a B/L or reported by the carrier' });
    await audit(ref, 'TRACK_CONTAINER_REMOVED', { container_no: no }, req.user);
    res.json({ ok: true });
  }));

  /* "needs attention" → handled (or back) */
  app.post('/api/tracking/:ref/handled', wrap(async (req, res) => {
    const ref = okRef(req.params.ref), key = String(req.body?.key || '').slice(0, 300);
    if (!/^[A-Za-z0-9:_.,\- T]{1,300}$/.test(key)) throw bad('Bad key');
    const r = req.body?.on === false
      ? await pool.query('UPDATE mgl.track_shipment SET handled = handled - $2 WHERE mgl_ref = $1', [ref, key])
      : await pool.query('UPDATE mgl.track_shipment SET handled = handled || jsonb_build_object($2::text, jsonb_build_object(\'by\', $3::text, \'name\', $4::text, \'at\', now())) WHERE mgl_ref = $1', [ref, key, req.user, req.auth.name || req.user]);
    if (!r.rowCount) return notTracked(res, ref);
    res.json({ ok: true });
  }));

  return { test, refresh, sync, checkOne, classify, summarize, trackCarriers };
};
module.exports._test = { parseDT, checkDigitOk, normCtr, stepsFor, labelFor };
