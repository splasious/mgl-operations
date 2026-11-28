/* MGL CRM — company types & field catalog (drives forms, import mapping, templates, validation, compliance) */
window.CRMDEF = (() => {
  const TYPES = [
    { k: 'CUSTOMER', n: 'Customer / Shipper / Consignee', s: 'Customer', vendor: false },
    { k: 'CARRIER', n: 'Ocean carrier (VOCC)', s: 'Ocean carrier' },
    { k: 'NVOCC', n: 'NVOCC / Co-loader', s: 'NVOCC' },
    { k: 'AIRLINE', n: 'Airline / GSA', s: 'Airline' },
    { k: 'AGENT', n: 'Overseas agent / Forwarder', s: 'Agent' },
    { k: 'BROKER', n: 'Customs broker', s: 'Customs broker' },
    { k: 'TRUCKER', n: 'Trucking / Drayage', s: 'Trucker' },
    { k: 'RAIL', n: 'Rail operator', s: 'Rail' },
    { k: 'WAREHOUSE', n: 'Warehouse / CFS / 3PL', s: 'Warehouse' },
    { k: 'INSURER', n: 'Marine insurance / Broker', s: 'Insurance' },
    { k: 'SURVEYOR', n: 'Surveyor / Inspection', s: 'Surveyor' },
    { k: 'PACKING', n: 'Packing / Crating / Fumigation', s: 'Packing' },
    { k: 'CHASSIS', n: 'Chassis / Equipment lessor', s: 'Equipment' },
    { k: 'TERMINAL', n: 'Port / Terminal / Ground handler', s: 'Terminal' },
    { k: 'COURIER', n: 'Courier / Express', s: 'Courier' },
    { k: 'HEAVY', n: 'Project / Heavy-lift / OOG', s: 'Heavy-lift' },
    { k: 'OTHER', n: 'Other vendor', s: 'Other' }
  ];
  const VENDORS = TYPES.filter(t => t.vendor !== false).map(t => t.k);
  const ALL = TYPES.map(t => t.k);
  const STATUS = ['Prospect', 'Onboarding', 'Active', 'On hold', 'Blacklisted', 'Archived'];
  const MODES = ['FCL', 'LCL', 'OOG', 'Breakbulk', 'RoRo', 'Air', 'Trucking', 'Rail', 'Warehousing', 'Customs'];
  // f(key, label, group, types, opts)  opts: {req, type:'date'|'number'|'email'|'bool'|'list'|'select'|'text', options, syn:[], ph, hint}
  const F = [];
  const f = (key, label, group, types, o = {}) => F.push({ key, label, group, types: types === 'all' ? ALL : types === 'vendors' ? VENDORS : types, type: o.type || 'text', ...o });
  // Identity
  f('name', 'Company name', 'Identity', 'all', { req: 1, syn: ['company', 'company name', 'vendor', 'vendor name', 'customer', 'customer name', 'organization', 'organisation', 'account', 'account name', 'business name', 'name', 'carrier', 'carrier name', 'supplier', 'party'] });
  f('legal', 'Legal / registered name', 'Identity', 'all', { syn: ['legal name', 'registered name', 'dba', 'trading name'] });
  f('types', 'Company type(s)', 'Identity', 'all', { type: 'list', syn: ['type', 'types', 'category', 'vendor type', 'party type', 'role', 'segment', 'classification'], hint: 'One or more, separated by ;' });
  f('status', 'Status', 'Identity', 'all', { type: 'select', options: STATUS, syn: ['status', 'account status', 'vendor status', 'customer status'] });
  f('rating', 'Rating (1-5)', 'Identity', 'all', { type: 'number', syn: ['rating', 'score', 'grade', 'tier'] });
  f('owner', 'Account owner', 'Identity', 'all', { syn: ['owner', 'account owner', 'sales rep', 'salesperson', 'assigned to', 'rep', 'account manager'] });
  f('source', 'Source', 'Identity', 'all', { syn: ['source', 'lead source', 'referral'] });
  f('tags', 'Tags', 'Identity', 'all', { type: 'list', syn: ['tags', 'labels', 'keywords'] });
  // Address & contact
  f('address', 'Street address', 'Address', 'all', { syn: ['address', 'street', 'address 1', 'address line 1', 'addr', 'street address', 'billing address'] });
  f('city', 'City', 'Address', 'all', { syn: ['city', 'town'] });
  f('state', 'State / province', 'Address', 'all', { syn: ['state', 'province', 'region', 'county'] });
  f('postal', 'ZIP / postal code', 'Address', 'all', { syn: ['zip', 'zip code', 'postal', 'postal code', 'postcode', 'pin', 'pincode'] });
  f('country', 'Country', 'Address', 'all', { syn: ['country', 'nation', 'country code'] });
  f('phone', 'Main phone', 'Address', 'all', { syn: ['phone', 'telephone', 'tel', 'main phone', 'office phone', 'phone number'] });
  f('email', 'General email', 'Address', 'all', { type: 'email', syn: ['email', 'e-mail', 'general email', 'company email', 'mail', 'email address'] });
  f('website', 'Website', 'Address', 'all', { syn: ['website', 'web', 'url', 'site', 'homepage'] });
  // Commercial
  f('tax_id', 'Tax ID (EIN / VAT / GST / TRN)', 'Commercial', 'all', { syn: ['tax id', 'ein', 'vat', 'vat no', 'gst', 'gstin', 'trn', 'tin', 'tax number', 'federal id', 'fein'] });
  f('currency', 'Currency', 'Commercial', 'all', { syn: ['currency', 'ccy'] });
  f('terms', 'Payment terms', 'Commercial', 'all', { syn: ['payment terms', 'terms', 'credit terms'] });
  f('credit_limit', 'Credit limit', 'Commercial', 'all', { type: 'number', syn: ['credit limit', 'limit', 'credit line'] });
  f('qb_id', 'QuickBooks ID', 'Commercial', 'all', { syn: ['quickbooks id', 'qb id', 'qbo id', 'customer id', 'vendor id', 'accounting id'] });
  f('w9', 'W-9 on file', 'Commercial', 'vendors', { type: 'bool', syn: ['w9', 'w-9', 'w9 on file'] });
  f('contract_no', 'Contract / NAC / tariff no.', 'Commercial', 'vendors', { syn: ['contract', 'contract no', 'service contract', 'nac', 'tariff', 'agreement no'] });
  f('contract_exp', 'Contract / agreement expiry', 'Commercial', 'vendors', { type: 'date', syn: ['contract expiry', 'contract expiration', 'agreement expiry', 'contract end', 'contract end date'] });
  // Logistics capabilities
  f('modes', 'Modes / services', 'Capabilities', 'all', { type: 'list', options: MODES, syn: ['modes', 'mode', 'services', 'service', 'service type', 'capabilities'] });
  f('lanes', 'Lanes / ports / airports served', 'Capabilities', 'all', { syn: ['lanes', 'trade lanes', 'ports', 'ports served', 'airports', 'coverage', 'service area', 'regions', 'routes', 'countries served'] });
  f('equipment', 'Equipment', 'Capabilities', ['TRUCKER', 'HEAVY', 'CHASSIS', 'RAIL', 'CARRIER', 'WAREHOUSE'], { syn: ['equipment', 'equipment types', 'fleet', 'trucks', 'trailers'], ph: 'e.g. 53\' dry van, flatbed, lowboy, reefer, chassis 40\'' });
  f('fleet_size', 'Fleet size / trucks', 'Capabilities', ['TRUCKER', 'HEAVY', 'CHASSIS', 'COURIER'], { type: 'number', syn: ['fleet size', 'trucks', 'power units', 'no of trucks'] });
  f('hazmat', 'Hazmat / DG certified', 'Capabilities', ['TRUCKER', 'WAREHOUSE', 'HEAVY', 'PACKING', 'AGENT', 'COURIER', 'RAIL'], { type: 'bool', syn: ['hazmat', 'dg', 'dangerous goods', 'haz certified', 'hazmat certified'] });
  f('temp_ctrl', 'Temperature controlled', 'Capabilities', ['TRUCKER', 'WAREHOUSE', 'AGENT', 'AIRLINE', 'CARRIER'], { type: 'bool', syn: ['reefer', 'temperature controlled', 'cold chain', 'cold storage'] });
  f('sqft', 'Warehouse area (sq ft)', 'Capabilities', ['WAREHOUSE', 'TERMINAL'], { type: 'number', syn: ['sq ft', 'sqft', 'square feet', 'area', 'warehouse size'] });
  f('network', 'Network membership', 'Capabilities', ['AGENT', 'NVOCC'], { syn: ['network', 'wca', 'network membership', 'alliance', 'jctrans', 'membership'], ph: 'e.g. WCA, GLA, JCtrans' });
  // Compliance & identifiers
  f('scac', 'SCAC', 'Compliance', ['CARRIER', 'NVOCC', 'TRUCKER', 'RAIL', 'AGENT', 'HEAVY'], { syn: ['scac', 'scac code', 'carrier code'] });
  f('iata', 'IATA code', 'Compliance', ['AIRLINE', 'AGENT', 'COURIER', 'TERMINAL'], { syn: ['iata', 'iata code', 'iata no', 'iata number', 'airline prefix', 'awb prefix'] });
  f('cass', 'CASS no.', 'Compliance', ['AGENT', 'AIRLINE'], { syn: ['cass', 'cass no', 'cass number'] });
  f('fmc', 'FMC OTI licence no.', 'Compliance', ['NVOCC', 'AGENT'], { syn: ['fmc', 'fmc no', 'oti', 'fmc oti', 'fmc license', 'fmc licence', 'oti license'] });
  f('usdot', 'USDOT no.', 'Compliance', ['TRUCKER', 'HEAVY', 'COURIER', 'CHASSIS'], { syn: ['usdot', 'dot', 'dot no', 'dot number', 'us dot'] });
  f('mc', 'MC / MX no.', 'Compliance', ['TRUCKER', 'HEAVY', 'COURIER'], { syn: ['mc', 'mc no', 'mc number', 'motor carrier', 'mx'] });
  f('customs_license', 'Customs broker licence no.', 'Compliance', ['BROKER'], { syn: ['customs license', 'customs licence', 'broker license', 'license no', 'cbp license'] });
  f('filer_code', 'CBP filer code', 'Compliance', ['BROKER'], { syn: ['filer code', 'cbp filer code', 'filer'] });
  f('bonded_no', 'Bonded / CFS no.', 'Compliance', ['WAREHOUSE', 'TERMINAL', 'CARRIER', 'NVOCC'], { syn: ['bonded', 'bond no', 'bonded no', 'firms code', 'cfs no'] });
  f('tsa_iac', 'TSA IAC / CCSF no.', 'Compliance', ['AGENT', 'TRUCKER', 'WAREHOUSE', 'AIRLINE', 'COURIER'], { syn: ['tsa', 'iac', 'tsa iac', 'ccsf', 'known shipper'] });
  f('ctpat', 'C-TPAT / AEO certified', 'Compliance', 'all', { type: 'bool', syn: ['ctpat', 'c-tpat', 'aeo', 'authorized economic operator'] });
  f('ispm15', 'ISPM-15 / fumigation cert. no.', 'Compliance', ['PACKING'], { syn: ['ispm15', 'ispm-15', 'fumigation cert', 'heat treatment'] });
  f('insurance_amount', 'Insurance cover (USD)', 'Compliance', ['TRUCKER', 'WAREHOUSE', 'BROKER', 'HEAVY', 'NVOCC', 'CHASSIS', 'PACKING', 'COURIER', 'RAIL', 'AGENT'], { type: 'number', syn: ['insurance amount', 'cargo insurance', 'coverage', 'liability limit', 'insurance limit'] });
  f('insurance_exp', 'Insurance certificate expiry', 'Compliance', ['TRUCKER', 'WAREHOUSE', 'BROKER', 'HEAVY', 'NVOCC', 'CHASSIS', 'PACKING', 'COURIER', 'RAIL', 'AGENT'], { type: 'date', syn: ['insurance expiry', 'insurance expiration', 'coi expiry', 'certificate expiry', 'insurance exp', 'policy expiry', 'coi exp'] });
  f('notes', 'Notes', 'Notes', 'all', { type: 'textarea', syn: ['notes', 'remarks', 'comments', 'description', 'memo'] });
  // Contact columns (import creates/updates a contact on the company)
  const C = [
    ['c_name', 'Contact name', ['contact', 'contact name', 'contact person', 'person', 'full name', 'attention', 'attn', 'representative', 'pic']],
    ['c_title', 'Contact title', ['title', 'job title', 'designation', 'position', 'role title']],
    ['c_dept', 'Contact department', ['department', 'dept', 'division']],
    ['c_email', 'Contact email', ['contact email', 'email 2', 'personal email', 'direct email', 'person email']],
    ['c_phone', 'Contact phone', ['contact phone', 'direct phone', 'direct line', 'extension']],
    ['c_mobile', 'Contact mobile / WhatsApp', ['mobile', 'cell', 'cell phone', 'whatsapp', 'mobile no', 'mobile number']]
  ];
  C.forEach(([k, l, syn]) => F.push({ key: k, label: l, group: 'Contact', types: ALL, type: k === 'c_email' ? 'email' : 'text', syn, contact: true }));
  // Minimum compliance per type (used by data-quality / AI checks)
  const REQUIRED = { CARRIER: ['scac'], NVOCC: ['fmc', 'scac'], AIRLINE: ['iata'], BROKER: ['customs_license', 'filer_code'], TRUCKER: ['usdot', 'mc', 'insurance_exp'], HEAVY: ['insurance_exp'], WAREHOUSE: ['insurance_exp'], AGENT: [] , CHASSIS: ['insurance_exp']};
  const byKey = Object.fromEntries(F.map(x => [x.key, x]));
  const typeByAny = s => { const v = String(s || '').trim().toLowerCase(); if (!v) return null;
    const hit = TYPES.find(t => t.k.toLowerCase() === v || t.n.toLowerCase() === v || t.s.toLowerCase() === v);
    if (hit) return hit.k;
    const rules = [[/shipper|consignee|customer|client|importer|exporter|buyer|seller/, 'CUSTOMER'], [/nvo|co-?loader|consolidator/, 'NVOCC'], [/shipping line|ocean carrier|vocc|steamship|liner/, 'CARRIER'], [/airline|air ?line|gsa|cargo airline/, 'AIRLINE'],
      [/agent|forwarder|freight forward|overseas|partner/, 'AGENT'], [/broker|customs/, 'BROKER'], [/truck|dray|haul|carrier.*road|ltl|ftl|cartage/, 'TRUCKER'], [/rail/, 'RAIL'], [/warehouse|cfs|3pl|storage|distribution/, 'WAREHOUSE'],
      [/insur|underwrit/, 'INSURER'], [/survey|inspect/, 'SURVEYOR'], [/pack|crat|fumig/, 'PACKING'], [/chassis|lessor|leasing|equipment/, 'CHASSIS'], [/terminal|port|handler|stevedor/, 'TERMINAL'], [/courier|express|parcel/, 'COURIER'], [/heavy|project|oog|breakbulk/, 'HEAVY']];
    for (const [re, k] of rules) if (re.test(v)) return k; return null; };
  return { TYPES, VENDORS, STATUS, MODES, FIELDS: F, byKey, REQUIRED, typeByAny, GROUPS: ['Identity', 'Address', 'Commercial', 'Capabilities', 'Compliance', 'Notes'] };
})();
