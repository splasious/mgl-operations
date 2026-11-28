-- =====================================================================
--  Miami Global Lines — Documentation / Dock Receipt module : PostgreSQL schema
--  (adds to 001 quotation, 002 booking, 003 CRM)
--  * mgl.dock_receipt        one row per dock receipt (Vehicle, RoRo, Container)
--                            key columns for reporting + full form in payload JSONB
--  * mgl.dock_receipt_item   vehicles / containers listed on the receipt (VIN, container no …)
--  * mgl.dock_receipt_event  status history (issued, received at warehouse, delivered to terminal …)
--  DR numbers MGL-DR-000001… come from mgl.dock_receipt_no_seq (unique across users).
--  Linked to the master job register (mgl.job) by MGL Ref; job stage moves to DOC_RECEIPT.
-- =====================================================================
BEGIN;

CREATE SEQUENCE IF NOT EXISTS mgl.dock_receipt_no_seq START 1;

CREATE TABLE IF NOT EXISTS mgl.dock_receipt (
  id                 text PRIMARY KEY,                    -- client-generated UUID (works offline)
  dr_no              text UNIQUE,
  kind               text NOT NULL CHECK (kind IN ('vehicle','roro','container')),
  status             text NOT NULL DEFAULT 'Draft'
                     CHECK (status IN ('Draft','Issued','Received at warehouse','Delivered to terminal','Cancelled')),
  mgl_ref            text REFERENCES mgl.job(mgl_ref) ON UPDATE CASCADE ON DELETE SET NULL,
  date_issued        date,
  booking_no         text,
  exporter           text,
  consignee          text,
  carrier            text,
  vessel             text,
  voyage             text,
  pol                text,
  pod                text,
  final_destination  text,
  terminal           text,
  erd                timestamp,
  port_cutoff        timestamp,
  doc_cutoff         timestamp,
  vgm_cutoff         timestamp,
  title_cutoff       timestamp,
  units              integer,                             -- vehicles or containers on the receipt
  gross_kg           numeric(14,2),
  vgm_kg             numeric(14,2),
  itn                text,
  trucker            text,
  received_at        timestamp,
  delivered_at       timestamp,
  issues             integer NOT NULL DEFAULT 0,          -- open compliance warnings at last save
  payload            jsonb NOT NULL,
  version            integer NOT NULL DEFAULT 1,
  created_by         text,
  updated_by         text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dock_receipt_ref_idx     ON mgl.dock_receipt (mgl_ref);
CREATE INDEX IF NOT EXISTS dock_receipt_booking_idx ON mgl.dock_receipt (booking_no);
CREATE INDEX IF NOT EXISTS dock_receipt_status_idx  ON mgl.dock_receipt (status);
CREATE INDEX IF NOT EXISTS dock_receipt_cutoff_idx  ON mgl.dock_receipt (port_cutoff);
CREATE INDEX IF NOT EXISTS dock_receipt_payload_gin ON mgl.dock_receipt USING gin (payload jsonb_path_ops);

CREATE TABLE IF NOT EXISTS mgl.dock_receipt_item (
  dr_id        text NOT NULL REFERENCES mgl.dock_receipt(id) ON DELETE CASCADE,
  line_no      smallint NOT NULL,
  vin          text,                                      -- vehicle / RoRo
  year         smallint,
  make_model   text,
  title_no     text,
  fuel         text,
  running      boolean,
  container_no text,                                      -- container receipts
  seal_no      text,
  size_type    text,
  packages     numeric(10,0),
  commodity    text,
  weight_kg    numeric(14,2),
  volume_cbm   numeric(12,3),
  vgm_kg       numeric(14,2),
  PRIMARY KEY (dr_id, line_no)
);
CREATE INDEX IF NOT EXISTS dock_receipt_item_vin_idx ON mgl.dock_receipt_item (vin);
CREATE INDEX IF NOT EXISTS dock_receipt_item_ctr_idx ON mgl.dock_receipt_item (container_no);

CREATE TABLE IF NOT EXISTS mgl.dock_receipt_event (
  id         bigserial PRIMARY KEY,
  dr_id      text NOT NULL REFERENCES mgl.dock_receipt(id) ON DELETE CASCADE,
  status     text NOT NULL,
  note       text,
  actor      text,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dock_receipt_event_dr_idx ON mgl.dock_receipt_event (dr_id, at);

-- Register for reports and the future combined dashboard
CREATE OR REPLACE VIEW mgl.v_dock_receipt_register AS
SELECT r.dr_no, r.kind, r.status, r.mgl_ref, r.date_issued, r.booking_no, r.exporter, r.consignee, r.carrier, r.vessel, r.voyage,
       r.pol, r.pod, r.terminal, r.erd, r.port_cutoff, r.doc_cutoff, r.vgm_cutoff, r.units, r.gross_kg, r.trucker,
       r.received_at, r.delivered_at, r.issues, r.updated_by, r.updated_at,
       (SELECT string_agg(COALESCE(i.vin, i.container_no), ', ' ORDER BY i.line_no) FROM mgl.dock_receipt_item i WHERE i.dr_id = r.id) AS units_list
FROM mgl.dock_receipt r;

-- Open receipts with cut-offs in the next 7 days (or already passed but not delivered)
CREATE OR REPLACE VIEW mgl.v_dock_receipt_cutoffs AS
SELECT r.dr_no, r.kind, r.status, r.mgl_ref, r.booking_no, r.exporter, r.vessel, r.voyage, r.terminal,
       c.cutoff, c.at, round(extract(epoch FROM (c.at - now()::timestamp)) / 3600)::int AS hours_left
FROM mgl.dock_receipt r
CROSS JOIN LATERAL (VALUES ('Port / cargo', r.port_cutoff), ('Documents', r.doc_cutoff), ('VGM', r.vgm_cutoff), ('Title (CBP 72 h)', r.title_cutoff)) AS c(cutoff, at)
WHERE c.at IS NOT NULL AND r.status NOT IN ('Delivered to terminal','Cancelled') AND c.at < now()::timestamp + interval '7 days';

-- Master pipeline: same columns as before (001/002) + dock receipt columns appended
DROP VIEW IF EXISTS mgl.v_job_pipeline;
CREATE VIEW mgl.v_job_pipeline AS
SELECT j.mgl_ref, j.stage, j.mode, c.company AS client, j.origin, j.destination, j.sales_person, j.created_at,
       q.quote_no, q.status AS quote_status, q.total_sell_usd, q.profit_usd, q.margin_pct,
       b.status AS booking_status, b.confirmed_carrier, b.carrier_booking_no, b.etd,
       dr.dr_no, dr.status AS dr_status, dr.port_cutoff AS dr_port_cutoff, dr.units AS dr_units
FROM mgl.job j
LEFT JOIN mgl.client c ON c.id = j.client_id
LEFT JOIN mgl.quotation q ON q.mgl_ref = j.mgl_ref AND q.is_current
LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref
LEFT JOIN LATERAL (SELECT x.dr_no, x.status, x.port_cutoff, x.units FROM mgl.dock_receipt x WHERE x.mgl_ref = j.mgl_ref AND x.status <> 'Cancelled' ORDER BY x.updated_at DESC LIMIT 1) dr ON true;

COMMIT;
