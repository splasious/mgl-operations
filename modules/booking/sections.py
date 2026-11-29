def f(label, name, typ='text', req=False, ph='', cls='', val='', opts=None, rows=None, hint='', extra='', air=None, ph_air=None, truck=None, ph_truck=None):
    if ph_air: extra += f' data-ph-air="{ph_air}"'
    if ph_truck: extra += f' data-ph-truck="{ph_truck}"'
    star = '<b>*</b>' if req else ''
    r = ' data-req' if req else ''
    if opts is not None:
        o = ''.join(f'<option value="{v}"{" selected" if v==val else ""}>{t}</option>' for v, t in opts)
        ctl = f'<select name="{name}"{r}{extra}>{o}</select>'
    elif rows:
        ctl = f'<textarea name="{name}" rows="{rows}" placeholder="{ph}"{r}{extra}>{val}</textarea>'
    else:
        ctl = f'<input type="{typ}" name="{name}" placeholder="{ph}" value="{val}"{r}{extra}>'
    h = f'<small class="hint">{hint}</small>' if hint else ''
    da = (f' data-air="{air}"' if air else '') + (f' data-truck="{truck}"' if truck else '')
    return f'<label class="f {cls}"><span{da}>{label}{star}</span>{ctl}{h}</label>'

def chk(label, name, checked=False, extra=''):
    return f'<label class="chk"><input type="checkbox" name="{name}" value="Yes"{" checked" if checked else ""}{extra}><span>{label}</span></label>'

def opts(*items, blank='Select one…'):
    return [('', blank)] + [(i, i) for i in items]

CARRIERS = '''<div class="carriers-wrap" id="carriers-wrap"><div class="f-label" style="margin-bottom:10px"><span class="carrier-who">Shipping lines</span> to send this request to<b>*</b> <span class="hint">— pick one or many; each line gets its own pre-filled email</span></div><div id="carriers" class="carriers"></div></div>'''

def general(with_carriers=True):
    return (CARRIERS + '<div style="height:18px"></div>' if with_carriers else '') + f'''
<div class="g g2">
{f('Contract / service contract no.', 'contract', ph='e.g. 25-1234 (optional)')}
{f('Booking office', 'booking_office', ph='e.g. Miami, FL', hint='Recommended')}
{f('Carrier booking no.', 'carrier_bkg', ph='Only for amendments', hint='Leave blank for a new booking')}
{f('Requested no. of B/Ls', 'bl_count', typ='number', ph='1', extra=' min="1"', air='Requested no. of AWBs', truck='Requested no. of BOLs')}
</div>
<div class="g g2 iata-row" data-mode-show="FCL OOG BB RORO AIR">
{f('MGL IATA no.', 'iata_code', ph='e.g. 01-1 2345/6789', hint='From Settings — IATA agent code shared with the carrier / airline', air='IATA agent code (booking agent)')}
{chk('Share MGL IATA no. on this booking request', 'share_iata', checked=True)}
</div>
<div class="g g2" data-mode-show="FCL OOG BB RORO AIR">
{chk('Carrier does NOT file (we self-file AMS/ACI)', 'nofile')}
{f('Filer ID / SCAC', 'filer_id', ph='Enter ID…', extra=' data-disable-unless="nofile" disabled')}
{chk('Distinct release number per container', 'distinct_release')}
</div>'''

PARTIES = f'''
<div class="g g2">
{f('Shipper', 'shipper', rows=3, ph='Company name, address, contact')}
{f('Forwarder', 'forwarder', rows=3, val='MIAMI GLOBAL LINES', hint='Pre-filled — edit if needed')}
{f('Consignee', 'consignee', rows=3, ph='Company name, address, contact')}
{f('Notify party', 'notify', rows=3, ph='Same as consignee, or enter details')}
</div>
<div class="subhead">Your contact details</div>
<div class="g g3">
{f('Your name', 'contact_name', req=True, ph='e.g. Sayed Haider')}
{f('Your email', 'contact_email', typ='email', req=True, ph='you@company.com')}
{f('Phone', 'contact_phone', typ='tel', ph='+1 305 …')}
</div>'''

REFS = f'''
<p class="hint" style="margin:0 0 12px">Multiple values allowed — separate with commas (e.g. 123, 456).</p>
<div class="g g3">
{f("Shipper's reference(s)", 'shipper_ref', ph='Enter number(s)…')}
<label class="f"><span>MGL Ref / forwarder's reference</span><div class="inline-btn"><input name="fwd_ref" placeholder="e.g. MGL-2611-00001"><button type="button" class="btn btn-sm" data-genref title="Use this booking's MGL Ref">MGL Ref</button></div><small class="hint">Same MGL Ref as the quotation — common key for all modules</small></label>
{f('Purchase order no(s).', 'po', ph='Enter number(s)…')}
</div>'''

MOVES = opts('Port to Port (CY/CY)', 'Door to Port (SD/CY)', 'Port to Door (CY/SD)', 'Door to Door (SD/SD)', 'Ramp to Ramp', blank='Select move type…')
MODES = opts('Truck', 'Rail', 'Barge', 'Feeder vessel', blank='Mode…')

TRANSPORT = f'''
<div class="g g2">
{f('Move type', 'move_type', req=True, opts=MOVES, val='Port to Port (CY/CY)', cls='full', truck='Trucking service')}
{f('Place of carrier receipt', 'receipt', req=True, ph='City / port / ramp / CY, e.g. Miami, FL', truck='Pick-up address', ph_truck='Street, city, state, ZIP')}
{f('Earliest departure date', 'dep_date', typ='date', truck='Pick-up date')}
{f('Place of carrier delivery', 'delivery', req=True, ph='e.g. Jebel Ali, AE', truck='Delivery address', ph_truck='Street, city, state, ZIP')}
{f('Latest delivery date', 'del_date', typ='date', truck='Deliver by')}
</div>
<p class="rule">ⓘ Enter at least one of: <strong>Earliest departure</strong>, <strong>Latest delivery</strong>, or <strong>Vessel + Voyage</strong> (Airline + Flight no. for air; pick-up or delivery date for trucking).</p>
<div class="optblock-toggle" data-mode-show="FCL OOG BB RORO AIR">{chk('Add pre-carriage (optional)', 'pre_on')}</div>
<div class="optblock" data-optblock="pre_on" hidden><div class="g g3">
{f('Mode', 'pre_mode', opts=MODES)}{f('From', 'pre_from', ph='Origin inland point')}{f('Date', 'pre_date', typ='date')}
</div></div>
<div class="subhead"><span data-mode-show="FCL OOG BB RORO">Main carriage</span><span data-mode-show="AIR" hidden>Air routing</span><span data-mode-show="TRUCK" hidden>Pick-up &amp; delivery</span></div>
<div class="g g2">
{f('Port of load', 'pol', ph='e.g. Port Everglades (USPEF)', air='Airport of departure', ph_air='e.g. MIA — Miami Intl', truck='Pick-up city, state / ZIP', ph_truck='e.g. Doral, FL 33166')}
{f('ETD', 'etd', typ='date', air='Flight date', truck='Pick-up appointment')}
{f('Port of discharge', 'pod', ph='e.g. Jebel Ali (AEJEA)', air='Airport of destination', ph_air='e.g. DXB — Dubai Intl', truck='Delivery city, state / ZIP', ph_truck='e.g. Atlanta, GA 30336')}
{f('ETA', 'eta', typ='date', truck='Delivery appointment')}
{f('Vessel', 'vessel', ph='Enter vessel…', air='Airline', ph_air='e.g. Emirates SkyCargo', truck='Truck / trailer no.', ph_truck='Given by the trucker')}
{f('Voyage', 'voyage', ph='Enter voyage…', air='Flight no.', ph_air='e.g. EK 214', truck='Driver name & phone', ph_truck='Given by the trucker')}
</div>
<div class="optblock-toggle" data-mode-show="FCL OOG BB RORO AIR">{chk('Add on-carriage (optional)', 'on_on')}</div>
<div class="optblock" data-optblock="on_on" hidden><div class="g g3">
{f('Mode', 'on_mode', opts=MODES)}{f('To', 'on_to', ph='Final inland point')}{f('Date', 'on_date', typ='date')}
</div></div>'''

ICONS = {
 'FCL': '<path d="M3 8h18v10H3z"/><path d="M7 8v10M11 8v10M15 8v10M19 8v10"/>',
 'OOG': '<path d="M2 17h20M4 17v-3h16v3"/><path d="M6 14V7h12v7" stroke-dasharray="2 2"/><path d="M3 10H1m22 0h-2"/>',
 'BB': '<path d="M3 20h18"/><path d="M5 20v-6h6v6M13 20V9h6v11"/><path d="M16 9V4M14 4h4"/>',
 'RORO': '<path d="M3 15l2-5h10l3 5"/><path d="M2 15h20v3H2z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
 'AIR': '<path d="M2 14l20-7-6 13-3-5-5 2z"/><path d="M13 15l-2 5"/>',
 'TRUCK': '<path d="M1 6h13v10H1z"/><path d="M14 9h4l3 3v4h-7z"/><circle cx="5.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>'
}
MODE_INFO = [('FCL','FCL Container','Full container load'),('OOG','OOG','Open top, flat rack, platform'),('BB','Breakbulk','Project & heavy lift'),('RORO','RoRo','Vehicles & rolling cargo'),('AIR','Air Freight','Airport to airport / door'),('TRUCK','Trucking','USA local · FTL / LTL / dray')]
def mode_icon(k, size=22):
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICONS[k]}</svg>'
MODE = '<div class="mode-wrap"><div class="f-label" style="margin-bottom:10px">Shipment mode<b>*</b></div><div class="modes" role="radiogroup" aria-label="Shipment mode">' + ''.join(
 f'<label class="mode"><input type="radio" name="mode" value="{k}"{" checked" if k=="FCL" else ""}>{mode_icon(k)}<span class="mtext"><strong>{t}</strong><small>{d}</small></span></label>' for k,t,d in MODE_INFO) + '</div><div class="g g3" data-mode-show="FCL OOG BB RORO AIR" style="margin-top:12px"><label class="f"><span>Direction</span><select name="dir"><option value="Export">Export — from the USA</option><option value="Import">Import — into the USA</option></select></label></div></div>'

AIR_EXTRA = f"""<div class="g g4">
{f('Service level', 'air_service', opts=opts('Standard', 'Express / priority', 'Deferred / economy', 'Charter', blank='Select…'))}
{f('Commodity type', 'air_commodity', opts=opts('General cargo', 'Perishable', 'Pharma (temp-controlled)', 'Dangerous goods', 'Valuables', 'Live animals', 'Personal effects', blank='Select…'))}
{f('Cargo ready date', 'air_ready', typ='date')}
{chk('Known shipper / cargo screened', 'air_known')}
</div>"""

CONTAINERS = f"""<div data-mode-show="FCL"><div id="ctr-rows"></div><button type="button" class="addbtn" data-add="ctr">＋ Add another container type</button></div>
<div data-mode-show="OOG" hidden><p class="note">Out-of-gauge: give cargo dimensions per unit and how far it exceeds the container. Carriers usually need drawings/photos and lifting points before confirming.</p><div id="oog-rows"></div><button type="button" class="addbtn" data-add="oog">＋ Add another OOG unit</button></div>
<div data-mode-show="BB" hidden><p class="note">Breakbulk: list each item with dimensions and weight per piece. Freight tons are calculated W/M (1 ton or 1 CBM, whichever is greater).</p><div id="bb-rows"></div><button type="button" class="addbtn" data-add="bb">＋ Add another breakbulk item</button></div>
<div data-mode-show="RORO" hidden><p class="note">RoRo: one line per vehicle/machine type. Static (non-rolling) cargo travels on Mafi / roll trailers.</p><div id="roro-rows"></div><button type="button" class="addbtn" data-add="roro">＋ Add another unit type</button></div>
<div data-mode-show="AIR" hidden>{AIR_EXTRA}<div id="air-rows"></div><button type="button" class="addbtn" data-add="air">＋ Add another piece size</button></div>
<div data-mode-show="TRUCK" hidden><p class="note">Trucking (US domestic): one line per truck / trailer type. For drayage give the container number(s); the load tender goes to the trucking companies you tick above.</p><div id="truck-rows"></div><button type="button" class="addbtn" data-add="truck">＋ Add another truck type</button></div>
<div class="mode-totals"></div>"""

CARGO = '''<p class="note"><strong>Note:</strong> The sum of all cargo weights is the gross weight of the cargo (excluding tare) for the <strong>entire booking</strong>. Inaccurate weight declarations can endanger crew, port workers and vessel safety — please verify before sending.</p>
<div id="cargo-rows"></div><button type="button" class="addbtn" data-add="cargo">＋ Add another commodity</button>'''

PAYMENT = f'''
<div class="g g2">
{f('Charge type', 'charge_type', opts=opts('All charges', 'Basic freight', 'Additional charges', 'Origin haulage', 'Destination haulage'))}
{f('Payment term', 'pay_term', opts=opts('Prepaid', 'Collect'))}
{f('Payer', 'payer', opts=opts('Shipper', 'Consignee', 'Forwarder (MGL)', 'Other'))}
{f('Payment location', 'pay_location', ph='e.g. Miami, FL')}
</div>'''

COMMENTS = f'''
<div class="g">
{f('Comments to the carrier', 'comments', rows=4, ph='Special instructions, free time request, rate reference, cut-off questions…')}
{f('Partner email notifications', 'partner_emails', ph='ops@partner.com, cs@shipper.com', hint='Copied (CC) on every request — up to 9 addresses, comma separated')}
{chk('Copy me on every request and notify me about status updates', 'notify_me', checked=True)}
</div>'''

TEMPLATES = '''<div class="tpl-bar"><input name="tpl_name" placeholder="Template name, e.g. MIA → JEA 40HC weekly" data-no-fill><button type="button" class="btn" id="tpl-save">Save template</button><select id="tpl-select" data-no-fill aria-label="Load template"></select></div>'''

LOGO = '''<svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="10" fill="var(--logo-bg, var(--accent))"/><path d="M8 27c3.2 0 3.2-2 6.4-2s3.2 2 6.4 2 3.2-2 6.4-2 3.2 2 4.8 2" fill="none" stroke="var(--logo-fg,#fff)" stroke-width="2.2" stroke-linecap="round"/><path d="M13 21V10.5l7 7.5 7-7.5V21" fill="none" stroke="var(--logo-fg,#fff)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'''

def logo(sub='Booking Request'):
    return f'<a class="logo" href="#">{LOGO}<span><strong>Miami Global Line</strong><small>{sub}</small></span></a>'
