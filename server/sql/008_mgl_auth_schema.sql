-- 008 · Users, teams, sessions and hierarchy security (Employee → Team Director → Management)
-- Access is enforced INSIDE PostgreSQL with row-level security: the API runs every user request
-- as role mgl_rls with mgl.uid / mgl.role / mgl.team set, so a missed filter in code cannot leak data.
-- Runs after 001–007 on every migrate (views are re-created by earlier files, so grants are re-applied here).
BEGIN;

-- ---------- people ----------
CREATE TABLE IF NOT EXISTS mgl.team (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  office      text,
  director_id int,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mgl.app_user (
  id            serial PRIMARY KEY,
  email         text NOT NULL,
  name          text NOT NULL,
  role          text NOT NULL DEFAULT 'employee' CHECK (role IN ('employee','director','management')),
  team_id       int REFERENCES mgl.team(id),
  title         text,
  pass_hash     text,
  must_change   boolean NOT NULL DEFAULT true,
  active        boolean NOT NULL DEFAULT true,
  failed_logins int NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  last_login    timestamptz,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_needed CHECK (role = 'management' OR team_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS app_user_email_uq ON mgl.app_user (lower(email));
DO $$ BEGIN
  ALTER TABLE mgl.team ADD CONSTRAINT team_director_fk FOREIGN KEY (director_id) REFERENCES mgl.app_user(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS mgl.app_session (
  token_hash  text PRIMARY KEY,
  user_id     int NOT NULL REFERENCES mgl.app_user(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  ip          text,
  user_agent  text
);
CREATE INDEX IF NOT EXISTS app_session_user_idx ON mgl.app_session (user_id);
CREATE TABLE IF NOT EXISTS mgl.password_reset (
  token_hash  text PRIMARY KEY,
  user_id     int NOT NULL REFERENCES mgl.app_user(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE TABLE IF NOT EXISTS mgl.login_log (
  id      bigserial PRIMARY KEY,
  email   text,
  user_id int,
  ok      boolean NOT NULL,
  reason  text,
  ip      text,
  at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- request context ----------
CREATE OR REPLACE FUNCTION mgl.cur_uid()  RETURNS int  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('mgl.uid', true), '')::int $$;
CREATE OR REPLACE FUNCTION mgl.cur_team() RETURNS int  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('mgl.team', true), '')::int $$;
CREATE OR REPLACE FUNCTION mgl.cur_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('mgl.role', true), ''), 'none') $$;
-- the hierarchy rule, in one place
CREATE OR REPLACE FUNCTION mgl.can_see(p_owner int, p_team int) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE mgl.cur_role()
    WHEN 'management' THEN true
    WHEN 'director'   THEN p_owner = mgl.cur_uid() OR (p_team IS NOT NULL AND p_team = mgl.cur_team())
    WHEN 'employee'   THEN p_owner = mgl.cur_uid()
    ELSE false END $$;

-- ---------- ownership on every job-level record ----------
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['job','quotation','booking','dock_receipt','bl_file','invoice'] LOOP
    EXECUTE format('ALTER TABLE mgl.%I ADD COLUMN IF NOT EXISTS owner_id int REFERENCES mgl.app_user(id)', t);
    EXECUTE format('ALTER TABLE mgl.%I ADD COLUMN IF NOT EXISTS team_id int REFERENCES mgl.team(id)', t);
    EXECUTE format('ALTER TABLE mgl.%I ALTER COLUMN owner_id SET DEFAULT mgl.cur_uid()', t);
    EXECUTE format('ALTER TABLE mgl.%I ALTER COLUMN team_id SET DEFAULT mgl.cur_team()', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON mgl.%I (owner_id, team_id)', t || '_owner_idx', t);
  END LOOP;
END $$;

-- records attached to an MGL Ref belong to the job's owner and team (the whole shipment stays together)
CREATE OR REPLACE FUNCTION mgl.inherit_job_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o int; tm int;
BEGIN
  IF NEW.mgl_ref IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.mgl_ref IS DISTINCT FROM OLD.mgl_ref) THEN
    SELECT owner_id, team_id INTO o, tm FROM mgl.job WHERE mgl_ref = NEW.mgl_ref;
    IF o IS NOT NULL THEN NEW.owner_id := o; NEW.team_id := tm; END IF;
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['quotation','booking','dock_receipt','bl_file','invoice'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS inherit_owner ON mgl.%I', t);
    EXECUTE format('CREATE TRIGGER inherit_owner BEFORE INSERT OR UPDATE OF mgl_ref ON mgl.%I FOR EACH ROW EXECUTE FUNCTION mgl.inherit_job_owner()', t);
  END LOOP;
END $$;

-- ---------- row-level security ----------
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['job','quotation','booking','dock_receipt','bl_file','invoice'] LOOP
    EXECUTE format('ALTER TABLE mgl.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS hierarchy ON mgl.%I', t);
    EXECUTE format('CREATE POLICY hierarchy ON mgl.%I USING (mgl.can_see(owner_id, team_id)) WITH CHECK (mgl.can_see(owner_id, team_id))', t);
  END LOOP;
END $$;
-- child rows follow their parent
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('quotation_equipment', 'EXISTS (SELECT 1 FROM mgl.quotation p WHERE p.id = quotation_id)'),
      ('quotation_charge',    'EXISTS (SELECT 1 FROM mgl.quotation p WHERE p.id = quotation_id)'),
      ('quotation_term',      'EXISTS (SELECT 1 FROM mgl.quotation p WHERE p.id = quotation_id)'),
      ('booking_request',     'EXISTS (SELECT 1 FROM mgl.booking p WHERE p.id = booking_id)'),
      ('booking_message',     'EXISTS (SELECT 1 FROM mgl.job p WHERE p.mgl_ref = booking_message.mgl_ref)'),
      ('dock_receipt_item',   'EXISTS (SELECT 1 FROM mgl.dock_receipt p WHERE p.id = dr_id)'),
      ('dock_receipt_event',  'EXISTS (SELECT 1 FROM mgl.dock_receipt p WHERE p.id = dr_id)'),
      ('bl_container',        'EXISTS (SELECT 1 FROM mgl.bl_file p WHERE p.id = bl_id)'),
      ('bl_event',            'EXISTS (SELECT 1 FROM mgl.bl_file p WHERE p.id = bl_id)'),
      ('invoice_line',        'EXISTS (SELECT 1 FROM mgl.invoice p WHERE p.id = invoice_id)'),
      ('invoice_payment',     'EXISTS (SELECT 1 FROM mgl.invoice p WHERE p.id = invoice_id)'),
      ('invoice_event',       'EXISTS (SELECT 1 FROM mgl.invoice p WHERE p.id = invoice_id)')) v(t, expr)
  LOOP
    EXECUTE format('ALTER TABLE mgl.%I ENABLE ROW LEVEL SECURITY', r.t);
    EXECUTE format('DROP POLICY IF EXISTS hierarchy ON mgl.%I', r.t);
    EXECUTE format('CREATE POLICY hierarchy ON mgl.%I USING (%s) WITH CHECK (%s)', r.t, r.expr, r.expr);
  END LOOP;
END $$;
-- audit log: everyone writes, only Management reads the full trail (others see their own entries)
ALTER TABLE mgl.audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_read ON mgl.audit_log;
DROP POLICY IF EXISTS audit_write ON mgl.audit_log;
CREATE POLICY audit_read  ON mgl.audit_log FOR SELECT USING (mgl.cur_role() = 'management' OR actor = current_setting('mgl.email', true));
CREATE POLICY audit_write ON mgl.audit_log FOR INSERT WITH CHECK (true);

-- ---------- application role used for every signed-in request ----------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mgl_rls') THEN CREATE ROLE mgl_rls NOLOGIN; END IF;
  EXECUTE format('GRANT mgl_rls TO %I', current_user);
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'Could not create/grant role mgl_rls — ask the DBA to run: CREATE ROLE mgl_rls NOLOGIN; GRANT mgl_rls TO <api user>;';
END $$;
GRANT USAGE ON SCHEMA mgl TO mgl_rls;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA mgl TO mgl_rls;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA mgl TO mgl_rls;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA mgl TO mgl_rls;
REVOKE INSERT, UPDATE, DELETE ON mgl.app_session, mgl.password_reset, mgl.login_log FROM mgl_rls;
ALTER DEFAULT PRIVILEGES IN SCHEMA mgl GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mgl_rls;
ALTER DEFAULT PRIVILEGES IN SCHEMA mgl GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO mgl_rls;

-- views must apply the caller's row-level security, not the view owner's
DO $$ DECLARE v text; BEGIN
  FOR v IN SELECT viewname FROM pg_views WHERE schemaname = 'mgl' LOOP
    EXECUTE format('ALTER VIEW mgl.%I SET (security_invoker = true)', v);
  END LOOP;
END $$;

-- who owns what (for dashboards and the admin screen)
CREATE OR REPLACE VIEW mgl.v_job_owner WITH (security_invoker = true) AS
SELECT j.mgl_ref, j.owner_id, u.name AS owner_name, u.email AS owner_email, j.team_id, t.name AS team_name
FROM mgl.job j LEFT JOIN mgl.app_user u ON u.id = j.owner_id LEFT JOIN mgl.team t ON t.id = j.team_id;
GRANT SELECT ON mgl.v_job_owner TO mgl_rls;

COMMIT;
