/* =====================================================================
 * AES / ITN — the EEI rules, in one place (server and browser use this same file)
 * ---------------------------------------------------------------------
 * Electronic Export Information under 15 CFR Part 30 (Foreign Trade Regulations), entered in the order of
 * ACE AESDirect: 1 Shipment · 2 Parties · 3 Commodities (+ used vehicles) · 4 Transportation (+ equipment).
 * - normalize(w): the worksheet as stored (trimmed, capped, numbers as numbers)
 * - check(w, ctx): every problem with the field it belongs to — e = must fix before sending, w = check, i = note
 * - deadline(w, ctx): latest time to have the ITN (15 CFR 30.4(b); used vehicles 72 h, 19 CFR 192.2)
 * - exemptions(w): the NOEEI legends the shipment qualifies for (30.37(a) value, 30.36 Canada)
 * - eei(w, meta): the filing as sent to the AES provider ("mgl-eei/1" JSON, upper case like AES)
 * The code lists hold the values MGL uses; anything else valid can still be typed.
 * ===================================================================== */
(function (root, factory) { const X = factory(); if (typeof module === 'object' && module.exports) module.exports = X; else root.AESRULES = X; })(this, function () {
'use strict';
const MOT = { 10: 'Vessel, non-container', 11: 'Vessel, container', 12: 'Border, water-borne', 20: 'Rail, non-container', 21: 'Rail, container', 30: 'Truck, non-container',
  31: 'Truck, container', 32: 'Auto', 33: 'Pedestrian', 34: 'Road, other', 40: 'Air, non-container', 41: 'Air, container', 50: 'Mail', 60: 'Passenger, hand-carried', 70: 'Fixed transport installation' };
const VESSEL = ['10', '11', '12'], AIR = ['40', '41'], RAIL = ['20', '21'], TRUCK = ['30', '31', '32', '33', '34'], CONTAINER = ['11', '21', '31', '41'];
/* Schedule D: U.S. ports of export, code → official name. Census Foreign Trade Division list of April 2025
   (https://www.census.gov/foreign-trade/schedules/d/dist.txt), plus CBP's New York codes 4601 / 4701 that MGL files with.
   AES itself checks the code against AESTIR Appendix D, which also says which modes each port takes. To refresh:
   replace the string below with the port rows of a newer dist.txt ("code name|code name|..."). */
const PORTS = Object.fromEntries('0101 PORTLAND, ME|0102 BANGOR, ME|0103 EASTPORT, ME|0104 JACKMAN, ME|0105 VANCEBORO, ME|0106 HOULTON, ME|0107 FORT FAIRFIELD, ME|0108 VAN BUREN, ME|0109 MADAWASKA, ME|0110 FORT KENT, ME|0111 BATH, ME|0112 BAR HARBOR, ME|0115 CALAIS, ME|0118 LIMESTONE, ME|0121 ROCKLAND, ME|0122 JONESPORT, ME|0127 BRIDGEWATER, ME|0131 PORTSMOUTH, NH|0152 SEARSPORT, ME|0182 MANCHESTER USER FEE AIRPORT, NH|0201 ST. ALBANS, VT|0203 RICHFORD, VT|0206 BEECHER FALLS, VT|0207 BURLINGTON, VT|0209 DERBY LINE, VT|0211 NORTON, VT|0212 HIGHGATE SPRINGS/ALBURG, VT|0401 BOSTON, MA|0402 SPRINGFIELD, MA|0403 WORCESTER, MA|0404 GLOUCESTER, MA|0405 NEW BEDFORD, MA|0406 PLYMOUTH, MA|0407 FALL RIVER, MA|0408 SALEM, MA|0410 BRIDGEPORT, CT|0411 HARTFORD. CT|0412 NEW HAVEN, CT|0413 NEW LONDON, CT|0416 LAWRENCE, MA|0417 LOGAN AIRPORT, MA|0481 L.G. HANSCOM FIELD, MA|0501 NEWPORT, RI|0502 PROVIDENCE, RI|0503 MELLVILLE, RI|0701 OGDENSBURG, NY|0704 MASSENA, NY|0706 CAPE VINCENT, NY|0708 ALEXANDRIA BAY, NY|0712 CHAMPLAIN-ROUSES POINT, NY|0714 CLAYTON, NY|0715 TROUT RIVER, NY|0901 BUFFALO-NIAGARA FALLS, NY|0903 ROCHESTER, NY|0904 OSWEGO, NY|0905 SODUS POINT, NY|0906 SYRACUSE, NY|0981 BINGHAMTON REGIONAL AIRPORT, NY|0983 ITHACA TOMPKINS INTL AIR, ITHACA, NY|1001 NEW YORK, NY|1002 ALBANY, NY|1003 NEWARK, NJ|1004 PERTH AMBOY, NJ|1012 JOHN F KENNEDY INTL AIRPORT, NY|1068 NEWARK FEDEX ECCF, NJ|1069 UPS, NEWARK, NJ|1071 NYACC, JAMAICA, NY|1072 DHL, JAMAICA, NY|1073 EMERY WORLDWIDE, JAMAICA, NY|1074 AIR FRANCE (MACH PLUS), JAMAICA, NY|1078 TNT SKYPAK, JAMAICA, NY|1081 MORRISTOWN AIRPORT, NJ|1101 PHILADELPHIA, PA|1102 CHESTER, PA|1103 WILMINGTON, DE|1104 PITTSBURGH, PA|1106 WILKES-BARRE/SCRANTON, PA|1108 PHILA. INTL. AIRPORT, PA|1109 HARRISBURG, PA|1113 GLOUCESTER CITY, NJ|1119 ALLENTOWN, PA (LEHIGH VALLEY INTL AIRPT)|1182 ATLANTIC CITY USER FEE REGIONAL AIRPORT, NJ|1183 TRENTON/MERCER COUNTY USER FEE AIRPORT, NJ|1195 UPS, PHILADELPHIA, PA|1301 ANNAPOLIS, MD|1302 CAMBRIDGE, MD|1303 BALTIMORE, MD|1304 CRISFIELD, MD|1305 BALTIMORE-WASHINGTON INTL AIRPORT, MD|1401 NORFOLK-NEWPORT NEWS, VA|1404 RICHMOND-PETERSBURG, VA|1409 CHARLESTON, WV|1410 FRONT ROYAL, VA|1412 NEW RIVER VALLEY AIRPORT, VA|1501 WILMINGTON, NC|1502 WINSTON-SALEM, NC|1503 DURHAM, NC|1511 BEAUFORT-MOREHEAD CITY, NC|1512 CHARLOTTE, NC|1601 CHARLESTON, SC|1602 GEORGETOWN, SC|1603 GREENVILLE-SPARTANBRG, SC|1604 COLUMBIA, SC|1681 MYRTLE BEACH INTL AIRPORT, SC|1701 BRUNSWICK, GA|1703 SAVANNAH, GA|1704 ATLANTA, GA|1801 TAMPA, FL|1803 JACKSONVILLE, FL|1805 FERNANDINA BEACH, FL|1807 BOCA GRANDE, FL|1808 ORLANDO, FL|1809 ORLANDO-SANFORD AIRPORT, FL|1814 ST. PETERSBURG, FL|1816 PORT CANAVERAL, FL|1818 PANAMA CITY, FL|1819 PENSACOLA, FL|1821 PORT MANATEE, FL|1822 FORT MYERS AIRPORT, FL|1880 NAPLES MUNICIPAL USER FEE AIRP, FL|1883 SARASOTA BRADENTON ARPT, FL|1884 DAYTONA BEACH INT’L ARPT, FL|1885 MELBOURNE REGIONAL AIRPORT, FL|1887 LEESBURG REGIONAL AIRP, LEESBURG, FL|1888 ORLANDO EXECUTIVE AIRPORT, FL|1889 ST. AUGUSTINE AIRPORT, FL|1901 MOBILE, AL|1902 GULFPORT, MS|1903 PASCAGOULA, MS|1904 BIRMINGHAM, AL|1910 HUNTSVILLE, AL|2001 MORGAN CITY, LA|2002 NEW ORLEANS, LA|2003 LITTLE ROCK, AR|2004 BATON ROUGE, LA|2006 MEMPHIS, TN|2007 NASHVILLE, TN|2008 CHATTANOOGA, TN|2010 GRAMERCY, LA|2011 GREENVILLE, MS|2015 VICKSBURG, MS|2016 KNOXVILLE, TN|2017 LAKE CHARLES, LA|2018 SHREVEPORT/BOSSIER CITY, LA|2027 TRI-CITIES AIRPORT, TN|2095 FEDEX, MEMPHIS, TN|2101 PORT ARTHUR, TX|2102 SABINE, TX|2103 ORANGE, TX|2104 BEAUMONT, TX|2301 BROWNSVILLE, TX|2302 DEL RIO, TX|2303 EAGLE PASS, TX|2304 LAREDO, TX|2305 HIDALGO, PHARR, TX|2307 RIO GRANDE CITY, TX|2309 PROGRESO, TX|2310 ROMA, TX|2383 VALLEY INTL AIRPORT, HARLINGEN, TX|2401 YSLETA, TX|2402 EL PASO, TX|2403 PRESIDIO, TX|2404 FABENS, TX|2406 COLUMBUS, NM|2407 ALBUQUERQUE, NM|2408 SANTA TERESA, NM|2481 SANTA TERESA AIRPORT, NM|2501 SAN DIEGO, CA|2502 ANDRADE, CA|2503 CALEXICO, CA|2504 SAN YSIDRO|2505 TECATE, CA|2506 OTAY MESA|2507 CALEXICO-EAST|2601 DOUGLAS, AZ|2602 LUKEVILLE, AZ|2603 NACO, AZ|2604 NOGALES, AZ|2605 PHOENIX, AZ|2606 SASABE, AZ|2608 SAN LUIS, AZ|2609 TUCSON, AZ|2704 LOS ANGELES, CA|2709 LONG BEACH, CA|2712 VENTURA, CA|2713 PORT HUENEME, CA|2715 CAPITAN, CA|2719 MORRO BAY, CA|2720 LOS ANGELES INTL AIRPORT, CA|2721 ONTARIO INTL AIRPORT, CA|2722 LAS VEGAS, NV|2775 TNT EXPRESS, LAX, CA|2776 IBC PACIFIC|2786 MEADOWS FIELD AIRPORT, CA|2791 DHL-HUB, LOS ANGELES, CA|2795 UPS-ONTARIO, CA|2801 SAN FRANCISCO INTL ARPT, CA|2802 EUREKA, CA|2803 FRESNO, CA|2805 MONTEREY, CA|2809 SAN FRANCISCO, CA|2810 STOCKTON, CA|2811 OAKLAND, CA|2812 RICHMOND, CA|2815 CROCKETT, CA|2820 MARTINEZ, CA|2821 REDWOOD CITY, CA|2827 SELBY, CA|2828 SAN JUAQUIN RIVER, CA|2829 SAN PABLO BAY, CA|2830 CARQUINEZ STRAIT, CA|2833 RENO, NV|2834 SAN JOSE INTL AIRPORT, CA|2835 SACRAMENTO INT’L AIRPORT, CA|2895 FEDEX, OAKLAND, CA|2901 ASTORIA, OR|2902 NEWPORT, OR|2903 COOS BAY, OR|2904 PORTLAND, OR|2905 LONGVIEW, WA|2907 BOISE, ID|2908 VANCOUVER, WA|2909 KALAMA, WA|2910 PORTLAND INTL AIRPORT, OR|3001 SEATTLE, WA|3002 TACOMA, WA|3003 ABERDEEN-HOQUIAM, WA|3004 BLAINE, WA|3005 BELLINGHAM, WA|3006 EVERETT, WA|3007 PORT ANGELES, WA|3008 PORT TOWNSEND, WA|3009 SUMAS, WA|3010 ANACORTES, WA|3011 NIGHTHAWK, WA|3012 DANVILLE, WA|3013 FERRY, WA|3014 FRIDAY HARBOR, WA|3015 BOUNDARY, WA|3016 LAURIER, WA|3017 POINT ROBERTS, WA|3018 KENMORE AIR HARBOR, WA|3019 OROVILLE, WA|3020 FRONTIER, WA|3022 SPOKANE, WA|3023 LYNDEN, WA|3025 METALINE FALLS|3026 OLYMPIA, WA|3029 SEATTLE-TACOMA INTL ARPT|3071 UPS, SEATTLE, WA|3072 AVION BROKERS, SEATTLE, WA|3073 DHL, SEATTLE, WA|3074 AIRBORNE EXPRESS, SEATTLE, WA|3082 GRANT COUNTY AIRPORT|3095 UPS, SEATTLE, WA|3101 JUNEAU, AK|3102 KETCHIKAN, AK|3103 SKAGWAY, AK|3104 ALCAN, AK|3105 WRANGELL, AK|3106 DALTON CACHE, AK|3111 FAIRBANKS, AK|3115 SITKA, AK|3126 ANCHORAGE, AK|3195 FEDEX, ANCHORAGE, AK|3196 UPS, ANCHORAGE, AK|3201 HONOLULU, HI|3202 HILO, HI|3203 KAHULUI, HI|3204 NAWILIWILI-PORT ALLEN, HI|3205 HONOLULU INTL AIRPRT, HI|3206 KONA, HI|3301 RAYMOND, MT|3302 EASTPORT, ID|3303 SALT LAKE CITY, UT|3304 GREAT FALLS, MT|3305 BUTTE, MT|3306 TURNER, MT|3307 DENVER, CO|3308 PORTHILL, ID|3309 SCOBY, MT|3310 SWEETGRASS, MT|3316 PIEGAN, MT|3317 OPHEIM, MT|3318 ROOSVILLE, MT|3319 MORGAN, MT|3321 WHITLASH, MT|3322 DEL BONITA, MT|3323 WILDHORSE, MT|3324 KALISPELL AIRPORT|3325 HAVRE, MT|3384 CENTENNIAL AIRPORT, CO|3385 EAGLE COUNTY REGIONAL AIRPORT|3386 BOZEMAN YELLOWSTONE USER FEE AIRPORT, BELGRADE, MT|3401 PEMBINA, ND|3403 PORTAL, ND|3404 NECHE, ND|3405 ST JOHN, ND|3406 NORTHGATE, ND|3407 WALHALLA, ND|3408 HANNAH, ND|3409 SARLES, ND|3410 AMBROSE, ND|3411 FARGO, ND|3413 ANTLER, ND|3414 SHERWOOD, ND|3415 HANSBORO, ND|3416 MAIDA, ND|3417 FORTUNA, ND|3419 WESTHOPE, ND|3420 NOONAN, ND|3421 CARBURY, ND|3422 DUNSEITH, ND|3423 WARROAD, MN|3424 BAUDETTE, MN|3425 PINECREEK, MN|3426 ROSEAU, MN|3427 GRAND FORKS, ND|3430 LANCASTER, MN|3433 WILLISTON AIRPORT, ND|3434 MINOT AIRPORT, ND|3501 MINNEAPOLIS-ST. PAUL, MN|3502 SIOUX FALLS, S.D.|3510 DULUTH, MN-SUPERIOR, WI|3511 ASHLAND, WI|3512 OMAHA, NE|3513 DES MOINES, IA|3581 ROCHESTER USER FEE AIRP, ROCHESTER, MN|3604 INTERNATIONAL FALLS-RANIER, MN|3613 GRAND PORTAGE, MN|3701 MILWAUKEE, WI|3702 MARINETTE, WI|3703 GREEN BAY, WI|3706 MANITOWOC, WI|3708 RACINE, WI|3801 DETROIT, MI|3802 PORT HURON, MI|3803 SAULT STE. MARIE, MI|3804 SAGINAW/BAY CITY, MI|3805 BATTLE CREEK, MI|3806 GRAND RAPIDS, MI|3807 DETROIT METRO AIRPORT, DETROIT, MI|3808 ESCANABA, MI|3809 MARQUETTE, MI|3814 ALGONAC, MI|3815 MUSKEGON, MI|3816 GRAND HAVEN, MI|3818 ROGERS CITY, MI|3819 DETOUR, MI|3842 PRESQUE ISLE, MI|3843 ALPENA, MI|3881 OAKLAND/PONTIAC AIRPORT|3882 WILLOW RUN AIRPORT, YPSILANTI, MI|3883 CAPITAL REGION INTL AIRPORT, LANSING, MI|3901 CHICAGO, IL|3902 PEORIA, IL|3905 GARY, IN|3908 DAVENPORT, IA-ROCK ISLAND, IL|3909 ROCKFORD AIRPORT, IL|3910 CHICAGO MIDWAY INT’L AIRPORT, IL|3971 TNT EXPRESS CONSIGNMENT, CHICAGO, IL|3983 CHICAGO EXECUTIVE AIRPORT, IL|3987 UFA UI WILLARD AIRPORT, SAVOY, IL|4101 CLEVELAND, OH|4102 CINCINNATI, OH|4103 COLUMBUS, OH|4104 DAYTON, OH|4105 TOLEDO-SNADUSKY, OH|4106 ERIE, PA|4110 INDIANAPOLIS, IN|4115 LOUISVILLE, KY|4116 OWENSBORO-EVANSVILLE, KY|4121 LORAIN, OH|4122 ASHTABULA/CONNEAUT, OH|4183 FORT WAYNE AIRPORT|4184 BLUE GRASS AIRPORT|4196 UPS COURIER|4197 DHL CINCINNATI, OH|4198 FEDEX, INDIANAPOLIS, IN|4501 KANSAS CITY, MO|4502 ST JOSEPH, MO|4503 ST LOUIS, MO|4504 WICHITA, KS|4505 SPRINGFIELD, MO|4581 MIDAMERICAN AIRPORT, IL|4901 AGUADILLA, PR|4904 FAJARDO, PR|4907 MAYAGUEZ, PR|4908 PONCE, PR|4909 SAN JUAN, PR|4913 SAN JUAN INTL AIRPORT, PR|5101 CHARLOTTE AMALIE, VI|5102 CRUZ BAY, VI|5104 CHRISTIANSTED, VI|5105 FREDERIKSTED, VI|5201 MIAMI, FL|5202 KEY WEST, FL|5203 PORT EVERGLADES, FL|5204 WEST PALM BEACH, FL|5205 FORT PIERCE, FL|5206 MIAMI INTL AIRPORT, FL|5210 FT. LAUDERDALE INTL AIRP, FL|5295 UPS, MIAMI, FL|5296 DHL, MIAMI, FL|5297 FEDEX, MIAMI, FL|5298 IBC COURIER HUB, FL|5301 HOUSTON, TX|5306 TEXAS CITY, TX|5309 HOUSTON INTERCONTL AIRP, TX|5310 GALVESTON, TX|5311 FREEPORT, TX|5312 CORPUS CHRISTI, TX|5313 PORT LAVACA, TX|5381 SUGAR LAND REG AIRP, SUGAR LAND, TX|5401 WASHINGTON, DC|5402 ALEXANDRIA, VA|5501 DALLAS/FT. WORTH, TX|5502 AMARILLO, TX|5503 LUBBOCK, TX|5504 OKLAHOMA CITY, OK|5505 TULSA, OK|5506 AUSTIN, TX|5507 SAN ANTONIO, TX|5582 MIDLAND INTL AIRPORT, MIDLAND, TX|5583 FORTH WORTH ALLIANCE AIRP, TX|5584 ADDISON AIRPORT, ADDISON, TX|5588 DALLAS LOVE FIELD USER FEE AIRP, DALLAS, TX|5901 NORFOLK/MOBILE/CHARLESTON|7000 LOW VALUE|7001 CANADIAN LATE RECEIPTS ESTIMATE'.split('|').map(x => [x.slice(0, 4), x.slice(5)]));
Object.assign(PORTS, { 4601: 'NEW YORK/NEWARK AREA, NEWARK, NJ', 4701: 'JOHN F. KENNEDY AIRPORT, NY' });
/* the ones MGL uses most: first in the pick list */
const PORTS_MGL = '5201 5203 5204 5206 1801 1803 1703 1601 1401 1303 1101 4601 1001 4701 0401 2002 5301 2304 5501 2704 2709 3001 3002'.split(' ');
/* airports and air-courier hubs, by their Schedule D names (INTL AIRPORT, ARPT, AIRP, UPS, DHL, FEDEX, ...) */
const AIRPORT_RE = /AIRP|ARPT|INTL AIR\b|INT’L AIR\b|JETPORT|\bFIELD\b|\b(UPS|FEDEX|DHL|TNT|IBC|COURIER|AIRBORNE|EMERY|AVION|NYACC|AIR FRANCE)\b/;
const isAirport = c => AIRPORT_RE.test(PORTS[c] || '');
const cityOf = n => String(n || '').split(',')[0].trim();
const startsWord = (a, b) => !!b && (a === b || (a.startsWith(b) && /[\s,\-\/(]/.test(a[b.length])));
/* the same city's port for the other mode (MIAMI 5201 seaport ↔ 5206 MIAMI INTL AIRPORT), when Schedule D has one */
function portForMode(c, air) {
  const n = PORTS[c]; if (!n || isAirport(c) === air) return '';
  return Object.keys(PORTS).find(k => k !== c && k.slice(0, 2) === c.slice(0, 2) && isAirport(k) === air && (air ? startsWord(PORTS[k], cityOf(n)) : startsWord(n, cityOf(PORTS[k])))) || '';
}
/* a typed code or city → the Schedule D code ('' when it is not clear which one) */
function findPort(q) {
  q = String(q ?? '').trim().toUpperCase(); if (/^\d{4}$/.test(q)) return q; if (q.length < 3) return '';
  const all = [...PORTS_MGL, ...Object.keys(PORTS).filter(k => !PORTS_MGL.includes(k))];
  const city = all.filter(k => cityOf(PORTS[k]) === q && !isAirport(k)); if (city.length) return city[0];
  const hits = all.filter(k => PORTS[k].startsWith(q)); return hits.length === 1 ? hits[0] : '';
}
const EIC = { OS: 'All other exports', HH: 'Household and personal effects', HV: 'Personally-owned vehicles', TE: 'Temporary exports (not by carnet)', CH: 'Goods donated for charity', LV: 'Low value (licensed items)' };
const ID_TYPE = { E: 'EIN (IRS employer number)', D: 'DUNS', T: 'Foreign entity reference' };
const CONSIGNEE_TYPE = { D: 'Direct consumer', G: 'Government entity', R: 'Reseller', O: 'Other / unknown' };
const UOM = { X: 'No quantity', NO: 'Number', KG: 'Kilograms', T: 'Metric tons', L: 'Liters', M: 'Meters', M2: 'Square meters', M3: 'Cubic meters', DOZ: 'Dozens', PRS: 'Pairs', GR: 'Grams', BBL: 'Barrels' };
const LICENSE = { C33: 'NLR — no license required' };
const INBOND = { 70: 'Not in-bond' };
const RESPONSES = { ACCEPTED: 'Accepted', WARNING: 'Accepted with warning', VERIFY: 'Accepted — verify', COMPLIANCE: 'Compliance alert', INFORMATIONAL: 'Informational', FATAL: 'Rejected (fatal error)' };
const EMBARGO = ['CU', 'IR', 'KP', 'SY'], RESTRICTED = ['RU', 'BY'];
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR VI GU AS MP'.split(' ');
const COUNTRIES = Object.fromEntries('AD Andorra|AE United Arab Emirates|AF Afghanistan|AG Antigua and Barbuda|AI Anguilla|AL Albania|AM Armenia|AO Angola|AR Argentina|AT Austria|AU Australia|AW Aruba|AZ Azerbaijan|BA Bosnia and Herzegovina|BB Barbados|BD Bangladesh|BE Belgium|BF Burkina Faso|BG Bulgaria|BH Bahrain|BI Burundi|BJ Benin|BM Bermuda|BN Brunei|BO Bolivia|BQ Bonaire, Sint Eustatius and Saba|BR Brazil|BS Bahamas|BT Bhutan|BW Botswana|BY Belarus|BZ Belize|CA Canada|CD Congo (Kinshasa)|CF Central African Republic|CG Congo (Brazzaville)|CH Switzerland|CI Côte d’Ivoire|CL Chile|CM Cameroon|CN China|CO Colombia|CR Costa Rica|CU Cuba|CV Cabo Verde|CW Curaçao|CY Cyprus|CZ Czechia|DE Germany|DJ Djibouti|DK Denmark|DM Dominica|DO Dominican Republic|DZ Algeria|EC Ecuador|EE Estonia|EG Egypt|ER Eritrea|ES Spain|ET Ethiopia|FI Finland|FJ Fiji|FR France|GA Gabon|GB United Kingdom|GD Grenada|GE Georgia|GF French Guiana|GH Ghana|GI Gibraltar|GM Gambia|GN Guinea|GP Guadeloupe|GQ Equatorial Guinea|GR Greece|GT Guatemala|GW Guinea-Bissau|GY Guyana|HK Hong Kong|HN Honduras|HR Croatia|HT Haiti|HU Hungary|ID Indonesia|IE Ireland|IL Israel|IN India|IQ Iraq|IR Iran|IS Iceland|IT Italy|JM Jamaica|JO Jordan|JP Japan|KE Kenya|KG Kyrgyzstan|KH Cambodia|KM Comoros|KN Saint Kitts and Nevis|KP North Korea|KR South Korea|KW Kuwait|KY Cayman Islands|KZ Kazakhstan|LA Laos|LB Lebanon|LC Saint Lucia|LK Sri Lanka|LR Liberia|LS Lesotho|LT Lithuania|LU Luxembourg|LV Latvia|LY Libya|MA Morocco|MC Monaco|MD Moldova|ME Montenegro|MG Madagascar|MK North Macedonia|ML Mali|MM Burma (Myanmar)|MN Mongolia|MO Macau|MQ Martinique|MR Mauritania|MS Montserrat|MT Malta|MU Mauritius|MV Maldives|MW Malawi|MX Mexico|MY Malaysia|MZ Mozambique|NA Namibia|NC New Caledonia|NE Niger|NG Nigeria|NI Nicaragua|NL Netherlands|NO Norway|NP Nepal|NZ New Zealand|OM Oman|PA Panama|PE Peru|PF French Polynesia|PG Papua New Guinea|PH Philippines|PK Pakistan|PL Poland|PT Portugal|PY Paraguay|QA Qatar|RE Réunion|RO Romania|RS Serbia|RU Russia|RW Rwanda|SA Saudi Arabia|SB Solomon Islands|SC Seychelles|SD Sudan|SE Sweden|SG Singapore|SI Slovenia|SK Slovakia|SL Sierra Leone|SN Senegal|SO Somalia|SR Suriname|SS South Sudan|ST São Tomé and Príncipe|SV El Salvador|SX Sint Maarten|SY Syria|SZ Eswatini|TC Turks and Caicos Islands|TD Chad|TG Togo|TH Thailand|TJ Tajikistan|TL Timor-Leste|TM Turkmenistan|TN Tunisia|TO Tonga|TR Türkiye|TT Trinidad and Tobago|TW Taiwan|TZ Tanzania|UA Ukraine|UG Uganda|UY Uruguay|UZ Uzbekistan|VC Saint Vincent and the Grenadines|VE Venezuela|VG British Virgin Islands|VN Vietnam|VU Vanuatu|WS Samoa|YE Yemen|ZA South Africa|ZM Zambia|ZW Zimbabwe'.split('|').map(x => [x.slice(0, 2), x.slice(3)]));
const NOEEI = { '30.37(a)': 'NOEEI 30.37(a)', '30.36': 'NOEEI 30.36' };
/* ACE field lengths (longer text is cut by AES or refused) */
const MAX = { name: 30, address: 32, city: 25, contact: 33, description: 45, conveyance: 23, equip: 14, seal: 15, title: 15, transport_ref: 30 };

/* ---------------- worksheet ---------------- */
const PARTY_KEYS = ['name', 'id_type', 'id_no', 'contact', 'phone', 'email', 'address1', 'address2', 'city', 'state', 'postal', 'country', 'consignee_type', 'crm_org_id'];
const ROLES = ['usppi', 'consignee', 'intermediate', 'agent', 'fppi'];
const S = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const U = (v, n) => S(v, n).toUpperCase();
const num = v => { if (v === '' || v == null) return null; const x = parseFloat(String(v).replace(/[,$\s]/g, '')); return Number.isFinite(x) ? x : null; };
const digits = v => String(v ?? '').replace(/\D/g, '');
function normalize(w) {
  w = w && typeof w === 'object' ? w : {};
  const s = w.shipment || {}, out = { shipment: {
    filing_type: s.filing_type === 'routed' ? 'routed' : 'standard', related: s.related === 'Y' ? 'Y' : s.related === 'N' ? 'N' : '', hazmat: s.hazmat === 'Y' ? 'Y' : 'N',
    state_origin: U(s.state_origin, 2), country_dest: U(s.country_dest, 2), inbond: S(s.inbond, 2) || '70', inbond_no: U(s.inbond_no, 15), ftz: U(s.ftz, 12),
    mot: S(s.mot, 2), port_export: digits(s.port_export).slice(0, 4), port_unlading: digits(s.port_unlading).slice(0, 5), depart_date: /^\d{4}-\d{2}-\d{2}$/.test(s.depart_date || '') ? s.depart_date : '',
    depart_time: /^\d{2}:\d{2}$/.test(s.depart_time || '') ? s.depart_time : '', carrier_scac: U(s.carrier_scac, 4).replace(/[^A-Z0-9]/g, ''), vessel: U(s.vessel, 40), voyage: U(s.voyage, 20),
    transport_ref: U(s.transport_ref, 40), exemption: S(s.exemption, 40), note: S(s.note, 500) } };
  for (const r of ROLES) { const p = w[r] || {}; out[r] = {}; for (const k of PARTY_KEYS) out[r][k] = S(p[k], k === 'email' ? 120 : 80); out[r].country = U(out[r].country, 2); out[r].state = U(out[r].state, 3); }
  out.usppi.country = out.usppi.country || 'US'; out.agent.country = out.agent.country || 'US';
  out.lines = (Array.isArray(w.lines) ? w.lines : []).slice(0, 99).map(l => ({ eic: U(l.eic, 2) || 'OS', schedule_b: digits(l.schedule_b).slice(0, 10), description: S(l.description, 60),
    qty1: num(l.qty1), uom1: U(l.uom1, 3), qty2: num(l.qty2), uom2: U(l.uom2, 3), weight_kg: num(l.weight_kg), value_usd: num(l.value_usd) == null ? null : Math.round(num(l.value_usd)),
    origin: l.origin === 'F' ? 'F' : 'D', license_type: U(l.license_type, 3) || 'C33', license_no: U(l.license_no, 20), eccn: U(l.eccn, 10), used_vehicle: !!l.used_vehicle }))
    .filter(l => l.schedule_b || l.description || l.value_usd != null || l.used_vehicle);
  out.vehicles = (Array.isArray(w.vehicles) ? w.vehicles : []).slice(0, 300).map(v => ({ line_no: Math.max(1, parseInt(v.line_no, 10) || 1), id_type: v.id_type === 'P' ? 'P' : 'V',
    vin: U(v.vin, 25).replace(/[^A-Z0-9]/g, ''), year: parseInt(v.year, 10) || null, make_model: S(v.make_model, 60), title_no: U(v.title_no, 25), title_state: U(v.title_state, 3), value_usd: num(v.value_usd) == null ? null : Math.round(num(v.value_usd)) }))
    .filter(v => v.vin || v.title_no || v.make_model);
  out.equipment = (Array.isArray(w.equipment) ? w.equipment : []).slice(0, 200).map(e => ({ equip_no: U(e.equip_no, 20).replace(/[^A-Z0-9]/g, ''), seal_no: U(e.seal_no, 20) })).filter(e => e.equip_no || e.seal_no);
  return out;
}

/* ---------------- identifiers ---------------- */
/* VIN check digit (position 9) — required on North American VINs (first character 1–5) */
function vinCheck(vin) {
  vin = String(vin || '').toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return /[IOQ]/.test(vin) && vin.length === 17 ? 'letters I, O and Q are never used in a VIN' : 'a VIN has 17 letters and digits';
  if (!/^[1-5]/.test(vin)) return null;
  const T = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 }, W = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  const sum = [...vin].reduce((a, ch, i) => a + (/\d/.test(ch) ? +ch : T[ch]) * W[i], 0), c = sum % 11 === 10 ? 'X' : String(sum % 11);
  return c === vin[8] ? null : `check digit does not match (should be ${c}) — a digit was probably typed wrong`;
}
/* ISO 6346 container number check digit */
function containerCheck(no) {
  if (!/^[A-Z]{4}\d{7}$/.test(no)) return /^[A-Z]{4}\d{6}$/.test(no) ? null : 'a container number is 4 letters + 7 digits';
  const val = ch => { if (/\d/.test(ch)) return +ch; const v = ch.charCodeAt(0) - 55; return v + Math.floor((v - 1) / 10); };
  const sum = [...no.slice(0, 10)].reduce((a, ch, i) => a + val(ch) * 2 ** i, 0);
  return (sum % 11) % 10 === +no[10] ? null : 'check digit does not match';
}
const isVessel = m => VESSEL.includes(m), isAir = m => AIR.includes(m);

/* ---------------- deadline: when the ITN must be in hand ---------------- */
function hoursBefore(mot, used) {
  if (used) return { h: 72, rule: 'Used vehicles: the ITN with the vehicle documents to CBP 72 hours before export (19 CFR 192.2)' };
  if (isVessel(mot)) return { h: 24, rule: 'Vessel: 24 hours before the cargo is loaded (15 CFR 30.4(b)(2))' };
  if (isAir(mot)) return { h: 2, rule: 'Air: 2 hours before departure (15 CFR 30.4(b)(2))' };
  if (TRUCK.includes(mot)) return { h: 1, rule: 'Truck: 1 hour before the truck reaches the border (15 CFR 30.4(b)(2))' };
  if (RAIL.includes(mot)) return { h: 2, rule: 'Rail: 2 hours before the train reaches the border (15 CFR 30.4(b)(2))' };
  return { h: 2, rule: 'Other modes: 2 hours before export (15 CFR 30.4(b)(2))' };
}
const addH = (at, h) => { const d = new Date(at + ':00Z'); d.setUTCHours(d.getUTCHours() - h); return d.toISOString().slice(0, 16); };
/* ctx.cutoff: the earliest cut-off on the dock receipt ('YYYY-MM-DDTHH:MM'); the ITN is due by the earlier of the two */
function deadline(w, ctx = {}) {
  const s = w.shipment || {}, used = (w.vehicles || []).length > 0 || (w.lines || []).some(l => l.used_vehicle);
  if (!s.depart_date) return null;
  const dep = s.depart_date + 'T' + (s.depart_time || '00:00'), { h, rule } = hoursBefore(s.mot, used), legal = addH(dep, h);
  const okCut = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(ctx.cutoff || '') && ctx.cutoff < legal;
  /* a cut-off more than 3 weeks before departure belongs to an earlier sailing (the DR was not updated after a roll) */
  const stale = okCut && Date.parse(dep + ':00Z') - Date.parse(ctx.cutoff + ':00Z') > 21 * 864e5, cut = okCut && !stale ? ctx.cutoff : null;
  return { at: cut || legal, legal, rule, by_cutoff: !!cut, depart: dep, stale_cutoff: stale ? ctx.cutoff : null };
}

/* ---------------- exemptions: is EEI needed at all? ---------------- */
function exemptions(w) {
  const s = w.shipment || {}, lines = w.lines || [], why = [];
  const licensed = lines.some(l => l.license_type && l.license_type !== 'C33'), used = (w.vehicles || []).length > 0 || lines.some(l => l.used_vehicle);
  const bySb = {}; for (const l of lines) bySb[l.schedule_b || '?'] = (bySb[l.schedule_b || '?'] || 0) + (l.value_usd || 0);
  const over = Object.entries(bySb).filter(([, v]) => v > 2500);
  if (used) why.push('used self-propelled vehicles always need EEI (15 CFR 30.2)');
  if (licensed) why.push('a line needs an export license');
  if (EMBARGO.includes(s.country_dest)) why.push('the destination is under embargo / sanctions');
  if (s.filing_type === 'routed') why.push('routed export transactions are filed');
  const out = [];
  if (!why.length && lines.length && !over.length) out.push({ legend: NOEEI['30.37(a)'], text: 'Each Schedule B number is $2,500 or less and no license is needed (15 CFR 30.37(a))' });
  if (!why.length && s.country_dest === 'CA') out.push({ legend: NOEEI['30.36'], text: 'Exports to Canada of goods that need no license (15 CFR 30.36)' });
  return { allowed: out, blockers: why, over: over.map(([sb, v]) => ({ schedule_b: sb, value: v })) };
}

/* ---------------- the checks ---------------- */
/* ctx: { srn, now: 'YYYY-MM-DDTHH:MM' (New York), cutoff, sent: bool } */
function check(w, ctx = {}) {
  const out = [], add = (lv, step, f, msg) => out.push({ lv, step, f, msg });
  const s = w.shipment || {}, mot = s.mot, exempt = !!s.exemption;
  const need = (p, f, step, label) => { if (!S(p)) add('e', step, f, label + ' is missing'); };
  const long = (v, n, step, f, label) => { if (S(v).length > n) add('w', step, f, `${label} is longer than ACE allows (${n} characters) — shorten it`); };
  /* 1 · shipment */
  if (ctx.srn != null && !/^[A-Z0-9]{1,17}$/.test(ctx.srn)) add('e', 1, 'srn', 'Shipment Reference Number: 1–17 letters and digits');
  if (!/^[A-Z]{2}$/.test(s.country_dest || '')) add('e', 1, 'shipment.country_dest', 'Country of ultimate destination is missing');
  else if (s.country_dest === 'US') add('e', 1, 'shipment.country_dest', 'The country of ultimate destination cannot be the United States');
  else if (!COUNTRIES[s.country_dest]) add('w', 1, 'shipment.country_dest', `Country code ${s.country_dest} is not in MGL's list — check it (ISO 2-letter code)`);
  if (EMBARGO.includes(s.country_dest)) add('e', 1, 'shipment.country_dest', `${COUNTRIES[s.country_dest]} is under US embargo / sanctions — stop: Management and a compliance review (BIS / OFAC license) before anything is filed`);
  else if (RESTRICTED.includes(s.country_dest)) add('w', 1, 'shipment.country_dest', `${COUNTRIES[s.country_dest]}: wide US export controls apply — check every line for a license requirement before filing`);
  if (exempt) {
    const ex = exemptions(w);
    if (!ex.allowed.some(x => x.legend === s.exemption)) add('e', 1, 'shipment.exemption', `${s.exemption} does not apply: ${ex.blockers.concat(ex.over.length ? [`Schedule B ${ex.over.map(o => o.schedule_b + ' is $' + o.value.toLocaleString('en-US')).join(', ')} (over $2,500)`] : [], s.exemption === NOEEI['30.36'] && s.country_dest !== 'CA' ? ['the destination is not Canada'] : []).join('; ') || 'check the shipment'} — file EEI instead`);
  }
  if (!exempt) {
    if (!STATES.includes(s.state_origin || '')) add('e', 1, 'shipment.state_origin', 'State of origin (2-letter US state where the goods start their journey to the port) is missing');
    if (!['Y', 'N'].includes(s.related)) add('e', 1, 'shipment.related', 'Related parties: answer Yes or No (USPPI and ultimate consignee related by 10% ownership or more?)');
    if (s.inbond && s.inbond !== '70' && !s.inbond_no) add('e', 1, 'shipment.inbond_no', 'In-bond shipments need the in-bond entry number');
    if (s.inbond && !/^\d{2}$/.test(s.inbond)) add('e', 1, 'shipment.inbond', 'In-bond code is 2 digits (70 = not in-bond)');
    if (s.hazmat === 'Y') add('i', 1, 'shipment.hazmat', 'Hazardous materials: make sure the dangerous goods declaration matches the commodity lines');
  }
  /* 2 · parties */
  const party = (r, label, step, opt) => {
    const p = w[r] || {}, any = PARTY_KEYS.some(k => k !== 'country' && k !== 'id_type' && k !== 'consignee_type' && S(p[k]));
    if (opt && !any) return;
    need(p.name, r + '.name', step, label + ' name'); long(p.name, MAX.name, step, r + '.name', label + ' name');
    need(p.address1, r + '.address1', step, label + ' address'); long(p.address1, MAX.address, step, r + '.address1', label + ' address'); long(p.address2, MAX.address, step, r + '.address2', label + ' address line 2');
    need(p.city, r + '.city', step, label + ' city'); long(p.city, MAX.city, step, r + '.city', label + ' city');
    if (!/^[A-Z]{2}$/.test(p.country || '')) add('e', step, r + '.country', label + ' country is missing');
    return p;
  };
  if (!exempt) {
    const u = party('usppi', 'USPPI', 2);
    if (u) {
      if (u.country !== 'US') add('e', 2, 'usppi.country', 'The USPPI is the US seller / exporter — its address must be in the United States');
      if (!STATES.includes(u.state)) add('e', 2, 'usppi.state', 'USPPI state is missing');
      if (!/^\d{5}(\d{4})?$/.test(digits(u.postal))) add('e', 2, 'usppi.postal', 'USPPI ZIP code: 5 or 9 digits');
      if (!['E', 'D'].includes(u.id_type)) add('e', 2, 'usppi.id_type', 'USPPI ID type: EIN or DUNS');
      if (!/^\d{9}$/.test(digits(u.id_no))) add('e', 2, 'usppi.id_no', `USPPI ${u.id_type === 'D' ? 'DUNS' : 'EIN'} must be 9 digits`);
      if (!S(u.contact)) add('e', 2, 'usppi.contact', 'USPPI contact name is missing'); else if (S(u.contact).split(' ').length < 2) add('w', 2, 'usppi.contact', 'USPPI contact: first and last name');
      if (digits(u.phone).length < 10) add('e', 2, 'usppi.phone', 'USPPI contact phone (10 digits) is missing');
    }
    const c = party('consignee', 'Ultimate consignee', 2);
    if (c) {
      if (!CONSIGNEE_TYPE[c.consignee_type]) add('e', 2, 'consignee.consignee_type', 'Ultimate consignee type: direct consumer, government, reseller or other');
      if (c.country && s.country_dest && c.country !== s.country_dest) add('w', 2, 'consignee.country', `The consignee is in ${COUNTRIES[c.country] || c.country} but the destination is ${COUNTRIES[s.country_dest] || s.country_dest} — the country of ultimate destination is where the goods are finally used`);
      if (/^(TO ORDER|ORDER OF|TO THE ORDER)/i.test(c.name || '')) add('e', 2, 'consignee.name', '"To order" is not an ultimate consignee — enter the real buyer / end user');
    }
    party('intermediate', 'Intermediate consignee', 2, true);
    const a = w.agent || {};
    if (S(a.name) || S(a.id_no)) {
      need(a.name, 'agent.name', 2, 'Authorized agent name');
      if (!/^\d{9}$/.test(digits(a.id_no))) add('e', 2, 'agent.id_no', 'Authorized agent (MGL) EIN must be 9 digits — set it once in AES / ITN → Settings');
      if (!S(a.contact)) add('w', 2, 'agent.contact', 'Authorized agent contact name is missing');
    } else add('w', 2, 'agent.name', 'Authorized agent (MGL as filer) is empty — fill MGL\'s details once in AES / ITN → Settings');
    if (s.filing_type === 'routed') party('fppi', 'FPPI (foreign principal party)', 2);
  }
  /* 3 · commodities */
  const lines = w.lines || [], veh = w.vehicles || [];
  if (!lines.length) add('e', 3, 'lines', 'Add at least one commodity line');
  const seen = {};
  lines.forEach((l, k) => {
    const f = x => `lines.${k}.${x}`, L = `Line ${k + 1}`, step = 3;
    if (!/^\d{10}$/.test(l.schedule_b)) add('e', step, f('schedule_b'), `${L}: Schedule B / HTS number must be 10 digits`);
    if (!S(l.description)) add('e', step, f('description'), `${L}: commodity description is missing`); else long(l.description, MAX.description, step, f('description'), `${L}: description`);
    if (!EIC[l.eic] && !/^[A-Z]{2}$/.test(l.eic)) add('e', step, f('eic'), `${L}: export information code (e.g. OS)`);
    if (l.uom1 !== 'X' && !(l.qty1 > 0)) add('e', step, f('qty1'), `${L}: quantity is missing (or choose unit X — no quantity)`);
    if (l.qty1 != null && !Number.isInteger(l.qty1)) add('w', step, f('qty1'), `${L}: AES quantities are whole numbers`);
    if (!/^[A-Z0-9]{1,3}$/.test(l.uom1 || '')) add('e', step, f('uom1'), `${L}: unit of measure is missing (from the Schedule B number)`);
    if (!(l.value_usd >= 1)) add('e', step, f('value_usd'), `${L}: value in whole US dollars is missing`);
    if ([...VESSEL, ...AIR, ...RAIL, '30', '31'].includes(mot) && !(l.weight_kg >= 1)) add('e', step, f('weight_kg'), `${L}: shipping weight (kg) is missing`);
    if (l.weight_kg != null && l.weight_kg > 0 && l.weight_kg < 1) add('w', step, f('weight_kg'), `${L}: AES weight is in whole kilograms`);
    if (l.license_type !== 'C33' && !l.license_no) add('e', step, f('license_no'), `${L}: license number (or license exception symbol) is missing for license type ${l.license_type}`);
    if (l.license_type !== 'C33' && !l.eccn) add('w', step, f('eccn'), `${L}: ECCN is missing for a licensed line`);
    if (l.eccn && !/^([0-9][A-E][0-9]{3}[A-Z0-9.]*|EAR99)$/.test(l.eccn)) add('w', step, f('eccn'), `${L}: ECCN looks wrong (e.g. 5A992 or EAR99)`);
    if (l.used_vehicle && !/^87(0[1-5]|11)/.test(l.schedule_b)) add('w', step, f('schedule_b'), `${L}: used vehicles are usually Schedule B 8703 / 8704 / 8711 — check the number`);
    const vs = veh.filter(v => v.line_no === k + 1);
    if (l.used_vehicle && !vs.length) add('e', step, f('used_vehicle'), `${L}: add the used vehicles (VIN, title number, title state)`);
    if (l.used_vehicle && l.uom1 === 'NO' && l.qty1 && vs.length && l.qty1 !== vs.length) add('w', step, f('qty1'), `${L}: quantity ${l.qty1} but ${vs.length} vehicle${vs.length > 1 ? 's' : ''} listed`);
    const vv = vs.reduce((a, v) => a + (v.value_usd || 0), 0); if (vv && l.value_usd && vv !== l.value_usd) add('w', step, f('value_usd'), `${L}: line value $${l.value_usd.toLocaleString('en-US')} but the vehicles add up to $${vv.toLocaleString('en-US')}`);
    const key = [l.schedule_b, l.origin, l.license_type, l.license_no, l.eic, l.used_vehicle].join('|');
    if (l.schedule_b && seen[key] != null) add('w', step, f('schedule_b'), `${L}: same Schedule B, origin and license as line ${seen[key] + 1} — AES expects them combined on one line`); else seen[key] = k;
  });
  const vins = {};
  veh.forEach((v, k) => {
    const f = x => `vehicles.${k}.${x}`, V = `Vehicle ${k + 1}`;
    if (!lines[v.line_no - 1]?.used_vehicle) add('e', 3, f('line_no'), `${V}: belongs to line ${v.line_no}, which is not marked as used vehicles`);
    if (v.id_type === 'V') { const why = vinCheck(v.vin); if (!v.vin) add('e', 3, f('vin'), `${V}: VIN is missing`); else if (why) add('e', 3, f('vin'), `${V}: VIN ${v.vin} — ${why}`); }
    else if (!v.vin) add('e', 3, f('vin'), `${V}: product ID is missing`);
    if (v.vin && vins[v.vin] != null) add('e', 3, f('vin'), `${V}: VIN ${v.vin} is listed twice (also vehicle ${vins[v.vin] + 1})`); else if (v.vin) vins[v.vin] = k;
    if (!v.title_no) add('e', 3, f('title_no'), `${V}: title number is missing`); else long(v.title_no, MAX.title, 3, f('title_no'), `${V}: title number`);
    if (!v.title_state) add('e', 3, f('title_state'), `${V}: title state is missing`); else if (!/^[A-Z]{2}$/.test(v.title_state)) add('w', 3, f('title_state'), `${V}: title state is a 2-letter code`);
    if (v.year && (v.year < 1900 || v.year > new Date().getFullYear() + 1)) add('w', 3, f('year'), `${V}: model year ${v.year} looks wrong`);
  });
  /* 4 · transportation */
  if (!exempt) {
    if (!MOT[mot]) add('e', 4, 'shipment.mot', 'Mode of transport is missing');
    const pe = s.port_export || '';
    if (!/^\d{4}$/.test(pe)) add('e', 4, 'shipment.port_export', 'Port of export (4-digit Schedule D code, e.g. 5201 Miami) is missing');
    else if (!PORTS[pe]) add('w', 4, 'shipment.port_export', `Port of export ${pe} is not on Schedule D — check the code (AES refuses an unknown port)`);
    else if (isVessel(mot) && isAirport(pe)) { const alt = portForMode(pe, false); add('w', 4, 'shipment.port_export', `${pe} ${PORTS[pe]} is an airport — vessel exports use the seaport code${alt ? `, here probably ${alt} ${PORTS[alt]}` : ''}`); }
    else if (isAir(mot)) { const alt = portForMode(pe, true); if (alt) add('w', 4, 'shipment.port_export', `${pe} ${PORTS[pe]} is the seaport — air exports use the airport code, here probably ${alt} ${PORTS[alt]} (AES fatal error 133)`); }
    /* 15 CFR 30.6(b)(4): Schedule K code for exports by sea; not required for air, truck, rail, mail */
    if (isVessel(mot) && !/^\d{5}$/.test(s.port_unlading || '')) add('e', 4, 'shipment.port_unlading', 'Port of unlading (5-digit Schedule K code of the foreign port where the goods come off the vessel) is required for vessel shipments');
    if (!s.depart_date) add('e', 4, 'shipment.depart_date', 'Date of export (planned departure) is missing');
    if ([...VESSEL, ...AIR, ...RAIL, '30', '31'].includes(mot)) {
      if (!s.carrier_scac) add('e', 4, 'shipment.carrier_scac', `Carrier ${isAir(mot) ? 'IATA code' : 'SCAC'} is missing`);
      else if (isVessel(mot) && !/^[A-Z]{4}$/.test(s.carrier_scac)) add('e', 4, 'shipment.carrier_scac', 'Ocean carrier SCAC is 4 letters (e.g. MAEU, MSCU)');
      else if (isAir(mot) && !/^[A-Z0-9]{2,3}$/.test(s.carrier_scac)) add('e', 4, 'shipment.carrier_scac', 'Airline code is 2–3 characters');
    }
    if (isVessel(mot)) { if (!s.vessel) add('e', 4, 'shipment.vessel', 'Conveyance (vessel) name is missing'); else long(s.vessel, MAX.conveyance, 4, 'shipment.vessel', 'Vessel name'); }
    if ((isVessel(mot) || isAir(mot)) && !s.transport_ref) add('e', 4, 'shipment.transport_ref', `Transportation reference (${isAir(mot) ? 'air waybill' : 'carrier booking'} no.) is missing`);
    const eq = w.equipment || [];
    if (mot === '11' && !eq.length) add('e', 4, 'equipment', 'Containerized vessel cargo: add the container number(s)');
    else if (CONTAINER.includes(mot) && !eq.length) add('w', 4, 'equipment', 'Containerized shipment: add the container number(s)');
    eq.forEach((e, k) => {
      const why = e.equip_no ? containerCheck(e.equip_no) : 'is missing';
      if (why) add(e.equip_no && /check digit/.test(why) ? 'w' : 'e', 4, `equipment.${k}.equip_no`, `Container ${k + 1}: ${e.equip_no || ''} ${why}`.replace('  ', ' '));
      if (!e.seal_no && mot === '11') add('w', 4, `equipment.${k}.seal_no`, `Container ${k + 1}: seal number is missing`);
      else long(e.seal_no, MAX.seal, 4, `equipment.${k}.seal_no`, `Container ${k + 1}: seal`);
    });
  }
  /* timing */
  const dl = deadline(w, ctx);
  if (dl && ctx.now && !ctx.sent && !exempt) {
    if (dl.depart < ctx.now) add('e', 4, 'shipment.depart_date', 'The departure date has passed — EEI is filed before departure (MGL does not file post-departure); check the date or speak to Management');
    else if (dl.at < ctx.now) add('w', 4, 'shipment.depart_date', `Late: the ITN was due by ${dl.at.replace('T', ' ')} — ${dl.rule}. File now and tell the carrier / terminal`);
  }
  if (dl && dl.stale_cutoff && !ctx.sent) add('w', 4, 'shipment.depart_date', `The dock receipt cut-off (${dl.stale_cutoff.replace('T', ' ')}) is more than 3 weeks before departure — probably from an earlier sailing. Update the cut-offs on the dock receipt`);
  const ex = exemptions(w);
  if (!exempt && ex.allowed.length && lines.length) add('i', 1, 'shipment.exemption', `EEI may not be needed: ${ex.allowed.map(x => x.legend).join(' or ')} — ${ex.allowed[0].text}. Filing anyway is allowed.`);
  const order = { e: 0, w: 1, i: 2 };
  return out.sort((a, b) => order[a.lv] - order[b.lv] || a.step - b.step);
}

/* ---------------- the filing as sent ---------------- */
function eei(w, meta = {}) {
  const s = w.shipment, P = p => p && S(p.name) ? { name: U(p.name, 60), id_type: p.id_type || undefined, id: digits(p.id_no) || undefined, contact: U(p.contact, 60) || undefined, phone: digits(p.phone) || undefined,
    email: S(p.email) || undefined, address1: U(p.address1, 60), address2: U(p.address2, 60) || undefined, city: U(p.city, 40), state: U(p.state, 3) || undefined, postal: S(p.postal, 12) || undefined,
    country: p.country, consignee_type: p.consignee_type || undefined } : undefined;
  const body = { schema: 'mgl-eei/1', environment: meta.environment || 'test', action: meta.action || 'add',
    filer: P(w.agent) ? { id_type: 'E', id: digits(w.agent.id_no), name: U(w.agent.name, 60) } : undefined,
    shipment: { srn: meta.srn, itn: meta.itn || undefined, filing_option: '2', routed: s.filing_type === 'routed', related: s.related === 'Y', hazmat: s.hazmat === 'Y',
      mot: s.mot, port_export: s.port_export, port_unlading: s.port_unlading || undefined, country_destination: s.country_dest, state_origin: s.state_origin, departure_date: s.depart_date,
      carrier_id: s.carrier_scac || undefined, conveyance: s.vessel || undefined, transport_ref: s.transport_ref || undefined, inbond_code: s.inbond || '70', inbond_no: s.inbond_no || undefined,
      ftz: s.ftz || undefined, cancel_reason: meta.action === 'cancel' ? S(meta.reason, 200) || 'Shipment not exported' : undefined },
    parties: { usppi: P(w.usppi), ultimate_consignee: P(w.consignee), intermediate_consignee: P(w.intermediate), authorized_agent: P(w.agent), fppi: s.filing_type === 'routed' ? P(w.fppi) : undefined },
    commodities: (w.lines || []).map((l, k) => ({ line: k + 1, eic: l.eic, schedule_b: l.schedule_b, description: U(l.description, 45), qty1: l.qty1 ?? undefined, uom1: l.uom1, qty2: l.qty2 ?? undefined, uom2: l.uom2 || undefined,
      weight_kg: l.weight_kg != null ? Math.max(1, Math.round(l.weight_kg)) : undefined, value_usd: l.value_usd, origin: l.origin, license_type: l.license_type, license_no: l.license_no || undefined, eccn: l.eccn || undefined,
      used_vehicles: l.used_vehicle ? (w.vehicles || []).filter(v => v.line_no === k + 1).map(v => ({ id_type: v.id_type, id: v.vin, title_no: v.title_no, title_state: v.title_state })) : undefined })),
    equipment: (w.equipment || []).map(e => ({ number: e.equip_no, seal: e.seal_no || undefined })),
    reference: { mgl_ref: meta.mgl_ref, filing_id: meta.filing_id }, callback_url: meta.callback_url || undefined };
  return JSON.parse(JSON.stringify(body));   // drops the undefined keys
}
/* the part of the worksheet that AES sees — a change here after acceptance means a correction is due */
function content(w) { const b = eei(w, {}); delete b.environment; delete b.action; delete b.reference; delete b.callback_url; return b; }

return { MOT, PORTS, PORTS_MGL, isAirport, portForMode, findPort, EIC, ID_TYPE, CONSIGNEE_TYPE, UOM, LICENSE, INBOND, RESPONSES, EMBARGO, RESTRICTED, STATES, COUNTRIES, NOEEI, MAX, ROLES, PARTY_KEYS, VESSEL, AIR, CONTAINER,
  normalize, check, deadline, exemptions, eei, content, vinCheck, containerCheck, hoursBefore };
});
