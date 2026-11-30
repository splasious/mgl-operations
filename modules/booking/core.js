/* Miami Global Line — Booking Request core (shared by all designs) */
(function () {
  let BRAND = 'Miami Global Lines', CO = {};
  function setCompany(c) { CO = c || {}; if (CO.name) BRAND = CO.name; }
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const SEA = ['FCL', 'OOG', 'BB'];
  const C = (id, name, full, modes) => ({ id, name, full, modes });
  const CARRIERS = [
    C('msc', 'MSC', 'Mediterranean Shipping Co.', SEA), C('maersk', 'Maersk', 'A.P. Moller-Maersk', SEA),
    C('cma', 'CMA CGM', 'CMA CGM Group', SEA), C('cosco', 'COSCO', 'COSCO Shipping Lines', SEA),
    C('hapag', 'Hapag-Lloyd', 'Hapag-Lloyd AG', SEA), C('one', 'ONE', 'Ocean Network Express', SEA),
    C('evergreen', 'Evergreen', 'Evergreen Marine', SEA), C('hmm', 'HMM', 'HMM Co.', SEA),
    C('yangming', 'Yang Ming', 'Yang Ming Marine', SEA), C('zim', 'ZIM', 'ZIM Integrated Shipping', SEA),
    C('wanhai', 'Wan Hai', 'Wan Hai Lines', ['FCL', 'OOG']), C('pil', 'PIL', 'Pacific International Lines', SEA),
    C('seaboard', 'Seaboard Marine', 'Seaboard Marine (Miami)', SEA), C('crowley', 'Crowley', 'Crowley Maritime', [...SEA, 'RORO']),
    C('kingocean', 'King Ocean', 'King Ocean Services', SEA), C('matson', 'Matson', 'Matson Navigation', ['FCL', 'OOG', 'RORO']),
    C('bbc', 'BBC Chartering', 'Breakbulk & project cargo', ['BB', 'OOG']), C('aal', 'AAL Shipping', 'Heavy lift & project', ['BB', 'OOG']),
    C('sal', 'SAL Heavy Lift', 'Heavy lift specialist', ['BB', 'OOG']), C('spliethoff', 'Spliethoff', 'Multipurpose & breakbulk', ['BB', 'OOG']),
    C('chipolbrok', 'Chipolbrok', 'Multipurpose & heavy lift', ['BB', 'OOG']), C('intermarine', 'Intermarine', 'US Gulf breakbulk', ['BB', 'OOG']),
    C('wallenius', 'Wallenius Wilh.', 'Wallenius Wilhelmsen', ['RORO']), C('hoegh', 'Höegh Autoliners', 'Car & RoRo carrier', ['RORO']),
    C('grimaldi', 'Grimaldi', 'Grimaldi Lines', ['RORO']), C('nykroro', 'NYK RoRo', 'NYK Line car carriers', ['RORO']),
    C('kline', 'K Line', 'Kawasaki Kisen car carriers', ['RORO']), C('molace', 'MOL ACE', 'MOL Auto Carrier Express', ['RORO']),
    C('glovis', 'Hyundai Glovis', 'Car & RoRo carrier', ['RORO']), C('arc', 'ARC', 'American Roll-on Roll-off Carrier', ['RORO']),
    C('aa', 'American Cargo', 'American Airlines Cargo', ['AIR']), C('delta', 'Delta Cargo', 'Delta Air Lines Cargo', ['AIR']),
    C('united', 'United Cargo', 'United Airlines Cargo', ['AIR']), C('latam', 'LATAM Cargo', 'LATAM Airlines Cargo', ['AIR']),
    C('avianca', 'Avianca Cargo', 'Avianca Cargo', ['AIR']), C('emirates', 'Emirates SkyCargo', 'Emirates', ['AIR']),
    C('qatar', 'Qatar Cargo', 'Qatar Airways Cargo', ['AIR']), C('lufthansa', 'Lufthansa Cargo', 'Lufthansa Cargo', ['AIR']),
    C('turkish', 'Turkish Cargo', 'Turkish Airlines Cargo', ['AIR']), C('cathay', 'Cathay Cargo', 'Cathay Pacific Cargo', ['AIR']),
    C('atlas', 'Atlas Air', 'Atlas Air (charter/ACMI)', ['AIR']), C('cargolux', 'Cargolux', 'Cargolux Airlines', ['AIR']),
    C('jbhunt', 'J.B. Hunt', 'FTL, intermodal & drayage', ['TRUCK']), C('schneider', 'Schneider', 'Schneider National — FTL', ['TRUCK']),
    C('landstar', 'Landstar', 'Flatbed, heavy haul & FTL', ['TRUCK']), C('xpo', 'XPO', 'XPO — LTL', ['TRUCK']),
    C('odfl', 'Old Dominion', 'Old Dominion — LTL', ['TRUCK']), C('estes', 'Estes', 'Estes Express — LTL', ['TRUCK'])
  ];
  const MODES = {
    FCL: { label: 'FCL Container', rows: 'ctr', who: 'Shipping lines' },
    OOG: { label: 'OOG (Out of Gauge)', rows: 'oog', who: 'Shipping lines' },
    BB: { label: 'Breakbulk', rows: 'bb', who: 'Breakbulk / project carriers' },
    RORO: { label: 'RoRo', rows: 'roro', who: 'RoRo carriers' },
    AIR: { label: 'Air Freight', rows: 'air', who: 'Airlines' },
    TRUCK: { label: 'Trucking (USA)', rows: 'truck', who: 'Trucking companies' }
  };
  const MOVE_TRUCK = ['FTL — Full truckload', 'LTL — Less than truckload', 'Drayage — port / rail container', 'Flatbed / heavy haul', 'Expedited / hot shot'];
  const TRUCK_EQ = ["53' Dry van", "53' Reefer", "48' Flatbed", 'Step deck', 'RGN / lowboy', "Box truck (26')", 'Sprinter / cargo van', "20' Container on chassis", "40' Container on chassis", "45' Container on chassis", "Hot shot (40' gooseneck)"];
  const MOVE_SEA = ['Port to Port (CY/CY)', 'Door to Port (SD/CY)', 'Port to Door (CY/SD)', 'Door to Door (SD/SD)', 'Ramp to Ramp'];
  const MOVE_AIR = ['Airport to Airport', 'Door to Airport', 'Airport to Door', 'Door to Door'];
  const OOG_TYPES = ["20' Open Top (20OT)", "40' Open Top (40OT)", "40' HC Open Top (40OH)", "20' Flat Rack (20FR)", "40' Flat Rack (40FR)", "40' Collapsible Flat Rack (40FC)", "40' Platform (40PL)"];
  const BB_PACK = ['Unpacked / bare', 'Skid', 'Crate', 'Case', 'Steel coil', 'Bundle', 'Steel structure', 'Machinery', 'Vessel / boat', 'Other'];
  const RORO_TYPES = ['Car / sedan', 'SUV / pickup', 'Van', 'Truck / tractor head', 'Trailer', 'Bus / coach', 'Excavator / construction', 'Agricultural machinery', 'Boat on trailer', 'Static cargo on Mafi', 'Other'];
  const AIR_PACK = ['Pallet', 'Carton', 'Crate', 'ULD', 'Drum', 'Loose'];
  const CTYPES = ["20' Dry (20GP)", "40' Dry (40GP)", "40' High Cube (40HC)", "45' High Cube (45HC)",
    "20' Reefer (20RF)", "40' Reefer HC (40RH)", "20' Open Top (20OT)", "40' Open Top (40OT)",
    "20' Flat Rack (20FR)", "40' Flat Rack (40FR)", "20' Tank (20TK)"];
  const PKG = ['Pallets', 'Cartons', 'Bags', 'Drums', 'Crates', 'Bales', 'Rolls', 'Pieces', 'Bulk'];

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let form, opts = {}, changeT;

  /* ---------- carriers ---------- */
  let carrierEl = null, PREF = { order: [], hidden: [] }, showHidden = false;
  /* personal carrier list: order + hidden ids (set from the Carrier connections page) */
  function setCarrierPref(p) { PREF = { order: Array.isArray(p?.order) ? p.order : [], hidden: Array.isArray(p?.hidden) ? p.hidden : [] }; }
  function sortedCarriers() { const pos = new Map(PREF.order.map((id, i) => [id, i])); return CARRIERS.map((c, i) => [c, pos.has(c.id) ? pos.get(c.id) : 1e6 + i]).sort((a, b) => a[1] - b[1]).map(x => x[0]); }
  function setCustomCarriers(list) {
    for (let i = CARRIERS.length - 1; i >= 0; i--) if (CARRIERS[i].custom) CARRIERS.splice(i, 1);
    (list || []).forEach(c => CARRIERS.push({ id: c.id, name: c.name, full: c.full || c.name, modes: c.modes && c.modes.length ? c.modes : ['FCL'], custom: true }));
  }
  function rerenderCarriers() { if (carrierEl) { renderCarriers(carrierEl); syncMode(); } }
  function renderCarriers(el) {
    carrierEl = el;
    if (el.nextElementSibling && el.nextElementSibling.classList.contains('carrier-actions')) el.nextElementSibling.remove();
    el.innerHTML = sortedCarriers().map(c => `<label class="carrier" data-cid="${esc(c.id)}" data-modes="${esc(c.modes.join(' '))}"><input type="checkbox" name="carriers" value="${esc(c.id)}"><span class="cmark">${esc(c.name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase())}</span><span class="ctext"><span class="cname">${esc(c.name)}</span><small>${esc(c.full)}</small></span></label>`).join('');
    const bar = document.createElement('div');
    bar.className = 'carrier-actions';
    bar.innerHTML = `<button type="button" class="linkbtn" data-sel="all">Select all</button><button type="button" class="linkbtn" data-sel="none">Clear</button><button type="button" class="linkbtn" data-sel="hidden" hidden></button><a href="#" class="linkbtn" data-nav="carriers" title="Hide, show and reorder carriers for your own booking screen">⚙ Customize list</a><span class="ccount"></span>`;
    el.after(bar);
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-sel]'); if (!b) return;
      if (b.dataset.sel === 'hidden') { showHidden = !showHidden; syncMode(); return; }
      $$('input[name=carriers]', el).forEach(i => { if (b.dataset.sel === 'none') i.checked = false; else if (!i.closest('.carrier').hidden) i.checked = true; }); fire();
    });
  }
  const carrierById = id => CARRIERS.find(c => c.id === id);

  /* ---------- repeating rows ---------- */
  function ctrRow(v = {}) {
    return `<div class="rowcard ctr-row"><div class="rowhead"><strong class="rownum"></strong><button type="button" class="rm" title="Remove line" aria-label="Remove line">✕</button></div>
<div class="g g4"><label class="f"><span>Quantity<b>*</b></span><input type="number" min="1" data-k="qty" data-req value="${esc(v.qty ?? 1)}"></label>
<label class="f span3"><span>Container type<b>*</b></span><select data-k="type" data-req><option value="">Select type…</option>${CTYPES.map(t => `<option ${v.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
<div class="g g3 reefer-only"><label class="f"><span>Set temperature (°C)</span><input data-k="temp" placeholder="e.g. -18" value="${esc(v.temp)}"></label><label class="f"><span>Ventilation</span><input data-k="vent" placeholder="e.g. Closed / 25 CBM/h" value="${esc(v.vent)}"></label><label class="f"><span>Humidity</span><input data-k="humidity" placeholder="e.g. Off / 65%" value="${esc(v.humidity)}"></label></div>
<div class="g g2"><label class="f"><span>Container comments</span><input data-k="comments" placeholder="e.g. Food grade, clean & dry" value="${esc(v.comments)}"></label>
<label class="chk"><input type="checkbox" data-k="soc" ${v.soc ? 'checked' : ''}><span>Shipper owned (SOC)</span></label></div></div>`;
  }
  function cargoRow(v = {}) {
    return `<div class="rowcard cargo-row"><div class="rowhead"><strong class="rownum"></strong><button type="button" class="rm" title="Remove line" aria-label="Remove line">✕</button></div>
<div class="g g3"><label class="f"><span>HS code<b>*</b></span><input data-k="hs" data-req placeholder="e.g. 8471.30" value="${esc(v.hs)}"></label>
<label class="f span2"><span>Cargo description<b>*</b></span><input data-k="desc" data-req placeholder="e.g. Laptop computers, packed on pallets" value="${esc(v.desc)}"></label></div>
<div class="g g4"><label class="f"><span>Packages</span><input type="number" min="0" data-k="pkgs" placeholder="0" value="${esc(v.pkgs)}"></label>
<label class="f"><span>Package type</span><select data-k="pkgtype"><option value="">Select…</option>${PKG.map(p => `<option ${v.pkgtype === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
<label class="f"><span>Gross weight (excl. tare)<b>*</b></span><input type="number" min="0" step="any" data-k="gross" data-req placeholder="0" value="${esc(v.gross)}"></label>
<label class="f"><span>Unit</span><select data-k="wunit"><option ${v.wunit !== 'LB' ? 'selected' : ''}>KG</option><option ${v.wunit === 'LB' ? 'selected' : ''}>LB</option></select></label></div>
<div class="g g4"><label class="f"><span>Net weight</span><input type="number" min="0" step="any" data-k="net" placeholder="0" value="${esc(v.net)}"></label>
<label class="f"><span>Gross volume</span><input type="number" min="0" step="any" data-k="vol" placeholder="0" value="${esc(v.vol)}"></label>
<label class="f"><span>Unit</span><select data-k="vunit"><option ${v.vunit !== 'CFT' ? 'selected' : ''}>CBM</option><option ${v.vunit === 'CFT' ? 'selected' : ''}>CFT</option></select></label>
<label class="chk haz-toggle"><input type="checkbox" data-k="haz" ${v.haz ? 'checked' : ''}><span>Hazardous (DG)</span></label></div>
<div class="g g4 haz-only"><label class="f"><span>UN number<b>*</b></span><input data-k="un" placeholder="UN1234" value="${esc(v.un)}"></label><label class="f"><span>IMO class<b>*</b></span><input data-k="imo" placeholder="e.g. 3" value="${esc(v.imo)}"></label><label class="f"><span>Packing group</span><select data-k="pg"><option value="">—</option>${['I', 'II', 'III'].map(p => `<option ${v.pg === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label><label class="f"><span>Flash point (°C)</span><input data-k="flash" value="${esc(v.flash)}"></label></div></div>`;
  }
  const RH = `<div class="rowhead"><strong class="rownum"></strong><button type="button" class="rm" title="Remove line" aria-label="Remove line">✕</button></div>`;
  const inp = (lbl, k, v, o = {}) => `<label class="f${o.cls ? ' ' + o.cls : ''}"><span>${lbl}${o.req ? '<b>*</b>' : ''}</span><input${o.num ? ' type="number" min="0" step="any"' : ''} data-k="${k}"${o.req ? ' data-req' : ''} placeholder="${o.ph || ''}" value="${esc(v[k] ?? (o.def ?? ''))}"></label>`;
  const sel = (lbl, k, v, list, o = {}) => `<label class="f${o.cls ? ' ' + o.cls : ''}"><span>${lbl}${o.req ? '<b>*</b>' : ''}</span><select data-k="${k}"${o.req ? ' data-req' : ''}><option value="">Select…</option>${list.map(t => `<option ${v[k] === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const cb = (lbl, k, v) => `<label class="chk"><input type="checkbox" data-k="${k}" ${v[k] ? 'checked' : ''}><span>${lbl}</span></label>`;
  function oogRow(v = {}) {
    return `<div class="rowcard oog-row">${RH}
<div class="g g4">${inp('Quantity', 'qty', v, { num: 1, req: 1, def: 1 })}${sel('Equipment type', 'type', v, OOG_TYPES, { req: 1, cls: 'span3' })}</div>
<div class="subhead">Cargo dimensions per unit (cm / kg)</div>
<div class="g g4">${inp('Length', 'l', v, { num: 1, req: 1 })}${inp('Width', 'w', v, { num: 1, req: 1 })}${inp('Height', 'h', v, { num: 1, req: 1 })}${inp('Weight per unit (kg)', 'wt', v, { num: 1, req: 1 })}</div>
<div class="subhead">Out-of-gauge (cm beyond container)</div>
<div class="g g4">${inp('Over height', 'oh', v, { num: 1, ph: '0' })}${inp('Over width L / R', 'ow', v, { ph: 'e.g. 20 / 20' })}${inp('Over length F / B', 'ol', v, { ph: 'e.g. 0 / 0' })}${cb('Drawings / photos available', 'docs', v)}</div>
<div class="g">${inp('Lifting, lashing & securing notes', 'notes', v, { ph: 'Lifting points, centre of gravity, lashing requirements…' })}</div></div>`;
  }
  function bbRow(v = {}) {
    return `<div class="rowcard bb-row">${RH}
<div class="g g4">${inp('Item description', 'desc', v, { req: 1, cls: 'span2', ph: 'e.g. Transformer, steel beams, yacht' })}${inp('Pieces', 'pcs', v, { num: 1, req: 1, def: 1 })}${sel('Packaging', 'pack', v, BB_PACK)}</div>
<div class="g g4">${inp('Length (cm)', 'l', v, { num: 1, req: 1 })}${inp('Width (cm)', 'w', v, { num: 1, req: 1 })}${inp('Height (cm)', 'h', v, { num: 1, req: 1 })}${inp('Weight per piece (kg)', 'wt', v, { num: 1, req: 1 })}</div>
<div class="g g4">${inp('Lifting / COG / lashing notes', 'notes', v, { cls: 'span3', ph: 'Lifting points, spreader bar needed, centre of gravity…' })}${cb('Stackable', 'stack', v)}</div></div>`;
  }
  function roroRow(v = {}) {
    return `<div class="rowcard roro-row">${RH}
<div class="g g4">${sel('Unit type', 'type', v, RORO_TYPES, { req: 1 })}${inp('Quantity', 'qty', v, { num: 1, req: 1, def: 1 })}${inp('Make / model', 'model', v, { req: 1, ph: 'e.g. Toyota Land Cruiser' })}${inp('Year', 'year', v, { ph: 'e.g. 2024' })}</div>
<div class="g g4">${inp('VIN / serial no(s).', 'vin', v, { cls: 'span2', ph: 'Comma separated if several' })}${sel('Condition', 'cond', v, ['Running (self-driven)', 'Non-running (towable)', 'Static — needs Mafi / roll trailer'], { req: 1, cls: 'span2' })}</div>
<div class="g g4">${inp('Length (cm)', 'l', v, { num: 1 })}${inp('Width (cm)', 'w', v, { num: 1 })}${inp('Height (cm)', 'h', v, { num: 1 })}${inp('Weight per unit (kg)', 'wt', v, { num: 1 })}</div>
<div class="g">${inp('Notes', 'notes', v, { ph: 'Personal effects inside? Keys, battery disconnected, fuel level…' })}</div></div>`;
  }
  function airRow(v = {}) {
    return `<div class="rowcard air-row">${RH}
<div class="g g4">${inp('Pieces', 'pcs', v, { num: 1, req: 1, def: 1 })}${sel('Packaging', 'pack', v, AIR_PACK)}${inp('Weight per piece (kg)', 'wt', v, { num: 1, req: 1 })}${cb('Stackable', 'stack', v)}</div>
<div class="g g4">${inp('Length (cm)', 'l', v, { num: 1, req: 1 })}${inp('Width (cm)', 'w', v, { num: 1, req: 1 })}${inp('Height (cm)', 'h', v, { num: 1, req: 1 })}<div class="f"><span>Volumetric wt.</span><div class="calc vw-out">—</div></div></div></div>`;
  }
  function truckRow(v = {}) {
    return `<div class="rowcard truck-row">${RH}
<div class="g g4">${inp('Quantity', 'qty', v, { num: 1, req: 1, def: 1 })}${sel('Truck / trailer type', 'type', v, TRUCK_EQ, { req: 1, cls: 'span3' })}</div>
<div class="g g4">${inp('Container no(s). (drayage)', 'cont', v, { cls: 'span2', ph: 'e.g. MSCU1234567 — comma separated' })}${inp('Distance (miles)', 'miles', v, { num: 1, ph: 'e.g. 662' })}${inp('Extra stops', 'stops', v, { ph: 'e.g. Orlando, FL' })}</div>
<div class="g g4">${cb('Liftgate needed', 'liftgate', v)}${cb('Tarps / straps (flatbed)', 'tarps', v)}${cb('Team drivers', 'team', v)}${cb('Temperature controlled', 'reefer', v)}</div>
<div class="g">${inp('Loading / delivery instructions', 'notes', v, { ph: 'Dock hours, appointment no., forklift on site, driver assist…' })}</div></div>`;
  }
  const ROWS = {
    truck: { sel: '#truck-rows', tpl: truckRow, label: 'Truck' },
    ctr: { sel: '#ctr-rows', tpl: ctrRow, label: 'Container' }, oog: { sel: '#oog-rows', tpl: oogRow, label: 'OOG unit' },
    bb: { sel: '#bb-rows', tpl: bbRow, label: 'Breakbulk item' }, roro: { sel: '#roro-rows', tpl: roroRow, label: 'RoRo unit' },
    air: { sel: '#air-rows', tpl: airRow, label: 'Air piece' }, cargo: { sel: '#cargo-rows', tpl: cargoRow, label: 'Commodity' }
  };
  const getMode = () => (form && form.elements.mode && form.elements.mode.value) || 'FCL';
  const num = x => parseFloat(x) || 0;
  function addRow(kind, v) {
    const box = $(ROWS[kind].sel, form); if (!box) return;
    box.insertAdjacentHTML('beforeend', ROWS[kind].tpl(v)); renumber(); syncRowState();
  }
  function renumber() {
    for (const k in ROWS) {
      const rows = $$(ROWS[k].sel + ' > .rowcard', form);
      rows.forEach((r, i) => { $('.rownum', r).textContent = `${ROWS[k].label} line ${i + 1}`; $('.rm', r).hidden = rows.length === 1; });
    }
  }
  function syncMode() {
    const m = getMode(), air = m === 'AIR', trk = m === 'TRUCK';
    $$('[data-mode-show]', form).forEach(b => b.hidden = !b.dataset.modeShow.split(' ').includes(m));
    $$('.cargo-row [data-k=hs]', form).forEach(i => { if (trk) i.removeAttribute('data-req'); else i.setAttribute('data-req', ''); const s = i.closest('.f')?.querySelector('span'); if (s) s.innerHTML = trk ? 'HS code (optional)' : 'HS code<b>*</b>'; });
    let nHid = 0;
    $$('.carrier[data-modes]').forEach(l => { const inp = l.querySelector('input'), on = l.dataset.modes.split(' ').includes(m), mine = on && PREF.hidden.includes(inp.value);
      if (mine) nHid++; l.hidden = !on || (mine && !showHidden && !inp.checked); l.classList.toggle('is-pref-hidden', mine); if (!on) inp.checked = false; });
    const hb = $('.carrier-actions [data-sel=hidden]'); if (hb) { hb.hidden = !nHid; hb.textContent = showHidden ? `Hide ${nHid} hidden` : `Show ${nHid} hidden`; }
    $$('.carrier-who').forEach(e => e.textContent = MODES[m].who);
    $$('[data-mode-label]').forEach(e => e.textContent = MODES[m].label);
    $$('span[data-air], span[data-truck]', form).forEach(sp => { if (sp.dataset.sea === undefined) sp.dataset.sea = sp.innerHTML; const star = /<b>\*<\/b>/.test(sp.dataset.sea) ? '<b>*</b>' : ''; const alt = trk ? sp.dataset.truck : air ? sp.dataset.air : null; sp.innerHTML = alt ? esc(alt) + star : sp.dataset.sea; });
    $$('[data-ph-air], [data-ph-truck]', form).forEach(i => { if (i.dataset.phSea === undefined) i.dataset.phSea = i.placeholder; i.placeholder = (trk ? i.dataset.phTruck : air ? i.dataset.phAir : null) || i.dataset.phSea; });
    const mv = form.elements.move_type, kind = trk ? 'truck' : air ? 'air' : 'sea';
    if (mv && mv.dataset.mode !== kind) {
      const list = trk ? MOVE_TRUCK : air ? MOVE_AIR : MOVE_SEA, prev = mv.dataset.mode === 'truck' ? MOVE_TRUCK : mv.dataset.mode === 'air' ? MOVE_AIR : MOVE_SEA, idx = Math.max(0, prev.indexOf(mv.value)), keep = list.includes(mv.value) ? mv.value : null;
      mv.innerHTML = `<option value="">${trk ? 'Select service…' : 'Select move type…'}</option>` + list.map(o => `<option>${o}</option>`).join('');
      mv.value = keep || list[Math.min(idx, list.length - 1)]; mv.dataset.mode = kind;
    }
    $$('.vw-out', form).forEach(o => { const r = o.closest('.air-row'), v = rowVals(r); const vw = num(v.l) * num(v.w) * num(v.h) / 6000 * (num(v.pcs) || 1); o.textContent = vw ? Math.round(vw * 10) / 10 + ' kg' : '—'; });
    const mt = $('.mode-totals', form); if (mt) { const t = totals(collect()); mt.innerHTML = modeTotalsHTML(m, t); }
  }
  function modeTotalsHTML(m, t) {
    if (m === 'AIR') return `<div><small>Pieces</small><strong>${t.pcs}</strong></div><div><small>Actual weight</small><strong>${t.airKg.toLocaleString()} kg</strong></div><div><small>Volumetric (÷6000)</small><strong>${t.volKg.toLocaleString()} kg</strong></div><div class="hl"><small>Chargeable weight</small><strong>${t.chg.toLocaleString()} kg</strong></div>`;
    if (m === 'FCL') return `<div><small>Containers</small><strong>${t.units}</strong></div><div class="hl"><small>TEU</small><strong>${t.teu}</strong></div>`;
    if (m === 'TRUCK') return `<div><small>Trucks</small><strong>${t.units}</strong></div><div class="hl"><small>Distance</small><strong>${t.miles ? t.miles.toLocaleString() + ' mi' : '—'}</strong></div><div><small>Cargo weight</small><strong>${Math.round(t.kg * 2.20462).toLocaleString()} lb</strong></div>`;
    const lbl = { OOG: 'OOG units', BB: 'Pieces', RORO: 'Units' }[m];
    return `<div><small>${lbl}</small><strong>${t.units}</strong></div><div><small>Total weight</small><strong>${t.eqKg.toLocaleString()} kg</strong></div><div class="hl"><small>Total volume</small><strong>${t.eqCbm} CBM</strong></div>${m === 'BB' ? `<div><small>Freight tons (W/M)</small><strong>${t.ft}</strong></div>` : ''}`;
  }
  function syncRowState() {
    $$('.ctr-row', form).forEach(r => { r.classList.toggle('is-reefer', /Reefer/.test($('[data-k=type]', r).value)); });
    $$('.cargo-row', form).forEach(r => {
      const on = $('[data-k=haz]', r).checked; r.classList.toggle('is-haz', on);
      $$('.haz-only [data-k=un], .haz-only [data-k=imo]', r).forEach(i => on ? i.setAttribute('data-req', '') : i.removeAttribute('data-req'));
    });
    $$('[data-disable-unless]', form).forEach(i => { const c = form.elements[i.dataset.disableUnless]; i.disabled = !(c && c.checked); });
    $$('[data-optblock]', form).forEach(b => { const c = form.elements[b.dataset.optblock]; b.hidden = !(c && c.checked); });
    syncMode();
  }

  /* ---------- collect / fill ---------- */
  const rowVals = r => { const o = {}; $$('[data-k]', r).forEach(i => o[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value.trim()); return o; };
  function collect() {
    const d = { carriers: [] };
    for (const el of form.elements) {
      if (!el.name || el.disabled && el.type !== 'checkbox') continue;
      if (el.name === 'carriers') { if (el.checked) d.carriers.push(el.value); continue; }
      if (el.type === 'radio') { if (el.checked) d[el.name] = el.value; continue; }
      if (el.type === 'checkbox') d[el.name] = el.checked; else d[el.name] = el.value.trim();
    }
    d.mode = d.mode || 'FCL';
    d.containers = $$('.ctr-row', form).map(rowVals);
    ['oog', 'bb', 'roro', 'air', 'truck'].forEach(k => d[k] = $$('.' + k + '-row', form).map(rowVals));
    d.cargo = $$('.cargo-row', form).map(rowVals);
    return d;
  }
  function fill(d) {
    if (!d) return;
    for (const el of form.elements) {
      if (!el.name || el.dataset.noFill !== undefined) continue;
      if (el.name === 'carriers') el.checked = (d.carriers || []).includes(el.value);
      else if (el.type === 'radio') el.checked = el.value === (d[el.name] || el.defaultChecked && el.value);
      else if (el.type === 'checkbox') el.checked = !!d[el.name];
      else if (d[el.name] !== undefined) el.value = d[el.name];
    }
    for (const k in ROWS) {
      const box = $(ROWS[k].sel, form); if (!box) continue;
      const list = (k === 'ctr' ? d.containers : d[k]) || [{}];
      box.innerHTML = (list.length ? list : [{}]).map(ROWS[k].tpl).join('');
    }
    if (form.elements.move_type) { form.elements.move_type.dataset.mode = ''; }
    renumber(); syncRowState();
    if (d.move_type && form.elements.move_type) form.elements.move_type.value = d.move_type;
  }

  /* ---------- validation ---------- */
  const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  function labelOf(i) { const s = i.closest('.f')?.querySelector('span'); return (s ? s.textContent : i.name || 'Field').replace('*', '').trim(); }
  function mark(el) { (el.closest('.f, .carriers-wrap, .rule') || el).classList.add('invalid'); }
  function validate(scope = form) {
    const errs = [];
    $$('.invalid', scope).forEach(e => e.classList.remove('invalid'));
    $$('[data-req]', scope).forEach(i => {
      if (i.disabled || i.closest('[hidden]')) return;
      if (!String(i.value).trim()) { mark(i); errs.push(labelOf(i) + ' is required'); }
    });
    const cw = $('.carriers-wrap', scope);
    if (cw && !$$('input[name=carriers]:checked', form).length) { mark(cw); errs.push('Select at least one shipping line'); }
    const rule = $('.rule', scope);
    if (rule) {
      const v = n => (form.elements[n]?.value || '').trim();
      if (!v('dep_date') && !v('del_date') && !(v('vessel') && v('voyage'))) { mark(rule); errs.push('Enter Earliest Departure, Latest Delivery, or Vessel + Voyage'); }
    }
    [['partner_emails', 9], ['contact_email', 1]].forEach(([n, max]) => {
      const i = form.elements[n]; if (!i || !scope.contains(i) || !i.value.trim()) return;
      const list = i.value.split(/[,;]/).map(s => s.trim()).filter(Boolean);
      if (list.some(e => !EMAIL.test(e))) { mark(i); errs.push(labelOf(i) + ': check email format'); }
      else if (list.length > max) { mark(i); errs.push(labelOf(i) + `: max ${max} address${max > 1 ? 'es' : ''}`); }
    });
    if (errs.length) {
      const first = $('.invalid', scope);
      first && first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast(errs[0] + (errs.length > 1 ? ` (+${errs.length - 1} more)` : ''), 'err');
    }
    return errs;
  }
  function missingRequired() {
    const out = [];
    $$('[data-req]', form).forEach(i => { if (i.disabled || i.closest('[hidden]')) return; if (!String(i.value).trim()) out.push({ label: labelOf(i), el: i }); });
    if (!$$('input[name=carriers]:checked', form).length) out.push({ label: 'Carriers to send to', el: $('.carriers-wrap', form) });
    const v = n => (form.elements[n]?.value || '').trim();
    if (!v('dep_date') && !v('del_date') && !(v('vessel') && v('voyage'))) out.push({ label: 'Departure / delivery date or vessel + voyage', el: $('.rule', form) });
    return out;
  }
  function sectionProgress(sec) {
    const req = $$('[data-req]', sec).filter(i => !i.disabled && !i.closest('[hidden]'));
    let total = req.length, done = req.filter(i => String(i.value).trim()).length;
    if ($('.carriers-wrap', sec)) { total++; if ($$('input[name=carriers]:checked', form).length) done++; }
    if ($('.rule', sec)) { total++; const v = n => (form.elements[n]?.value || '').trim(); if (v('dep_date') || v('del_date') || (v('vessel') && v('voyage'))) done++; }
    if (!total) { const any = $$('input,select,textarea', sec).some(i => i.type !== 'checkbox' && i.type !== 'button' && i.value.trim() && !i.defaultValue); return any ? 1 : 0; }
    return done / total;
  }

  /* ---------- formatting ---------- */
  const fmtDate = s => { if (!s) return ''; const d = new Date(s + 'T00:00:00'); return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const code = t => (String(t).match(/\((.+)\)/) || [, t])[1];
  function ctrSummary(d) {
    const m = d.mode || 'FCL', t = totals(d);
    if (m === 'FCL') return (d.containers || []).filter(c => c.type).map(c => `${c.qty || 1}x${code(c.type)}`).join(' + ');
    if (m === 'OOG') return (d.oog || []).filter(c => c.type).map(c => `${c.qty || 1}x${code(c.type)}`).join(' + ') + ' OOG';
    if (m === 'BB') return t.units ? `${t.units} pcs breakbulk · ${t.eqCbm} CBM` : '';
    if (m === 'RORO') return t.units ? `${t.units} RoRo unit${t.units > 1 ? 's' : ''}` : '';
    if (m === 'AIR') return t.units ? `${t.units} pcs · ${t.chg} kg chargeable` : '';
    if (m === 'TRUCK') return [(d.truck || []).filter(c => c.type).map(c => `${c.qty || 1} x ${c.type}`).join(' + '), t.miles && `${t.miles} mi`].filter(Boolean).join(' · ');
    return '';
  }
  function totals(d) {
    let kg = 0, cbm = 0;
    (d.cargo || []).forEach(c => { const g = parseFloat(c.gross) || 0, v = parseFloat(c.vol) || 0; kg += c.wunit === 'LB' ? g * 0.45359237 : g; cbm += c.vunit === 'CFT' ? v * 0.0283168 : v; });
    const m = d.mode || 'FCL', r2 = x => Math.round(x * 100) / 100;
    const teu = (d.containers || []).reduce((s, c) => s + (parseInt(c.qty) || 0) * (/^20/.test(c.type) ? 1 : /^4/.test(c.type) ? 2 : 0), 0);
    const rows = { FCL: d.containers, OOG: d.oog, BB: d.bb, RORO: d.roro, AIR: d.air, TRUCK: d.truck }[m] || [];
    const miles = m === 'TRUCK' ? Math.max(0, ...(d.truck || []).map(r => num(r.miles))) : 0;
    const q = r => num(r.qty || r.pcs) || 0;
    const units = rows.reduce((s, r) => s + q(r), 0);
    const eqKg = Math.round(rows.reduce((s, r) => s + q(r) * num(r.wt), 0));
    const eqCbm = r2(rows.reduce((s, r) => s + q(r) * num(r.l) * num(r.w) * num(r.h) / 1e6, 0));
    const airKg = m === 'AIR' ? eqKg : 0, volKg = m === 'AIR' ? Math.round(eqCbm * 1e6 / 6000 * 10) / 10 : 0;
    return { miles, kg: Math.round(kg), cbm: r2(cbm), teu, units, pcs: units, eqKg, eqCbm, airKg, volKg, chg: Math.ceil(Math.max(airKg || kg, volKg) * 2) / 2, ft: r2(Math.max(eqKg / 1000, eqCbm)) };
  }
  function summary(d) {
    const t = totals(d);
    return {
      from: d.pol || d.receipt || '', to: d.pod || d.delivery || '',
      etd: fmtDate(d.etd || d.dep_date), eta: fmtDate(d.eta || d.del_date),
      vessel: [d.vessel, d.voyage].filter(Boolean).join(' / '),
      ctrs: ctrSummary(d), carriers: (d.carriers || []).map(id => carrierById(id)?.name).filter(Boolean),
      ...t, ref: d.fwd_ref || '', move: d.move_type || '', mode: d.mode || 'FCL', modeLabel: MODES[d.mode || 'FCL'].label
    };
  }
  function subject(d, carrierName) {
    const s = summary(d);
    if (s.mode === 'TRUCK') return `Load Tender${carrierName ? ' to ' + carrierName : ''} | ${s.from || '—'} → ${s.to || '—'} | ${s.ctrs || 'Truck TBA'}${s.etd ? ' | Pick-up ' + s.etd : ''}${s.ref ? ' | Ref ' + s.ref : ''}`;
    return `${s.mode === 'AIR' ? 'Air Freight' : s.modeLabel} ${d.dir === 'Import' ? 'Import ' : ''}Booking Request${carrierName ? ' to ' + carrierName : ''} | ${s.from || '—'} → ${s.to || '—'} | ${s.ctrs || 'Containers TBA'}${s.ref ? ' | Ref ' + s.ref : ''}`;
  }
  function buildText(d, carrierName) {
    const L = [], line = (k, v) => { if (v !== undefined && v !== null && String(v).trim() !== '' && v !== false) L.push(`${k}: ${v === true ? 'Yes' : v}`); };
    const head = t => { L.push(''); L.push(`== ${t} ==`); };
    const TK = d.mode === 'TRUCK';
    L.push(`Dear ${carrierName ? carrierName + ' ' : ''}${TK ? 'Dispatch' : d.mode === 'AIR' ? 'Cargo Sales / Reservations' : 'Booking'} Team,`, '', TK ? `Please confirm the following load tender on behalf of ${BRAND} (US domestic trucking).` : `Please confirm the following booking request on behalf of ${BRAND}.`);
    head('GENERAL'); line('Shipment mode', MODES[d.mode || 'FCL'].label + (!TK && d.dir ? ' · ' + d.dir : ''));
    const iata = (d.iata_code || CO.iata || '').trim();
    if (!TK && d.share_iata !== false && iata) line(d.mode === 'AIR' ? 'IATA agent code (booking agent)' : 'MGL IATA no.', iata + (CO.cass && d.mode === 'AIR' ? ` / CASS ${CO.cass}` : ''));
    if (CO.fmc) line('FMC OTI licence', CO.fmc); if (CO.scac) line('Forwarder SCAC', CO.scac);
    line('Contract number', d.contract); line('Booking office', d.booking_office); line('Carrier booking no. (amendment)', d.carrier_bkg);
    if (!TK && d.nofile) line('Carrier does NOT file — Filer ID/SCAC', d.filer_id || 'Yes');
    if (!TK) { line('Requested no. of B/Ls', d.bl_count); line('Distinct release no. per container', d.distinct_release); }
    head('PARTIES');
    line('Shipper', d.shipper); line('Forwarder', d.forwarder); line('Consignee', d.consignee); line('Notify party', d.notify);
    head('REFERENCES');
    line("Shipper's ref(s)", d.shipper_ref); line("Forwarder's ref(s)", d.fwd_ref); line('PO number(s)', d.po);
    head('ROUTING');
    if (TK) {
      line('Service', d.move_type);
      line('Pick-up location', d.pol); line('Pick-up address', d.receipt); line('Pick-up date', fmtDate(d.dep_date)); line('Pick-up appointment', fmtDate(d.etd));
      line('Delivery location', d.pod); line('Delivery address', d.delivery); line('Deliver by', fmtDate(d.del_date)); line('Delivery appointment', fmtDate(d.eta));
      line('Truck / trailer no.', d.vessel); line('Driver name & phone', d.voyage);
      head('TRUCKS / EQUIPMENT');
      (d.truck || []).forEach((c, i) => {
        L.push(`${i + 1}. ${c.qty || 1} x ${c.type || 'TBA'}${c.miles ? ` | ${c.miles} miles` : ''}${c.stops ? ` | Extra stop(s): ${c.stops}` : ''}`);
        const x = [c.cont && 'Container(s): ' + c.cont, c.liftgate && 'Liftgate', c.tarps && 'Tarps / straps', c.team && 'Team drivers', c.reefer && 'Temperature controlled'].filter(Boolean).join(' | '); if (x) L.push('   ' + x);
        if (c.notes) L.push('   Instructions: ' + c.notes);
      });
    } else {
    line('Move type', d.move_type);
    if (d.pre_on) line('Pre-carriage', [d.pre_mode, d.pre_from, fmtDate(d.pre_date)].filter(Boolean).join(' | '));
    line('Place of receipt', d.receipt); line('Earliest departure', fmtDate(d.dep_date));
    const A = d.mode === 'AIR';
    line(A ? 'Airport of departure' : 'Port of load', d.pol); line(A ? 'Flight date' : 'ETD', fmtDate(d.etd)); line(A ? 'Airport of destination' : 'Port of discharge', d.pod); line('ETA', fmtDate(d.eta));
    line(A ? 'Airline / Flight no.' : 'Vessel / Voyage', [d.vessel, d.voyage].filter(Boolean).join(' / '));
    line('Place of delivery', d.delivery); line('Latest delivery', fmtDate(d.del_date));
    if (d.on_on) line('On-carriage', [d.on_mode, d.on_to, fmtDate(d.on_date)].filter(Boolean).join(' | '));
    }
    const m = d.mode || 'FCL', T = totals(d), dims = c => (c.l || c.w || c.h) ? `${c.l || '?'} x ${c.w || '?'} x ${c.h || '?'} cm` : '';
    const J = a => a.filter(Boolean).join(' | ');
    if (!TK) head({ FCL: 'EQUIPMENT', OOG: 'OUT-OF-GAUGE EQUIPMENT', BB: 'BREAKBULK ITEMS', RORO: 'RORO UNITS', AIR: 'AIR FREIGHT PIECES' }[m]);
    if (m === 'FCL') (d.containers || []).forEach((c, i) => {
      L.push(`${i + 1}. ${c.qty || 1} x ${c.type || 'TBA'}${c.soc ? ' (SOC)' : ''}${c.temp ? ` | Temp ${c.temp}°C` : ''}${c.vent ? ` | Vent ${c.vent}` : ''}${c.humidity ? ` | Humidity ${c.humidity}` : ''}${c.comments ? ` | ${c.comments}` : ''}`);
    });
    if (m === 'OOG') (d.oog || []).forEach((c, i) => {
      L.push(`${i + 1}. ${c.qty || 1} x ${c.type || 'TBA'}`);
      L.push('   ' + J([dims(c) && 'Cargo ' + dims(c), c.wt && `${c.wt} kg/unit`]));
      const o = J([c.oh && `Over height ${c.oh} cm`, c.ow && `Over width L/R ${c.ow} cm`, c.ol && `Over length F/B ${c.ol} cm`]); if (o) L.push('   ' + o);
      if (c.docs) L.push('   Drawings / photos available'); if (c.notes) L.push('   Notes: ' + c.notes);
    });
    if (m === 'BB') { (d.bb || []).forEach((c, i) => {
      L.push(`${i + 1}. ${c.pcs || 1} pc(s) — ${c.desc || 'TBA'}${c.pack ? ' (' + c.pack + ')' : ''}`);
      L.push('   ' + J([dims(c) && dims(c) + ' each', c.wt && `${c.wt} kg/pc`, c.stack ? 'Stackable' : 'Non-stackable']));
      if (c.notes) L.push('   Notes: ' + c.notes);
    }); L.push(`Totals: ${T.units} pcs | ${T.eqKg.toLocaleString()} kg | ${T.eqCbm} CBM | ${T.ft} freight tons (W/M)`); }
    if (m === 'RORO') { (d.roro || []).forEach((c, i) => {
      L.push(`${i + 1}. ${c.qty || 1} x ${c.type || 'Unit'} — ${J([c.model, c.year])}`);
      L.push('   ' + J([c.cond, dims(c), c.wt && `${c.wt} kg/unit`, c.vin && 'VIN/Serial: ' + c.vin]));
      if (c.notes) L.push('   Notes: ' + c.notes);
    }); L.push(`Totals: ${T.units} unit(s) | ${T.eqKg.toLocaleString()} kg | ${T.eqCbm} CBM`); }
    if (m === 'AIR') {
      line('Service level', d.air_service); line('Commodity type', d.air_commodity); line('Cargo ready date', fmtDate(d.air_ready)); line('Known shipper / screened', d.air_known);
      (d.air || []).forEach((c, i) => L.push(`${i + 1}. ${c.pcs || 1} x ${c.pack || 'piece'} | ${dims(c)} | ${c.wt || '?'} kg each${c.stack ? '' : ' | Non-stackable'}`));
      L.push(`Totals: ${T.pcs} pcs | Actual ${T.airKg.toLocaleString()} kg | Volumetric ${T.volKg.toLocaleString()} kg | Chargeable ${T.chg.toLocaleString()} kg`);
    }
    head('CARGO');
    (d.cargo || []).forEach((c, i) => {
      L.push(TK ? `${i + 1}. ${c.desc || '—'}${c.hs ? ' (HS ' + c.hs + ')' : ''}` : `${i + 1}. HS ${c.hs || '—'} — ${c.desc || '—'}`);
      const p = [c.pkgs && `${c.pkgs} ${c.pkgtype || 'pkgs'}`, c.gross && `Gross ${c.gross} ${c.wunit}`, c.net && `Net ${c.net} ${c.wunit}`, c.vol && `${c.vol} ${c.vunit}`].filter(Boolean).join(' | ');
      if (p) L.push('   ' + p);
      if (c.haz) L.push(`   HAZARDOUS: ${c.un || 'UN —'} | IMO class ${c.imo || '—'}${c.pg ? ' | PG ' + c.pg : ''}${c.flash ? ' | Flash point ' + c.flash + '°C' : ''}`);
    });
    const t = totals(d); L.push(TK ? `Total weight: ${Math.round(t.kg * 2.20462).toLocaleString()} LB (${t.kg.toLocaleString()} KG)${t.cbm ? ` | ${t.cbm} CBM` : ''}` : `Total gross weight (excl. tare): ${t.kg.toLocaleString()} KG${t.cbm ? ` | Total volume: ${t.cbm} CBM` : ''}`);
    head('PAYMENT');
    line('Charge type', d.charge_type); line('Payment term', d.pay_term); line('Payer', d.payer); line('Payment location', d.pay_location);
    if (d.comments) { head('COMMENTS'); L.push(d.comments); }
    L.push('', TK ? 'Kindly confirm the truck, driver details, pick-up appointment and rate (rate confirmation).' : d.mode === 'AIR' ? 'Kindly confirm space, routing, flight details, rate and acceptance cut-off.' : d.mode === 'FCL' ? 'Kindly confirm space, equipment availability, cut-offs and rate.' : 'Kindly confirm acceptance, stowage, space, cut-offs and rate.', '', 'Best regards,');
    if (d.contact_name) L.push(d.contact_name);
    L.push(BRAND); if (!TK && d.share_iata !== false && iata) L.push('IATA: ' + iata); if (d.contact_phone) L.push('Tel: ' + d.contact_phone); if (d.contact_email) L.push(d.contact_email);
    const out = [];
    L.forEach((l, i) => { if (/^== .* ==$/.test(l)) { const nx = L.slice(i + 1).find(x => x.trim() !== ''); if (!nx || /^== .* ==$/.test(nx) || /^Kindly confirm/.test(nx)) { if (out[out.length - 1] === '') out.pop(); return; } } out.push(l); });
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  /* ---------- outbox ---------- */
  function carrierEmails() { return LS.get('mgl_carrier_emails', {}); }
  function mailto(to, d, carrierName, bcc) {
    const cc = (d.partner_emails || '').split(/[,;]/).map(s => s.trim()).filter(Boolean);
    if (d.notify_me && d.contact_email) cc.push(d.contact_email);
    const p = [`subject=${encodeURIComponent(subject(d, carrierName))}`, `body=${encodeURIComponent(buildText(d, carrierName))}`];
    if (cc.length) p.unshift(`cc=${encodeURIComponent(cc.join(','))}`);
    if (bcc) p.unshift(`bcc=${encodeURIComponent(bcc)}`);
    return `mailto:${encodeURIComponent(to || '').replace(/%40/g, '@')}?${p.join('&')}`;
  }
  const sentKey = () => 'mgl_sent_' + (form.elements.fwd_ref?.value || 'draft');
  function renderOutbox(el, d) {
    d = d || collect();
    const emails = carrierEmails(), sent = LS.get(sentKey(), {});
    if (!d.carriers.length) { el.innerHTML = `<div class="ob-empty">No shipping lines selected yet. Choose one or more lines to build your outbox.</div>`; return; }
    el.innerHTML = `<div class="ob-list">${d.carriers.map(id => { const c = carrierById(id); return `<div class="ob-row ${sent[id] ? 'is-sent' : ''}" data-id="${id}">
      <div class="ob-name"><span class="cmark">${esc(c.name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase())}</span><div><strong>${esc(c.name)}</strong><small class="ob-status">${sent[id] ? 'Email opened ' + esc(sent[id]) : 'Ready'}</small></div></div>
      <input type="email" class="ob-email" placeholder="booking desk email" value="${esc(emails[id] || '')}" aria-label="${esc(c.name)} booking email">
      <div class="ob-btns"><a class="btn btn-sm btn-primary ob-send" href="#">Email</a><button type="button" class="btn btn-sm ob-copy">Copy</button></div></div>`; }).join('')}</div>
      <div class="ob-foot"><a class="btn ob-bcc" href="#">One email to all (BCC)</a><button type="button" class="btn ob-copyall">Copy request text</button><button type="button" class="btn ob-json">Download .json</button><button type="button" class="btn ob-print">Print / PDF</button></div>
      <p class="ob-tip">Booking-desk emails are saved in this browser for next time. Each "Email" opens your mail app with a pre-filled request for that line.</p>`;
    el.oninput = e => { if (!e.target.classList.contains('ob-email')) return; const em = carrierEmails(); em[e.target.closest('.ob-row').dataset.id] = e.target.value.trim(); LS.set('mgl_carrier_emails', em); };
    el.onclick = e => {
      const row = e.target.closest('.ob-row'), dd = collect();
      if (e.target.closest('.ob-send')) {
        e.preventDefault(); const c = carrierById(row.dataset.id), to = $('.ob-email', row).value.trim();
        if (!to) { $('.ob-email', row).classList.add('invalid-input'); $('.ob-email', row).focus(); toast(`Add ${c.name}'s booking desk email first`, 'err'); return; }
        $('.ob-email', row).classList.remove('invalid-input');
        location.href = mailto(to, dd, c.name);
        const s = LS.get(sentKey(), {}); s[c.id] = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); LS.set(sentKey(), s);
        row.classList.add('is-sent'); $('.ob-status', row).textContent = 'Email opened ' + s[c.id]; fire();
      } else if (e.target.closest('.ob-copy')) { copy(subject(dd, carrierById(row.dataset.id).name) + '\n\n' + buildText(dd, carrierById(row.dataset.id).name)); }
      else if (e.target.closest('.ob-bcc')) {
        e.preventDefault(); const list = dd.carriers.map(id => carrierEmails()[id]).filter(Boolean);
        if (!list.length) { toast('Add at least one booking desk email first', 'err'); return; }
        location.href = mailto(dd.contact_email || '', dd, '', list.join(','));
      } else if (e.target.closest('.ob-copyall')) copy(subject(dd) + '\n\n' + buildText(dd));
      else if (e.target.closest('.ob-json')) download(`booking-${dd.fwd_ref || 'request'}.json`, JSON.stringify(dd, null, 2), 'application/json');
      else if (e.target.closest('.ob-print')) printReq(dd);
    };
  }
  function openOutbox() {
    let m = $('#mgl-modal');
    if (!m) {
      m = document.createElement('div'); m.id = 'mgl-modal'; m.className = 'mgl-modal';
      m.innerHTML = `<div class="mgl-dialog" role="dialog" aria-modal="true" aria-labelledby="mgl-mt"><div class="mgl-mh"><div><h3 id="mgl-mt">Send booking request</h3><p class="mgl-sub"></p></div><button type="button" class="mgl-x" aria-label="Close">✕</button></div><pre class="mgl-preview"></pre><div class="mgl-ob"></div></div>`;
      document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target === m || e.target.closest('.mgl-x')) m.classList.remove('open'); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') m.classList.remove('open'); });
    }
    const d = collect();
    $('.mgl-sub', m).textContent = subject(d);
    $('.mgl-preview', m).textContent = buildText(d);
    renderOutbox($('.mgl-ob', m), d);
    m.classList.add('open');
  }
  function submit() { if (validate(form).length) return false; (opts.onSubmit || openOutbox)(); return true; }

  /* ---------- utilities ---------- */
  function toast(msg, type) {
    let t = $('#mgl-toast'); if (!t) { t = document.createElement('div'); t.id = 'mgl-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show ' + (type || ''); clearTimeout(t._h); t._h = setTimeout(() => t.className = '', 3200);
  }
  function copy(text) {
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast('Copied to clipboard', 'ok')).catch(() => {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Copied to clipboard', 'ok'); } catch (e) { toast('Copy failed — select the text manually', 'err'); } ta.remove();
    });
  }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  function printReq(d) {
    const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to print', 'err'); return; }
    w.document.write(`<title>${esc(subject(d))}</title><style>body{font:13px/1.5 system-ui,sans-serif;margin:40px;color:#111}h1{font-size:18px;margin:0 0 4px}pre{white-space:pre-wrap;font:12.5px/1.55 ui-monospace,Menlo,monospace}</style><h1>${BRAND} — ${d.mode === 'TRUCK' ? 'Load Tender' : 'Booking Request'}</h1><div>${esc(subject(d))}</div><hr><pre>${esc(buildText(d))}</pre>`);
    w.document.close(); w.focus(); w.print();
  }
  function genRef() { const n = new Date(); return `MGL-${String(n.getFullYear()).slice(2)}${String(n.getMonth() + 1).padStart(2, '0')}${String(n.getDate()).padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`; }

  /* ---------- templates & draft ---------- */
  function renderTemplates() {
    const sel = $('#tpl-select'); if (!sel) return;
    const t = LS.get('mgl_templates', {});
    sel.innerHTML = `<option value="">Load a saved template…</option>` + Object.keys(t).sort().map(k => `<option>${esc(k)}</option>`).join('');
  }
  function fire() { clearTimeout(changeT); changeT = setTimeout(() => { const d = collect(); if (!opts.noDraft) LS.set('mgl_draft', d); opts.onChange && opts.onChange(d); }, 120); }

  /* ---------- init ---------- */
  function init(f, o = {}) {
    form = f; opts = o;
    const cEl = $('#carriers', form) || $('#carriers'); if (cEl) renderCarriers(cEl);
    ['ctr', 'oog', 'bb', 'roro', 'air', 'cargo'].forEach(k => addRow(k));
    form.addEventListener('click', e => {
      const a = e.target.closest('[data-add]'); if (a) { addRow(a.dataset.add); fire(); return; }
      const r = e.target.closest('.rm'); if (r) { r.closest('.rowcard').remove(); renumber(); fire(); return; }
      if (e.target.closest('[data-genref]')) { if (opts.genRef) opts.genRef(); else { form.elements.fwd_ref.value = genRef(); fire(); } return; }
      if (e.target.closest('#tpl-save')) {
        const n = (form.elements.tpl_name?.value || '').trim(); if (!n) { toast('Type a template name first', 'err'); form.elements.tpl_name?.focus(); return; }
        const t = LS.get('mgl_templates', {}); const d = collect(); delete d.tpl_name; t[n] = d; LS.set('mgl_templates', t); renderTemplates(); toast(`Template "${n}" saved`, 'ok'); return;
      }
      if (e.target.closest('[data-action=reset]')) {
        if (opts.onReset) { opts.onReset(); return; }
        if (!confirmReset()) return; LS.del('mgl_draft'); form.reset(); fill({ forwarder: form.elements.forwarder?.defaultValue, notify_me: true, mode: 'FCL' }); renderTemplates(); fire(); toast('Form cleared', 'ok'); return;
      }
    });
    form.addEventListener('change', e => {
      if (e.target.id === 'tpl-select' && e.target.value) { const t = LS.get('mgl_templates', {})[e.target.value]; if (t) { fill(t); toast(`Template "${e.target.value}" loaded`, 'ok'); } e.target.value = ''; }
      if (e.target.closest('.invalid') && String(e.target.value).trim()) e.target.closest('.invalid').classList.remove('invalid');
      syncRowState(); fire();
    });
    form.addEventListener('input', e => { if (e.target.closest('.invalid') && String(e.target.value).trim()) e.target.closest('.invalid').classList.remove('invalid'); fire(); });
    form.addEventListener('submit', e => { e.preventDefault(); submit(); });
    renderTemplates();
    const draft = LS.get('mgl_draft', null);
    if (!opts.noDraft && draft && (draft.carriers?.length || draft.receipt || draft.pol || draft.shipper)) { fill(draft); toast('Your last draft was restored', 'ok'); }
    syncRowState(); renumber();
    setTimeout(() => opts.onChange && opts.onChange(collect()), 0);
  }
  let resetArmed = 0;
  function confirmReset() { const now = Date.now(); if (now - resetArmed < 3000) { resetArmed = 0; return true; } resetArmed = now; toast('Click "Clear" again to confirm', ''); return false; }

  window.MGL = { setCarrierPref, sortedCarriers, setCompany, setCustomCarriers, rerenderCarriers, missingRequired, totals, ctrSummary, carrierById, syncRowState, init, collect, fill, validate, submit, openOutbox, renderOutbox, buildText, subject, summary, sectionProgress, toast, copy, fire, CARRIERS, MODES, esc, fmtDate, getMode };
})();
