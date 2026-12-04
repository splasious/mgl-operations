/* =====================================================================
 * RATE SEARCH & HISTORY — one shared rate library for every team (USD)
 * ---------------------------------------------------------------------
 * Contract rate sheets (Excel / CSV / PDF) and spot quotes are saved as "sheets" of rates. Search returns, cheapest
 * all-in first: valid contract and spot rates on the lane, plus past MGL quotations (anonymised: carrier, buy freight,
 * transit, date and who quoted — never the customer or the selling price).
 * Ports are stored as UN/LOCODEs; port names written in carrier sheets are learned once in mgl.port_alias.
 * ===================================================================== */
'use strict';
const EQUIP = ['20GP', '40GP', '40HC', '45HC', '20RF', '40RH', '20OT', '40OT', '20FR', '40FR', 'LCL'];
const CODE = /^[A-Z]{2}[A-Z0-9]{3}$/, LANE = /^[A-Z]{2}([A-Z0-9]{3})?$/, ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RATES = 20000;
const txt = (v, n) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); return s || null; };
const money = v => { const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[$,\s]|usd/gi, '')); return Number.isFinite(x) && x >= 0 && x < 1e7 ? Math.round(x * 100) / 100 : null; };
const int = (v, max) => { const x = typeof v === 'number' ? Math.round(v) : parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10); return Number.isFinite(x) && x >= 0 && x <= max ? x : null; };
const date = v => { const s = String(v ?? '').slice(0, 10); return ISO.test(s) && !isNaN(new Date(s + 'T00:00:00Z')) ? s : null; };
const isoDay = (d = 0) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const noLike = s => String(s || '').replace(/[%_\\]/g, '');
const bad = m => Object.assign(new Error(m), { status: 400 });
const BOSS = ['director', 'management'];
/* place of receipt / final delivery in a search: the rates hold them as free text ("CHICAGO, IL", "Chicago IL ramp"), so they are matched
   on the place name (punctuation ignored) and on the UN/LOCODE when one was picked from the list ("Chicago, IL (USCHI)") or typed ("USCHI") */
const plain = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const placeHit = (text, p) => !!text && ((!!p.n && plain(text).includes(p.n)) || (!!p.c && String(text).toUpperCase().includes(p.c)));
/* SQL: no place asked, or the rate's text matches it, or — when a port was chosen too — a port rate (no inland point, or the port itself) */
const placeCond = (col, same, n, c, lane) => `(($${n} = '' AND $${c} = '') OR ($${lane} AND (coalesce(${col}, '') = '' OR ${same}))
  OR ($${n} <> '' AND regexp_replace(lower(${col}), '[^a-z0-9]+', ' ', 'g') LIKE '%' || $${n} || '%') OR ($${c} <> '' AND upper(${col}) LIKE '%' || $${c} || '%'))`;

/* columns of mgl.rate written in bulk, with their SQL types */
const COLS = [['pol', 'text'], ['pol_name', 'text'], ['pod', 'text'], ['pod_name', 'text'], ['place_of_receipt', 'text'], ['final_destination', 'text'], ['via', 'text'],
  ['equipment', 'text'], ['ocean', 'numeric'], ['surcharges', 'jsonb'], ['all_in', 'numeric'], ['transit_days', 'int'], ['free_days_origin', 'int'], ['free_days_dest', 'int'],
  ['commodity', 'text'], ['valid_from', 'date'], ['valid_to', 'date'], ['remarks', 'text']];
const INSERT_RATES = `INSERT INTO mgl.rate (sheet_id, ${COLS.map(c => c[0]).join(', ')})
  SELECT $1, ${COLS.map(([, t], j) => t === 'jsonb' ? `u${j}::jsonb` : `u${j}`).join(', ')}
  FROM unnest(${COLS.map(([, t], j) => `$${j + 2}::${t === 'jsonb' ? 'text' : t}[]`).join(', ')}) AS t(${COLS.map((_, j) => 'u' + j).join(', ')})`;
/* the same rate columns on the way out */
const RATE_OUT = `r.pol, r.pol_name, r.pod, r.pod_name, r.place_of_receipt, r.final_destination, r.via, r.equipment, r.ocean::float AS ocean, r.surcharges, r.all_in::float AS all_in,
  r.transit_days, r.free_days_origin, r.free_days_dest, r.commodity, r.remarks`;

/* one rate as sent by the page → clean row, or the reason it was refused */
function cleanRate(r, sheet) {
  if (!r || typeof r !== 'object') return 'empty row';
  const pol = String(r.pol || '').toUpperCase().trim(), pod = String(r.pod || '').toUpperCase().trim(), eq = String(r.equipment || '').toUpperCase().trim();
  if (!CODE.test(pol) || !CODE.test(pod)) return 'origin and destination must be UN/LOCODE port codes';
  if (!EQUIP.includes(eq)) return `unknown equipment "${String(r.equipment || '').slice(0, 12)}"`;
  const ocean = money(r.ocean); if (ocean == null) return 'ocean freight must be a USD amount';
  /* the freight breakup: code, amount or "included", and optionally its description, where it is paid (O / F / D) and per B/L */
  const sur = (Array.isArray(r.surcharges) ? r.surcharges : []).slice(0, 20).map(s => {
    const o = { code: (txt(s?.code, 12) || 'OTH').toUpperCase(), amount: money(s?.amount) || 0, included: !!s?.included }, d = txt(s?.desc ?? s?.name, 60);
    if (d) o.desc = d; if (['O', 'F', 'D'].includes(s?.sec)) o.sec = s.sec; if (s?.per === 'bl') o.per = 'bl';
    return o;
  }).filter(s => s.amount > 0 || s.included);
  const allIn = Math.round((ocean + sur.filter(s => !s.included).reduce((a, s) => a + s.amount, 0)) * 100) / 100;
  const from = date(r.valid_from) || sheet.valid_from, to = date(r.valid_to) || sheet.valid_to;
  if (from && to && from > to) return '"valid from" is after "valid to"';
  return { pol, pol_name: txt(r.pol_name, 80), pod, pod_name: txt(r.pod_name, 80), place_of_receipt: txt(r.place_of_receipt, 80), final_destination: txt(r.final_destination, 80), via: txt(r.via, 80),
    equipment: eq, ocean, surcharges: JSON.stringify(sur), all_in: allIn, transit_days: int(r.transit_days, 200), free_days_origin: int(r.free_days_origin, 120), free_days_dest: int(r.free_days_dest, 120),
    commodity: txt(r.commodity, 120), valid_from: from, valid_to: to, remarks: txt(r.remarks, 300) };
}

module.exports = function rates(app, { pool, wrap, tx }) {
  /* ---------- save a contract sheet or spot quote (every row is checked before anything is written) ---------- */
  app.post('/api/rates/sheets', wrap(async (req, res) => {
    const b = req.body || {};
    const kind = ['contract', 'spot'].includes(b.kind) ? b.kind : null; if (!kind) throw bad('Choose contract or spot');
    const carrier = String(b.carrier || '').toLowerCase(); if (!/^[a-z0-9_-]{1,40}$/.test(carrier)) throw bad('Choose the carrier');
    const carrierName = txt(b.carrier_name, 80); if (!carrierName) throw bad('Carrier name is missing');
    const sheet = { valid_from: date(b.valid_from), valid_to: date(b.valid_to) };
    if (kind === 'spot' && !sheet.valid_to) sheet.valid_to = isoDay(7);   // a spot quote with no date stays usable for 7 days
    if (sheet.valid_from && sheet.valid_to && sheet.valid_from > sheet.valid_to) throw bad('"Valid from" is after "Valid to"');
    const list = Array.isArray(b.rates) ? b.rates : [];
    if (!list.length) throw bad('There are no rates to save');
    if (list.length > MAX_RATES) throw bad(`At most ${MAX_RATES.toLocaleString('en-US')} rates per upload — split the sheet`);
    const rows = [];
    for (const [i, r] of list.entries()) { const c = cleanRate(r, sheet); if (typeof c === 'string') throw bad(`Rate ${i + 1}: ${c}`); rows.push(c); }
    const replaces = [...new Set((Array.isArray(b.replaces) ? b.replaces : []).map(Number).filter(Number.isInteger))].slice(0, 20);
    const source = ['excel', 'csv', 'pdf', 'image', 'text', 'manual'].includes(b.source) ? b.source : 'manual';
    const id = await tx(async c => {
      const s = (await c.query(`INSERT INTO mgl.rate_sheet (kind, carrier, carrier_name, contract_no, source, file_name, valid_from, valid_to, rates, note, created_by, created_name, created_team)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [kind, carrier, carrierName, txt(b.contract_no, 80), source, txt(b.file_name, 160), sheet.valid_from, sheet.valid_to, rows.length, txt(b.note, 300), req.user, req.auth.name, req.auth.team || null])).rows[0].id;
      for (let k = 0; k < rows.length; k += 2000) {
        const part = rows.slice(k, k + 2000);
        await c.query(INSERT_RATES, [s, ...COLS.map(([col]) => part.map(r => r[col]))]);
      }
      let replaced = [];
      if (replaces.length) replaced = (await c.query(`UPDATE mgl.rate_sheet SET status = 'replaced', replaced_by = $1 WHERE id = ANY($2::int[]) AND carrier = $3 AND status = 'active' AND id <> $1 RETURNING id`, [s, replaces, carrier])).rows.map(r => r.id);
      await c.query('INSERT INTO mgl.audit_log (module, action, detail, actor) VALUES ($1,$2,$3,$4)', ['RATES', 'RATE_SHEET_SAVED', JSON.stringify({ id: s, kind, carrier, contract_no: txt(b.contract_no, 80), file: txt(b.file_name, 160), rates: rows.length, replaced }), req.user]);
      return s;
    });
    res.status(201).json({ ok: true, id, rates: rows.length });
  }));

  /* ---------- rate library ---------- */
  app.get('/api/rates/sheets', wrap(async (req, res) => {
    const all = req.query.status === 'all', q = noLike(String(req.query.q || '').trim().slice(0, 60));
    const r = await pool.query(`SELECT id, kind, carrier, carrier_name, contract_no, source, file_name, valid_from::text, valid_to::text, status, replaced_by, rates, note,
        created_by, created_name, created_team, created_at
      FROM mgl.rate_sheet WHERE ($1 OR status = 'active')
        AND ($2 = '' OR carrier_name ILIKE '%' || $2 || '%' OR contract_no ILIKE '%' || $2 || '%' OR file_name ILIKE '%' || $2 || '%' OR created_name ILIKE '%' || $2 || '%')
      ORDER BY created_at DESC LIMIT 500`, [all, q]);
    res.json({ items: r.rows, me: req.user, can_delete_any: BOSS.includes(req.auth.role), today: isoDay() });
  }));
  app.get('/api/rates/sheets/:id', wrap(async (req, res) => {
    const id = +req.params.id; if (!Number.isInteger(id)) throw bad('Bad id');
    const s = (await pool.query('SELECT id, kind, carrier, carrier_name, contract_no, source, file_name, valid_from::text, valid_to::text, status, replaced_by, rates, note, created_name, created_team, created_at FROM mgl.rate_sheet WHERE id = $1', [id])).rows[0];
    if (!s) return res.status(404).json({ error: 'Not found' });
    const r = await pool.query(`SELECT ${RATE_OUT}, r.valid_from::text, r.valid_to::text FROM mgl.rate r WHERE r.sheet_id = $1 ORDER BY r.pod, r.pol, r.equipment LIMIT 5000`, [id]);
    res.json({ sheet: s, rates: r.rows });
  }));
  /* delete: the person who saved it, or a Team Director / Management. A version it had replaced becomes active again. */
  app.delete('/api/rates/sheets/:id', wrap(async (req, res) => {
    const id = +req.params.id; if (!Number.isInteger(id)) throw bad('Bad id');
    const s = (await pool.query('SELECT id, kind, carrier_name, contract_no, file_name, rates, created_by FROM mgl.rate_sheet WHERE id = $1', [id])).rows[0];
    if (!s) return res.status(404).json({ error: 'Not found' });
    if (s.created_by !== req.user && !BOSS.includes(req.auth.role)) return res.status(403).json({ error: 'Only the person who saved it, a Team Director or Management can delete it' });
    await tx(async c => {
      await c.query("UPDATE mgl.rate_sheet SET status = 'active', replaced_by = NULL WHERE replaced_by = $1", [id]);
      await c.query('DELETE FROM mgl.rate_sheet WHERE id = $1', [id]);
      await c.query('INSERT INTO mgl.audit_log (module, action, detail, actor) VALUES ($1,$2,$3,$4)', ['RATES', 'RATE_SHEET_DELETED', JSON.stringify(s), req.user]);
    });
    res.json({ ok: true });
  }));
  /* sheets of the same carrier (same contract no. first) that a new upload could replace */
  app.get('/api/rates/replaceable', wrap(async (req, res) => {
    const carrier = String(req.query.carrier || '').toLowerCase(), no = String(req.query.contract_no || '').trim();
    const r = await pool.query(`SELECT id, kind, carrier_name, contract_no, file_name, valid_from::text, valid_to::text, rates, created_name, created_at FROM mgl.rate_sheet
      WHERE status = 'active' AND kind = 'contract' AND carrier = $1 ORDER BY (coalesce(contract_no, '') = $2) DESC, created_at DESC LIMIT 20`, [carrier, no]);
    res.json({ items: r.rows.map(x => ({ ...x, same_contract: !!no && (x.contract_no || '') === no })) });
  }));

  /* ---------- search: contract + spot rates on the lane, and past MGL quotes ---------- */
  app.get('/api/rates/search', wrap(async (req, res) => {
    const Q = k => String(req.query[k] || '').toUpperCase().trim();
    const pol = Q('pol'), pod = Q('pod'), eq = Q('equipment');
    if ((pol && !LANE.test(pol)) || (pod && !LANE.test(pod))) throw bad('Ports must be UN/LOCODEs (e.g. USEWR) or 2-letter country codes');
    const placeOf = async (v, port) => {
      let s = String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80), c = (/\(([A-Z]{2}[A-Z0-9]{3})\)\s*$/.exec(s) || [])[1] || '';
      if (!c && /^[A-Za-z]{2}\s?[A-Za-z0-9]{3}$/.test(s)) {   // a typed UN/LOCODE: also match on its name
        c = s.replace(/\s/, '').toUpperCase();
        s = (await pool.query('SELECT name FROM mgl.v_location WHERE unlocode = $1 LIMIT 1', [c]).catch(() => ({ rows: [] }))).rows[0]?.name || '';
      }
      const n = plain(s.replace(/\(.*?\)/g, ' ').split(',')[0]);
      return c && c === port ? { n: '', c: '' } : { n: n.length >= 2 ? n : '', c };   // the port itself is not an inland point
    };
    const por = await placeOf(req.query.por, pol), fnd = await placeOf(req.query.fnd, pod), lane = !!(pol || pod);
    if (!lane && !por.n && !por.c && !fnd.n && !fnd.c) throw bad('Choose the destination (and the origin, if you know it)');
    if (eq && !EQUIP.includes(eq)) throw bad('Unknown equipment');
    const asked = p => !!(p.n || p.c);
    /* a port rate offered for an inland request: shown after the rates that cover the inland leg */
    const portOnly = (receipt, delivery) => (asked(por) && !placeHit(receipt, por)) || (asked(fnd) && !placeHit(delivery, fnd));
    const day = date(req.query.date) || isoDay(), history = req.query.history === '1', expired = history || req.query.expired === '1';
    const months = history ? 24 : 12;
    const kinds = String(req.query.kinds || 'contract,spot,history').split(',').filter(k => ['contract', 'spot', 'history'].includes(k));
    const out = [];
    const sheetKinds = kinds.filter(k => k !== 'history');
    if (sheetKinds.length) {
      const r = await pool.query(`SELECT ${RATE_OUT}, coalesce(r.valid_from, s.valid_from)::text AS valid_from, coalesce(r.valid_to, s.valid_to)::text AS valid_to,
          s.id AS sheet_id, s.kind AS source, s.carrier, s.carrier_name, s.contract_no, s.status, s.created_name, s.created_team, s.created_at,
          (s.status <> 'active' OR coalesce(r.valid_to, s.valid_to, $6::date) < $6::date OR coalesce(r.valid_from, s.valid_from, $6::date) > $6::date) AS expired
        FROM mgl.rate r JOIN mgl.rate_sheet s ON s.id = r.sheet_id
        WHERE ($1 = '' OR r.pol = $1 OR (length($1) = 2 AND left(r.pol, 2) = $1)) AND ($2 = '' OR r.pod = $2 OR (length($2) = 2 AND left(r.pod, 2) = $2))
          AND ($3 = '' OR r.equipment = $3) AND s.kind = ANY($4::text[])
          AND (CASE WHEN $5 THEN s.created_at > now() - make_interval(months => $7::int)
               ELSE s.status = 'active' AND coalesce(r.valid_to, s.valid_to, $6::date) >= $6::date AND coalesce(r.valid_from, s.valid_from, $6::date) <= $6::date END)
          AND ${placeCond('r.place_of_receipt', "upper(r.place_of_receipt) = r.pol OR starts_with(lower(r.place_of_receipt), lower(nullif(r.pol_name, '')))", 8, 9, 12)}
          AND ${placeCond('r.final_destination', "upper(r.final_destination) = r.pod OR starts_with(lower(r.final_destination), lower(nullif(r.pod_name, '')))", 10, 11, 12)}
        ORDER BY r.all_in, s.created_at DESC LIMIT 500`, [pol, pod, eq, sheetKinds, expired, day, months, por.n, por.c, fnd.n, fnd.c, lane]);
      out.push(...r.rows.map(x => ({ ...x, port_only: portOnly(x.place_of_receipt, x.final_destination) })));
    }
    if (kinds.includes('history')) {
      /* past MGL quotations on the lane (Sent / Accepted, USD, one container type): matched on the UN/LOCODE picked in
         Quotation — "(USEWR)" — or, for older quotes typed by hand, on the port name */
      const pn = noLike(String(req.query.pol_name || '').trim().slice(0, 40)), dn = noLike(String(req.query.pod_name || '').trim().slice(0, 40));
      const h = await pool.sys(`SELECT q.quote_date::text AS quote_date, q.carrier, q.transit_days, q.free_days_origin, q.free_days_dest, q.pol, q.pod, q.mode,
          q.place_of_receipt, q.final_delivery,
          u.name AS owner_name, t.name AS team_name, e.equipment AS eq_type,
          (SELECT sum(c.buy_rate) FROM mgl.quotation_charge c WHERE c.quotation_id = q.id AND c.section = 'F' AND c.currency = 'USD'
             AND c.basis = CASE WHEN q.mode = 'LCL' THEN 'Per W/M' ELSE 'Per container' END)::float AS freight
        FROM mgl.quotation q
          JOIN LATERAL (SELECT min(equipment) AS equipment, count(DISTINCT equipment) AS n FROM mgl.quotation_equipment WHERE quotation_id = q.id) e ON true
          LEFT JOIN mgl.app_user u ON u.id = q.owner_id LEFT JOIN mgl.team t ON t.id = q.team_id
        WHERE q.is_current AND q.status IN ('Sent', 'Accepted') AND q.quote_date > current_date - make_interval(months => $4::int)
          AND q.mode = CASE WHEN $3 = 'LCL' THEN 'LCL' ELSE 'FCL' END AND (q.mode = 'LCL' OR e.n = 1)
          AND ($1 = '' OR q.pol ILIKE '%(' || $1 || CASE WHEN length($1) = 2 THEN '___)%' ELSE ')%' END OR ($5 <> '' AND q.pol ILIKE $5 || '%'))
          AND ($2 = '' OR q.pod ILIKE '%(' || $2 || CASE WHEN length($2) = 2 THEN '___)%' ELSE ')%' END OR ($6 <> '' AND q.pod ILIKE $6 || '%'))
          AND ($3 = '' OR $3 = 'LCL' OR e.equipment ILIKE '%(' || $3 || ')%')
          AND ${placeCond('q.place_of_receipt', 'q.place_of_receipt = q.pol', 7, 8, 11)} AND ${placeCond('q.final_delivery', 'q.final_delivery = q.pod', 9, 10, 11)}
        ORDER BY q.quote_date DESC LIMIT 200`, [pol, pod, eq, months, pn, dn, por.n, por.c, fnd.n, fnd.c, lane]);
      const code = s => (/\(([A-Z]{2}[A-Z0-9]{3})\)/.exec(s || '') || [])[1] || null;
      for (const x of h.rows) {
        if (!(x.freight > 0)) continue;
        out.push({ source: 'history', carrier_name: x.carrier || '(carrier not recorded)', contract_no: null,
          pol: code(x.pol), pol_name: x.pol, pod: code(x.pod), pod_name: x.pod,
          equipment: x.mode === 'LCL' ? 'LCL' : (/\(([A-Z0-9]{4})\)/.exec(x.eq_type || '') || [])[1] || x.eq_type, ocean: x.freight, surcharges: [], all_in: x.freight,
          transit_days: x.transit_days, free_days_origin: x.free_days_origin, free_days_dest: x.free_days_dest,
          valid_from: x.quote_date, valid_to: null, quote_date: x.quote_date, created_name: x.owner_name, created_team: x.team_name, expired: false,
          port_only: portOnly(x.place_of_receipt, x.final_delivery) });   // the quote's own receipt / delivery stay private (they can be a client's door)
      }
    }
    out.sort((a, b) => (a.port_only - b.port_only) || a.all_in - b.all_in);
    res.json({ items: out, date: day });
  }));

  /* ---------- expiring soon: active rates ending within N days + how often MGL quoted the lane in the last 90 days ---------- */
  app.get('/api/rates/expiring', wrap(async (req, res) => {
    const days = Math.min(60, Math.max(1, parseInt(req.query.days, 10) || 7));
    const r = await pool.query(`SELECT s.id AS sheet_id, s.kind, s.carrier_name, s.contract_no, r.pol, max(r.pol_name) AS pol_name, r.pod, max(r.pod_name) AS pod_name,
        string_agg(DISTINCT r.equipment, ', ') AS equipment, min(coalesce(r.valid_to, s.valid_to))::text AS valid_to, min(r.all_in)::float AS from_all_in, count(*)::int AS rates
      FROM mgl.rate r JOIN mgl.rate_sheet s ON s.id = r.sheet_id
      WHERE s.status = 'active' AND coalesce(r.valid_to, s.valid_to) BETWEEN current_date AND current_date + $1::int
      GROUP BY s.id, s.kind, s.carrier_name, s.contract_no, r.pol, r.pod ORDER BY 10, s.carrier_name, r.pod LIMIT 500`, [days]);
    const q = await pool.sys(`SELECT substring(pol FROM '\\(([A-Z]{2}[A-Z0-9]{3})\\)') || substring(pod FROM '\\(([A-Z]{2}[A-Z0-9]{3})\\)') AS lane, count(*)::int AS n
      FROM mgl.quotation WHERE is_current AND quote_date > current_date - 90 GROUP BY 1`);
    const lanes = Object.fromEntries(q.rows.filter(x => x.lane).map(x => [x.lane, x.n]));
    res.json({ items: r.rows.map(x => ({ ...x, quotes_90d: lanes[x.pol + x.pod] || 0 })), days, today: isoDay() });
  }));

  /* ---------- port names written in a sheet → UN/LOCODE ---------- */
  const label = l => `${l.name}${l.country_code === 'US' && /^[A-Z]{2}$/.test(l.subdivision || '') ? ', ' + l.subdivision : ''} (${l.unlocode})`;
  app.post('/api/rates/resolve-ports', wrap(async (req, res) => {
    const names = [...new Set((Array.isArray(req.body?.names) ? req.body.names : []).map(n => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean))].slice(0, 800);
    /* 1 · names someone already confirmed, and UN/LOCODEs written in the text ("SHANGHAI (CNSHA)", "INNSA") */
    const alias = Object.fromEntries((await pool.query('SELECT alias, unlocode FROM mgl.port_alias WHERE alias = ANY($1::text[])', [names.map(n => n.toLowerCase())])).rows.map(r => [r.alias, r.unlocode]));
    const inText = n => (n.toUpperCase().match(/\b[A-Z]{2}[A-Z0-9]{3}\b/g) || []);
    const codes = [...new Set([...Object.values(alias), ...names.flatMap(inText)])];
    const loc = Object.fromEntries((await pool.query('SELECT unlocode, name, country_code, subdivision, is_port FROM mgl.v_location WHERE unlocode = ANY($1::text[])', [codes])).rows.map(r => [r.unlocode, r]));
    /* 2 · the rest by name: "Jebel Ali, AE", "NEW YORK/NEWARK", "Savannah, GA", "Port Klang", "DAMMAM" (= Ad Dammam) */
    const partsOf = text => { const ps = text.replace(/\(.*?\)/g, ' ').split(/[\/;,]| - | or /i).map(s => noLike(s).replace(/\s+/g, ' ').trim().toLowerCase()).filter(s => s.length >= 3).slice(0, 3);
      return { nparts: ps.length, parts: [...new Set(ps.flatMap(p => [p, p.replace(/\b(port of|port|pt\.?|terminal|harbour|harbor)\b/g, ' ').replace(/\s+/g, ' ').trim()]).filter(s => s.length >= 3))] }; };
    const plan = {}, found = new Map();   // found: "part|tail" → candidate rows
    const lookup = async P => {
      if (!P.length) return;
      const r = await pool.query(`WITH v AS MATERIALIZED (SELECT unlocode, name, lower(name) AS lname, lower(regexp_replace(name, '\\s*\\(.*\\)\\s*$', '')) AS lbase, country_code, subdivision, is_port, n_functions FROM mgl.v_location),
          w AS MATERIALIZED (SELECT *, regexp_replace(lbase, '^(al|ad|ar|as|ash|at|az|el|an)[ -]', '') AS lart FROM v),
          p AS (SELECT * FROM unnest($1::text[], $2::text[]) AS p(part, tail))
        SELECT p.part, p.tail, x.* FROM p JOIN LATERAL (
          SELECT w.unlocode, w.name, w.country_code, w.subdivision, w.is_port, w.n_functions, (w.lname = p.part OR w.lbase = p.part OR w.lart = p.part) AS exact FROM w
          WHERE (w.lname = p.part OR w.lbase = p.part OR w.lart = p.part OR (w.is_port AND w.lname LIKE p.part || '%'))
            AND (p.tail IS NULL OR w.country_code = p.tail OR (w.country_code = 'US' AND w.subdivision = p.tail))
          ORDER BY (w.lname = p.part OR w.lbase = p.part OR w.lart = p.part) DESC, w.is_port DESC, w.n_functions DESC, (w.country_code = 'US') DESC, length(w.name) LIMIT 8) x ON true`,
        [P.map(x => x.part), P.map(x => x.tail)]);
      for (const x of r.rows) { const k = x.part + '|' + (x.tail || ''); if (!found.has(k)) found.set(k, []); found.get(k).push(x); }
    };
    const want = (list) => { const m = new Map(); for (const n of list) for (const v of plan[n].parts) m.set(v + '|' + (plan[n].tail || ''), { part: v, tail: plan[n].tail }); return [...m.values()]; };
    for (const n of names) {
      const a = alias[n.toLowerCase()];
      if (a && loc[a]) { plan[n] = { pick: a, label: label(loc[a]), remembered: true, matches: [{ code: a, label: label(loc[a]), port: loc[a].is_port }] }; continue; }
      const hit = inText(n).find(c => loc[c]);
      if (hit) { plan[n] = { pick: hit, label: label(loc[hit]), matches: [{ code: hit, label: label(loc[hit]), port: loc[hit].is_port }] }; continue; }
      /* a 2-letter ending is a country or US state ("Savannah, GA", "Jebel Ali AE") — unless nothing matches that way ("KING ABDULLAH PT") */
      const tail = (/(?:,\s*|\s)([A-Za-z]{2})\.?$/.exec(n) || [])[1];
      plan[n] = { ...partsOf(tail ? n.replace(/(?:,\s*|\s)[A-Za-z]{2}\.?$/, '') : n), tail: tail ? tail.toUpperCase() : null };
    }
    const byName = names.filter(n => plan[n].parts);
    await lookup(want(byName));
    const retry = byName.filter(n => plan[n].tail && !plan[n].parts.some(v => found.has(v + '|' + plan[n].tail)));
    for (const n of retry) plan[n] = { ...partsOf(n), tail: null };
    await lookup(want(retry).filter(x => !found.has(x.part + '|')));
    const out = {};
    for (const n of names) {
      const p = plan[n]; if (!p.parts) { out[n] = p; continue; }
      const cand = new Map();
      for (const v of p.parts) for (const x of found.get(v + '|' + (p.tail || '')) || []) if (!cand.has(x.unlocode)) cand.set(x.unlocode, x);
      const all = [...cand.values()].sort((a, b) => (b.exact - a.exact) || (b.is_port - a.is_port) || (b.n_functions - a.n_functions));
      const matches = all.slice(0, 8).map(x => ({ code: x.unlocode, label: label(x), port: x.is_port }));
      /* sure only when there is one answer: a single match, or (for a one-port text) a single port with exactly that name —
         or one that clearly outranks the others ("Port Klang (Pelabuhan Klang)" main port vs "Port Klang (Ferry Port)") */
      const ex = all.filter(x => x.exact && x.is_port);
      const pick = matches.length === 1 ? matches[0].code
        : p.nparts === 1 && ex.length === 1 ? ex[0].unlocode
        : p.nparts === 1 && ex.length > 1 && ex[0].n_functions >= 3 && ex.slice(1).every(x => x.n_functions <= 1) ? ex[0].unlocode : null;
      out[n] = { pick, label: pick ? matches.find(m => m.code === pick).label : null, matches };
    }
    res.json({ ports: out });
  }));
  /* a port name confirmed by someone is remembered for everyone */
  app.post('/api/rates/aliases', wrap(async (req, res) => {
    const list = (Array.isArray(req.body?.items) ? req.body.items : [req.body]).slice(0, 300);
    let saved = 0;
    for (const x of list) {
      const alias = String(x?.alias || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120), code = String(x?.unlocode || '').toUpperCase();
      if (!alias || !CODE.test(code)) continue;
      if (!(await pool.query('SELECT 1 FROM mgl.v_location WHERE unlocode = $1', [code])).rowCount) continue;
      await pool.query(`INSERT INTO mgl.port_alias (alias, unlocode, created_by) VALUES ($1,$2,$3)
        ON CONFLICT (alias) DO UPDATE SET unlocode = EXCLUDED.unlocode, created_by = EXCLUDED.created_by, created_at = now()`, [alias, code, req.user]);
      saved++;
    }
    res.json({ ok: true, saved });
  }));
};
module.exports.EQUIP = EQUIP;
module.exports.cleanRate = cleanRate;
