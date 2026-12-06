"""AES / ITN module page → server/public/aes.html
Electronic Export Information (EEI) for every export: prepared from Booking, Dock Receipt, B/L and CRM in the order of
ACE AESDirect, checked by a second person, sent (keyed into ACE, or through an AES provider's API), and the ITN written
back to the dock receipt and the House B/L. Server: server/aes.js · rules shared with the server: server/aes-rules.js."""
import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
HERE = _os.path.dirname(_os.path.abspath(__file__)) + '/'
SHELL = open(ROOT + 'shared/quote.css', encoding='utf8').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
RULES = open(ROOT + 'server/aes-rules.js', encoding='utf8').read()   # the same checks the server runs, live while typing
CSS = open(HERE + 'aes.css', encoding='utf8').read()
JS = open(HERE + 'app.js', encoding='utf8').read()
assert '</script' not in RULES.lower() and '</script' not in JS.lower()

def ico(d, s=17): return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'list': ico('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
     'alert': ico('<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>'),
     'todo': ico('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12h8M12 8v8"/>'),
     'shield': ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
     'gear': ico('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
     'map': ico('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>'),
     'plus': ico('<path d="M12 5v14M5 12h14"/>')}

nav = f'''<nav class="nav"><div class="grp">AES / ITN</div>
<a href="#register" data-v="register">{I['list']}Filing register<span class="cnt" id="n-reg"></span></a>
<a href="#attention" data-v="attention">{I['alert']}Needs attention<span class="cnt warn" id="n-att"></span></a>
<a href="#prepare" data-v="prepare">{I['todo']}To prepare<span class="cnt" id="n-prep"></span></a>
<div class="grp">Records</div>
<a href="#poa" data-v="poa">{I['shield']}Authorizations (POA)</a>
<div class="grp">Settings</div>
<a href="#settings" data-v="settings">{I['gear']}Settings &amp; connection</a>
<div class="grp">Reference</div>
<a href="#rules" data-v="rules">{I['map']}Rules &amp; deadlines</a>
<div class="navx"><button class="btn btn-p" data-act="new">{I['plus']}New filing</button></div></nav>'''

v_reg = '''<section class="view" data-view="register">
<div class="vh"><div><h1>Filing register</h1><p>Every EEI filing: still to send, waiting for AES, accepted with an ITN, or exempt with a NOEEI legend — the ones to act on first, sorted by the deadline.</p></div>
<div class="hdr-acts"><button class="btn" data-act="csv">Download (CSV)</button><button class="btn btn-p" data-act="new">＋ New filing</button></div></div>
<div id="r-banner"></div><div class="kpis" id="r-kpis"></div>
<section class="card"><div class="tbar"><input class="tin" id="r-q" placeholder="MGL ref, SRN, ITN, customer, USPPI, consignee, vessel, booking…" style="max-width:340px;text-align:left" aria-label="Search filings">
<span class="sp"></span><div class="seg" id="r-seg" role="group" aria-label="Show"><button class="on" data-rv="open">To do &amp; recent</button><button data-rv="done">Done</button><button data-rv="all">All</button></div>
<label class="chk" style="margin:0"><input type="checkbox" id="r-veh"><span>Used vehicles only</span></label></div>
<div class="tw" style="border:0" id="r-out"><div class="empty">Loading…</div></div></section></section>'''

v_prep = '''<section class="view" data-view="prepare" hidden>
<div class="vh"><div><h1>To prepare</h1><p>Export jobs with a dock receipt or a confirmed booking and no EEI yet (no filing, no ITN and no exemption on the dock receipt or B/L). One click prepares the worksheet from MGL's records.</p></div></div>
<section class="card"><div class="tw" style="border:0" id="p-out"><div class="empty">Loading…</div></div></section></section>'''

v_att = '''<section class="view" data-view="attention" hidden>
<div class="vh"><div><h1>Needs attention</h1><p>Only filings someone has to act on: deadlines, AES fatal errors, corrections due, Verify and compliance answers, rolled or cancelled bookings, B/Ls released without an ITN, missing authorizations. Items clear themselves when fixed, or press "Handled".</p></div>
<label class="chk" style="align-self:center"><input type="checkbox" id="a-all"><span>Show handled items</span></label></div>
<section class="card attl" id="a-out"><div class="empty">Loading…</div></section></section>'''

v_filing = '''<section class="view" data-view="filing" hidden><div id="f-out"><div class="empty">Loading…</div></div></section>'''

v_poa = '''<section class="view" data-view="poa" hidden>
<div class="vh"><div><h1>Authorizations (POA)</h1><p>MGL files as the USPPI's authorized agent only with a power of attorney or written authorization on file (15 CFR 30.3(f)). Keep one per exporter; filings without one are flagged.</p></div>
<div class="hdr-acts"><button class="btn btn-p" data-act="poa-new">＋ Add authorization</button></div></div>
<div id="poa-out"><div class="empty">Loading…</div></div></section>'''

v_set = '''<section class="view" data-view="settings" hidden><div id="s-out"><div class="empty">Loading…</div></div></section>'''

v_rules = '''<section class="view" data-view="rules" hidden>
<div class="vh"><div><h1>Rules &amp; deadlines</h1><p>What the checks are built on: the Foreign Trade Regulations (15 CFR Part 30), CBP's used-vehicle rule (19 CFR 192) and the ACE AESDirect screens.</p></div></div>
<section class="card"><h2>Filing deadlines <span class="r"><small class="hint" style="align-self:center">15 CFR 30.4(b)</small></span></h2><div class="tw"><table class="lt rtab"><thead><tr><th>Mode</th><th>Have the ITN</th><th>Rule</th></tr></thead><tbody>
<tr><td><b>Vessel</b></td><td>24 hours before the cargo is loaded at the U.S. port</td><td class="mono">§30.4(b)(2)</td></tr>
<tr><td><b>Air</b></td><td>2 hours before scheduled departure</td><td class="mono">§30.4(b)(2)</td></tr>
<tr><td><b>Truck</b></td><td>1 hour before the truck reaches the U.S. border</td><td class="mono">§30.4(b)(2)</td></tr>
<tr><td><b>Rail</b></td><td>2 hours before the train reaches the U.S. border</td><td class="mono">§30.4(b)(2)</td></tr>
<tr><td><b>Other</b></td><td>2 hours before export</td><td class="mono">§30.4(b)(2)</td></tr>
<tr class="hl"><td><b>Used vehicles</b></td><td>ITN, vehicle and title documents to CBP <b>72 hours before export</b></td><td class="mono">19 CFR 192.2</td></tr>
<tr><td><b>Carrier / terminal</b></td><td>The dock receipt's document or title cut-off, when earlier (ignored if more than 3 weeks before departure — an old sailing)</td><td><span class="sm in">MGL rule</span></td></tr></tbody></table></div></section>
<section class="card"><h2>AES answers — what the module does</h2><div class="tw"><table class="lt rtab"><thead><tr><th>Answer</th><th>ITN</th><th>In MGL</th></tr></thead><tbody>
<tr><td><span class="pill ok">Accepted</span></td><td>Yes</td><td>ITN saved and written to the dock receipt and House B/L. Cargo may load.</td></tr>
<tr><td><span class="pill warn">Warning</span> <span class="pill warn">Verify</span></td><td>Yes</td><td>Accepted, but check the data; correct it if wrong (§30.9). Shown under Needs attention.</td></tr>
<tr><td><span class="pill warn">Compliance alert</span></td><td>Yes</td><td>The filing may break a rule (e.g. late). Record why; reviewed by Management.</td></tr>
<tr><td><span class="pill">Informational</span></td><td>—</td><td>Kept with the filing; nothing changes.</td></tr>
<tr><td><span class="pill bad">Fatal error</span></td><td>No</td><td>Not accepted — fix and send again at once (a rejected correction keeps the earlier ITN).</td></tr></tbody></table></div></section>
<section class="card"><h2>Proof of filing on the documents <span class="r"><small class="hint" style="align-self:center">§30.7</small></span></h2><div class="tw"><table class="lt rtab"><thead><tr><th>Case</th><th>On the B/L and dock receipt</th></tr></thead><tbody>
<tr><td>Filed and accepted</td><td class="mono">AES X20261207123456</td></tr>
<tr><td>Each Schedule B number $2,500 or less, no license (not for used vehicles)</td><td class="mono">NOEEI 30.37(a)</td></tr>
<tr><td>To Canada, no license (not for used vehicles)</td><td class="mono">NOEEI 30.36</td></tr></tbody></table></div></section>
<section class="card"><h2>Corrections, cancellations and records</h2><div class="g g2" style="margin:0">
<div class="rbox"><b>Correct as soon as known — §30.9</b><p>Vessel rolled, new departure date, container, value, weight or consignee changed → send a correction (same SRN, same ITN). Goods not exported → cancel the EEI.</p></div>
<div class="rbox"><b>Keep records 5 years — §30.10</b><p>Every transmission and AES answer is stored as sent and received; a filing that was sent cannot be deleted, only cancelled.</p></div>
<div class="rbox"><b>Second check</b><p>Someone other than the person who last changed the worksheet checks it before it is sent. Sending without it is possible, and recorded.</p></div>
<div class="rbox"><b>Penalties — §30.71</b><p>Failure to file, late filing and false information carry civil penalties per violation (inflation-adjusted each year).</p></div></div></section>
<section class="card"><h2>Official sources</h2><ul class="srcs">
<li><a href="https://www.census.gov/foreign-trade/aes/aesdirect/AESDirect-User-Guide.pdf" target="_blank" rel="noopener">ACE AESDirect User Guide</a> — Census Bureau</li>
<li><a href="https://www.ecfr.gov/current/title-15/subtitle-B/chapter-I/part-30" target="_blank" rel="noopener">15 CFR Part 30</a> — Foreign Trade Regulations</li>
<li><a href="https://www.ecfr.gov/current/title-19/chapter-I/part-192" target="_blank" rel="noopener">19 CFR Part 192</a> — export of used self-propelled vehicles</li>
<li><a href="https://www.cbp.gov/trade/aes/aestir/appendices" target="_blank" rel="noopener">AESTIR appendices</a> — response codes, export information codes, used-vehicle codes</li></ul></section></section>'''

EXTRA = '''.layout{grid-template-columns:210px minmax(0,1fr)}.aside{display:none}@media(max-width:860px){.layout{grid-template-columns:1fr}}
.rbox{background:#F9FAFB;border-radius:9px;padding:12px 14px}.rbox b{font-size:13.5px}.rbox p{margin:4px 0 0;font-size:13px;color:#344054}
.srcs{margin:0;padding-left:18px;font-size:13px;display:flex;flex-direction:column;gap:5px}.srcs a{color:var(--accent);font-weight:600}'''

page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AES / ITN — MGL Operations</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}{CSS}{EXTRA}</style></head><body>
<div class="sticky"><header class="top"><a class="logo" href="/"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">AES / ITN<br>Export filing</span></a><span class="sp"></span><div class="who" id="who"></div></header></div>
<div class="layout">{nav}<main class="main" id="main">{v_reg}{v_att}{v_prep}{v_filing}{v_poa}{v_set}{v_rules}</main></div>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true" aria-labelledby="m-t"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>
<script>{RULES}</script><script>{JS}</script></body></html>'''
open(ROOT + 'server/public/aes.html', 'w', encoding='utf8').write(page)
print('ok', len(page))
