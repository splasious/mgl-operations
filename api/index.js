/* Vercel entry: every request (pages + /api) goes to the MGL Express server.
 * First request after a cold start runs app.ready(): migrations (AUTO_MIGRATE=1), security-role check,
 * first Management user (ADMIN_*), demo company (DEMO_SEED=1). */
const app = require('../server/server.js');
module.exports = async (req, res) => {
  try { await app.ready(); }
  catch (e) { console.error(e); res.statusCode = 503; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end('MGL Operations is starting up or the database is unavailable — please try again in a minute.'); }
  return app(req, res);
};
