import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
import os
SHELL = open(ROOT + 'shared/quote.css').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
V = ROOT + 'node_modules/'
JSPDF = open(V + 'jspdf/dist/jspdf.umd.min.js').read().replace('//# sourceMappingURL=jspdf.umd.min.js.map', '')   # no .map file is shipped
AUTOT = open(V + 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js').read()
FFLATE = open(V + 'fflate/umd/index.js').read()
JS = f"window.MGL_LOGO='data:image/png;base64,{LOGO}';\n" + open(ROOT + 'shared/xlsx.js').read() + '\n' + open('charts.js').read() + '\n' + open('app.js').read().replace("'PNG', 28, 11, 104, 32", "'PNG', 34, 11, 93, 32")

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'exec': ico('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
     'mydash': ico('<path d="M12 17v5M5 9l7-7 7 7M9 22V12h6v10"/>'),
     'sales': ico('<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>'),
     'ops': ico('<path d="M2 20h20M4 16l2-8h12l2 8M9 8V4h6v4"/>'),
     'docs': ico('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
     'crm': ico('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-5-6.7"/>'),
     'jobs': ico('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
     'library': ico('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M8 7h8M8 11h6"/>'),
     'builder': ico('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
     'targets': ico('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
     'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}

def S(label, path, typ='text', ph='', cls='', opts=None, hint=''):
    ctl = (f'<select data-s="{path}">' + ''.join(f'<option value="{v}">{t}</option>' for v, t in opts) + '</select>') if opts else f'<input type="{typ}" data-s="{path}" placeholder="{ph}">'
    return f'<label class="f {cls}"><span>{label}</span>{ctl}{f"<small class=hint>{hint}</small>" if hint else ""}</label>'

def vh(title, sub, right=''): return f'<div class="vh"><div><h1>{title}</h1><p>{sub}</p></div><div style="display:flex;gap:8px;flex-wrap:wrap">{right}</div></div>'

views = f'''
<section class="view" data-view="exec">{vh('Executive dashboard', 'Revenue and gross profit as invoiced · won quotations as the sales pipeline · every module linked by MGL Ref.', '<button class="btn" data-act="pack-xlsx">⬇ Excel pack</button><button class="btn" data-act="pack-email">✉ Email pack</button><button class="btn btn-p" data-act="pack-pdf">📄 Management pack (PDF)</button>')}
<div class="kpis big" id="x-kpis"></div><div id="x-trend"></div><div class="g2c" id="x-margin"></div>
<div class="g2c"><div id="x-funnel"></div><div id="x-mix"></div></div><div class="g2c" id="x-top"></div>
<div class="g2c"><section class="card ai-rep"><h2><span class="num spark">✦</span>AI insights <span class="r"><span class="pill aimode">Built-in</span></span></h2><div class="ai-out" id="x-ins" style="margin:0"></div><div class="ai-row" style="margin-top:12px"><button class="btn btn-d" data-act="ai-comment">✦ Write management commentary</button></div><div class="ai-out" id="x-ai"></div><div id="pack-ai" hidden></div></section>
<section class="card"><h2><span class="num">!</span>Action alerts <span class="r hint">Click to open the job</span></h2><div class="ai-out" id="x-alerts" style="margin:0"></div></section></div></section>
<section class="view" data-view="mydash" hidden>{vh('My dashboard', 'Your pinned reports and KPIs — pin any report from the Report library or Report builder.', '<button class="btn" data-nav="library">📚 Report library</button><button class="btn btn-p" data-act="new-report">＋ Build a report</button>')}<div class="mygrid" id="my-body"></div></section>
<section class="view" data-view="sales" hidden>{vh('Sales pipeline', 'Quotations, win rate, quoted margin and the follow-up list. Revenue counts once invoiced.')}<div class="kpis" id="s-kpis"></div><div id="s-status"></div><div id="s-reps"></div><div class="g2c"><div id="s-hist"></div><div id="s-lost"></div></div><div id="s-open"></div></section>
<section class="view" data-view="ops" hidden>{vh('Operations — bookings &amp; carriers', 'Booking requests, carrier confirmations, reply times and sailings.')}<div class="kpis" id="o-kpis"></div><div id="o-month"></div><div id="o-score"></div><div class="g2c" id="o-reply"></div><div id="o-etd"></div></section>
<section class="view" data-view="docs" hidden>{vh('Documentation — dock receipts', 'Warehouse to terminal: cut-off compliance, dwell time and throughput.')}<div class="kpis" id="d-kpis"></div><div class="g2c"><div id="d-status"></div><div id="d-term"></div></div><div id="d-month"></div><div id="d-open"></div></section>
<section class="view" data-view="crm" hidden>{vh('Customers &amp; vendors', 'CRM health: concentration, dormant accounts, vendor compliance and team activity.')}<div class="kpis" id="c-kpis"></div><div class="g2c"><div id="c-conc"></div><div id="c-types"></div></div><div class="g2c"><div id="c-dorm"></div><div id="c-comp"></div></div><div id="c-act"></div></section>
<section class="view" data-view="jobs" hidden>{vh('Job tracker — MGL Ref 360', 'Every job from Quotation → Booking → Dock receipt → ITN → Departed → B/L released → Invoiced → Paid. Click a row for the full story.', '<input class="tin" id="j-q" placeholder="Search MGL Ref, customer, lane, carrier…" style="width:300px">')}
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 260px);overflow:auto;border:0"><table class="rp dir"><thead><tr><th>MGL Ref</th><th>Date</th><th>Customer</th><th>Mode</th><th>Lane</th><th title="Quotation · Booking · Dock receipt · ITN · Departed · B/L released · Invoiced · Paid">Progress</th><th class="n">Quoted</th><th class="n">Invoiced</th><th class="n">Margin</th><th>Billing</th><th>Stage</th></tr></thead><tbody id="j-body"></tbody></table></div></section><p class="hint" id="j-count"></p></section>
<section class="view" data-view="library" hidden>{vh('Report library', 'Prebuilt management reports plus everything your team has saved. Every report exports to PDF, Excel and CSV.', '<input class="tin" id="lib-q" placeholder="Find a report…" style="width:240px"><button class="btn btn-p" data-act="new-report">＋ Build a report</button>')}<div id="lib-body"></div></section>
<section class="view" data-view="report" hidden><div class="vh"><div><a class="hint" data-nav="library" href="#">← Report library</a><h1 id="rp-title" style="margin-top:4px">Report</h1><p id="rp-desc"></p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ex pdf" data-act="rp-exp" data-fmt="pdf">📄 PDF</button><button class="btn btn-ex xls" data-act="rp-exp" data-fmt="xlsx">📊 Excel</button><button class="btn" data-act="rp-exp" data-fmt="csv">CSV</button><button class="btn" data-act="rp-email">✉ Email</button><button class="btn" data-act="rp-pin" id="rp-pin">📌 Pin</button><button class="btn" data-act="rp-ai">✦ Explain</button><button class="btn" data-act="rp-edit" id="rp-edit">✎ Edit</button><button class="btn btn-g" data-act="rp-del" id="rp-del" style="color:var(--danger)">Delete</button></div></div><div class="ai-out" id="rp-ai"></div><div id="rp-chart"></div><div id="rp-table"></div></section>
<section class="view" data-view="builder" hidden>{vh('Report builder', 'Pick the data, how to group it and what to measure — or just describe the report in plain English.', '<button class="btn btn-p" data-act="b-save">💾 Save report</button>')}
<section class="card ai-rep"><h2><span class="num spark">✦</span>Describe the report <span class="r"><span class="pill aimode">Built-in</span></span></h2><form id="b-nlform" class="ai-ask" style="margin:0"><input id="b-nl" placeholder="e.g. top 10 customers by profit this year · TEU by carrier last quarter · dwell time by terminal · win loss by month"><button class="btn btn-d" type="submit">✦ Build it</button></form></section>
<section class="card"><h2><span class="num">⚙</span>Report settings</h2><div id="b-form"></div></section><div id="b-prev"></div></section>
<section class="view" data-view="targets" hidden>{vh('Targets &amp; budgets', 'Monthly targets drive the progress bars on the dashboards and the AI commentary.', '<button class="btn" data-act="t-copy">Copy January to empty months</button><button class="btn btn-p" data-act="t-save">💾 Save targets</button>')}
<section class="card"><h2><button class="btn btn-s" data-act="t-prev">‹</button><span id="t-year" style="margin:0 8px"></span><button class="btn btn-s" data-act="t-next">›</button><span class="r hint">USD · leave blank for no target</span></h2><div class="tw" id="t-body"></div></section></section>
<section class="view" data-view="settings" hidden>{vh('Settings', 'Report details shown on exports.', '<button class="btn btn-p" data-act="st-save">💾 Save &amp; reload</button>')}
<section class="card"><h2><span class="num">1</span>Report details</h2><p class="note">Reports read live data from every module on the MGL server, for the jobs you are allowed to see.</p>
<div class="g g4">{S('Your name', 'me')}{S('Company name (reports)', 'company')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="refresh">⟳ Reload data</button></div><p class="hint" id="st-info" style="margin-top:10px"></p></section>
<section class="card"><h2><span class="num">2</span>Business rules</h2><div class="g g4">{S('Financial year starts (month 1–12)', 'fiscalStart', typ='number')}{S('Margin alert below (%)', 'alertMargin', typ='number')}{S('Customer concentration alert (%)', 'concentration', typ='number')}{S('Dormant customer after (days)', 'dormantDays', typ='number')}{S('Default report recipients', 'emailTo', cls='span2', ph='owner@…, finance@…')}</div>
<p class="hint">Revenue and gross profit = invoices issued (Invoicing module), by invoice date, net of tax, credit notes deducted, in USD. Drafts and void invoices do not count. Won quotations (accepted, by quote date) are shown separately as the sales pipeline. Targets for revenue and gross profit are compared with invoiced figures.</p></section>
<section class="card"><h2><span class="num">🔌</span>Connections</h2><p class="note" style="margin:0">Email, QuickBooks, the AI assistant and carrier APIs are set up once for the whole company in <b>API &amp; Integrations</b> (Management — API administrators). Nothing to set here.</p></section></section>'''

nav_items = [('exec', 'Executive dashboard', '<span class="cnt od" id="cnt-alerts" hidden>0</span>'), ('mydash', 'My dashboard', ''), ('sales', 'Sales pipeline', ''), ('ops', 'Bookings &amp; carriers', ''), ('docs', 'Dock receipts', ''), ('crm', 'Customers &amp; vendors', ''), ('jobs', 'Job tracker (360)', '')]
nav = '<div class="grp">Dashboards</div>' + ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}{c}</a>' for k, t, c in nav_items) + '<div class="grp">Reports</div>' + ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}</a>' for k, t in [('library', 'Report library'), ('builder', 'Report builder'), ('targets', 'Targets &amp; budgets')]) + f'<div class="grp">Admin</div><a href="#" data-nav="settings">{I["settings"]}Settings</a>'

aside = '''<aside class="aside"><div class="ai"><h3><span class="spark">✦</span> AI Analyst <span class="pill aimode">Built-in</span></h3><p class="d">Ask about the numbers — or ask for a chart.</p>
<form class="ai-ask" id="ai-ask"><input id="ai-q" placeholder="e.g. top 10 customers by profit"><button class="btn btn-s" type="submit">Ask</button></form>
<div class="sugg"><button data-suggest="revenue this period">Revenue this period</button><button data-suggest="receivables">Receivables</button><button data-suggest="ITN on time by team">ITN on time by team</button><button data-suggest="top 10 customers by profit">Top customers by profit</button><button data-suggest="profit by lane">Profit by lane</button><button data-suggest="TEU by carrier">TEU by carrier</button><button data-suggest="carrier reply time by carrier">Carrier reply time</button><button data-suggest="dwell time by terminal">Dwell by terminal</button><button data-suggest="win loss by month">Win / loss by month</button><button data-suggest="any urgent cut-offs?">Urgent cut-offs</button></div><div class="ai-out" id="ai-out"></div></div>
<div class="card qa"><h2 style="font-size:14px;margin-bottom:10px">Management pack</h2><p class="hint" style="margin:0 0 10px">KPIs, AI commentary, 14 charts and tables (invoiced revenue vs target, receivables, ITN), alerts and compliance — one PDF for the owners.</p><button class="btn btn-p" data-act="pack-pdf" style="width:100%">📄 Download PDF pack</button><button class="btn" data-act="pack-xlsx" style="width:100%;margin-top:6px">📊 Excel pack</button><button class="btn" data-act="pack-email" style="width:100%;margin-top:6px">✉ Email to management</button></div></aside>'''

filters = '''<div class="filters"><div class="fbar"><label><span>Period</span><select id="f-period"></select></label><span id="f-custom" hidden><input type="date" id="f-from"> – <input type="date" id="f-to"></span><label><span>Mode</span><select id="f-mode"></select></label><label><span>Direction</span><select id="f-dir"><option value="">All</option><option>Export</option><option>Import</option><option value="Domestic">Domestic (trucking)</option></select></label><label id="f-team-l" hidden><span>Team</span><select id="f-team"></select></label><label id="f-emp-l" hidden><span>Employee</span><select id="f-emp"></select></label><label><span>Sales</span><select id="f-sales"></select></label><label><span>Customer</span><input id="f-client" list="dl-clients" placeholder="All customers"></label><span class="sp"></span><span id="f-scope"></span><span class="hint" id="f-label"></span><button class="btn btn-s" data-act="refresh" title="Reload from the database">⟳</button></div></div>'''

EXTRA = '''
.nav,.aside{top:84px}.aside{overflow-x:hidden;max-height:calc(100vh - 100px)}.card{scroll-margin-top:96px}.layout{max-width:1640px}
.nav a.ext{font-size:12.5px;padding:6px 12px}.pill.scope{background:#0F1E3D;color:#fff;margin:0}.nav .cnt.od{background:#FEE4E2;color:var(--danger)}
.filters{position:sticky;top:61px;z-index:30;background:var(--bg,#F3F5F9);padding:10px 0 2px;margin:-4px 0 0}.fbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid var(--border);border-radius:10px;padding:8px 12px}
.fbar label{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);font-weight:600}.fbar select,.fbar input{border:1px solid var(--border);border-radius:6px;padding:6px 8px;background:var(--field);font:inherit;font-size:13px;color:var(--text);max-width:180px}.fbar .sp{flex:1}
.kpis{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.kpis.big{grid-template-columns:repeat(5,minmax(0,1fr))}@media(max-width:1200px){.kpis.big{grid-template-columns:repeat(3,minmax(0,1fr))}}
.kpi{position:relative;display:flex;flex-direction:column;gap:3px}.kpi strong{font-size:22px}.kpi .dl{font-size:11.5px;font-weight:700}.kpi .dl.up{color:#067647}.kpi .dl.down{color:#B42318}.kpi .dl em{font-style:normal;font-weight:400;color:var(--muted)}.kpi .sp{opacity:.9;margin-top:2px}.kpi .sp svg{display:block;width:100%;height:24px}
.tg{margin-top:4px}.tgb{height:6px;background:#EEF1F5;border-radius:4px;overflow:hidden}.tgb b{display:block;height:100%;background:#F79009;border-radius:4px}.tgb b.ok{background:#12B76A}.tg small{font-size:10.5px;color:var(--muted)}
.g2c{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}@media(max-width:1100px){.g2c{grid-template-columns:1fr}}.g2c:empty{display:none}
#x-margin,#x-top{display:grid}.main>div:empty{display:none}
.ch{position:relative}.ch svg{display:block;overflow:visible}.ch-leg{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:#344054;margin:-6px 0 6px}.ch-leg i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.ch-donut{display:flex;gap:18px;align-items:center;flex-wrap:wrap}.ch-dleg{flex:1;min-width:200px;display:flex;flex-direction:column;gap:6px;font-size:12.5px}.ch-dleg div{display:grid;grid-template-columns:12px 1fr auto 40px;gap:8px;align-items:center}.ch-dleg i{width:12px;height:12px;border-radius:3px}.ch-dleg b{font-family:var(--mono);font-size:12px}.ch-dleg em{font-style:normal;color:var(--muted);text-align:right}
.ch-tip{position:fixed;z-index:200;background:#101828;color:#fff;border-radius:8px;padding:8px 10px;font-size:12px;pointer-events:none;display:none;box-shadow:0 8px 24px rgba(0,0,0,.25);min-width:150px}.ch-tip b{display:block;margin-bottom:4px}.ch-tip div{display:grid;grid-template-columns:10px 1fr auto;gap:6px;align-items:center}.ch-tip i{width:10px;height:10px;border-radius:2px}.ch-tip em{font-style:normal;font-family:var(--mono);font-weight:600}
.hit{cursor:pointer}.hit:hover+path,.ch path.hit:hover{opacity:.85}
.card h2 .r .btn.on{background:var(--accent-soft)}.tblv{margin-top:12px}
.ins{margin:0;padding-left:18px}.iss span b{display:inline;width:auto;height:auto;border-radius:0;background:none!important;color:inherit;font-size:inherit;place-items:initial}.ai-rep{background:linear-gradient(160deg,#F5F3FF,#fff 50%);border-color:#DDD6FE}.ai-row{display:flex;gap:8px;flex-wrap:wrap}.card h2 .spark{background:#EDE9FE;color:#7C3AED}.pill.ai{background:#EDE9FE;color:#6D28D9}
.iss[data-job]{cursor:pointer}.iss[data-job]:hover{border-color:var(--accent)}.iss.ok b{background:var(--ok)}
.aibox{background:#fff;border:1px solid #DDD6FE;border-radius:8px;padding:9px 11px;font-size:12.5px}.aibox pre{white-space:pre-wrap;font-family:inherit;margin:4px 0 0}
.sugg{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}.sugg button{border:1px solid #DDD6FE;background:#fff;color:#5B21B6;border-radius:14px;padding:4px 9px;font-size:11.5px;cursor:pointer}.sugg button:hover{background:#F5F3FF}
.rp td.n,.rp th.n{text-align:right}.rp td.neg,.rp .neg{color:var(--danger);font-weight:700}.rp .warnc,.warnc{color:#B54708;font-weight:700}.rp tfoot td{font-weight:700;background:#F7F9FC;border-top:2px solid var(--border)}.rp tr[data-job]{cursor:pointer}.rp tr[data-job]:hover td{background:#F7F9FC}.rp.dir{min-width:1100px}.rp.sm td,.rp.sm th{padding:5px 6px;font-size:12px}
.rt{max-height:620px;overflow:auto;border:0}.mono{font-family:var(--mono)}
.bar-in{display:inline-block;width:70px;height:7px;background:#EEF1F5;border-radius:4px;vertical-align:middle;margin-right:6px;overflow:hidden}.bar-in i{display:block;height:100%;background:#257de0}
.stage{font-size:11px;font-weight:700;border-radius:10px;padding:2px 8px;background:#EEF1F5;color:#344054;white-space:nowrap}.s-BOOKING{background:#E0F2FE;color:#075985}.s-DOC_RECEIPT{background:#ECFDF3;color:#05603A}.s-QUOTATION{background:#F5F3FF;color:#5B21B6}.s-INVOICING{background:#FEF0C7;color:#93370D}.s-CLOSED{background:#DCFAE6;color:#067647}.s-DOCUMENTATION{background:#E0EAFF;color:#3538CD}
.chain{display:flex;gap:3px}.chain-l{display:block;margin-top:3px;white-space:nowrap;font-size:11px}.chain i{width:9px;height:9px;border-radius:50%;border:1.5px solid #98A2B3;display:block;box-sizing:border-box}.chain i.on{background:var(--accent);border-color:var(--accent)}td.nowrap{white-space:nowrap}
.tl em.gap{font-style:normal;font-weight:600;font-size:11px;color:var(--muted);margin-left:4px}@media(max-width:760px){.tline.tline{flex-direction:column;gap:8px}.tline .tl{flex-direction:row;gap:10px;min-width:0}.tline .tl:not(:last-child)::after{display:none}.tline .tl i{flex:none;margin-top:2px}.tline .tl small{display:block}}.s-CANCELLED{background:#FEE4E2;color:#B42318}
.libgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}.libc{text-align:left;border:1px solid var(--border);background:var(--field);border-radius:10px;padding:12px 14px;cursor:pointer;display:flex;flex-direction:column;gap:4px}.libc:hover{border-color:var(--accent);background:var(--accent-soft)}.libc b{font-size:13.5px}.libc span{font-size:12px;color:#475467}.libc em{font-style:normal;font-size:11px;color:var(--muted)}
.bsub{border-top:1px dashed var(--border);padding-top:10px;margin-top:10px;display:flex;flex-direction:column;gap:6px}.brow{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.brow select,.brow input{border:1px solid var(--border);border-radius:6px;padding:6px 8px;background:var(--field);font:inherit;font-size:13px;min-width:150px}.span2{grid-column:span 2}
.bigkpi{display:flex;flex-direction:column;align-items:center;padding:28px}.bigkpi strong{font-size:44px;font-family:var(--mono);color:var(--navy)}.bigkpi span{color:var(--muted)}
.mygrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}.mygrid>div{min-width:0}.mywide{grid-column:1/-1;position:relative}.mywide .unpin{position:absolute;right:-6px;top:-10px}@media(max-width:1100px){.mygrid{grid-template-columns:1fr}}
.tgt{min-width:1100px}.tgt input{min-height:30px;padding:4px 6px;text-align:right;min-width:72px}.tgt tr.actual td{color:var(--muted);background:#F7F9FC}
.tline{display:flex;gap:0;overflow-x:auto}.tl{flex:1;min-width:120px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;position:relative;padding-top:4px}.tl i{width:14px;height:14px;border-radius:50%;background:#D0D5DD;border:3px solid #fff;box-shadow:0 0 0 1px #D0D5DD;z-index:1}.tl:not(:last-child)::after{content:"";position:absolute;left:14px;right:0;top:11px;height:2px;background:#E4E7EC}.tl.on i{background:#12B76A;box-shadow:0 0 0 1px #12B76A}.tl b{font-size:13px}.tl b{display:block}.tl small{display:block;font-size:11.5px;color:var(--muted);padding-right:8px}.dlg .rp{min-width:0}.dlg .tw{overflow-x:auto}
.dlg.wide{width:min(1100px,100%)}h4{margin:0 0 6px;font-size:13px}
.empty{text-align:center;color:var(--muted);padding:26px}
.demo{background:#F5F3FF;border:1px solid #DDD6FE;color:#5B21B6;border-radius:10px;padding:8px 14px;font-size:13px;display:flex;gap:10px;align-items:center}.demo .btn{margin-left:auto}
.brandlogo{height:40px;width:auto;display:block}.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}@media(max-width:900px){.logo .modtag{display:none}.brandlogo{height:32px}}
@media(max-width:600px){header.top .btn{display:none}.kpis.big{grid-template-columns:repeat(2,minmax(0,1fr))}}
#toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-20px)}#toast.show{transform:translate(-50%,0)}
.btn-ex.pdf{border-color:#FDA29B;color:#B42318}.btn-ex.xls{border-color:#75E0A7;color:#067647}
@media print{.sticky,.nav,.aside,.filters,.vh .btn,.card h2 .r{display:none!important}.layout{display:block;padding:0}.card{break-inside:avoid}}
'''

body = f'''<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="exec" aria-label="Miami Global Lines — Management Reports"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Dashboard &amp;<br>Management Reports</span></a>
<span class="sp"></span><span class="saved" id="conn"></span><button class="btn" data-act="print">🖨 Print</button><button class="btn btn-p" data-act="pack-pdf">📄 Management pack</button></header></div>
<div class="layout"><nav class="nav">{nav}</nav>
<main class="main"><div class="demo" id="demo-banner" hidden>✦ You are looking at <b>demo data</b> — 18 months of sample jobs so every report can be tried.<button class="btn btn-s" data-act="live">Use live data</button></div>{filters}{views}</main>{aside}</div>
<datalist id="dl-clients"></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dashboard &amp; Management Reports — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}
{EXTRA}</style></head><body>{body}
<script>/*! jsPDF 2.5.2 (MIT) */
{JSPDF}</script>
<script>/*! jsPDF-AutoTable (MIT) */
{AUTOT}</script>
<script>/*! fflate 0.8.3 (MIT) */
{FFLATE}</script>
<script>{JS}</script></body></html>'''
os.makedirs('out', exist_ok=True)
open('out/MGL-Dashboard.html', 'w').write(html)
print('ok', len(html))
