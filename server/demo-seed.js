/* Demo company for presentations (DEMO_SEED=1). Runs once: skipped when the demo users already exist.
 * Everything is created through the real API as the real users, so ownership, teams and security are genuine.
 * Fictional customers and references only. */
'use strict';
const http = require('http');
const PW = process.env.DEMO_PASSWORD;   // set DEMO_PASSWORD (10+ chars) to create demo users — no default password in the code
const D = 'mgl-demo.com';
const PEOPLE = [
  ['Priya Nair', 'director.mumbai', 'director', 'Team Mumbai', 'Team Director — Mumbai'],
  ['Asha Kulkarni', 'asha', 'employee', 'Team Mumbai', 'Pricing & sales executive'],
  ['Ravi Shah', 'ravi', 'employee', 'Team Mumbai', 'Operations executive'],
  ['Carlos Mendez', 'director.miami', 'director', 'Team Miami', 'Team Director — Miami'],
  ['Maria Lopez', 'maria', 'employee', 'Team Miami', 'Sales executive'],
  ['Bob Turner', 'bob', 'employee', 'Team Miami', 'Documentation executive']
];
const ISO = (() => { const v = {}; let n = 10; for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { if (n % 11 === 0) n++; v[ch] = n++; } return v; })();
const cntr = (owner, serial) => { const b = owner + String(serial).padStart(6, '0').slice(-6); let s = 0; [...b].forEach((c, i) => { s += (ISO[c] ?? +c) * 2 ** i; }); return b + (s % 11 % 10); };   // valid ISO 6346 check digit
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const EQ = { '40HC': "40' High Cube (40HC)", '20GP': "20' Dry (20GP)", '40GP': "40' Dry (40GP)" };
// [owner, ref, client, contact, mode, pol, pod, carrier, equipment, qty, status, days ago, charges [code, sec, desc, basis, sell, buy], stage extras]
const JOBS = [
  ['asha', 'MGL-2026-01011', 'Global Falcons Inc.', 'Mr. Ramen', 'FCL', 'Charlotte, NC', 'Lattakia, Syria', 'CMA CGM', '40HC', 1, 'Accepted', 150, [['OFR', 'F', 'Ocean freight', 'Per container', 5500, 4650], ['DOC', 'O', 'Export documentation & AES', 'Per shipment', 125, 35]], { booking: 1, bl: 'Released', inv: 'Paid' }],
  ['asha', 'MGL-2026-01024', 'Sunrise Auto Traders', 'Imran Q.', 'FCL', 'Newark, NJ', 'Jebel Ali, UAE', 'MSC', '40HC', 2, 'Accepted', 95, [['PUP', 'O', 'Pick-up trucking', 'Per container', 650, 520], ['OFR', 'F', 'Ocean freight', 'Per container', 2950, 2480], ['DTHC', 'D', 'Destination terminal handling', 'Per container', 310, 280]], { booking: 1, bl: 'Released', inv: 'Overdue' }],
  ['asha', 'MGL-2026-01057', 'Gulf Trading Co.', 'Hassan A.', 'FCL', 'Newark, NJ', 'Nhava Sheva, India', 'Hapag-Lloyd', '20GP', 3, 'Accepted', 40, [['OFR', 'F', 'Ocean freight', 'Per container', 1850, 1530], ['OTHC', 'O', 'Origin terminal handling', 'Per container', 395, 395], ['DOC', 'O', 'Export documentation & AES', 'Per shipment', 125, 35]], { booking: 1, bl: 'HBL draft sent', inv: 'Sent' }],
  ['asha', 'MGL-2026-01088', 'Andes Machinery SA', 'Lucia P.', 'OOG', 'Savannah, GA', 'Callao, Peru', 'Maersk', '40GP', 1, 'Sent', 8, [['OFR', 'F', 'Ocean freight (flat rack)', 'Per container', 7800, 6900], ['LASH', 'O', 'Lashing & securing', 'Per shipment', 850, 600]], {}],
  ['ravi', 'MGL-2026-01033', 'Caribe Foods Inc', 'Ana R.', 'FCL', 'Newark, NJ', 'Rotterdam, NL', 'ONE', '40HC', 1, 'Accepted', 70, [['OFR', 'F', 'Ocean freight', 'Per container', 2400, 2010], ['DOC', 'O', 'Export documentation & AES', 'Per shipment', 125, 35]], { booking: 1, dr: 1, inv: 'Paid' }],
  ['ravi', 'MGL-2026-01069', 'Atlas Medical Supply', 'Dr. K. Iyer', 'AIR', 'New York (JFK)', 'Mumbai (BOM)', 'Emirates SkyCargo', null, 0, 'Accepted', 20, [['AFR', 'F', 'Air freight', 'Per KG', 3.4, 2.75], ['SCR', 'F', 'Security screening', 'Per shipment', 95, 60]], { booking: 1, inv: 'Draft' }],
  ['ravi', 'MGL-2026-01092', 'Delta Agro Export', 'S. Patel', 'LCL', 'Newark, NJ', 'Chennai, India', 'Hapag-Lloyd', null, 0, 'Rejected', 12, [['OFR', 'F', 'Ocean freight LCL', 'Per W/M', 95, 70]], {}],
  ['director.mumbai', 'MGL-2026-01041', 'Brickell Electronics', 'Jorge M.', 'FCL', 'Newark, NJ', 'Jebel Ali, UAE', 'MSC', '40HC', 4, 'Accepted', 60, [['OFR', 'F', 'Ocean freight', 'Per container', 2900, 2480], ['BAF', 'F', 'Bunker adjustment', 'Per container', 250, 250]], { booking: 1, bl: 'MBL approved', inv: 'Sent' }],
  ['maria', 'MGL-2026-01015', 'Lone Star Motors', 'Bill H.', 'RORO', 'Baltimore, MD', 'Lagos, Nigeria', 'Grimaldi', null, 0, 'Accepted', 130, [['OFR', 'F', 'RoRo ocean freight (per unit)', 'Lump sum', 4200, 3500]], { booking: 1, dr: 1, inv: 'Paid' }],
  ['maria', 'MGL-2026-01048', 'Keystone Tires', 'Paul D.', 'FCL', 'Miami, FL', 'Cartagena, Colombia', 'CMA CGM', '40HC', 2, 'Accepted', 50, [['OFR', 'F', 'Ocean freight', 'Per container', 1650, 1300], ['OTHC', 'O', 'Origin terminal handling', 'Per container', 410, 410]], { booking: 1, bl: 'Released', inv: 'Overdue' }],
  ['maria', 'MGL-2026-01076', 'Pan-American Steel', 'R. Gomez', 'BB', 'Houston, TX', 'Santos, Brazil', 'BBC Chartering', null, 0, 'Sent', 15, [['OFR', 'F', 'Breakbulk freight (per W/M)', 'Lump sum', 18500, 16200]], {}],
  ['bob', 'MGL-2026-01062', 'Coral Gables Pharma', 'E. Ruiz', 'AIR', 'Miami (MIA)', 'Dubai (DXB)', 'Emirates SkyCargo', null, 0, 'Accepted', 25, [['AFR', 'F', 'Air freight (chargeable 640 kg)', 'Lump sum', 2350, 1880]], { booking: 1, inv: 'Sent' }],
  ['bob', 'MGL-2026-01095', 'Everglades Marine', 'T. Walsh', 'FCL', 'Miami, FL', 'Puerto Cortes, Honduras', 'Seaboard', '20GP', 1, 'Draft', 3, [['OFR', 'F', 'Ocean freight', 'Per container', 1450, 1180]], {}],
  ['director.miami', 'MGL-2026-01053', 'Doral Wholesale', 'N. Alvarez', 'FCL', 'Miami, FL', 'Jebel Ali, UAE', 'Hapag-Lloyd', '40HC', 1, 'Accepted', 35, [['OFR', 'F', 'Ocean freight', 'Per container', 3300, 2780]], { booking: 1, dr: 1 }]
];
async function seed(app, pool) {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !PW) return;
  // several serverless instances can start together: only the one that gets this lock seeds
  const got = (await pool.sys("SELECT pg_try_advisory_lock(7342002) AS ok")).rows[0].ok;   // session lock on a pooled connection; released when it idles out
  if (!got) return;
  const exists = (await pool.sys('SELECT 1 FROM mgl.team WHERE name = $1', ['Team Mumbai'])).rowCount;
  if (exists) return;
  const srv = await new Promise(ok => { const s = http.createServer(app).listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const mk = () => { let c = ''; return async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: c }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) c = sc.split(';')[0]; const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${p}: ${j.error || r.status}`); return j; }; };
  try {
    console.log('Demo data: creating demo company…');
    const adm = mk(); await adm('POST', '/api/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    const teams = {}; for (const [n, o] of [['Team Mumbai', 'Mumbai'], ['Team Miami', 'Miami']]) teams[n] = (await adm('POST', '/api/admin/teams', { name: n, office: o })).id;
    const U = {};
    for (const [name, user, role, team, title] of PEOPLE) U[user] = (await adm('POST', '/api/admin/users', { name, email: `${user}@${D}`, role, team_id: teams[team], title, password: PW })).id;
    await pool.sys("UPDATE mgl.app_user SET must_change = false WHERE email LIKE $1", ['%@' + D]);
    const as = {}; for (const [, user] of PEOPLE) { as[user] = mk(); await as[user]('POST', '/api/auth/login', { email: `${user}@${D}`, password: PW }); }
    for (const [who, ref, client, contact, mode, pol, pod, carrier, eq, qty, status, ago, charges, x] of JOBS) {
      const api = as[who], date = day(-ago), equipment = eq ? [{ qty, type: EQ[eq] }] : [], cont = eq ? qty : 1, kg = mode === 'AIR' ? 640 : 12000 * cont;
      const lines = charges.map(([code, sec, desc, basis, sell, buy]) => { const q = basis === 'Per container' ? cont : basis === 'Per KG' ? kg : basis === 'Per W/M' ? 14 : 1; return { code, sec, desc, basis, qty: '', sell: String(sell), buy: String(buy), cur: 'USD', _q: q }; });
      const sell = lines.reduce((a, l) => a + l._q * +l.sell, 0), buy = lines.reduce((a, l) => a + l._q * +l.buy, 0);
      const quote = { date, valid: day(-ago + 30), mode, pol, pod, carrier, currency: 'USD', status, sales: PEOPLE.find(p => p[1] === who)[0], gross: String(kg), vol: mode === 'LCL' ? '14' : '', pcs: '', equipment, commodity: 'General cargo', charges: lines.map(({ _q, ...l }) => l), rev: 1, revs: [] };
      await api('PUT', '/api/quotations/' + ref, { record: { ref, client: { company: client, contact, email: `${contact.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '')}@example.com` }, quote }, calc: { sell, buy, profit: sell - buy, margin: Math.round((sell - buy) / sell * 1000) / 10, sellUSD: sell, profitUSD: sell - buy, teu: eq ? (eq.startsWith('20') ? 1 : 2) * qty : 0, lines: lines.map(l => ({ qty: l._q, auto: true, amtBuy: l._q * +l.buy, amtSell: l._q * +l.sell })) }, force: true });
      if (!x.booking) continue;
      const etd = day(-ago + 14), cid = carrier.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12), bkg = carrier.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X') + String(8800000 + parseInt(ref.slice(-4))), vessel = { 'CMA CGM': 'CMA CGM TIGRIS', MSC: 'MSC ANNA', 'Hapag-Lloyd': 'SAVANNAH EXPRESS', ONE: 'ONE APUS', Grimaldi: 'GRANDE TEXAS', Maersk: 'MAERSK KENTUCKY', Seaboard: 'SEABOARD PRIDE' }[carrier] || 'EK 9902';
      await api('PUT', '/api/bookings/' + ref, { force: true,
        record: { ref, status: 'Confirmed', form: { fwd_ref: ref, mode, pol, pod, shipper: client, consignee: 'Consignee c/o ' + pod.split(',')[0], commodity: 'General cargo', etd, containers: equipment, carriers: [cid] }, req: { [cid]: { status: 'Confirmed', channel: 'EMAIL', sent_at: day(-ago + 1) + 'T10:00', resp_at: day(-ago + 2) + 'T09:30', bkg_no: bkg, vessel, etd } }, created: day(-ago + 1) },
        summary: { status: 'Confirmed', mode, pol, pod, shipper: client, consignee: 'Consignee c/o ' + pod.split(',')[0], commodity: 'General cargo', etd, teu: eq ? (eq.startsWith('20') ? 1 : 2) * qty : 0, gross_kg: kg, quote_no: ref + '-Q1', confirmed_carrier: carrier, carrier_booking_no: bkg,
          requests: [{ carrierId: cid, carrierName: carrier, channel: 'EMAIL', status: 'Confirmed', sent_at: day(-ago + 1) + 'T10:00', resp_at: day(-ago + 2) + 'T09:30', bkg_no: bkg, vessel }] } });
      const ctrs = eq ? Array.from({ length: qty }, (_, k) => ({ no: cntr(['CMAU', 'MSCU', 'HLBU', 'ONEU', 'MRKU', 'SEAU'][k % 6], 970500 + parseInt(ref.slice(-3)) * 10 + k), type: eq, seal: 'SL' + (448100 + k + parseInt(ref.slice(-3))), pkgs: '20', kg: '12000', cbm: '58' })) : [];
      if (x.dr) await api('POST', '/api/dr/bulk', { versions: {}, records: [{ id: 'demo-dr-' + ref, ref, kind: mode === 'RORO' ? 'roro' : 'container', status: ago > 45 ? 'Delivered to terminal' : 'Received at warehouse', f: { booking_no: bkg, exporter: client, consignee: 'Consignee c/o ' + pod.split(',')[0], carrier, vessel, voyage: '0FL' + ref.slice(-2) + 'E', pol, pod, date_issued: day(-ago + 5), port_cutoff: etd + 'T17:00' }, rows: mode === 'RORO' ? [{ vin: '1FTFW1E50NFA12345', year: '2022', make_model: 'Ford F-150', weight_kg: '2100' }, { vin: '5YJ3E1EA7LF123456', year: '2020', make_model: 'Tesla Model 3', weight_kg: '1750' }] : ctrs.map(c => ({ container_no: c.no, seal_no: c.seal, size_type: c.type, pkgs: c.pkgs, gross_kg: c.kg })) }] });
      if (x.bl) await api('POST', '/api/bl/bulk', { versions: {}, records: [{ id: 'demo-bl-' + ref, ref, status: x.bl, hbl_no: ref.replace(/-/g, ''), mbl_no: bkg, chg: [], si: {}, hbl: {}, created: new Date().toISOString(), updated: new Date().toISOString(), events: [{ status: x.bl, at: new Date().toISOString(), note: 'Demo' }], f: { shipper: 'MIAMI GLOBAL LINES\nO/B ' + client.toUpperCase(), consignee: ('Consignee c/o ' + pod.split(',')[0]).toUpperCase(), notify: 'SAME AS CONSIGNEE', carrier, carrier_bkg: bkg, vessel, voyage: '0FL' + ref.slice(-2) + 'E', pol: pol.toUpperCase(), pod: pod.toUpperCase(), etd, description: 'GENERAL CARGO\nSHIPPER\'S LOAD, STOW AND COUNT', freight_term: 'PREPAID' }, ctr: ctrs }] });
      if (x.inv) {
        const st = x.inv === 'Overdue' ? 'Sent' : x.inv, idate = day(-ago + 16), due = x.inv === 'Overdue' ? day(-Math.min(40, ago - 20)) : day(-ago + 26), tot = Math.round(sell * 100) / 100;
        const inv = { id: 'demo-inv-' + ref, inv_no: ref.replace(/-/g, ''), type: 'Invoice', status: st, ref, date: idate, due: due < idate ? idate : due, terms: 'Net 10', currency: 'USD', tax_rate: 0,
          bill_to: { company: client, contact, address: '' }, ship_to: { company: 'Consignee c/o ' + pod.split(',')[0], place: pod }, ship: { mode, carrier, booking_no: bkg, bl_no: x.bl ? ref.replace(/-/g, '') : '', containers: ctrs.map(c => c.no).join(', '), pol, pod, etd, vessel, sales_rep: PEOPLE.find(p => p[1] === who)[0] },
          lines: lines.map((l, k) => ({ id: 'l' + k, code: l.code, sec: l.sec, desc: l.desc, qty: l._q, rate: +l.sell, cost: +l.buy, cur: 'USD', amount: l._q * +l.sell })),
          display: { mode: 'breakup', qtyRate: true, ship: true, bank: true, sections: true }, recipients: [{ email: 'accounts@example.com', name: 'Accounts', role: 'to', on: true }], attachments: [], qb: {},
          payments: x.inv === 'Paid' ? [{ date: day(-ago + 24), method: 'Wire transfer', ref: 'WIRE-' + ref.slice(-4), amount: tot }] : [], events: [{ status: st, at: new Date().toISOString(), note: 'Demo' }], sent_at: st !== 'Draft' ? idate + 'T12:00:00Z' : null,
          totals: { subtotal: tot, tax: 0, total: tot, paid: x.inv === 'Paid' ? tot : 0, balance: x.inv === 'Paid' ? 0 : tot, cost: buy, profit: sell - buy } };
        inv.total = tot; inv.balance = inv.totals.balance;
        await api('POST', '/api/invoices/bulk', { versions: {}, records: [inv] });
      }
    }
    await adm('PUT', '/api/mis/targets', { items: Array.from({ length: 12 }, (_, k) => { const d = new Date(); d.setMonth(d.getMonth() - 6 + k); const p = d.toISOString().slice(0, 7); return [['revenue', 30000], ['gp', 5000], ['margin', 15], ['win_rate', 50], ['bookings', 5]].map(([metric, value]) => ({ period: p, metric, value })); }).flat() }).catch(e => console.error('targets', e.message));
    console.log('Demo data: ready');
  } finally { srv.close(); }
}

/* ---------- management-reporting volume: 101 shipments over 12 months (runs once, marker in app_setting) ---------- */
const BULK = { FCL: 50, OOG: 8, BB: 2, AIR: 30, RORO: 5, LCL: 6 };
const LANES = {
  FCL: [['Newark, NJ', 'Jebel Ali, UAE'], ['Newark, NJ', 'Nhava Sheva, India'], ['Savannah, GA', 'Rotterdam, Netherlands'], ['Houston, TX', 'Santos, Brazil'], ['Miami, FL', 'Cartagena, Colombia'], ['Newark, NJ', 'Lagos (Apapa), Nigeria'], ['Savannah, GA', 'Mombasa, Kenya'], ['Newark, NJ', 'Karachi, Pakistan'], ['Charleston, SC', 'Jeddah, Saudi Arabia'], ['Norfolk, VA', 'Hamburg, Germany'], ['Savannah, GA', 'Busan, South Korea'], ['Houston, TX', 'Ho Chi Minh City, Vietnam'], ['Newark, NJ', 'Tema, Ghana'], ['Miami, FL', 'Callao, Peru'], ['Houston, TX', 'Manzanillo, Mexico'], ['Newark, NJ', 'Chittagong, Bangladesh'], ['Charleston, SC', 'Felixstowe, United Kingdom'], ['Savannah, GA', 'Port Klang, Malaysia']],
  OOG: [['Houston, TX', 'Dammam, Saudi Arabia'], ['Savannah, GA', 'Santos, Brazil'], ['Newark, NJ', 'Jebel Ali, UAE'], ['Baltimore, MD', 'Lagos (Tin Can), Nigeria'], ['Charleston, SC', 'Mundra, India']],
  BB: [['Houston, TX', 'Santos, Brazil'], ['Houston, TX', 'Jebel Ali, UAE']],
  AIR: [['New York (JFK)', 'Dubai (DXB), UAE'], ['New York (JFK)', 'Mumbai (BOM), India'], ['Miami (MIA)', 'Bogota (BOG), Colombia'], ['Chicago (ORD)', 'Frankfurt (FRA), Germany'], ['Houston (IAH)', 'Lagos (LOS), Nigeria'], ['New York (JFK)', 'Delhi (DEL), India'], ['Miami (MIA)', 'Sao Paulo (GRU), Brazil'], ['Atlanta (ATL)', 'Johannesburg (JNB), South Africa'], ['Los Angeles (LAX)', 'Singapore (SIN)'], ['New York (JFK)', 'London (LHR), United Kingdom'], ['Chicago (ORD)', 'Tokyo (NRT), Japan'], ['Newark (EWR)', 'Riyadh (RUH), Saudi Arabia']],
  RORO: [['Baltimore, MD', 'Cotonou, Benin'], ['Jacksonville, FL', 'Lagos (Tin Can), Nigeria'], ['Baltimore, MD', 'Jebel Ali, UAE'], ['Newark, NJ', 'Tema, Ghana'], ['Jacksonville, FL', 'Bremerhaven, Germany']],
  LCL: [['Newark, NJ', 'Chennai, India'], ['Miami, FL', 'Santo Domingo, Dominican Republic'], ['Newark, NJ', 'Dubai (Jebel Ali), UAE'], ['Miami, FL', 'Kingston, Jamaica'], ['Houston, TX', 'Lima (Callao), Peru'], ['Newark, NJ', 'Karachi, Pakistan']]
};
const CARR = { FCL: ['MSC', 'Maersk', 'CMA CGM', 'Hapag-Lloyd', 'ONE', 'Evergreen', 'COSCO'], OOG: ['Maersk', 'Hapag-Lloyd', 'MSC'], BB: ['BBC Chartering', 'AAL Shipping'], AIR: ['Emirates SkyCargo', 'Qatar Airways Cargo', 'Lufthansa Cargo', 'Turkish Cargo', 'Atlas Air'], RORO: ['Grimaldi', 'Höegh Autoliners', 'Wallenius Wilhelmsen'], LCL: ['ECU Worldwide', 'Shipco Transport', 'Vanguard Logistics'] };
const CUSTOMERS = ['Global Falcons Inc.', 'Sunrise Auto Traders', 'Gulf Trading Co.', 'Andes Machinery SA', 'Caribe Foods Inc', 'Atlas Medical Supply', 'Lone Star Motors', 'Brickell Electronics', 'Keystone Tires', 'Pan-American Steel', 'Coral Gables Pharma', 'Doral Wholesale', 'Delta Agro Export', 'Everglades Marine', 'Hudson Valley Paper', 'Liberty Auto Parts', 'Garden State Plastics', 'Bayonne Chemicals', 'Empire Textiles LLC', 'Patriot Machinery', 'Summit Medical Devices', 'Atlantic Solar Supply', 'Jersey Shore Seafood', 'Tri-State Electronics', 'Meridian Furniture', 'Northstar Heavy Equipment', 'Pacific Rim Traders', 'Horizon Pharma Export', 'Crescent Food Ingredients', 'Union Steel Products'];
async function seedBulk(app, pool) {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !PW) return;
  if (!(await pool.sys("SELECT pg_try_advisory_lock(7342003) AS ok")).rows[0].ok) return;
  if ((await pool.sys("SELECT 1 FROM mgl.app_setting WHERE key = 'demo_bulk_v1'")).rowCount) return;
  if (!(await pool.sys('SELECT 1 FROM mgl.app_user WHERE lower(email) = $1', ['asha@' + D])).rowCount) return;
  let seed = 20261128; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)], between = (a, b) => a + rnd() * (b - a), r0 = v => Math.round(v), r2 = v => Math.round(v * 100) / 100;
  const owners = ['asha', 'asha', 'ravi', 'ravi', 'director.mumbai', 'maria', 'maria', 'bob', 'director.miami', 'asha', 'maria', 'ravi'];
  const jobs = []; let n = 0;
  for (const [mode, count] of Object.entries(BULK)) for (let k = 0; k < count; k++) {
    const ago = Math.floor(between(4, 360)), d = new Date(); d.setDate(d.getDate() - ago);
    jobs.push({ mode, ago, year: d.getFullYear(), owner: owners[(n + k) % owners.length], n: n++ });
  }
  jobs.sort((a, b) => b.ago - a.ago);
  const seqByYear = {};
  jobs.forEach(j => { seqByYear[j.year] = (seqByYear[j.year] || 2000) + 1; j.ref = `MGL-${j.year}-${String(seqByYear[j.year]).padStart(5, '0')}`; });
  const srv = await new Promise(ok => { const s = http.createServer(app).listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const mk = () => { let c = ''; return async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: c }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) c = sc.split(';')[0]; const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${p}: ${j.error || r.status}`); return j; }; };
  try {
    console.log('Demo data: adding 101 reporting shipments…');
    const as = {}; for (const [, user] of PEOPLE) { as[user] = mk(); await as[user]('POST', '/api/auth/login', { email: `${user}@${D}`, password: PW }); }
    const one = async j => {
      const api = as[j.owner], mode = j.mode, [pol, pod] = pick(LANES[mode]), carrier = pick(CARR[mode]), client = pick(CUSTOMERS), date = day(-j.ago);
      let equipment = [], lines = [], kg = 0, vol = '', units = 0;
      const L = (code, sec, desc, basis, q, sell, buy) => lines.push({ code, sec, desc, basis, qty: String(q), sell: String(r2(sell)), buy: String(r2(buy)), cur: 'USD', _q: q });
      if (mode === 'FCL') {
        const eq = rnd() < 0.7 ? '40HC' : '20GP', q = rnd() < 0.55 ? 1 : rnd() < 0.7 ? 2 : rnd() < 0.8 ? 3 : 4; equipment = [{ qty: q, type: EQ[eq] }]; kg = q * r0(between(9000, 22000));
        const P = Math.max(250, between(500, 1100) + (rnd() - 0.5) * 300), pup = rnd() < 0.5;
        const ofrBuy = eq === '40HC' ? between(1600, 4600) : between(1100, 3200), other = 90 + (pup ? 130 * q : 0);
        L('OFR', 'F', 'Ocean freight', 'Per container', q, ofrBuy + Math.max(40, (P - other) / q), ofrBuy);
        L('OTHC', 'O', 'Origin terminal handling', 'Per container', q, 395, 395);
        L('DOC', 'O', 'Export documentation & AES filing', 'Per shipment', 1, 125, 35);
        if (pup) L('PUP', 'O', 'Pick-up trucking to port', 'Per container', q, 650, 520);
      } else if (mode === 'OOG') {
        equipment = [{ qty: rnd() < 0.7 ? 1 : 2, type: rnd() < 0.5 ? "40' Flat Rack (40FR)" : "40' Open Top (40OT)" }]; const q = equipment[0].qty; kg = q * r0(between(15000, 30000));
        const buy = between(5200, 9800), P = between(1800, 3600) / q; L('OFR', 'F', 'Ocean freight — out of gauge', 'Per container', q, buy + P, buy); L('LASH', 'O', 'Lashing, securing & survey', 'Per shipment', 1, 950, 640);
      } else if (mode === 'BB') {
        kg = r0(between(60000, 140000)); const wm = r0(kg / 1000 * 1.3), buy = between(85, 140); L('OFR', 'F', 'Breakbulk ocean freight', 'Per W/M', wm, buy + between(40, 70), buy); L('STEV', 'O', 'Stevedoring & port charges', 'Per shipment', 1, 3200, 2600);
      } else if (mode === 'AIR') {
        kg = r0(between(180, 2400)); const buy = between(2.1, 4.2), mrg = between(0.18, 0.42); L('AFR', 'F', 'Air freight (chargeable weight)', 'Per KG', kg, buy + mrg, buy); L('SCR', 'O', 'Security screening & handling', 'Per shipment', 1, 145, 95); L('AWB', 'O', 'Air waybill & documentation', 'Per shipment', 1, 95, 25);
      } else if (mode === 'RORO') {
        units = 1 + Math.floor(rnd() * 4); equipment = []; kg = units * 1900; const buy = between(1100, 1750); L('OFR', 'F', 'RoRo ocean freight per vehicle', 'Per unit', units, buy + between(180, 360), buy); L('TITL', 'O', 'Title validation & export docs', 'Per shipment', 1, 175, 60);
      } else if (mode === 'LCL') {
        const wm = r0(between(3, 16)); vol = String(wm); kg = wm * 450; const buy = between(55, 95); L('OFR', 'F', 'LCL ocean freight', 'Per W/M', wm, buy + between(14, 26), buy); L('CFS', 'O', 'CFS receiving & handling', 'Per W/M', wm, 18, 14); L('DOC', 'O', 'Export documentation & AES filing', 'Per shipment', 1, 125, 35);
      }
      const sell = r2(lines.reduce((a, l) => a + l._q * +l.sell, 0)), buy = r2(lines.reduce((a, l) => a + l._q * +l.buy, 0)), profit = r2(sell - buy);
      const status = j.ago < 8 ? (rnd() < 0.5 ? 'Draft' : 'Sent') : rnd() < 0.7 ? 'Accepted' : rnd() < 0.55 ? 'Rejected' : 'Sent';
      const teu = equipment.reduce((a, e) => a + e.qty * (/^20/.test(e.type) ? 1 : 2), 0);
      const quote = { date, valid: day(-j.ago + 21), mode, pol, pod, carrier, currency: 'USD', status, sales: PEOPLE.find(p => p[1] === j.owner)[0], gross: String(kg), vol, pcs: units ? String(units) : '', equipment, commodity: pick(['General cargo', 'Machinery & parts', 'Auto parts', 'Foodstuff', 'Pharmaceuticals', 'Electronics', 'Building materials', 'Textiles', 'Chemicals (non-DG)']), transit: String(mode === 'AIR' ? 3 : r0(between(14, 42))), charges: lines.map(({ _q, ...l }) => l), rev: 1, revs: [] };
      await api('PUT', '/api/quotations/' + j.ref, { force: true, record: { ref: j.ref, client: { company: client, contact: 'Accounts', email: 'accounts@example.com', country: pod.split(',').pop().trim() }, quote },
        calc: { sell, buy, profit, margin: r2(profit / sell * 100), sellUSD: sell, profitUSD: profit, teu, chargeable: mode === 'AIR' ? kg : null, lines: lines.map(l => ({ qty: l._q, auto: false, amtBuy: r2(l._q * +l.buy), amtSell: r2(l._q * +l.sell) })) } });
      if (status !== 'Accepted') return;
      const etd = day(-j.ago + 10), cid = carrier.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12), bkg = (carrier.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()) + String(7000000 + j.n * 137);
      const vessel = mode === 'AIR' ? pick(['EK 9902', 'QR 8101', 'LH 8401', 'TK 6302', '5Y 8121']) : pick(['MSC ANNA', 'MAERSK KENTUCKY', 'CMA CGM TIGRIS', 'SAVANNAH EXPRESS', 'ONE APUS', 'EVER GIVEN', 'GRANDE TEXAS', 'HOEGH TRIGGER', 'BBC ORINOCO']);
      await api('PUT', '/api/bookings/' + j.ref, { force: true,
        record: { ref: j.ref, status: 'Confirmed', form: { fwd_ref: j.ref, mode, pol, pod, shipper: client, consignee: 'Consignee c/o ' + pod.split(',')[0], commodity: quote.commodity, etd, containers: equipment, carriers: [cid] }, req: { [cid]: { status: 'Confirmed', channel: pick(['EMAIL', 'EMAIL', 'API', 'PORTAL']), sent_at: day(-j.ago + 1) + 'T10:00', resp_at: day(-j.ago + 1) + 'T' + String(11 + Math.floor(rnd() * 8)).padStart(2, '0') + ':30', bkg_no: bkg, vessel, etd } }, created: day(-j.ago + 1) },
        summary: { status: 'Confirmed', mode, pol, pod, shipper: client, consignee: 'Consignee c/o ' + pod.split(',')[0], commodity: quote.commodity, etd, teu, units, gross_kg: kg, quote_no: j.ref + '-Q1', confirmed_carrier: carrier, carrier_booking_no: bkg,
          requests: [{ carrierId: cid, carrierName: carrier, channel: 'EMAIL', status: 'Confirmed', sent_at: day(-j.ago + 1) + 'T10:00', resp_at: day(-j.ago + 1) + 'T15:30', bkg_no: bkg, vessel }] } });
      if (j.ago < 18) return;
      const idate = day(-j.ago + 12), terms = pick(['Due on receipt', 'Net 15', 'Net 30']), due = day(-j.ago + 12 + ({ 'Due on receipt': 0, 'Net 15': 15, 'Net 30': 30 })[terms]);
      const paid = j.ago > 70 ? rnd() < 0.93 : j.ago > 40 ? rnd() < 0.6 : rnd() < 0.25, st = paid ? 'Paid' : 'Sent', no = j.ref.replace(/-/g, '');
      const inv = { id: 'demo-inv-' + j.ref, inv_no: no, type: 'Invoice', status: st, ref: j.ref, date: idate, due, terms, currency: 'USD', tax_rate: 0,
        bill_to: { company: client, contact: 'Accounts' }, ship_to: { company: 'Consignee c/o ' + pod.split(',')[0], place: pod }, ship: { mode, carrier, booking_no: bkg, pol, pod, etd, vessel, sales_rep: quote.sales },
        lines: lines.map((l, k) => ({ id: 'l' + k, code: l.code, sec: l.sec, desc: l.desc, qty: l._q, rate: +l.sell, cost: +l.buy, cur: 'USD', amount: r2(l._q * +l.sell) })),
        display: { mode: rnd() < 0.8 ? 'breakup' : 'lumpsum', qtyRate: true, ship: true, bank: true, sections: true }, recipients: [{ email: 'accounts@example.com', name: 'Accounts', role: 'to', on: true }], attachments: [], qb: {},
        payments: paid ? [{ date: day(-j.ago + 12 + Math.floor(between(3, 38))), method: pick(['Wire transfer', 'ACH', 'Check']), ref: 'PMT-' + no.slice(-5), amount: sell }] : [], events: [{ status: st, at: new Date().toISOString(), note: 'Demo' }], sent_at: idate + 'T12:00:00Z',
        totals: { subtotal: sell, tax: 0, total: sell, paid: paid ? sell : 0, balance: paid ? 0 : sell, cost: buy, profit }, total: sell, balance: paid ? 0 : sell };
      await api('POST', '/api/invoices/bulk', { versions: {}, records: [inv] });
    };
    // run the people in parallel (each person's jobs in order)
    const byOwner = {}; jobs.forEach(j => (byOwner[j.owner] = byOwner[j.owner] || []).push(j));
    await Promise.all(Object.values(byOwner).map(async L => { for (const j of L) await one(j); }));
    const adm = mk(); await adm('POST', '/api/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    await adm('PUT', '/api/mis/targets', { items: Array.from({ length: 15 }, (_, k) => { const d = new Date(); d.setMonth(d.getMonth() - 12 + k); const p = d.toISOString().slice(0, 7); return [['revenue', 38000], ['gp', 6500], ['margin', 15], ['win_rate', 65], ['bookings', 6]].map(([metric, value]) => ({ period: p, metric, value })); }).flat() });
    await pool.sys(`INSERT INTO mgl.app_setting (key, value) VALUES ('demo_bulk_v1', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), shipments: jobs.length })]);
    console.log('Demo data: reporting shipments ready');
  } finally { srv.close(); }
}

/* ---------- CRM: customers + vendor network (runs once, marker demo_crm_v1) ---------- */
async function seedCrm(app, pool) {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !PW) return;
  if (!(await pool.sys("SELECT pg_try_advisory_lock(7342004) AS ok")).rows[0].ok) return;
  if ((await pool.sys("SELECT 1 FROM mgl.app_setting WHERE key = 'demo_crm_v1'")).rowCount) return;
  if (!(await pool.sys('SELECT 1 FROM mgl.app_user WHERE lower(email) = $1', ['asha@' + D])).rowCount) return;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
  const people = ['Asha Kulkarni', 'Ravi Shah', 'Maria Lopez', 'Bob Turner', 'Priya Nair', 'Carlos Mendez'];
  const cities = { 'United States': ['Newark, NJ', 'Edison, NJ', 'Secaucus, NJ', 'Miami, FL', 'Doral, FL', 'Houston, TX', 'Charlotte, NC', 'Atlanta, GA'] };
  const iso = d => d.toISOString();
  const orgs = [];
  CUSTOMERS.forEach((name, i) => { const [city, st] = pick(cities['United States']).split(', '); orgs.push({ name, types: ['CUSTOMER'], status: i < 24 ? 'Active' : 'Prospect', rating: 3 + Math.floor(rnd() * 3), owner: pick(people), city, state: st, country: 'United States', terms: pick(['Due on receipt', 'Net 15', 'Net 30']), modes: ['FCL', 'AIR'], email: 'shipping@' + name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14) + '.example', contacts: [{ id: 'c1', name: pick(['John Miller', 'Sarah Chen', 'Ahmed Khan', 'Laura Gomez', 'David Park', 'Nina Shah']), title: 'Logistics Manager', email: 'logistics@' + name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14) + '.example', primary: true }] }); });
  const V = [['MSC Mediterranean Shipping', 'CARRIER', 'Geneva', 'Switzerland'], ['Maersk Line', 'CARRIER', 'Copenhagen', 'Denmark'], ['CMA CGM', 'CARRIER', 'Marseille', 'France'], ['Hapag-Lloyd', 'CARRIER', 'Hamburg', 'Germany'], ['Emirates SkyCargo', 'AIRLINE', 'Dubai', 'United Arab Emirates'], ['Qatar Airways Cargo', 'AIRLINE', 'Doha', 'Qatar'], ['Grimaldi Lines', 'CARRIER', 'Naples', 'Italy'],
    ['Garden State Trucking', 'TRUCKER', 'Elizabeth, NJ', 'United States'], ['Lone Star Drayage', 'TRUCKER', 'Houston, TX', 'United States'], ['Sunshine Cartage', 'TRUCKER', 'Miami, FL', 'United States'], ['Port Newark CFS', 'WAREHOUSE', 'Newark, NJ', 'United States'], ['Gulf Agency Dubai', 'AGENT', 'Dubai', 'United Arab Emirates'], ['Mumbai Freight Partners', 'AGENT', 'Mumbai', 'India'],
    ['Lagos Clearing & Forwarding', 'AGENT', 'Lagos', 'Nigeria'], ['Santos Logistica', 'AGENT', 'Santos', 'Brazil'], ['Atlantic Customs Brokers', 'BROKER', 'Jamaica, NY', 'United States'], ['Harbor Marine Insurance', 'INSURER', 'New York, NY', 'United States'], ['ECU Worldwide', 'NVOCC', 'Edison, NJ', 'United States']];
  V.forEach(([name, t, cityst, country], i) => { const [city, st] = cityst.split(', '); const exp = new Date(); exp.setDate(exp.getDate() + (i % 5 === 0 ? 20 : i % 7 === 0 ? -10 : 200)); orgs.push({ name, types: [t], status: 'Active', rating: 3 + Math.floor(rnd() * 3), owner: pick(people), city, state: st || null, country, modes: t === 'AIRLINE' ? ['AIR'] : ['FCL', 'LCL'], comp: ['TRUCKER', 'WAREHOUSE', 'BROKER'].includes(t) ? { insurance_exp: exp.toISOString().slice(0, 10), insurance_amount: 1000000, w9: true, ctpat: rnd() < 0.6 } : {}, contacts: [{ id: 'c1', name: pick(['Ops Desk', 'Pricing Team', 'Customer Service']), email: 'ops@' + name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14) + '.example', primary: true }] }); });
  orgs.forEach((o, i) => { o.id = 'demo-org-' + (i + 1); o.acts = Array.from({ length: 2 + Math.floor(rnd() * 5) }, (_, k) => { const d = new Date(); d.setDate(d.getDate() - Math.floor(rnd() * 120)); const t = pick(['Call', 'Email', 'Meeting', 'Note', 'Task']); return { id: 'a' + k, type: t, subject: t === 'Task' ? pick(['Send rate sheet', 'Renew insurance certificate', 'Follow up on quote', 'Collect W-9']) : pick(['Rate request', 'Booking follow-up', 'Service review', 'Quarterly business review', 'New lane enquiry']), at: iso(d), due: t === 'Task' ? iso(new Date(d.getTime() + 7 * 864e5)).slice(0, 10) : null, done: t !== 'Task' || rnd() < 0.7, by: o.owner }; }); o.created = iso(new Date(Date.now() - (30 + Math.floor(rnd() * 300)) * 864e5)); });
  const srv = await new Promise(ok => { const s = http.createServer(app).listen(0, '127.0.0.1', () => ok(s)); });
  try {
    let c = ''; const api = async (m, p, b) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method: m, headers: { 'Content-Type': 'application/json', Cookie: c }, body: JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc) c = sc.split(';')[0]; if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
    await api('POST', '/api/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    await api('POST', '/api/crm/orgs/bulk', { records: orgs, versions: {} });
    await pool.sys(`INSERT INTO mgl.app_setting (key, value) VALUES ('demo_crm_v1', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), orgs: orgs.length })]);
    console.log('Demo data: CRM ready (' + orgs.length + ' companies)');
  } finally { srv.close(); }
}
/* ---------- US trucking + import shipments (runs once, marker demo_trk_imp_v1) ---------- */
async function seedTruckImport(app, pool) {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !PW) return;
  if (!(await pool.sys("SELECT pg_try_advisory_lock(7342005) AS ok")).rows[0].ok) return;
  if ((await pool.sys("SELECT 1 FROM mgl.app_setting WHERE key = 'demo_trk_imp_v1'")).rowCount) return;
  if (!(await pool.sys('SELECT 1 FROM mgl.app_user WHERE lower(email) = $1', ['asha@' + D])).rowCount) return;
  let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)], between = (a, b) => a + rnd() * (b - a), r0 = v => Math.round(v), r2 = v => Math.round(v * 100) / 100;
  const TRUCK = [['Doral, FL 33166', 'Atlanta, GA 30336', 662, 'FTL — Full truckload', "53' Dry van"], ['Newark, NJ 07114', 'Philadelphia, PA 19153', 95, 'FTL — Full truckload', "53' Dry van"],
    ['Port Newark, NJ (APM Terminal)', 'Edison, NJ 08817', 25, 'Drayage — port / rail container', "40' Container on chassis"], ['Houston, TX 77029', 'Dallas, TX 75212', 240, 'FTL — Full truckload', "53' Reefer"],
    ['Savannah, GA (Garden City Terminal)', 'Charlotte, NC 28208', 250, 'Drayage — port / rail container', "40' Container on chassis"], ['Miami, FL 33122', 'Orlando, FL 32824', 235, 'LTL — Less than truckload', "53' Dry van"],
    ['Port Everglades, FL', 'Doral, FL 33178', 30, 'Drayage — port / rail container', "20' Container on chassis"], ['Newark, NJ 07105', 'Boston, MA 02128', 220, 'FTL — Full truckload', "53' Dry van"],
    ['Houston, TX 77015', 'New Orleans, LA 70123', 350, 'Flatbed / heavy haul', "48' Flatbed"], ['Jacksonville, FL 32226', 'Tampa, FL 33619', 200, 'FTL — Full truckload', "53' Dry van"]];
  const IMP = { FCL: [['Shanghai (CNSHA), China', 'Newark, NJ'], ['Ningbo (CNNGB), China', 'Savannah, GA'], ['Nhava Sheva (INNSA), India', 'Newark, NJ'], ['Rotterdam (NLRTM), Netherlands', 'Houston, TX'], ['Busan (KRPUS), South Korea', 'Savannah, GA'], ['Cartagena (COCTG), Colombia', 'Miami, FL']],
    AIR: [['Frankfurt (FRA), Germany', 'New York (JFK)'], ['Shanghai (PVG), China', 'Miami (MIA)'], ['Delhi (DEL), India', 'New York (JFK)']], LCL: [['Shenzhen (CNSZX), China', 'Miami, FL'], ['Mundra (INMUN), India', 'Newark, NJ']] };
  const TRK = ['J.B. Hunt', 'Schneider', 'Landstar', 'Garden State Trucking', 'Sunshine Cartage', 'Lone Star Drayage'], IMPC = { FCL: ['MSC', 'Maersk', 'CMA CGM', 'COSCO', 'ONE'], AIR: ['Lufthansa Cargo', 'Emirates SkyCargo', 'Qatar Airways Cargo'], LCL: ['ECU Worldwide', 'Shipco Transport'] };
  const owners = ['asha', 'ravi', 'maria', 'bob', 'director.miami', 'asha', 'maria', 'ravi'];
  const jobs = []; let n = 0;
  const add = (kind, mode, count) => { for (let k = 0; k < count; k++) { const ago = Math.floor(between(4, 330)), d = new Date(); d.setDate(d.getDate() - ago); jobs.push({ kind, mode, ago, year: d.getFullYear(), owner: owners[n % owners.length], n: n++ }); } };
  add('TRUCK', 'TRUCK', 24); add('IMP', 'FCL', 12); add('IMP', 'AIR', 5); add('IMP', 'LCL', 3);
  jobs.sort((a, b) => b.ago - a.ago); const seq = {};
  jobs.forEach(j => { seq[j.year] = (seq[j.year] || 3000) + 1; j.ref = `MGL-${j.year}-${String(seq[j.year]).padStart(5, '0')}`; });
  const srv = await new Promise(ok => { const s = http.createServer(app).listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const mk = () => { let c = ''; return async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: c }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) c = sc.split(';')[0]; const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${p}: ${j.error || r.status}`); return j; }; };
  try {
    console.log(`Demo data: adding ${jobs.length} trucking / import shipments…`);
    const as = {}; for (const [, user] of PEOPLE) { as[user] = mk(); await as[user]('POST', '/api/auth/login', { email: `${user}@${D}`, password: PW }); }
    const one = async j => {
      const api = as[j.owner], date = day(-j.ago), lines = [], L = (code, sec, desc, basis, q, sell, buy) => lines.push({ code, sec, desc, basis, qty: String(q), sell: String(r2(sell)), buy: String(r2(buy)), cur: 'USD', _q: q });
      let quote, client = pick(CUSTOMERS), carrier, pol, pod, equipment = [], kg = 0, form;
      if (j.kind === 'TRUCK') {
        const [a, b, miles, scope, eq] = pick(TRUCK), q = /Dray/.test(scope) && rnd() < 0.4 ? 2 : 1; pol = a; pod = b; carrier = pick(TRK); equipment = [{ qty: q, type: eq }]; kg = q * r0(between(8000, 19000));
        const lhBuy = /Dray/.test(scope) ? between(380, 650) : Math.max(450, miles * between(2.1, 2.7)), lhSell = lhBuy * between(1.13, 1.22), basis = /Dray/.test(scope) ? 'Per container' : 'Per truck';
        L('LH', 'F', 'Line haul (trucking)', basis, q, lhSell, lhBuy); L('FSCT', 'F', 'Fuel surcharge (trucking)', basis, q, lhSell * 0.14, lhBuy * 0.14);
        if (/Dray/.test(scope)) { L('PIER', 'O', 'Pier pass / clean truck fee', 'Per container', q, 75, 75); L('CHAS', 'F', 'Chassis rental', 'Per day', q * 2, 45, 32); }
        if (/LTL/.test(scope)) L('LIFT', 'D', 'Liftgate at delivery', 'Per shipment', 1, 95, 65);
        if (/Flat/.test(scope)) L('TOLL', 'F', 'Tolls / scale tickets', 'Lump sum', 1, 120, 120);
        if (rnd() < 0.25) L('DETD', 'D', 'Detention at delivery (after free time)', 'Per hour', 2, 85, 65);
        quote = { mode: 'TRUCK', scope, miles: String(miles), transit: String(Math.max(1, Math.ceil(miles / 500))), free_o: '2', free_d: '2', receipt: pol, delivery: pod };
        form = { mode: 'TRUCK', move_type: scope, truck: equipment.map(e => ({ ...e, miles: String(miles) })), dep_date: day(-j.ago + 3) };
      } else {
        const mode = j.mode; [pol, pod] = pick(IMP[mode]); carrier = pick(IMPC[mode]);
        if (mode === 'FCL') { const q = rnd() < 0.6 ? 1 : 2, eq = rnd() < 0.7 ? '40HC' : '20GP'; equipment = [{ qty: q, type: EQ[eq] }]; kg = q * r0(between(9000, 21000));
          const ofr = eq === '40HC' ? between(1800, 4200) : between(1200, 2900); L('OFR', 'F', 'Ocean freight', 'Per container', q, ofr + between(250, 520), ofr);
          L('DTHC', 'D', 'Destination terminal handling', 'Per container', q, 450, 450); L('DO', 'D', 'Delivery order / release', 'Per B/L', 1, 85, 50); L('DEL', 'D', 'Delivery trucking (drayage)', 'Per container', q, between(650, 900), between(480, 600));
        } else if (mode === 'AIR') { kg = r0(between(250, 1800)); const b = between(2.6, 4.8); L('AFR', 'F', 'Air freight (chargeable weight)', 'Per KG', kg, b + between(0.25, 0.5), b); L('DHC', 'D', 'Destination airport handling', 'Per shipment', 1, 165, 120);
        } else { const wm = r0(between(4, 14)); kg = wm * 420; const b = between(60, 105); L('OFR', 'F', 'LCL ocean freight', 'Per W/M', wm, b + between(18, 30), b); L('CFSD', 'D', 'Destination CFS / devanning', 'Per W/M', wm, 28, 20); L('DO', 'D', 'Delivery order / release', 'Per B/L', 1, 85, 50); }
        if (mode !== 'AIR') L('ISF', 'D', 'ISF 10+2 filing', 'Per shipment', 1, 75, 30);
        L('CCI', 'D', 'Import customs clearance', 'Per shipment', 1, 175, 85); L('CBOND', 'D', 'Customs bond (single entry)', 'Per shipment', 1, 85, 50);
        quote = { mode, dir: 'Import', scope: mode === 'AIR' ? 'Airport to Door' : mode === 'LCL' ? 'CFS to Door' : 'Port to Door (CY/SD)', incoterm: pick(['FOB', 'EXW', 'FCA']), transit: String(mode === 'AIR' ? 3 : r0(between(18, 38))), free_d: mode === 'AIR' ? '' : '7' };
        form = { mode: mode === 'LCL' ? 'FCL' : mode, dir: 'Import', containers: equipment };
      }
      const sell = r2(lines.reduce((a, l) => a + l._q * +l.sell, 0)), buy = r2(lines.reduce((a, l) => a + l._q * +l.buy, 0)), profit = r2(sell - buy);
      const status = j.ago < 8 ? (rnd() < 0.5 ? 'Draft' : 'Sent') : rnd() < 0.72 ? 'Accepted' : rnd() < 0.55 ? 'Rejected' : 'Sent';
      const teu = j.kind === 'TRUCK' ? 0 : equipment.reduce((a, e) => a + e.qty * (/^20/.test(e.type) ? 1 : 2), 0), sales = PEOPLE.find(p => p[1] === j.owner)[0];
      Object.assign(quote, { date, valid: day(-j.ago + (j.kind === 'TRUCK' ? 7 : 14)), pol, pod, carrier, currency: 'USD', status, sales, gross: String(kg), equipment, charges: lines.map(({ _q, ...l }) => l), commodity: pick(['General cargo', 'Retail goods on pallets', 'Furniture', 'Auto parts', 'Electronics', 'Foodstuff (dry)', 'Machinery & parts', 'Textiles']), rev: 1 });
      await api('PUT', '/api/quotations/' + j.ref, { force: true, record: { ref: j.ref, client: { company: client, contact: 'Accounts', email: 'accounts@example.com', country: 'United States' }, quote },
        calc: { sell, buy, profit, margin: r2(profit / sell * 100), sellUSD: sell, profitUSD: profit, teu, chargeable: j.mode === 'AIR' ? kg : null, lines: lines.map(l => ({ qty: l._q, auto: false, amtBuy: r2(l._q * +l.buy), amtSell: r2(l._q * +l.sell) })) } });
      if (status !== 'Accepted') return;
      const etd = day(-j.ago + (j.kind === 'TRUCK' ? 3 : 10)), cid = carrier.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12), bkg = j.kind === 'TRUCK' ? 'LT' + String(500000 + j.n * 71) : carrier.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() + String(8000000 + j.n * 131);
      await api('PUT', '/api/bookings/' + j.ref, { force: true,
        record: { ref: j.ref, status: 'Confirmed', form: { fwd_ref: j.ref, pol, pod, receipt: pol, delivery: pod, shipper: j.kind === 'TRUCK' ? client : 'Overseas supplier c/o ' + pol.split(',')[0], consignee: j.kind === 'TRUCK' ? 'Receiver c/o ' + pod.split(',')[0] : client, etd, carriers: [cid], cargo: [{ desc: quote.commodity, gross: String(kg), wunit: 'KG' }], ...form }, req: { [cid]: { status: 'Confirmed', channel: 'EMAIL', sent_at: day(-j.ago + 1) + 'T10:00', resp_at: day(-j.ago + 1) + 'T14:00', bkg_no: bkg, etd } } },
        summary: { status: 'Confirmed', mode: form.mode, dir: form.dir || 'Domestic', pol, pod, shipper: client, commodity: quote.commodity, etd, teu, units: equipment.reduce((a, e) => a + e.qty, 0), gross_kg: kg, quote_no: j.ref + '-Q1', confirmed_carrier: carrier, carrier_booking_no: bkg,
          requests: [{ carrierId: cid, carrierName: carrier, channel: 'EMAIL', status: 'Confirmed', sent_at: day(-j.ago + 1) + 'T10:00', resp_at: day(-j.ago + 1) + 'T14:00', bkg_no: bkg }] } });
      if (j.ago < 14) return;
      const idate = day(-j.ago + (j.kind === 'TRUCK' ? 5 : 12)), terms = pick(['Due on receipt', 'Net 15', 'Net 30']), due = day(-j.ago + (j.kind === 'TRUCK' ? 5 : 12) + ({ 'Due on receipt': 0, 'Net 15': 15, 'Net 30': 30 })[terms]);
      const paid = j.ago > 70 ? rnd() < 0.93 : j.ago > 40 ? rnd() < 0.6 : rnd() < 0.25, st = paid ? 'Paid' : 'Sent', no = j.ref.replace(/-/g, '');
      const inv = { id: 'demo-inv-' + j.ref, inv_no: no, type: 'Invoice', status: st, ref: j.ref, date: idate, due, terms, currency: 'USD', tax_rate: 0,
        bill_to: { company: client, contact: 'Accounts' }, ship_to: { company: client, place: pod }, ship: { mode: j.kind === 'TRUCK' ? `Trucking (USA) · ${quote.miles} miles` : `${j.mode} · Import`, carrier, booking_no: bkg, pol, pod, etd, sales_rep: sales },
        lines: lines.map((l, k) => ({ id: 'l' + k, code: l.code, sec: l.sec, desc: l.desc, qty: l._q, rate: +l.sell, cost: +l.buy, cur: 'USD', amount: r2(l._q * +l.sell) })),
        display: { mode: 'breakup', qtyRate: true, ship: true, bank: true, sections: true }, recipients: [{ email: 'accounts@example.com', name: 'Accounts', role: 'to', on: true }], attachments: [], qb: {},
        payments: paid ? [{ date: day(-j.ago + 14 + Math.floor(between(3, 35))), method: pick(['Wire transfer', 'ACH', 'Check']), ref: 'PMT-' + no.slice(-5), amount: sell }] : [], events: [{ status: st, at: new Date().toISOString(), note: 'Demo' }], sent_at: idate + 'T12:00:00Z',
        totals: { subtotal: sell, tax: 0, total: sell, paid: paid ? sell : 0, balance: paid ? 0 : sell, cost: buy, profit }, total: sell, balance: paid ? 0 : sell };
      await api('POST', '/api/invoices/bulk', { versions: {}, records: [inv] });
    };
    const byOwner = {}; jobs.forEach(j => (byOwner[j.owner] = byOwner[j.owner] || []).push(j));
    await Promise.all(Object.values(byOwner).map(async L => { for (const j of L) await one(j); }));
    await pool.sys(`INSERT INTO mgl.app_setting (key, value) VALUES ('demo_trk_imp_v1', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), shipments: jobs.length })]);
    console.log('Demo data: trucking / import shipments ready');
  } finally { srv.close(); }
}

/* ---------- sample quote with carrier options (MSC proposed, Maersk + OOCL alternatives) — marker demo_carrier_opts_v1 ---------- */
async function seedCarrierOptions(app, pool) {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !PW) return;
  if ((await pool.sys("SELECT 1 FROM mgl.app_setting WHERE key = 'demo_carrier_opts_v2'")).rowCount) return;
  if (!(await pool.sys('SELECT 1 FROM mgl.app_user WHERE lower(email) = $1', ['asha@' + D])).rowCount) return;
  if (!(await pool.sys("SELECT pg_try_advisory_lock(7342007) AS ok")).rows[0].ok) return;
  const rec = {"ref": "MGL-2026-04001", "client": {"addr": "Office 1204, JAFZA One, Jebel Ali Free Zone, Dubai, UAE", "email": "ahmed@gulfstartrading.ae", "phone": "+971 4 555 0142", "terms": "Net 30", "company": "Gulf Star Trading LLC", "contact": "Ahmed Al Mansoori"}, "quote": {"hs": "8708.99", "dir": "Export", "pcs": "40", "pod": "Jebel Ali (AEJEA)", "pol": "Miami, FL (USMIA)", "rev": 1, "vol": "130", "date": "2026-11-29", "mode": "FCL", "gross": "36000", "notes": "Each carrier option is priced separately; please confirm the option you prefer when accepting.", "ready": "2026-12-03", "sales": "Asha Kulkarni", "scope": "Port to Port (CY/CY)", "terms": [{"t": "Rates are valid until the date shown and subject to space and equipment availability at the time of booking.", "on": true}, {"t": "Rates are subject to carrier GRI, PSS, bunker and currency adjustments unless stated as fixed.", "on": true}, {"t": "Rates exclude duties, taxes, inspections, storage, demurrage and detention unless itemised above.", "on": true}, {"t": "Free time as stated; thereafter carrier and terminal tariffs apply at cost.", "on": true}, {"t": "Cargo insurance is not included unless quoted. We strongly recommend all-risk cover.", "on": true}, {"t": "Overweight, out-of-gauge and dangerous goods are subject to carrier acceptance and may attract surcharges.", "on": true}, {"t": "Air freight is charged on the greater of actual or volumetric weight (1 CBM = 167 kg).", "on": true}, {"t": "All services are provided subject to our standard terms and conditions of service, available on request.", "on": true}], "valid": "2026-12-20", "free_d": "14", "free_o": "5", "status": "Sent", "carrier": "MSC", "charges": [{"buy": "325", "cur": "USD", "qty": "", "sec": "O", "code": "OTHC", "desc": "Origin terminal handling (THC)", "sell": "395", "basis": "Per container"}, {"buy": "45", "cur": "USD", "qty": "", "sec": "O", "code": "DOC", "desc": "Export documentation fee", "sell": "85", "basis": "Per B/L"}, {"buy": "25", "cur": "USD", "qty": "", "sec": "O", "code": "AES", "desc": "AES / EEI export filing", "sell": "45", "basis": "Per shipment"}, {"buy": "15", "cur": "USD", "qty": "", "sec": "O", "code": "ISPS", "desc": "ISPS / port security", "sell": "20", "basis": "Per container"}, {"buy": "10", "cur": "USD", "qty": "", "sec": "O", "code": "SEAL", "desc": "Seal fee", "sell": "15", "basis": "Per container"}, {"buy": "20", "cur": "USD", "qty": "", "sec": "O", "code": "VGM", "desc": "VGM / weighing", "sell": "35", "basis": "Per container"}, {"buy": "2450", "cur": "USD", "qty": "", "sec": "F", "code": "OFR", "desc": "Ocean freight", "sell": "2895", "basis": "Per container"}, {"buy": "310", "cur": "USD", "qty": "", "sec": "F", "code": "BAF", "desc": "Bunker adjustment (BAF)", "sell": "365", "basis": "Per container"}], "options": [{"note": "Space confirmed on first sailing", "free_d": "14", "carrier": "MSC", "service": "Direct — MSC Gulf Express", "transit": "24", "sailings": [{"eta": "2026-12-31", "etd": "2026-12-07", "cutoff": "2026-12-04", "vessel": "MSC ANNA", "voyage": "FA647W"}, {"eta": "2027-01-07", "etd": "2026-12-14", "cutoff": "2026-12-11", "vessel": "MSC GULSUN", "voyage": "FA648W"}]}, {"note": "Weekly service, fixed-day sailings", "free_d": "10", "carrier": "Maersk", "charges": [{"buy": "340", "cur": "USD", "qty": "", "sec": "O", "code": "OTHC", "desc": "Origin terminal handling (THC)", "sell": "410", "basis": "Per container"}, {"buy": "50", "cur": "USD", "qty": "", "sec": "O", "code": "DOC", "desc": "Export documentation fee", "sell": "95", "basis": "Per B/L"}, {"buy": "25", "cur": "USD", "qty": "", "sec": "O", "code": "AES", "desc": "AES / EEI export filing", "sell": "45", "basis": "Per shipment"}, {"buy": "15", "cur": "USD", "qty": "", "sec": "O", "code": "ISPS", "desc": "ISPS / port security", "sell": "20", "basis": "Per container"}, {"buy": "10", "cur": "USD", "qty": "", "sec": "O", "code": "SEAL", "desc": "Seal fee", "sell": "15", "basis": "Per container"}, {"buy": "20", "cur": "USD", "qty": "", "sec": "O", "code": "VGM", "desc": "VGM / weighing", "sell": "35", "basis": "Per container"}, {"buy": "2620", "cur": "USD", "qty": "", "sec": "F", "code": "OFR", "desc": "Ocean freight", "sell": "3050", "basis": "Per container"}, {"buy": "330", "cur": "USD", "qty": "", "sec": "F", "code": "BAF", "desc": "Bunker adjustment (BAF)", "sell": "390", "basis": "Per container"}], "service": "T/S via Algeciras", "transit": "30", "sailings": [{"eta": "2027-01-07", "etd": "2026-12-08", "cutoff": "2026-12-05", "vessel": "MAERSK KENSINGTON", "voyage": "251E"}, {"eta": "2027-01-14", "etd": "2026-12-15", "cutoff": "2026-12-12", "vessel": "MAERSK KOLKATA", "voyage": "252E"}]}, {"note": "Lowest rate, longer transit", "free_d": "14", "carrier": "OOCL", "charges": [{"buy": "315", "cur": "USD", "qty": "", "sec": "O", "code": "OTHC", "desc": "Origin terminal handling (THC)", "sell": "380", "basis": "Per container"}, {"buy": "40", "cur": "USD", "qty": "", "sec": "O", "code": "DOC", "desc": "Export documentation fee", "sell": "75", "basis": "Per B/L"}, {"buy": "25", "cur": "USD", "qty": "", "sec": "O", "code": "AES", "desc": "AES / EEI export filing", "sell": "45", "basis": "Per shipment"}, {"buy": "15", "cur": "USD", "qty": "", "sec": "O", "code": "ISPS", "desc": "ISPS / port security", "sell": "20", "basis": "Per container"}, {"buy": "10", "cur": "USD", "qty": "", "sec": "O", "code": "SEAL", "desc": "Seal fee", "sell": "15", "basis": "Per container"}, {"buy": "20", "cur": "USD", "qty": "", "sec": "O", "code": "VGM", "desc": "VGM / weighing", "sell": "30", "basis": "Per container"}, {"buy": "2330", "cur": "USD", "qty": "", "sec": "F", "code": "OFR", "desc": "Ocean freight", "sell": "2740", "basis": "Per container"}, {"buy": "295", "cur": "USD", "qty": "", "sec": "F", "code": "BAF", "desc": "Bunker adjustment (BAF)", "sell": "345", "basis": "Per container"}], "service": "T/S via Colombo", "transit": "33", "sailings": [{"eta": "2027-01-08", "etd": "2026-12-06", "cutoff": "2026-12-03", "vessel": "OOCL MIAMI", "voyage": "068E"}, {"eta": "2027-01-15", "etd": "2026-12-13", "cutoff": "2026-12-10", "vessel": "OOCL GENOA", "voyage": "069E"}]}], "routing": "Direct", "transit": "24", "currency": "USD", "incoterm": "FOB", "commodity": "Auto parts (new), palletised", "equipment": [{"qty": "2", "type": "40' High Cube (40HC)"}], "frequency": "Weekly", "rate_type": "Spot", "inco_place": "Miami, FL"}};
  const srv = await new Promise(ok => { const s = http.createServer(app).listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`; let ck = '';
  const call = async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: ck }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0]; const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${p}: ${j.error || r.status}`); return j; };
  try {
    await call('POST', '/api/auth/login', { email: 'asha@' + D, password: PW });
    const today = new Date().toISOString().slice(0, 10); rec.quote.date = today;
    await call('PUT', '/api/quotations/' + rec.ref, { force: true, record: rec, calc: { sell: 7580, buy: 6330, profit: 1250, margin: 16.49, sellUSD: 7580, profitUSD: 1250, teu: 4, lines: [] } });
    await pool.sys(`INSERT INTO mgl.app_setting (key, value) VALUES ('demo_carrier_opts_v2', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({ at: new Date().toISOString(), ref: rec.ref })]);
    console.log('Demo data: sample quote ' + rec.ref + ' with MSC / Maersk / OOCL options ready');
  } finally { srv.close(); }
}

module.exports = { seed, seedBulk, seedCrm, seedTruckImport, seedCarrierOptions, PEOPLE, PW, DOMAIN: D };
