-- =====================================================================
--  Miami Global Lines — Documentation module: Master B/L (SI to carrier / INTTRA) + MGL House B/L
--  * mgl.bl_file        one row per house bill (with its master B/L / SI data); full record in payload JSONB
--  * mgl.bl_container   containers on the bill (number, seal, type, packages, weights, VGM)
--  * mgl.bl_event       workflow history (SI submitted, MBL draft received/approved, HBL draft sent/approved, released)
--  Linked to mgl.job by MGL Ref; the job moves to stage DOCUMENTATION.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS mgl.bl_file (
  id                  text PRIMARY KEY,
  hbl_no              text UNIQUE,
  mbl_no              text,
  mgl_ref             text REFERENCES mgl.job(mgl_ref) ON UPDATE CASCADE ON DELETE SET NULL,
  status              text NOT NULL DEFAULT 'Draft'
                      CHECK (status IN ('Draft','SI submitted','MBL draft received','MBL approved','HBL draft sent','HBL approved','Released','Cancelled')),
  release_type        text,                       -- Original / Telex release / Seaway/Express
  carrier             text,
  carrier_booking_no  text,
  si_reference        text,                       -- INTTRA / carrier SI number
  vessel              text,
  voyage              text,
  pol                 text,
  pod                 text,
  final_destination   text,
  etd                 date,
  doc_cutoff          timestamp,
  shipper             text,
  consignee           text,
  notify              text,
  containers          integer,
  packages            numeric(12,0),
  gross_kg            numeric(14,3),
  volume_cbm          numeric(12,3),
  itn                 text,
  hs_code             text,
  freight_term        text,
  issues              integer NOT NULL DEFAULT 0,
  si_submitted_at     timestamptz,
  mbl_approved_at     timestamptz,
  hbl_sent_at         timestamptz,
  released_at         timestamptz,
  payload             jsonb NOT NULL,
  version             integer NOT NULL DEFAULT 1,
  created_by          text,
  updated_by          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bl_file_ref_idx     ON mgl.bl_file (mgl_ref);
CREATE INDEX IF NOT EXISTS bl_file_mbl_idx     ON mgl.bl_file (mbl_no);
CREATE INDEX IF NOT EXISTS bl_file_booking_idx ON mgl.bl_file (carrier_booking_no);
CREATE INDEX IF NOT EXISTS bl_file_status_idx  ON mgl.bl_file (status);
CREATE INDEX IF NOT EXISTS bl_file_payload_gin ON mgl.bl_file USING gin (payload jsonb_path_ops);

CREATE TABLE IF NOT EXISTS mgl.bl_container (
  bl_id         text NOT NULL REFERENCES mgl.bl_file(id) ON DELETE CASCADE,
  line_no       smallint NOT NULL,
  container_no  text,
  container_type text,
  seal_no       text,
  packages      numeric(12,0),
  gross_kg      numeric(14,3),
  volume_cbm    numeric(12,3),
  tare_kg       numeric(10,2),
  vgm_kg        numeric(14,2),
  PRIMARY KEY (bl_id, line_no)
);
CREATE INDEX IF NOT EXISTS bl_container_no_idx ON mgl.bl_container (container_no);

CREATE TABLE IF NOT EXISTS mgl.bl_event (
  id     bigserial PRIMARY KEY,
  bl_id  text NOT NULL REFERENCES mgl.bl_file(id) ON DELETE CASCADE,
  status text NOT NULL,
  note   text,
  actor  text,
  at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bl_event_idx ON mgl.bl_event (bl_id, at);

CREATE OR REPLACE VIEW mgl.v_bl_register AS
SELECT b.hbl_no, b.mbl_no, b.status, b.release_type, b.mgl_ref, b.carrier, b.carrier_booking_no, b.si_reference, b.vessel, b.voyage, b.pol, b.pod, b.etd, b.doc_cutoff,
       b.shipper, b.consignee, b.containers, b.packages, b.gross_kg, b.volume_cbm, b.itn, b.freight_term, b.issues,
       b.si_submitted_at, b.mbl_approved_at, b.hbl_sent_at, b.released_at, b.updated_by, b.updated_at,
       (SELECT string_agg(c.container_no || COALESCE(' / ' || c.seal_no, ''), ', ' ORDER BY c.line_no) FROM mgl.bl_container c WHERE c.bl_id = b.id) AS container_list
FROM mgl.bl_file b;

-- Master pipeline: earlier columns (001/002/004) + B/L columns appended
DROP VIEW IF EXISTS mgl.v_job_pipeline;
CREATE VIEW mgl.v_job_pipeline AS
SELECT j.mgl_ref, j.stage, j.mode, c.company AS client, j.origin, j.destination, j.sales_person, j.created_at,
       q.quote_no, q.status AS quote_status, q.total_sell_usd, q.profit_usd, q.margin_pct,
       b.status AS booking_status, b.confirmed_carrier, b.carrier_booking_no, b.etd,
       dr.dr_no, dr.status AS dr_status, dr.port_cutoff AS dr_port_cutoff, dr.units AS dr_units,
       bl.hbl_no, bl.mbl_no, bl.status AS bl_status, bl.released_at AS bl_released_at
FROM mgl.job j
LEFT JOIN mgl.client c ON c.id = j.client_id
LEFT JOIN mgl.quotation q ON q.mgl_ref = j.mgl_ref AND q.is_current
LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref
LEFT JOIN LATERAL (SELECT x.dr_no, x.status, x.port_cutoff, x.units FROM mgl.dock_receipt x WHERE x.mgl_ref = j.mgl_ref AND x.status <> 'Cancelled' ORDER BY x.updated_at DESC LIMIT 1) dr ON true
LEFT JOIN LATERAL (SELECT y.hbl_no, y.mbl_no, y.status, y.released_at FROM mgl.bl_file y WHERE y.mgl_ref = j.mgl_ref AND y.status <> 'Cancelled' ORDER BY y.updated_at DESC LIMIT 1) bl ON true;

COMMIT;
