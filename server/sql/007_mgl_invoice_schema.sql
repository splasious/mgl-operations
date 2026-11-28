-- 007 · MGL Invoice module (invoices, lines, payments, billing contacts, AR views)
BEGIN;

CREATE TABLE IF NOT EXISTS mgl.invoice (
  id              text PRIMARY KEY,
  inv_no          text NOT NULL UNIQUE,
  inv_type        text NOT NULL DEFAULT 'Invoice' CHECK (inv_type IN ('Invoice','Credit note')),
  status          text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Approved','Sent','Partially paid','Paid','Void')),
  mgl_ref         text,
  customer        text,
  customer_email  text,
  inv_date        date,
  due_date        date,
  terms           text,
  currency        char(3) NOT NULL DEFAULT 'USD',
  display_mode    text NOT NULL DEFAULT 'breakup' CHECK (display_mode IN ('breakup','grouped','lumpsum')),
  subtotal        numeric(14,2),
  tax             numeric(14,2),
  total           numeric(14,2),
  paid            numeric(14,2) NOT NULL DEFAULT 0,
  balance         numeric(14,2),
  cost            numeric(14,2),
  profit          numeric(14,2),
  carrier         text,
  booking_no      text,
  bl_no           text,
  containers      text,
  pol             text,
  pod             text,
  etd             date,
  recipients      int NOT NULL DEFAULT 0,
  qb_id           text,
  qb_link         text,
  qb_synced_at    timestamptz,
  sent_at         timestamptz,
  paid_at         date,
  payload         jsonb NOT NULL,
  version         int NOT NULL DEFAULT 1,
  created_by      text,
  updated_by      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_ref_idx ON mgl.invoice (mgl_ref);
CREATE INDEX IF NOT EXISTS invoice_customer_idx ON mgl.invoice (lower(customer));
CREATE INDEX IF NOT EXISTS invoice_due_idx ON mgl.invoice (due_date) WHERE status NOT IN ('Paid','Void','Draft');

CREATE TABLE IF NOT EXISTS mgl.invoice_line (
  invoice_id  text NOT NULL REFERENCES mgl.invoice(id) ON DELETE CASCADE,
  line_no     int NOT NULL,
  charge_code text,
  section     char(1),
  description text,
  qty         numeric(14,3),
  rate        numeric(14,4),
  currency    char(3),
  amount      numeric(14,2),
  cost        numeric(14,4),
  taxable     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (invoice_id, line_no)
);

CREATE TABLE IF NOT EXISTS mgl.invoice_payment (
  invoice_id  text NOT NULL REFERENCES mgl.invoice(id) ON DELETE CASCADE,
  line_no     int NOT NULL,
  paid_on     date,
  method      text,
  reference   text,
  amount      numeric(14,2),
  qb_payment_id text,
  PRIMARY KEY (invoice_id, line_no)
);

CREATE TABLE IF NOT EXISTS mgl.invoice_event (
  id          bigserial PRIMARY KEY,
  invoice_id  text NOT NULL REFERENCES mgl.invoice(id) ON DELETE CASCADE,
  status      text,
  note        text,
  actor       text,
  at          timestamptz NOT NULL DEFAULT now()
);

-- billing contacts: up to 12 email IDs per customer
CREATE TABLE IF NOT EXISTS mgl.invoice_customer (
  company_key    text PRIMARY KEY,
  company        text NOT NULL,
  emails         jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(emails) = 'array' AND jsonb_array_length(emails) <= 12),
  terms          text,
  qb_customer_id text,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by     text,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE VIEW mgl.v_invoice_register AS
SELECT i.inv_no, i.inv_type, i.status,
       CASE WHEN i.status IN ('Approved','Sent','Partially paid') AND i.balance > 0 AND i.due_date < current_date THEN 'Overdue' ELSE i.status END AS effective_status,
       i.mgl_ref, i.customer, i.inv_date, i.due_date, i.terms, i.currency, i.display_mode, i.subtotal, i.tax, i.total, i.paid, i.balance, i.cost, i.profit,
       CASE WHEN i.subtotal <> 0 THEN round(i.profit / abs(i.subtotal) * 100, 1) END AS margin_pct,
       i.carrier, i.booking_no, i.bl_no, i.containers, i.pol, i.pod, i.etd, i.recipients, i.qb_id, i.sent_at, i.paid_at, i.updated_at
FROM mgl.invoice i;

CREATE OR REPLACE VIEW mgl.v_ar_aging AS
SELECT i.customer, i.currency,
       sum(i.balance) FILTER (WHERE current_date - i.due_date <= 0)               AS current_amt,
       sum(i.balance) FILTER (WHERE current_date - i.due_date BETWEEN 1 AND 30)   AS d1_30,
       sum(i.balance) FILTER (WHERE current_date - i.due_date BETWEEN 31 AND 60)  AS d31_60,
       sum(i.balance) FILTER (WHERE current_date - i.due_date BETWEEN 61 AND 90)  AS d61_90,
       sum(i.balance) FILTER (WHERE current_date - i.due_date > 90)               AS d90_plus,
       sum(i.balance) AS total_open, count(*) AS invoices
FROM mgl.invoice i
WHERE i.status IN ('Approved','Sent','Partially paid') AND i.inv_type = 'Invoice' AND i.balance > 0
GROUP BY i.customer, i.currency;

-- Master pipeline: earlier columns + invoice columns appended
DROP VIEW IF EXISTS mgl.v_job_pipeline;
CREATE VIEW mgl.v_job_pipeline AS
SELECT j.mgl_ref, j.stage, j.mode, c.company AS client, j.origin, j.destination, j.sales_person, j.created_at,
       q.quote_no, q.status AS quote_status, q.total_sell_usd, q.profit_usd, q.margin_pct,
       b.status AS booking_status, b.confirmed_carrier, b.carrier_booking_no, b.etd,
       dr.dr_no, dr.status AS dr_status, dr.port_cutoff AS dr_port_cutoff, dr.units AS dr_units,
       bl.hbl_no, bl.mbl_no, bl.status AS bl_status, bl.released_at AS bl_released_at,
       inv.inv_nos, inv.invoiced, inv.inv_balance, inv.inv_status
FROM mgl.job j
LEFT JOIN mgl.client c ON c.id = j.client_id
LEFT JOIN mgl.quotation q ON q.mgl_ref = j.mgl_ref AND q.is_current
LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref
LEFT JOIN LATERAL (SELECT x.dr_no, x.status, x.port_cutoff, x.units FROM mgl.dock_receipt x WHERE x.mgl_ref = j.mgl_ref AND x.status <> 'Cancelled' ORDER BY x.updated_at DESC LIMIT 1) dr ON true
LEFT JOIN LATERAL (SELECT y.hbl_no, y.mbl_no, y.status, y.released_at FROM mgl.bl_file y WHERE y.mgl_ref = j.mgl_ref AND y.status <> 'Cancelled' ORDER BY y.updated_at DESC LIMIT 1) bl ON true
LEFT JOIN LATERAL (SELECT string_agg(z.inv_no, ', ' ORDER BY z.inv_date) AS inv_nos,
                          sum(CASE WHEN z.inv_type = 'Credit note' THEN -abs(z.total) ELSE z.total END) AS invoiced,
                          sum(z.balance) AS inv_balance,
                          CASE WHEN bool_and(z.status = 'Paid') THEN 'Paid' WHEN bool_or(z.status IN ('Sent','Partially paid')) THEN 'Open' ELSE min(z.status) END AS inv_status
                   FROM mgl.invoice z WHERE z.mgl_ref = j.mgl_ref AND z.status <> 'Void') inv ON true;

COMMIT;
