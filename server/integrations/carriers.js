/* Carrier booking APIs (DCSA Booking 2.0) and INTTRA (e2open) — addresses and tokens come from
 * API & Integrations (or CARRIER_API_<ID>_URL / _TOKEN and INTTRA_API_* in the .env). */
'use strict';
module.exports = function carriers(app, { pool, CFG, wrap }) {
app.post('/api/bookings/:ref/submit', wrap(async (req, res) => {
  const ref = req.params.ref, { carrierId, channel, payload } = req.body || {};
  if (!carrierId || !payload) return res.status(400).json({ error: 'carrierId and payload are required' });
  const key = String(carrierId).toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const ck = CFG.carrierKey(carrierId), section = channel === 'INTTRA' ? 'inttra' : 'carrier.' + ck;
  const url = channel === 'INTTRA' ? await CFG.get('inttra.url') : await CFG.get(`carrier.${ck}.url`);
  const token = channel === 'INTTRA' ? await CFG.get('inttra.token') : await CFG.get(`carrier.${ck}.token`);
  const body = JSON.parse(JSON.stringify(payload)); delete body._mgl;
  if (!url) {
    await pool.query('INSERT INTO mgl.booking_message (mgl_ref, carrier_id, channel, status, payload, error, actor) VALUES ($1,$2,$3,$4,$5,$6,$7)', [ref, carrierId, channel || 'DCSA', 'NOT_CONFIGURED', JSON.stringify(body), 'No API URL configured', req.user]);
    return res.status(501).json({ error: `The ${channel === 'INTTRA' ? 'INTTRA' : carrierId} API is not set up yet — Management: API & Integrations → ${channel === 'INTTRA' ? 'INTTRA' : 'Carrier APIs'}`, payload: body });
  }
  let r, j = {}, err = null;
  try { r = await fetch(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); j = await r.json().catch(() => ({})); if (!r.ok) err = String(j.message || j.errors?.[0]?.message || ('HTTP ' + r.status)).slice(0, 300); }
  catch (e) { err = `Could not reach the ${channel === 'INTTRA' ? 'INTTRA' : 'carrier'} API (${e.cause?.code || e.cause?.message || e.message})`; }
  CFG.status(section, !err, err || 'Booking accepted');
  const extId = j.carrierBookingRequestReference || j.carrierBookingReference || j.bookingReference || null;
  await pool.query('INSERT INTO mgl.booking_message (mgl_ref, carrier_id, channel, status, external_id, payload, error, actor) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [ref, carrierId, channel || 'DCSA', err ? 'FAILED' : 'ACCEPTED', extId, JSON.stringify(body), err, req.user]);
  if (err) return res.status(502).json({ error: err });
  res.json({ ok: true, carrierBookingNo: j.carrierBookingReference || null, requestReference: extId });
}));
/* INTTRA (e2open) shipping-instruction submission */
app.post('/api/bl/:id/inttra', wrap(async (req, res) => {
  const url = await CFG.get('inttra.url'), token = await CFG.get('inttra.token');
  if (!url || !token) return res.status(501).json({ error: 'INTTRA is not set up yet — Management: API & Integrations → INTTRA' });
  const r = await fetch(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ requestor: (await CFG.get('inttra.company_id')) || null, reference: req.params.id, si: req.body?.si, containers: req.body?.containers }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { CFG.status('inttra', false, 'INTTRA returned ' + r.status);   // only INTTRA's own error text, never the raw response
    const why = [j.message, ...(Array.isArray(j.errors) ? j.errors.map(e => e?.message || e?.description) : [])].filter(x => typeof x === 'string').join(' · ').slice(0, 300);
    return res.status(502).json({ error: 'INTTRA returned ' + r.status + (why ? ': ' + why : '') }); }
  CFG.status('inttra', true, 'Shipping instruction accepted');
  const ref = j.siId || j.reference || j.id || null;
  await pool.query('INSERT INTO mgl.audit_log (mgl_ref, action, detail, actor) SELECT mgl_ref, $2, $3, $4 FROM mgl.bl_file WHERE id=$1', [req.params.id, 'SI_INTTRA_SUBMITTED', JSON.stringify({ reference: ref }), req.user]);
  res.json({ ok: true, reference: ref });
}));
/* API & Integrations → Test: is the address reachable with this token? (no booking is sent) */
async function test(section) {
  const [url, token] = section === 'inttra' ? [await CFG.get('inttra.url'), await CFG.get('inttra.token')] : [await CFG.get(section + '.url'), await CFG.get(section + '.token')];
  if (!url) return { ok: false, message: 'No API address set' };
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'manual', headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, signal: AbortSignal.timeout(10000) });
    const out = r.status === 401 || r.status === 403 ? { ok: false, message: `Reached the server, but it refused the token (HTTP ${r.status})` }
      : r.status >= 500 ? { ok: false, message: `The carrier's server answered with an error (HTTP ${r.status})` }
      : { ok: true, message: `Reached the server (HTTP ${r.status}) — send a real booking to confirm` };
    CFG.status(section, out.ok, out.message); return out;
  } catch (e) { const m = 'Could not reach the address: ' + (e.name === 'TimeoutError' ? 'no answer within 10 seconds' : e.cause?.code || e.cause?.errors?.[0]?.code || e.cause?.message || e.message); CFG.status(section, false, m); return { ok: false, message: m }; }
}
return { test };
};
