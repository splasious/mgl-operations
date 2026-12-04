/* MGL sign-in bridge — loaded by the server into every module page (before the module's own script).
 * - every module works through the server for the signed-in user (no browser-only data)
 * - another person signing in on the same PC never sees the previous person's cached records
 * - expired sessions go back to the login page; a user chip with Portal / Sign out is shown */
(function () {
  'use strict';
  var me = window.MGL_ME; if (!me) return;
  var SETTINGS = ['mgl_settings', 'mgl_bk_settings', 'mgl_crm_settings', 'mgl_dr_settings', 'mgl_bl_settings', 'mgl_inv_settings', 'mgl_mis_settings'];
  try {
    // different person on this browser, or the go-live clean-up happened since: drop cached records (settings stay)
    var tag = String(me.id) + (window.MGL_CFG && window.MGL_CFG.epoch ? '|' + window.MGL_CFG.epoch : '');
    if (localStorage.getItem('mgl_session_user') !== tag) {
      Object.keys(localStorage).forEach(function (k) { if (/^mgl_/.test(k) && !/_settings$/.test(k)) localStorage.removeItem(k); });
      localStorage.setItem('mgl_session_user', tag);
    }
    SETTINGS.forEach(function (k) {
      var o = {}; try { o = JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) {}
      o.storage = Object.assign({}, o.storage || {}, { mode: 'api', url: location.origin, key: '', user: me.email });
      o.me = me.name; if (k === 'mgl_mis_settings') o.source = 'api';
      // connections are set up once, in API & Integrations: the modules always use this server for AI and QuickBooks
      if (o.ai) { o.ai.endpoint = ''; o.ai.key = ''; }   // keys stay on the server — never keep one in browser storage
      if (o.qb) { o.qb.endpoint = ''; o.qb.key = ''; }
      var q = window.MGL_CFG && window.MGL_CFG.qbo;   // the one QuickBooks item mapping, sent with the page
      if (q && k === 'mgl_settings') o.qb = Object.assign({}, o.qb || {}, { map: q.item_map || {}, defItem: q.default_item || 'Freight Services' });
      if (q && k === 'mgl_inv_settings') o.qb = Object.assign({}, o.qb || {}, { items: q.item_map || {}, defaultItem: q.default_item || 'Services', postAs: q.post_as || 'breakup' });
      localStorage.setItem(k, JSON.stringify(o));
    });
  } catch (e) {}
  var toLogin = function () { location.href = '/login.html?next=' + encodeURIComponent(location.pathname); };
  var of = window.fetch.bind(window);
  window.fetch = function (u, o) {
    o = Object.assign({ credentials: 'same-origin' }, o || {});
    return of(u, o).then(function (r) {
      var s = String(u && u.url || u);
      if (r.status === 401 && s.indexOf('/api/') >= 0 && s.indexOf('/api/auth/') < 0) toLogin();
      return r;
    });
  };
  window.MGL_LOGOUT = function () { of('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).finally(function () { try { Object.keys(localStorage).forEach(function (k) { if (/^mgl_/.test(k) && !/_settings$/.test(k)) localStorage.removeItem(k); }); localStorage.removeItem('mgl_session_user'); } catch (e) {} location.href = '/login.html'; }); };
  var css = '#mgl-me{position:fixed;left:14px;bottom:14px;z-index:900;display:flex;align-items:center;gap:8px;background:#0F1E3D;color:#fff;border-radius:999px;padding:6px 8px 6px 12px;font:600 12.5px "IBM Plex Sans",system-ui,sans-serif;box-shadow:0 6px 20px rgba(15,30,61,.25)}' +
    '#mgl-me .r{font-weight:500;color:#9EC5FE;font-size:11px}#mgl-me a{color:#fff;text-decoration:none;background:rgba(255,255,255,.12);border-radius:999px;padding:4px 10px;font-weight:600}#mgl-me a:hover{background:#005AAA}' +
    '.mgl-homebtn{display:inline-flex;align-items:center;gap:6px;margin-left:12px;padding:7px 12px;border-radius:8px;background:#0F1E3D;color:#fff!important;font:600 12.5px "IBM Plex Sans",system-ui,sans-serif;text-decoration:none;white-space:nowrap}.mgl-homebtn:hover{background:#005AAA}' +
    '.mgl-navhome{display:flex!important;align-items:center;gap:8px;margin:0 0 10px;padding:9px 12px!important;border-radius:8px;background:#EEF4FF;color:#005AAA!important;font-weight:700!important;text-decoration:none}.mgl-navhome:hover{background:#D1E0FF}' +
    '.mgl-hide{display:none!important}@media print{#mgl-me{display:none}}';
  document.addEventListener('DOMContentLoaded', function () {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    if (location.pathname === '/' || location.pathname === '/portal.html') return;
    var d = document.createElement('div'); d.id = 'mgl-me';
    d.innerHTML = '<span>' + esc(me.name) + ' <span class="r">· ' + esc(me.role_label) + (me.team ? ' · ' + esc(me.team) : '') + '</span></span><a href="/" title="All modules">⌂ Portal</a><a href="#" id="mgl-out">Sign out</a>';
    document.body.appendChild(d);
    document.getElementById('mgl-out').addEventListener('click', function (e) { e.preventDefault(); window.MGL_LOGOUT(); });
    // a clear way back to the Portal (all modules) in every module: header button + first item of the left menu
    var logo = document.querySelector('header.top .logo');
    if (logo && !document.querySelector('.mgl-homebtn')) { var hb = document.createElement('a'); hb.className = 'mgl-homebtn'; hb.href = '/'; hb.title = 'Back to the Portal — all modules'; hb.textContent = '⌂ All modules'; logo.insertAdjacentElement('afterend', hb); }
    var nav = document.querySelector('nav.nav');
    if (nav && !nav.querySelector('.mgl-navhome')) { var nh = document.createElement('a'); nh.className = 'mgl-navhome'; nh.href = '/'; nh.textContent = '⌂ Portal — all modules'; nav.insertBefore(nh, nav.firstChild); }
    // storage is managed by the login now: hide the old "browser only / API key" settings
    var hide = function () {
      document.querySelectorAll('[data-s="storage.mode"],[data-s="storage.url"],[data-s="storage.key"],[data-s="storage.user"],[data-s="source"],[data-s="me"],[data-s="ai.key"],[data-s="qb.key"]').forEach(function (el) { var c = el.closest('.f, label'); if (c) c.classList.add('mgl-hide'); });
      document.querySelectorAll('[data-act="demo"],[data-act="live"],[data-act="st-upload"]').forEach(function (el) { el.classList.add('mgl-hide'); });
      document.querySelectorAll('[data-s="storage.mode"]').forEach(function (el) { var c = el.closest('.card'); var p = c && c.querySelector('p.note'); if (p && !p.dataset.mgl) { p.dataset.mgl = 1; p.innerHTML = 'Signed in as <b>' + esc(me.name) + '</b> (' + esc(me.role_label) + (me.team ? ', ' + esc(me.team) : '') + '). All data is saved to the MGL PostgreSQL server; you see ' + (me.role === 'management' ? 'every team' : me.role === 'director' ? 'your own and your team members\' jobs' : 'your own jobs') + '. Customers and vendors in the CRM are shared by everyone.'; } });
    };
    hide(); setTimeout(hide, 800);
  });
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
})();
