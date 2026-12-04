-- 015 · Rate Search & History: one shared rate library for every team (contract sheets and spot quotes, USD).
-- Shared like the CRM: every signed-in user can search and add rates; past MGL quotes are read separately (anonymised).
BEGIN;
CREATE TABLE IF NOT EXISTS mgl.rate_sheet (
  id           serial PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('contract', 'spot')),
  carrier      text NOT NULL,                 -- carrier id as in Booking (msc, maersk …)
  carrier_name text NOT NULL,
  contract_no  text,
  source       text,                          -- excel, csv, pdf, image, text, manual
  file_name    text,
  valid_from   date,
  valid_to     date,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replaced')),
  replaced_by  int REFERENCES mgl.rate_sheet(id) ON DELETE SET NULL,
  rates        int NOT NULL DEFAULT 0,
  note         text,
  created_by   text,                          -- email
  created_name text,
  created_team text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rate_sheet_carrier_idx ON mgl.rate_sheet (carrier, status);

CREATE TABLE IF NOT EXISTS mgl.rate (
  id                bigserial PRIMARY KEY,
  sheet_id          int NOT NULL REFERENCES mgl.rate_sheet(id) ON DELETE CASCADE,
  pol               text NOT NULL,          -- UN/LOCODE
  pol_name          text,
  pod               text NOT NULL,
  pod_name          text,
  place_of_receipt  text,
  final_destination text,
  via               text,
  equipment         text NOT NULL,          -- 20GP 40GP 40HC 45HC 20RF 40RH 20OT 40OT 20FR 40FR LCL
  ocean             numeric(12,2) NOT NULL,  -- USD per container (per W/M for LCL)
  surcharges        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{code, amount, included}]
  all_in            numeric(12,2) NOT NULL,  -- ocean + surcharges not included in it
  transit_days      int,
  free_days_origin  int,
  free_days_dest    int,
  commodity         text,
  valid_from        date,
  valid_to          date,
  remarks           text
);
CREATE INDEX IF NOT EXISTS rate_lane_idx  ON mgl.rate (pod, pol, equipment);
CREATE INDEX IF NOT EXISTS rate_sheet_idx ON mgl.rate (sheet_id);

-- port names as written in carrier sheets ("JNPT", "NEW YORK/NEWARK") → UN/LOCODE, learned once for everyone
CREATE TABLE IF NOT EXISTS mgl.port_alias (
  alias      text PRIMARY KEY,                -- lower-case, trimmed
  unlocode   text NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
