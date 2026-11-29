import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
LOCPICK = open(ROOT + 'shared/locpick.js').read()
import os, re
from sections import MODE, general, PARTIES, REFS, TRANSPORT, CONTAINERS, CARGO, PAYMENT, COMMENTS, TEMPLATES

BASE = open('base.css').read()
SHELL = open(ROOT + 'shared/quote.css').read()
CORE = open('core.js').read()
APP = open('app.js').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'booking': ico('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M9 16l2 2 4-4"/>'),
     'register': ico('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
     'carriers': ico('<path d="M2 17h20l-2 4H4z"/><path d="M5 17V9h6v8M11 12h7l2 5"/><path d="M8 9V5"/>'),
     'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}

def S(label, path, typ='text', ph='', cls='', opts=None, hint=''):
    if opts is not None:
        ctl = f'<select data-s="{path}">' + ''.join(f'<option value="{v}">{t}</option>' for v, t in opts) + '</select>'
    else:
        ctl = f'<input type="{typ}" data-s="{path}" placeholder="{ph}">'
    h = f'<small class="hint">{hint}</small>' if hint else ''
    return f'<label class="f {cls}"><span>{label}</span>{ctl}{h}</label>'

secs = [('s-mode', 'Mode, carriers &amp; IATA', MODE + '<div style="height:22px"></div>' + general()), ('s-parties', 'Parties', PARTIES), ('s-refs', 'References', REFS),
        ('s-route', 'Transport', TRANSPORT), ('s-equip', '<span data-mode-label>FCL Container</span> — equipment', CONTAINERS), ('s-cargo', 'Cargo', CARGO),
        ('s-pay', 'Payment', PAYMENT), ('s-notes', 'Comments &amp; notifications', COMMENTS), ('s-tpl', 'Templates', TEMPLATES)]
cards = ''.join(f'<section class="card" id="{k}"><h2><span class="num">{i+1}</span>{t}</h2>{c}</section>' for i, (k, t, c) in enumerate(secs))
secnav = ''.join(f'<a href="#{k}" data-sec="{k}"><i></i>{"<span><span data-mode-label>FCL Container</span> — equipment</span>" if k == "s-equip" else re.sub("<[^>]+>", "", t).replace("&amp;", "&")}</a>' for k, t, c in secs) + '<a href="#s-resp" data-sec="s-resp"><i></i>Carrier responses</a>'

view_booking = f'''
<section class="view" data-view="booking">
<div class="vh"><div><h1>Booking Request</h1><p>One request → every carrier you choose, by email, MGL server or carrier API. Replies are tracked below under the same MGL Ref.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="dup">Duplicate as new MGL Ref</button><button class="btn" data-act="ai-check">✦ Check booking</button><button class="btn btn-p" data-act="send">Review &amp; send to carriers →</button></div></div>
<form id="bk" class="main" novalidate>{cards}<button type="button" data-action="reset" hidden id="rst"></button></form>
<section class="card" id="s-resp"><h2><span class="num">10</span>Carrier responses<span class="r"><button class="btn btn-s" data-act="cancel-bkg">Cancel / re-open booking</button></span></h2>
<p class="hint" style="margin:-6px 0 12px">Update when a carrier replies — status, booking no., vessel and ETD feed the Booking Register and carrier scorecard.</p><div id="resp"></div></section>
<div style="display:flex;justify-content:flex-end"><button class="btn btn-p btn-lg" data-act="send">Review &amp; send to carriers →</button></div>
</section>'''

view_register = '''
<section class="view" data-view="register" hidden>
<div class="vh"><div><h1>Booking Register &amp; insights</h1><p>All booking requests by MGL Ref, carrier performance and AI-assisted analysis.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="exp-csv">Export register (CSV)</button><button class="btn" data-act="exp-score">Export scorecard (CSV)</button><button class="btn" data-act="exp-json">Backup (.json)</button><label class="btn">Restore<input type="file" accept=".json" id="imp" hidden></label></div></div>
<div class="tbar card" style="padding:12px 14px;margin:0"><input class="tin" id="rq" placeholder="Search ref, lane, shipper, carrier, booking no…" style="max-width:300px"><select class="tin" id="rmode" style="max-width:150px"><option value="">All modes</option><option value="FCL">FCL</option><option value="OOG">OOG</option><option value="BB">Breakbulk</option><option value="RORO">RoRo</option><option value="AIR">Air</option><option value="TRUCK">Trucking</option></select><select class="tin" id="rst" style="max-width:200px"><option value="">All statuses</option><option>Draft</option><option>Awaiting carrier</option><option value="stale">Waiting too long</option><option>Confirmed</option><option>Rolled</option><option>Declined</option><option>Cancelled</option></select><input class="tin" type="date" id="rfrom" style="max-width:150px" aria-label="From"><input class="tin" type="date" id="rto" style="max-width:150px" aria-label="To"><span class="sp"></span><span class="hint" id="rcount"></span></div>
<div class="kpis" id="kpis"></div>
<section class="card ai-rep"><h2><span class="num spark">✦</span>AI insights <span class="r"><span class="pill aimode">Built-in</span></span></h2>
<ul class="ins" id="insights"></ul>
<div class="ai-row"><button class="btn btn-d" data-act="reg-ai">✦ Write AI summary for management</button><form id="reg-ask" class="ai-ask" style="flex:1;margin:0"><input id="reg-q" placeholder="Ask your booking data… e.g. Which carrier should I use for Jebel Ali next month?"><button class="btn btn-s" type="submit">Ask</button></form></div>
<div class="ai-out" id="reg-ai-out"></div></section>
<section class="card"><h2><span class="num">1</span>Bookings</h2><div class="tw" style="max-height:520px;overflow:auto"><table class="rp" id="rtable"><thead><tr><th data-k="ref">MGL Ref</th><th data-k="created">Created</th><th data-k="mode">Mode</th><th data-k="lane">Lane</th><th data-k="shipper">Shipper</th><th data-k="nsent" class="n">Sent</th><th data-k="status">Status</th><th data-k="carrier">Confirmed by</th><th data-k="bkg">Carrier bkg no.</th><th data-k="etd">ETD</th><th data-k="respH" class="n">Reply (h)</th><th data-k="src">Source</th></tr></thead><tbody id="rbody"></tbody></table></div></section>
<section class="card"><h2><span class="num">2</span>Carrier scorecard</h2><div class="tw" id="score"></div></section>
<section class="card"><h2><span class="num">3</span>Top lanes</h2><div class="tw" id="lanes"></div></section>
</section>'''

ch_opts = ''.join(f'<option value="{k}">{v}</option>' for k, v in [('EMAIL', 'Email (your mail app)'), ('SERVER', 'Email via MGL server'), ('DCSA', 'Carrier API — DCSA Booking 2.0'), ('INTTRA', 'INTTRA / e2open'), ('PORTAL', 'Carrier web portal'), ('ONERECORD', 'IATA ONE Record (air)'), ('MARKET', 'cargo.one / WebCargo (air)')])
view_carriers = f'''
<section class="view" data-view="carriers" hidden>
<div class="vh"><div><h1>Carrier connections</h1><p>Booking desk emails, sending channel and account details per shipping line / airline. Add your own carriers.</p></div><button class="btn" data-act="c-push">Save to server</button></div>
<section class="card"><h2><span class="num">i</span>How carrier APIs plug in</h2>
<div class="g g3" style="margin:0"><div class="note" style="margin:0"><b>Today:</b> email from your mail app, or straight from the MGL server (SMTP) with every send logged against the MGL Ref.</div>
<div class="note" style="margin:0"><b>Carrier API (ready):</b> bookings are converted to the <b>DCSA Booking 2.0</b> standard — the format DCSA member lines (e.g. Maersk, MSC, CMA CGM, Hapag-Lloyd, ONE, Evergreen, HMM, Yang Ming, ZIM) are adopting. The server sends it once that carrier's API URL and key are set in its <code>.env</code>.</div>
<div class="note" style="margin:0"><b>Planned:</b> INTTRA / e2open, IATA ONE Record and air marketplaces (cargo.one, WebCargo). Choose the channel now — sending falls back to email until the adapter is switched on.</div></div></section>
<section class="card"><h2><span class="num">1</span>Carriers <span class="r"><select class="tin" id="cmode" style="width:170px"><option value="">All modes</option><option value="FCL">FCL</option><option value="OOG">OOG</option><option value="BB">Breakbulk</option><option value="RORO">RoRo</option><option value="AIR">Air</option><option value="TRUCK">Trucking</option></select></span></h2>
<div class="tbar" style="margin:0 0 10px;gap:8px;flex-wrap:wrap"><p class="hint" id="c-pref-note" style="margin:0;flex:1;min-width:260px"></p><button class="btn" data-act="c-showall">Show all</button><button class="btn" data-act="c-hideall">Hide all</button><button class="btn" data-act="c-reset">Reset order</button></div>
<div class="tw" style="max-height:560px;overflow:auto"><table class="rp cfgt"><thead><tr><th>Order &amp; show</th><th>Carrier</th><th>Booking desk email(s)</th><th>Channel</th><th>Account code</th><th>Contract / NAC</th><th>Portal URL</th><th></th></tr></thead><tbody id="cbody"></tbody></table></div></section>
<section class="card"><h2><span class="num">＋</span>Add a shipping line / airline</h2><div class="g g4">
<label class="f"><span>Name<b>*</b></span><input id="nc-name" placeholder="e.g. Tropical Shipping"></label><label class="f"><span>Full name</span><input id="nc-full" placeholder="Tropical Shipping & Construction Co."></label>
<label class="f"><span>Booking desk email</span><input id="nc-email" placeholder="bookings@…"></label><label class="f"><span>Channel</span><select id="nc-ch">{ch_opts}</select></label></div>
<div class="tbar" style="margin:8px 0 0"><span class="f-label">Modes:</span>{''.join(f'<label class="chk" style="min-height:0"><input type="checkbox" data-ncm value="{k}" {"checked" if k == "FCL" else ""}><span>{t}</span></label>' for k, t in [('FCL', 'FCL'), ('OOG', 'OOG'), ('BB', 'Breakbulk'), ('RORO', 'RoRo'), ('AIR', 'Air'), ('TRUCK', 'Trucking')])}<span class="sp"></span><button class="btn btn-p" data-act="c-add">Add carrier</button></div></section>
</section>'''

view_settings = f'''
<section class="view" data-view="settings" hidden>
<div class="vh"><div><h1>Settings &amp; API</h1><p>Company identity (IATA, FMC, SCAC), your contact details, PostgreSQL storage and AI.</p></div></div>
<section class="card"><h2><span class="num">1</span>Company identity shared with carriers</h2><div class="g g4">
{S('Company name', 'company.name')}{S('MGL IATA agent code', 'company.iata', ph='e.g. 01-1 2345/6789', hint='Shared on booking requests (required by airlines)')}{S('CASS no. (air)', 'company.cass', ph='optional')}{S('FMC OTI licence no.', 'company.fmc', ph='optional')}
{S('Forwarder SCAC', 'company.scac', ph='optional')}{S('Address', 'company.addr', cls='span2')}{S('Phone', 'company.phone')}{S('Email', 'company.email')}</div></section>
<section class="card"><h2><span class="num">2</span>Your contact details (pre-filled on new bookings)</h2><div class="g g3">{S('Name', 'contact.name')}{S('Email', 'contact.email', typ='email')}{S('Phone', 'contact.phone')}</div>
<div class="g g3" style="margin-top:12px">{S('Flag requests without reply after (hours)', 'pendingHours', typ='number', hint='Used by the register and AI insights')}</div></section>
<section class="card"><h2><span class="num">3</span>Data storage — PostgreSQL</h2>
<p class="note"><b>Browser only</b> keeps bookings in this browser. <b>PostgreSQL server</b> saves bookings, carrier replies and carrier connections to the company database (same server and MGL Ref numbering as the Freight Quotation module). Offline changes sync automatically.</p>
<div class="g g4">{S('Storage', 'storage.mode', opts=[('local', 'Browser only'), ('api', 'PostgreSQL server')])}{S('API base URL', 'storage.url', cls='span2', ph='https://quotes.miamigloballines.com')}{S('API key', 'storage.key', typ='password')}{S('Your name (audit trail)', 'storage.user')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-act="st-test">Test connection</button><button class="btn" data-act="st-sync">Reload from server</button><button class="btn" data-act="st-upload">Upload this browser's bookings</button></div></section>
<section class="card"><h2><span class="num">4</span>AI assistant</h2><p class="note">Built-in assistant works offline (reads instructions, suggests carriers from history, checks bookings, builds insights). With PostgreSQL storage on and <code>ANTHROPIC_API_KEY</code> set on the server, AI also writes summaries, improves emails and answers questions. The key never reaches the browser.</p>
<div class="g g3">{S('Custom AI endpoint (optional)', 'ai.endpoint', cls='span2', ph='Blank = PostgreSQL API /api/ai')}{S('Auth header (optional)', 'ai.key')}</div><div style="margin-top:8px"><button class="btn" data-act="ai-test">Test AI</button></div></section>
</section>'''

nav = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}</a>' for k, t in [('booking', 'Booking Request')]) + f'<div class="secnav">{secnav}<div class="prog"><span id="pct">0%</span> complete<div class="bar"><b id="pbar" style="width:0"></b></div></div></div>' + ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}</a>' for k, t in [('register', 'Register & insights'), ('carriers', 'Carrier connections')])
nav2 = f'<a href="#" data-nav="settings">{I["settings"]}Settings &amp; API</a>'

aside = '''<aside class="aside">
<div class="sum"><div class="sum-h"><small id="sum-mode">Booking</small><div class="route"><span id="s-from">Origin</span><em>→</em><span id="s-to">Destination</span></div></div>
<div class="sum-b"><div id="s-rows"></div><div class="lbl-s">Sending to</div><div class="chips" id="chips"></div><button class="btn btn-p" style="width:100%" data-act="send">Review &amp; send to carriers</button></div></div>
<div class="ai"><h3><span class="spark">✦</span> AI Assistant <span class="pill aimode">Built-in</span></h3><p class="d">Suggestions only — you stay in control.</p>
<div class="ai-acts"><button class="btn" data-act="ai-read">📥 Read shipper instructions</button><button class="btn" data-act="ai-carriers">🚢 Suggest carriers</button><button class="btn" data-act="ai-check">🩺 Check booking</button><button class="btn" data-act="ai-email">✉️ Draft carrier email</button></div>
<form class="ai-ask" id="ai-ask"><input placeholder="Ask about this booking…" id="ai-q"><button class="btn btn-s" type="submit">Ask</button></form><div class="ai-out" id="ai-out"></div></div>
</aside>'''

EXTRA = '''
.modes{grid-template-columns:repeat(6,minmax(0,1fr))}@media(max-width:1000px){.modes{grid-template-columns:repeat(3,1fr)}}
.mode svg{color:inherit}.mode .mtext strong{font-size:13px}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
.main{gap:16px}.view>.main{display:flex;flex-direction:column}
.secnav{display:flex;flex-direction:column;gap:1px;margin:2px 0 8px 14px;border-left:2px solid var(--border);padding-left:6px}
.secnav a{font-size:12.5px;padding:6px 10px}
.secnav i{width:13px;height:13px;border-radius:50%;border:2px solid var(--border);flex:none;display:grid;place-items:center;font-style:normal;font-size:8px;color:#fff}
.secnav i.half{border-color:var(--accent);background:conic-gradient(var(--accent) 50%,transparent 0)}
.secnav i.full{border-color:var(--ok);background:var(--ok)}.secnav i.full::after{content:"✓"}
.secnav .prog{margin-top:8px;font-size:11.5px;color:var(--muted);padding:0 10px}
.bar{height:6px;background:var(--border);border-radius:6px;margin-top:6px;overflow:hidden}.bar b{display:block;height:100%;background:var(--accent);transition:width .3s}
.chip{background:var(--accent-soft);color:var(--accent);font-size:12px;font-weight:600;padding:4px 9px;border-radius:20px}
.chip.st-Sent{background:#EEF4FF;color:#3538CD}.chip.st-Confirmed{background:#DCFAE6;color:var(--ok)}.chip.st-Declined,.chip.st-Cancelled{background:#FEE4E2;color:var(--danger)}.chip.st-Rolled{background:#FEF0C7;color:var(--warn)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 14px}.lbl-s{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:700;margin-top:12px}.muted{color:var(--muted);font-size:13px}
.lt.resp{min-width:1000px;table-layout:auto}
.chan{font-size:11px;font-weight:700;padding:3px 8px;border-radius:12px;background:#F2F4F7;color:#344054;white-space:nowrap}.ch-DCSA,.ch-INTTRA{background:#EEF4FF;color:#3538CD}.ch-SERVER{background:#DCFAE6;color:var(--ok)}
.mgl-preview{white-space:pre-wrap;background:#F7F9FC;border:1px solid var(--border);border-radius:10px;padding:12px;font:12px/1.5 var(--mono);max-height:200px;overflow:auto;margin:0}
.mgl-sub{color:var(--muted);font-size:13px}
.ob-list{display:flex;flex-direction:column;gap:8px}
.ob-row{display:grid;grid-template-columns:minmax(150px,1fr) minmax(200px,1.4fr) auto;gap:10px;align-items:center;border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:#fff}
.ob-row.is-sent{border-color:var(--ok);background:#F6FEF9}.ob-name{display:flex;gap:10px;align-items:center}.ob-name small{display:block;color:var(--muted);font-size:11.5px}
.ob-btns{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}@media(max-width:700px){.ob-row{grid-template-columns:1fr}}
.kpi.warnk{border-color:#F79009;background:#FFFAEB}
.ins{margin:0 0 12px;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:13.5px}
.ai-rep{background:linear-gradient(160deg,#F5F3FF,#fff 50%);border-color:#DDD6FE}
.ai-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.bar2{height:7px;border-radius:7px;background:#EEF1F5;overflow:hidden;min-width:90px;display:inline-block;width:110px;vertical-align:middle;margin-right:6px}.bar2 b{display:block;height:100%;background:var(--accent)}
.cfgt td{vertical-align:middle}.cfgt .tin{min-width:130px}
.sug{cursor:pointer}.sug input{width:16px;height:16px;accent-color:var(--accent);margin-top:2px}
.iata-row{background:#F7F9FC;border:1px dashed var(--border);border-radius:8px;padding:10px 12px}
.ext{display:grid;grid-template-columns:24px 160px 1fr;gap:8px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--border);font-size:13px}.ext input{width:16px;height:16px;accent-color:var(--accent)}.ext span{color:var(--muted)}
pre.code{background:#0F172A;color:#E2E8F0;border-radius:8px;padding:14px;font:12px/1.5 var(--mono);overflow:auto;max-height:420px;margin:0}
.brandlogo{height:40px;width:auto;display:block}
.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}
@media(max-width:900px){.logo .modtag{display:none}.brandlogo{height:32px}}
.card h2 .spark{background:#EDE9FE;color:#7C3AED}
.f-label{font-size:12.5px;font-weight:600}
.nav,.aside{top:84px}.aside{overflow-x:hidden}.ai-acts .btn{white-space:normal;text-align:left;line-height:1.25}.kpis{grid-template-columns:repeat(auto-fit,minmax(128px,1fr))}.rp.sm{min-width:0}.aside{max-height:calc(100vh - 100px)}.card{scroll-margin-top:96px}
'''

body = f'''<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="booking" aria-label="Miami Global Lines — Booking"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Booking<br>Module</span></a>
<div class="refchip"><div><small>MGL Ref</small><strong id="refv">—</strong></div><button data-act="copyref" title="Copy MGL Ref">Copy</button></div>
<div class="search"><input id="openref" list="reflist" placeholder="Open booking — MGL Ref, shipper or port…" aria-label="Open booking"></div>
<span class="sp"></span><span class="saved" id="saved"></span><button class="btn btn-p" data-act="new">＋ New booking</button></header></div>
<div class="layout"><nav class="nav"><div class="grp">Booking module</div>{nav}<div class="grp">Admin</div>{nav2}</nav>
<main class="main">{view_booking}{view_register}{view_carriers}{view_settings}</main>{aside}</div>
<datalist id="reflist"></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Booking — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{BASE}
{SHELL}
{EXTRA}</style></head><body>{body}
<script>{LOCPICK}</script>
<script>{CORE}</script>
<script>{APP}</script></body></html>'''
os.makedirs('out', exist_ok=True)
open('out/MGL-Booking.html', 'w').write(html)
print('ok', len(html))
