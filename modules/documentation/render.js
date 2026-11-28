/* MGL Documentation — renderers
 * HBL: exact replica of the MGL House Bill of Lading (632 x 842 pt, Calibri) → HTML preview, PDF, Word, Excel
 * SI : Master B/L shipping instruction in INTTRA field order → HTML, PDF, Word, Excel                       */
window.BLR = (() => {
  const PW = 632, PH = 842;
  /* ---------- the HBL form, measured from the MGL template (points, origin top-left) ---------- */
  const LINES = [[318.1,708.7,504.9,708.7,.36],[14.9,53.3,270.9,53.3,.96],[272.4,80,616.3,80,.96],[14.9,112.2,270.9,112.2,.96],[272.4,177.2,616.3,177.2,.96],[16.1,324,270.9,324,.96],[272.4,358.7,617.5,358.7,.96],[14.9,385.3,617.5,385.3,.96],[14.9,411.7,617.5,411.7,.96],[14.9,427.1,617.5,427.1,.96],[14.9,442.1,617.5,442.1,.96],[14.9,620.8,150.7,620.8,.96],[14.9,776.4,30.3,776.4,.96],[293.9,776.4,617.5,776.4,.96],[270.9,53.6,617.7,53.6,1.44],[270.9,112.4,617.7,112.4,1.44],[14.7,190.3,617.7,190.3,1.44],[14.7,358.9,272.4,358.9,1.44],[150.7,621,648.5,621,1.44],[15.9,641.4,648.5,641.4,1.44],
    [30.1,659.3,294.1,659.3,.48],[30.1,672.2,294.1,672.2,.48],[30.1,751,294.1,751,.48],[30.1,776.7,294.1,776.7,.48],[15.4,52.9,15.4,189.6,.96],[15.4,359.6,15.4,776.9,.96],[99.5,426.6,99.5,620.3,.96],[150.2,323.5,150.2,358.2,.96],[150.2,359.6,150.2,411.2,.96],[150.2,426.6,150.2,621.3,.96],[271.6,359.6,271.6,411.2,.96],[441.4,54.3,441.4,111.7,.96],[449.3,426.6,449.3,620.3,.96],[525.6,426.6,525.6,620.3,.96],[617,191,617,620.3,.96],[617,642.1,617,776.9,.96],[648,621.7,648,640.7,.96],[15.4,189.6,15.4,359.6,1.44],[271.6,52.9,271.6,359.6,1.44],[617,54.3,617,191,1.44],
    [30.3,659,30.3,776,.48],[150.2,659,150.2,776,.48],[222.1,659,222.1,776,.48],[293.9,659.5,293.9,776,.48],[308.6,642.1,308.6,776,2.16],[339.6,621.7,339.6,640.7,2.16],[311.9,750.4,466.3,750.4,.6]];
  const LBL = (x, t, s, text, b) => ({ x, t, s, text, b });
  const LABELS = [LBL(17.6,59.2,5,'SHIPPER/EXPORTER'),LBL(274.4,59.2,5,'DOCUMENT NUMBER'),LBL(444.6,59.2,5,'BILL OF LADING NO'),LBL(274.4,87.8,5,'EXPORT REFERENCES'),LBL(444.6,87.8,5,'MGL REFERENCES'),LBL(17.6,118.1,5,'CONSIGNED TO'),LBL(274.4,118,5,'FORWARDING AGENT (Name and address - references)'),LBL(274.4,184.6,5,'PLACE OF ACCEPTANCE'),
    LBL(17.6,196,5,'NOTIFY PARTY INTERMEDIATE CONSIGNEE (Name and address)'),LBL(17.6,329.7,5,'PRECARRIAGE BY'),LBL(153.4,329.7,5,'PLACE OF RECEIPT'),LBL(17.6,364.6,5.1,'VESSEL'),LBL(153.4,364.6,5.1,'PORT OF LOADING'),LBL(274.4,364.6,5.1,'LOADING PIER/TERMINAL'),LBL(17.6,390.9,5.1,'FOREIGN PORT OF UNLOADING (Vessel and air only)'),LBL(153.4,390.9,5.1,'FOR TRANSHIPMENT TO'),LBL(274.4,391,5.1,'TYPE OF MOVE'),
    LBL(207.6,422.2,5.1,'PARTICULARS FURNISHED BY SHIPPER',1),LBL(17.6,433,6,'MARKS AND NUMBERS'),LBL(110.5,433,6,'NO. OF PKGS.'),LBL(193.9,433,6,'DESCRIPTION OF PACKAGES AND GOODS'),LBL(459.1,433,6,'Gross Weight (Kilos)'),LBL(528.7,433,6,'MEASUREMENT (CBM)'),
    LBL(288.7,626.8,5.1,'SEE CLAUSE DECLARED'),LBL(342.2,626.8,5.1,'These commodities, technology or software were exported from the United States in accordance with the Export Administration Regulations. Diversion'),LBL(342.2,632.8,5.1,'contrary to USA law prohibited'),LBL(17.6,632.8,5.1,'VALUE:'),
    LBL(32.9,664.6,5.1,'FREIGHT / CHARGES'),LBL(152.8,664.6,5.1,'PREPAID'),LBL(224.6,664.6,5.1,'COLLECT'),LBL(32.9,763.7,5,'GRAND TOTAL'),LBL(311.2,703.7,6,'By'),
    LBL(327.4,757,6,'Mo'),LBL(354.6,757,6,'Day'),LBL(378.8,757,6,'Year'),LBL(404.6,757,6,'Place'),LBL(436.4,757,6,'BL NO')];
  const TERMS = o => [`RECEIVED BY ${o.company} FOR shipment by ocean vessel, between`, 'port of loading and port of discharge, and from place of acceptance to place of final delivery as indicated above; the goods',
    'as specified above in apparent good order and condition unless otherwise stated. The goods to be delivered at the above-', 'mentioned port of discharge or place of final delivery, whichever applies, subject to term contained on the reverse side',
    `hereof, to which the shipper agrees by accepting the Bill of Lading. In witness whereof ${o.originalsWords} original Bill of Lading have`, 'been signed. If not otherwise stated above, one of which being accomplished the other(s) to be void'];
  const TERMS_TOP = [647.5, 656.4, 665.8, 675.2, 684.7, 694.1];
  const F = (key, x, t, w, s, n = 1, lh = 0, label) => ({ key, x, t, w, s, n, lh: lh || s * 1.22, label });
  const FIELDS = [F('shipper',15.8,70.1,252,9,4,11,'Shipper / exporter'),F('document_no',274.4,71.8,164,8.1,1,0,'Document number'),F('bl_no',444.6,71.8,171,8.1,1,0,'Bill of lading no'),F('export_refs',276.2,100.4,162,8.1,1,0,'Export references'),F('mgl_ref',446.4,100.4,168,8.1,1,0,'MGL references'),
    F('consignee',15.8,135.1,252,9,5,11,'Consigned to'),F('forwarding_agent',274.4,125.3,340,9,4,11,'Forwarding agent'),F('place_of_acceptance',345,181.6,270,8.1,1,0,'Place of acceptance'),F('delivery_agent',272.4,201,343,9,14,10.95,'For cargo release contact (destination agent)'),
    F('notify',16.2,214.1,253,9,10,10.95,'Notify party'),F('precarriage',17.6,341.8,131,8.1,1,0,'Precarriage by'),F('place_of_receipt',153.4,341.8,117,8.1,1,0,'Place of receipt'),F('vessel',17.6,377.1,131,8.1,1,0,'Vessel / voyage'),F('pol',155.2,377.1,115,8.1,1,0,'Port of loading'),F('loading_pier',274.4,377.1,341,8.1,1,0,'Loading pier / terminal'),
    F('pod',17.6,403.5,131,8.1,1,0,'Foreign port of unloading'),F('transhipment',153.4,403.5,117,8.1,1,0,'For transhipment to'),F('type_of_move',274.4,398.3,341,9,1,0,'Type of move'),
    F('marks',17.6,448.8,81,8.1,17,10.2,'Marks and numbers'),F('pkgs',102.5,448.8,47,9,15,12,'No. of pkgs'),F('description',152.4,448.8,296,9,14,12,'Description of packages and goods'),F('gross',451.6,448.8,73,9,14,12,'Gross weight'),F('measure',527.9,448.8,88,9,14,12,'Measurement'),
    F('declared_value',36,632.8,240,5.1,1,0,'Declared value'),F('charge_name',32.9,676,116,6,8,9,'Charge'),F('charge_prepaid',152.8,676,68,6,8,9,'Prepaid'),F('charge_collect',224.6,676,68,6,8,9,'Collect'),F('total_prepaid',152.8,763.7,68,5,1,0,'Total prepaid'),F('total_collect',224.6,763.7,68,5,1,0,'Total collect'),
    F('signed_as',323.3,712.7,292,6.5,1,0,'Signed as'),F('issue_md',325.9,731,48,6,1,0,'Month / day'),F('issue_year',374.6,731,26,6,1,0,'Year'),F('issue_place',403,731,27,6,1,0,'Place'),F('issue_blno',431.4,731,184,6,1,0,'B/L no')];
  const LOGO = { x: 27.7, y: 1.2, w: 101.5, h: 35 }, TITLE = { x: 420, base: 32.5, s: 8, text: 'HOUSE BILL OF LADING' };
  const base = (t, s) => t + s * 0.76;                         // Calibri ascent

  /* ---------- text measuring & wrapping (Carlito = Calibri metrics) ---------- */
  let cv; const measure = (txt, s, b) => { cv = cv || document.createElement('canvas').getContext('2d'); cv.font = `${b ? 'bold ' : ''}${s}px Carlito, Calibri, Arial`; return cv.measureText(String(txt)).width; };
  function wrapLines(text, f) {
    const out = []; String(text ?? '').replace(/\r/g, '').split('\n').forEach(par => {
      if (f.n === 1) { out.push(par); return; }
      if (measure(par, f.s) <= f.w) { out.push(par); return; }
      let line = ''; par.split(/(\s+)/).forEach(tok => { if (measure(line + tok, f.s) > f.w && line.trim()) { out.push(line.trimEnd()); line = tok.trimStart(); } else line += tok; }); if (line) out.push(line);
    });
    return out;
  }
  /* fit: single-line fields shrink to width; multi-line fields keep size (overflow is reported by checks) */
  function placed(vals) {
    const items = [];
    FIELDS.forEach(f => {
      const v = vals[f.key]; if (v == null || v === '') return;
      const lines = wrapLines(v, f).slice(0, f.n + 6);
      lines.forEach((ln, i) => { if (ln === '') return; let s = f.s; if (f.n === 1) { const w = measure(ln, s); if (w > f.w) s = Math.max(4.2, s * f.w / w); } items.push({ key: f.key, x: f.x, t: f.t + i * f.lh, s, text: ln, over: i >= f.n }); });
    });
    return items;
  }
  function overflow(vals) { const o = []; FIELDS.forEach(f => { const v = vals[f.key]; if (!v) return; const n = wrapLines(v, f).length; if (n > f.n) o.push({ key: f.key, label: f.label, lines: n, max: f.n }); }); return o; }

  /* ---------- HBL → HTML (pt-accurate preview, click a block to edit) ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function html(vals, o = {}) {
    const k = o.scale || 4 / 3, P = v => (v * k).toFixed(2) + 'px';
    let h = `<div class="hbl-sheet" style="position:relative;width:${P(PW)};height:${P(PH)};background:#fff;font-family:Carlito,Calibri,Arial,sans-serif;color:#000;overflow:hidden">`;
    if (o.logo !== false) h += `<img src="${window.MGL_LOGO}" alt="MGL" style="position:absolute;left:${P(LOGO.x)};top:${P(LOGO.y)};width:${P(LOGO.w)};height:${P(LOGO.h)}">`;
    else if (o.fields) h += `<div style="position:absolute;left:${P(LOGO.x)};top:${P(LOGO.y + 2)};width:${P(LOGO.w)};height:${P(LOGO.h - 4)};border:1px dashed #98A2B3;border-radius:3px;color:#98A2B3;font:600 ${P(6)}/1 Arial,sans-serif;display:flex;align-items:center;justify-content:center;text-align:center">MGL logo<br>preprinted on paper</div>`;
    if (o.title !== false) h += `<div style="position:absolute;left:${P(TITLE.x)};top:${P(TITLE.base - TITLE.s * 0.9)};font:${P(TITLE.s)}/1 Arial,Helvetica,sans-serif;white-space:pre">${TITLE.text}</div>`;
    LINES.forEach(([x1, y1, x2, y2, w]) => { const hz = Math.abs(y2 - y1) < Math.abs(x2 - x1); h += `<div style="position:absolute;background:#000;left:${P(Math.min(x1, x2) - (hz ? 0 : w / 2))};top:${P(Math.min(y1, y2) - (hz ? w / 2 : 0))};width:${P(hz ? Math.abs(x2 - x1) : w)};height:${P(hz ? w : Math.abs(y2 - y1))}"></div>`; });
    const txt = (x, t, s, text, b, extra = '') => `<div style="position:absolute;left:${P(x)};top:${P(t)};font-size:${P(s)};line-height:1;white-space:pre;${b ? 'font-weight:700;' : ''}${extra}">${esc(text)}</div>`;
    LABELS.forEach(l => h += txt(l.x, l.t, l.s, l.text, l.b));
    TERMS(o).forEach((ln, i) => h += txt(311.2, TERMS_TOP[i], 6, ln));
    if (o.fields) FIELDS.forEach(f => { h += `<div class="hbl-hit" data-hkey="${f.key}" title="${esc(f.label)} — click to edit" style="position:absolute;left:${P(f.x - 1.5)};top:${P(f.t - 1.5)};width:${P(f.w + 3)};height:${P(f.n * f.lh + 2)}"></div>`; });
    placed(vals).forEach(it => h += txt(it.x, it.t, it.s, it.text, false, `color:${it.over ? '#D92D20' : o.valueColor || '#000'};pointer-events:none`));
    if (o.stamp) h += `<div style="position:absolute;right:${P(PW - 617)};top:${P(39)};font:700 ${P(9)}/1 Arial,Helvetica,sans-serif;letter-spacing:.06em;color:${o.stamp === 'DRAFT' ? '#B42318' : '#000'}">${esc(o.stamp)}</div>`;
    if (o.watermark) h += `<div style="position:absolute;left:0;top:${P(380)};width:${P(PW)};text-align:center;transform:rotate(-32deg);font:700 ${P(o.watermark.length > 8 ? 56 : 92)}/1 Arial,Helvetica,sans-serif;color:rgba(180,35,24,.13);pointer-events:none;letter-spacing:.08em">${esc(o.watermark)}</div>`;
    return h + '</div>';
  }
  /* ---------- HBL → PDF ---------- */
  function addFonts(doc) { if (!window.CARLITO_R) return 'helvetica'; doc.addFileToVFS('Carlito-Regular.ttf', window.CARLITO_R); doc.addFont('Carlito-Regular.ttf', 'Carlito', 'normal'); doc.addFileToVFS('Carlito-Bold.ttf', window.CARLITO_B); doc.addFont('Carlito-Bold.ttf', 'Carlito', 'bold'); return 'Carlito'; }
  const pdfSafe = s => String(s).replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”•…€]/g, '');
  function drawHBL(doc, vals, o = {}) {
    const fam = addFonts(doc), dx = +o.offsetX || 0, dy = +o.offsetY || 0;
    if (o.logo !== false) { try { doc.addImage(window.MGL_LOGO, 'PNG', LOGO.x + dx, LOGO.y + dy, LOGO.w, LOGO.h); } catch (e) {} }
    doc.setDrawColor(0); LINES.forEach(([x1, y1, x2, y2, w]) => { doc.setLineWidth(w); doc.line(x1 + dx, y1 + dy, x2 + dx, y2 + dy); });
    doc.setTextColor(0);
    if (o.title !== false) { doc.setFont('helvetica', 'normal'); doc.setFontSize(TITLE.s); doc.text(TITLE.text, TITLE.x + dx, TITLE.base + dy); }
    const T = (x, t, s, text, b) => { doc.setFont(fam, b ? 'bold' : 'normal'); doc.setFontSize(s); doc.text(pdfSafe(text), x + dx, base(t, s) + dy); };
    if (o.form !== false) { LABELS.forEach(l => T(l.x, l.t, l.s, l.text, l.b)); TERMS(o).forEach((ln, i) => T(311.2, TERMS_TOP[i], 6, ln)); }
    placed(vals).forEach(it => T(it.x, it.t, it.s, it.text));
    if (o.stamp) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); if (o.stamp === 'DRAFT') doc.setTextColor(180, 35, 24); doc.text(o.stamp, 617 + dx, 46 + dy, { align: 'right' }); doc.setTextColor(0); }
    if (o.watermark) { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.13 })); doc.setTextColor(180, 35, 24); doc.setFont('helvetica', 'bold'); doc.setFontSize(o.watermark.length > 8 ? 56 : 92); doc.text(o.watermark, PW / 2, 470, { align: 'center', angle: 32 }); doc.restoreGraphicsState(); doc.setTextColor(0); }
  }
  function pdf(pages, o = {}) {           // pages: [{vals, opts}] — e.g. 3 originals + copies
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'pt', format: [PW, PH], compress: true });
    doc.setProperties({ title: o.title || 'House Bill of Lading', author: o.company || 'Miami Global Lines', creator: 'MGL Documentation' });
    pages.forEach((p, i) => { if (i) doc.addPage([PW, PH]); drawHBL(doc, p.vals, { ...o, ...p.opts }); });
    return doc;
  }
  /* ---------- HBL → Word (.docx): page-anchored text boxes + lines = same layout, editable in Word ---------- */
  const xe = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  const EMU = v => Math.round(v * 12700);
  function docx(pages, o = {}) {
    let id = 1, body = '';
    const anchor = (x, y, w, h, inner, behind = 0, rot = 0) => { id++; return `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251658240 + id}" behindDoc="${behind}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${EMU(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${EMU(y)}</wp:posOffset></wp:positionV><wp:extent cx="${EMU(w)}" cy="${EMU(h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="s${id}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr${inner.tx ? ' txBox="1"' : ''}/><wps:spPr><a:xfrm${rot ? ` rot="${rot * 60000}"` : ''}><a:off x="0" y="0"/><a:ext cx="${EMU(w)}" cy="${EMU(h)}"/></a:xfrm><a:prstGeom prst="${inner.geom || 'rect'}"><a:avLst/></a:prstGeom>${inner.fill || '<a:noFill/>'}${inner.ln || '<a:ln><a:noFill/></a:ln>'}</wps:spPr>${inner.tx ? `<wps:txbx><w:txbxContent>${inner.tx}</w:txbxContent></wps:txbx>` : ''}<wps:bodyPr rot="0" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent>`; };
    const run = (text, s, b, font = 'Calibri', color = '000000') => `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${b ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${Math.round(s * 2)}"/><w:szCs w:val="${Math.round(s * 2)}"/></w:rPr><w:t xml:space="preserve">${xe(text)}</w:t></w:r>`;
    const para = (r, lh, jc = 'left') => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.round(lh * 20)}" w:lineRule="exact"/><w:jc w:val="${jc}"/></w:pPr>${r}</w:p>`;
    const textAt = (x, t, s, text, b, w, font, color) => { const lh = s * 1.2; return anchor(x, base(t, s) - lh * 0.8, w || Math.max(8, measure(text, s, b) * (font === 'Arial' ? 1.25 : 1.08) + 4), lh + 1, { tx: para(run(text, s, b, font, color), lh) }); };
    const lineShape = ([x1, y1, x2, y2, w]) => { const hz = Math.abs(y2 - y1) < Math.abs(x2 - x1); return anchor(Math.min(x1, x2) - (hz ? 0 : w / 2), Math.min(y1, y2) - (hz ? w / 2 : 0), hz ? Math.abs(x2 - x1) : w, hz ? w : Math.abs(y2 - y1), { geom: 'rect', fill: '<a:solidFill><a:srgbClr val="000000"/></a:solidFill>' }); };
    const logoPic = (dx, dy) => { id++; return `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251658240 + id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${EMU(LOGO.x + dx)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${EMU(LOGO.y + dy)}</wp:posOffset></wp:positionV><wp:extent cx="${EMU(LOGO.w)}" cy="${EMU(LOGO.h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="MGL logo"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${EMU(LOGO.w)}" cy="${EMU(LOGO.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing>`; };
    pages.forEach((pg, pi) => {
      const op = { ...o, ...pg.opts }, dx = +op.offsetX || 0, dy = +op.offsetY || 0; let shapes = '';
      if (op.logo !== false) shapes += `<w:r>${logoPic(dx, dy)}</w:r>`;
      const S = x => shapes += `<w:r>${x}</w:r>`.replace(/^<w:r>(<mc:AlternateContent>)/, '<w:r>$1');
      if (op.title !== false) S(textAt(TITLE.x + dx, TITLE.base - TITLE.s * 0.76 + dy, TITLE.s, TITLE.text, 0, 0, 'Arial'));
      LINES.forEach(l => S(lineShape([l[0] + dx, l[1] + dy, l[2] + dx, l[3] + dy, l[4]])));
      LABELS.forEach(l => S(textAt(l.x + dx, l.t + dy, l.s, l.text, l.b)));
      TERMS(op).forEach((ln, i) => S(textAt(311.2 + dx, TERMS_TOP[i] + dy, 6, ln, 0, 300)));
      placed(pg.vals).forEach(it => S(textAt(it.x + dx, it.t + dy, it.s, it.text, 0)));
      if (op.stamp) S(textAt(520 + dx, 39 + dy, 9, op.stamp, 1, 97, 'Arial', op.stamp === 'DRAFT' ? 'B42318' : '000000').replace('<w:jc w:val="left"/>', '<w:jc w:val="right"/>'));
      if (op.watermark) S(anchor(36 + dx, 400 + dy, 560, 110, { tx: para(run(op.watermark, op.watermark.length > 8 ? 56 : 92, 1, 'Arial', 'F3D0CC'), 110, 'center') }, 1, -32));
      body += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${pi < pages.length - 1 ? '' : ''}</w:pPr>${shapes}</w:p>` + (pi < pages.length - 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '');
    });
    const NS = 'xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:w10="urn:schemas-microsoft-com:office:word" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordprocessingInk" xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" mc:Ignorable="w14 wp14"';
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="${PW * 20}" w:h="${PH * 20}"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    return zipDocx(docXml, o.title || 'House Bill of Lading', true);
  }
  function zipDocx(docXml, title, withLogo) {
    const u = fflate.strToU8, files = {
      '[Content_Types].xml': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
      '_rels/.rels': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>`),
      'word/styles.xml': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="18"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`),
      'docProps/core.xml': u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xe(title)}</dc:title><dc:creator>Miami Global Lines</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
      'word/document.xml': u(docXml), 'word/media/logo.png': Uint8Array.from(atob(window.MGL_LOGO.split(',')[1]), c => c.charCodeAt(0))
    };
    return new Blob([fflate.zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  /* ---------- tiny styled XLSX writer (fonts, borders, merges, sizes, image, print setup) ---------- */
  function xlsxBook(sheets, o = {}) {
    const fonts = ['<font><sz val="9"/><name val="Calibri"/></font>'], borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const idx = (arr, x) => { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; };
    const bxml = b => { const side = (n, v) => v ? `<${n} style="${v[0]}"><color rgb="FF${(v[1] || '000000').replace('#', '')}"/></${n}>` : `<${n}/>`; return `<border>${side('left', b.l)}${side('right', b.r)}${side('top', b.t)}${side('bottom', b.b)}<diagonal/></border>`; };
    const style = st => { if (!st) return 0; const f = idx(fonts, `<font>${st.b ? '<b/>' : ''}${st.i ? '<i/>' : ''}<sz val="${st.sz || 9}"/>${st.color ? `<color rgb="FF${st.color.replace('#', '')}"/>` : ''}<name val="${st.font || 'Calibri'}"/></font>`), bd = st.border ? idx(borders, bxml(st.border)) : 0, fl = st.fill ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${st.fill.replace('#', '')}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      return idx(xfs, `<xf numFmtId="${st.numFmt || 0}" fontId="${f}" fillId="${fl}" borderId="${bd}" xfId="0" applyFont="1" applyBorder="1" applyFill="1" applyAlignment="1"${st.numFmt ? ' applyNumberFormat="1"' : ''}><alignment horizontal="${st.h || 'left'}" vertical="${st.v || 'top'}"${st.wrap ? ' wrapText="1"' : ''}${st.shrink ? ' shrinkToFit="1"' : ''}${st.rot ? ` textRotation="${st.rot}"` : ''}/></xf>`); };
    const colL = n => { let s = ''; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
    const files = {}, u = fflate.strToU8; let drawN = 0;
    const sheetXml = sheets.map((sh, si) => {
      const rows = {}; Object.entries(sh.cells || {}).forEach(([k, c]) => { const [r, col] = k.split(',').map(Number); (rows[r] = rows[r] || {})[col] = c; });
      const nR = Math.max(sh.rowsH ? sh.rowsH.length : 0, ...Object.keys(rows).map(Number));
      let sd = ''; for (let r = 1; r <= nR; r++) { const cs = rows[r] || {}, ht = sh.rowsH && sh.rowsH[r - 1]; if (!Object.keys(cs).length && !ht) continue;
        sd += `<row r="${r}"${ht ? ` ht="${(+ht).toFixed(2)}" customHeight="1"` : ''}>${Object.keys(cs).map(Number).sort((a, b) => a - b).map(c => { const cell = cs[c], ref = colL(c) + r, s = style(cell.st); if (cell.v === undefined || cell.v === null || cell.v === '') return `<c r="${ref}" s="${s}"/>`; if (typeof cell.v === 'number') return `<c r="${ref}" s="${s}"><v>${cell.v}</v></c>`; return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(cell.v)}</t></is></c>`; }).join('')}</row>`; }
      const cols = sh.colsW ? `<cols>${sh.colsW.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${(+w).toFixed(3)}" customWidth="1"/>`).join('')}</cols>` : '';
      const merges = (sh.merges || []).length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map(m => `<mergeCell ref="${colL(m[1])}${m[0]}:${colL(m[3])}${m[2]}"/>`).join('')}</mergeCells>` : '';
      const pg = sh.page || {}, drawing = sh.image ? `<drawing r:id="rIdD"/>` : '';
      if (sh.image) { drawN++; const im = sh.image; files[`xl/drawings/drawing${drawN}.xml`] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:absoluteAnchor><xdr:pos x="${EMU(im.x)}" y="${EMU(im.y)}"/><xdr:ext cx="${EMU(im.w)}" cy="${EMU(im.h)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="MGL logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="${EMU(im.x)}" y="${EMU(im.y)}"/><a:ext cx="${EMU(im.w)}" cy="${EMU(im.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:absoluteAnchor></xdr:wsDr>`);
        files[`xl/drawings/_rels/drawing${drawN}.xml.rels`] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${drawN}.png"/></Relationships>`);
        files[`xl/media/image${drawN}.png`] = Uint8Array.from(atob(im.src.split(',')[1]), c => c.charCodeAt(0));
        files[`xl/worksheets/_rels/sheet${si + 1}.xml.rels`] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdD" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawN}.xml"/></Relationships>`); sh._draw = drawN; }
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="${sh.grid ? 1 : 0}"${sh.zoom ? ` zoomScale="${sh.zoom}"` : ''}/></sheetViews><sheetFormatPr defaultRowHeight="12"/>${cols}<sheetData>${sd}</sheetData>${merges}<printOptions horizontalCentered="1"/><pageMargins left="${pg.m ?? 0.2}" right="${pg.m ?? 0.2}" top="${pg.m ?? 0.2}" bottom="${pg.m ?? 0.2}" header="0" footer="0"/><pageSetup paperSize="${pg.paper || 9}" orientation="${pg.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${pg.fitH ?? 1}"/>${drawing}</worksheet>`;
    });
    sheetXml.forEach((x, i) => files[`xl/worksheets/sheet${i + 1}.xml`] = u(x));
    files['xl/styles.xml'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
    files['xl/workbook.xml'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.some(s => s.printArea) ? `<definedNames>${sheets.map((s, i) => s.printArea ? `<definedName name="_xlnm.Print_Area" localSheetId="${i}">'${xe(s.name)}'!${s.printArea}</definedName>` : '').join('')}</definedNames>` : ''}</workbook>`);
    files['xl/_rels/workbook.xml.rels'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    files['_rels/.rels'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    files['[Content_Types].xml'] = u(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${Array.from({ length: drawN }, (_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
    return new Blob([fflate.zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  /* ---------- HBL → Excel: the form rebuilt on a cell grid cut at every rule and text line ---------- */
  function hblSheet(vals, o = {}) {
    const snap = (arr, tol) => { const s = [...new Set(arr.map(v => Math.round(v * 10) / 10))].sort((a, b) => a - b), out = []; s.forEach(v => { if (!out.length || v - out[out.length - 1] > tol) out.push(v); }); return out; };
    const items = [...LABELS.map(l => ({ ...l, b: l.b })), ...TERMS(o).map((t, i) => ({ x: 311.2, t: TERMS_TOP[i], s: 6, text: t }))];
    const blocks = FIELDS.filter(f => vals[f.key] != null && vals[f.key] !== '').map(f => { const lines = wrapLines(vals[f.key], f); let s = f.s; if (f.n === 1) { const w = measure(lines[0] || '', s); if (w > f.w) s = Math.max(4.2, s * f.w / w); } return { x: f.x, t: f.t, s, w: f.w, h: f.n * f.lh, text: lines.join('\n'), multi: f.n > 1 }; });
    if (o.title !== false) items.push({ x: TITLE.x, t: TITLE.base - TITLE.s * 0.85, s: TITLE.s, text: TITLE.text, font: 'Arial' });
    if (o.stamp) items.push({ x: 540, t: 38, s: 9, text: o.stamp, b: 1, font: 'Arial', color: o.stamp === 'DRAFT' ? 'B42318' : '000000' });
    const vx = LINES.filter(l => Math.abs(l[0] - l[2]) < 1).map(l => l[0]), hy = LINES.filter(l => Math.abs(l[1] - l[3]) < 1).map(l => l[1]);
    const xs = snap([0, 14.9, 617.5, 648.5, 655, ...vx, ...items.map(i => i.x - 1.2), ...LINES.flatMap(l => [l[0], l[2]])], 2.4);
    const ys = snap([0, 842, ...hy, ...items.map(i => i.t - 0.6), ...blocks.map(i => i.t - 0.6)], 1.8);
    const colOf = x => { let c = 0; while (c < xs.length - 1 && xs[c + 1] <= x + 0.6) c++; return c + 1; }, rowOf = y => { let r = 0; while (r < ys.length - 1 && ys[r + 1] <= y + 0.5) r++; return r + 1; };
    const cells = {}, merges = [], used = new Set(), get = (r, c) => (cells[r + ',' + c] = cells[r + ',' + c] || { st: { border: {} } });
    const nearV = (x, t = 0, h = 842) => LINES.filter(l => Math.abs(l[0] - l[2]) < 1 && l[0] > x + 1 && Math.min(l[1], l[3]) < t + h && Math.max(l[1], l[3]) > t).map(l => l[0]).sort((a, b) => a - b)[0] ?? 617;
    items.forEach(it => { const r = rowOf(it.t), c = colOf(it.x), cell = get(r, c); cell.v = it.text; Object.assign(cell.st, { sz: +(it.s).toFixed(1), b: it.b, font: it.font, color: it.color }); });
    blocks.forEach(bk => { const r1 = rowOf(bk.t), r2 = Math.max(r1, rowOf(bk.t + bk.h - 1)), c1 = colOf(bk.x), rightLim = Math.min(bk.x + bk.w + 2, nearV(bk.x, bk.t, Math.max(bk.h, 8))); let c2 = Math.max(c1, colOf(rightLim - 1.6)); const others = [...items, ...blocks].filter(o => o !== bk && o.x > bk.x + 1 && rowOf(o.t) >= r1 && rowOf(o.t) <= r2).map(o => colOf(o.x)); if (others.length) c2 = Math.max(c1, Math.min(c2, Math.min(...others) - 1)); const cell = get(r1, c1); cell.v = bk.text; Object.assign(cell.st, { sz: +(bk.s).toFixed(1), wrap: bk.multi ? 1 : 0, shrink: bk.multi ? 0 : 1, v: 'top' });
      if (r2 > r1 || c2 > c1) { if (!merges.some(m => !(m[2] < r1 || m[0] > r2 || m[3] < c1 || m[1] > c2))) merges.push([r1, c1, r2, c2]); } });
    // borders: horizontal rule at y → bottom border of row above / top of row below
    LINES.forEach(([x1, y1, x2, y2, w]) => {
      const sty = w >= 2 ? 'thick' : w >= 1.2 ? 'medium' : w >= 0.5 ? 'thin' : 'hair';
      if (Math.abs(y1 - y2) < 1) { const r = rowOf(y1 + 0.6), c1 = colOf(Math.min(x1, x2) + 0.6), c2 = colOf(Math.max(x1, x2) - 0.6); for (let c = c1; c <= c2; c++) { const cell = get(r, c); cell.st.border = { ...cell.st.border, t: [sty] }; } }
      else { const c = colOf(x1 + 0.6), r1 = rowOf(Math.min(y1, y2) + 0.6), r2 = rowOf(Math.max(y1, y2) - 0.6); for (let r = r1; r <= r2; r++) { const cell = get(r, c); cell.st.border = { ...cell.st.border, l: [sty] }; } }
    });
    const colsW = xs.slice(1).map((x, i) => Math.max(0.15, ((x - xs[i]) * 4 / 3 - 5) / 7 + 0.71)), rowsH = ys.slice(1).map((y, i) => Math.max(1.5, y - ys[i]));
    return { name: o.sheetName || 'House BL', cells, merges, colsW, rowsH, image: o.logo !== false ? { src: window.MGL_LOGO, ...LOGO } : null, page: { paper: 9, m: 0.15, fitH: 1 }, zoom: 125 };
  }
  function xlsxHBL(pages, o = {}) { return xlsxBook(pages.map((p, i) => hblSheet(p.vals, { ...o, ...p.opts, sheetName: (p.opts && p.opts.sheetName) || (pages.length > 1 ? `HBL ${i + 1}` : 'House BL') }))); }

  /* ---------- SI (Master B/L) document: sections → HTML / PDF / Word / Excel ---------- */
  function siHTML(doc) {
    return `<div class="si-doc"><div class="si-h"><img src="${window.MGL_LOGO}" alt="MGL"><div><b>${esc(doc.title)}</b><span>${esc(doc.sub)}</span></div></div>${doc.sections.map(s => `<section><h4>${esc(s.title)}</h4>${s.cols ? `<div class="si-cols">${s.cols.map(col => `<div>${col.map(([l, v, req]) => `<div class="si-f"><label>${esc(l)}${req ? '<i>*</i>' : ''}</label><pre class="${v ? '' : 'empty'}">${esc(v || '—')}</pre></div>`).join('')}</div>`).join('')}</div>` : ''}${s.table ? `<table><thead><tr>${s.table.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows.map(r => `<tr>${r.map(c => `<td><pre>${esc(c)}</pre></td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}</section>`).join('')}</div>`;
  }
  function siPDF(doc) {
    const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'pt', format: 'letter' }), W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight(), fam = addFonts(d);
    const head = () => { try { d.addImage(window.MGL_LOGO, 'PNG', 36, 22, 87, 30); } catch (e) {} d.setFont(fam, 'bold'); d.setFontSize(14); d.setTextColor(15, 30, 61); d.text(doc.title, W - 36, 36, { align: 'right' }); d.setDrawColor(0, 90, 170); d.setLineWidth(1.2); d.line(36, 58, W - 36, 58); d.setFont(fam, 'normal'); d.setFontSize(8); d.setTextColor(90); d.text(d.splitTextToSize(doc.sub, W - 72)[0], 36, 70); };
    head(); let y = 80;
    doc.sections.forEach(s => {
      if (y > H - 90) { d.addPage(); head(); y = 80; }
      d.setFillColor(27, 58, 107); d.rect(36, y, W - 72, 15, 'F'); d.setTextColor(255); d.setFont(fam, 'bold'); d.setFontSize(9); d.text(s.title.toUpperCase(), 42, y + 10.5); y += 19;
      if (s.cols) { const n = s.cols.length, cw = (W - 72) / n; const body = []; const maxR = Math.max(...s.cols.map(c => c.length));
        for (let r = 0; r < maxR; r++) body.push(s.cols.map(col => col[r] ? `${col[r][0]}${col[r][2] ? ' *' : ''}\n${col[r][1] || '—'}` : ''));
        d.autoTable({ startY: y, body, theme: 'grid', styles: { font: fam, fontSize: 8, cellPadding: 4, lineColor: [210, 216, 226], valign: 'top', textColor: [20, 20, 20] }, columnStyles: Object.fromEntries(s.cols.map((_, i) => [i, { cellWidth: cw }])), margin: { left: 36, right: 36 },
          didParseCell: h => { h.cell.styles.fontStyle = 'normal'; }, willDrawCell: h => {}, didDrawCell: h => { if (!h.cell.raw) return; const lab = String(h.cell.raw).split('\n')[0]; d.setFillColor(255, 255, 255); d.rect(h.cell.x + 0.5, h.cell.y + 0.5, h.cell.width - 1, 10, 'F'); d.setFont(fam, 'bold'); d.setFontSize(6.8); d.setTextColor(74, 85, 99); d.text(lab.toUpperCase(), h.cell.x + 4, h.cell.y + 8.5); } });
        y = d.lastAutoTable.finalY + 10; }
      if (s.table) { d.autoTable({ startY: y, head: [s.table.head], body: s.table.rows, theme: 'grid', styles: { font: fam, fontSize: 7.8, cellPadding: 3.5, lineColor: [210, 216, 226], valign: 'top' }, headStyles: { fillColor: [227, 232, 240], textColor: [27, 58, 107], fontStyle: 'bold' }, margin: { left: 36, right: 36 } }); y = d.lastAutoTable.finalY + 10; }
    });
    const n = d.getNumberOfPages(); for (let i = 1; i <= n; i++) { d.setPage(i); d.setFont(fam, 'normal'); d.setFontSize(7.5); d.setTextColor(120); d.text(`${doc.footer || ''}`, 36, H - 18); d.text(`Page ${i} of ${n}`, W - 36, H - 18, { align: 'right' }); }
    return d;
  }
  function siDOCX(doc) {
    const cell = (inner, w, fill, span) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span ? `<w:gridSpan w:val="${span}"/>` : ''}<w:tcBorders><w:top w:val="single" w:sz="4" w:color="D2D8E2"/><w:left w:val="single" w:sz="4" w:color="D2D8E2"/><w:bottom w:val="single" w:sz="4" w:color="D2D8E2"/><w:right w:val="single" w:sz="4" w:color="D2D8E2"/></w:tcBorders>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${inner}</w:tc>`;
    const p = (t, o = {}) => String(t ?? '').split('\n').map(ln => `<w:p><w:pPr><w:spacing w:before="${o.before || 0}" w:after="0"/>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}</w:pPr><w:r><w:rPr>${o.b ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}<w:sz w:val="${o.sz || 17}"/></w:rPr><w:t xml:space="preserve">${xe(ln)}</w:t></w:r></w:p>`).join('');
    const W = 10800; let body = `<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${EMU(87)}" cy="${EMU(30)}"/><wp:docPr id="1" name="logo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${EMU(87)}" cy="${EMU(30)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>${p(doc.title, { b: 1, sz: 28, color: '0F1E3D' })}${p(doc.sub, { sz: 16, color: '5A6474' })}`;
    doc.sections.forEach(s => {
      body += `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${W}"/></w:tblGrid><w:tr>${cell(p(s.title.toUpperCase(), { b: 1, color: 'FFFFFF', sz: 18 }), W, '1B3A6B')}</w:tr></w:tbl>`;
      if (s.cols) { const n = s.cols.length, cw = Math.floor(W / n), maxR = Math.max(...s.cols.map(c => c.length)); let rows = '';
        for (let r = 0; r < maxR; r++) rows += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${s.cols.map(col => cell(col[r] ? p(col[r][0].toUpperCase() + (col[r][2] ? ' *' : ''), { b: 1, sz: 13, color: '4A5563' }) + p(col[r][1] || '—', { sz: 17 }) : p(''), cw)).join('')}</w:tr>`;
        body += `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${s.cols.map(() => `<w:gridCol w:w="${cw}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`; }
      if (s.table) { const n = s.table.head.length, cw = Math.floor(W / n);
        body += `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${s.table.head.map(() => `<w:gridCol w:w="${cw}"/>`).join('')}</w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr>${s.table.head.map(h => cell(p(h, { b: 1, sz: 15, color: '1B3A6B' }), cw, 'E3E8F0')).join('')}</w:tr>${s.table.rows.map(r => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map(c => cell(p(c, { sz: 16 }), cw)).join('')}</w:tr>`).join('')}</w:tbl>`; }
      body += p('', { sz: 8 });
    });
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    return zipDocx(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rIdNone"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`.replace('<w:footerReference w:type="default" r:id="rIdNone"/>', ''), doc.title);
  }
  function siXLSX(doc, extraSheets = []) {
    const cells = {}, merges = []; let r = 1; const put = (r, c, v, st) => cells[r + ',' + c] = { v, st };
    put(r, 1, doc.title, { b: 1, sz: 15, color: '0F1E3D' }); merges.push([r, 1, r, 6]); r++; put(r, 1, doc.sub, { sz: 9, color: '5A6474' }); merges.push([r, 1, r, 6]); r += 2;
    const B = { l: ['thin', 'D2D8E2'], r: ['thin', 'D2D8E2'], t: ['thin', 'D2D8E2'], b: ['thin', 'D2D8E2'] };
    doc.sections.forEach(s => {
      for (let c = 1; c <= 6; c++) put(r, c, c === 1 ? s.title.toUpperCase() : '', { b: 1, sz: 10, color: 'FFFFFF', fill: '1B3A6B' }); merges.push([r, 1, r, 6]); r++;
      if (s.cols) { const flat = s.cols.flat(); for (let i = 0; i < flat.length; i += 2) { [flat[i], flat[i + 1]].forEach((f, k) => { if (!f) return; put(r, 1 + k * 3, f[0] + (f[2] ? ' *' : ''), { b: 1, sz: 8.5, color: '4A5563', border: B, fill: 'F3F5F9' }); put(r, 2 + k * 3, f[1] || '', { sz: 9.5, wrap: 1, border: B }); put(r, 3 + k * 3, '', { border: B }); merges.push([r, 2 + k * 3, r, 3 + k * 3]); }); r++; } }
      if (s.table) { s.table.head.forEach((h, c) => put(r, c + 1, h, { b: 1, sz: 8.5, color: '1B3A6B', fill: 'E3E8F0', border: B, wrap: 1 })); r++; s.table.rows.forEach(row => { row.map((v, c) => put(r, c + 1, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) && v.length < 12 ? +v : v, { sz: 9.5, wrap: 1, border: B })); r++; }); }
      r++;
    });
    return xlsxBook([{ name: 'Shipping Instruction', cells, merges, colsW: [24, 30, 8, 24, 30, 8], grid: false, page: { paper: 1, m: 0.4, fitH: 0 } }, ...extraSheets]);
  }
  return { PW, PH, FIELDS, LINES, LABELS, html, pdf, docx, xlsxHBL, xlsxBook, overflow, wrapLines, siHTML, siPDF, siDOCX, siXLSX, measure };
})();
