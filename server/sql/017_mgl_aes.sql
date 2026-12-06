-- 017 · AES / ITN: Electronic Export Information (EEI, 15 CFR Part 30) for every export.
-- A filing is prepared from Booking, Dock Receipt, B/L and CRM, checked by a second person, then sent — keyed into
-- ACE AESDirect by hand, or through an AES provider's API set up in API & Integrations. The ITN AES returns is written
-- back to the dock receipt and the House B/L. Filings follow the job, so everyone sees exactly the filings of the jobs
-- they see. Records are kept 5 years (15 CFR 30.10): a filing that was ever sent cannot be deleted (cancel it instead),
-- and what was sent and what AES answered are stored once and never changed.
BEGIN;
CREATE TABLE IF NOT EXISTS mgl.aes_filing (
  id             bigserial PRIMARY KEY,
  mgl_ref        text NOT NULL REFERENCES mgl.job(mgl_ref) ON UPDATE CASCADE ON DELETE RESTRICT,
  srn            text NOT NULL UNIQUE CHECK (srn ~ '^[A-Z0-9]{1,17}$'),   -- Shipment Reference Number: never reused
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'sent', 'accepted', 'rejected', 'amend_needed', 'cancel_sent', 'cancelled', 'exempt')),
  response       text CHECK (response IN ('ACCEPTED', 'WARNING', 'VERIFY', 'COMPLIANCE', 'INFORMATIONAL', 'FATAL')),   -- AES's last answer
  response_msg   text,
  itn            text UNIQUE CHECK (itn ~ '^X[0-9]{14}$'),
  itn_at         timestamptz,
  exemption      text,                    -- NOEEI legend when no EEI is filed (e.g. NOEEI 30.37(a))
  filing_type    text NOT NULL DEFAULT 'standard' CHECK (filing_type IN ('standard', 'routed')),
  channel        text NOT NULL DEFAULT 'ace' CHECK (channel IN ('ace', 'api')),   -- keyed into ACE AESDirect, or sent through the provider API
  -- copies for the register and the deadline (the worksheet in payload holds the full detail)
  usppi_name     text,
  consignee_name text,
  country_dest   text,
  mot            text,
  port_export    text,
  port_unlading  text,
  carrier_scac   text,
  vessel         text,
  voyage         text,
  transport_ref  text,                    -- carrier booking no. / air waybill
  depart_at      timestamp,               -- planned departure, wall clock at the port of export
  cutoff_at      timestamp,               -- earliest cut-off on the dock receipt (port / documents / titles)
  deadline_at    timestamp,               -- latest time to have the ITN (15 CFR 30.4(b), 72 h for used vehicles)
  lines          int NOT NULL DEFAULT 0,
  vehicles       int NOT NULL DEFAULT 0,
  value_usd      numeric(14,0),
  weight_kg      numeric(14,1),
  errors         int NOT NULL DEFAULT 0,
  warnings       int NOT NULL DEFAULT 0,
  dr_id          text REFERENCES mgl.dock_receipt(id) ON DELETE SET NULL,
  bl_id          text REFERENCES mgl.bl_file(id) ON DELETE SET NULL,
  booking_id     bigint REFERENCES mgl.booking(id) ON DELETE SET NULL,
  source         text,                    -- dr · booking · bl · manual
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- the worksheet: shipment, parties, commodity lines, vehicles, equipment
  hash           text,                    -- content of the EEI as last saved
  sent_hash      text,                    -- content of the last transmission
  accepted_hash  text,                    -- content AES last accepted: a later change means a correction is due (15 CFR 30.9)
  provider_ref   text,                    -- the provider's id for this filing (API channel)
  checked_by     text,                    -- second check (someone other than the preparer)
  checked_at     timestamptz,
  checked_hash   text,
  sent_by        text,
  sent_at        timestamptz,
  next_poll_at   timestamptz,
  polls          int NOT NULL DEFAULT 0,
  cancel_reason  text,
  handled        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- "needs attention" items someone marked as handled {key: {by, name, at}}
  note           text,
  version        int NOT NULL DEFAULT 1,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     text,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aes_filing_ref_idx ON mgl.aes_filing (mgl_ref);
CREATE INDEX IF NOT EXISTS aes_filing_status_idx ON mgl.aes_filing (status, deadline_at);
CREATE INDEX IF NOT EXISTS aes_filing_poll_idx ON mgl.aes_filing (next_poll_at) WHERE next_poll_at IS NOT NULL;
CREATE SEQUENCE IF NOT EXISTS mgl.aes_srn_seq;

-- parties: USPPI, ultimate consignee, intermediate consignee, authorized agent (MGL), FPPI (routed exports)
CREATE TABLE IF NOT EXISTS mgl.aes_party (
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE CASCADE,
  role           text NOT NULL CHECK (role IN ('usppi', 'consignee', 'intermediate', 'agent', 'fppi')),
  name           text,
  id_type        text,                    -- E = EIN · D = DUNS · T = foreign entity
  id_no          text,
  contact        text,
  phone          text,
  email          text,
  address1       text,
  address2       text,
  city           text,
  state          text,
  postal         text,
  country        text,
  consignee_type text,                    -- D direct consumer · G government · R reseller · O other / unknown
  crm_org_id     text,
  PRIMARY KEY (filing_id, role)
);
-- commodity lines (one per Schedule B / HTS number and origin)
CREATE TABLE IF NOT EXISTS mgl.aes_line (
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE CASCADE,
  line_no        int NOT NULL,
  eic            text,                    -- export information code (OS, HH, TE …)
  schedule_b     text,
  description    text,
  qty1           numeric(14,2),
  uom1           text,
  qty2           numeric(14,2),
  uom2           text,
  weight_kg      numeric(14,1),
  value_usd      numeric(14,0),
  origin         text CHECK (origin IN ('D', 'F')),
  license_type   text,                    -- C33 = NLR …
  license_no     text,
  eccn           text,
  used_vehicle   boolean NOT NULL DEFAULT false,
  PRIMARY KEY (filing_id, line_no)
);
CREATE TABLE IF NOT EXISTS mgl.aes_vehicle (
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE CASCADE,
  seq            int NOT NULL,
  line_no        int,
  id_type        text NOT NULL DEFAULT 'V' CHECK (id_type IN ('V', 'P')),   -- VIN · product id
  vin            text,
  year           int,
  make_model     text,
  title_no       text,
  title_state    text,
  value_usd      numeric(14,0),
  PRIMARY KEY (filing_id, seq)
);
CREATE INDEX IF NOT EXISTS aes_vehicle_vin_idx ON mgl.aes_vehicle (vin);
CREATE TABLE IF NOT EXISTS mgl.aes_equipment (
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE CASCADE,
  seq            int NOT NULL,
  equip_no       text,
  seal_no        text,
  PRIMARY KEY (filing_id, seq)
);

-- what was sent (or keyed into ACE) — the body and its hash never change; the outcome is filled in once the call returns
CREATE TABLE IF NOT EXISTS mgl.aes_transmission (
  id             bigserial PRIMARY KEY,
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE RESTRICT,
  srn            text NOT NULL,
  action         text NOT NULL CHECK (action IN ('add', 'replace', 'cancel')),
  channel        text NOT NULL CHECK (channel IN ('ace', 'api')),
  environment    text NOT NULL DEFAULT 'production' CHECK (environment IN ('test', 'production')),
  body           jsonb NOT NULL,
  hash           text NOT NULL,
  second_check   boolean NOT NULL DEFAULT false,
  checked_by     text,
  outcome        text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'sent', 'failed', 'recorded')),
  http_status    int,
  provider_ref   text,
  message        text,
  sent_by        text NOT NULL,
  sent_at        timestamptz NOT NULL DEFAULT now(),
  done_at        timestamptz
);
CREATE INDEX IF NOT EXISTS aes_transmission_filing_idx ON mgl.aes_transmission (filing_id, sent_at);
-- AES's answers: by API, by signed call-back, by polling, or typed from the ACE screen
CREATE TABLE IF NOT EXISTS mgl.aes_response (
  id             bigserial PRIMARY KEY,
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE RESTRICT,
  transmission_id bigint REFERENCES mgl.aes_transmission(id),
  kind           text NOT NULL CHECK (kind IN ('ACCEPTED', 'WARNING', 'VERIFY', 'COMPLIANCE', 'INFORMATIONAL', 'FATAL')),
  for_action     text CHECK (for_action IN ('add', 'replace', 'cancel')),
  code           text,
  message        text,
  itn            text CHECK (itn ~ '^X[0-9]{14}$'),
  via            text NOT NULL CHECK (via IN ('api', 'callback', 'poll', 'ace')),
  ext_id         text,                    -- the provider's message id: a repeated call-back is stored once
  raw            jsonb,
  received_at    timestamptz NOT NULL DEFAULT now(),
  recorded_by    text
);
CREATE UNIQUE INDEX IF NOT EXISTS aes_response_ext_uq ON mgl.aes_response (ext_id) WHERE ext_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS aes_response_filing_idx ON mgl.aes_response (filing_id, received_at);
-- the filing's timeline (created, checked, sent, answered, ITN written to the B/L …)
CREATE TABLE IF NOT EXISTS mgl.aes_event (
  id             bigserial PRIMARY KEY,
  filing_id      bigint NOT NULL REFERENCES mgl.aes_filing(id) ON DELETE CASCADE,
  kind           text NOT NULL,
  text           text,
  actor          text,
  at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aes_event_filing_idx ON mgl.aes_event (filing_id, at);

-- written authorisations / powers of attorney from USPPIs for MGL to file as their agent (15 CFR 30.3(f)) — shared like the CRM
CREATE TABLE IF NOT EXISTS mgl.aes_poa (
  id             bigserial PRIMARY KEY,
  usppi_name     text NOT NULL,
  usppi_id       text,                    -- EIN (9 digits) or DUNS
  crm_org_id     text,
  kind           text NOT NULL DEFAULT 'POA' CHECK (kind IN ('POA', 'Written authorization')),
  signed_on      date NOT NULL,
  expires_on     date,
  note           text,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  revoked_by     text,
  revoked_at     timestamptz
);
CREATE INDEX IF NOT EXISTS aes_poa_name_idx ON mgl.aes_poa (lower(usppi_name));
CREATE INDEX IF NOT EXISTS aes_poa_id_idx ON mgl.aes_poa (usppi_id);

-- five-year record keeping: a filing that was sent stays; what was sent and answered is never rewritten
CREATE OR REPLACE FUNCTION mgl.aes_keep_filing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.sent_at IS NOT NULL OR OLD.itn IS NOT NULL THEN
    RAISE EXCEPTION 'AES filing % was sent — it is kept for 5 years (15 CFR 30.10); cancel it instead', OLD.srn;
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS aes_keep ON mgl.aes_filing;
CREATE TRIGGER aes_keep BEFORE DELETE ON mgl.aes_filing FOR EACH ROW EXECUTE FUNCTION mgl.aes_keep_filing();
CREATE OR REPLACE FUNCTION mgl.aes_tx_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'AES transmissions are kept for 5 years (15 CFR 30.10)'; END IF;
  IF (NEW.filing_id, NEW.srn, NEW.action, NEW.channel, NEW.environment, NEW.body, NEW.hash, NEW.sent_by, NEW.sent_at, NEW.second_check)
     IS DISTINCT FROM (OLD.filing_id, OLD.srn, OLD.action, OLD.channel, OLD.environment, OLD.body, OLD.hash, OLD.sent_by, OLD.sent_at, OLD.second_check) THEN
    RAISE EXCEPTION 'What was sent to AES cannot be changed';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS aes_tx_fixed ON mgl.aes_transmission;
CREATE TRIGGER aes_tx_fixed BEFORE UPDATE OR DELETE ON mgl.aes_transmission FOR EACH ROW EXECUTE FUNCTION mgl.aes_tx_fixed();
CREATE OR REPLACE FUNCTION mgl.aes_resp_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'AES answers are kept as received (15 CFR 30.10)'; END $$;
DROP TRIGGER IF EXISTS aes_resp_fixed ON mgl.aes_response;
CREATE TRIGGER aes_resp_fixed BEFORE UPDATE OR DELETE ON mgl.aes_response FOR EACH ROW EXECUTE FUNCTION mgl.aes_resp_fixed();

-- row-level security: filings follow the job; their parts follow the filing
ALTER TABLE mgl.aes_filing ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hierarchy ON mgl.aes_filing;
CREATE POLICY hierarchy ON mgl.aes_filing USING (EXISTS (SELECT 1 FROM mgl.job p WHERE p.mgl_ref = aes_filing.mgl_ref))
  WITH CHECK (EXISTS (SELECT 1 FROM mgl.job p WHERE p.mgl_ref = aes_filing.mgl_ref));
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['aes_party', 'aes_line', 'aes_vehicle', 'aes_equipment', 'aes_transmission', 'aes_response', 'aes_event'] LOOP
    EXECUTE format('ALTER TABLE mgl.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS hierarchy ON mgl.%I', t);
    EXECUTE format('CREATE POLICY hierarchy ON mgl.%I USING (EXISTS (SELECT 1 FROM mgl.aes_filing p WHERE p.id = %I.filing_id)) WITH CHECK (EXISTS (SELECT 1 FROM mgl.aes_filing p WHERE p.id = %I.filing_id))', t, t, t);
  END LOOP;
END $$;

-- the register: one row per filing with what the module lists
CREATE OR REPLACE VIEW mgl.v_aes_register WITH (security_invoker = true) AS
SELECT f.id, f.mgl_ref, f.srn, f.status, f.response, f.itn, f.itn_at, f.exemption, f.filing_type, f.channel, f.usppi_name, f.consignee_name, f.country_dest, f.mot,
       f.port_export, f.port_unlading, f.carrier_scac, f.vessel, f.voyage, f.transport_ref, f.depart_at, f.cutoff_at, f.deadline_at, f.lines, f.vehicles, f.value_usd, f.weight_kg,
       f.errors, f.warnings, f.dr_id, f.bl_id, f.booking_id, f.checked_by, f.checked_at, f.sent_by, f.sent_at, f.created_by, f.created_at, f.updated_by, f.updated_at,
       j.direction, j.mode, c.company AS customer
FROM mgl.aes_filing f JOIN mgl.job j ON j.mgl_ref = f.mgl_ref LEFT JOIN mgl.client c ON c.id = j.client_id;

DO $$ BEGIN
  GRANT SELECT, INSERT, UPDATE, DELETE ON mgl.aes_filing, mgl.aes_party, mgl.aes_line, mgl.aes_vehicle, mgl.aes_equipment, mgl.aes_event, mgl.aes_poa TO mgl_rls;
  GRANT SELECT, INSERT, UPDATE ON mgl.aes_transmission TO mgl_rls;
  GRANT SELECT, INSERT ON mgl.aes_response TO mgl_rls;
  GRANT SELECT ON mgl.v_aes_register TO mgl_rls;
  GRANT USAGE, SELECT, UPDATE ON SEQUENCE mgl.aes_filing_id_seq, mgl.aes_srn_seq, mgl.aes_transmission_id_seq, mgl.aes_response_id_seq, mgl.aes_event_id_seq, mgl.aes_poa_id_seq TO mgl_rls;
EXCEPTION WHEN undefined_object THEN RAISE WARNING 'Role mgl_rls missing — run the migration with a role that can create it';
END $$;
COMMIT;
