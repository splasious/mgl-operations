-- =====================================================================
--  Miami Global Lines — Booking module : PostgreSQL schema (adds to 001)
--  * mgl.booking hangs off the same master mgl.job(mgl_ref) as quotations,
--    so a won quotation and its booking share ONE MGL Ref.
--  * mgl.booking_request = one row per carrier asked (status, replies, booking no.)
--  * mgl.booking_message = every outbound email / API submission (audit + retries)
--  * mgl.carrier = carrier connections (email, channel, account) — no secrets;
--    carrier API keys live only in the server's environment.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS mgl.carrier (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  full_name     text,
  modes         text[] NOT NULL DEFAULT '{}',
  custom        boolean NOT NULL DEFAULT false,
  email         text,
  channel       text NOT NULL DEFAULT 'EMAIL'
                CHECK (channel IN ('EMAIL','SERVER','DCSA','INTTRA','PORTAL','ONERECORD','MARKET')),
  account_code  text,
  contract_no   text,
  portal_url    text,
  active        boolean NOT NULL DEFAULT true,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    text
);

CREATE TABLE IF NOT EXISTS mgl.booking (
  id                  bigserial PRIMARY KEY,
  mgl_ref             text NOT NULL UNIQUE REFERENCES mgl.job(mgl_ref) ON UPDATE CASCADE,
  status              text NOT NULL DEFAULT 'Draft'
                      CHECK (status IN ('Draft','Awaiting carrier','Confirmed','Rolled','Declined','Cancelled')),
  mode                text REFERENCES mgl.shipment_mode(code),
  quote_no            text,
  place_of_receipt    text,
  pol                 text,
  pod                 text,
  place_of_delivery   text,
  shipper             text,
  consignee           text,
  commodity           text,
  earliest_departure  date,
  etd                 date,
  teu                 numeric(10,2),
  units               numeric(10,2),
  gross_kg            numeric(14,3),
  iata_code           text,
  confirmed_carrier   text,
  carrier_booking_no  text,
  payload             jsonb NOT NULL,
  version             int NOT NULL DEFAULT 1,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          text,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          text
);
ALTER TABLE mgl.booking ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'EXPORT' CHECK (direction IN ('EXPORT','IMPORT','DOMESTIC'));
CREATE INDEX IF NOT EXISTS booking_status_idx ON mgl.booking (status);
CREATE INDEX IF NOT EXISTS booking_lane_idx   ON mgl.booking (mode, lower(pol), lower(pod));

CREATE TABLE IF NOT EXISTS mgl.booking_request (
  booking_id          bigint NOT NULL REFERENCES mgl.booking(id) ON DELETE CASCADE,
  carrier_id          text NOT NULL,
  carrier_name        text,
  channel             text,
  status              text NOT NULL DEFAULT 'Not sent'
                      CHECK (status IN ('Not sent','Sent','Confirmed','Declined','Rolled','Cancelled')),
  sent_at             timestamptz,
  responded_at        timestamptz,
  carrier_booking_no  text,
  vessel              text,
  confirmed_etd       date,
  rate                text,
  note                text,
  PRIMARY KEY (booking_id, carrier_id)
);
CREATE INDEX IF NOT EXISTS booking_request_carrier_idx ON mgl.booking_request (carrier_id, status);

CREATE TABLE IF NOT EXISTS mgl.booking_message (
  id           bigserial PRIMARY KEY,
  mgl_ref      text NOT NULL,
  carrier_id   text,
  channel      text NOT NULL,                 -- SERVER (email), DCSA, INTTRA …
  to_addr      text[],
  subject      text,
  status       text NOT NULL,                 -- SENT, ACCEPTED, NOT_CONFIGURED, FAILED
  external_id  text,                          -- SMTP message-id or carrier booking request reference
  payload      jsonb,
  error        text,
  actor        text,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_message_ref_idx ON mgl.booking_message (mgl_ref, at);

-- ---------- reporting ----------
CREATE OR REPLACE VIEW mgl.v_booking_register AS
SELECT b.mgl_ref, b.status, b.mode, b.quote_no, b.pol, b.pod, b.place_of_receipt, b.place_of_delivery, b.shipper, b.consignee,
       b.commodity, b.etd, b.earliest_departure, b.teu, b.gross_kg, b.iata_code, b.confirmed_carrier, b.carrier_booking_no,
       (SELECT count(*) FROM mgl.booking_request r WHERE r.booking_id = b.id)                       AS carriers_asked,
       (SELECT count(*) FROM mgl.booking_request r WHERE r.booking_id = b.id AND r.status <> 'Not sent') AS carriers_sent,
       (SELECT min(sent_at) FROM mgl.booking_request r WHERE r.booking_id = b.id)                  AS first_sent_at,
       b.created_at, b.created_by, b.updated_at, b.direction
FROM mgl.booking b;

CREATE OR REPLACE VIEW mgl.v_carrier_scorecard AS
SELECT r.carrier_id, max(r.carrier_name) AS carrier,
       count(*) FILTER (WHERE r.status <> 'Not sent')  AS requests,
       count(*) FILTER (WHERE r.status = 'Confirmed')  AS confirmed,
       count(*) FILTER (WHERE r.status = 'Declined')   AS declined,
       count(*) FILTER (WHERE r.status = 'Rolled')     AS rolled,
       count(*) FILTER (WHERE r.status = 'Sent')       AS pending,
       round(100.0 * count(*) FILTER (WHERE r.status = 'Confirmed') / NULLIF(count(*) FILTER (WHERE r.status <> 'Not sent'), 0), 1) AS confirmation_pct,
       round(avg(extract(epoch FROM (r.responded_at - r.sent_at)) / 3600) FILTER (WHERE r.responded_at IS NOT NULL AND r.sent_at IS NOT NULL)::numeric, 1) AS avg_reply_hours
FROM mgl.booking_request r
GROUP BY r.carrier_id;

-- Dashboard view: quotation + booking per MGL Ref (columns appended to the 001 definition)
DROP VIEW IF EXISTS mgl.v_job_pipeline;
CREATE VIEW mgl.v_job_pipeline AS
SELECT j.mgl_ref, j.stage, j.mode, c.company AS client, j.origin, j.destination, j.sales_person, j.created_at,
       q.quote_no, q.status AS quote_status, q.total_sell_usd, q.profit_usd, q.margin_pct,
       b.status AS booking_status, b.confirmed_carrier, b.carrier_booking_no, b.etd
FROM mgl.job j
LEFT JOIN mgl.client c ON c.id = j.client_id
LEFT JOIN mgl.quotation q ON q.mgl_ref = j.mgl_ref AND q.is_current
LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref;

COMMIT;
