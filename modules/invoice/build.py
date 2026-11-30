import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
import os
SHELL = open(ROOT + 'shared/quote.css').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
V = ROOT + 'node_modules/'
JSPDF = open(V + 'jspdf/dist/jspdf.umd.min.js').read()
AUTOT = open(V + 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js').read()
FFLATE = open(V + 'fflate/umd/index.js').read()
JS = f"window.MGL_LOGO='data:image/png;base64,{LOGO}';\n" + open(ROOT + 'shared/xlsx.js').read() + '\n' + open('render.js').read() + '\n' + open('app.js').read()

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'dash': ico('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
     'list': ico('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
     'ready': ico('<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'),
     'ar': ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'),
     'cust': ico('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>'),
     'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}
def S(label, path, typ='text', ph='', cls='', opts=None, hint=''):
    if typ == 'checkbox': return f'<label class="chk {cls}"><input type="checkbox" data-s="{path}"><span>{label}</span></label>'
    ctl = (f'<select data-s="{path}">' + ''.join(f'<option value="{v}">{t}</option>' for v, t in opts) + '</select>') if opts else (f'<textarea data-s="{path}" rows="3" placeholder="{ph}"></textarea>' if typ == 'ta' else f'<input type="{typ}" data-s="{path}" placeholder="{ph}">')
    return f'<label class="f {cls}"><span>{label}</span>{ctl}{f"<small class=hint>{hint}</small>" if hint else ""}</label>'
def K(label, path, typ='text', ph='', cls='', opts=None):
    if typ == 'checkbox': return f'<label class="chk {cls}"><input type="checkbox" data-k="{path}"><span>{label}</span></label>'
    ctl = (f'<select data-k="{path}">' + ''.join(f'<option>{v}</option>' for v in opts) + '</select>') if opts else (f'<textarea data-k="{path}" rows="3" placeholder="{ph}"></textarea>' if typ == 'ta' else f'<input type="{typ}" data-k="{path}" placeholder="{ph}">')
    return f'<label class="f {cls}"><span>{label}</span>{ctl}</label>'
TERMS = ['Due on receipt', 'Net 7', 'Net 10', 'Net 15', 'Net 30', 'Net 45', 'Net 60']
CURS = ['USD', 'EUR', 'GBP', 'AED', 'INR', 'CNY', 'CAD', 'MXN']

v_dash = '''<section class="view" data-view="dash">
<div class="vh"><div><h1>Invoicing &amp; receivables</h1><p>Invoice accepted quotations in one click, send to up to 12 email IDs, post to QuickBooks and chase what's overdue.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-nav="ready">Ready to invoice</button><button class="btn btn-p" data-act="new">＋ New invoice</button></div></div>
<div class="kpis" id="d-kpis"></div>
<section class="card"><h2><span class="num">1</span>Ready to invoice <span class="r hint">Accepted / booked quotations with no invoice</span></h2><div class="tw" id="d-ready" style="border:0"></div></section>
<section class="card"><h2><span class="num">2</span>Receivables aging</h2><div id="d-aging"></div></section>
<div class="g2c"><section class="card"><h2><span class="num">!</span>Overdue</h2><div class="tw" id="d-od" style="border:0"></div></section><section class="card"><h2><span class="num">🕑</span>Recently updated</h2><div class="tw" id="d-recent" style="border:0"></div></section></div></section>'''

v_list = '''<section class="view" data-view="list" hidden>
<div class="vh"><div><h1>Invoice register</h1><p>Every invoice and credit note with balance, due date and QuickBooks link.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="qb-syncall">⟳ Refresh from QuickBooks</button><button class="btn" data-act="reg-xlsx">Export Excel</button><button class="btn" data-act="reg-csv">Export CSV</button><button class="btn btn-p" data-act="new">＋ New invoice</button></div></div>
<div class="card" style="padding:12px 14px"><div class="tbar" style="margin:0"><input class="tin" id="f-q" placeholder="Search invoice, MGL Ref, customer, booking, B/L, container…" style="max-width:420px"><select class="tin" id="f-status" style="max-width:220px"></select><span class="sp"></span><span class="hint" id="r-count"></span></div></div>
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 270px);overflow:auto;border:0"><table class="rp dir" id="rtable"><thead><tr><th data-k="no">Invoice #</th><th data-k="date">Date</th><th>MGL Ref</th><th data-k="customer">Customer</th><th>Booking / B/L</th><th>Shown as</th><th class="n" data-k="amount">Total</th><th class="n" data-k="balance">Balance</th><th data-k="due">Due</th><th>Status</th><th>QuickBooks</th></tr></thead><tbody id="rbody"></tbody></table></div></section></section>'''

v_ready = '''<section class="view" data-view="ready" hidden>
<div class="vh"><div><h1>Ready to invoice</h1><p>Quotations accepted by the customer (or already in booking / documentation) that have no invoice yet.</p></div><button class="btn btn-p" data-act="new">＋ New invoice</button></div>
<section class="card"><div class="tw" id="ready-body" style="border:0"></div></section>
<section class="card"><h2><span class="num">≡</span>All quotations</h2><div class="tw" id="q-all" style="border:0;max-height:520px;overflow:auto"></div></section></section>'''

v_ar = '''<section class="view" data-view="ar" hidden>
<div class="vh"><div><h1>Collections &amp; aging</h1><p>Open balances by customer and age; statement of account PDF and reminders.</p></div></div>
<section class="card"><div id="ar-buckets"></div></section><section class="card"><h2><span class="num">≡</span>By customer</h2><div class="tw" id="ar-body" style="border:0"></div></section></section>'''

v_cust = '''<section class="view" data-view="cust" hidden>
<div class="vh"><div><h1>Customers — billing contacts</h1><p>Up to 12 email IDs per customer (To / Cc / Bcc), terms, address and QuickBooks customer ID. They fill every new invoice automatically.</p></div></div><div id="cust-body" class="stack"></div></section>'''

v_edit = f'''<section class="view" data-view="edit" hidden>
<div class="ehead card"><div style="flex:1;min-width:0"><a class="hint" data-nav="list" href="#">← Invoice register</a><h1 style="margin:4px 0;font-size:21px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="mono" id="e-no">New</span><span id="e-status"></span></h1><p class="hint" id="e-sub" style="margin:0"></p></div>
<div class="eacts"><button class="btn btn-p" id="e-next" data-act="next">Next</button><button class="btn btn-ex pdf" data-act="pdf">📄 PDF</button><button class="btn" data-act="print">🖨 Print</button><button class="btn" data-act="send">✉ Email</button><button class="btn" data-act="share">⧉ Share text</button></div></div>
<div class="egrid"><div class="stack" style="margin-top:0">
<section class="card"><h2><span class="num">1</span>Invoice</h2><div class="g g4">{K('Invoice #', 'inv_no', cls='mono')}{K('Type', 'type', opts=['Invoice', 'Credit note'])}{K('MGL Ref', 'ref')}{K('Customer PO / ref', 'po')}{K('Invoice date', 'date', 'date')}{K('Terms', 'terms', opts=TERMS)}{K('Due date', 'due', 'date')}{K('Currency', 'currency', opts=CURS)}</div></section>
<section class="card"><h2><span class="num">2</span>Bill to &amp; ship to</h2><div class="g g4">{K('Bill-to company', 'bill_to.company', cls='span2')}{K('Attention', 'bill_to.contact')}{K('Tax ID / EIN', 'bill_to.tax_id')}{K('Billing address', 'bill_to.address', 'ta', cls='span2')}{K('Ship to / consignee', 'ship_to.company')}{K('Destination', 'ship_to.place')}</div></section>
<section class="card"><h2><span class="num">3</span>Shipment references <span class="r hint">from Booking · Dock receipt · B/L</span></h2><div class="g g4">{K('Mode', 'ship.mode')}{K('Carrier (ship via)', 'ship.carrier')}{K('Booking #', 'ship.booking_no')}{K('B/L #', 'ship.bl_no')}{K('Container(s) / VIN', 'ship.containers', cls='span2')}{K('Equipment', 'ship.equipment')}{K('Sales rep', 'ship.sales_rep')}{K('Vessel', 'ship.vessel')}{K('Voyage', 'ship.voyage')}{K('Port of loading', 'ship.pol')}{K('Port of discharge', 'ship.pod')}{K('Ship date (ETD)', 'ship.etd', 'date')}{K('ETA', 'ship.eta', 'date')}{K('Commodity', 'ship.commodity')}{K('Weight', 'ship.weight')}</div></section>
<section class="card"><h2><span class="num">4</span>Charges <span class="r hint">sell rates from the quotation · FX from quotation settings</span></h2>
<div class="modes"><span class="ml">Show on invoice:</span><button data-mode="breakup"><b>Breakup</b><small>Each charge, qty × rate</small></button><button data-mode="grouped"><b>Grouped</b><small>Origin / Freight / Destination totals</small></button><button data-mode="lumpsum"><b>Lumpsum</b><small>One all-in line</small></button></div>
<div class="modeopts"><span id="qr-box">{K('Show qty &amp; rate columns', 'display.qtyRate', 'checkbox')}{K('Section headings', 'display.sections', 'checkbox')}</span><span id="grp-box" hidden>{K('List charge names under each group', 'display.groupDetail', 'checkbox')}</span><label class="f" id="lump-box" hidden style="flex:1;min-width:320px"><span>Lumpsum line text</span><input data-k="display.lumpText" id="lump-text"><input data-k="display.lumpNote" placeholder="Second line, e.g. Booking # / B/L # / Container #" style="margin-top:4px"></label>{K('Show shipment block', 'display.ship', 'checkbox')}{K('Show bank details', 'display.bank', 'checkbox')}<label class="f" style="width:110px"><span>Sales tax %</span><input data-k="tax_rate" type="number" step="any"></label></div>
<p class="hint" style="margin:6px 0 10px">The full breakup always stays in the system, QuickBooks and the margin check — the mode only changes what the customer sees.</p><div class="tw" id="lines" style="border:0"></div></section>
<section class="card"><h2><span class="num">5</span>Notes</h2><div class="g g2">{K('Note on invoice (customer sees)', 'memo', 'ta')}{K('Internal note (never printed)', 'internal', 'ta')}</div></section>
<section class="card"><h2><span class="num">6</span>Email recipients <span class="r hint">up to 12 email IDs</span></h2><div id="recips"></div><h4 style="margin:14px 0 6px;font-size:13px">Extra attachments <span class="hint">(added to the email with the PDF)</span></h4><div class="chips" id="atts"></div><button class="btn btn-s" data-act="att-add" style="margin-top:6px">📎 Attach file</button><input type="file" id="att-file" multiple hidden></section>
<section class="card"><h2><span class="num">7</span>Payments</h2><div id="pays"></div></section>
<section class="card"><h2><span class="num">QB</span>QuickBooks Online <span class="r"><button class="btn btn-s" data-act="qb-post">⇪ Post / update</button> <button class="btn btn-s" data-act="qb-refresh">⟳ Balance</button> <button class="btn btn-s" data-act="qb-send">✉ Send via QuickBooks</button></span></h2><p class="hint" style="margin:0">Creates the invoice in QuickBooks with the customer (auto-created if new), item mapping and DocNumber = invoice #. QuickBooks' “Pay now” link is added to the PDF and email. Payments recorded in QuickBooks come back here.</p></section>
<div class="tbar"><button class="btn btn-g" data-act="dup">⧉ Duplicate</button><button class="btn btn-g" data-act="credit">↩ Credit note</button><button class="btn btn-g" data-act="void" style="color:var(--danger)">⊘ Void</button><button class="btn btn-g" data-act="del" style="color:var(--danger)">Delete draft</button></div>
<div class="g2c"><section class="card"><h2><span class="num">✓</span>Checks <span class="r" id="e-chk-sum"></span></h2><div class="ai-out" id="e-checks" style="margin:0"></div></section><section class="card"><h2><span class="num">🕑</span>History</h2><div id="e-hist"></div></section></div>
</div><div class="card prevpane"><h2 style="font-size:14px">Customer view <span class="r hint">exactly what the PDF shows</span></h2><div id="preview"></div></div></div></section>'''

v_settings = f'''<section class="view" data-view="settings" hidden>
<div class="vh"><div><h1>Settings &amp; API</h1><p>Company and bank details on the invoice, numbering, QuickBooks Online, PostgreSQL and AI.</p></div></div>
<section class="card"><h2><span class="num">1</span>Company on the invoice</h2><div class="g g4">{S('Trading name', 'company.name')}{S('Legal name', 'company.legal', cls='span2')}{S('Your name (signs emails)', 'me')}{S('Address line 1', 'company.address1')}{S('Address line 2', 'company.address2')}{S('Phone', 'company.phone')}{S('Accounts email', 'company.email')}{S('Website', 'company.web')}{S('FMC / OTI no.', 'company.fmc')}</div></section>
<section class="card"><h2><span class="num">2</span>Bank &amp; payment terms text</h2><div class="g g4">{S('Account name', 'bank.account_name', cls='span2')}{S('Bank', 'bank.bank')}{S('Account #', 'bank.account')}{S('Wire routing', 'bank.wire')}{S('ACH routing', 'bank.ach')}{S('SWIFT', 'bank.swift')}{S('Card fee %', 'cardPct', 'number')}{S('Card payment note', 'terms.card', 'ta', cls='span2')}{S('Late fee note', 'terms.late', 'ta', cls='span2')}{S('Footer line', 'terms.thanks', cls='span2')}</div></section>
<section class="card"><h2><span class="num">3</span>Defaults &amp; numbering</h2><div class="g g4">{S('Invoice number pattern', 'numPattern', hint='{{REF}} = MGL Ref (e.g. MUM26010297); 2nd invoice gets -2')}{S('Prefix when no MGL Ref', 'numPrefix')}{S('Default terms', 'defTerms', opts=[(t, t) for t in TERMS])}{S('Default display', 'defMode', opts=[('breakup', 'Breakup'), ('grouped', 'Grouped'), ('lumpsum', 'Lumpsum')])}{S('Always Bcc (accounts copy)', 'emailCc', cls='span2')}{S('Show qty &amp; rate by default', 'defQtyRate', 'checkbox')}</div></section>
<section class="card"><h2><span class="num">4</span>QuickBooks Online</h2><p class="note">The server holds the QuickBooks app keys (<code>QBO_CLIENT_ID</code>, <code>QBO_CLIENT_SECRET</code>, <code>QBO_REDIRECT_URI</code>). Click <b>Connect</b> once and sign in to the MGL QuickBooks company — the server saves the token and refreshes it automatically.</p>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="btn btn-p" data-act="qb-connect">Connect to QuickBooks</button><button class="btn" data-act="qb-ping">Test connection</button></div>
<div class="g g4">{S('Lines posted to QuickBooks', 'qb.postAs', opts=[('breakup', 'Full breakup (recommended)'), ('customer', 'Same as customer view')])}{S('Default QuickBooks item', 'qb.defaultItem')}<label class="f span2"><span>Charge code → QuickBooks item (one per line)</span><textarea id="qb-items" rows="5"></textarea></label></div></section>
<section class="card"><h2><span class="num">5</span>Data storage — PostgreSQL</h2><p class="note"><b>PostgreSQL server</b> stores invoices, lines, payments and customer contacts in the MGL database, linked to the job by MGL Ref — the job moves to <i>Invoicing</i>, then <i>Closed</i> when paid.</p><div class="g g4">{S('Storage', 'storage.mode', opts=[('local', 'Browser only'), ('api', 'PostgreSQL server')])}{S('API base URL', 'storage.url', cls='span2', ph='https://ops.miamigloballines.com')}{S('API key', 'storage.key', 'password')}{S('Your login / email', 'storage.user')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-act="st-test">Test connection</button><button class="btn" data-act="st-sync">Reload from server</button><button class="btn" data-act="st-upload">Upload this browser's invoices</button><button class="btn" data-act="backup">Backup (.json)</button></div></section>
<section class="card"><h2><span class="num">6</span>AI assistant</h2><p class="note">Built-in checks work offline: invoice vs accepted quotation, missing charges, sold below cost, low margin, double billing per MGL Ref, missing container / B/L refs, bad email IDs, customer's overdue invoices. With <code>ANTHROPIC_API_KEY</code> on the server it also reviews invoices, writes reminders from payment history and answers questions.</p><div class="g g3">{S('Custom AI endpoint (optional)', 'ai.endpoint', cls='span2', ph='Blank = PostgreSQL API /api/ai')}{S('Auth header (optional)', 'ai.key')}</div><button class="btn" data-act="ai-test">Test AI</button></section></section>'''

nav = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}{c}</a>' for k, t, c in [('dash', 'Dashboard', ''), ('list', 'Invoices', '<span class="cnt" id="cnt-list">0</span>'), ('ready', 'Ready to invoice', ''), ('ar', 'Collections', '<span class="cnt od" id="cnt-od" hidden>0</span>'), ('cust', 'Customers', '')])
aside = '''<aside class="aside"><div class="ai"><h3><span class="spark">✦</span> AI Assistant <span class="pill aimode">Built-in</span></h3><p class="d">Suggestions only — you approve every invoice.</p>
<div class="ai-acts"><button class="btn" data-nav="ready">📋 What's ready to invoice?</button><div id="ai-edit" hidden style="display:contents"><button class="btn" data-act="ai-review">🩺 Check this invoice</button><button class="btn" data-act="remind">✉ Write payment reminder</button><button class="btn" data-act="l-quote">⇣ Re-pull quotation charges</button></div></div>
<form class="ai-ask" id="ai-ask"><input id="ai-q" placeholder="Ask… e.g. overdue, CMAU9705001"><button class="btn btn-s" type="submit">Ask</button></form><div class="ai-out" id="ai-out"></div></div>
<div class="card qa"><h2 style="font-size:14px;margin-bottom:10px">Quick start</h2><button class="btn btn-p" data-act="new" style="width:100%">＋ New invoice</button><p class="hint" style="margin:10px 0 0">Flow: pick quotation → choose <b>Breakup / Grouped / Lumpsum</b> → tick email IDs → Approve → Send (or PDF for WhatsApp / portal) → post to QuickBooks → record payment. <b>Ctrl+S</b> saves.</p></div></aside>'''

EXTRA = '''
.nav,.aside{top:84px}.aside{overflow-x:hidden;max-height:calc(100vh - 100px)}.card{scroll-margin-top:96px}body.editing .layout{max-width:1720px}body.editing .aside{display:none}body.editing .layout{grid-template-columns:196px minmax(0,1fr)}
.ai-acts{display:flex;flex-direction:column;gap:6px;margin-top:10px}.ai-acts .btn{white-space:normal;text-align:left;line-height:1.25;justify-content:flex-start}
.kpis{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}.kpi.badk{border-color:var(--danger);background:#FEF3F2}.kpi.warnk{border-color:#F79009;background:#FFFAEB}
.g2c{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}@media(max-width:1100px){.g2c{grid-template-columns:1fr}}
table.rp{min-width:0}.kpi .hint{display:block;font-size:12px;margin-top:2px}.rp td,.rp th{white-space:nowrap}.rp td.ell{white-space:nowrap}
.rp tr[data-open]{cursor:pointer}.rp tr[data-open]:hover td{background:#F7F9FC}.rp td.late{color:var(--danger);font-weight:700}.rp td.n,.rp th.n{text-align:right}.rp td.b{font-weight:700}.rp .ell{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}table.rp.dir{min-width:1100px}.rp th[data-k]{cursor:pointer}.mono{font-family:var(--mono)}.neg{color:var(--danger)}
.iss a,.rp a,.aibox a{color:var(--accent);cursor:pointer;font-weight:600}.empty{text-align:center;padding:26px;color:var(--muted)}.empty b{color:var(--text);font-size:15px}
.ehead{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}.eacts{display:flex;gap:6px;flex-wrap:wrap}.stack{display:flex;flex-direction:column;gap:16px;margin-top:14px}
.egrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,640px);gap:16px;align-items:start;margin-top:16px}@media(max-width:1400px){.egrid{grid-template-columns:1fr}}
.prevpane{position:sticky;top:90px;max-height:calc(100vh - 106px);overflow:auto;background:#E9EDF3}@media(max-width:1400px){.prevpane{position:static;max-height:none}}
.f.flash,.card.flash{animation:fl 1.5s}@keyframes fl{0%,60%{background:#FEF0C7}}.span2{grid-column:span 2}.f.mono input{font-family:var(--mono);font-weight:600}
.modes{display:flex;gap:8px;align-items:stretch;flex-wrap:wrap}.modes .ml{align-self:center;font-weight:700;font-size:13px;color:#344054}.modes button{border:1.5px solid var(--border);background:var(--field);border-radius:10px;padding:9px 14px;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px;min-width:150px;flex:1}.modes button small{color:var(--muted);font-size:11.5px}.modes button.on{border-color:var(--accent);background:var(--accent-soft);box-shadow:0 0 0 3px rgba(0,90,170,.12)}.modes button.on b{color:var(--accent)}
.modeopts{display:flex;gap:10px 18px;align-items:flex-end;flex-wrap:wrap;margin-top:10px}.modeopts>span{display:flex;gap:18px}
table.ted{min-width:900px}.ted td{padding:4px;vertical-align:top}.ted .tin{min-height:32px;padding:5px 7px;width:100%}.ted .tin.n{text-align:right}.ted .tin.note{min-height:26px;font-size:12px;margin-top:3px;color:#475467}.ted .tin.cost{background:#FFFAEB}.ted tfoot td{border:0;padding-top:8px}.ted td.n.b{padding-top:10px}.auto{font-size:10px;background:#FEF0C7;color:#93370D;border-radius:4px;padding:0 4px}
.brow{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.brow .tin{min-height:32px;width:auto}
.rcp{display:grid;grid-template-columns:22px 76px minmax(0,1.3fr) minmax(0,1fr) 34px;gap:6px;align-items:center;padding:4px 6px;border-radius:8px;margin-bottom:4px;border:1px solid transparent}.rcp.on{background:#F5F8FF;border-color:#D1E0FF}.rcp input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent)}.rcp input:not([type=checkbox]),.rcp select{border:1px solid var(--border);border-radius:6px;padding:6px 8px;font:inherit;font-size:13px;background:#fff}.rcp input.bad{border-color:var(--danger);background:#FEF3F2}.rcp-act{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px}.rcp-act .sp{flex:1}
.chips{display:flex;gap:6px;flex-wrap:wrap}.chip{border:1px solid var(--border);border-radius:999px;padding:3px 10px;font-size:12px;background:#fff;color:#475467}.chip.on{background:var(--accent-soft);border-color:#B2CCFF;color:#1849A9}.chip b{font-size:10px;margin-right:3px}.chip a{cursor:pointer;color:var(--danger);margin-left:4px}.rlist{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.aging{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}@media(max-width:900px){.aging{grid-template-columns:repeat(2,1fr)}}.ab{border:1px solid var(--border);border-left:4px solid #00b894;border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:2px}.ab small{color:var(--muted);font-weight:600}.ab strong{font-size:18px;font-family:var(--mono)}.ab span{font-size:12px;color:var(--muted)}.ab.w{border-left-color:#f2a600}.ab.w2{border-left-color:#f47230}.ab.e{border-left-color:#ec4647}.ab.e2{border-left-color:#B42318;background:#FEF3F2}
.kbtn{border:1px solid var(--border);background:var(--field);border-radius:10px;padding:14px;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:4px}.kbtn:hover{border-color:var(--accent);background:var(--accent-soft)}.kbtn small{color:var(--muted);font-size:12px}
.aibox{background:#fff;border:1px solid #DDD6FE;border-radius:8px;padding:9px 11px;font-size:12.5px}.aibox pre{white-space:pre-wrap;font-family:inherit;margin:4px 0 0}.pill.ai{background:#EDE9FE;color:#6D28D9}.pill.blue{background:#EFF8FF;color:#175CD3}
.ev{display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--border)}.dlg.wide{width:min(1000px,100%)}pre.code{background:#0F1E3D;color:#E3E8F0;padding:12px;border-radius:8px;font-size:11.5px;max-height:440px;overflow:auto}
.btn-ex.pdf{border-color:#FDA29B;color:#B42318}
.brandlogo{height:40px;width:auto;display:block}.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}@media(max-width:900px){.logo .modtag{display:none}.brandlogo{height:32px}}
.nav .cnt.od{background:#FEE4E2;color:var(--danger)}#toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-20px)}#toast.show{transform:translate(-50%,0)}
/* customer-view invoice (mirrors the PDF) */
.invdoc{position:relative;background:#fff;width:100%;max-width:612px;margin:0 auto;padding:0 0 18px;font-size:11px;color:#1D2939;box-shadow:0 4px 18px rgba(16,24,40,.15);overflow:hidden;font-family:'IBM Plex Sans',Helvetica,Arial,sans-serif}
.invdoc::before{content:"";display:block;height:8px;background:linear-gradient(90deg,#0F1E3D 0 70%,#005AAA 70%)}
.invdoc .stamp{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%) rotate(-30deg);font-size:96px;font-weight:800;opacity:.08;color:#0F1E3D;pointer-events:none}.invdoc .stamp.s-VOID{color:#B42318;opacity:.14}.invdoc .stamp.s-PAID{color:#067647;opacity:.16}
.iv-top{display:flex;justify-content:space-between;gap:12px;padding:18px 24px 12px}.iv-top img{height:40px;display:block;margin-bottom:6px}.iv-top .co{font-size:9.5px;color:#475467;line-height:1.45}
.iv-r{text-align:right;min-width:220px}.iv-r h1{margin:0;font-size:24px;letter-spacing:.06em;color:#0F1E3D}.iv-r .no{font-size:11px;color:#475467;margin:2px 0 8px}.iv-r .no b{font-family:var(--mono);color:#0F1E3D}
.iv-r .meta{border:1px solid #D0D5DD;border-radius:6px;overflow:hidden;text-align:left}.iv-r .meta>div{display:flex;justify-content:space-between;gap:10px;padding:3px 9px;border-bottom:1px solid #EAECF0}.iv-r .meta span{color:#667085}.iv-r .meta .due{background:#005AAA;color:#fff;border:0;padding:6px 9px}.iv-r .meta .due span{color:#D1E9FF;font-weight:700;font-size:9.5px;letter-spacing:.05em}.iv-r .meta .due b{font-size:14px}
.iv-parties{display:grid;grid-template-columns:1fr 1fr 1.25fr;gap:12px;padding:10px 24px;border-top:1px solid #EAECF0;border-bottom:1px solid #EAECF0;background:#F8FAFC;line-height:1.45}.iv-parties h5,.invdoc h5{margin:0 0 3px;font-size:8.5px;letter-spacing:.09em;color:#005AAA}.iv-parties .ship>div{display:flex;gap:6px}.iv-parties .ship span{color:#667085;min-width:78px;white-space:nowrap}.iv-parties .ship em{font-style:normal;font-weight:600;word-break:break-word}
.iv-t{width:calc(100% - 48px);margin:12px 24px 0;border-collapse:collapse}.iv-t th{background:#0F1E3D;color:#fff;text-align:left;font-size:9px;letter-spacing:.06em;padding:6px 8px;text-transform:uppercase}.iv-t td{padding:6px 8px;border-bottom:1px solid #EAECF0;vertical-align:top}.iv-t td small{color:#667085}.iv-t .n{text-align:right;white-space:nowrap}.iv-t .b{font-weight:700}.iv-t .mut{color:#98A2B3;width:18px}.iv-t tr.sec td{background:#EEF4FF;color:#1849A9;font-weight:700;font-size:9.5px;letter-spacing:.05em;text-transform:uppercase;padding:4px 8px}
.iv-bot{display:grid;grid-template-columns:1fr 230px;gap:14px;padding:12px 24px}.iv-bot .memo{font-size:10px;color:#344054}.iv-bot .tot>div{display:flex;justify-content:space-between;padding:3px 0}.iv-bot .tot span{color:#475467}.iv-bot .tot .bal{background:#0F1E3D;color:#fff;border-radius:5px;padding:8px 10px;margin-top:5px}.iv-bot .tot .bal span{color:#D1E9FF;font-weight:700;font-size:10px;letter-spacing:.05em}.iv-bot .tot .bal b{font-size:15px}.iv-bot .tot small{display:block;color:#667085;font-style:italic;margin-top:4px;text-align:right;font-size:9px}
.iv-pay{margin:0 24px;border:1px solid #D0D5DD;background:#F8FAFC;border-radius:6px;padding:10px 12px}.iv-pay h5{color:#0F1E3D;font-size:9.5px}.iv-pay .bk{display:grid;grid-template-columns:1fr 1fr;gap:1px 14px;margin:4px 0}.iv-pay .bk span{color:#667085;display:inline-block;min-width:80px}.iv-pay p{margin:4px 0 0;font-size:9.5px;color:#B42318}.paybtn{display:inline-block;margin-top:8px;background:#005AAA;color:#fff!important;border-radius:4px;padding:5px 14px;font-weight:700;text-decoration:none}
.iv-foot{display:flex;justify-content:space-between;margin:14px 24px 0;padding-top:8px;border-top:1px solid #D0D5DD;font-size:9.5px;color:#667085}.iv-foot b{color:#0F1E3D}
'''

body = f'''<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="dash" aria-label="Miami Global Lines — Invoicing"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Invoicing<br>&amp; Receivables</span></a>
<div class="search"><input id="gsearch" placeholder="Find invoice, MGL Ref, booking, container…" aria-label="Search" data-gnav="list"></div>
<span class="sp"></span><span class="saved" id="saved"></span><button class="btn btn-p" data-act="new">＋ New invoice</button></header></div>
<div class="layout"><nav class="nav"><div class="grp">Invoicing</div>{nav}<div class="grp">Admin</div><a href="#" data-nav="settings">{I["settings"]}Settings &amp; API</a></nav>
<main class="main">{v_dash}{v_list}{v_ready}{v_ar}{v_cust}{v_edit}{v_settings}</main>{aside}</div>
<datalist id="dl-charges"></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Invoicing — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}
{EXTRA}</style></head><body>{body}
<script>/*! jsPDF 2.5.2 (MIT) */
{JSPDF}</script><script>/*! jsPDF-AutoTable (MIT) */
{AUTOT}</script><script>/*! fflate 0.8.3 (MIT) */
{FFLATE}</script>
<script>{JS}</script></body></html>'''
os.makedirs('out', exist_ok=True)
open('out/MGL-Invoice.html', 'w').write(html)
print('ok', len(html))
