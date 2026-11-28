/* XLSXLite — minimal, dependency-light Excel (.xlsx) reader/writer + CSV parser (uses fflate). */
window.XLSXLite = (() => {
  const dec = u => fflate.strFromU8(u);
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  const colIdx = ref => { const m = /^([A-Z]+)/.exec(ref || ''); if (!m) return -1; let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const serialToISO = v => { const d = new Date(Math.round((v - 25569) * 864e5)); return isNaN(d) ? String(v) : d.toISOString().slice(0, 10); };
  function readXLSX(buf) {
    const files = fflate.unzipSync(new Uint8Array(buf));
    const get = p => files[p] ? dec(files[p]) : null;
    const wb = get('xl/workbook.xml'); if (!wb) throw new Error('Not a valid .xlsx workbook');
    const rels = {}; const rx = get('xl/_rels/workbook.xml.rels');
    if (rx) all(xml(rx), 'Relationship').forEach(r => rels[r.getAttribute('Id')] = r.getAttribute('Target'));
    const ss = []; const sx = get('xl/sharedStrings.xml');
    if (sx) all(xml(sx), 'si').forEach(si => ss.push(all(si, 't').map(t => t.textContent).join('')));
    const dateStyles = new Set(); const st = get('xl/styles.xml');
    if (st) { const d = xml(st), custom = {}; all(d, 'numFmt').forEach(n => custom[n.getAttribute('numFmtId')] = n.getAttribute('formatCode') || '');
      const xfs = d.getElementsByTagNameNS('*', 'cellXfs')[0];
      if (xfs) [...xfs.children].forEach((xf, i) => { const id = +xf.getAttribute('numFmtId'); const code = (custom[id] || '').replace(/"[^"]*"|\[[^\]]*\]/g, '');
        if (BUILTIN_DATE.has(id) || (/[dy]/i.test(code) && !/^[#0.,%\s]*$/.test(code))) dateStyles.add(i); }); }
    const sheets = [];
    all(xml(wb), 'sheet').forEach(sh => {
      const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let target = rels[rid] || ''; target = target.replace(/^\/?xl\//, ''); const path = 'xl/' + target.replace(/^\//, '');
      const sx2 = get(path); if (!sx2) return;
      const rows = [];
      all(xml(sx2), 'row').forEach(row => {
        const ri = (+row.getAttribute('r') || rows.length + 1) - 1, out = [];
        all(row, 'c').forEach((c, k) => {
          const ci = c.getAttribute('r') ? colIdx(c.getAttribute('r')) : k, t = c.getAttribute('t'), s = +c.getAttribute('s');
          const v = c.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
          let val;
          if (t === 's') val = ss[+v] ?? '';
          else if (t === 'inlineStr') val = all(c, 't').map(x => x.textContent).join('');
          else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
          else if (t === 'str' || t === 'e') val = v;
          else if (v !== '' && dateStyles.has(s) && !isNaN(+v)) val = serialToISO(+v);
          else val = v;
          out[ci] = val;
        });
        rows[ri] = Array.from(out, x => x ?? '');
      });
      sheets.push({ name: sh.getAttribute('name'), rows: Array.from(rows, r => r || []) });
    });
    return sheets;
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = [',', ';', '\t', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
      if (ch === '"') q = true; else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return [{ name: 'CSV', rows }];
  }
  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv')) return parseCSV(await file.text());
    if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return readXLSX(await file.arrayBuffer());
    if (name.endsWith('.xls')) throw new Error('Old Excel 97-2003 (.xls) files are not supported — open it in Excel and "Save As" .xlsx or .csv');
    throw new Error('Please upload a .csv or .xlsx file');
  }
  /* ---- writer ---- */
  const escX = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  function sheetXML(rows, widths) {
    const cols = widths ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => { const ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
      return typeof v === 'number' ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${escX(v)}</t></is></c>`; }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`;
  }
  function writeXLSX(sheets) {
    const u = fflate.strToU8, f = {};
    f['[Content_Types].xml'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
    f['_rels/.rels'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    f['xl/workbook.xml'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${escX(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
    f['xl/_rels/workbook.xml.rels'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    f['xl/styles.xml'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF005AAA"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`);
    sheets.forEach((s, i) => f[`xl/worksheets/sheet${i + 1}.xml`] = u(sheetXML(s.rows, s.widths)));
    return new Blob([fflate.zipSync(f)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  return { readFile, readXLSX, parseCSV, writeXLSX };
})();
