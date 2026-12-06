/* MGL MIS — small SVG chart kit (bar / hbar / stacked / line / donut / funnel) with hover tooltips.
   Colours: validated categorical order (fixed, never cycled); one y-axis per chart; text in text inks. */
window.CH = (() => {
  const PAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const OTHER = '#9aa5b1', INK = '#191919', INK2 = '#666666', GRID = '#E6E9EF', FONT = 'IBM Plex Sans, Arial, sans-serif';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const colorFor = (i, name) => /^other$/i.test(name || '') ? OTHER : PAL[i % PAL.length];
  function nice(max) { if (!(max > 0)) return { max: 1, step: 0.25 }; const e = Math.pow(10, Math.floor(Math.log10(max))), f = max / e; const st = f <= 1 ? 0.2 : f <= 2 ? 0.5 : f <= 5 ? 1 : 2; const step = st * e; return { max: Math.ceil(max / step) * step, step }; }
  const fmtShort = v => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : (Math.round(v * 10) / 10).toString(); };
  const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const legend = series => series.length < 2 ? '' : `<div class="ch-leg">${series.map((s, i) => `<span><i style="background:${s.color || colorFor(i, s.name)}${s.dash ? ';background:repeating-linear-gradient(90deg,' + (s.color || colorFor(i, s.name)) + ' 0 4px,transparent 4px 7px)' : ''}"></i>${esc(s.name)}</span>`).join('')}</div>`;
  const wrap = (svg, series, extra = '') => `<div class="ch">${legend(series)}${svg}${extra}</div>`;
  const tip = (title, rows) => esc(JSON.stringify({ t: title, r: rows }));

  /* vertical bars (grouped or stacked) */
  function bar(cats, series, o = {}) {
    const W = o.w || 640, H = o.h || 260, L = 48, R = 12, T = 14, B = o.rot ? 64 : 34, iw = W - L - R, ih = H - T - B, f = o.fmt || fmtShort;
    series = series.map((s, i) => ({ ...s, color: s.color || colorFor(i, s.name) }));
    const totals = cats.map((_, j) => o.stacked ? series.reduce((a, s) => a + Math.max(0, +s.values[j] || 0), 0) : Math.max(0, ...series.map(s => +s.values[j] || 0)));
    const lineMax = (o.lines || []).reduce((m, l) => Math.max(m, ...l.values.map(v => +v || 0)), 0);
    const { max, step } = nice(Math.max(...totals, lineMax, 0));
    const y = v => T + ih - (v / max) * ih, band = iw / Math.max(1, cats.length), gap = 2;
    const nS = o.stacked ? 1 : series.length, bw = Math.max(2, Math.min(44, (band * 0.72 - gap * (nS - 1)) / nS));
    let g = '';
    for (let v = 0; v <= max + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${GRID}"/><text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end" font-size="10.5" fill="${INK2}">${esc(f(v))}</text>`;
    const every = Math.ceil(cats.length / Math.floor(iw / (o.rot ? 18 : 54)));
    cats.forEach((c, j) => {
      const cx = L + band * j + band / 2; let acc = 0;
      const rows = series.map(s => [s.name, f(+s.values[j] || 0), s.color]);
      (o.lines || []).forEach(l => rows.push([l.name, l.values[j] == null ? '—' : f(+l.values[j]), l.color || INK]));
      g += `<rect x="${L + band * j}" y="${T}" width="${band}" height="${ih}" fill="transparent" class="hit" data-tip="${tip(c, rows)}"/>`;
      series.forEach((s, i) => {
        const v = Math.max(0, +s.values[j] || 0); if (!v) return;
        let x, yy, h;
        if (o.stacked) { yy = y(acc + v); h = y(acc) - y(acc + v) - (acc ? gap : 0); x = cx - bw / 2; acc += v; }
        else { x = cx - (nS * bw + gap * (nS - 1)) / 2 + i * (bw + gap); yy = y(v); h = y(0) - y(v); }
        const r = Math.min(4, bw / 2, h);
        g += h > 0 ? `<path d="M${x},${yy + h}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bw - r}Q${x + bw},${yy} ${x + bw},${yy + r}V${yy + h}Z" fill="${s.color}" pointer-events="none"/>` : '';
      });
      if (j % every === 0) g += o.rot ? `<text transform="translate(${cx},${H - B + 12}) rotate(-35)" text-anchor="end" font-size="10.5" fill="${INK2}">${esc(trunc(c, 16))}</text>` : `<text x="${cx}" y="${H - B + 16}" text-anchor="middle" font-size="10.5" fill="${INK2}">${esc(trunc(c, 12))}</text>`;
    });
    (o.lines || []).forEach(l => { const pts = l.values.map((v, j) => v == null ? null : [L + band * j + band / 2, y(+v)]).filter(Boolean); if (pts.length) g += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${l.color || INK}" stroke-width="2" stroke-dasharray="${l.dash ? '5 4' : ''}" pointer-events="none"/>`; });
    if (o.labels && series.length === 1 && cats.length <= 14) cats.forEach((c, j) => { const v = +series[0].values[j] || 0; if (v) g += `<text x="${L + band * j + band / 2}" y="${y(v) - 5}" text-anchor="middle" font-size="10" fill="${INK}" font-weight="600">${esc(f(v))}</text>`; });
    g += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#B8C0CC"/>`;
    return wrap(`<svg viewBox="0 0 ${W} ${H}" width="100%" font-family="${FONT}" role="img" aria-label="${esc(o.title || 'Bar chart')}">${g}</svg>`, [...series, ...(o.lines || []).map(l => ({ ...l, color: l.color || INK }))]);
  }
  /* horizontal bars — ranked categories */
  function hbar(cats, series, o = {}) {
    const rowH = o.rowH || 24, W = o.w || 640, LW = o.labelW || 170, R = 56, T = 6, H = T + cats.length * rowH + 22, iw = W - LW - R, f = o.fmt || fmtShort;
    series = series.map((s, i) => ({ ...s, color: s.color || colorFor(i, s.name) }));
    const tot = cats.map((_, j) => series.reduce((a, s) => a + Math.max(0, +s.values[j] || 0), 0));
    const { max } = nice(Math.max(...tot, 0)); const x = v => LW + (v / max) * iw;
    let g = '';
    cats.forEach((c, j) => {
      const yy = T + j * rowH, bh = Math.min(16, rowH - 6); let acc = 0;
      g += `<rect x="0" y="${yy}" width="${W}" height="${rowH}" fill="transparent" class="hit" data-tip="${tip(c, series.map(s => [s.name, f(+s.values[j] || 0), s.color]))}"/>`;
      g += `<text x="${LW - 8}" y="${yy + rowH / 2 + 4}" text-anchor="end" font-size="11.5" fill="${INK}">${esc(trunc(c, Math.floor(LW / 6.4)))}</text>`;
      series.forEach(s => { const v = Math.max(0, +s.values[j] || 0); if (!v) return; const x0 = x(acc), w = x(acc + v) - x0 - (acc ? 2 : 0), r = Math.min(4, bh / 2, w); acc += v;
        g += `<path d="M${x0},${yy + (rowH - bh) / 2}H${x0 + w - r}Q${x0 + w},${yy + (rowH - bh) / 2} ${x0 + w},${yy + (rowH - bh) / 2 + r}V${yy + (rowH + bh) / 2 - r}Q${x0 + w},${yy + (rowH + bh) / 2} ${x0 + w - r},${yy + (rowH + bh) / 2}H${x0}Z" fill="${s.color}" pointer-events="none"/>`; });
      g += `<text x="${x(tot[j]) + 6}" y="${yy + rowH / 2 + 4}" font-size="11" fill="${INK}" font-weight="600">${esc(f(tot[j]))}</text>`;
    });
    g += `<line x1="${LW}" x2="${LW}" y1="${T}" y2="${T + cats.length * rowH}" stroke="#B8C0CC"/>`;
    return wrap(`<svg viewBox="0 0 ${W} ${H}" width="100%" font-family="${FONT}" role="img" aria-label="${esc(o.title || 'Ranking')}">${g}</svg>`, series);
  }
  /* lines (with optional dashed forecast tail per series via s.dashFrom index) */
  function line(cats, series, o = {}) {
    const W = o.w || 640, H = o.h || 240, L = 48, R = 14, T = 14, B = 34, iw = W - L - R, ih = H - T - B, f = o.fmt || fmtShort;
    series = series.map((s, i) => ({ ...s, color: s.color || colorFor(i, s.name) }));
    const vals = series.flatMap(s => s.values.filter(v => v != null).map(Number));
    const lo = o.zero === false ? Math.min(...vals) : Math.min(0, ...vals), { max: hi, step } = nice(Math.max(...vals, 0) - Math.min(0, lo));
    const mn = o.zero === false ? Math.floor(lo / step) * step : Math.min(0, Math.floor(lo / step) * step), mx = mn + Math.ceil((Math.max(...vals, mn + step) - mn) / step) * step;
    const y = v => T + ih - ((v - mn) / (mx - mn || 1)) * ih, X = j => L + (cats.length < 2 ? iw / 2 : (iw * j) / (cats.length - 1));
    let g = '';
    for (let v = mn; v <= mx + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${GRID}"/><text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end" font-size="10.5" fill="${INK2}">${esc(f(v))}</text>`;
    const every = Math.ceil(cats.length / Math.floor(iw / 54));
    cats.forEach((c, j) => { if (j % every === 0) g += `<text x="${X(j)}" y="${H - B + 16}" text-anchor="middle" font-size="10.5" fill="${INK2}">${esc(trunc(c, 12))}</text>`; });
    series.forEach(s => {
      const pts = s.values.map((v, j) => v == null ? null : [X(j), y(+v), j]).filter(Boolean); if (!pts.length) return;
      const cut = s.dashFrom ?? Infinity, a = pts.filter(p => p[2] <= cut), b = pts.filter(p => p[2] >= cut);
      if (a.length) g += `<polyline points="${a.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-dasharray="${s.dash ? '5 4' : ''}"/>`;
      if (b.length > 1) g += `<polyline points="${b.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-dasharray="5 4"/>`;
      if (pts.length <= 24) pts.forEach(p => g += `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="${s.color}" stroke="#fff" stroke-width="1.5" pointer-events="none"/>`);
    });
    cats.forEach((c, j) => { const bw = cats.length < 2 ? iw : iw / (cats.length - 1); g += `<rect x="${X(j) - bw / 2}" y="${T}" width="${bw}" height="${ih}" fill="transparent" class="hit vline" data-x="${X(j)}" data-tip="${tip(c, series.map(s => [s.name + (s.dashFrom != null && j > s.dashFrom ? ' (forecast)' : ''), s.values[j] == null ? '—' : f(+s.values[j]), s.color]))}"/>`; });
    if (mn < 0) g += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#B8C0CC"/>`;
    return wrap(`<svg viewBox="0 0 ${W} ${H}" width="100%" font-family="${FONT}" role="img" aria-label="${esc(o.title || 'Trend')}"><line class="xh" x1="0" x2="0" y1="${T}" y2="${T + ih}" stroke="#98A2B3" stroke-dasharray="3 3" visibility="hidden"/>${g}</svg>`, series);
  }
  /* donut — share of a whole, max 6 slices + Other */
  function donut(items, o = {}) {
    const f = o.fmt || fmtShort; let it = items.filter(x => +x.value > 0).sort((a, b) => b.value - a.value);
    if (it.length > 7) { const rest = it.slice(6).reduce((a, x) => a + +x.value, 0); it = [...it.slice(0, 6), { name: 'Other', value: rest }]; }
    const tot = it.reduce((a, x) => a + +x.value, 0) || 1, S = 190, r = 80, ri = 54, c = S / 2; let a0 = -Math.PI / 2, g = '';
    it.forEach((x, i) => { const a1 = a0 + (x.value / tot) * Math.PI * 2, gapA = it.length > 1 ? 0.012 : 0, A = a0 + gapA, Bq = a1 - gapA, large = Bq - A > Math.PI ? 1 : 0, col = x.color || colorFor(i, x.name);
      const p = (rr, a) => [c + rr * Math.cos(a), c + rr * Math.sin(a)];
      const [x1, y1] = p(r, A), [x2, y2] = p(r, Bq), [x3, y3] = p(ri, Bq), [x4, y4] = p(ri, A);
      g += it.length === 1 ? `<circle cx="${c}" cy="${c}" r="${(r + ri) / 2}" fill="none" stroke="${col}" stroke-width="${r - ri}" class="hit" data-tip="${tip(x.name, [[x.name, f(x.value) + ' · 100%', col]])}"/>`
        : `<path d="M${x1},${y1}A${r},${r} 0 ${large} 1 ${x2},${y2}L${x3},${y3}A${ri},${ri} 0 ${large} 0 ${x4},${y4}Z" fill="${col}" class="hit" data-tip="${tip(x.name, [[x.name, f(x.value) + ' · ' + Math.round(x.value / tot * 100) + '%', col]])}"/>`;
      a0 = a1; });
    g += `<text x="${c}" y="${c - 2}" text-anchor="middle" font-size="19" font-weight="700" fill="${INK}">${esc(o.center ?? f(tot))}</text><text x="${c}" y="${c + 15}" text-anchor="middle" font-size="10.5" fill="${INK2}">${esc(o.centerLabel || 'total')}</text>`;
    const leg = `<div class="ch-dleg">${it.map((x, i) => `<div><i style="background:${x.color || colorFor(i, x.name)}"></i><span>${esc(x.name)}</span><b>${esc(f(x.value))}</b><em>${Math.round(x.value / tot * 100)}%</em></div>`).join('')}</div>`;
    return `<div class="ch ch-donut"><svg viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" font-family="${FONT}" role="img" aria-label="${esc(o.title || 'Share')}">${g}</svg>${leg}</div>`;
  }
  /* funnel — ordinal stages, one blue ramp */
  function funnel(stages, o = {}) {
    const RAMP = ['#0f4a96', '#1b64be', '#2370cd', '#338ced', '#519ced', '#6aabf1', '#84b9f3'], W = o.w || 640, rowH = 34, LW = 170, iw = W - LW - 120, max = Math.max(1, ...stages.map(s => s.value));
    let g = '';
    stages.forEach((s, i) => { const w = Math.max(3, (s.value / max) * iw), yy = i * rowH, conv = i ? (stages[i - 1].value ? Math.round(s.value / stages[i - 1].value * 100) + '% of previous' : '') : '';
      g += `<g class="hit" data-tip="${tip(s.name, [['Count', String(s.value), RAMP[i]], ...(s.sub ? [['Value', s.sub, RAMP[i]]] : []), ...(conv ? [['Conversion', conv, RAMP[i]]] : [])])}"><rect x="0" y="${yy}" width="${W}" height="${rowH}" fill="transparent"/>
      <text x="${LW - 10}" y="${yy + rowH / 2 + 4}" text-anchor="end" font-size="12" fill="${INK}">${esc(s.name)}</text><rect x="${LW + (iw - w) / 2}" y="${yy + 4}" width="${w}" height="${rowH - 8}" rx="4" fill="${RAMP[Math.min(i, RAMP.length - 1)]}"/>
      <text x="${LW + iw + 10}" y="${yy + rowH / 2 + 4}" font-size="12" font-weight="700" fill="${INK}">${s.value}${conv ? `<tspan font-weight="400" fill="${INK2}" font-size="10.5"> · ${esc(conv.replace(' of previous', ''))}</tspan>` : ''}</text></g>`; });
    return `<div class="ch"><svg viewBox="0 0 ${W} ${stages.length * rowH}" width="100%" font-family="${FONT}" role="img" aria-label="Funnel">${g}</svg></div>`;
  }
  function spark(values, o = {}) {
    const W = 110, H = 30, v = values.map(x => +x || 0), mx = Math.max(...v, 1), mn = Math.min(...v, 0);
    const pts = v.map((x, i) => `${(i / Math.max(1, v.length - 1)) * W},${H - 3 - ((x - mn) / (mx - mn || 1)) * (H - 6)}`).join(' ');
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${o.color || PAL[0]}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  }
  /* tooltip layer */
  let tipEl;
  function bindTips(root = document) {
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'ch-tip'; document.body.appendChild(tipEl); }
    root.addEventListener('mousemove', e => {
      const h = e.target.closest && e.target.closest('.hit'); const svg = e.target.closest && e.target.closest('svg');
      document.querySelectorAll('.xh').forEach(l => { if (!svg || !svg.contains(l)) l.setAttribute('visibility', 'hidden'); });
      if (!h) { tipEl.style.display = 'none'; return; }
      let d; try { d = JSON.parse(h.getAttribute('data-tip')); } catch (x) { return; }
      tipEl.innerHTML = `<b>${esc(d.t)}</b>${d.r.map(r => `<div><i style="background:${r[2]}"></i><span>${esc(r[0])}</span><em>${esc(r[1])}</em></div>`).join('')}`;
      tipEl.style.display = 'block'; const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
      tipEl.style.left = Math.min(window.innerWidth - tw - 8, e.clientX + 14) + 'px'; tipEl.style.top = Math.max(8, e.clientY - th - 10) + 'px';
      if (h.classList.contains('vline')) { const xl = svg.querySelector('.xh'); if (xl) { xl.setAttribute('x1', h.dataset.x); xl.setAttribute('x2', h.dataset.x); xl.setAttribute('visibility', 'visible'); } }
    });
    root.addEventListener('mouseleave', () => { if (tipEl) tipEl.style.display = 'none'; }, true);
  }
  /* SVG -> PNG data URL (for PDF / management pack) */
  function svgToPng(svgEl, scale = 1.6) {
    return new Promise(res => {
      const clone = svgEl.cloneNode(true), vb = (svgEl.getAttribute('viewBox') || '0 0 600 300').split(/\s+/).map(Number);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('width', vb[2]); clone.setAttribute('height', vb[3]);
      clone.querySelectorAll('.xh').forEach(x => x.remove());
      const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = vb[2] * scale; c.height = vb[3] * scale; const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height); res({ src: c.toDataURL('image/png'), w: vb[2], h: vb[3] }); };
      img.onerror = () => res(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    });
  }
  return { PAL, colorFor, bar, hbar, line, donut, funnel, spark, bindTips, svgToPng, fmtShort };
})();
