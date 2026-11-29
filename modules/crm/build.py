import os as _os
ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), '..', '..')) + '/'
import os
SHELL = open(ROOT + 'shared/quote.css').read()
LOGO = open(ROOT + 'shared/brand/logo.b64').read().strip()
ICON = open(ROOT + 'shared/brand/icon.b64').read().strip()
FFLATE = open(ROOT + 'node_modules/fflate/umd/index.js').read()
JS = open('fields.js').read() + '\n' + open('xlsx.js').read() + '\n' + open('app.js').read()

def ico(d): return f'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>'
I = {'dash': ico('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
     'orgs': ico('<path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6M9 10h.01M15 10h.01"/>'),
     'contacts': ico('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-5-6.7"/>'),
     'acts': ico('<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'),
     'import': ico('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
     'reports': ico('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
     'settings': ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}

def S(label, path, typ='text', ph='', cls='', opts=None, hint=''):
    ctl = (f'<select data-s="{path}">' + ''.join(f'<option value="{v}">{t}</option>' for v, t in opts) + '</select>') if opts else f'<input type="{typ}" data-s="{path}" placeholder="{ph}">'
    return f'<label class="f {cls}"><span>{label}</span>{ctl}{f"<small class=hint>{hint}</small>" if hint else ""}</label>'

v_dash = '''<section class="view" data-view="dash">
<div class="vh"><div><h1>CRM dashboard</h1><p>Customers and every vendor type in one place — with compliance alerts and follow-ups.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-nav="import">⬆ Import CSV / Excel</button><button class="btn btn-p" data-act="new">＋ New company</button></div></div>
<div class="kpis" id="d-kpis"></div>
<section class="card"><h2><span class="num">1</span>Companies by type <span class="r hint">Click a tile to filter</span></h2><div class="tiles" id="d-types"></div></section>
<div class="g2c"><section class="card"><h2><span class="num">!</span>Needs attention</h2><div class="ai-out" id="d-alerts" style="margin:0"></div></section>
<section class="card"><h2><span class="num">☑</span>Open tasks</h2><div id="d-tasks"></div></section></div>
<section class="card ai-rep"><h2><span class="num spark">✦</span>AI follow-up suggestions <span class="r"><span class="pill aimode">Built-in</span></span></h2><ul class="ins" id="d-suggest"></ul></section>
</section>'''

v_orgs = '''<section class="view" data-view="orgs" hidden>
<div class="vh"><div><h1>Companies</h1><p>Customers, carriers, agents, brokers, truckers, warehouses and all other vendors.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="exp-xlsx">Export Excel</button><button class="btn" data-act="exp-csv">Export CSV</button><button class="btn" data-act="ai-find">✦ Find with AI</button><button class="btn btn-p" data-act="new">＋ New company</button></div></div>
<div class="card" style="padding:12px 14px"><div class="tbar" style="margin:0"><input class="tin" id="f-q" placeholder="Search name, code, city, contact, email, SCAC, USDOT, tag…" style="max-width:340px"><select class="tin" id="f-type" style="max-width:210px"></select><select class="tin" id="f-status" style="max-width:150px"></select><select class="tin" id="f-country" style="max-width:170px"></select><select class="tin" id="f-owner" style="max-width:160px"></select><select class="tin" id="f-mode" style="max-width:140px"></select><label class="chk" style="min-height:0"><input type="checkbox" id="f-alerts"><span>Has alerts</span></label><span id="f-chip"></span><span class="sp"></span><span class="hint" id="d-count"></span></div></div>
<div class="bulkbar" id="bulkbar" hidden><b><span id="bulk-n">0</span> selected</b><select class="tin" id="bulk-st" style="width:150px"></select><button class="btn btn-s" data-act="bulk-status">Apply</button><input class="tin" id="bulk-tag" placeholder="Add tag…" style="width:140px"><button class="btn btn-s" data-act="bulk-tag">Tag</button><button class="btn btn-s" data-act="bulk-xlsx">Export selected</button><button class="btn btn-s btn-g" data-act="bulk-clear">Clear</button></div>
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 290px);overflow:auto;border:0"><table class="rp dir" id="dtable"><thead><tr><th style="width:34px"><input type="checkbox" id="sel-all" aria-label="Select all"></th><th data-k="code">Code</th><th data-k="name">Company</th><th data-k="types">Type</th><th data-k="country">Location</th><th data-k="contact">Main contact</th><th data-k="status">Status</th><th data-k="rating">Rating</th><th>Alerts</th><th data-k="last">Last activity</th></tr></thead><tbody id="dbody"></tbody></table></div></section>
</section>'''

v_org = '''<section class="view" data-view="org" hidden>
<div class="ohead card"><div style="flex:1;min-width:0"><a class="hint" data-nav="orgs" href="#">← Companies</a><h1 id="o-name" style="margin:4px 0 6px;font-size:22px">Company</h1><div><span class="mono pill" id="o-code"></span> <span id="o-pills"></span></div></div>
<div class="oacts"><button class="btn" id="o-save" data-act="o-save" title="Changes also save automatically (Ctrl+S)">✓ Saved</button><button class="btn" data-act="o-normalize">✦ Clean up data</button><button class="btn" data-act="o-draft">✉ Draft email</button><button class="btn" data-act="o-summary">✦ Summary</button><button class="btn btn-g" data-act="o-archive">Archive</button><button class="btn btn-g" data-act="o-delete" style="color:var(--danger)">Delete</button></div></div>
<div class="otabs"><button class="otab" data-tab="profile">Profile</button><button class="otab" data-tab="contacts">Contacts <span class="cnt" id="t-contacts">0</span></button><button class="otab" data-tab="acts">Activity &amp; tasks <span class="cnt" id="t-acts">0</span></button><button class="otab" data-tab="jobs">Quotations &amp; bookings</button></div>
<div data-pane="profile"><section class="card issues"><h2><span class="num">✦</span>Data &amp; compliance check <span class="r"><button class="btn btn-s" data-act="show-all">Show / hide all fields</button></span></h2><div class="ai-out" id="o-issues" style="margin:0"></div></section><div id="o-groups"></div></div>
<div data-pane="contacts" hidden><section class="card"><h2><span class="num">👤</span>Contacts <span class="r"><button class="btn btn-s btn-p" data-act="c-add">＋ Add contact</button></span></h2><div id="o-contacts"></div></section></div>
<div data-pane="acts" hidden><section class="card"><h2><span class="num">＋</span>Log activity</h2><div class="g g4"><label class="f"><span>Type</span><select id="a-type"><option>Note</option><option>Call</option><option>Email</option><option>Meeting</option><option>Task</option></select></label><label class="f span2"><span>Subject</span><input id="a-subj" placeholder="e.g. Rate request for MIA-JEA 40HC, called re: COI renewal"></label><label class="f"><span>Due date (tasks)</span><input type="date" id="a-due"></label><label class="f span3"><span>Details</span><textarea id="a-body" rows="2"></textarea></label><label class="f"><span>Contact</span><select id="a-contact"></select></label></div><div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn btn-p" data-act="a-add">Save activity</button></div></section>
<section class="card"><h2><span class="num">🕑</span>Timeline</h2><div id="o-acts"></div></section></div>
<div data-pane="jobs" hidden><section class="card"><h2><span class="num">⚓</span>Quotations &amp; bookings</h2><div id="o-jobs"></div></section></div>
</section>'''

v_contacts = '''<section class="view" data-view="contacts" hidden>
<div class="vh"><div><h1>Contacts</h1><p>Everyone you deal with at customers and vendors.</p></div><span class="hint" id="c-count"></span></div>
<div class="card" style="padding:12px 14px"><div class="tbar" style="margin:0"><input class="tin" id="c-q" placeholder="Search name, title, email, phone, company…" style="max-width:360px"><select class="tin" id="c-type" style="max-width:220px"></select></div></div>
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 260px);overflow:auto;border:0"><table class="rp"><thead><tr><th>Name</th><th>Title</th><th>Company</th><th>Email</th><th>Phone</th><th>Mobile / WhatsApp</th></tr></thead><tbody id="cbody"></tbody></table></div></section></section>'''

v_acts = '''<section class="view" data-view="acts" hidden>
<div class="vh"><div><h1>Activities &amp; tasks</h1><p>Calls, emails, meetings, notes and follow-up tasks across all companies.</p></div><select class="tin" id="a-filter" style="width:200px"><option value="open">Open tasks</option><option value="overdue">Overdue tasks</option><option value="tasks">All tasks</option><option value="all">All activity</option></select></div>
<section class="card" style="padding:0"><div class="tw" style="max-height:calc(100vh - 220px);overflow:auto;border:0"><table class="rp"><thead><tr><th style="width:40px">Done</th><th>Type</th><th>Subject</th><th>Company</th><th>Due</th><th>By</th><th>Logged</th></tr></thead><tbody id="abody"></tbody></table></div></section></section>'''

v_import = '''<section class="view" data-view="import" hidden>
<div class="vh"><div><h1>Import companies &amp; contacts</h1><p>Upload a CSV or Excel (.xlsx) file — vendor lists, customer lists, agent networks, trucker rosters. Columns are matched automatically.</p></div></div>
<section class="card"><h2><span class="num">1</span>Choose a file</h2>
<div class="g2c"><label class="dropzone" id="dropzone"><input type="file" id="im-input" accept=".csv,.xlsx,.xlsm,.txt,.tsv" hidden><div class="dzi">⬆</div><b>Drop a CSV or Excel file here</b><span class="hint">or click to browse · .csv / .xlsx · up to 25 MB · one company per row</span></label>
<div class="tplbox"><b>Need a template?</b><p class="hint" style="margin:4px 0 10px">Download a ready Excel template with the right columns for each vendor type, a field guide and the list of company types.</p><select class="tin" id="tpl-type"></select><div style="display:flex;gap:8px;margin-top:8px"><button class="btn btn-p" data-act="tpl" data-fmt="xlsx">⬇ Excel template</button><button class="btn" data-act="tpl" data-fmt="csv">⬇ CSV template</button></div>
<p class="hint" style="margin:10px 0 0">Tips: one company per row · several types separated by <b>;</b> (e.g. <i>Trucker; Warehouse</i>) · contact person columns create a contact on the company · dates as YYYY-MM-DD or MM/DD/YYYY · Yes/No for checkboxes.</p></div></div></section>
<section class="card" id="im-step2" hidden><h2><span class="num">2</span>Match columns <span class="r"><button class="btn btn-s btn-d" data-act="im-ai">✦ AI map columns</button></span></h2>
<p class="hint" id="im-file" style="margin-top:-8px"></p>
<div class="g g4"><label class="f"><span>Sheet</span><select id="im-sheet"></select></label><label class="f"><span>Header row</span><input type="number" id="im-hr" min="1"></label><label class="f"><span>Default company type</span><select id="im-type"></select><small class="hint">Used when a row has no type</small></label><label class="f"><span>Status for new companies</span><select id="im-status"></select></label>
<label class="f"><span>If the company already exists</span><select id="im-dup"><option value="update">Update it (fill in new info)</option><option value="skip">Skip the row</option><option value="create">Create a new record anyway</option></select><small class="hint">Matched on name, tax ID, SCAC, USDOT, FMC</small></label><label class="f"><span>Account owner for new rows</span><input id="im-owner" list="ownerlist" placeholder="optional"></label></div>
<div class="tw" style="margin-top:10px;max-height:460px;overflow:auto"><table class="rp sm"><thead><tr><th>Column in your file</th><th>Sample values</th><th style="width:300px">Import into</th><th style="width:90px">Match</th></tr></thead><tbody id="im-map"></tbody></table></div>
<div class="tbar" style="margin:12px 0 0"><span class="hint" id="im-mapped"></span><span class="sp"></span><button class="btn btn-p" data-act="im-preview">Check &amp; preview →</button></div></section>
<section class="card" id="im-step3" hidden><h2><span class="num">3</span>Preview &amp; validate</h2><div class="kpis" id="im-stats"></div>
<div class="tw" style="margin-top:12px;max-height:460px;overflow:auto"><table class="rp sm"><thead><tr><th class="n">Row</th><th>Company</th><th>Type</th><th>Location</th><th>Contact</th><th>Action</th><th>Notes</th></tr></thead><tbody id="im-prev"></tbody></table></div>
<div class="tbar" style="margin:12px 0 0"><span class="hint" id="im-more"></span><span class="sp"></span><button class="btn btn-p btn-lg" id="im-go" data-act="im-go">Import</button></div></section>
<section class="card" id="im-step4" hidden><h2><span class="num">✓</span>Import complete</h2><div id="im-res"></div></section>
</section>'''

v_reports = '''<section class="view" data-view="reports" hidden>
<div class="vh"><div><h1>Reports &amp; AI insights</h1><p>Vendor base, compliance and data quality at a glance.</p></div><div style="display:flex;gap:8px"><button class="btn" data-act="r-exp">Export all (Excel)</button><button class="btn" data-act="backup">Backup (.json)</button><label class="btn">Restore<input type="file" id="restore" accept=".json" hidden></label></div></div>
<section class="card ai-rep"><h2><span class="num spark">✦</span>AI insights <span class="r"><span class="pill aimode">Built-in</span></span></h2><ul class="ins" id="r-ins"></ul>
<div class="ai-row"><button class="btn btn-d" data-act="r-ai">✦ Write AI summary for management</button><button class="btn" data-act="ai-dq">✦ Data-quality check</button><button class="btn" data-act="ai-follow">✦ Follow-up list</button></div><div class="ai-out" id="r-ai-out"></div></section>
<div class="g3c"><section class="card"><h2><span class="num">1</span>By company type</h2><div id="r-type"></div></section><section class="card"><h2><span class="num">2</span>Top countries</h2><div id="r-country"></div></section><section class="card"><h2><span class="num">3</span>By status</h2><div id="r-status"></div></section></div>
<section class="card"><h2><span class="num">🛡️</span>Insurance &amp; contracts expiring (60 days)</h2><div class="tw" id="r-exp"></div></section>
<section class="card"><h2><span class="num">✓</span>Data-quality issues</h2><div id="r-dq"></div></section>
</section>'''

v_settings = f'''<section class="view" data-view="settings" hidden>
<div class="vh"><div><h1>Settings &amp; API</h1><p>Team, alert thresholds, PostgreSQL storage and AI.</p></div></div>
<section class="card"><h2><span class="num">1</span>Team &amp; alerts</h2><div class="g g4">{S('Your name', 'me', ph='e.g. Sayed Haider')}{S('Account owners (comma separated)', 'owners', cls='span3', ph='Sayed Haider, Maria Lopez, Rahul Mehta')}{S('Alert before expiry (days)', 'alertDays', typ='number')}{S('Customer "no contact" warning after (days)', 'staleDays', typ='number')}{S('Default currency', 'currency')}</div></section>
<section class="card"><h2><span class="num">2</span>Data storage — PostgreSQL</h2><p class="note"><b>Browser only</b> keeps the CRM in this browser. <b>PostgreSQL server</b> stores companies, contacts, activities and import logs in the company database — the same server as Freight Quotation and Booking, so the future dashboard can link customers and vendors to every MGL Ref.</p>
<div class="g g4">{S('Storage', 'storage.mode', opts=[('local', 'Browser only'), ('api', 'PostgreSQL server')])}{S('API base URL', 'storage.url', cls='span2', ph='https://ops.miamigloballines.com')}{S('API key', 'storage.key', typ='password')}{S('Your name (audit trail)', 'storage.user')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-act="st-test">Test connection</button><button class="btn" data-act="st-sync">Reload from server</button><button class="btn" data-act="st-upload">Upload this browser's companies</button></div></section>
<section class="card"><h2><span class="num">3</span>AI assistant</h2><p class="note">Built-in AI works offline: smart column matching, duplicate detection, compliance checks, clean-up, business-card reader, vendor search and insights. With PostgreSQL storage and <code>ANTHROPIC_API_KEY</code> on the server, AI also maps unusual spreadsheets, answers questions about your CRM, writes summaries and improves emails. The key never reaches the browser.</p>
<div class="g g3">{S('Custom AI endpoint (optional)', 'ai.endpoint', cls='span2', ph='Blank = PostgreSQL API /api/ai')}{S('Auth header (optional)', 'ai.key')}</div><div style="margin-top:8px"><button class="btn" data-act="ai-test">Test AI</button></div></section></section>'''

nav = ''.join(f'<a href="#" data-nav="{k}">{I[k]}{t}{c}</a>' for k, t, c in [('dash', 'Dashboard', ''), ('orgs', 'Companies', '<span class="cnt" id="cnt-orgs">0</span>'), ('contacts', 'Contacts', ''), ('acts', 'Activities &amp; tasks', '<span class="cnt od" id="cnt-acts" hidden>0</span>'), ('import', 'Import CSV / Excel', ''), ('reports', 'Reports &amp; insights', '')])

aside = '''<aside class="aside"><div class="ai"><h3><span class="spark">✦</span> AI Assistant <span class="pill aimode">Built-in</span></h3><p class="d">Suggestions only — you stay in control.</p>
<div class="ai-acts"><button class="btn" data-act="ai-find">🔎 Find a vendor</button><button class="btn" data-act="ai-card">🪪 Read business card</button><button class="btn" data-act="ai-dq">🩺 Data-quality check</button><button class="btn" data-act="ai-follow">📅 Follow-ups</button></div>
<form class="ai-ask" id="ai-ask"><input id="ai-q" placeholder="Ask… e.g. hazmat trucker in Miami"><button class="btn btn-s" type="submit">Ask</button></form><div class="ai-out" id="ai-out"></div></div>
<div class="card qa"><h2 style="font-size:14px;margin-bottom:10px">Quick add</h2><button class="btn btn-p" data-act="new" style="width:100%">＋ New company</button><button class="btn" data-nav="import" style="width:100%;margin-top:6px">⬆ Import CSV / Excel</button><button class="btn" data-act="ai-card" style="width:100%;margin-top:6px">🪪 From email signature</button></div></aside>'''

EXTRA = '''
.nav,.aside{top:84px}.aside{overflow-x:hidden;max-height:calc(100vh - 100px)}.card{scroll-margin-top:96px}
.ai-acts .btn{white-space:normal;text-align:left;line-height:1.25}
.kpis{grid-template-columns:repeat(auto-fit,minmax(128px,1fr))}.kpi.badk{border-color:var(--danger);background:#FEF3F2}.kpi.warnk{border-color:#F79009;background:#FFFAEB}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.tile{border:1px solid var(--border);background:var(--field);border-radius:9px;padding:10px 12px;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px}.tile:hover{border-color:var(--accent);background:var(--accent-soft)}.tile strong{font-size:20px;font-family:var(--mono);color:var(--accent)}.tile span{font-size:12px;color:#344054}.tile.zero{opacity:.55}
.g2c{display:grid;grid-template-columns:1fr 1fr;gap:16px}.g3c{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}@media(max-width:1100px){.g2c,.g3c{grid-template-columns:1fr}}
.ins{margin:0 0 12px;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:13.5px}.ins a,.iss a,.task a,.rp a{color:var(--accent);cursor:pointer;font-weight:600}
.ai-rep{background:linear-gradient(160deg,#F5F3FF,#fff 50%);border-color:#DDD6FE}.ai-row{display:flex;gap:8px;flex-wrap:wrap}.card h2 .spark{background:#EDE9FE;color:#7C3AED}
.task{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px dashed var(--border)}.task input{width:17px;height:17px;accent-color:var(--ok);margin-top:2px}.task small{display:block;color:var(--muted)}.task.od b{color:var(--danger)}
.rp.dir{min-width:1100px}.rp.sm{min-width:0}.rp tr.sel td{background:var(--accent-soft)}.rp .lnk{color:var(--text)}.rp tr[data-oid]{cursor:pointer}.rp tr[data-oid]:hover .lnk{color:var(--accent)}
.tp{display:inline-block;font-size:11px;font-weight:600;background:#F2F4F7;color:#344054;border-radius:10px;padding:2px 7px;margin:1px 3px 1px 0;white-space:nowrap}
.stars{color:#F79009;letter-spacing:1px;white-space:nowrap}.mono{font-family:var(--mono)}
.bulkbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--navy);color:#fff;border-radius:10px;padding:8px 12px}.bulkbar .tin{background:#fff;color:var(--text)}.bulkbar .btn-g{color:#fff}
.ohead{display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap}.oacts{display:flex;gap:6px;flex-wrap:wrap}
.otabs{display:flex;gap:4px;border-bottom:1px solid var(--border);overflow-x:auto}.otab{background:none;border:0;border-bottom:2.5px solid transparent;padding:10px 14px;font-weight:700;color:var(--muted);cursor:pointer;white-space:nowrap}.otab.act{color:var(--accent);border-bottom-color:var(--accent)}
.otab .cnt,.nav .cnt{font-size:11px;background:var(--accent-soft);color:var(--accent);border-radius:10px;padding:1px 7px;margin-left:4px}.nav .cnt.od{background:#FEE4E2;color:var(--danger)}
[data-pane]{display:flex;flex-direction:column;gap:16px}#o-groups{display:flex;flex-direction:column;gap:16px}
.chipsel{display:flex;flex-wrap:wrap;gap:6px}.cs{cursor:pointer;position:relative;display:inline-block}.cs input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}.cs span{display:inline-block;border:1px solid var(--border);border-radius:20px;padding:5px 11px;font-size:12.5px;background:var(--field)}.cs input:checked+span{background:var(--accent);border-color:var(--accent);color:#fff}.cs input:focus-visible+span{box-shadow:0 0 0 3px var(--ring)}
.span2{grid-column:span 2}.span3{grid-column:span 3}@media(max-width:760px){.span2,.span3{grid-column:1/-1}}
.ctab{min-width:900px;table-layout:auto}.ctab input[type=radio]{width:17px;height:17px;accent-color:var(--accent)}
.act{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px dashed var(--border)}.act.od{background:#FEF3F2;border-radius:8px;padding:10px}.aic{font-size:18px}.abody{white-space:pre-wrap;font-size:13px;margin:4px 0;color:#344054}
.dropzone{border:2px dashed var(--border);border-radius:12px;padding:30px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;cursor:pointer;background:var(--field);min-height:190px;transition:all .15s}.dropzone:hover,.dropzone.over{border-color:var(--accent);background:var(--accent-soft)}.dzi{font-size:30px;color:var(--accent)}
.tplbox{border:1px solid var(--border);border-radius:12px;padding:16px;background:#F7F9FC}
.bars{display:flex;flex-direction:column;gap:7px}.brow{display:grid;grid-template-columns:minmax(140px,240px) 1fr 40px;gap:8px;align-items:center;font-size:12.5px}.brow span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.btrack{height:10px;background:#EEF1F5;border-radius:6px;overflow:hidden}.btrack b{display:block;height:100%;background:var(--accent);border-radius:6px}.brow em{font-style:normal;font-family:var(--mono);text-align:right}
.pill.ai{background:#EDE9FE;color:#6D28D9}
.ext{display:grid;grid-template-columns:24px 150px 1fr;gap:8px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--border);font-size:13px}.ext input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent)}.ext span{color:var(--muted)}
.qa .btn{justify-content:center}
.brandlogo{height:40px;width:auto;display:block}.modtag{font-size:10.5px;line-height:1.25;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);border-left:1px solid var(--border);padding-left:10px}@media(max-width:900px){.logo .modtag{display:none}.brandlogo{height:32px}}
#toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-20px)}#toast.show{transform:translate(-50%,0)}
'''

body = f'''<div class="sticky"><header class="top"><a class="logo" href="#" data-nav="dash" aria-label="Miami Global Lines — CRM"><img class="brandlogo" src="data:image/png;base64,{LOGO}" alt="MGL — Miami Global Lines"><span class="modtag">CRM<br>Database</span></a>
<div class="search"><input id="gsearch" placeholder="Search companies, contacts, codes…" aria-label="Search" onkeydown="if(event.key==='Enter'){{document.querySelector('[data-nav=orgs]').click();setTimeout(()=>{{const q=document.getElementById('f-q');q.value=this.value;q.dispatchEvent(new Event('input',{{bubbles:true}}))}},50)}}"></div>
<span class="sp"></span><span class="saved" id="saved"></span><button class="btn" data-nav="import">⬆ Import</button><button class="btn btn-p" data-act="new">＋ New company</button></header></div>
<div class="layout"><nav class="nav"><div class="grp">CRM</div>{nav}<div class="grp">Admin</div><a href="#" data-nav="settings">{I["settings"]}Settings &amp; API</a></nav>
<main class="main">{v_dash}{v_orgs}{v_org}{v_contacts}{v_acts}{v_import}{v_reports}{v_settings}</main>{aside}</div>
<datalist id="ownerlist"></datalist><datalist id="countrylist"></datalist>
<div class="modal" id="modal"><div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><h3 id="m-t"></h3><button class="x" data-act="close" aria-label="Close">✕</button></div><div class="dlg-b" id="m-b"></div><div class="dlg-f" id="m-f"></div></div></div><div id="toast"></div>'''

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CRM — Miami Global Lines</title><link rel="icon" type="image/png" href="data:image/png;base64,{ICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>{SHELL}
{EXTRA}</style></head><body>{body}
<script>/*! fflate 0.8.3 (MIT) */
{FFLATE}</script>
<script>{JS}</script></body></html>'''
os.makedirs('out', exist_ok=True)
open('out/MGL-CRM.html', 'w').write(html)
print('ok', len(html))
