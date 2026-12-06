"""API & Integrations module page → server/public/integrations.html
One place for every outside connection: email, QuickBooks, AI assistant, INTTRA, carrier booking / tracking APIs and the AES filing provider.
Shown only to Management users with the API administrator tick (the server checks it, too)."""
import os as _os, re, json
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
SHELL = open(ROOT + 'shared/quote.css').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()

# charge codes (Quotation) and the built-in carrier list (Booking), so the page can offer them by name
q = open(ROOT + 'modules/quotation/app.js', encoding='utf8').read()
CHARGES = [{'code': c, 'sec': s, 'name': n} for c, s, n in re.findall(r"\['([A-Z0-9_-]+)', '([OFDX])', '([^']+)'", q[q.index('const CC = ['):q.index('const CCM')])]
b = open(ROOT + 'modules/booking/core.js', encoding='utf8').read()
CARRIERS = [{'id': i, 'name': n, 'full': f} for i, n, f in re.findall(r"C\('([a-z0-9-]+)', '([^']+)', '([^']+)'", b[b.index('const CARRIERS = ['):b.index('const MODES')])]
assert len(CHARGES) > 20 and len(CARRIERS) > 20, (len(CHARGES), len(CARRIERS))
DATA = json.dumps({'charges': CHARGES, 'carriers': CARRIERS}).replace('<', '\\u003c')

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{d}</svg>'
I = {'overview': ico('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
     'email': ico('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
     'quickbooks': ico('<circle cx="12" cy="12" r="9"/><path d="M9 8v8M9 8h3a3 3 0 0 1 0 6H9M15 16V10"/>'),
     'ai': ico('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
     'inttra': ico('<path d="M4 7h16M4 12h16M4 17h10"/><circle cx="18" cy="17" r="2"/>'),
     'carriers': ico('<path d="M3 17h18l-2-6H5zM7 11V7h10v4M9 7V4h6v3"/>'),
     'aes': ico('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 14l2.5 2.5L16 11"/>'),
     'admins': ico('<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>')}
NAV = [('overview', 'Overview'), ('email', 'Email'), ('quickbooks', 'QuickBooks'), ('ai', 'AI assistant'), ('inttra', 'INTTRA'), ('carriers', 'Carrier APIs'), ('aes', 'AES / ITN')]
nav = ('<nav class="nav"><div class="grp">API &amp; Integrations</div>' + ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}<span class="dot" data-dot="{k}"></span></a>' for k, t in NAV)
       + f'<div class="grp">Control</div><a href="#" data-nav="admins">{I["admins"]}Administrators &amp; history</a></nav>')

EXTRA = '''
.layout{grid-template-columns:210px minmax(0,1fr)}.aside{display:none}@media(max-width:860px){.layout{grid-template-columns:1fr}}.brandlogo{height:40px}
.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}
.who{display:flex;flex-direction:column;line-height:1.2;text-align:right}.who small{color:var(--muted);font-size:11.5px}
.nav .dot{margin-left:auto;width:8px;height:8px;border-radius:50%;background:transparent}.nav .dot.ok{background:var(--ok)}.nav .dot.bad{background:var(--danger)}.nav .dot.off{background:#D0D5DD}
.ov{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.ovc{display:flex;flex-direction:column;gap:6px;border:1px solid var(--border);border-radius:12px;padding:14px 16px;background:#fff;text-align:left;font:inherit;color:inherit;cursor:pointer}
.ovc:hover{border-color:var(--accent);box-shadow:0 6px 18px rgba(0,90,170,.10)}.ovc b{font-size:14.5px}.ovc small{color:var(--muted);font-size:12px;line-height:1.35}
.fx{display:flex;flex-direction:column;gap:4px}.fx .src{font-size:11.5px;color:var(--muted);display:flex;gap:6px;align-items:center;flex-wrap:wrap;min-height:20px}
.fx .src .pill{font-size:10.5px;padding:1px 7px}.fx.chg input,.fx.chg select{border-color:var(--accent);background:#F5F8FF}.fx.del input{text-decoration:line-through;opacity:.6}
.stl{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:8px;background:var(--field);border:1px solid var(--border);margin-bottom:16px;font-size:13px}
.stl .sp{flex:1}.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}.bar .sp{flex:1}
.help{font-size:13px;line-height:1.55;color:var(--text)}.help ol{margin:6px 0 0;padding-left:20px}.help li{margin:3px 0}.help code,.cp code{font-family:var(--mono);font-size:12px;background:var(--accent-soft);padding:1px 5px;border-radius:4px}
.cp code{overflow-wrap:anywhere;min-width:0}.cp{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#F5F8FF;border:1px dashed #84ADFF;border-radius:8px;padding:10px 12px;margin:10px 0}
.warnbox{border:1px solid #FEC84B;background:#FFFAEB;border-radius:10px;padding:14px 16px;font-size:13.5px;line-height:1.5}.errbox{border:1px solid #FECDCA;background:#FEF3F2;border-radius:10px;padding:16px;font-size:14px}
.mh{margin:6px 0 -4px;font-size:13.5px;border-top:1px solid var(--border);padding-top:12px}.mh small{font-weight:400;margin-left:6px}[hidden]{display:none!important}
table.rp{min-width:0;width:100%}.rp td,.rp th{vertical-align:middle}.rp input.tin{width:100%;text-align:left}.mono{font-family:var(--mono)}
.dlg{width:min(620px,100%)}#toast{position:fixed}
'''

page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>API &amp; Integrations — MGL Operations</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}{EXTRA}</style></head><body>
<div class="sticky"><header class="top"><a class="logo" href="/"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">API &amp;<br>Integrations</span></a><span class="sp"></span><div class="who" id="who"></div></header></div>
<div class="layout">{nav}<main class="main" id="main"><p class="hint">Loading…</p></main></div>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast" role="status"></div>
<script>window.MGL_DATA={DATA};</script><script>{open('app.js', encoding='utf8').read()}</script></body></html>'''
open(ROOT + 'server/public/integrations.html', 'w', encoding='utf8').write(page)
print('ok', len(page), len(CHARGES), 'charge codes', len(CARRIERS), 'carriers')
