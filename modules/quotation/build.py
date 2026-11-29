import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
LOCPICK = open(ROOT + 'shared/locpick.js').read()
import os
CSS = open(ROOT + 'shared/quote.css').read()
LOGO_B64 = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON_B64 = open(ROOT + 'shared/brand/icon.b64').read().strip()
JS = open('app.js').read()
VENDOR = open(ROOT + 'shared/brand/jspdf.umd.min.js').read() + '\n' + open(ROOT + 'shared/brand/jspdf.plugin.autotable.min.js').read()

def f(label, b, typ='text', req=False, ph='', cls='', opts=None, rows=None, hint='', extra='', attr='data-b'):
    star = '<b>*</b>' if req else ''
    a = f'{attr}="{b}"' + (' data-req' if req else '') + extra
    if opts is not None:
        o = ''.join(f'<option value="{v}">{t}</option>' for v, t in ((x if isinstance(x, tuple) else (x, x)) for x in opts))
        ctl = f'<select {a}>{o}</select>'
    elif rows:
        ctl = f'<textarea rows="{rows}" placeholder="{ph}" {a}></textarea>'
    else:
        ctl = f'<input type="{typ}" placeholder="{ph}" {a}>'
    h = f'<small class="hint">{hint}</small>' if hint else ''
    return f'<label class="f {cls}"><span data-lbl="{b}">{label}{star}</span>{ctl}{h}</label>'

def s(label, b, **k): return f(label, b, attr='data-s', **k)
def chk(label, b, attr='data-b'): return f'<label class="chk"><input type="checkbox" {attr}="{b}"><span>{label}</span></label>'

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {
 'quote': ico('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
 'booking': ico('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M9 16l2 2 4-4"/>'),
 'docs': ico('<path d="M8 3h8l4 4v14H8z"/><path d="M4 7v14h12M12 11h4M12 15h4"/>'),
 'receipt': ico('<path d="M4 4h16v6H4zM6 10v10h12V10"/><path d="M10 14h4"/>'),
 'invoice': ico('<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h3"/>'),
 'reports': ico('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
 'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
}
LOGO = '<svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="10" fill="#0F1E3D"/><path d="M8 27c3.2 0 3.2-2 6.4-2s3.2 2 6.4 2 3.2-2 6.4-2 3.2 2 4.8 2" fill="none" stroke="#60A5FA" stroke-width="2.2" stroke-linecap="round"/><path d="M13 21V10.5l7 7.5 7-7.5V21" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

MODES = [('FCL', 'FCL', 'Full container'), ('LCL', 'LCL', 'Consolidated / W/M'), ('OOG', 'OOG', 'Open top / flat rack'), ('BB', 'Breakbulk', 'Project & heavy lift'), ('RORO', 'RoRo', 'Vehicles & rolling'), ('AIR', 'Air Freight', 'Chargeable weight'), ('TRUCK', 'Trucking', 'USA local · FTL / LTL / dray')]
modes = '<div class="modes">' + ''.join(f'<label class="mode"><input type="radio" name="qmode" value="{k}"><strong>{t}</strong><small>{d}</small></label>' for k, t, d in MODES) + '</div>'

CUR = ['USD', 'EUR', 'GBP', 'AED', 'INR', 'CNY', 'CAD', 'MXN']
TERMS = ['Prepaid / Cash in advance', 'Due on receipt', 'Net 7', 'Net 15', 'Net 30', 'Net 45', 'Net 60']
INCO = ['', 'EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP']

quote = f'''
<section class="view" data-view="quote">
<div class="vh"><div><h1>Freight Quotation</h1><p>Price a shipment, check the margin and send a branded quotation. The MGL Ref created here is the key every later module (Booking, Docs, Invoicing) will use.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="revise">New revision</button><button class="btn" data-act="duplicate">Duplicate as new MGL Ref</button><button class="btn" data-act="pdf">⬇ Download PDF</button><button class="btn btn-p" data-act="email">✉ Email quotation (PDF)</button></div></div>
<nav class="jump"><a href="#c-head">Header</a><a href="#c-client">Client</a><a href="#c-mode">Mode</a><a href="#c-route">Routing</a><a href="#c-sail" id="jump-sail">Carriers &amp; sailings</a><a href="#c-cargo">Cargo</a><a href="#c-charges">Charges</a><a href="#c-terms">Terms</a></nav>

<section class="card" id="c-head"><h2><span class="num">1</span>Quotation header<span class="r"><span class="pill" id="qstatus-pill">Draft</span></span></h2>
<div class="g g4">
<label class="f"><span>MGL Ref (job no.)</span><input readonly data-ro="ref"><small class="hint">Auto-numbered · common key for all modules</small></label>
<label class="f"><span>Quotation no.</span><input readonly data-ro="qno"><small class="hint">Ref + revision</small></label>
{f('Quote date', 'quote.date', typ='date')}
{f('Valid until', 'quote.valid', typ='date', req=True, hint='Defaults by mode')}
{f('Status', 'quote.status', opts=['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired', 'On hold'])}
{f('Sales person', 'quote.sales', ph='e.g. Sayed Haider')}
{f('Rate type', 'quote.rate_type', opts=['Spot', 'Contract', 'NAC', 'Tariff'])}
{f('Quote currency', 'quote.currency', opts=CUR)}
</div></section>

<section class="card" id="c-client"><h2><span class="num">2</span>Client</h2>
<div class="g g3">
{f('Company', 'client.company', req=True, ph='Client company name', extra=' list="clientlist"')}
{f('Contact person', 'client.contact', ph='Full name')}
{f('Email', 'client.email', typ='email', req=True, ph='name@client.com')}
{f('Phone', 'client.phone', typ='tel', ph='+1 …')}
{f('Payment terms', 'client.terms', opts=TERMS)}
{f('QuickBooks customer ID', 'client.qb_id', ph='e.g. 58', hint='From QB — links estimates & invoices')}
{f('Billing address', 'client.addr', rows=2, cls='full', ph='Street, city, state, ZIP, country')}
</div></section>

<section class="card" id="c-mode"><h2><span class="num">3</span>Mode &amp; scope</h2>
{modes}
<div class="dirbar"><span class="f-label" style="font-weight:600;font-size:13px">Direction</span><div class="seg" role="group" aria-label="Direction"><button type="button" data-dir="Export">Export</button><button type="button" data-dir="Import">Import</button></div><span class="hint" id="dir-note"></span></div>
<div class="g g3" style="margin-top:14px">
{f('Service scope', 'quote.scope', opts=[])}
{f('Incoterm', 'quote.incoterm', opts=INCO, cls='not-tr')}
{f('Named place (Incoterm)', 'quote.inco_place', ph='e.g. Miami, FL', cls='not-tr')}
</div>
<div class="sugbar" id="scope-sug" role="status" hidden></div></section>

<section class="card" id="c-route"><h2><span class="num">4</span>Routing &amp; service</h2>
<div class="g g4">
{f('Place of receipt', 'quote.receipt', ph='Door / city / CFS')}
{f('Port of loading', 'quote.pol', req=True, ph='e.g. Miami (USMIA)')}
{f('Port of discharge', 'quote.pod', req=True, ph='e.g. Jebel Ali (AEJEA)')}
{f('Final delivery', 'quote.delivery', ph='Door / city')}
{f('Carrier / airline', 'quote.carrier', ph='Proposed carrier', extra=' list="carrierlist"')}
{f('Routing', 'quote.routing', opts=['Direct', 'Transshipment'], cls='not-tr')}
{f('Distance (miles)', 'quote.miles', typ='number', ph='e.g. 662', extra=' min="0"', cls='tr-only', hint='Drives per-mile rates')}
{f('Via (T/S port / hub)', 'quote.via', ph='e.g. Algeciras')}
{f('Frequency', 'quote.frequency', opts=['Weekly', 'Twice weekly', 'Daily', 'Fortnightly', 'Monthly', 'On request'], cls='not-tr')}
{f('Transit time (days)', 'quote.transit', typ='number', ph='e.g. 28', extra=' min="0"')}
{f('Free time origin (days)', 'quote.free_o', typ='number', ph='e.g. 5', extra=' min="0"', hint='Detention / storage')}
{f('Free time destination (days)', 'quote.free_d', typ='number', ph='e.g. 14', extra=' min="0"', hint='Demurrage + detention')}
{f('Cargo ready date', 'quote.ready', typ='date')}
</div></section>

<section class="card" id="c-sail"><h2><span class="num">4b</span><span id="sail-title">Carrier options &amp; sailing schedule</span><span class="r"><button type="button" class="btn btn-s" data-act="opt-add">＋ Add next best carrier</button></span></h2>
<p class="hint" id="sail-hint" style="margin:-4px 0 12px">Option 1 is the carrier you propose. Each carrier has its own sailings and its own charges (origin, freight and destination) — price each one under <b>Charges</b> using the carrier tabs. Every option prints on the quotation PDF and email with its own total.</p>
<div id="opt-list"></div></section>
<section class="card" id="c-cargo"><h2><span class="num">5</span>Cargo &amp; equipment</h2>
<div id="eq-wrap"><div class="subhead" id="eq-title">Equipment</div><div id="eq-rows"></div><button class="btn btn-s" data-act="add-eq">＋ Add equipment line</button><div style="height:12px"></div></div>
<div class="g g4">
{f('Commodity', 'quote.commodity', req=True, cls='s2', ph='e.g. Auto parts, palletised')}
{f('HS code', 'quote.hs', ph='e.g. 8708.99')}
{f('Pieces / packages', 'quote.pcs', typ='number', ph='0', extra=' min="0"')}
{f('Gross weight (kg)', 'quote.gross', typ='number', ph='0', extra=' min="0" step="any"')}
{f('Volume (CBM)', 'quote.vol', typ='number', ph='0', extra=' min="0" step="any"')}
{f('Dimensions', 'quote.dims', cls='s2', ph='e.g. 4 pcs @ 120x100x110 cm; L x W x H per piece')}
{chk('Dangerous goods (DG)', 'quote.dg')}
{f('IMO class', 'quote.imo', ph='e.g. 3')}
{f('UN number', 'quote.un', ph='UN1234')}
{chk('Quote cargo insurance', 'quote.ins')}
</div>
<div class="metrics" id="metrics"></div>
</section>

<section class="card" id="c-charges"><h2><span class="num">6</span>Charges<span class="r"><label class="chk" style="min-height:0"><input type="checkbox" id="clientview"><span>Client view (hide buy &amp; margin)</span></label></span></h2>
<div class="chgtabs" id="chg-tabs" hidden></div>
<div class="tbar"><button class="btn btn-d btn-s" data-act="template">Load standard charges for mode</button><button class="btn btn-s" data-act="chg-copy" id="chg-copy" hidden>⧉ Copy charges from option 1</button><button class="btn btn-s" data-act="ai-charges">✦ Suggest from past quotes</button><span class="sp"></span><span class="hint">Qty left blank = auto from cargo (containers, W/M, chargeable kg…)</span></div>
<div class="tw"><table class="lt" id="chg"><thead><tr><th style="width:96px">Charge</th><th>Description</th><th style="width:112px">Basis</th><th class="n" style="width:66px">Qty</th><th style="width:72px">Cur</th><th class="n int" style="width:86px">Buy</th><th class="n" style="width:86px">Sell</th><th class="n" style="width:106px">Amount</th><th class="n int" style="width:92px">Profit</th><th style="width:36px"></th></tr></thead><tbody></tbody></table></div>
</section>

<section class="card" id="c-terms"><h2><span class="num">7</span>Terms, notes &amp; internal remarks</h2>
<div class="terms" id="terms"></div><button class="btn btn-s" data-act="add-term">＋ Add term</button>
<div class="g g2" style="margin-top:14px">
{f('Note to client (shown on quotation)', 'quote.notes', rows=3, ph='e.g. Thank you for the opportunity. Space is tight in December — early booking recommended.')}
{f('Internal remarks (never shown to client)', 'quote.internal', rows=3, ph='Carrier contract ref, buy-rate source, approvals…')}
</div></section>
</section>'''

booking = f'''
<section class="view" data-view="booking" hidden>
<div class="vh"><div><h1>Booking</h1><p>Carrier booking for this MGL Ref. Data carries over from the accepted quotation.</p></div><button class="btn btn-p" data-act="to-booking">Send to Booking Request form</button></div>
<section class="card"><h2><span class="num">1</span>Carrier booking</h2><div class="g g4">
{f('Booking status', 'booking.status', opts=['', 'Requested', 'Confirmed', 'Rolled', 'Amended', 'Cancelled'])}
{f('Carrier / airline', 'booking.carrier', ph='Carrier')}
{f('Carrier booking no. / MAWB', 'booking.no', ph='e.g. 254587412')}
{f('Booking date', 'booking.date', typ='date')}
{f('Vessel / flight', 'booking.vessel', ph='Vessel or flight no.')}
{f('Voyage', 'booking.voyage', ph='e.g. 512E')}
{f('ETD', 'booking.etd', typ='date')}
{f('ETA', 'booking.eta', typ='date')}
</div><div class="subhead">Cut-offs</div><div class="g g4">
{f('Doc / SI cut-off', 'booking.co_doc', typ='datetime-local')}
{f('VGM cut-off', 'booking.co_vgm', typ='datetime-local')}
{f('Cargo / port cut-off', 'booking.co_cargo', typ='datetime-local')}
{f('Empty pick-up depot', 'booking.depot', ph='Depot / terminal')}
</div>{f('Booking remarks', 'booking.notes', rows=2)}</section></section>'''

def checklist(view, title, desc, sect, items, extra=''):
    rows = ''.join(f'<div class="ck"><input type="checkbox" data-b="{sect}.items.{k}.on" id="{sect}-{k}"><label for="{sect}-{k}">{t}</label><input class="tin" type="date" data-b="{sect}.items.{k}.date" aria-label="{t} date"><input class="tin" data-b="{sect}.items.{k}.note" placeholder="Note / no." aria-label="{t} note"></div>' for k, t in items)
    return f'''<section class="view" data-view="{view}" hidden><div class="vh"><div><h1>{title}</h1><p>{desc}</p></div><span class="pill blue" id="{sect}-count"></span></div>{extra}<section class="card"><h2><span class="num">✓</span>Checklist</h2>{rows}</section></section>'''

docs = checklist('docs', 'Documentation', 'Shipping documents issued and filed for this MGL Ref.', 'docs',
    [('si', 'Shipping instructions (SI) submitted'), ('vgm', 'VGM submitted'), ('aes', 'AES / EEI filed (ITN)'), ('isf', 'ISF / AMS (import, if applicable)'), ('title', 'Vehicle title validation (RoRo export)'), ('dgd', 'DG declaration / MSDS (if DG)'), ('draft', 'Draft B/L / AWB approved by client'), ('hbl', 'House B/L / HAWB issued'), ('mbl', 'Master B/L / MAWB received'), ('coo', 'Certificate of origin / legalisation'), ('ins', 'Insurance certificate issued')],
    extra=f'''<section class="card"><h2><span class="num">1</span>Document numbers</h2><div class="g g4">
{f('House B/L / HAWB no.', 'docs.hbl', ph='e.g. MGLMIA25110042')}{f('Master B/L / MAWB no.', 'docs.mbl')}{f('B/L release type', 'docs.release', opts=['', 'Original (3/3)', 'Seaway / Express', 'Telex release', 'eB/L', 'eAWB'])}{f('AES ITN', 'docs.itn', ph='X20251127…')}</div></section>''')
receipt = checklist('receipt', 'Doc Receipt', 'Documents received from client, carrier and agents — with dates for audit.', 'receipt',
    [('ci', 'Commercial invoice'), ('pl', 'Packing list'), ('sli', "Shipper's letter of instruction"), ('poa', 'Power of attorney'), ('coo', 'Certificate of origin'), ('msds', 'MSDS / DG certificate'), ('title', 'Original vehicle title(s)'), ('lc', 'L/C or bank documents'), ('obl', 'Original B/L surrendered / released'), ('pod', 'Proof of delivery (POD)')],
    extra=f'''<section class="card"><h2><span class="num">1</span>Courier &amp; release</h2><div class="g g4">{f('Courier / method', 'receipt.courier', opts=['', 'Email (scan)', 'DHL', 'FedEx', 'UPS', 'Hand delivery', 'Portal upload'])}{f('Tracking no.', 'receipt.tracking')}{f('Received by', 'receipt.by')}{f('Docs complete date', 'receipt.complete', typ='date')}</div></section>''')

invoice = f'''
<section class="view" data-view="invoice" hidden>
<div class="vh"><div><h1>Invoicing</h1><p>Bill the client from the accepted quotation and post to QuickBooks.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="inv-pull">Pull lines from quotation</button><button class="btn" data-act="inv-print">Print invoice</button><button class="btn btn-qb" data-act="qb-invoice">Post invoice to QuickBooks</button></div></div>
<section class="card"><h2><span class="num">1</span>Invoice header</h2><div class="g g4">
<label class="f"><span>Invoice no.</span><input readonly data-ro="ino"><small class="hint">MGL Ref + I + sequence</small></label>
{f('Invoice date', 'invoice.date', typ='date')}
{f('Due date', 'invoice.due', typ='date', hint='From client payment terms')}
{f('Status', 'invoice.status', opts=['', 'Draft', 'Posted to QB', 'Sent', 'Part paid', 'Paid', 'Void'])}
{f('Client PO / reference', 'invoice.po')}
{f('QuickBooks invoice ID', 'invoice.qb_id', hint='Filled after posting')}
{f('Amount received', 'invoice.paid', typ='number', extra=' min="0" step="any"')}
{f('Payment date', 'invoice.paid_date', typ='date')}
</div></section>
<section class="card"><h2><span class="num">2</span>Invoice lines <span class="r"><button class="btn btn-s" data-act="inv-add">＋ Add line</button></span></h2>
<div class="tw"><table class="lt" id="inv" style="min-width:700px"><thead><tr><th style="width:150px">Code</th><th>Description</th><th class="n" style="width:90px">Qty</th><th class="n" style="width:120px">Unit price</th><th class="n" style="width:130px">Amount</th><th style="width:36px"></th></tr></thead><tbody></tbody></table></div>
{f('Invoice memo', 'invoice.memo', rows=2, ph='Shown on the invoice')}
</section></section>'''

reports = '''
<section class="view" data-view="reports" hidden>
<div class="vh"><div><h1>Quotation Register</h1><p>All quotations by MGL Ref — filter, sort, export. Click a ref to open it.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="exp-csv">Export CSV (Excel)</button><button class="btn" data-act="exp-json">Backup (.json)</button><label class="btn">Restore backup<input type="file" accept=".json" id="imp" hidden></label></div></div>
<div class="kpis" id="kpis"></div>
<section class="card"><div class="tbar"><input class="tin" id="rq" placeholder="Search ref, client, port, carrier, sales…" style="max-width:300px"><select class="tin" id="rmode" style="max-width:150px"><option value="">All modes</option><option>FCL</option><option>LCL</option><option>OOG</option><option value="BB">Breakbulk</option><option value="RORO">RoRo</option><option value="AIR">Air</option></select><select class="tin" id="rstage" style="max-width:190px"><option value="">All statuses</option><option value="open">Open (draft / sent / hold)</option><option value="expiring">Expiring in 3 days</option><option>Draft</option><option>Sent</option><option>Accepted</option><option>Rejected</option><option>Expired</option><option>On hold</option></select><input class="tin" type="date" id="rfrom" style="max-width:150px" aria-label="From date"><input class="tin" type="date" id="rto" style="max-width:150px" aria-label="To date"><span class="sp"></span><span class="hint" id="rcount"></span></div>
<div class="tw" style="max-height:600px;overflow:auto"><table class="rp"><thead><tr><th data-k="ref">MGL Ref</th><th data-k="rev">Rev</th><th data-k="date">Quoted</th><th data-k="valid">Valid</th><th data-k="client">Client</th><th data-k="mode">Mode</th><th data-k="lane">Lane</th><th data-k="eq">Equipment / cargo</th><th data-k="carrier">Carrier</th><th data-k="qstatus">Status</th><th data-k="sell" class="n">Sell</th><th data-k="buy" class="n">Buy</th><th data-k="profit" class="n">Profit</th><th data-k="margin" class="n">Margin</th><th data-k="sales">Sales</th><th data-k="qb">QB est.</th></tr></thead><tbody id="rbody"></tbody></table></div></section>
</section>'''

settings = f'''
<section class="view" data-view="settings" hidden>
<div class="vh"><div><h1>Settings &amp; integrations</h1><p>Data storage, numbering, company details, exchange rates, QuickBooks Online and AI assistant.</p></div></div>
<section class="card"><h2><span class="num">0</span>Data storage — PostgreSQL</h2>
<p class="note"><b>Browser only</b> keeps quotations in this browser (good for trying it out). <b>PostgreSQL server</b> saves every quotation to your company database through the MGL Quotation API: shared by all users, MGL Refs issued by the database, revisions and audit log kept. If the server is briefly unreachable, changes wait in this browser and sync automatically.</p>
<div class="g g4">{s('Storage', 'storage.mode', opts=[('local', 'Browser only'), ('api', 'PostgreSQL server')])}{s('API base URL', 'storage.url', cls='s2', ph='https://quotes.miamigloballine.com')}{s('API key', 'storage.key', typ='password', ph='X-API-Key from the server .env')}{s('Your name (audit trail)', 'storage.user', ph='e.g. Sayed Haider')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><button class="btn" data-act="st-test">Test connection</button><button class="btn" data-act="st-sync">Reload from server</button><button class="btn" data-act="st-upload">Upload this browser's quotations</button><button class="btn" data-act="st-pushset">Save these settings for everyone</button><button class="btn" data-act="st-pullset">Load company settings</button></div></section>
<section class="card"><h2><span class="num">1</span>MGL Ref numbering</h2>
<p class="note">One MGL Ref per job for every mode (FCL, LCL, OOG, Breakbulk, RoRo, Air). Child numbers hang off it: <b>-Q1</b> quotation revisions, <b>-I1</b> invoices. Numbers are never reused, so gaps stay auditable and all modules report on the same key.</p>
<div class="g g4">{s('Prefix', 'prefix', ph='MGL')}{s('Next sequence no.', 'nextSeq', typ='number', extra=' min="1"')}{s('Digits', 'digits', opts=['4', '5', '6'])}<label class="chk"><input type="checkbox" data-s="resetYearly"><span>Restart at 1 each January</span></label></div>
<div class="hint">Next ref will be: <b id="refpreview" style="font-family:var(--mono)"></b></div><p class="hint" id="st-note" hidden>PostgreSQL mode: prefix, digits and yearly restart are sent to the database, which issues the number atomically (no duplicates between users). "Next sequence no." is ignored.</p></section>
<section class="card"><h2><span class="num">2</span>Company (quotation letterhead)</h2><div class="g g3">
{s('Company name', 'company.name')}{s('Phone', 'company.phone')}{s('Email', 'company.email')}{s('Address', 'company.addr', cls='s2')}{s('Website', 'company.web')}{s('Licence line', 'company.lic', cls='full', ph='e.g. FMC OTI licence no. … / IATA CASS no. …')}{s('Payment / bank instructions (shown on invoices)', 'company.bank', cls='full', rows=2)}</div></section>
<section class="card"><h2><span class="num">3</span>Quotation defaults</h2><div class="g g4">
{s('Target margin %', 'marginTarget', typ='number')}{s('Validity FCL (days)', 'validity.FCL', typ='number')}{s('Validity LCL (days)', 'validity.LCL', typ='number')}{s('Validity OOG (days)', 'validity.OOG', typ='number')}{s('Validity Breakbulk (days)', 'validity.BB', typ='number')}{s('Validity RoRo (days)', 'validity.RORO', typ='number')}{s('Validity Air (days)', 'validity.AIR', typ='number')}{s('Validity Trucking (days)', 'validity.TRUCK', typ='number')}{s('Default currency', 'base', opts=CUR)}{s('PDF paper size', 'paper', opts=[('letter', 'US Letter'), ('a4', 'A4')])}{s('Always CC on quotation emails', 'emailCc', cls='s3', ph='e.g. sales@miamigloballines.com, ops@…')}</div>
<div class="subhead">Rates of exchange — value of 1 unit in USD (update before quoting)</div><div class="g g4" id="fx"></div></section>
<section class="card"><h2><span class="num">4</span>QuickBooks Online (API)</h2>
<p class="note">Quotations post to QuickBooks as <b>Estimates</b> (DocNumber = quotation no., MGL Ref in the private note). The QuickBooks keys live on the server (<code>QBO_*</code> in the API's .env), never in this page. With PostgreSQL storage on, leave the endpoint blank — the API's <code>/api/qbo</code> route is used. Without any endpoint, "Push to QB" shows the exact Estimate JSON to copy.</p>
<div class="g g4">{s('Environment', 'qb.env', opts=['sandbox', 'production'])}{s('Company (Realm) ID', 'qb.realm', ph='e.g. 9130 3570 …')}{s('Custom endpoint (optional)', 'qb.endpoint', cls='s2', ph='Blank = PostgreSQL API /api/qbo')}{s('Auth header for custom endpoint', 'qb.key', cls='s2', ph='Bearer … (optional)')}{s('Default QB item for unmapped charges', 'qb.defItem', ph='e.g. Freight Services')}</div>
<div class="subhead">Charge code → QuickBooks item mapping</div><div class="g g4" id="qbmap"></div>
<div style="margin-top:12px"><button class="btn" data-act="qb-test">Test connection</button></div></section>
<section class="card"><h2><span class="num">5</span>AI assistant</h2>
<p class="note">The built-in assistant works offline (reads inquiries, loads charge templates, learns rates from past quotes, checks margin and terms). For free-form questions and AI-written emails, set <code>ANTHROPIC_API_KEY</code> on the API server — with PostgreSQL storage on, the page uses <code>/api/ai</code> automatically. The AI key never reaches the browser.</p>
<div class="g g3">{s('Custom AI endpoint (optional)', 'ai.endpoint', cls='s2', ph='Blank = PostgreSQL API /api/ai')}{s('Auth header (optional)', 'ai.key', ph='Bearer …')}</div>
<div style="margin-top:12px"><button class="btn" data-act="ai-test">Test AI endpoint</button></div></section>
</section>'''

nav = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}</a>' for k, t in [('quote', 'Freight Quotation'), ('reports', 'Quotation Register')])
nav2 = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}</a>' for k, t in [('settings', 'Settings & API')])

aside = '''
<aside class="aside">
<div class="sum"><div class="sum-h"><small id="s-mode">Job file</small><div class="route"><span id="s-from">Origin</span><em>→</em><span id="s-to">Destination</span></div><div class="meta" id="s-meta"></div></div>
<div class="sum-b"><div id="s-rows"></div>
<div class="mbar" title="Margin vs target"><b id="s-mbar"></b><i id="s-mtgt"></i></div><div class="hint" id="s-mtxt"></div>
<div class="acts"><button class="btn btn-p wide btn-mail" data-act="email">✉&nbsp; Email quotation (PDF)</button><button class="btn" data-act="preview">Preview</button><button class="btn" data-act="pdf">⬇ Download PDF</button><button class="btn btn-qb" data-act="qb-estimate">Push to QB</button><button class="btn" data-act="accept">Mark accepted</button><button class="btn wide" data-act="to-booking" title="Pre-fills the Booking module with this MGL Ref">Hand off to Booking module →</button></div></div></div>
<div class="ai"><h3><span class="spark">✦</span> AI Assistant <span class="pill" id="ai-pill">Built-in</span></h3><p class="d">Helps you quote faster and safer. Results are suggestions — you stay in control.</p>
<div class="ai-acts"><button class="btn" data-act="ai-inquiry">📥 Read client inquiry</button><button class="btn" data-act="ai-charges">💲 Suggest charges</button><button class="btn" data-act="ai-check">🩺 Check this quote</button><button class="btn" data-act="ai-email">✉️ Draft cover email</button></div>
<form class="ai-ask" id="ai-ask"><input placeholder="Ask about this quote…" id="ai-q"><button class="btn btn-s" type="submit">Ask</button></form>
<div class="ai-out" id="ai-out"></div></div>
</aside>'''

body = f'''
<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="quote" aria-label="Miami Global Lines — Freight Quotation"><img class="brandlogo" src="data:image/png;base64,{LOGO_B64}" alt="MGL — Miami Global Lines"><span class="modtag">Freight<br>Quotation</span></a>
<div class="refchip"><div><small>MGL Ref</small><strong id="refv">—</strong></div><button data-act="copyref" title="Copy MGL Ref">Copy</button></div>
<div class="search"><input id="openref" list="reflist" placeholder="Open quotation — MGL Ref, client or port…" aria-label="Open quotation"></div>
<span class="sp"></span><span class="saved" id="saved"></span><button class="btn btn-p" data-act="new">＋ New quotation</button></header>
<nav class="stages" id="stages"></nav></div>
<div class="layout">
<nav class="nav"><div class="grp">Quotation module</div>{nav}<div class="grp">Admin</div>{nav2}</nav>
<main class="main">{quote}{reports}{settings}</main>
{aside}
</div>
<datalist id="reflist"></datalist><datalist id="clientlist"></datalist><datalist id="carrierlist"></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div>
<div id="toast"></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Freight Quotation — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON_B64}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{CSS}</style></head><body>{body}
<script>/*! jsPDF 2.5.2 (MIT) + jsPDF-AutoTable 3.8.4 (MIT) */
{VENDOR}</script>
<script>{LOCPICK}</script>
<script>{JS}</script></body></html>'''
os.makedirs('out', exist_ok=True)
open('out/MGL-Freight-Quotation.html', 'w').write(html)
print('ok', len(html))
