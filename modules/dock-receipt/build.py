import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
import os, json
B = ROOT + 'modules/dock-receipt/'
SHELL = open(ROOT + 'shared/quote.css').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
V = ROOT + 'node_modules/'
JSPDF = open(V + 'jspdf/dist/jspdf.umd.min.js').read()
FFLATE = open(V + 'fflate/umd/index.js').read()
SPEC = json.load(open(B + 'spec.json'))
for k in SPEC: SPEC[k].pop('xlsxStyles', None)
JS = 'window.DR_SPEC=' + json.dumps(SPEC, separators=(',', ':')) + ';\n' + open(B + 'render.js').read() + '\n' + open(ROOT + 'shared/xlsx.js').read() + '\n' + open(B + 'app.js').read()

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'dash': ico('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
     'list': ico('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
     'blank': ico('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
     'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}

def S(label, path, typ='text', ph='', cls='', opts=None, hint=''):
    ctl = (f'<select data-s="{path}">' + ''.join(f'<option value="{v}">{t}</option>' for v, t in opts) + '</select>') if opts else f'<input type="{typ}" data-s="{path}" placeholder="{ph}">'
    return f'<label class="f {cls}"><span>{label}</span>{ctl}{f"<small class=hint>{hint}</small>" if hint else ""}</label>'

v_dash = '''<section class="view" data-view="dash">
<div class="vh"><div><h1>Documentation receipts</h1><p>Vehicle, RoRo and container dock receipts — on the original MGL forms, with cut-off control and CBP checks.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="paste">✦ Paste confirmation</button><button class="btn btn-p" data-act="new">＋ New dock receipt</button></div></div>
<div class="kpis" id="d-kpis"></div>
<section class="card"><h2><span class="num">1</span>Receipt pipeline <span class="r hint">Click a stage to open the list</span></h2><div class="pipe" id="d-pipe"></div></section>
<section class="card"><h2><span class="num">⏱</span>Cut-off alerts</h2><div class="tw" id="d-cut" style="border:0"></div></section>
<div class="g2c"><section class="card"><h2><span class="num">!</span>Blocking issues</h2><div class="ai-out" id="d-issues" style="margin:0"></div></section>
<section class="card"><h2><span class="num">🕑</span>Recently updated</h2><div class="tw" id="d-recent" style="border:0"></div></section></div>
<section class="card ai-rep"><h2><span class="num spark">✦</span>AI insights <span class="r"><span class="pill aimode">Built-in</span></span></h2><ul class="ins" id="d-ins"></ul><div class="ai-row"><button class="btn btn-d" data-act="ai-ins">✦ Write management summary</button></div><div class="ai-out" id="d-ai"></div></section>
</section>'''

v_list = '''<section class="view" data-view="list" hidden>
<div class="vh"><div><h1>Dock receipts</h1><p>Every receipt with its booking, vessel, cut-off and compliance status.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="reg-xlsx">Export Excel</button><button class="btn" data-act="reg-csv">Export CSV</button><button class="btn btn-p" data-act="new">＋ New dock receipt</button></div></div>
<div class="card" style="padding:12px 14px"><div class="tbar" style="margin:0"><input class="tin" id="f-q" placeholder="Search DR no., MGL Ref, booking, exporter, VIN, container, vessel…" style="max-width:380px"><select class="tin" id="f-status" style="max-width:220px"></select><select class="tin" id="f-kind" style="max-width:160px"><option value="">All types</option><option value="vehicle">🚗 Vehicle</option><option value="roro">🚢 RoRo</option><option value="container">📦 Container</option></select><span class="sp"></span><span class="hint" id="r-count"></span></div></div>
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 270px);overflow:auto;border:0"><table class="rp dir" id="rtable"><thead><tr><th data-k="dr_no">DR no.</th><th>Type</th><th data-k="status">Status</th><th>MGL Ref</th><th data-k="booking">Booking</th><th data-k="exporter">Exporter</th><th>Vessel / voy</th><th>POD</th><th data-k="units" class="n">Units</th><th data-k="cutoff">Cut-off</th><th>Checks</th></tr></thead><tbody id="rbody"></tbody></table></div></section>
</section>'''

v_edit = '''<section class="view" data-view="edit" hidden>
<div class="ehead card"><div style="flex:1;min-width:0"><a class="hint" data-nav="list" href="#">← Dock receipts</a>
<h1 style="margin:4px 0 4px;font-size:21px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="mono" id="e-no">New</span><span id="e-kind"></span><span id="e-status" data-act="set-status" style="cursor:pointer" title="Change status"></span></h1>
<p class="hint" id="e-sub" style="margin:0"></p></div>
<label class="f" style="width:170px"><span>MGL Ref (job)</span><input id="e-ref" class="mono" placeholder="MGL-2026-00123" list="dl-refs"></label>
<div class="eacts"><button class="btn btn-p" id="e-next" data-act="next">✓ Issue receipt</button><button class="btn" data-act="set-status">Status…</button></div></div>
<div class="exbar card"><b>Export the exact MGL form:</b><button class="btn btn-ex pdf" data-act="exp" data-fmt="pdf">📄 PDF</button><button class="btn btn-ex doc" data-act="exp" data-fmt="docx">📝 Word</button><button class="btn btn-ex xls" data-act="exp" data-fmt="xlsx">📊 Excel</button><button class="btn" data-act="print">🖨 Print</button><button class="btn" data-act="email">✉ Email</button><span class="sp"></span><button class="btn btn-g" data-act="dup" title="New receipt with the same booking, parties and cut-offs">⧉ Duplicate</button><button class="btn btn-g" data-act="del" style="color:var(--danger)">Delete</button></div>
<div class="etabs"><button class="etab" data-etab="form">✎ Form</button><button class="etab" data-etab="doc">🗎 Document (exact)</button><button class="etab wideonly" data-etab="split">◫ Side by side</button><span class="sp"></span><span id="e-chk-sum"></span></div>
<div id="e-split"><div id="e-form"></div><div id="e-docwrap" hidden><div class="docpane card"><p class="hint" style="margin:0 0 8px">This is exactly what the PDF, Word and Excel files look like. <b>Click any field on the form to edit it.</b></p><div id="e-doc"></div></div></div></div>
<div class="g2c"><section class="card"><h2><span class="num">✓</span>Checks <span class="r"><button class="btn btn-s" data-act="ai-review">✦ AI review</button></span></h2><div class="ai-out" id="e-checks" style="margin:0"></div></section>
<section class="card"><h2><span class="num">🕑</span>Status history</h2><div id="e-hist"></div></section></div>
</section>'''

v_settings = f'''<section class="view" data-view="settings" hidden>
<div class="vh"><div><h1>Settings &amp; API</h1><p>Numbering, alerts, PostgreSQL storage and AI.</p></div></div>
<section class="card"><h2><span class="num">1</span>Desk &amp; numbering</h2><div class="g g4">{S('Your name', 'me', ph='e.g. Sayed Haider', hint='Shown in status history and “Received by”')}{S('DR number prefix', 'prefix', ph='MGL-DR-', hint='Browser mode only — the server numbers MGL-DR-000001…')}{S('Cut-off alert window (hours)', 'warnHours', typ='number')}{S('Default Cc for emails', 'emailCc', ph='docs@miamigloballines.com')}{S('Booking entity / forwarder contact (default)', 'entity', cls='span2', ph='Miami Global Lines – Export Desk')}</div></section>
<section class="card"><h2><span class="num">2</span>Data storage — PostgreSQL</h2><p class="note"><b>Browser only</b> keeps receipts in this browser. <b>PostgreSQL server</b> saves every receipt, its vehicles / containers and the status history in the company database — the same server as Freight Quotation, Booking and CRM, linked by <b>MGL Ref</b> so the job moves to stage <i>Doc Receipt</i>.</p>
<div class="g g4">{S('Storage', 'storage.mode', opts=[('local', 'Browser only'), ('api', 'PostgreSQL server')])}{S('API base URL', 'storage.url', cls='span2', ph='https://ops.miamigloballines.com')}{S('API key', 'storage.key', typ='password')}{S('Your login / email (audit trail)', 'storage.user')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-act="st-test">Test connection</button><button class="btn" data-act="st-sync">Reload from server</button><button class="btn" data-act="st-upload">Upload this browser's receipts</button><button class="btn" data-act="backup">Backup (.json)</button><label class="btn">Restore<input type="file" id="restore" accept=".json" hidden></label></div></section>
<section class="card"><h2><span class="num">3</span>AI assistant</h2><p class="note">Built-in AI works offline: reads carrier confirmations and VIN lists, validates VIN and container check digits, decodes model year and make, checks cut-off order, the CBP 72-hour title rule, VGM, EV / UN3171, hazardous and ITN. With PostgreSQL storage and <code>ANTHROPIC_API_KEY</code> on the server, AI also reads unusual documents, reviews receipts like a senior supervisor, answers questions and writes management summaries. The key never reaches the browser.</p>
<div class="g g3">{S('Custom AI endpoint (optional)', 'ai.endpoint', cls='span2', ph='Blank = PostgreSQL API /api/ai')}{S('Auth header (optional)', 'ai.key')}</div><div style="margin-top:8px"><button class="btn" data-act="ai-test">Test AI</button></div></section></section>'''

nav = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}{c}</a>' for k, t, c in [('dash', 'Dashboard', '<span class="cnt od" id="cnt-due" hidden title="Cut-offs within 48 h">0</span>'), ('list', 'Dock receipts', '<span class="cnt" id="cnt-list">0</span>')])

aside = '''<aside class="aside"><div class="ai"><h3><span class="spark">✦</span> AI Assistant <span class="pill aimode">Built-in</span></h3><p class="d">Suggestions only — you stay in control.</p>
<div class="ai-acts"><button class="btn" data-act="paste">📋 Read booking confirmation</button><div id="ai-edit" hidden style="display:contents"><button class="btn" data-act="ai-review">🩺 Check this receipt</button><button class="btn" data-act="ai-vin">🔎 Decode &amp; verify VINs</button></div></div>
<form class="ai-ask" id="ai-ask"><input id="ai-q" placeholder="Ask… e.g. cut-offs this week, VIN 1FTFW…"><button class="btn btn-s" type="submit">Ask</button></form><div class="ai-out" id="ai-out"></div></div>
<div class="card qa"><h2 style="font-size:14px;margin-bottom:10px">Quick start</h2><button class="btn btn-p" data-act="new" style="width:100%">＋ New dock receipt</button><button class="btn" data-act="blank" style="width:100%;margin-top:6px">⬇ Blank templates</button>
<p class="hint" style="margin:10px 0 0">Tip: in the Document tab, click any box on the form to jump to its field. <b>Ctrl+S</b> saves · <b>Ctrl+P</b> prints.</p></div></aside>'''

EXTRA = '''
.nav,.aside{top:84px}.aside{overflow-x:hidden;max-height:calc(100vh - 100px)}.card{scroll-margin-top:96px}
.ai-acts{display:flex;flex-direction:column;gap:6px;margin-top:10px}.ai-acts .btn{white-space:normal;text-align:left;line-height:1.25;justify-content:flex-start}
.kpis{grid-template-columns:repeat(auto-fit,minmax(128px,1fr))}.kpi.badk{border-color:var(--danger);background:#FEF3F2}.kpi.warnk{border-color:#F79009;background:#FFFAEB}
.g2c{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}@media(max-width:1100px){.g2c{grid-template-columns:1fr}}
.ins{margin:0 0 12px;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:13.5px}.ins a,.iss a,.rp a,.aibox a{color:var(--accent);cursor:pointer;font-weight:600}
.ai-rep{background:linear-gradient(160deg,#F5F3FF,#fff 50%);border-color:#DDD6FE}.ai-row{display:flex;gap:8px;flex-wrap:wrap}.card h2 .spark{background:#EDE9FE;color:#7C3AED}
.pipe{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.stage{border:1px solid var(--border);background:var(--field);border-radius:10px;padding:10px 14px;display:flex;flex-direction:column;align-items:flex-start;gap:4px;cursor:pointer;min-width:120px}.stage:hover{border-color:var(--accent)}.stage strong{font-size:22px;font-family:var(--mono)}.arr{color:var(--muted);font-size:20px}
.rp tr[data-open]{cursor:pointer}.rp tr[data-open]:hover td{background:#F7F9FC}.rp tr.late td{background:#FEF3F2}.rp tr.soon td{background:#FFFAEB}.rp td.late{color:var(--danger);font-weight:700}.rp td.soon{color:#B54708;font-weight:700}.rp td.n,.rp th.n{text-align:right}.rp .ell{max-width:220px;overflow:hidden;text-overflow:ellipsis}
.rp.dir{min-width:1080px}.rp th.sorted{color:var(--accent)}.mono{font-family:var(--mono)}
.kt{display:inline-block;font-size:11.5px;font-weight:600;border-radius:10px;padding:2px 8px;white-space:nowrap}.kt-vehicle{background:#E0F2FE;color:#075985}.kt-roro{background:#ECFDF3;color:#05603A}.kt-container{background:#FEF0C7;color:#93370D}
.empty{text-align:center;padding:26px;color:var(--muted)}.empty b{color:var(--text);font-size:15px}
.ehead{display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap}.eacts{display:flex;gap:6px;flex-wrap:wrap}
.exbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 16px}.exbar .sp,.etabs .sp{flex:1}.exbar b{font-size:13px}
.btn-ex.pdf{border-color:#FDA29B;color:#B42318}.btn-ex.doc{border-color:#84ADFF;color:#1849A9}.btn-ex.xls{border-color:#75E0A7;color:#067647}.btn-ex:hover{filter:brightness(.95);background:#F9FAFB}
.etabs{display:flex;gap:4px;border-bottom:1px solid var(--border);align-items:center;flex-wrap:wrap}.etab{background:none;border:0;border-bottom:2.5px solid transparent;padding:10px 14px;font-weight:700;color:var(--muted);cursor:pointer;white-space:nowrap}.etab.act{color:var(--accent);border-bottom-color:var(--accent)}
#e-form{display:flex;flex-direction:column;gap:16px;min-width:0}#e-split.split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}#e-split.split #e-docwrap{position:sticky;top:90px}
@media(max-width:1300px){.wideonly{display:none}#e-split.split{display:block}}
.g12{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:10px 12px}@media(max-width:820px){.g12>.f{grid-column:span 6!important}.g12>.f.c12,.g12>.f.c6{grid-column:1/-1!important}}
.g12 .f>span{font-size:11px;text-transform:uppercase;letter-spacing:.04em;font-weight:700;color:#4A5563}.g12 .f>span em{text-transform:none;letter-spacing:0;font-weight:500}
.f textarea{min-height:58px}.f.has-e input,.f.has-e textarea,.f.has-e .yn{border-color:var(--danger)!important;box-shadow:0 0 0 3px #FEE4E2}.f.flash{animation:fl 1.5s}@keyframes fl{0%,60%{background:#FEF0C7;border-radius:8px}}
.crmpick{border:1px dashed #C7D7FE!important;background:#F5F8FF!important;min-height:30px!important;padding:4px 8px!important;font-size:12px}
.yn{display:flex;border:1px solid var(--border);border-radius:7px;overflow:hidden;min-height:38px;background:var(--field)}.ynb{flex:1;border:0;background:none;font-weight:700;cursor:pointer;color:var(--muted);font-size:13px}.ynb+.ynb{border-left:1px solid var(--border)}.ynb.on.Y{background:#DCFAE6;color:#067647}.ynb.on.N{background:#FEE4E2;color:#B42318}
.tedit{margin-bottom:12px}.ted{min-width:760px}.ted td{padding:4px}.ted .tin{min-height:32px;padding:5px 7px}.ted td.calc{font-family:var(--mono);background:#F7F9FC;color:#344054}.ted th .auto{font-size:9px;background:#EEF1F5;border-radius:6px;padding:1px 4px;text-transform:none}.ted tfoot td{border:0;padding-top:8px}.tot{display:block;margin-top:4px;color:var(--text)}
.tin.bad{border-color:var(--danger)!important;background:#FEF3F2}.tin.good{border-color:#75E0A7!important}.rowmsg{display:flex;gap:6px;flex-wrap:wrap;margin:-4px 0 10px}
.recvbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:-6px 0 12px}
.docpane{padding:14px;overflow:hidden}#e-doc{position:relative;overflow:hidden;background:#E9EDF3;border-radius:6px}#e-doc .drsheet{box-shadow:0 4px 18px rgba(16,24,40,.15)}#e-doc .drf{cursor:pointer}#e-doc .drf:hover{outline:2px solid #FDB022;outline-offset:-2px;background-color:rgba(253,176,34,.12)!important}
.ev{display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--border)}
.kinds{display:grid;gap:8px}.kcard{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--border);border-radius:10px;padding:12px;cursor:pointer}.kcard:has(input:checked){border-color:var(--accent);background:var(--accent-soft)}.kcard input{margin-top:3px;accent-color:var(--accent)}.kcard small{display:block;color:var(--muted);margin-top:2px}
.ext{display:grid;grid-template-columns:24px 190px 1fr;gap:8px;align-items:start;padding:7px 0;border-bottom:1px dashed var(--border);font-size:13px}.ext input{width:16px;height:16px;accent-color:var(--accent);margin-top:2px}.ext span{color:#344054;white-space:pre-wrap}
.aibox{background:#fff;border:1px solid #DDD6FE;border-radius:8px;padding:9px 11px;font-size:12.5px}.aibox pre{white-space:pre-wrap;font-family:inherit;margin:4px 0 0}.aibox ul{margin:0;padding-left:16px}
.pill.ai{background:#EDE9FE;color:#6D28D9}.dlg.wide{width:min(1100px,100%)}.span2{grid-column:span 2}
.brandlogo{height:40px;width:auto;display:block}.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}@media(max-width:900px){.logo .modtag{display:none}.brandlogo{height:32px}}
.nav .cnt.od{background:#FEE4E2;color:var(--danger)}
body.editing .layout{max-width:1640px}
#toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-20px)}#toast.show{transform:translate(-50%,0)}
@media print{.sticky,.nav,.aside{display:none}}
'''

body = f'''<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="dash" aria-label="Miami Global Lines — Documentation Receipt"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Documentation<br>Receipt</span></a>
<div class="search"><input id="gsearch" placeholder="Find DR no., booking, VIN, container…" aria-label="Search" onkeydown="if(event.key==='Enter'){{document.querySelector('[data-nav=list]').click();setTimeout(()=>{{const q=document.getElementById('f-q');q.value=this.value;q.dispatchEvent(new Event('input',{{bubbles:true}}))}},50)}}"></div>
<span class="sp"></span><span class="saved" id="saved"></span><button class="btn" data-act="paste">✦ Paste</button><button class="btn btn-p" data-act="new">＋ New dock receipt</button></header></div>
<div class="layout"><nav class="nav"><div class="grp">Documentation</div>{nav}<a href="#" data-act="blank">{I["blank"]}Blank templates</a><div class="grp">Admin</div><a href="#" data-nav="settings">{I["settings"]}Settings &amp; API</a></nav>
<main class="main">{v_dash}{v_list}{v_edit}{v_settings}</main>{aside}</div>
<datalist id="dl-crm"></datalist><datalist id="dl-carrier"></datalist><datalist id="dl-refs"></datalist>
<datalist id="dl-mode"><option>Container</option><option>RoRo</option><option>Flat rack</option><option>Breakbulk</option></datalist>
<datalist id="dl-size"><option>20GP</option><option>40GP</option><option>40HC</option><option>45HC</option><option>20RF</option><option>40RH</option><option>20OT</option><option>40OT</option><option>20FR</option><option>40FR</option></datalist>
<datalist id="dl-fuel"><option>Gasoline</option><option>Diesel</option><option>Hybrid</option><option>Plug-in hybrid</option><option>Electric</option></datalist>
<datalist id="dl-color"><option>White</option><option>Black</option><option>Silver</option><option>Grey</option><option>Blue</option><option>Red</option><option>Green</option><option>Beige</option></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Documentation Receipt — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}
{EXTRA}</style></head><body>{body}
<script>/*! jsPDF 2.5.2 (MIT) */
{JSPDF}</script>
<script>/*! fflate 0.8.3 (MIT) */
{FFLATE}</script>
<script>{JS}</script></body></html>'''
os.makedirs(ROOT + 'modules/dock-receipt/out', exist_ok=True)
open(ROOT + 'modules/dock-receipt/out/MGL-Doc-Receipt.html', 'w').write(html)
print('ok', len(html))
