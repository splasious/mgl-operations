import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
import os, base64
SHELL = open(ROOT + 'shared/quote.css').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
V = ROOT + 'node_modules/'
JSPDF = open(V + 'jspdf/dist/jspdf.umd.min.js').read().replace('//# sourceMappingURL=jspdf.umd.min.js.map', '')   # no .map file is shipped
AUTOT = open(V + 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js').read()
FFLATE = open(V + 'fflate/umd/index.js').read()
CR = base64.b64encode(open('fonts/Carlito-Regular.sub.ttf', 'rb').read()).decode()
CB = base64.b64encode(open('fonts/Carlito-Bold.sub.ttf', 'rb').read()).decode()
JS = f"window.MGL_LOGO='data:image/png;base64,{LOGO}';window.CARLITO_R='{CR}';window.CARLITO_B='{CB}';\n" + open('render.js').read() + '\n' + open('app.js').read()

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'dash': ico('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
     'list': ico('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
     'blank': ico('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
     'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}
def S(label, path, typ='text', ph='', cls='', opts=None, hint=''):
    if typ == 'checkbox': return f'<label class="chk {cls}"><input type="checkbox" data-s="{path}"><span>{label}</span></label>'
    ctl = (f'<select data-s="{path}">' + ''.join(f'<option value="{v}">{t}</option>' for v, t in opts) + '</select>') if opts else (f'<textarea data-s="{path}" rows="4" placeholder="{ph}"></textarea>' if typ == 'ta' else f'<input type="{typ}" data-s="{path}" placeholder="{ph}">')
    return f'<label class="f {cls}"><span>{label}</span>{ctl}{f"<small class=hint>{hint}</small>" if hint else ""}</label>'

v_dash = '''<section class="view" data-view="dash">
<div class="vh"><div><h1>Documentation — Bills of Lading</h1><p>Master B/L shipping instructions to the carrier (INTTRA) and MGL House B/Ls — entered once, always consistent.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="paste">✦ Paste instructions</button><button class="btn btn-p" data-act="new">＋ New B/L file</button></div></div>
<div class="kpis" id="d-kpis"></div>
<section class="card"><h2><span class="num">1</span>B/L workflow <span class="r hint">Click a stage to open the list</span></h2><div class="pipe" id="d-pipe"></div></section>
<section class="card"><h2><span class="num">⏱</span>SI cut-offs (carrier documentation)</h2><div class="tw" id="d-due" style="border:0"></div></section>
<div class="g2c"><section class="card"><h2><span class="num">!</span>Files with errors</h2><div class="ai-out" id="d-issues" style="margin:0"></div></section><section class="card"><h2><span class="num">🕑</span>Recently updated</h2><div class="tw" id="d-recent" style="border:0"></div></section></div></section>'''

v_list = '''<section class="view" data-view="list" hidden>
<div class="vh"><div><h1>B/L register</h1><p>Every house and master bill with status, carrier, vessel and checks.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="reg-xlsx">Export Excel</button><button class="btn" data-act="reg-csv">Export CSV</button><button class="btn btn-p" data-act="new">＋ New B/L file</button></div></div>
<div class="card" style="padding:12px 14px"><div class="tbar" style="margin:0"><input class="tin" id="f-q" placeholder="Search HBL / MBL / booking no., shipper, container, seal, vessel…" style="max-width:420px"><select class="tin" id="f-status" style="max-width:240px"></select><span class="sp"></span><span class="hint" id="r-count"></span></div></div>
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 270px);overflow:auto;border:0"><table class="rp dir" id="rtable"><thead><tr><th data-k="hbl">HBL no.</th><th>MBL no.</th><th data-k="status">Status</th><th>MGL Ref</th><th data-k="shipper">Shipper</th><th>Consignee</th><th>Carrier / booking</th><th>Vessel</th><th>POD</th><th class="n">Ctrs</th><th data-k="cutoff">SI cut-off</th><th>Release</th><th>Checks</th></tr></thead><tbody id="rbody"></tbody></table></div></section></section>'''

v_edit = '''<section class="view" data-view="edit" hidden>
<div class="ehead card"><div style="flex:1;min-width:0"><a class="hint" data-nav="list" href="#">← B/L register</a><h1 style="margin:4px 0;font-size:21px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="mono" id="e-no">New</span><span id="e-status" data-act="set-status" style="cursor:pointer" title="Change status"></span></h1><p class="hint" id="e-sub" style="margin:0"></p></div>
<label class="f" style="width:150px"><span>MGL Ref</span><input id="e-ref" class="mono" placeholder="MUM26010314"></label><label class="f" style="width:220px"><span>HBL number</span><input id="e-hbl" class="mono"></label><label class="f" style="width:170px"><span>Master B/L no.</span><input id="e-mbl" class="mono" placeholder="from carrier"></label>
<div class="eacts"><button class="btn btn-p" id="e-next" data-act="next">Next</button><button class="btn" data-act="set-status">Status…</button></div></div>
<div class="etabs"><button class="etab" data-etab="data">① Shipment data</button><button class="etab" data-etab="si">② Master B/L — SI to carrier</button><button class="etab" data-etab="hbl">③ House B/L (MGL)</button><span class="sp"></span><span id="e-chk-sum"></span><button class="btn btn-g btn-s" data-act="dup">⧉ Duplicate</button><button class="btn btn-g btn-s" data-act="del" style="color:var(--danger)">Delete</button></div>
<div data-tab="data"><div id="t-data" class="stack"></div></div>
<div data-tab="si" hidden><div class="exbar card"><b>Master B/L shipping instruction:</b><button class="btn btn-ex pdf" data-act="exp" data-kind="si" data-fmt="pdf">📄 PDF</button><button class="btn btn-ex doc" data-act="exp" data-kind="si" data-fmt="docx">📝 Word</button><button class="btn btn-ex xls" data-act="exp" data-kind="si" data-fmt="xlsx">📊 Excel</button><button class="btn" data-act="email" data-kind="si">✉ Email carrier</button><button class="btn btn-d" data-act="inttra">⧉ INTTRA entry assistant</button><button class="btn" data-act="compare">🔍 Check carrier MBL draft</button><span class="sp"></span><button class="btn btn-g" data-act="si-preview">👁 Preview SI document</button></div>
<p class="note" style="margin:0">Fields follow the INTTRA “Create Shipping Instruction” screen. Values come from the shipment automatically (MGL as NVOCC shipper, destination agent as consignee, notify “same as consignee”); type over any field to change it for the carrier only — <b>↺ auto</b> puts it back.</p>
<div id="t-si-form" class="stack"></div><div id="t-si-prev" class="card" hidden></div></div>
<div data-tab="hbl" hidden><div class="exbar card" id="hbl-print"><b>House B/L:</b><label class="pf">Print as <select data-p="copy"><option value="DRAFT">Draft (watermark)</option><option value="ORIGINAL">Original set</option><option value="COPY">Copy — non negotiable</option><option value="TELEX">Telex released</option><option value="EXPRESS">Express / seaway release</option></select></label><label class="pf">+ copies <input type="number" min="0" max="6" data-p="copies" style="width:52px"></label><label class="chk"><input type="checkbox" data-p="logo"><span>Print MGL logo <small class="hint">(off = preprinted paper)</small></span></label><span class="sp"></span><button class="btn btn-ex pdf" data-act="exp" data-kind="hbl" data-fmt="pdf">📄 PDF</button><button class="btn btn-ex doc" data-act="exp" data-kind="hbl" data-fmt="docx">📝 Word</button><button class="btn btn-ex xls" data-act="exp" data-kind="hbl" data-fmt="xlsx">📊 Excel</button><button class="btn" data-act="print">🖨 Print</button><button class="btn" data-act="email" data-kind="hbl">✉ Email draft</button></div>
<div class="hblgrid"><div class="card hblside"><h2 style="font-size:14px">Blocks on the House B/L <span class="r hint">auto from shipment data</span></h2><p class="hint" style="margin:-4px 0 10px">Edit a block to change only the HBL text; <b>↺ auto</b> rebuilds it. Click a box on the form to jump here.</p><div id="hbl-blocks"></div></div><div class="card docpane"><div id="hbl-doc"></div></div></div></div>
<div class="g2c" style="margin-top:16px"><section class="card"><h2><span class="num">✓</span>Checks <span class="r"><button class="btn btn-s" data-act="ai-review">✦ AI review</button></span></h2><div class="ai-out" id="e-checks" style="margin:0"></div></section><section class="card"><h2><span class="num">🕑</span>History</h2><div id="e-hist"></div></section></div></section>'''

v_settings = f'''<section class="view" data-view="settings" hidden>
<div class="vh"><div><h1>Settings</h1><p>Company details for the B/Ls, printing on preprinted paper and backup.</p></div></div>
<section class="card"><h2><span class="num">1</span>Company &amp; B/L defaults</h2><div class="g g4">{S('Company name (on B/L)', 'company')}{S('Your name', 'me')}{S('INTTRA company ID', 'inttraId')}{S('HBL number pattern', 'hblPattern', hint='{{REF}} {{POL}} {{POD}} = MGL Ref and UN/LOCODEs')}{S('Forwarding agent block (MGL address)', 'mglAddress', 'ta', cls='span2')}{S('Default place of issue', 'issuePlace')}{S('Default number of originals', 'originals', 'number')}{S('B/L release office (SI)', 'releaseOffice')}{S('SI requestor emails', 'siEmails')}{S('Partner notification emails', 'partnerEmails')}{S('Default Cc for emails', 'emailCc')}</div></section>
<section class="card"><h2><span class="num">2</span>Printing on MGL preprinted paper</h2><p class="note">The MGL logo is preprinted on your B/L paper, so the logo is <b>off by default</b> when printing. Turn it on per file for PDFs that are emailed. If the printer shifts the form, nudge it here (millimetres; + moves right / down).</p><div class="g g4">{S('Paper has the MGL logo preprinted', 'preprinted', 'checkbox')}{S('Printer offset X (mm)', 'offsetX', 'number')}{S('Printer offset Y (mm)', 'offsetY', 'number')}</div><button class="btn" data-act="blank">⬇ Blank HBL form</button></section>
<section class="card"><h2><span class="num">3</span>Backup</h2><p class="note" style="margin-top:0">Download a copy of the B/L files you can see, or load one back into this browser. Everything is saved on the MGL server automatically.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="backup">Backup (.json)</button><label class="btn">Restore<input type="file" id="restore" accept=".json" hidden></label></div></section>
<section class="card"><h2><span class="num">🔌</span>Connections</h2><p class="note" style="margin:0">Email, QuickBooks, the AI assistant and carrier APIs are set up once for the whole company in <b>API &amp; Integrations</b> (Management — API administrators). Nothing to set here.</p></section></section>'''

nav = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}{c}</a>' for k, t, c in [('dash', 'Dashboard', '<span class="cnt od" id="cnt-due" hidden title="SI cut-off within 48 h">0</span>'), ('list', 'B/L register', '<span class="cnt" id="cnt-list">0</span>')])
aside = '''<aside class="aside"><div class="ai"><h3><span class="spark">✦</span> AI Assistant <span class="pill aimode">Built-in</span></h3><p class="d">Suggestions only — you approve every change.</p>
<div class="ai-acts"><button class="btn" data-act="paste">📋 Read shipper's instructions</button><div id="ai-edit" hidden style="display:contents"><button class="btn" data-act="ai-review">🩺 Check this B/L file</button><button class="btn" data-act="ai-desc">✍ Improve cargo description</button><button class="btn" data-act="compare">🔍 Compare carrier MBL draft</button><button class="btn" data-act="inttra">⧉ INTTRA entry assistant</button></div></div>
<form class="ai-ask" id="ai-ask"><input id="ai-q" placeholder="Ask… e.g. drafts pending, OOCU9410650"><button class="btn btn-s" type="submit">Ask</button></form><div class="ai-out" id="ai-out"></div></div>
<div class="card qa"><h2 style="font-size:14px;margin-bottom:10px">Quick start</h2><button class="btn btn-p" data-act="new" style="width:100%">＋ New B/L file</button><button class="btn" data-act="blank" style="width:100%;margin-top:6px">⬇ Blank HBL form</button><p class="hint" style="margin:10px 0 0">Flow: ① shipment data → ② SI to carrier → check MBL draft → ③ HBL draft to customer → release. <b>Ctrl+S</b> saves · <b>Ctrl+P</b> prints the HBL.</p></div></aside>'''

EXTRA = '''
@font-face{font-family:Carlito;src:url(data:font/ttf;base64,@@CR@@) format("truetype");font-weight:400}@font-face{font-family:Carlito;src:url(data:font/ttf;base64,@@CB@@) format("truetype");font-weight:700}
.nav,.aside{top:84px}.aside{overflow-x:hidden;max-height:calc(100vh - 100px)}.card{scroll-margin-top:96px}body.editing .layout{max-width:1680px}
.ai-acts{display:flex;flex-direction:column;gap:6px;margin-top:10px}.ai-acts .btn{white-space:normal;text-align:left;line-height:1.25;justify-content:flex-start}
.kpis{grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}.kpi.badk{border-color:var(--danger);background:#FEF3F2}.kpi.warnk{border-color:#F79009;background:#FFFAEB}
.g2c{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}@media(max-width:1100px){.g2c{grid-template-columns:1fr}}
.pipe{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.stage{border:1px solid var(--border);background:var(--field);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;align-items:flex-start;gap:4px;cursor:pointer;min-width:104px}.stage:hover{border-color:var(--accent)}.stage strong{font-size:22px;font-family:var(--mono)}.arr{color:var(--muted);font-size:18px}
.rp tr[data-open]{cursor:pointer}.rp tr[data-open]:hover td{background:#F7F9FC}.rp tr.late td{background:#FEF3F2}.rp tr.soon td{background:#FFFAEB}.rp td.late{color:var(--danger);font-weight:700}.rp td.soon{color:#B54708;font-weight:700}.rp td.n,.rp th.n{text-align:right}.rp .ell{max-width:200px;overflow:hidden;text-overflow:ellipsis}.rp.dir{min-width:1180px}.mono{font-family:var(--mono)}
.iss a,.rp a,.aibox a{color:var(--accent);cursor:pointer;font-weight:600}.empty{text-align:center;padding:26px;color:var(--muted)}.empty b{color:var(--text);font-size:15px}
.ehead{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}.ehead>div:first-child{flex:1 1 100%!important}.eacts{display:flex;gap:6px;flex-wrap:wrap}
.etabs{display:flex;gap:4px;border-bottom:1px solid var(--border);align-items:center;flex-wrap:wrap;margin-bottom:14px}.etab{background:none;border:0;border-bottom:2.5px solid transparent;padding:10px 14px;font-weight:700;color:var(--muted);cursor:pointer;white-space:nowrap;font-size:14px}.etab.act{color:var(--accent);border-bottom-color:var(--accent)}.etabs .sp,.exbar .sp{flex:1}
.stack{display:flex;flex-direction:column;gap:16px;margin-top:14px}
.exbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 16px}.exbar b{font-size:13px}.pf{display:flex;gap:6px;align-items:center;font-size:13px;color:#344054}.pf select,.pf input{border:1px solid var(--border);border-radius:6px;padding:6px 8px;background:var(--field);font:inherit;font-size:13px}
.btn-ex.pdf{border-color:#FDA29B;color:#B42318}.btn-ex.doc{border-color:#84ADFF;color:#1849A9}.btn-ex.xls{border-color:#75E0A7;color:#067647}
.g12{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:10px 12px}@media(max-width:900px){.g12>.f{grid-column:span 12!important}}
.g12 .f>span,.sicols .f>span,.hblf>span{font-size:11px;text-transform:uppercase;letter-spacing:.04em;font-weight:700;color:#4A5563;display:flex;gap:6px;align-items:center}
.f textarea{min-height:58px;font-family:var(--mono);font-size:12.5px;text-transform:uppercase}.f.has-e input,.f.has-e textarea{border-color:var(--danger)!important;box-shadow:0 0 0 3px #FEE4E2}.f.flash{animation:fl 1.5s}@keyframes fl{0%,60%{background:#FEF0C7;border-radius:8px}}
.crmpick{border:1px dashed #C7D7FE!important;background:#F5F8FF!important;min-height:30px!important;padding:4px 8px!important;font-size:12px;margin-top:4px}
.ted{min-width:980px}.ted td{padding:4px}.ted .tin{min-height:32px;padding:5px 7px;width:100%}.ted .tin.n{text-align:right}.ted tfoot td{border:0;padding-top:8px}.rowmsg{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.bsub{border-top:1px dashed var(--border);padding-top:10px;margin-top:12px;display:flex;flex-direction:column;gap:6px}.brow{display:flex;gap:6px;align-items:center}.brow .tin{min-height:32px}
.sicols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 16px}.sicols>div{display:flex;flex-direction:column;gap:10px}@media(max-width:1100px){.sicols{grid-template-columns:1fr}}
.sif.ov input,.sif.ov textarea,.sif.ov select,.hblf.ov input,.hblf.ov textarea{border-color:#7C3AED!important;background:#FAF8FF}.reset{font-size:10.5px;text-transform:none;letter-spacing:0;color:#7C3AED!important;cursor:pointer;font-weight:600}.req{color:var(--danger);font-style:normal}
.cp{margin-left:auto;border:1px solid var(--border);background:#fff;border-radius:5px;font-size:11px;padding:0 6px;cursor:pointer;color:#475467}.cp:hover,.cp.done{background:var(--accent-soft);color:var(--accent)}
.hblgrid{display:grid;grid-template-columns:360px minmax(0,1fr);gap:16px;align-items:start;margin-top:14px}@media(max-width:1250px){.hblgrid{grid-template-columns:1fr}}
.hblside{max-height:calc(100vh - 120px);overflow:auto;position:sticky;top:90px}.hblside .f{margin-bottom:10px}.hblf>span em{margin-left:auto;font-weight:500;text-transform:none;letter-spacing:0}.hblf textarea{font-size:11.5px;min-height:40px}
.docpane{padding:14px;overflow:hidden}#hbl-doc{position:relative;overflow:hidden;background:#E9EDF3;border-radius:6px}#hbl-doc .hbl-sheet{box-shadow:0 4px 18px rgba(16,24,40,.15)}.hbl-hit{cursor:pointer;border-radius:2px}.hbl-hit:hover{outline:2px solid #FDB022;background:rgba(253,176,34,.10)}
.si-doc{font-size:13px}.si-h{display:flex;align-items:center;gap:16px;border-bottom:2px solid var(--accent);padding-bottom:10px;margin-bottom:12px}.si-h img{height:34px}.si-h b{display:block;font-size:17px;color:var(--navy)}.si-h span{font-size:12px;color:var(--muted)}
.si-doc section{margin-bottom:12px}.si-doc h4{background:#1B3A6B;color:#fff;margin:0 0 6px;padding:5px 8px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;border-radius:4px}.si-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 12px}.si-f label{font-size:10px;font-weight:700;color:#4A5563;text-transform:uppercase}.si-f label i{color:var(--danger);font-style:normal}.si-f pre{margin:2px 0 6px;font-family:var(--mono);font-size:12px;white-space:pre-wrap}.si-f pre.empty{color:#98A2B3}.si-doc table{width:100%;border-collapse:collapse;font-size:12px}.si-doc th,.si-doc td{border:1px solid var(--border);padding:4px 6px;text-align:left}.si-doc th{background:#E3E8F0;color:#1B3A6B}.si-doc pre{margin:0;font-family:var(--mono);white-space:pre-wrap}
.kbtn{border:1px solid var(--border);background:var(--field);border-radius:10px;padding:14px;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:4px}.kbtn:hover{border-color:var(--accent);background:var(--accent-soft)}.kbtn small{color:var(--muted);font-size:12px}.kbtn.ai{border-color:#DDD6FE;background:#FAF8FF}
.kinds{display:grid;gap:6px}.kcard{display:flex;gap:10px;align-items:center;border:1px solid var(--border);border-radius:8px;padding:8px 10px;cursor:pointer}.kcard:has(input:checked){border-color:var(--accent);background:var(--accent-soft)}
.ext{display:grid;grid-template-columns:24px 220px 1fr;gap:8px;align-items:start;padding:7px 0;border-bottom:1px dashed var(--border);font-size:13px}.ext input{width:16px;height:16px;accent-color:var(--accent);margin-top:2px}.ext span{color:#344054;white-space:pre-wrap;font-family:var(--mono);font-size:12px}
.inttra pre{margin:0;font-family:var(--mono);font-size:12px;white-space:pre-wrap}.inttra tr.h td{background:#1B3A6B;color:#fff;font-weight:700;font-size:12px;text-transform:uppercase}.inttra td:first-child{width:220px;color:#4A5563;font-size:12px;font-weight:600}
.aibox{background:#fff;border:1px solid #DDD6FE;border-radius:8px;padding:9px 11px;font-size:12.5px}.aibox pre{white-space:pre-wrap;font-family:inherit;margin:4px 0 0}.pill.ai{background:#EDE9FE;color:#6D28D9}
.ev{display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--border)}.dlg.wide{width:min(1100px,100%)}.span2{grid-column:span 2}
.brandlogo{height:40px;width:auto;display:block}.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}@media(max-width:900px){.logo .modtag{display:none}.brandlogo{height:32px}}
.nav .cnt.od{background:#FEE4E2;color:var(--danger)}#toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-20px)}#toast.show{transform:translate(-50%,0)}
'''.replace('@@CR@@', CR).replace('@@CB@@', CB)

body = f'''<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="dash" aria-label="Miami Global Lines — Documentation"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Documentation<br>Master &amp; House B/L</span></a>
<div class="search"><input id="gsearch" placeholder="Find HBL / MBL / booking, container…" aria-label="Search" data-gnav="list"></div>
<span class="sp"></span><span class="saved" id="saved"></span><button class="btn" data-act="paste">✦ Paste</button><button class="btn btn-p" data-act="new">＋ New B/L file</button></header></div>
<div class="layout"><nav class="nav"><div class="grp">Documentation</div>{nav}<a href="#" data-act="blank">{I["blank"]}Blank HBL form</a><div class="grp">Admin</div><a href="#" data-nav="settings">{I["settings"]}Settings</a></nav>
<main class="main">{v_dash}{v_list}{v_edit}{v_settings}</main>{aside}</div>
<datalist id="dl-crm"></datalist><datalist id="dl-carrier"><option>CMA CGM</option><option>MSC</option><option>Maersk</option><option>Hapag-Lloyd</option><option>ONE</option><option>Evergreen</option><option>COSCO</option><option>OOCL</option><option>Yang Ming</option><option>HMM</option><option>ZIM</option><option>Wallenius Wilhelmsen</option><option>Höegh Autoliners</option><option>Grimaldi</option><option>Crowley</option><option>Seaboard</option><option>King Ocean</option></datalist>
<datalist id="dl-move"><option>CY/CY</option><option>SD/CY</option><option>CY/SD</option><option>SD/SD</option><option>CFS/CFS</option><option>CY/CFS</option><option>SD/CFS</option></datalist>
<datalist id="dl-pkg"><option>PIECES</option><option>PALLETS</option><option>CARTONS</option><option>PACKAGES</option><option>CRATES</option><option>BUNDLES</option><option>ROLLS</option><option>DRUMS</option><option>BAGS</option><option>UNITS</option><option>VEHICLES</option></datalist>
<datalist id="dl-size"><option>20GP</option><option>40GP</option><option>40HC</option><option>45HC</option><option>20RF</option><option>40RH</option><option>20OT</option><option>40OT</option><option>20FR</option><option>40FR</option></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Documentation — Master &amp; House B/L — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}
{EXTRA}</style></head><body>{body}
<script>/*! jsPDF 2.5.2 (MIT) */
{JSPDF}</script><script>/*! jsPDF-AutoTable (MIT) */
{AUTOT}</script><script>/*! fflate 0.8.3 (MIT) */
{FFLATE}</script>
<script>/* Carlito font (SIL OFL 1.1) — Calibri-metric compatible, embedded for exact B/L layout */
{JS}</script></body></html>'''
os.makedirs('out', exist_ok=True)
open('out/MGL-Documentation.html', 'w').write(html)
print('ok', len(html))
