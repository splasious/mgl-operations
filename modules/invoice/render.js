/* MGL Invoice — PDF + HTML preview (same design). Letter portrait, MGL brand. */
window.INVR = (() => {
  const NAVY = [15, 30, 61], ACC = [0, 90, 170], INK = [25, 25, 25], MUTED = [102, 112, 133], LINE = [218, 224, 233], SOFT = [243, 246, 251];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const safe = s => String(s ?? '').replace(/[→]/g, '->').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF–—‘’“”•…€]/g, '');
  /* build the printable model once — used by both PDF and HTML so they always match */
  function model(inv, S, h) {
    const cur = inv.currency || 'USD', m = v => h.money(v, cur);
    const lines = h.displayLines(inv), t = h.totals(inv);
    const ship = inv.ship || {}, kv = [['Mode', ship.mode], ['Carrier', ship.carrier], ['Vessel / voyage', [ship.vessel, ship.voyage].filter(Boolean).join(' / ')], ['Booking #', ship.booking_no], ['B/L #', ship.bl_no], ['Container(s)', ship.containers], ['Equipment', ship.equipment], ['From / to', [ship.pol, ship.pod].filter(Boolean).join(' → ')], ['ETD / ETA', [h.fmtD(ship.etd), h.fmtD(ship.eta)].filter(Boolean).join(' / ')], ['Commodity', ship.commodity], ['Weight / volume', ship.weight], ['Sales rep', ship.sales_rep], ['Customer PO / ref', inv.po]].filter(([, v]) => v && String(v).trim() && (inv.display?.ship !== false));
    return { cur, m, lines, t, kv, title: inv.type === 'Credit note' ? 'CREDIT NOTE' : 'INVOICE', mode: inv.display?.mode || 'breakup', qtyRate: (inv.display?.mode || 'breakup') === 'breakup' && inv.display?.qtyRate !== false };
  }
  function pdf(inv, S, h, o = {}) {
    const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'pt', format: 'letter' }), W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight(), L = 40, R = W - 40, M = model(inv, S, h);
    d.setProperties({ title: `${M.title} ${inv.inv_no}`, author: S.company.name, creator: 'MGL Invoice' });
    const col = c => d.setTextColor(...c), font = (b, s) => { d.setFont('helvetica', b ? 'bold' : 'normal'); d.setFontSize(s); };
    // header
    d.setFillColor(...NAVY); d.rect(0, 0, W, 6, 'F'); d.setFillColor(...ACC); d.rect(0, 6, W * 0.38, 2.2, 'F');
    try { d.addImage(window.MGL_LOGO, 'PNG', L, 24, 116, 40); } catch (e) {}
    font(0, 8.2); col(MUTED); const co = [S.company.legal || '', S.company.address1, S.company.address2, [S.company.phone, S.company.email].filter(Boolean).join(' · '), S.company.web].filter(Boolean);
    co.forEach((ln, i) => d.text(safe(ln), L, 76 + i * 10.5));
    font(1, 26); col(NAVY); d.text(M.title, R, 46, { align: 'right' });
    font(0, 9.5); col(MUTED); d.text(`No. `, R - d.getTextWidth(safe(inv.inv_no)) - 1, 62, { align: 'right' }); font(1, 9.5); col(INK); d.text(safe(inv.inv_no), R, 62, { align: 'right' });
    // meta box
    const mx = 340, my = 72, mw = R - mx; const meta = [['Invoice date', h.fmtD(inv.date)], ['Due date', h.fmtD(inv.due)], ['Terms', inv.terms], ['MGL Ref', inv.ref]].filter(([, v]) => v);
    d.setDrawColor(...LINE); d.setFillColor(...SOFT); d.roundedRect(mx, my, mw, 16 + meta.length * 13 + 30, 4, 4, 'FD');
    meta.forEach(([k, v], i) => { font(0, 8.3); col(MUTED); d.text(k, mx + 10, my + 15 + i * 13); font(1, 8.6); col(INK); d.text(safe(v), R - 10, my + 15 + i * 13, { align: 'right' }); });
    const ady = my + 15 + meta.length * 13 + 8; d.setFillColor(...ACC); d.roundedRect(mx + 6, ady - 2, mw - 12, 24, 3, 3, 'F'); font(1, 8.5); d.setTextColor(255); d.text(inv.type === 'Credit note' ? 'CREDIT AMOUNT' : 'AMOUNT DUE', mx + 14, ady + 14); font(1, 13); d.text(M.m(M.t.balance), R - 14, ady + 14.5, { align: 'right' });
    let y = Math.max(76 + co.length * 10.5, ady + 30) + 14;
    // parties + shipment
    const box = (x, w, title, lines) => { font(1, 7.6); col(ACC); d.text(title, x, y); d.setDrawColor(...ACC); d.setLineWidth(0.8); d.line(x, y + 3, x + w, y + 3); font(0, 8.8); col(INK); let yy = y + 15; lines.forEach((ln, i) => { if (i === 0) font(1, 9); else font(0, 8.6); d.splitTextToSize(safe(ln), w).forEach(s => { d.text(s, x, yy); yy += 10.6; }); }); return yy; };
    const bt = inv.bill_to || {}, st = inv.ship_to || {};
    const y1 = box(L, 160, 'BILL TO', [bt.company, bt.contact ? 'Attn: ' + bt.contact : '', ...String(bt.address || '').split('\n'), bt.tax_id ? 'Tax ID: ' + bt.tax_id : ''].filter(Boolean));
    const y2 = box(L + 176, 140, 'SHIP TO / CONSIGNEE', [st.company || st.place || '', ...String(st.address || '').split('\n')].filter(Boolean));
    let y3 = y; if (M.kv.length) { font(1, 7.6); col(ACC); d.text('SHIPMENT', 340, y); d.line(340, y + 3, R, y + 3); y3 = y + 14; M.kv.forEach(([k, v]) => { font(0, 7.8); col(MUTED); d.text(k, 340, y3); font(0, 8.3); col(INK); const ls = d.splitTextToSize(safe(v), R - 418); ls.forEach((s, j) => d.text(s, 418, y3 + j * 9.6)); y3 += Math.max(1, ls.length) * 9.6 + 1.6; }); }
    y = Math.max(y1, y2, y3) + 10;
    // lines table
    const head = M.qtyRate ? [['#', 'Description', 'Qty', 'Rate', 'Amount']] : [['#', 'Description', 'Amount']];
    const body = []; let n = 0;
    M.lines.forEach(l => { if (l.section) { body.push([{ content: l.section, colSpan: head[0].length, styles: { fontStyle: 'bold', textColor: NAVY, fillColor: [234, 240, 249], fontSize: 8 } }]); return; }
      n++; const desc = safe(l.desc) + (l.note ? '\n' + safe(l.note) : ''); body.push(M.qtyRate ? [String(n), desc, l.qty == null ? '' : h.qtyFmt(l.qty), l.rate == null ? '' : M.m(l.rate), M.m(l.amount)] : [String(n), desc, M.m(l.amount)]); });
    d.autoTable({ startY: y, head, body, theme: 'plain', margin: { left: L, right: 40 }, styles: { font: 'helvetica', fontSize: 8.8, cellPadding: { top: 5, bottom: 5, left: 6, right: 6 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', fontSize: 8, lineWidth: 0 }, columnStyles: M.qtyRate ? { 0: { cellWidth: 22, textColor: MUTED }, 2: { halign: 'right', cellWidth: 46 }, 3: { halign: 'right', cellWidth: 78 }, 4: { halign: 'right', cellWidth: 88, fontStyle: 'bold' } } : { 0: { cellWidth: 22, textColor: MUTED }, 2: { halign: 'right', cellWidth: 100, fontStyle: 'bold' } },
      didParseCell: c => { if (c.section === 'head' && c.column.index >= (M.qtyRate ? 2 : 2)) c.cell.styles.halign = 'right'; } });
    y = d.lastAutoTable.finalY + 10;
    if (y > H - 130) { d.addPage(); y = 50; }
    // totals
    const tx = 360, rows = [['Subtotal', M.m(M.t.subtotal)], ...(M.t.tax ? [[`Sales tax (${inv.tax_rate}%)`, M.m(M.t.tax)]] : []), ...(M.t.paid ? [['Less payments received', '−' + M.m(M.t.paid).replace('-', '')]] : [])];
    rows.forEach(([k, v]) => { font(0, 9); col(MUTED); d.text(k, tx, y + 4); col(INK); d.text(v, R, y + 4, { align: 'right' }); y += 15; });
    d.setFillColor(...NAVY); d.roundedRect(tx - 8, y - 6, R - tx + 8, 28, 3, 3, 'F'); font(1, 9.5); d.setTextColor(255); d.text(inv.type === 'Credit note' ? 'TOTAL CREDIT' : 'BALANCE DUE', tx, y + 12); font(1, 14); d.text(M.m(M.t.balance), R - 8, y + 12.5, { align: 'right' }); col(INK);
    if (M.t.words) { font(0, 7.5); col(MUTED); d.text(d.splitTextToSize(safe(M.t.words), R - tx + 8)[0], R, y + 34, { align: 'right' }); }
    // memo (left of totals)
    let ly = d.lastAutoTable.finalY + 14; if (inv.memo) { font(1, 7.6); col(ACC); d.text('NOTES', L, ly); font(0, 8.4); col(INK); d.splitTextToSize(safe(inv.memo), 290).slice(0, 6).forEach((s, i) => d.text(s, L, ly + 12 + i * 10.4)); ly += 14 + Math.min(6, d.splitTextToSize(safe(inv.memo), 290).length) * 10.4; }
    y = Math.max(y + 46, ly + 6);
    // payment block
    if (inv.display?.bank !== false) {
      const bx = L, bw = R - L, acct = S.bank.account_name ? `Account name: ${S.bank.account_name}` : '', cells = [S.bank.bank && ['Bank', S.bank.bank], S.bank.account && ['Account #', S.bank.account], S.bank.swift && ['SWIFT', S.bank.swift], S.bank.wire && ['Wire routing', S.bank.wire], S.bank.ach && ['ACH routing', S.bank.ach], S.bank.address && ['Bank address', S.bank.address]].filter(Boolean);
      const rowsN = Math.ceil(cells.length / 3), notes = [S.terms.card, S.terms.late].filter(Boolean).map(safe), nl = notes.flatMap(x => { font(0, 7.9); return d.splitTextToSize(x, bw - 24); });
      const bh = 26 + (acct ? 12 : 0) + rowsN * 12 + (nl.length ? 6 + nl.length * 10 : 0) + 4;
      if (y + bh > H - 48) { d.addPage(); y = 50; }
      d.setDrawColor(...LINE); d.setFillColor(...SOFT); d.roundedRect(bx, y, bw, bh, 4, 4, 'FD');
      font(1, 9); col(NAVY); d.text('HOW TO PAY — check deposit, ACH or wire transfer', bx + 12, y + 16);
      let ry = y + 30; if (acct) { font(0, 8.4); col(INK); d.text(safe(acct), bx + 12, ry); ry += 12; }
      const cw = (bw - 24) / 3; cells.forEach(([k, v], i) => { const cx = bx + 12 + (i % 3) * cw, cy = ry + Math.floor(i / 3) * 12; font(0, 8.2); col(MUTED); d.text(k + ':', cx, cy); const kw = d.getTextWidth(k + ': '); font(1, 8.4); col(INK); d.text(safe(v), cx + kw, cy); });
      let ny = ry + rowsN * 12 + 4; font(0, 7.9); col([180, 35, 24]); nl.forEach(s => { d.text(s, bx + 12, ny); ny += 10; });
      if (inv.qb?.link) { d.setFillColor(...ACC); d.roundedRect(bx + bw - 142, y + 6, 130, 20, 3, 3, 'F'); font(1, 9); d.setTextColor(255); d.textWithLink('PAY ONLINE  >', bx + bw - 77, y + 19.5, { url: inv.qb.link, align: 'center' }); d.link(bx + bw - 142, y + 6, 130, 20, { url: inv.qb.link }); }
      y += bh + 12;
    }
    // footer
    const pages = d.getNumberOfPages(); for (let p = 1; p <= pages; p++) { d.setPage(p); d.setDrawColor(...LINE); d.setLineWidth(0.6); d.line(L, H - 40, R, H - 40); font(1, 8.5); col(NAVY); d.text(safe(S.terms.thanks || 'Thank you for your business.'), L, H - 26); font(0, 7.5); col(MUTED); d.text(safe(`${S.company.name} · ${S.company.web || ''}${S.company.fmc ? ' · ' + S.company.fmc : ''}`), L, H - 15); d.text(`${inv.inv_no} · Page ${p} of ${pages}`, R, H - 15, { align: 'right' }); }
    if (inv.status === 'Void') { d.setPage(1); d.saveGraphicsState(); d.setGState(new d.GState({ opacity: 0.12 })); font(1, 110); d.setTextColor(180, 35, 24); d.text('VOID', W / 2, H / 2, { align: 'center', angle: 30 }); d.restoreGraphicsState(); }
    else if (o.draft || inv.status === 'Draft') { d.setPage(1); d.saveGraphicsState(); d.setGState(new d.GState({ opacity: 0.07 })); font(1, 110); col(NAVY); d.text('DRAFT', W / 2, H / 2 + 40, { align: 'center', angle: 30 }); d.restoreGraphicsState(); }
    else if (h.totals(inv).balance <= 0.004 && h.totals(inv).paid > 0) { d.setPage(1); d.saveGraphicsState(); d.setGState(new d.GState({ opacity: 0.16 })); font(1, 90); d.setTextColor(6, 118, 71); d.text('PAID', W / 2, H / 2, { align: 'center', angle: 30 }); d.restoreGraphicsState(); }
    return d;
  }
  function html(inv, S, h) {
    const M = model(inv, S, h), bt = inv.bill_to || {}, st = inv.ship_to || {};
    let n = 0;
    const rows = M.lines.map(l => l.section ? `<tr class="sec"><td colspan="${M.qtyRate ? 5 : 3}">${esc(l.section)}</td></tr>` : `<tr><td class="mut">${++n}</td><td>${esc(l.desc)}${l.note ? `<br><small>${esc(l.note)}</small>` : ''}</td>${M.qtyRate ? `<td class="n">${l.qty == null ? '' : h.qtyFmt(l.qty)}</td><td class="n">${l.rate == null ? '' : M.m(l.rate)}</td>` : ''}<td class="n b">${M.m(l.amount)}</td></tr>`).join('');
    const bank = [S.bank.account_name && ['Account name', S.bank.account_name], S.bank.bank && ['Bank', S.bank.bank], S.bank.account && ['Account #', S.bank.account], S.bank.wire && ['Wire routing', S.bank.wire], S.bank.ach && ['ACH routing', S.bank.ach], S.bank.swift && ['SWIFT', S.bank.swift]].filter(Boolean);
    const stamp = inv.status === 'Void' ? 'VOID' : inv.status === 'Draft' ? 'DRAFT' : (M.t.balance <= 0.004 && M.t.paid > 0 ? 'PAID' : '');
    return `<div class="invdoc">${stamp ? `<div class="stamp s-${stamp}">${stamp}</div>` : ''}<div class="iv-top"><div><img src="${window.MGL_LOGO}" alt="MGL"><div class="co">${[S.company.legal, S.company.address1, S.company.address2, [S.company.phone, S.company.email].filter(Boolean).join(' · '), S.company.web].filter(Boolean).map(esc).join('<br>')}</div></div>
<div class="iv-r"><h1>${M.title}</h1><div class="no">No. <b>${esc(inv.inv_no)}</b></div><div class="meta">${[['Invoice date', h.fmtD(inv.date)], ['Due date', h.fmtD(inv.due)], ['Terms', inv.terms], ['MGL Ref', inv.ref]].filter(([, v]) => v).map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}<div class="due"><span>${inv.type === 'Credit note' ? 'CREDIT AMOUNT' : 'AMOUNT DUE'}</span><b>${M.m(M.t.balance)}</b></div></div></div></div>
<div class="iv-parties"><div><h5>BILL TO</h5><b>${esc(bt.company || '')}</b>${bt.contact ? `<br>Attn: ${esc(bt.contact)}` : ''}<br>${esc(bt.address || '').replace(/\n/g, '<br>')}${bt.tax_id ? `<br>Tax ID: ${esc(bt.tax_id)}` : ''}</div><div><h5>SHIP TO / CONSIGNEE</h5><b>${esc(st.company || st.place || '')}</b><br>${esc(st.address || '').replace(/\n/g, '<br>')}</div>${M.kv.length ? `<div class="ship"><h5>SHIPMENT</h5>${M.kv.map(([k, v]) => `<div><span>${esc(k)}</span><em>${esc(v)}</em></div>`).join('')}</div>` : ''}</div>
<table class="iv-t"><thead><tr><th>#</th><th>Description</th>${M.qtyRate ? '<th class="n">Qty</th><th class="n">Rate</th>' : ''}<th class="n">Amount</th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="mut">No lines yet</td></tr>`}</tbody></table>
<div class="iv-bot"><div class="memo">${inv.memo ? `<h5>NOTES</h5>${esc(inv.memo).replace(/\n/g, '<br>')}` : ''}</div><div class="tot"><div><span>Subtotal</span><b>${M.m(M.t.subtotal)}</b></div>${M.t.tax ? `<div><span>Sales tax (${inv.tax_rate}%)</span><b>${M.m(M.t.tax)}</b></div>` : ''}${M.t.paid ? `<div><span>Less payments received</span><b>−${M.m(M.t.paid).replace('-', '')}</b></div>` : ''}<div class="bal"><span>${inv.type === 'Credit note' ? 'TOTAL CREDIT' : 'BALANCE DUE'}</span><b>${M.m(M.t.balance)}</b></div>${M.t.words ? `<small>${esc(M.t.words)}</small>` : ''}</div></div>
${inv.display?.bank !== false ? `<div class="iv-pay"><h5>HOW TO PAY — check deposit, ACH or wire transfer</h5><div class="bk">${bank.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>${[S.terms.card, S.terms.late].filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('')}${inv.qb?.link ? `<a class="paybtn" href="${esc(inv.qb.link)}" target="_blank">Pay online →</a>` : ''}</div>` : ''}
<div class="iv-foot"><b>${esc(S.terms.thanks || 'Thank you for your business.')}</b><span>${esc(S.company.name)} · ${esc(S.company.web || '')}</span></div></div>`;
  }
  return { pdf, html };
})();
