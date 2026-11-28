/* Demo company for presentations (DEMO_SEED=1). Runs once: skipped when the demo users already exist.
 * Everything is created through the real API as the real users, so ownership, teams and security are genuine.
 * Fictional customers and references only. */
'use strict';
const http = require('http');
const PW = process.env.DEMO_PASSWORD || 'MglDemo-2026';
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
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return;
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
module.exports = { seed, PEOPLE, PW, DOMAIN: D };
