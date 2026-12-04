"""Rate Search & History module page → server/public/rates.html
One shared rate library for every MGL team (USD): contract rate sheets, carrier spot quotes and past MGL quotes.
Everyone signed in can search and add rates; the server keeps the data (server/rates.js)."""
import os as _os, re, json
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
SHELL = open(ROOT + 'shared/quote.css', encoding='utf8').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
FFLATE = open(ROOT + 'node_modules/fflate/umd/index.js', encoding='utf8').read()
XLSX = open(ROOT + 'shared/xlsx.js', encoding='utf8').read()
LOCPICK = open(ROOT + 'shared/locpick.js', encoding='utf8').read()

# ocean carriers from Booking (same ids, so a carrier's portal link set in Booking shows here too) and charge names from Quotation
b = open(ROOT + 'modules/booking/core.js', encoding='utf8').read()
CARRIERS = [{'id': i, 'name': n, 'full': f} for i, n, f, m in re.findall(r"C\('([a-z0-9-]+)', '([^']+)', '([^']+)', (SEA|\[[^\]]*\])\)", b[b.index('const CARRIERS = ['):b.index('const MODES')]) if 'SEA' in m or 'FCL' in m]
q = open(ROOT + 'modules/quotation/app.js', encoding='utf8').read()
CHARGES = {c: n for c, s, n in re.findall(r"\['([A-Z0-9_-]+)', '([OFDX])', '([^']+)'", q[q.index('const CC = ['):q.index('const CCM')])}
assert len(CARRIERS) > 12 and len(CHARGES) > 20, (len(CARRIERS), len(CHARGES))
DATA = json.dumps({'carriers': CARRIERS, 'charges': CHARGES}).replace('<', '\\u003c')

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'search': ico('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
     'history': ico('<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>'),
     'library': ico('<path d="M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM8 7h6M8 11h6"/>'),
     'upload': ico('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
     'spot': ico('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
     'expiring': ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')}

nav = f'''<nav class="nav"><div class="grp">Rate Search &amp; History</div>
<a href="#search" data-v="search">{I['search']}Search rates</a>
<a href="#history" data-v="history">{I['history']}Rate history</a>
<a href="#library" data-v="library">{I['library']}Rate library<span class="cnt" id="n-lib"></span></a>
<a href="#expiring" data-v="expiring">{I['expiring']}Expiring soon<span class="cnt warn" id="n-exp"></span></a>
<div class="grp">Add rates</div>
<a href="#upload" data-v="upload">{I['upload']}Upload contract sheet</a>
<a href="#spot" data-v="spot">{I['spot']}Save a spot rate</a></nav>'''

EXTRA = '''
.layout{grid-template-columns:210px minmax(0,1fr)}.aside{display:none}@media(max-width:860px){.layout{grid-template-columns:1fr}}.brandlogo{height:40px}
.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}
.who{display:flex;flex-direction:column;line-height:1.2;text-align:right}.who small{color:var(--muted);font-size:11.5px}
.nav .cnt:empty{display:none}.nav .cnt.warn{background:#FFFAEB;color:var(--warn)}
.sf{display:grid;grid-template-columns:1.4fr 1.4fr .9fr .9fr auto;gap:12px;align-items:end}.sf.s{grid-template-columns:repeat(4,minmax(0,1fr))}.sf.s .go{justify-self:start;min-width:120px}
.forq{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--accent-soft);border:1px solid #B7CDE6;border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:13.5px}.forq .sp{flex:1}
.inl{display:block;font-size:12.5px;min-width:170px}.inl .sm{display:block}th.inl-h{min-width:180px;white-space:nowrap}#s-res .lt{table-layout:auto}#s-res .carbtn+.sm{white-space:nowrap}.sf.h{grid-template-columns:1.4fr 1.4fr .9fr auto}@media(max-width:1000px){.sf,.sf.h{grid-template-columns:1fr 1fr}}
.lane{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 14px;font-size:13px;color:var(--muted)}.lane b{color:var(--text)}
.code{font-family:var(--mono);font-size:11.5px;font-weight:700;color:var(--accent);background:var(--accent-soft);border-radius:5px;padding:1px 6px;white-space:nowrap}
.srcp{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;white-space:nowrap}
.srcp.contract{background:#EEF4FF;color:#005AAA}.srcp.spot{background:#FEF0C7;color:#93370D}.srcp.history{background:#F2F4F7;color:#475467}
tr.best td{background:#F6FEF9}tr.best .allin{color:var(--ok)}tr.exp td{opacity:.62}
.allin{font-family:var(--mono);font-weight:700;font-size:14px;white-space:nowrap}
.sm{font-size:11.5px;color:var(--muted);display:block;line-height:1.3}
.selbar{position:sticky;bottom:0;display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#0F1E3D;color:#fff;border-radius:10px;padding:10px 14px;margin-top:12px;box-shadow:0 8px 24px rgba(15,30,61,.25);z-index:5}
.selbar .sp{flex:1}.selbar .btn{background:#fff;color:#0F1E3D;border-color:#fff}.selbar .btn-g{background:transparent;color:#fff;border-color:rgba(255,255,255,.4)}
.steps{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}.step{display:flex;align-items:center;gap:8px;border:1px solid var(--border);border-radius:999px;padding:6px 12px 6px 6px;font-size:12.5px;color:var(--muted);background:#fff}
.step i{font-style:normal;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:#F2F4F7;font-weight:700;font-size:12px}.step.done i{background:var(--ok);color:#fff}.step.on{border-color:var(--accent);color:var(--accent);font-weight:600}.step.on i{background:var(--accent);color:#fff}
.drop{display:block;border:2px dashed #84ADFF;background:#F5F8FF;border-radius:12px;padding:22px;text-align:center;color:var(--muted);font-size:13.5px;cursor:pointer}.drop b{color:var(--accent)}.drop.over{background:#EEF4FF;border-color:var(--accent)}
.drop input{display:none}.drop img{max-width:100%;max-height:160px;border-radius:8px;margin-top:8px;border:1px solid var(--border)}
.ok-t{color:var(--ok);font-weight:600}.warn-t{color:var(--warn);font-weight:600}.bad-t{color:var(--danger);font-weight:600}
.carriers{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.cl{display:flex;align-items:center;justify-content:space-between;gap:6px;border:1px solid var(--border);border-radius:8px;padding:9px 11px;background:#fff;font-weight:600;font-size:13px;text-decoration:none;color:var(--text)}.cl span{color:var(--accent);font-size:12px}.cl:hover{border-color:var(--accent)}
.paste{min-height:150px!important;font-family:var(--mono);font-size:12px}
table.lt.bk{table-layout:auto;min-width:0}table.lt.bkv{min-width:0}.bk td{padding:6px}.bk th.bk-c{min-width:300px}.bk th.bk-s{width:140px}.bk th.bk-e{width:132px;min-width:118px}.bk th.bk-x{width:40px}
.bk .bkc{display:flex;gap:6px}.bk .bkc input:first-child{width:86px;flex:none}.bk input.amt{text-align:right}.bk .eqh{display:flex;gap:4px;align-items:center;justify-content:flex-end}.bk .eqh select{width:92px}
.bk tfoot td{border-top:1px solid var(--border);color:var(--muted);font-size:13px}.bk tfoot tr.bka td{color:var(--text);font-weight:700;font-size:14px;border-top:2px solid var(--border)}
.bkv{margin:2px 0}.bkv td{padding:4px 8px;font-size:13px}.bkv tr.bks td{background:#F7F9FC;font-weight:600;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.03em}.bkv tfoot td{border-top:2px solid var(--border)}
@media(max-width:860px){.bk th.bk-c{min-width:190px}.bk th.bk-s{width:112px}.bk .bkc input:first-child{width:68px}.kv2{grid-template-columns:110px minmax(0,1fr)}}
label.f i.optl{font-style:normal;font-weight:400;color:var(--muted);text-transform:none;letter-spacing:0}
.g2c{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}.g2c.up{grid-template-columns:minmax(320px,1fr) 1.7fr}@media(max-width:1000px){.g2c,.g2c.up{grid-template-columns:1fr}}
table.lt{width:100%;border-collapse:collapse}.lt .pill{white-space:nowrap}.lt td{padding:8px;vertical-align:middle}.lt th{white-space:nowrap}.lt td.n,.lt th.n{text-align:right}
.lt select.tin,.lt input.tin{text-align:left;width:100%}.scroll{max-height:460px;overflow:auto}
.empty{padding:28px 12px;text-align:center;color:var(--muted)}
.carbtn{background:none;border:0;padding:0;font:inherit;font-weight:700;color:var(--text);cursor:pointer;text-align:left}.carbtn:hover{color:var(--accent);text-decoration:underline}
.chart{position:relative}.chart svg{display:block;width:100%;height:auto;overflow:visible}.chart .tip{position:absolute;pointer-events:none;background:#fff;border:1px solid var(--border);border-radius:8px;box-shadow:0 8px 24px rgba(15,30,61,.14);padding:8px 10px;font-size:12px;min-width:170px;z-index:3}
.chart .tip b{display:block;font-family:var(--mono);font-size:14px}.chart .tip i{display:inline-block;width:12px;height:2px;vertical-align:middle;margin-right:6px}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12.5px;color:var(--text);margin:0 0 8px}.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:10px;height:10px;border-radius:50%}
.hit{fill:transparent;cursor:pointer}.hit:focus{outline:none}.hit:focus+circle,.hit:hover+circle{stroke:#101828;stroke-width:2}
.dlg{width:min(980px,100%)}.dlg-b{max-height:70vh;overflow:auto}.rowsur{display:flex;gap:6px;flex-wrap:wrap}
.kv2{display:grid;grid-template-columns:170px minmax(0,1fr);gap:6px 14px;font-size:13px}.kv2 span{color:var(--muted)}
'''

v_search = f'''<section class="view" data-view="search">
<div class="vh"><div><h1>Search rates</h1><p>Contract rates, saved spot rates and past MGL quotes — one shared library for every MGL team. All amounts in USD.</p></div></div>
<div class="forq" id="s-for" hidden></div>
<section class="card"><form class="sf s" id="s-form" autocomplete="off">
<label class="f"><span>Place of receipt <small class="hint">optional</small></span><input id="s-por" placeholder="Inland origin — e.g. Chicago"></label>
<label class="f"><span>Origin port (POL)</span><input id="s-pol" placeholder="e.g. Newark — or US for every US port"></label>
<label class="f"><span>Destination port (POD)</span><input id="s-pod" placeholder="e.g. Jebel Ali — or a country code"></label>
<label class="f"><span>Final delivery <small class="hint">optional</small></span><input id="s-fnd" placeholder="Inland destination — e.g. Dubai"></label>
<label class="f"><span>Equipment</span><select id="s-eq"></select></label>
<label class="f"><span>Cargo ready</span><input type="date" id="s-date"></label>
<button class="btn btn-p go" style="min-height:38px" type="submit">Search</button></form>
<div class="tbar" style="margin:12px 0 0"><label class="chk" style="min-height:auto"><input type="checkbox" data-k="contract" checked><span>Contract</span></label><label class="chk" style="min-height:auto"><input type="checkbox" data-k="spot" checked><span>Spot</span></label><label class="chk" style="min-height:auto"><input type="checkbox" data-k="history" checked><span>Past MGL rates (12 months)</span></label><label class="chk" style="min-height:auto"><input type="checkbox" id="s-expired"><span>Show expired</span></label><span class="sp"></span><span class="hint">Tip: type a country code (e.g. <b>US</b>) as origin to search every US port</span></div></section>
<section class="card" id="s-res"><h2><span class="num">1</span>Rates found <span class="r hint">cheapest all-in first</span></h2><div class="empty">Choose the destination (and the origin, if you know it), then press <b>Search</b>.</div></section>
<section class="card"><h2><span class="num">↗</span>Not in the library? <span class="r hint">open a carrier's website, then save the quote under "Save a spot rate"</span></h2>
<div class="carriers" id="s-links"></div><p class="hint" style="margin-bottom:0">Each carrier's portal address set in Booking → Settings → Carriers is used when there is one.</p></section></section>'''

v_history = '''<section class="view" data-view="history" hidden>
<div class="vh"><div><h1>Rate history</h1><p>How the price on a lane has moved over the last 24 months — contract sheets, spot quotes and past MGL quotes together.</p></div></div>
<section class="card"><form class="sf h" id="h-form" autocomplete="off">
<label class="f"><span>Origin port (POL)</span><input id="h-pol" placeholder="e.g. Savannah — or US"></label>
<label class="f"><span>Destination port (POD)</span><input id="h-pod" placeholder="e.g. Nhava Sheva"></label>
<label class="f"><span>Equipment</span><select id="h-eq"></select></label>
<button class="btn btn-p" style="min-height:38px" type="submit">Show history</button></form></section>
<div id="h-out"></div></section>'''

v_library = '''<section class="view" data-view="library" hidden>
<div class="vh"><div><h1>Rate library</h1><p>Every contract sheet and spot quote saved by both teams. A new amendment marks the earlier version as replaced; its rates stay visible in Rate history.</p></div><div class="tbar" style="margin:0"><button class="btn" data-go="spot">Save a spot rate</button><button class="btn btn-p" data-go="upload">Upload contract sheet</button></div></div>
<section class="card"><div class="tbar"><input class="tin" id="l-q" placeholder="Search carrier, contract no., file, person…" style="max-width:320px;text-align:left"><select class="tin" id="l-st" style="max-width:170px"><option value="">Active only</option><option value="all">Active and replaced</option></select><span class="sp"></span><span class="hint" id="l-count"></span></div>
<div class="tw" style="border:0" id="l-out"><div class="empty">Loading…</div></div></section></section>'''

v_expiring = '''<section class="view" data-view="expiring" hidden>
<div class="vh"><div><h1>Expiring soon</h1><p>Active rates that run out soon, with how often MGL quoted the lane in the last 90 days — ask the carrier for the next amendment in time.</p></div>
<label class="f" style="min-width:170px"><span>Ending within</span><select id="e-days"><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label></div>
<section class="card" id="e-out"><div class="empty">Loading…</div></section></section>'''

v_upload = '''<section class="view" data-view="upload" hidden>
<div class="vh"><div><h1>Upload contract sheet</h1><p>Excel or CSV works best — columns are matched automatically. PDF and photos also work: the AI assistant reads them (about 10 pages at a time).</p></div><button class="btn" data-act="u-reset">Start again</button></div>
<div class="steps" id="u-steps"></div><div id="u-out"></div></section>'''

v_spot = '''<section class="view" data-view="spot" hidden>
<div class="vh"><div><h1>Save a spot rate</h1><p>Found a good rate on a carrier's website? Save it here in seconds — the other office sees it straight away.</p></div></div>
<div class="g2c"><section class="card"><h2><span class="num">1</span>Paste or attach the quote <span class="r hint">optional</span></h2>
<label class="drop" id="sp-drop"><input type="file" id="sp-file" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/*"><b>Paste a screenshot (Ctrl+V)</b> or drop a PDF / image here<br><span class="hint">or click to choose a file · up to 4 MB</span><span id="sp-prev"></span></label>
<label class="f" style="margin-top:12px"><span>…or paste the quote text</span><textarea class="tin paste" id="sp-text" placeholder="Copy the rate from the carrier's page or email and paste it here"></textarea></label>
<div class="tbar" style="margin:12px 0 0"><span class="sp"></span><button class="btn btn-p" data-act="sp-ai">✦ Read with AI</button></div>
<p class="hint" style="margin-bottom:0">No AI, or a quick rate by phone? Fill in steps 2 and 3 by hand — same result.</p></section>
<section class="card" id="sp-form"></section></div>
<section class="card" id="sp-bk" style="margin-top:16px"></section></section>'''

page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rate Search &amp; History — MGL Operations</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}{EXTRA}</style></head><body>
<div class="sticky"><header class="top"><a class="logo" href="/"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">Rate Search<br>&amp; History</span></a><span class="sp"></span><div class="who" id="who"></div></header></div>
<div class="layout">{nav}<main class="main" id="main">{v_search}{v_history}{v_library}{v_expiring}{v_upload}{v_spot}</main></div>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>
<script>{FFLATE}</script><script>{XLSX}</script><script>{LOCPICK}</script><script>window.MGL_DATA={DATA};</script><script>{open('app.js', encoding='utf8').read()}</script></body></html>'''
open(ROOT + 'server/public/rates.html', 'w', encoding='utf8').write(page)
print('ok', len(page), len(CARRIERS), 'carriers', len(CHARGES), 'charge names')
