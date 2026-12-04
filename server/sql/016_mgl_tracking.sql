-- 016 · Shipment Tracking: milestones for every confirmed booking, from booking confirmation until the empty container
-- is back at the line's yard. Updates come from MGL's own records (booking ETD, dock receipt gate-in), from staff, and
-- from carrier track & trace APIs (DCSA). Rows follow the job, so everyone sees exactly the shipments of the jobs they see.
BEGIN;
CREATE TABLE IF NOT EXISTS mgl.track_shipment (
  mgl_ref        text PRIMARY KEY REFERENCES mgl.job(mgl_ref) ON UPDATE CASCADE ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'stopped')),
  origin         text NOT NULL DEFAULT 'booking' CHECK (origin IN ('booking', 'manual')),
  carrier_id     text,                    -- typed here (else the carrier confirmed in Booking)
  carrier_name   text,
  booking_no     text,                    -- typed here (else the carrier booking no. from Booking)
  mbl_no         text,                    -- typed here (else the MBL from Documentation)
  pol_code       text,                    -- UN/LOCODE of the load / discharge port, found from the booking's port names
  pod_code       text,
  ports_from     text,                    -- the booking text the two codes were found from (found again when it changes)
  email_on       boolean NOT NULL DEFAULT true,
  email_to       text[] NOT NULL DEFAULT '{}',
  email_events   text[] NOT NULL DEFAULT '{DEPARTED,ARRIVED,ETA,ROLLED}',
  email_set      boolean NOT NULL DEFAULT false,   -- false: recipients and updates come from the customer's defaults / CRM
  handled        jsonb NOT NULL DEFAULT '{}'::jsonb,  -- "needs attention" items someone marked as handled {key: {by, at}}
  last_check_at  timestamptz,
  last_check_ok  boolean,
  last_check_msg text,
  next_check_at  timestamptz,
  completed_at   timestamptz,
  note           text,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS track_shipment_due_idx ON mgl.track_shipment (status, next_check_at);

-- containers typed by staff or reported by the carrier (those on dock receipts and B/Ls are read from there)
CREATE TABLE IF NOT EXISTS mgl.track_container (
  mgl_ref      text NOT NULL REFERENCES mgl.track_shipment(mgl_ref) ON UPDATE CASCADE ON DELETE CASCADE,
  container_no text NOT NULL,
  size_type    text,
  seal_no      text,
  source       text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'carrier')),
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (mgl_ref, container_no)
);

CREATE TABLE IF NOT EXISTS mgl.track_event (
  id           bigserial PRIMARY KEY,
  mgl_ref      text NOT NULL REFERENCES mgl.track_shipment(mgl_ref) ON UPDATE CASCADE ON DELETE CASCADE,
  container_no text,                      -- NULL: the whole shipment (vessel departure / arrival, RoRo, "all containers")
  milestone    text NOT NULL CHECK (milestone IN ('EMPTY_OUT', 'WAREHOUSE', 'GATE_IN', 'LOADED', 'DEPARTED', 'TRANSSHIP', 'ARRIVED', 'DISCHARGED',
                                                  'PICKED_UP', 'DELIVERED', 'EMPTY_RETURNED', 'ROLLED', 'OTHER')),
  classifier   text NOT NULL DEFAULT 'ACT' CHECK (classifier IN ('ACT', 'EST', 'PLN')),   -- actual / estimated / planned
  local_at     timestamp NOT NULL,        -- wall-clock time at the place
  utc_at       timestamptz,               -- exact moment when the source gives it (carrier events)
  location     text,                      -- UN/LOCODE
  place        text,                      -- terminal / depot / port name
  vessel       text,
  voyage       text,
  code         text,                      -- the carrier's own code (DCSA GTIN, LOAD, DEPA …)
  label        text,                      -- wording for OTHER events and notes such as "Moved from X to Y"
  source       text NOT NULL CHECK (source IN ('carrier', 'manual', 'booking', 'dock_receipt')),
  ext_id       text,                      -- the source's id, so an update is stored once
  note         text,
  reported_at  timestamptz NOT NULL DEFAULT now(),   -- when the source reported it (newest estimate wins)
  created_by   text
);
CREATE UNIQUE INDEX IF NOT EXISTS track_event_ext_uq ON mgl.track_event (mgl_ref, ext_id) WHERE ext_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS track_event_ref_idx ON mgl.track_event (mgl_ref, milestone);

-- customer emails: one row per update per shipment (the key stops a second email for the same update)
CREATE TABLE IF NOT EXISTS mgl.track_email (
  id          bigserial PRIMARY KEY,
  mgl_ref     text NOT NULL REFERENCES mgl.track_shipment(mgl_ref) ON UPDATE CASCADE ON DELETE CASCADE,
  key         text NOT NULL,              -- m:DEPARTED · eta:2026-12-29 · roll:123
  kind        text NOT NULL,              -- milestone code, ETA or ROLLED
  subject     text,
  to_list     text[] NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'not_sent', 'cancelled')),
  info        text,
  send_after  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mgl_ref, key)
);
CREATE INDEX IF NOT EXISTS track_email_due_idx ON mgl.track_email (status, send_after);

-- each customer's default tracking emails (set once, copied to every new shipment) — shared like the CRM
CREATE TABLE IF NOT EXISTS mgl.track_customer (
  client_id    bigint PRIMARY KEY REFERENCES mgl.client(id) ON DELETE CASCADE,
  email_on     boolean NOT NULL DEFAULT true,
  email_to     text[] NOT NULL DEFAULT '{}',
  email_events text[] NOT NULL DEFAULT '{DEPARTED,ARRIVED,ETA,ROLLED}',
  updated_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- row-level security: tracking rows follow the job (same rule as booking messages)
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['track_shipment', 'track_container', 'track_event', 'track_email'] LOOP
    EXECUTE format('ALTER TABLE mgl.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS hierarchy ON mgl.%I', t);
    EXECUTE format('CREATE POLICY hierarchy ON mgl.%I USING (EXISTS (SELECT 1 FROM mgl.job p WHERE p.mgl_ref = %I.mgl_ref)) WITH CHECK (EXISTS (SELECT 1 FROM mgl.job p WHERE p.mgl_ref = %I.mgl_ref))', t, t, t);
  END LOOP;
END $$;
DO $$ BEGIN
  GRANT SELECT, INSERT, UPDATE, DELETE ON mgl.track_shipment, mgl.track_container, mgl.track_event, mgl.track_email, mgl.track_customer TO mgl_rls;
  GRANT USAGE, SELECT, UPDATE ON SEQUENCE mgl.track_event_id_seq, mgl.track_email_id_seq TO mgl_rls;
EXCEPTION WHEN undefined_object THEN RAISE WARNING 'Role mgl_rls missing — run the migration with a role that can create it';
END $$;
COMMIT;
