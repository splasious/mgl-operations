"""Shipment Tracking module page → server/public/tracking.html
Milestones for every confirmed sea booking, from the empty container leaving the depot until it is back at the line's yard.
Updates come from MGL's own records (Booking, Dock Receipt), from staff and from carrier track & trace APIs (server/tracking.js)."""
import os as _os, re, json
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
SHELL = open(ROOT + 'shared/quote.css', encoding='utf8').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
FFLATE = open(ROOT + 'node_modules/fflate/umd/index.js', encoding='utf8').read()
XLSX = open(ROOT + 'shared/xlsx.js', encoding='utf8').read()
LOCPICK = open(ROOT + 'shared/locpick.js', encoding='utf8').read()

# ocean carriers from Booking (same ids, so the track & trace settings in API & Integrations match)
b = open(ROOT + 'modules/booking/core.js', encoding='utf8').read()
CARRIERS = [{'id': i, 'name': n, 'full': f} for i, n, f, m in re.findall(r"C\('([a-z0-9-]+)', '([^']+)', '([^']+)', (SEA|\[[^\]]*\])\)", b[b.index('const CARRIERS = ['):b.index('const MODES')]) if 'SEA' in m or 'FCL' in m]
assert len(CARRIERS) > 12, len(CARRIERS)
DATA = json.dumps({'carriers': CARRIERS}).replace('<', '\\u003c')

def ico(d, s=17): return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'ship': ico('<path d="M3 17l2 4h14l2-4H3zM6 17V9h12v8M9 9V5h6v4"/>'),
     'alert': ico('<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>'),
     'done': ico('<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>'),
     'mail': ico('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
     'plus': ico('<path d="M12 5v14M5 12h14"/>')}

nav = f'''<nav class="nav"><div class="grp">Shipment Tracking</div>
<a href="#board" data-v="board">{I['ship']}Active shipments<span class="cnt" id="n-act"></span></a>
<a href="#attention" data-v="attention">{I['alert']}Needs attention<span class="cnt warn" id="n-att"></span></a>
<a href="#closed" data-v="closed">{I['done']}Completed &amp; stopped</a>
<div class="grp">Settings</div>
<a href="#emails" data-v="emails">{I['mail']}Customer emails</a>
<div class="navx"><button class="btn btn-p" data-act="track-new">{I['plus']}Track a shipment</button></div></nav>'''

EXTRA = '''
.layout{grid-template-columns:210px minmax(0,1fr)}.aside{display:none}@media(max-width:860px){.layout{grid-template-columns:1fr}}.brandlogo{height:40px}
.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}
.who{display:flex;flex-direction:column;line-height:1.2;text-align:right}.who small{color:var(--muted);font-size:11.5px}
.nav .cnt:empty{display:none}.nav .cnt.warn{background:#FFFAEB;color:var(--warn)}.navx{padding:14px 10px 4px}.navx .btn{width:100%;justify-content:center;display:inline-flex;align-items:center;gap:6px}
[hidden]{display:none!important}
.sm{font-size:11.5px;color:var(--muted);display:block;line-height:1.35}.sm.in{display:inline}.mono{font-family:var(--mono)}
.code{font-family:var(--mono);font-size:11.5px;font-weight:700;color:var(--accent);background:var(--accent-soft);border-radius:5px;padding:1px 6px;white-space:nowrap}
.ok-t{color:var(--ok);font-weight:600}.warn-t{color:var(--warn);font-weight:600;font-style:normal}.bad-t{color:var(--danger);font-weight:600}
.pill{margin-left:0;white-space:nowrap;display:inline-flex;align-items:center;gap:3px}.pill i{font-style:normal}
.kpis{margin-bottom:16px}.kpi .sm{margin-top:2px}.kpi.hot{border-color:#FDA29B;background:#FFFBFA}.kpi.hot strong{color:var(--danger)}
button.kpi{font:inherit;text-align:left;cursor:pointer;color:inherit}button.kpi:hover{border-color:var(--accent)}
table.lt{width:100%;border-collapse:collapse;table-layout:auto}.lt td{padding:9px 8px;vertical-align:top;border-top:1px solid #EEF1F5}.lt th{white-space:nowrap;text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);padding:8px;font-weight:600}
.lt td.n,.lt th.n{text-align:right}.lt td.c,.lt th.c{text-align:center}.lt.brd{min-width:980px}.lt.brd td.n{white-space:nowrap}.lt.brd td.n .sm{white-space:nowrap}.lt.brd tbody tr{cursor:pointer}.lt.brd tbody tr:hover td,.lt.brd tbody tr:focus-visible td{background:#F7F9FC}
.lt.brd tbody tr:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
table.lt.mini{min-width:0}.lt.brd td:first-child b,.lt .nw{white-space:nowrap}.lt.mini td{padding:6px 8px;font-size:13px;vertical-align:middle}
.lt.evl{min-width:760px}.lt.evl td{font-size:13px}.lt.evl tr.dup td{opacity:.5}.lt.evl tr.est td:first-child{font-style:italic}
.mtag{font-size:10.5px;font-weight:700;border:1px solid var(--border);border-radius:4px;padding:0 4px;color:var(--muted)}
.srct{font-size:10.5px;font-weight:600;color:#475467;background:#F2F4F7;border-radius:4px;padding:1px 5px;white-space:nowrap;font-style:normal}.srct.carrier{background:#EEF4FF;color:#005AAA}.srct.manual{background:#FEF0C7;color:#93370D}
.mailon{color:var(--accent);display:inline-flex;align-items:center;gap:3px;font-size:12px;font-weight:600}
.vh-s{position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.msw{display:flex;flex-direction:column;gap:4px}.msl{font-size:11.5px;font-weight:600;color:var(--text)}
.ms{display:flex;align-items:center;list-style:none;margin:0;padding:0}
.ms li{width:12px;height:12px;border-radius:50%;border:2px solid #C4CAD4;background:#fff;flex:none;position:relative}
.ms li+li{margin-left:8px}.ms li+li::before{content:'';position:absolute;right:calc(100% + 2px);top:50%;width:8px;height:2px;background:#D6DBE3;transform:translateY(-50%)}
.ms li.d{background:var(--accent);border-color:var(--accent)}.ms li.d::before,.ms li.p::before{background:var(--accent)!important}
.ms li.p{border-color:var(--accent);background:linear-gradient(90deg,var(--accent) 50%,#fff 50%)}
.ms li.n{border-color:var(--accent);box-shadow:0 0 0 3px var(--ring)}.ms li.x{border-color:var(--danger);background:var(--danger)}
.tk-att{display:flex;gap:14px;padding:14px 0;border-top:1px solid #EEF1F5}.tk-att:first-child{border-top:0;padding-top:0}
.atti{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-weight:700;flex:none}.tk-att.high .atti{background:#FEE4E2;color:var(--danger)}.tk-att.med .atti{background:#FEF0C7;color:var(--warn)}.tk-att.low .atti{background:#F2F4F7;color:#475467}
.tk-att.done{opacity:.6}.attb{flex:1;min-width:0}.atth{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.atth .mono{font-size:12.5px;color:var(--accent);font-weight:600}.attb p{margin:4px 0 10px;color:#344054;font-size:13.5px}
.lks{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px;margin-bottom:16px}
.lk{display:flex;flex-direction:column;gap:3px;background:#fff;border:1px solid var(--border);border-radius:9px;padding:9px 11px;text-decoration:none;color:var(--text);min-width:0}.lk:hover{border-color:var(--accent)}
.lk small{font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);font-weight:700}.lk b{font-size:12.5px;font-family:var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lk .pill{align-self:flex-start}
.tk-route{display:flex;align-items:stretch;gap:0;flex-wrap:nowrap;margin-bottom:22px}
.port{border:1px solid var(--border);border-radius:10px;padding:10px 12px;flex:1 1 0;min-width:0;max-width:240px;display:flex;flex-direction:column;gap:2px;background:#fff}
.port small{font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);font-weight:700}.port b{font-size:15px;overflow-wrap:anywhere}.port .code{align-self:flex-start}.port span{font-size:12.5px;color:#344054;margin-top:2px}
.port.done{border-color:#ABEFC6;background:#F6FEF9}.port.now{border-color:var(--accent);box-shadow:0 0 0 3px var(--ring)}.port.late{border-color:#FEC84B;background:#FFFCF5}.port.inl{border-style:dashed;background:#FAFBFC}
.leg{flex:0 1 120px;min-width:34px;display:flex;align-items:center;justify-content:center;position:relative;padding:0 10px}
.leg::before{content:'';position:absolute;left:0;right:0;top:50%;height:3px;background:var(--accent);border-radius:2px}.leg.todo::before{background:repeating-linear-gradient(90deg,#98A2B3 0 6px,transparent 6px 11px)}
.leg span{position:relative;background:#fff;padding:2px 8px;font-size:12px;font-weight:600;border-radius:999px;border:1px solid var(--border);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.tk-big{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(var(--n,9),minmax(0,1fr));gap:0}
.tk-big li{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;gap:3px;padding:0 4px}
.tk-big li::before{content:'';position:absolute;top:13px;left:-50%;right:50%;height:3px;background:#D6DBE3;z-index:0}.tk-big li:first-child::before{display:none}
.tk-big li.d::before,.tk-big li.p::before,.tk-big li.n::before{background:var(--accent)}
.tk-big i{position:relative;z-index:1;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-weight:700;font-size:12px;background:#fff;border:2px solid #C4CAD4;color:#fff}
.tk-big li.d i{background:var(--accent);border-color:var(--accent)}.tk-big li.p i{background:var(--accent-soft);border-color:var(--accent);color:var(--accent);font-size:10.5px}
.tk-big li.n i{border-color:var(--accent);box-shadow:0 0 0 4px var(--ring)}
.tk-big b{font-size:12.5px;line-height:1.2}.tk-big span{font-size:11.5px;color:var(--muted)}.tk-big span.est{font-style:italic}
.det{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(290px,1fr);gap:16px;align-items:start}.side{display:flex;flex-direction:column;gap:16px}.mainc{display:flex;flex-direction:column;gap:16px;min-width:0}
.card>h2 svg{color:var(--accent)}
.tl{list-style:none;margin:0;padding:0}.tl li{display:flex;gap:12px;position:relative;padding-bottom:16px}
.tl li::before{content:'';position:absolute;left:8px;top:18px;bottom:-2px;width:2px;background:#D6DBE3}.tl li:last-child::before{display:none}.tl li.d::before{background:var(--accent)}
.tld{width:18px;height:18px;border-radius:50%;border:2px solid #C4CAD4;background:#fff;flex:none;margin-top:1px;position:relative;z-index:1}
.tl li.d .tld{background:var(--accent);border-color:var(--accent)}.tl li.n .tld{border-color:var(--accent);box-shadow:0 0 0 4px var(--ring)}.tl li.x .tld{background:var(--danger);border-color:var(--danger)}.tl li.o .tld{border-style:dashed}
.tl li.e .tld{width:12px;height:12px;margin:4px 3px 0}
.tlb{flex:1;min-width:0}.tlh{display:flex;justify-content:space-between;gap:8px;align-items:center}.tl li.o .tlh b,.tl li.o .tlw{color:var(--muted);font-weight:500}
.tlw{font-size:13px;margin-top:2px}.tln{font-size:12.5px;color:#344054;margin-top:4px;background:#F7F9FC;border:1px solid #EEF1F5;border-radius:6px;padding:4px 8px}
.sw{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;text-transform:none;letter-spacing:0;color:var(--text)}.sw input{position:absolute;opacity:0;width:1px;height:1px}.sw span{width:34px;height:20px;border-radius:999px;background:#D0D5DD;position:relative;transition:.15s;flex:none}
.sw span::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:.15s}.sw input:checked+span{background:var(--accent)}.sw input:checked+span::after{left:16px}.sw input:focus-visible+span{box-shadow:0 0 0 3px var(--ring)}
.tk-sub{font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:10px 0 4px}
.chk.sm2{min-height:30px;font-size:13px}.chk .hint{font-style:normal}
.sent{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;font-size:13px}.sent a,.sent button.lnk{color:var(--accent)}
button.lnk{background:none;border:0;padding:0;font:inherit;color:var(--accent);cursor:pointer;text-decoration:underline}
.mail{background:#fff;border:1px solid var(--border);border-radius:8px;padding:18px 20px;font-size:14px;line-height:1.55;color:#1A2233;white-space:pre-wrap;font-family:var(--font)}
.mailmeta{background:#F7F9FC;border-radius:8px;padding:10px 14px;font-size:13px;margin-bottom:12px;display:flex;flex-direction:column;gap:3px}.mailmeta span{display:inline-block;width:64px;color:var(--muted)}
.kv2{display:grid;grid-template-columns:130px minmax(0,1fr);gap:6px 12px;font-size:13px}.kv2 span{color:var(--muted)}.kv2 b{font-weight:600;overflow-wrap:anywhere}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px}.g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 12px}.full{grid-column:1/-1}
.ctrs{display:flex;flex-wrap:wrap;gap:6px}.ctr{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border);border-radius:8px;padding:5px 8px;font-size:12.5px;background:#fff}
.ctr b{font-family:var(--mono)}.ctr .x{border:0;background:none;color:var(--muted);cursor:pointer;font-size:13px;padding:0 2px}.ctr .x:hover{color:var(--danger)}
.dlg{width:min(720px,100%)}.dlg-b{max-height:72vh;overflow:auto}
.empty{padding:28px 12px;text-align:center;color:var(--muted)}
.note{background:var(--accent-soft);border:1px solid #B7CDE6;border-radius:10px;padding:10px 14px;font-size:13px;margin-bottom:14px}.note.warn{background:#FFFCF5;border-color:#FEDF89}
.hdr-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.tabs{margin-bottom:14px;max-width:100%;overflow-x:auto}.tabs button{white-space:nowrap}
@media(max-width:1100px){.det{grid-template-columns:minmax(0,1fr)}.tk-big{grid-template-columns:repeat(5,minmax(0,1fr));row-gap:14px}}
@media(max-width:760px){.tk-route{flex-direction:column}.port{max-width:none}.leg{min-height:38px}.leg::before{left:50%;right:auto;top:0;bottom:0;width:3px;height:auto}
.tk-big{grid-template-columns:repeat(3,minmax(0,1fr))}.tk-big li::before{display:none}.seg{flex-wrap:wrap}.g2,.g3{grid-template-columns:minmax(0,1fr)}.kv2{grid-template-columns:110px minmax(0,1fr)}
.vh .hdr-acts{width:100%}}
'''

v_board = '''<section class="view" data-view="board">
<div class="vh"><div><h1>Active shipments</h1><p>Every confirmed sea booking, from the empty container leaving the depot until it is back at the line's yard. Updates come from the carriers, from Booking and Dock Receipt, and from staff.</p></div>
<div class="hdr-acts"><button class="btn" data-act="export">Export to Excel</button><button class="btn btn-p" data-act="track-new">＋ Track a shipment</button></div></div>
<div class="kpis" id="b-kpis"></div>
<section class="card">
<div class="tbar"><input class="tin" id="b-q" placeholder="MGL ref, booking no., B/L, container, customer, vessel…" style="max-width:320px;text-align:left" aria-label="Search shipments">
<select class="tin" id="b-cus" style="max-width:190px" aria-label="Customer"></select><select class="tin" id="b-car" style="max-width:160px" aria-label="Carrier"></select><select class="tin" id="b-mode" style="max-width:130px" aria-label="Mode"></select>
<span class="sp"></span><div class="seg" id="b-seg" role="group" aria-label="Show"></div></div>
<div class="tw" style="border:0" id="b-out"><div class="empty">Loading…</div></div>
<p class="hint" style="margin:12px 0 0" id="b-legend"></p>
</section></section>'''

v_att = '''<section class="view" data-view="attention" hidden>
<div class="vh"><div><h1>Needs attention</h1><p>Only the shipments someone has to act on: rolled bookings, cut-offs, late departures or arrivals, demurrage and detention risks, failed carrier checks. Each item clears itself when the next update arrives, or when you press "Handled".</p></div>
<label class="chk" style="align-self:center"><input type="checkbox" id="a-all"><span>Show handled items</span></label></div>
<section class="card" id="a-out"><div class="empty">Loading…</div></section></section>'''

v_closed = '''<section class="view" data-view="closed" hidden>
<div class="vh"><div><h1>Completed &amp; stopped</h1><p>A shipment is completed when every container is back at the line's yard (or the cargo is delivered), or 45 days after arrival with no news. Stopped: the booking was cancelled, or someone stopped it.</p></div>
<div class="seg" id="c-seg" role="group" aria-label="Show"><button class="on" data-cs="completed">Completed</button><button data-cs="stopped">Stopped</button></div></div>
<section class="card"><div class="tbar"><input class="tin" id="c-q" placeholder="MGL ref, booking no., container, customer…" style="max-width:320px;text-align:left" aria-label="Search"></div>
<div class="tw" style="border:0" id="c-out"><div class="empty">Loading…</div></div></section></section>'''

v_ship = '''<section class="view" data-view="ship" hidden><div id="d-out"><div class="empty">Loading…</div></div></section>'''

v_emails = '''<section class="view" data-view="emails" hidden>
<div class="vh"><div><h1>Customer emails</h1><p>Each customer's tracking emails: who receives them and for which updates. New shipments of the customer use these settings; a shipment can still be changed on its own page. Emails are off until they are turned on here or on a shipment.</p></div></div>
<div id="e-ready"></div>
<section class="card"><div class="tbar"><input class="tin" id="e-q" placeholder="Search customer…" style="max-width:300px;text-align:left" aria-label="Search customer"><span class="sp"></span><span class="hint" id="e-count"></span></div>
<div class="tw" style="border:0" id="e-out"><div class="empty">Loading…</div></div></section></section>'''

page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shipment Tracking — MGL Operations</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}{EXTRA}</style></head><body>
<div class="sticky"><header class="top"><a class="logo" href="/"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Shipment<br>Tracking</span></a><span class="sp"></span><div class="who" id="who"></div></header></div>
<div class="layout">{nav}<main class="main" id="main">{v_board}{v_att}{v_closed}{v_ship}{v_emails}</main></div>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true" aria-labelledby="m-t"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>
<script>{FFLATE}</script><script>{XLSX}</script><script>{LOCPICK}</script><script>window.MGL_DATA={DATA};</script><script>{open('app.js', encoding='utf8').read()}</script></body></html>'''
open(ROOT + 'server/public/tracking.html', 'w', encoding='utf8').write(page)
print('ok', len(page), len(CARRIERS), 'carriers')
