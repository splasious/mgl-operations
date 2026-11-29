/* UN/LOCODE location picker — type 2+ letters in a place / port / airport field and pick from
   /api/locations (ports, rail terminals, airports). Free text is still allowed (door addresses). */
window.LocPick = (() => {
  const st = document.createElement('style');
  st.textContent = `.lp-box{position:fixed;z-index:9999;background:var(--card,#fff);border:1px solid var(--border,#d6dce8);border-radius:10px;box-shadow:0 12px 32px rgba(15,30,61,.18);max-height:330px;overflow:auto;font-size:13px;min-width:320px}
.lp-it{display:flex;align-items:center;gap:10px;padding:8px 12px;cursor:pointer;border-bottom:1px solid var(--border,#eef1f6)}.lp-it:last-child{border-bottom:0}
.lp-it.on,.lp-it:hover{background:var(--accent-soft,#eaf2fb)}.lp-nm{flex:1;min-width:0}.lp-nm b{font-weight:600}.lp-nm small{display:block;color:var(--muted,#6b7a90);font-size:11.5px}
.lp-cd{font-family:ui-monospace,Menlo,monospace;font-size:12px;font-weight:700;color:var(--accent,#005AAA);background:var(--accent-soft,#eaf2fb);border-radius:6px;padding:2px 6px}
.lp-ft{padding:6px 12px;font-size:11px;color:var(--muted,#6b7a90);background:var(--field,#f6f8fb)}.lp-empty{padding:10px 12px;color:var(--muted,#6b7a90)}`;
  document.head.appendChild(st);
  const cache = new Map(), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = i => `${i.name}${i.country_code === 'US' && /^[A-Z]{2}$/.test(i.subdivision || '') ? ', ' + i.subdivision : ''} (${i.unlocode})`;
  const tags = i => [i.is_port && 'Port', i.is_rail && 'Rail', i.is_airport && 'Airport'].filter(Boolean).join(' · ');
  async function search(q, kind, country) {
    const k = [q.toLowerCase(), kind, country || ''].join('|'); if (cache.has(k)) return cache.get(k);
    const r = await fetch(`/api/locations?q=${encodeURIComponent(q)}&kind=${encodeURIComponent(kind)}${country ? '&country=' + country : ''}`, { credentials: 'same-origin' });
    const j = r.ok ? await r.json() : { items: [] }; cache.set(k, j.items || []); return j.items || [];
  }
  let box = null, cur = null;
  const close = () => { if (box) box.remove(); box = null; cur = null; };
  function attach(input, opts = {}) {
    if (!input || input.dataset.lp) return; input.dataset.lp = '1'; input.setAttribute('autocomplete', 'off');
    let t = 0, items = [], idx = -1, seq = 0;
    const cfg = () => (typeof opts.kind === 'function' ? opts.kind(input) : opts.kind);
    const place = () => { const r = input.getBoundingClientRect(); Object.assign(box.style, { left: r.left + 'px', top: r.bottom + 4 + 'px', width: Math.max(r.width, 320) + 'px' }); };
    const render = (q) => {
      if (!box) { box = document.createElement('div'); box.className = 'lp-box'; box.setAttribute('role', 'listbox'); document.body.appendChild(box);
        box.addEventListener('mousedown', e => { const it = e.target.closest('.lp-it'); if (it && cur) { e.preventDefault(); cur.pick(+it.dataset.i); } }); }
      cur = { input, pick }; place();
      box.innerHTML = (items.length ? items.map((i, k) => `<div class="lp-it${k === idx ? ' on' : ''}" data-i="${k}" role="option"><span class="lp-nm"><b>${esc(i.name)}</b>${i.subdivision ? ', ' + esc(i.subdivision) : ''} · ${esc(i.country_code)}<small>${esc(tags(i))}</small></span><span class="lp-cd">${esc(i.unlocode)}</span></div>`).join('')
        : `<div class="lp-empty">No UN/LOCODE match for “${esc(q)}” — keep typing a free address if needed.</div>`) + '<div class="lp-ft">UN/LOCODE · ↑↓ to move · Enter to pick · Esc to close</div>';
    };
    function pick(k) { const i = items[k]; if (!i) return; input.value = fmt(i); close();
      input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); opts.onPick && opts.onPick(i, input); }
    input.addEventListener('input', e => {
      if (e.isTrusted === false && !e.inputType) return;   // our own dispatch after a pick
      const c = cfg(), q = input.value.trim(); clearTimeout(t);
      if (!c || q.length < 2 || /\([A-Z]{2}[A-Z0-9]{3}\)$/.test(q)) { if (cur?.input === input) close(); return; }
      t = setTimeout(async () => { const my = ++seq; try { const r = await search(q, c.kind || c, c.country); if (my !== seq || document.activeElement !== input) return; items = r; idx = r.length ? 0 : -1; render(q); } catch (_) {} }, 160);
    });
    input.addEventListener('keydown', e => {
      if (!box || cur?.input !== input) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(items.length, 1); render(input.value); box.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); pick(idx); }
      else if (e.key === 'Escape') close();
    });
    input.addEventListener('blur', () => setTimeout(() => { if (cur?.input === input) close(); }, 120));
  }
  window.addEventListener('scroll', e => { if (box && box.contains(e.target)) return; close(); }, true); window.addEventListener('resize', close);
  return { attach, fmt, search };
})();
