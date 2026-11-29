-- =====================================================================
--  Miami Global Line — Freight Quotation module : PostgreSQL schema
--  Target: PostgreSQL 13+   (tested on 16)
--
--  Design notes
--  * mgl.job is the MASTER register: one row per MGL Ref. Every module
--    (Quotation now; Booking, Documentation, Doc Receipt, Invoicing later)
--    references mgl.job(mgl_ref), so the future dashboard can join all
--    modules on one key.
--  * MGL Refs are allocated by mgl.next_mgl_ref() inside the database —
--    atomic, gap-auditable, never reused, safe for many users at once.
--  * Quotations are stored twice on purpose:
--      - normalised columns/tables  -> reporting, BI, dashboard, SQL
--      - payload JSONB              -> lossless round-trip of the UI record
--  * Every revision (Q1, Q2 …) is its own row; is_current marks the live one.
-- =====================================================================
BEGIN;

CREATE SCHEMA IF NOT EXISTS mgl;

-- ---------- reference ----------
CREATE TABLE IF NOT EXISTS mgl.shipment_mode (
  code        text PRIMARY KEY,
  name        text NOT NULL
);
INSERT INTO mgl.shipment_mode VALUES
 ('FCL','FCL Container'),('LCL','LCL Consolidation'),('OOG','OOG (Out of Gauge)'),
 ('BB','Breakbulk'),('RORO','RoRo'),('AIR','Air Freight'),('TRUCK','Trucking (USA)')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS mgl.charge_code (
  code          text PRIMARY KEY,
  section       char(1) NOT NULL CHECK (section IN ('O','F','D')),  -- Origin / Freight / Destination
  name          text NOT NULL,
  default_basis text NOT NULL,
  qb_item       text,                       -- QuickBooks item name or ID
  active        boolean NOT NULL DEFAULT true
);
INSERT INTO mgl.charge_code (code, section, name, default_basis) VALUES
 ('PUP','O','Pick-up / pre-carriage trucking','Per truck'),('OTHC','O','Origin terminal handling (THC)','Per container'),
 ('DOC','O','Export documentation fee','Per B/L'),('AES','O','AES / EEI export filing','Per shipment'),
 ('ISPS','O','ISPS / port security','Per container'),('SEAL','O','Seal fee','Per container'),('VGM','O','VGM / weighing','Per container'),
 ('CCX','O','Export customs clearance','Per shipment'),('CFSO','O','Origin CFS receiving','Per W/M'),('LASH','O','Lashing, securing & dunnage','Per unit'),
 ('PERM','O','Oversize permit / escort','Per truck'),('STVO','O','Stevedoring (origin)','Per ton'),('TITLE','O','Vehicle title validation (CBP)','Per unit'),
 ('WHF','O','Wharfage','Per unit'),('SCR','O','Air cargo screening (TSA)','Per KG'),('OHC','O','Origin airport handling','Per KG'),('AWB','O','Air waybill fee','Per AWB'),
 ('OFR','F','Ocean freight','Per container'),('BAF','F','Bunker adjustment (BAF)','Per container'),('LSS','F','Low sulphur surcharge','Per container'),
 ('PSS','F','Peak season surcharge','Per container'),('WRS','F','War risk / emergency surcharge','Per container'),('OOGS','F','Out-of-gauge surcharge','Per container'),
 ('HLS','F','Heavy lift surcharge','Per ton'),('AFR','F','Air freight','Per KG'),('FSC','F','Fuel surcharge (air)','Per KG'),('SSC','F','Security surcharge (air)','Per KG'),
 ('INS','F','Cargo insurance (all-risk)','Lump sum'),
 ('DTHC','D','Destination terminal handling','Per container'),('DO','D','Delivery order / release','Per B/L'),('CCI','D','Import customs clearance','Per shipment'),
 ('CFSD','D','Destination CFS / devanning','Per W/M'),('DHC','D','Destination airport handling','Per KG'),('STVD','D','Stevedoring (destination)','Per ton'),
 ('DEL','D','Delivery trucking','Per truck'),('OTH','F','Other charge','Lump sum'),
 -- import into the USA
 ('ISF','D','ISF 10+2 filing','Per shipment'),('CBOND','D','Customs bond (single entry)','Per shipment'),('PGA','D','FDA / USDA / PGA filing','Per shipment'),
 ('CEXAM','D','CBP exam / inspection (at cost)','Lump sum'),('DUTY','D','Duties & taxes (advanced at cost)','Lump sum'),('IDOC','D','Import handling & documentation','Per B/L'),
 -- trucking (US domestic) & drayage
 ('LH','F','Line haul (trucking)','Per truck'),('FSCT','F','Fuel surcharge (trucking)','Per truck'),('TONU','F','Truck ordered not used (TONU)','Per truck'),
 ('HAZT','F','Hazmat surcharge (trucking)','Per truck'),('TOLL','F','Tolls / scale tickets','Lump sum'),('CHAS','F','Chassis rental','Per day'),
 ('PREP','O','Pre-pull / yard pull','Per container'),('PIER','O','Pier pass / clean truck fee','Per container'),('DETO','O','Detention at pick-up (after free time)','Per hour'),
 ('LIFTO','O','Liftgate at pick-up','Per shipment'),('DETD','D','Detention at delivery (after free time)','Per hour'),('LIFT','D','Liftgate at delivery','Per shipment'),
 ('LUMP','D','Lumper / unloading','Per shipment'),('INSD','D','Inside / residential delivery','Per shipment'),('STOP','D','Additional stop','Per shipment'),('YARD','D','Yard storage','Per day')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS mgl.fx_rate (
  currency     char(3) NOT NULL,
  rate_to_usd  numeric(18,8) NOT NULL CHECK (rate_to_usd > 0),   -- value of 1 unit in USD
  valid_from   date NOT NULL DEFAULT current_date,
  PRIMARY KEY (currency, valid_from)
);

CREATE TABLE IF NOT EXISTS mgl.app_setting (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);

-- ---------- MGL Ref numbering (shared by ALL modules) ----------
CREATE TABLE IF NOT EXISTS mgl.ref_counter (
  period   int PRIMARY KEY,          -- calendar year when numbering restarts yearly, 0 = never restarts
  last_no  int NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION mgl.next_mgl_ref(p_prefix text DEFAULT 'MGL', p_digits int DEFAULT 5, p_reset_yearly boolean DEFAULT true)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_period int := CASE WHEN p_reset_yearly THEN extract(year FROM now())::int ELSE 0 END;
  v_no     int;
  v_ref    text;
BEGIN
  LOOP
    INSERT INTO mgl.ref_counter AS c (period, last_no) VALUES (v_period, 1)
    ON CONFLICT (period) DO UPDATE SET last_no = c.last_no + 1
    RETURNING last_no INTO v_no;                       -- row lock => atomic for concurrent users
    v_ref := upper(p_prefix) || '-' || to_char(now(), 'YYMM') || '-' || lpad(v_no::text, p_digits, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM mgl.job WHERE mgl_ref = v_ref);   -- skip refs imported earlier
  END LOOP;
  RETURN v_ref;
END $$;

-- ---------- parties ----------
CREATE TABLE IF NOT EXISTS mgl.client (
  id               bigserial PRIMARY KEY,
  company          text NOT NULL,
  contact_name     text,
  email            text,
  phone            text,
  billing_address  text,
  payment_terms    text,
  qb_customer_id   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS client_company_uq ON mgl.client (lower(company));

-- ---------- MASTER job register ----------
CREATE TABLE IF NOT EXISTS mgl.job (
  mgl_ref      text PRIMARY KEY,
  mode         text REFERENCES mgl.shipment_mode(code),
  client_id    bigint REFERENCES mgl.client(id),
  origin       text,
  destination  text,
  stage        text NOT NULL DEFAULT 'QUOTATION'
               CHECK (stage IN ('QUOTATION','BOOKING','DOCUMENTATION','DOC_RECEIPT','INVOICING','CLOSED','CANCELLED')),
  sales_person text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
-- direction: EXPORT from the USA, IMPORT into the USA, DOMESTIC = US trucking
ALTER TABLE mgl.job ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'EXPORT' CHECK (direction IN ('EXPORT','IMPORT','DOMESTIC'));
CREATE INDEX IF NOT EXISTS job_client_idx ON mgl.job (client_id);
CREATE INDEX IF NOT EXISTS job_created_idx ON mgl.job (created_at);

-- ---------- quotation ----------
CREATE TABLE IF NOT EXISTS mgl.quotation (
  id                 bigserial PRIMARY KEY,
  mgl_ref            text NOT NULL REFERENCES mgl.job(mgl_ref) ON UPDATE CASCADE,
  rev                int  NOT NULL DEFAULT 1 CHECK (rev > 0),
  quote_no           text GENERATED ALWAYS AS (mgl_ref || '-Q' || rev) STORED,
  is_current         boolean NOT NULL DEFAULT true,
  status             text NOT NULL DEFAULT 'Draft'
                     CHECK (status IN ('Draft','Sent','Accepted','Rejected','Expired','On hold')),
  quote_date         date,
  valid_until        date,
  sales_person       text,
  rate_type          text,
  currency           char(3) NOT NULL DEFAULT 'USD',
  mode               text REFERENCES mgl.shipment_mode(code),
  service_scope      text,
  incoterm           text,
  incoterm_place     text,
  place_of_receipt   text,
  pol                text,
  pod                text,
  final_delivery     text,
  carrier            text,
  routing            text,
  via                text,
  frequency          text,
  transit_days       int,
  free_days_origin   int,
  free_days_dest     int,
  cargo_ready        date,
  commodity          text,
  hs_code            text,
  pieces             numeric(12,2),
  gross_kg           numeric(14,3),
  volume_cbm         numeric(14,3),
  chargeable_kg      numeric(14,3),
  freight_tons_wm    numeric(14,3),
  teu                numeric(10,2),
  dimensions         text,
  is_dg              boolean NOT NULL DEFAULT false,
  imo_class          text,
  un_number          text,
  insurance          boolean NOT NULL DEFAULT false,
  note_to_client     text,
  internal_remarks   text,
  total_sell         numeric(14,2) NOT NULL DEFAULT 0,
  total_buy          numeric(14,2) NOT NULL DEFAULT 0,
  profit             numeric(14,2) NOT NULL DEFAULT 0,
  margin_pct         numeric(7,2)  NOT NULL DEFAULT 0,
  total_sell_usd     numeric(14,2) NOT NULL DEFAULT 0,
  profit_usd         numeric(14,2) NOT NULL DEFAULT 0,
  qb_estimate_id     text,
  sent_at            timestamptz,
  payload            jsonb NOT NULL,                    -- full UI record (lossless)
  version            int NOT NULL DEFAULT 1,            -- optimistic locking
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         text,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         text,
  UNIQUE (mgl_ref, rev)
);
ALTER TABLE mgl.quotation ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'EXPORT' CHECK (direction IN ('EXPORT','IMPORT','DOMESTIC'));
ALTER TABLE mgl.quotation ADD COLUMN IF NOT EXISTS distance_miles numeric(10,1);
CREATE UNIQUE INDEX IF NOT EXISTS quotation_one_current ON mgl.quotation (mgl_ref) WHERE is_current;
CREATE INDEX IF NOT EXISTS quotation_status_idx ON mgl.quotation (status) WHERE is_current;
CREATE INDEX IF NOT EXISTS quotation_lane_idx   ON mgl.quotation (mode, lower(pol), lower(pod)) WHERE is_current;
CREATE INDEX IF NOT EXISTS quotation_date_idx   ON mgl.quotation (quote_date);
CREATE INDEX IF NOT EXISTS quotation_payload_gin ON mgl.quotation USING gin (payload jsonb_path_ops);

CREATE TABLE IF NOT EXISTS mgl.quotation_equipment (
  quotation_id  bigint NOT NULL REFERENCES mgl.quotation(id) ON DELETE CASCADE,
  line_no       int NOT NULL,
  qty           numeric(10,2) NOT NULL,
  equipment     text NOT NULL,
  PRIMARY KEY (quotation_id, line_no)
);

CREATE TABLE IF NOT EXISTS mgl.quotation_charge (
  quotation_id  bigint NOT NULL REFERENCES mgl.quotation(id) ON DELETE CASCADE,
  line_no       int NOT NULL,
  section       char(1) NOT NULL CHECK (section IN ('O','F','D')),
  code          text NOT NULL,
  description   text,
  basis         text NOT NULL,
  qty           numeric(14,3) NOT NULL,                -- effective quantity used
  qty_is_auto   boolean NOT NULL DEFAULT true,         -- true = derived from cargo metrics
  currency      char(3) NOT NULL,
  buy_rate      numeric(14,4) NOT NULL DEFAULT 0,
  sell_rate     numeric(14,4) NOT NULL DEFAULT 0,
  amount_buy    numeric(14,2) NOT NULL DEFAULT 0,      -- in quotation currency
  amount_sell   numeric(14,2) NOT NULL DEFAULT 0,      -- in quotation currency
  PRIMARY KEY (quotation_id, line_no)
);
CREATE INDEX IF NOT EXISTS quotation_charge_code_idx ON mgl.quotation_charge (code);

CREATE TABLE IF NOT EXISTS mgl.quotation_term (
  quotation_id  bigint NOT NULL REFERENCES mgl.quotation(id) ON DELETE CASCADE,
  line_no       int NOT NULL,
  included      boolean NOT NULL DEFAULT true,
  term_text     text NOT NULL,
  PRIMARY KEY (quotation_id, line_no)
);

-- ---------- audit ----------
CREATE TABLE IF NOT EXISTS mgl.audit_log (
  id          bigserial PRIMARY KEY,
  mgl_ref     text,
  module      text NOT NULL DEFAULT 'QUOTATION',
  action      text NOT NULL,                 -- CREATE_REF, SAVE, STATUS, QB_ESTIMATE, IMPORT …
  detail      jsonb,
  actor       text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_ref_idx ON mgl.audit_log (mgl_ref, at);

-- ---------- reporting views ----------
CREATE OR REPLACE VIEW mgl.v_quotation_register AS
SELECT q.mgl_ref, q.quote_no, q.rev, q.status,
       CASE WHEN q.status IN ('Draft','Sent') AND q.valid_until < current_date THEN 'Expired' ELSE q.status END AS effective_status,
       q.quote_date, q.valid_until, c.company AS client, q.mode, q.service_scope, q.incoterm,
       q.pol, q.pod, q.carrier, q.transit_days, q.commodity, q.teu, q.chargeable_kg, q.freight_tons_wm,
       q.currency, q.total_sell, q.total_buy, q.profit, q.margin_pct, q.total_sell_usd, q.profit_usd,
       q.sales_person, q.qb_estimate_id, q.sent_at, j.stage AS job_stage, q.updated_at, q.direction, q.distance_miles
FROM mgl.quotation q
JOIN mgl.job j ON j.mgl_ref = q.mgl_ref
LEFT JOIN mgl.client c ON c.id = j.client_id
WHERE q.is_current;

-- Lane rate history: feeds the AI "suggest from past quotes" on the server side
CREATE OR REPLACE VIEW mgl.v_lane_rates AS
SELECT q.mode, lower(q.pol) AS pol, lower(q.pod) AS pod, ch.code, ch.basis, ch.currency,
       ch.buy_rate, ch.sell_rate, q.status, q.quote_date, q.mgl_ref
FROM mgl.quotation q JOIN mgl.quotation_charge ch ON ch.quotation_id = q.id
WHERE q.is_current;

-- Dashboard-ready: one row per MGL Ref; later modules add their own LEFT JOINs here.
DROP VIEW IF EXISTS mgl.v_job_pipeline;
CREATE VIEW mgl.v_job_pipeline AS
SELECT j.mgl_ref, j.stage, j.mode, c.company AS client, j.origin, j.destination, j.sales_person, j.created_at,
       q.quote_no, q.status AS quote_status, q.total_sell_usd, q.profit_usd, q.margin_pct
FROM mgl.job j
LEFT JOIN mgl.client c ON c.id = j.client_id
LEFT JOIN mgl.quotation q ON q.mgl_ref = j.mgl_ref AND q.is_current;

COMMIT;
