'use strict';
const $ = s => document.querySelector(s), q = new URLSearchParams(location.search);
const msg = (t, err) => { const m = $('#msg'); m.textContent = t; m.className = 'msg ' + (err ? 'err' : 'ok'); m.hidden = !t; };
async function post(p, b) { const r = await fetch('/api/auth/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(b) }); const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'Something went wrong'); e.data = j; throw e; } return j; }
const mode = m => { ['login', 'mfa', 'forgot', 'reset'].forEach(k => $('#f-' + k).hidden = k !== m); msg(''); };
let TICKET = null;   // password accepted, waiting for the two-step code
let CRED = null;     // email + password, offered to the browser's password manager once sign-in has worked
const offerSave = async me => {   // Chrome / Edge: "Save password?"; Safari and Firefox offer it from the form itself
  try { if (CRED && !me?.must_change && window.PasswordCredential && navigator.credentials?.store) await navigator.credentials.store(new PasswordCredential({ id: CRED.id, password: CRED.password, name: me?.name || CRED.id })); } catch (x) {}
  CRED = null;
};
const enter = me => { const nx = q.get('next'); location.href = me.must_change || me.mfa_required ? '/portal.html#account' : (nx && /^\/[a-z-]+\.html$/.test(nx) ? nx : '/'); };
$('#f-login').addEventListener('submit', async e => { e.preventDefault(); const b = $('#go'); b.disabled = true; b.textContent = 'Signing in…';
  CRED = { id: $('#email').value.trim(), password: $('#pw').value };
  try { const r = await post('login', { email: $('#email').value, password: $('#pw').value }); try { localStorage.setItem('mgl_last_email', $('#email').value); } catch (x) {}
    if (r.mfa) { TICKET = r.ticket; $('#pw').value = ''; mode('mfa'); $('#otp').value = ''; $('#otp').focus(); b.disabled = false; b.textContent = 'Sign in'; return; }
    await offerSave(r.me); enter(r.me); }
  catch (x) { CRED = null; msg(x.message, true); b.disabled = false; b.textContent = 'Sign in'; $('#pw').select(); } });
$('#f-mfa').addEventListener('submit', async e => { e.preventDefault(); const b = $('#go2'); b.disabled = true; b.textContent = 'Checking…';
  try { const r = await post('mfa', { ticket: TICKET, code: $('#otp').value }); await offerSave(r.me); enter(r.me); }
  catch (x) { b.disabled = false; b.textContent = 'Verify'; if (x.data?.restart) { TICKET = null; CRED = null; mode('login'); $('#pw').focus(); } else { $('#otp').select(); } msg(x.message, true); } });
$('#f-forgot').addEventListener('submit', async e => { e.preventDefault(); try { const r = await post('forgot', { email: $('#femail').value }); msg(r.message); } catch (x) { msg(x.message, true); } });
$('#f-reset').addEventListener('submit', async e => { e.preventDefault(); if ($('#r1').value !== $('#r2').value) { msg('The passwords do not match', true); return; }
  try { await post('reset', { token: q.get('reset'), password: $('#r1').value }); history.replaceState(null, '', '/login.html'); mode('login'); msg('Password set — sign in with your new password.'); } catch (x) { msg(x.message, true); } });
document.addEventListener('click', e => { const t = e.target.closest('[data-mode]'); if (t) { e.preventDefault(); mode(t.dataset.mode); } });
try { $('#email').value = localStorage.getItem('mgl_last_email') || ''; } catch (e) {}
if (q.get('reset')) mode('reset'); else { mode('login'); ($('#email').value ? $('#pw') : $('#email')).focus(); }
if (q.get('next')) msg('Please sign in to continue.');
