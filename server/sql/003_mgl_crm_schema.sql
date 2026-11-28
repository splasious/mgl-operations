-- =====================================================================
--  Miami Global Lines — CRM module : PostgreSQL schema (adds to 001/002)
--  * mgl.crm_org        one row per company (customer or any vendor type)
--                        normalised columns for reporting + payload JSONB
--  * mgl.crm_contact     people at each company
--  * mgl.crm_activity    notes, calls, emails, meetings, tasks
--  * mgl.crm_import_batch  every CSV / Excel import (who, when, counts, errors)
--  Codes ORG-000001… come from mgl.crm_org_code_seq (unique across users).
-- =====================================================================
BEGIN;

CREATE SEQUENCE IF NOT EXISTS mgl.crm_org_code_seq;

CREATE TABLE IF NOT EXISTS mgl.crm_org (
  id                text PRIMARY KEY,                 -- client-generated UUID (works offline)
  code              text UNIQUE,
  name              text NOT NULL,
  legal_name        text,
  types             text[] NOT NULL DEFAULT '{}',     -- CUSTOMER, CARRIER, NVOCC, AIRLINE, AGENT, BROKER, TRUCKER, RAIL, WAREHOUSE, INSURER, SURVEYOR, PACKING, CHASSIS, TERMINAL, COURIER, HEAVY, OTHER
  status            text NOT NULL DEFAULT 'Prospect'
                    CHECK (status IN ('Prospect','Onboarding','Active','On hold','Blacklisted','Archived')),
  rating            smallint CHECK (rating BETWEEN 1 AND 5),
  owner             text,
  source            text,
  tags              text[] NOT NULL DEFAULT '{}',
  address           text,
  city              text,
  state             text,
  postal            text,
  country           text,
  phone             text,
  email             text,
  website           text,
  tax_id            text,
  currency          text,
  payment_terms     text,
  credit_limit      numeric(14,2),
  qb_id             text,
  modes             text[] NOT NULL DEFAULT '{}',
  lanes             text,
  -- logistics identifiers & compliance
  scac              text,
  iata              text,
  cass              text,
  fmc               text,
  usdot             text,
  mc                text,
  customs_license   text,
  filer_code        text,
  bonded_no         text,
  tsa_iac           text,
  ispm15            text,
  network           text,
  equipment         text,
  fleet_size        numeric(10,0),
  sqft              numeric(12,0),
  ctpat             boolean NOT NULL DEFAULT false,
  hazmat            boolean NOT NULL DEFAULT false,
  temp_ctrl         boolean NOT NULL DEFAULT false,
  w9                boolean NOT NULL DEFAULT false,
  insurance_amount  numeric(14,2),
  insurance_exp     date,
  contract_no       text,
  contract_exp      date,
  notes             text,
  import_batch      text,
  payload           jsonb NOT NULL,
  version           int NOT NULL DEFAULT 1,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        text,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        text
);
CREATE INDEX IF NOT EXISTS crm_org_name_idx     ON mgl.crm_org (lower(name));
CREATE INDEX IF NOT EXISTS crm_org_types_idx    ON mgl.crm_org USING gin (types);
CREATE INDEX IF NOT EXISTS crm_org_country_idx  ON mgl.crm_org (country);
CREATE INDEX IF NOT EXISTS crm_org_ins_idx      ON mgl.crm_org (insurance_exp) WHERE insurance_exp IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_org_contract_idx ON mgl.crm_org (contract_exp) WHERE contract_exp IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_org_ids_idx      ON mgl.crm_org (upper(scac), usdot, fmc, tax_id);

CREATE TABLE IF NOT EXISTS mgl.crm_contact (
  org_id      text NOT NULL REFERENCES mgl.crm_org(id) ON DELETE CASCADE,
  id          text NOT NULL,
  name        text,
  title       text,
  dept        text,
  email       text,
  phone       text,
  mobile      text,
  is_primary  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS crm_contact_email_idx ON mgl.crm_contact (lower(email));

CREATE TABLE IF NOT EXISTS mgl.crm_activity (
  org_id      text NOT NULL REFERENCES mgl.crm_org(id) ON DELETE CASCADE,
  id          text NOT NULL,
  type        text NOT NULL CHECK (type IN ('Note','Call','Email','Meeting','Task')),
  subject     text,
  body        text,
  due         date,
  done        boolean NOT NULL DEFAULT false,
  contact_id  text,
  at          timestamptz,
  by_user     text,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS crm_activity_open_idx ON mgl.crm_activity (due) WHERE type = 'Task' AND NOT done;

CREATE TABLE IF NOT EXISTS mgl.crm_import_batch (
  id          bigserial PRIMARY KEY,
  batch       text NOT NULL,
  file_name   text,
  rows_total  int,
  created     int,
  updated     int,
  skipped     int,
  errors      int,
  error_rows  jsonb,
  mapping     jsonb,
  actor       text,
  at          timestamptz NOT NULL DEFAULT now()
);

-- ---------- reporting ----------
CREATE OR REPLACE VIEW mgl.v_crm_directory AS
SELECT o.code, o.name, array_to_string(o.types, '; ') AS types, o.status, o.rating, o.owner, o.city, o.state, o.country,
       o.email, o.phone, o.scac, o.iata, o.fmc, o.usdot, o.mc, o.customs_license, o.insurance_exp, o.contract_exp,
       (SELECT c.name  FROM mgl.crm_contact c WHERE c.org_id = o.id ORDER BY c.is_primary DESC LIMIT 1) AS main_contact,
       (SELECT c.email FROM mgl.crm_contact c WHERE c.org_id = o.id ORDER BY c.is_primary DESC LIMIT 1) AS main_contact_email,
       (SELECT max(a.at) FROM mgl.crm_activity a WHERE a.org_id = o.id) AS last_activity,
       o.created_at, o.updated_at
FROM mgl.crm_org o WHERE o.status <> 'Archived';

CREATE OR REPLACE VIEW mgl.v_crm_compliance AS
SELECT o.code, o.name, array_to_string(o.types, '; ') AS types, 'Insurance' AS document, o.insurance_exp AS expires,
       (o.insurance_exp - current_date) AS days_left
FROM mgl.crm_org o WHERE o.insurance_exp IS NOT NULL AND o.status <> 'Archived'
UNION ALL
SELECT o.code, o.name, array_to_string(o.types, '; '), 'Contract', o.contract_exp, (o.contract_exp - current_date)
FROM mgl.crm_org o WHERE o.contract_exp IS NOT NULL AND o.status <> 'Archived';

CREATE OR REPLACE VIEW mgl.v_crm_type_summary AS
SELECT t AS company_type, count(*) AS companies, count(*) FILTER (WHERE status = 'Active') AS active
FROM mgl.crm_org, unnest(types) t WHERE status <> 'Archived' GROUP BY t;

-- Link CRM customers to quotation clients (same company name) — feeds the combined dashboard
CREATE OR REPLACE VIEW mgl.v_crm_customer_jobs AS
SELECT o.code AS crm_code, o.name AS company, j.mgl_ref, j.stage, q.quote_no, q.status AS quote_status, q.total_sell_usd, b.status AS booking_status
FROM mgl.crm_org o
JOIN mgl.client c ON lower(c.company) = lower(o.name)
JOIN mgl.job j ON j.client_id = c.id
LEFT JOIN mgl.quotation q ON q.mgl_ref = j.mgl_ref AND q.is_current
LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref;

COMMIT;
