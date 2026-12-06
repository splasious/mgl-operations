/* API & Integrations module — routes for the page.
 * Who: Management users with the API administrator tick AND two-step sign-in turned on (unless paused with TWO_STEP_SIGNIN=off).
 * Saving anything needs the person's password; every change goes to the audit log (field names only, never values)
 * and every API administrator gets an email. Keys are write-only: the page sees "set · ends …4f2a", never the key. */
'use strict';
module.exports = function admin(app, { pool, CFG, EMAIL, QBO, AI, CARRIERS, TRACK, AES, wrap, AUTH, hit }) {
  const deny = (res, error, extra = {}) => res.status(403).json({ error, ...extra });
  const guard = (req, res) => {
    if (req.auth?.role !== 'management' || !req.auth.api_admin) { deny(res, 'API & Integrations is for API administrators only'); return false; }
    if (!req.auth.mfa && !require('../auth').MFA_OFF) { deny(res, 'Turn on two-step sign-in first (Portal → My account) — it is required for API & Integrations', { mfa: true }); return false; }
    return true;
  };
  const origin = req => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const fieldsOf = (section, carrierId) => section === 'carrier' ? CFG.carrierFields(carrierId) : CFG.SECTIONS[section]?.fields;
  const titleOf = (section, carrierId) => section === 'carrier' ? `Carrier API — ${carrierId.toUpperCase()}` : CFG.SECTIONS[section].title;

  /* everything the page shows */
  app.get('/api/integrations', wrap(async (req, res) => {
    if (!guard(req, res)) return;
    const st = await CFG.statuses(), sections = [], carriers = [];
    for (const [id, s] of Object.entries(CFG.SECTIONS)) sections.push({ id, title: s.title, fields: await Promise.all(s.fields.map(f => CFG.describe(f))), status: st[id] || null });
    for (const c of await CFG.carrierIds()) carriers.push({ id: c, fields: await Promise.all(CFG.carrierFields(c).map(f => CFG.describe(f))), status: st['carrier.' + c] || null, track_status: st['track.' + c] || null });
    const [known, admins, history] = await Promise.all([
      pool.sys('SELECT id, name FROM mgl.carrier ORDER BY name').then(r => r.rows).catch(() => []),
      pool.sys("SELECT id, name, email, (mfa_secret IS NOT NULL) AS mfa, last_login FROM mgl.app_user WHERE api_admin AND active AND role = 'management' ORDER BY name").then(r => r.rows),
      pool.sys("SELECT at, action, detail, actor FROM mgl.audit_log WHERE action LIKE 'INTEGRATION_%' OR action LIKE 'API_ADMIN_%' OR action LIKE 'QBO_%CONNECTED' ORDER BY at DESC LIMIT 100").then(r => r.rows)]);
    res.json({ can_encrypt: CFG.canEncrypt(), redirect_uri: origin(req) + '/api/qbo/callback', aes_callback: origin(req) + '/api/aes/callback', sections, carriers, known_carriers: known, quickbooks: await QBO.connection(), admins, history, me: req.auth.email });
  }));

  /* save one section (or one carrier) — all fields checked first, so a form is saved completely or not at all */
  app.put('/api/integrations/:section', wrap(async (req, res) => {
    if (!guard(req, res)) return;
    if (!(await hit(pool, 'api-admin-pw:' + req.auth.id, 10, 900))) return res.status(429).json({ error: 'Too many attempts — please wait 15 minutes' });
    const me = (await pool.sys('SELECT pass_hash FROM mgl.app_user WHERE id = $1', [req.auth.id])).rows[0];
    if (!(await AUTH.checkPw(req.body?.password, me?.pass_hash))) return res.status(400).json({ error: 'Password is not correct' });
    const section = req.params.section, carrierId = CFG.carrierKey(req.body?.carrier_id);
    if (section === 'carrier' && !/^[a-z0-9_]{1,40}$/.test(carrierId)) return res.status(400).json({ error: 'Choose the carrier' });
    const fields = fieldsOf(section, carrierId); if (!fields) return res.status(404).json({ error: 'Unknown section' });
    const values = req.body?.values && typeof req.body.values === 'object' ? req.body.values : {}, byKey = Object.fromEntries(fields.map(f => [f.k, f]));
    const keys = Object.keys(values); if (!keys.length) return res.status(400).json({ error: 'Nothing to save' });
    for (const k of keys) { if (!byKey[k]) return res.status(400).json({ error: 'Unknown setting ' + k }); CFG.check(k, values[k]); }
    for (const k of keys) await CFG.set(k, values[k], req.user);
    const labels = keys.map(k => byKey[k].label + (values[k] === '' ? ' (removed)' : ''));
    await pool.sys('INSERT INTO mgl.audit_log (module, action, detail, actor) VALUES ($1,$2,$3,$4)', ['API', 'INTEGRATION_UPDATED', JSON.stringify({ section: titleOf(section, carrierId), fields: labels }), req.user]);
    AUTH.alertApiAdmins(req, `${titleOf(section, carrierId)} — changed: ${labels.join(', ')}.`);
    res.json({ ok: true, fields: await Promise.all(fields.map(f => CFG.describe(f))) });
  }));

  /* Test buttons — nothing is changed */
  app.post('/api/integrations/:section/test', wrap(async (req, res) => {
    if (!guard(req, res)) return;
    if (!(await hit(pool, 'api-test:' + req.auth.id, 30, 900))) return res.status(429).json({ error: 'Too many tests — please wait a few minutes' });
    const s = req.params.section, carrierId = CFG.carrierKey(req.body?.carrier_id);
    const out = s === 'email' ? await EMAIL.test(req.auth.email) : s === 'quickbooks' ? await QBO.test() : s === 'ai' ? await AI.test()
      : s === 'inttra' ? await CARRIERS.test('inttra') : s === 'carrier' && carrierId ? await CARRIERS.test('carrier.' + carrierId)
      : s === 'carrier-track' && carrierId ? await TRACK.test(carrierId) : s === 'aes' && AES ? await AES.test() : null;
    if (!out) return res.status(404).json({ error: 'Unknown section' });
    const key = s === 'carrier' ? 'carrier.' + carrierId : s === 'carrier-track' ? 'track.' + carrierId : s;
    await CFG.status(key, out.ok, out.message);   // recorded before the page reloads
    res.json({ ...out, status: (await CFG.statuses())[key] || null });
  }));

  /* QuickBooks: disconnect (Connect is a browser redirect: GET /api/qbo/connect) */
  app.post('/api/integrations/quickbooks/disconnect', wrap(async (req, res) => {
    if (!guard(req, res)) return;
    const me = (await pool.sys('SELECT pass_hash FROM mgl.app_user WHERE id = $1', [req.auth.id])).rows[0];
    if (!(await hit(pool, 'api-admin-pw:' + req.auth.id, 10, 900))) return res.status(429).json({ error: 'Too many attempts — please wait 15 minutes' });
    if (!(await AUTH.checkPw(req.body?.password, me?.pass_hash))) return res.status(400).json({ error: 'Password is not correct' });
    await QBO.disconnect();
    await pool.sys('INSERT INTO mgl.audit_log (module, action, detail, actor) VALUES ($1,$2,$3,$4)', ['API', 'QBO_DISCONNECTED', JSON.stringify({}), req.user]);
    AUTH.alertApiAdmins(req, 'QuickBooks — disconnected.');
    res.json({ ok: true });
  }));
};
