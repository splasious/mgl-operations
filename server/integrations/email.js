/* Email (SMTP) — settings from API & Integrations (or the .env), read at send time so a change applies at once.
 * SMTP server "json" = test mode: nothing is sent; the message is logged instead. */
'use strict';
const nodemailer = require('nodemailer');

module.exports = function email(CFG) {
  let cache = { sig: null, t: null };
  async function settings() {
    return { host: await CFG.get('smtp.host'), port: +(await CFG.get('smtp.port')) || 587, secure: (await CFG.get('smtp.secure')) === 'true',
      user: await CFG.get('smtp.user'), pass: await CFG.get('smtp.pass') };
  }
  async function transport() {
    const o = await settings(); if (!o.host) return null;
    const sig = JSON.stringify(o);
    if (cache.sig !== sig) cache = { sig, t: o.host === 'json' ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({ host: o.host, port: o.port, secure: o.secure, auth: o.user ? { user: o.user, pass: o.pass } : undefined }) };
    return cache.t;
  }
  const api = {
    configured: async () => !!(await CFG.get('smtp.host')),
    from: async () => (await CFG.get('smtp.from')) || (await CFG.get('smtp.user')) || undefined,
    archiveBcc: async () => (await CFG.get('smtp.bcc')) || undefined,
    /* send one message; `from` defaults to the "Send as" address */
    async send(msg) {
      const t = await transport();
      if (!t) { const e = new Error('The email server is not set up yet — Management: API & Integrations → Email'); e.status = 501; throw e; }
      try {
        const info = await t.sendMail({ ...msg, from: msg.from || await api.from() });
        if ((await CFG.get('smtp.host')) === 'json') console.log('[email test mode] to', [].concat(msg.to || []).join(', '), '·', msg.subject);
        CFG.status('email', true, 'Sent');
        return info;
      } catch (e) { CFG.status('email', false, e.message); throw e; }
    },
    /* Test button: check the sign-in with the mail server, then send a short message to the person testing */
    async test(to) {
      const t = await transport(); if (!t) return { ok: false, message: 'No SMTP server set' };
      try {
        if (typeof t.verify === 'function' && (await CFG.get('smtp.host')) !== 'json') await t.verify();
        await api.send({ to, subject: 'MGL Operations — test email', text: 'This test message confirms that MGL Operations can send email through your mail server.\n\nMiami Global Lines' });
        return { ok: true, message: 'Test email sent to ' + to };
      } catch (e) { CFG.status('email', false, e.message); return { ok: false, message: e.message }; }
    }
  };
  return api;
};
