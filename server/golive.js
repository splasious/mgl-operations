/* Go-live (December 2026): MGL's real teams and logins replace the demo company. Runs ONCE, on the first
 * start-up after it is deployed (marker 'golive_v1' in mgl.app_setting), in one transaction under a lock,
 * so several serverless instances starting together cannot run it twice and a failure changes nothing.
 *
 * 1. Restore point: a full copy of every mgl table is kept in schema mgl_backup_golive (not readable by the app's
 *    security role; drop it once nobody needs the demo data:  DROP SCHEMA mgl_backup_golive CASCADE;)
 * 2. Demo business data is deleted: jobs, quotations, bookings, dock receipts, B/Ls, invoices, clients, CRM
 *    companies, management targets, and the MGL Ref counter starts again. Kept: company settings, API keys,
 *    QuickBooks mapping, charge codes, carriers, exchange rates, the UN/LOCODE list, the rate library and
 *    port names, the audit and sign-in logs.
 * 3. The demo users and demo teams are switched off (not deleted) and signed out. The setup account
 *    (ADMIN_EMAIL) stays on so it can hand out first passwords; Management switches it off afterwards.
 * 4. Team Montclair, Team Empire State and the real accounts are created with a random password nobody knows.
 *    Management gives each person a one-time password with Portal → Users & teams → Edit → Reset password;
 *    everyone sets their own password at first sign-in.
 * 5. Demo data is never created again (DEMO_SEED is ignored from now on). */
'use strict';
const crypto = require('crypto');

const MARKER = 'golive_v1';
const BACKUP = 'mgl_backup_golive';
const TEAMS = ['Team Montclair', 'Team Empire State'];
// [name, email, role, team, title, API administrator]
const PEOPLE = [
  ['Hamid', 'hamidh@miamigloballines.com', 'management', null, 'Top Management', true],
  ['Adil', 'adilf@miamigloballines.com', 'management', null, 'IT Head', true],
  ['Sam', 'sam@miamigloballines.com', 'director', 'Team Montclair', 'Team Director', false],
  ['Riz', 'riz@miamigloballines.com', 'employee', 'Team Montclair', null, false],
  ['Tina', 'mu.sales@miamigloballines.com', 'employee', 'Team Montclair', null, false],
  ['Nathan', 'mu.mkt@miamigloballines.com', 'employee', 'Team Montclair', null, false],
  ['Brandon', 'brandon@miamigloballines.com', 'director', 'Team Empire State', 'Team Director', false],
  ['Vincent Godfrey', 'pricing.berkley@miamigloballines.com', 'employee', 'Team Empire State', null, false]
];
// children first; ON DELETE CASCADE removes lines, events, payments, containers, contacts and activities
const PURGE = ['qbo_doc', 'invoice', 'invoice_customer', 'bl_file', 'dock_receipt', 'booking_message', 'booking', 'quotation', 'job', 'client',
  'crm_org', 'crm_import_batch', 'mis_target', 'mis_report', 'ref_counter'];
const NO_COPY = new Set(['app_session', 'rate_limit', 'mfa_challenge', 'password_reset']);   // short-lived security rows: not worth keeping
const DEMO_EMAIL = '%@mgl-demo.com';

async function done(pool) { return (await pool.sys('SELECT 1 FROM mgl.app_setting WHERE key = $1', [MARKER])).rowCount > 0; }

async function run(pool) {
  if (await done(pool)) return null;
  const { ALS, hashPw } = require('./auth');
  const c = await ALS.exit(() => pool.connect());   // outside any signed-in user: full rights, no row-level filter
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(7342010)');
    if ((await c.query('SELECT 1 FROM mgl.app_setting WHERE key = $1', [MARKER])).rowCount) { await c.query('ROLLBACK'); return null; }
    const out = { at: new Date().toISOString(), backup: BACKUP, deleted: {}, users_off: [], teams_off: [], created: [], updated: [] };

    /* 1. restore point */
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${BACKUP}`);
    const tables = (await c.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'mgl'::regnamespace AND c.relkind IN ('r', 'p') ORDER BY 1`)).rows.map(r => r.relname);
    for (const t of tables) {
      if (NO_COPY.has(t) || !/^[a-z_][a-z0-9_]*$/.test(t)) continue;
      await c.query(`DROP TABLE IF EXISTS ${BACKUP}.${t}`);
      await c.query(`CREATE TABLE ${BACKUP}.${t} AS TABLE mgl.${t}`);
    }
    await c.query(`REVOKE ALL ON SCHEMA ${BACKUP} FROM PUBLIC`);

    /* 2. demo business data */
    for (const t of PURGE) if (tables.includes(t)) out.deleted[t] = (await c.query(`DELETE FROM mgl.${t}`)).rowCount;

    /* 3. demo users and teams off (the setup account stays on until Management switches it off) */
    const setup = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const off = await c.query(`UPDATE mgl.app_user SET active = false, api_admin = false, updated_at = now()
      WHERE lower(email) LIKE $1 AND lower(email) <> $2 AND active RETURNING id, email`, [DEMO_EMAIL, setup]);
    out.users_off = off.rows.map(r => r.email);
    if (off.rowCount) await c.query('DELETE FROM mgl.app_session WHERE user_id = ANY($1)', [off.rows.map(r => r.id)]);
    out.teams_off = (await c.query(`UPDATE mgl.team t SET active = false, director_id = NULL
      WHERE t.active AND t.name <> ALL($1) AND NOT EXISTS (SELECT 1 FROM mgl.app_user u WHERE u.team_id = t.id AND u.active) RETURNING name`, [TEAMS])).rows.map(r => r.name);

    /* 4. real teams and people */
    const team = {};
    for (const n of TEAMS) team[n] = (await c.query(`INSERT INTO mgl.team (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET active = true RETURNING id`, [n])).rows[0].id;
    for (const [name, email, role, tm, title, apiAdmin] of PEOPLE) {
      const tid = tm ? team[tm] : null;
      const cur = (await c.query('SELECT id FROM mgl.app_user WHERE lower(email) = $1', [email])).rows[0];
      let id;
      if (cur) {   // already added by hand: bring role / team / API access in line, keep their password
        id = cur.id;
        await c.query(`UPDATE mgl.app_user SET role = $2, team_id = $3, title = coalesce(title, $4), active = true, api_admin = (api_admin OR $5), updated_at = now() WHERE id = $1`, [id, role, tid, title, apiAdmin]);
        out.updated.push(email);
      } else {
        const pw = crypto.randomBytes(24).toString('base64url') + 'aA1!';   // nobody knows it: Management hands out a one-time password
        id = (await c.query(`INSERT INTO mgl.app_user (email, name, role, team_id, title, pass_hash, must_change, created_by, api_admin)
          VALUES ($1,$2,$3,$4,$5,$6,true,'go-live',$7) RETURNING id`, [email, name, role, tid, title, await hashPw(pw), apiAdmin])).rows[0].id;
        out.created.push(email);
      }
      if (role === 'director' && tid) await c.query('UPDATE mgl.team SET director_id = $2 WHERE id = $1', [tid, id]);
    }

    await c.query(`INSERT INTO mgl.app_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [MARKER, JSON.stringify(out)]);
    await c.query('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', ['GO_LIVE', JSON.stringify(out), 'go-live']);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/* the go-live time, sent with every page: a browser still holding demo records drops them once */
let epoch = { v: null, t: 0 };
async function dataEpoch(pool) {
  if (Date.now() - epoch.t < 60000) return epoch.v;
  const r = await pool.sys("SELECT value->>'at' AS at FROM mgl.app_setting WHERE key = $1", [MARKER]).catch(() => ({ rows: [] }));
  epoch = { v: r.rows[0]?.at || null, t: Date.now() };
  return epoch.v;
}

/* One common starting password for the go-live accounts (December 2026, asked for by MGL for the testing phase).
 * The value comes from the server setting INITIAL_PASSWORD, never from the code. Runs once (marker first_password_v1) and only
 * touches go-live accounts that have never signed in; each person must choose their own password at first sign-in
 * (must_change), so the common password stops working for an account as soon as its owner has signed in. */
const FIRST_PW = 'first_password_v1';
async function firstPassword(pool) {
  const pw = String(process.env.INITIAL_PASSWORD || '');
  if (!pw) return null;
  if (pw.length < 8) { console.error('INITIAL_PASSWORD is too short (8+ characters) — not applied'); return null; }
  if ((await pool.sys('SELECT 1 FROM mgl.app_setting WHERE key = $1', [FIRST_PW])).rowCount) return null;
  const { ALS, hashPw } = require('./auth');
  const c = await ALS.exit(() => pool.connect());
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(7342011)');
    if ((await c.query('SELECT 1 FROM mgl.app_setting WHERE key = $1', [FIRST_PW])).rowCount) { await c.query('ROLLBACK'); return null; }
    const set = [];
    for (const [, email] of PEOPLE) {   // own salt per account
      const r = await c.query(`UPDATE mgl.app_user SET pass_hash = $2, must_change = true, failed_logins = 0, locked_until = NULL, updated_at = now()
        WHERE lower(email) = $1 AND active AND last_login IS NULL RETURNING email`, [email, await hashPw(pw)]);
      if (r.rowCount) set.push(email);
    }
    const out = { at: new Date().toISOString(), accounts: set };   // never the password itself
    await c.query('INSERT INTO mgl.app_setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [FIRST_PW, JSON.stringify(out)]);
    await c.query('INSERT INTO mgl.audit_log (action, detail, actor) VALUES ($1,$2,$3)', ['FIRST_PASSWORD_SET', JSON.stringify(out), 'go-live']);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

module.exports = { run, done, dataEpoch, firstPassword, PEOPLE, TEAMS };
