/* MGL Dock Receipt renderer — exact template replica: HTML preview, PDF (jsPDF), Word (.docx), Excel (fills original template) */
window.DRR = (() => {
  const colPx = w => Math.trunc(((256 * w + Math.trunc(128 / 7)) / 256) * 7);
  const L = n => { let s = ''; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const A2RC = a => { const m = /^([A-Z]+)(\d+)$/.exec(a); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [+m[2], c]; };
  const cache = new WeakMap();
  let _cv; const textW = (t, px, b) => { _cv = _cv || document.createElement('canvas').getContext('2d'); _cv.font = `${b ? 'bold ' : ''}${px}px Arial, Helvetica, sans-serif`; return _cv.measureText(String(t)).width; };
  const fitScale = (t, px, b, boxW, wrap) => { if (wrap || !t || String(t).includes('\n')) return 1; const w = textW(t, px, b), avail = boxW - 4; return w > avail ? Math.max(0.55, avail / w) : 1; };
  function geo(spec) {
    if (cache.has(spec)) return cache.get(spec);
    const cw = spec.cols.map(colPx), rh = spec.rows.map(h => h * 4 / 3);
    const cx = [0]; cw.forEach(w => cx.push(cx.at(-1) + w)); const ry = [0]; rh.forEach(h => ry.push(ry.at(-1) + h));
    const mstart = {}, inner = new Set();
    spec.merges.forEach(([r1, c1, r2, c2]) => { mstart[r1 + ',' + c1] = [r1, c1, r2, c2]; for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) inner.add(r + ',' + c); });
    const boxes = [];
    for (let r = 1; r <= spec.rows.length; r++) for (let c = 1; c <= spec.cols.length; c++) {
      if (inner.has(r + ',' + c)) continue;
      const m = mstart[r + ',' + c] || [r, c, r, c], addr = L(c) + r, cell = spec.cells[addr] || { s: 0 };
      const st = spec.styles[cell.s] || {};
      // merged-region borders: take edges from the edge cells
      const sty = (rr, cc) => spec.styles[(spec.cells[L(cc) + rr] || { s: cell.s }).s] || {};
      const bd = { top: (st.border || {}).top, left: (st.border || {}).left, right: (sty(m[0], m[3]).border || {}).right, bottom: (sty(m[2], m[1]).border || {}).bottom };
      boxes.push({ addr, r1: m[0], c1: m[1], r2: m[2], c2: m[3], x: cx[m[1] - 1], y: ry[m[0] - 1], w: cx[m[3]] - cx[m[1] - 1], h: ry[m[2]] - ry[m[0] - 1], st, bd, v: cell.v });
    }
    const g = { cw, rh, cx, ry, W: cx.at(-1), H: ry.at(-1), boxes };
    cache.set(spec, g); return g;
  }
  /* ---------- values ---------- */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmt(v, f, type) {
    if (v == null || v === '') return '';
    const F = String(f || '').toUpperCase();
    const dt = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s)); return m ? { y: +m[1], mo: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0 } : null; };
    const p2 = n => String(n).padStart(2, '0');
    if (/D+-M{3}-Y{2,4}/.test(F) || type === 'date' || type === 'datetime') {
      const d = dt(v); if (!d) return String(v);
      const yy = /YYYY/.test(F) || (!F && type === 'date') ? d.y : String(d.y).slice(2);
      return `${p2(d.d)}-${MON[d.mo - 1]}-${yy}` + (/HH:MM/.test(F) || type === 'datetime' ? ` ${p2(d.h)}:${p2(d.mi)}` : '');
    }
    if (F === 'HH:MM' || type === 'time') { const m = /(\d{1,2}):(\d{2})/.exec(String(v)); return m ? `${p2(+m[1])}:${m[2]}` : String(v); }
    const n = typeof v === 'number' ? v : (/^-?\d+(\.\d+)?$/.test(String(v).trim()) ? +v : null);
    if (n != null) {
      if (F === '#,##0') return Math.round(n).toLocaleString('en-US');
      if (F === '0.00') return n.toFixed(2);
      if (F === '#,##0.00') return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return String(v);
    }
    return String(v);
  }
  /* ---------- tiny Excel formula evaluator (IF, ROUND, SUM, COUNT, COUNTA, COUNTIF, arithmetic, comparisons) ---------- */
  function evalFormulas(spec, raw) {
    const memo = {}, F = spec.formulas;
    const cellVal = a => { if (a in F) return evalCell(a); const v = raw[a]; if (v == null || v === '') return ''; if (typeof v === 'number') return v; const s = String(v); return /^-?\d+(\.\d+)?$/.test(s.trim()) ? +s : s; };
    const range = (a, b) => { const [r1, c1] = A2RC(a), [r2, c2] = A2RC(b), out = []; for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(cellVal(L(c) + r)); return out; };
    function evalCell(a) {
      if (a in memo) return memo[a]; memo[a] = '';
      const src = F[a].replace(/^=/, ''); let i = 0;
      const toks = []; const re = /\s*(?:(\d+\.?\d*)|("(?:[^"]|"")*")|([A-Z]+\d+(?::[A-Z]+\d+)?)|([A-Z]+)\s*\(|(<=|>=|<>|[-+*/&=<>(),]))/gy;
      let m; while (i < src.length && (re.lastIndex = i, m = re.exec(src))) { i = re.lastIndex; if (m[1]) toks.push(['n', +m[1]]); else if (m[2]) toks.push(['s', m[2].slice(1, -1).replace(/""/g, '"')]); else if (m[3]) toks.push(['r', m[3]]); else if (m[4]) toks.push(['f', m[4]]); else toks.push(['o', m[5]]); }
      let p = 0; const peek = () => toks[p], next = () => toks[p++];
      const num = x => typeof x === 'number' ? x : (x === '' ? 0 : (isNaN(+x) ? 0 : +x));
      function args() { const a = []; if (peek() && peek()[1] === ')') { p++; return a; } for (;;) { a.push(cmp()); const t = next(); if (t[1] === ')') break; } return a; }
      function prim() {
        const t = next();
        if (t[0] === 'n' || t[0] === 's') return t[1];
        if (t[0] === 'r') { if (t[1].includes(':')) { const [x, y] = t[1].split(':'); return range(x, y); } return cellVal(t[1]); }
        if (t[0] === 'o' && t[1] === '(') { const v = cmp(); p++; return v; }
        if (t[0] === 'o' && t[1] === '-') return -num(prim());
        if (t[0] === 'f') {
          const name = t[1];
          if (name === 'IF') { const a = args(); return a[0] && a[0] !== '' && a[0] !== 0 ? a[1] : (a.length > 2 ? a[2] : false); }
          const a = args(), flat = a.flat();
          switch (name) {
            case 'ROUND': { const k = Math.pow(10, num(a[1])); return Math.round(num(a[0]) * k) / k; }
            case 'SUM': return flat.filter(x => typeof x === 'number').reduce((s, x) => s + x, 0);
            case 'COUNT': return flat.filter(x => typeof x === 'number').length;
            case 'COUNTA': return flat.filter(x => x !== '' && x != null).length;
            case 'COUNTIF': return a[0].filter(x => String(x).toUpperCase() === String(a[1]).toUpperCase()).length;
            default: return '';
          }
        }
        return '';
      }
      function term() { let v = prim(); while (peek() && ['*', '/'].includes(peek()[1])) { const o = next()[1], r = prim(); v = o === '*' ? num(v) * num(r) : num(v) / num(r); } return v; }
      function add() { let v = term(); while (peek() && ['+', '-', '&'].includes(peek()[1])) { const o = next()[1], r = term(); v = o === '&' ? String(v) + String(r) : o === '+' ? num(v) + num(r) : num(v) - num(r); } return v; }
      function cmp() { let v = add(); while (peek() && ['=', '<>', '<', '>', '<=', '>='].includes(peek()[1])) { const o = next()[1], r = add(); const a = typeof v === 'string' || typeof r === 'string' ? [String(v), String(r)] : [v, r];
          v = o === '=' ? a[0] === a[1] : o === '<>' ? a[0] !== a[1] : o === '<' ? a[0] < a[1] : o === '>' ? a[0] > a[1] : o === '<=' ? a[0] <= a[1] : a[0] >= a[1]; } return v; }
      try { const v = cmp(); memo[a] = v === true ? 'TRUE' : v === false ? 'FALSE' : v; } catch (e) { memo[a] = ''; }
      return memo[a];
    }
    const out = {}; for (const a in F) out[a] = evalCell(a); return out;
  }
  /* record -> raw cell values {addr: value} + computed */
  function cellValues(spec, rec) {
    const raw = {}, f = rec.f || {};
    spec.fields.forEach(fd => { const v = f[fd.key]; if (v !== undefined && v !== '') raw[fd.addr] = fd.type === 'number' || fd.type === 'select12' ? (isNaN(+v) || String(v).trim() === '' ? v : +v) : v; });
    const T = spec.table;
    (rec.rows || []).slice(0, T.last - T.first + 1).forEach((row, i) => { const r = T.first + i;
      T.cols.forEach(c => { if (!c.input) return; const v = row[c.key]; if (v === undefined || v === '') return; raw[c.letter + r] = c.type === 'number' && String(v).trim() !== '' && !isNaN(+v) ? +v : v; }); });
    const comp = evalFormulas(spec, raw);
    return { raw, comp };
  }
  function displayMap(spec, rec) {
    const { raw, comp } = cellValues(spec, rec), out = {}, typeOf = {};
    spec.fields.forEach(fd => typeOf[fd.addr] = fd.type);
    const T = spec.table; T.cols.forEach(c => { for (let r = T.first; r <= T.last; r++) typeOf[c.letter + r] = c.type; });
    for (const a in raw) out[a] = fmt(raw[a], (spec.styles[(spec.cells[a] || {}).s] || {}).fmt, typeOf[a]);
    for (const a in comp) out[a] = fmt(comp[a], (spec.styles[(spec.cells[a] || {}).s] || {}).fmt);
    return { out, raw, comp, entered: new Set(Object.keys(raw)) };
  }
  /* ---------- HTML preview ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const BW = { thin: 1, hair: 1, dotted: 1, dashed: 1, medium: 2, mediumDashed: 2, thick: 3, double: 3 };
  function html(spec, rec, opts = {}) {
    const g = geo(spec), dm = displayMap(spec, rec), blue = opts.valueColor || '#0000FF';
    let h = `<div class="drsheet" style="position:relative;width:${g.W}px;height:${g.H}px;background:#fff;font-family:Arial,Helvetica,sans-serif">`;
    g.boxes.forEach(b => {
      const st = b.st, f = st.font || {}, al = st.align || {}, txt = b.v != null && !String(b.v).startsWith('=') ? fmt(b.v, st.fmt) : (dm.out[b.addr] ?? '');
      const isVal = dm.entered.has(b.addr), field = opts.fieldAt && opts.fieldAt[b.addr];
      const bord = ['top', 'right', 'bottom', 'left'].map(s => b.bd[s] ? `border-${s}:${BW[b.bd[s][0]] || 1}px solid ${b.bd[s][1]};` : '').join('');
      const ja = { center: 'center', right: 'flex-end', left: 'flex-start', centerContinuous: 'center' }[al.h] || (typeof (dm.raw[b.addr] ?? dm.comp[b.addr]) === 'number' ? 'flex-end' : 'flex-start');
      const va = { top: 'flex-start', center: 'center' }[al.v] || 'flex-end';
      if (!txt && !st.fill && !bord && !field) return;
      h += `<div class="drc${field ? ' drf' : ''}"${field ? ` data-fkey="${esc(field)}" title="Click to edit"` : ''} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;box-sizing:border-box;${bord}${st.fill ? `background:${st.fill};` : ''}display:flex;flex-direction:column;justify-content:${va};align-items:stretch;overflow:hidden;padding:0 2px">`;
      const sc = fitScale(txt, (f.sz || 11) * 4 / 3, f.b, b.w, al.wrap);
      if (txt) h += `<div style="font-size:${(f.sz || 11) * 4 / 3 * sc}px;line-height:1.15;font-weight:${f.b ? 700 : 400};font-style:${f.i ? 'italic' : 'normal'};color:${isVal ? blue : (f.color || '#000')};white-space:${al.wrap || String(txt).includes('\n') ? 'pre-wrap' : 'pre'};text-align:${({ flex_start: 'left' })[ja] || (ja === 'center' ? 'center' : ja === 'flex-end' ? 'right' : 'left')};overflow:hidden">${esc(txt)}</div>`;
      h += `</div>`;
    });
    const im = spec.image; h += `<img src="${im.src}" alt="MGL" style="position:absolute;left:${g.cx[im.col]}px;top:${g.ry[im.row]}px;width:${im.w}px;height:${im.h}px">`;
    return h + '</div>';
  }
  /* ---------- PDF ---------- */
  const hex = c => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c || '#000000'); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0]; };
  const pdfSafe = s => String(s).replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/→/g, '->').replace(/[^\x00-\xFF€–—‘’“”•…]/g, '');
  function drawPDF(doc, spec, rec, opts = {}) {
    const g = geo(spec), dm = displayMap(spec, rec), PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight();
    const [ml, mr, mt, mb] = (spec.margins || [0.4, 0.4, 0.4, 0.4]).map(x => x * 72);
    const Wpt = g.W * 0.75, Hpt = g.H * 0.75, s = Math.min((PW - ml - mr) / Wpt, (PH - mt - mb) / Hpt) * 0.75, ox = ml + ((PW - ml - mr) - g.W * s) / 2, oy = mt;
    const X = x => ox + x * s, Y = y => oy + y * s, blue = hex(opts.valueColor || '#0000FF');
    g.boxes.forEach(b => { if (b.st.fill) { doc.setFillColor(...hex(b.st.fill)); doc.rect(X(b.x), Y(b.y), b.w * s, b.h * s, 'F'); } });
    const im = spec.image; try { doc.addImage(im.src, 'PNG', X(g.cx[im.col]), Y(g.ry[im.row]), im.w * s, im.h * s); } catch (e) {}
    g.boxes.forEach(b => {
      const st = b.st, f = st.font || {}, al = st.align || {};
      const txt = b.v != null && !String(b.v).startsWith('=') ? fmt(b.v, st.fmt) : (dm.out[b.addr] ?? '');
      if (!txt) return;
      const fs = (f.sz || 11) * 4 / 3 * s * fitScale(txt, (f.sz || 11) * 4 / 3, f.b, b.w, al.wrap), pad = 2 * s, isVal = dm.entered.has(b.addr);
      doc.setFont('helvetica', f.b && f.i ? 'bolditalic' : f.b ? 'bold' : f.i ? 'italic' : 'normal'); doc.setFontSize(fs * 72 / 72); doc.setTextColor(...(isVal ? blue : hex(f.color)));
      const wrap = al.wrap || String(txt).includes('\n');
      const lines = wrap ? doc.splitTextToSize(pdfSafe(txt), b.w * s - 2 * pad) : [pdfSafe(txt)];
      const lh = fs * 1.15, th = lines.length * lh;
      const num = typeof (dm.raw[b.addr] ?? dm.comp[b.addr]) === 'number';
      const ha = al.h || (num ? 'right' : 'left');
      let y0 = al.v === 'top' ? Y(b.y) + pad + fs * 0.82 : al.v === 'center' ? Y(b.y) + (b.h * s - th) / 2 + fs * 0.82 : Y(b.y) + b.h * s - th - pad * 0.5 + fs * 0.82;
      const xx = ha === 'center' || ha === 'centerContinuous' ? X(b.x) + b.w * s / 2 : ha === 'right' ? X(b.x) + b.w * s - pad : X(b.x) + pad;
      doc.saveGraphicsState(); doc.rect(X(b.x), Y(b.y), b.w * s, b.h * s, null); doc.clip(); doc.discardPath();
      lines.forEach((ln, k) => doc.text(ln, xx, y0 + k * lh, { align: ha === 'center' || ha === 'centerContinuous' ? 'center' : ha === 'right' ? 'right' : 'left', baseline: 'alphabetic' }));
      doc.restoreGraphicsState();
    });
    const LW = { thin: 0.75, hair: 0.4, dotted: 0.75, dashed: 0.75, medium: 1.5, mediumDashed: 1.5, thick: 2.25, double: 2 };
    g.boxes.forEach(b => {
      const seg = (side, x1, y1, x2, y2) => { const d = b.bd[side]; if (!d) return; doc.setDrawColor(...hex(d[1])); doc.setLineWidth((LW[d[0]] || 0.75) * s / 0.75 * 0.75); doc.line(x1, y1, x2, y2); };
      const x1 = X(b.x), y1 = Y(b.y), x2 = X(b.x + b.w), y2 = Y(b.y + b.h);
      seg('top', x1, y1, x2, y1); seg('bottom', x1, y2, x2, y2); seg('left', x1, y1, x1, y2); seg('right', x2, y1, x2, y2);
    });
  }
  function pdf(spec, rec, opts = {}) { const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true }); doc.setProperties({ title: `${spec.title} ${rec.f?.dr_no || ''}`.trim(), author: 'Miami Global Lines', creator: 'MGL Documentation Receipt' }); drawPDF(doc, spec, rec, opts); return doc; }
  /* ---------- Word (.docx) ---------- */
  const xe = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  const DB = { thin: ['single', 4], hair: ['single', 2], dotted: ['dotted', 4], dashed: ['dashed', 4], medium: ['single', 12], mediumDashed: ['dashed', 12], thick: ['single', 18], double: ['double', 4] };
  function docx(spec, rec, opts = {}) {
    const g = geo(spec), dm = displayMap(spec, rec), blue = (opts.valueColor || '#0000FF').slice(1);
    const pageW = 11906, pageH = 16838, mar = 576, availW = pageW - 2 * mar, availH = pageH - 2 * mar - 300;
    const s = Math.min(availW / (g.W * 15), availH / (g.H * 15));         // px -> twips is *15
    const colTw = g.cw.map(w => Math.round(w * 15 * s)), rowTw = g.rh.map(h => Math.max(20, Math.round(h * 15 * s)));
    const tblW = colTw.reduce((a, b) => a + b, 0);
    const box = {}; g.boxes.forEach(b => box[b.r1 + ',' + b.c1] = b);
    const cover = {}; g.boxes.forEach(b => { for (let r = b.r1; r <= b.r2; r++) cover[r + ',' + b.c1] = b; });
    const brd = (side, d) => d ? `<w:${side} w:val="${DB[d[0]] ? DB[d[0]][0] : 'single'}" w:sz="${DB[d[0]] ? DB[d[0]][1] : 4}" w:space="0" w:color="${d[1].slice(1)}"/>` : `<w:${side} w:val="nil"/>`;
    let rows = '';
    for (let r = 1; r <= spec.rows.length; r++) {
      let tcs = '';
      for (let c = 1; c <= spec.cols.length;) {
        const b = cover[r + ',' + c];
        if (!b) { c++; continue; }
        const span = b.c2 - b.c1 + 1, w = colTw.slice(b.c1 - 1, b.c2).reduce((a, x) => a + x, 0), st = b.st, f = st.font || {}, al = st.align || {};
        const first = r === b.r1, last = r === b.r2;
        const sideSt = (rr, cc) => (spec.styles[(spec.cells[L(cc) + rr] || { s: b.st === undefined ? 0 : spec.cells[b.addr].s }).s] || {}).border || {};
        const bd = { top: first ? b.bd.top : null, bottom: last ? b.bd.bottom : null, left: sideSt(r, b.c1).left || b.bd.left, right: sideSt(r, b.c2).right || b.bd.right };
        let tcPr = `<w:tcW w:w="${w}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${b.r2 > b.r1 ? (first ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>') : ''}<w:tcBorders>${brd('top', bd.top)}${brd('left', bd.left)}${brd('bottom', bd.bottom)}${brd('right', bd.right)}</w:tcBorders>${st.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${st.fill.slice(1)}"/>` : ''}<w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="${Math.round(30 * s)}" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="${Math.round(30 * s)}" w:type="dxa"/></w:tcMar><w:vAlign w:val="${al.v === 'top' ? 'top' : al.v === 'center' ? 'center' : 'bottom'}"/>`;
        let txt = first ? (b.v != null && !String(b.v).startsWith('=') ? fmt(b.v, st.fmt) : (dm.out[b.addr] ?? '')) : '';
        const isVal = dm.entered.has(b.addr), sz = Math.max(7, Math.round((f.sz || 9) * s * 4 / 3 * 0.75 * 2 * fitScale(txt, (f.sz || 9) * 4 / 3, f.b, b.w - 6, al.wrap)));
        const num = typeof (dm.raw[b.addr] ?? dm.comp[b.addr]) === 'number', ha = al.h || (num ? 'right' : 'left');
        const jc = ha === 'center' || ha === 'centerContinuous' ? 'center' : ha === 'right' ? 'right' : 'left';
        const rPr = `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${f.b ? '<w:b/>' : ''}${f.i ? '<w:i/>' : ''}<w:color w:val="${isVal ? blue : (f.color || '#000000').slice(1)}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
        let img = '';
        if (first && b.r1 === spec.image.row + 1 && b.c1 === spec.image.col + 1) {
          const cxE = Math.round(spec.image.w * 9525 * s), cyE = Math.round(spec.image.h * 9525 * s);
          img = `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cxE}" cy="${cyE}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="1" name="MGL logo"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cxE}" cy="${cyE}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
        }
        const lines = String(txt).split('\n');
        const runs = lines.map((ln, k) => `${k ? `<w:r>${rPr}<w:br/></w:r>` : ''}<w:r>${rPr}<w:t xml:space="preserve">${xe(ln)}</w:t></w:r>`).join('');
        tcs += `<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="${jc}"/><w:rPr><w:sz w:val="${sz}"/></w:rPr></w:pPr>${img}${txt !== '' ? runs : ''}</w:p></w:tc>`;
        c = b.c2 + 1;
      }
      rows += `<w:tr><w:trPr><w:trHeight w:val="${rowTw[r - 1]}" w:hRule="exact"/><w:cantSplit/></w:trPr>${tcs}</w:tr>`;
    }
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body><w:tbl><w:tblPr><w:tblW w:w="${tblW}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="30" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="30" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${colTw.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p><w:sectPr><w:pgSz w:w="${pageW}" w:h="${pageH}"/><w:pgMar w:top="${mar}" w:right="${mar}" w:bottom="${mar}" w:left="${mar}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const u = fflate.strToU8, png = Uint8Array.from(atob(spec.image.src.split(',')[1]), ch => ch.charCodeAt(0));
    const files = {
      '[Content_Types].xml': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
      '_rels/.rels': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>`),
      'word/styles.xml': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="16"/><w:szCs w:val="16"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="30" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="30" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`),
      'docProps/core.xml': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xe(spec.title + ' ' + (rec.f?.dr_no || ''))}</dc:title><dc:creator>Miami Global Lines</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
      'word/document.xml': u(docXml), 'word/media/logo.png': png
    };
    return new Blob([fflate.zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  /* ---------- Excel: fill the original template ---------- */
  const serial = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s)); if (!m) return null; const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0); return ms / 864e5 + 25569; };
  const timeSerial = s => { const m = /(\d{1,2}):(\d{2})/.exec(String(s)); return m ? (+m[1] * 60 + +m[2]) / 1440 : null; };
  function xlsx(spec, rec, opts = {}) {
    const z = fflate.unzipSync(Uint8Array.from(atob(spec.xlsx), ch => ch.charCodeAt(0)));
    const dec = k => fflate.strFromU8(z[k]), enc = s => fflate.strToU8(s), NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const { raw, comp } = cellValues(spec, rec);
    const typeOf = {}; spec.fields.forEach(fd => typeOf[fd.addr] = fd.type); spec.table.cols.forEach(c => { for (let r = spec.table.first; r <= spec.table.last; r++) typeOf[c.letter + r] = c.type; });
    const sd = new DOMParser().parseFromString(dec('xl/worksheets/sheet1.xml'), 'application/xml');
    const cells = {}; [...sd.getElementsByTagNameNS(NS, 'c')].forEach(c => cells[c.getAttribute('r')] = c);
    const rowsEl = {}; [...sd.getElementsByTagNameNS(NS, 'row')].forEach(r => rowsEl[r.getAttribute('r')] = r);
    const ensure = a => { if (cells[a]) return cells[a]; const [r] = A2RC(a); let row = rowsEl[r]; if (!row) return null; const c = sd.createElementNS(NS, 'c'); c.setAttribute('r', a);
      const after = [...row.children].find(x => A2RC(x.getAttribute('r'))[1] > A2RC(a)[1]); row.insertBefore(c, after || null); cells[a] = c; return c; };
    const clear = c => { while (c.firstChild) c.removeChild(c.firstChild); c.removeAttribute('t'); };
    for (const a in raw) {
      const c = ensure(a); if (!c) continue; clear(c); let v = raw[a]; const t = typeOf[a];
      if (opts.blue !== false && spec.stylemap[c.getAttribute('s')]) c.setAttribute('s', spec.stylemap[c.getAttribute('s')]);
      let n = null;
      if ((t === 'date' || t === 'datetime') && serial(v) != null) n = serial(v);
      else if (t === 'time' && timeSerial(v) != null) n = timeSerial(v);
      else if (typeof v === 'number') n = v;
      if (n != null) { const ve = sd.createElementNS(NS, 'v'); ve.textContent = String(n); c.appendChild(ve); }
      else { c.setAttribute('t', 'inlineStr'); const is = sd.createElementNS(NS, 'is'), te = sd.createElementNS(NS, 't'); te.setAttribute('xml:space', 'preserve'); te.textContent = String(v); is.appendChild(te); c.appendChild(is); }
    }
    for (const a in comp) { const c = cells[a]; if (!c) continue; [...c.getElementsByTagNameNS(NS, 'v')].forEach(x => x.remove()); const v = comp[a]; if (v === '' || v == null) { c.setAttribute('t', 'str'); const ve = sd.createElementNS(NS, 'v'); ve.textContent = ''; c.appendChild(ve); continue; }
      if (typeof v === 'number') c.removeAttribute('t'); else c.setAttribute('t', 'str'); const ve = sd.createElementNS(NS, 'v'); ve.textContent = String(v); c.appendChild(ve); }
    z['xl/worksheets/sheet1.xml'] = enc(new XMLSerializer().serializeToString(sd));
    // keep only the "Dock Receipt" sheet
    let wb = dec('xl/workbook.xml').replace(/<sheet [^>]*r:id="rId[23]"[^>]*\/>/g, '').replace(/<definedName[^>]*localSheetId="[12]"[^>]*>[^<]*<\/definedName>/g, '');
    z['xl/workbook.xml'] = enc(wb);
    z['xl/_rels/workbook.xml.rels'] = enc(dec('xl/_rels/workbook.xml.rels').replace(/<Relationship [^>]*Id="rId[23]"[^>]*\/>/g, ''));
    ['xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml', 'xl/worksheets/_rels/sheet2.xml.rels', 'xl/drawings/drawing2.xml', 'xl/drawings/_rels/drawing2.xml.rels', 'xl/media/image2.png'].forEach(k => delete z[k]);
    z['[Content_Types].xml'] = enc(dec('[Content_Types].xml').replace(/<Override PartName="\/xl\/worksheets\/sheet[23]\.xml"[^>]*\/>/g, '').replace(/<Override PartName="\/xl\/drawings\/drawing2\.xml"[^>]*\/>/g, ''));
    z['docProps/core.xml'] && (z['docProps/core.xml'] = enc(dec('docProps/core.xml').replace(/<dc:title>[^<]*<\/dc:title>/, '').replace('</cp:coreProperties>', `<dc:title>${xe(spec.title + ' ' + (rec.f?.dr_no || ''))}</dc:title></cp:coreProperties>`)));
    return new Blob([fflate.zipSync(z)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  return { geo, html, pdf, drawPDF, docx, xlsx, displayMap, cellValues, fmt, evalFormulas };
})();
