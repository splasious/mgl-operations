-- 009 · Security hardening: rate limits, least privilege for the request role (mgl_rls)
BEGIN;
CREATE TABLE IF NOT EXISTS mgl.rate_limit (
  key    text NOT NULL,
  bucket bigint NOT NULL,
  n      int NOT NULL DEFAULT 0,
  PRIMARY KEY (key, bucket)
);
-- sign-in tables are only touched by the server's own (system) connection, never by a user request
REVOKE ALL ON mgl.app_session, mgl.password_reset, mgl.login_log, mgl.rate_limit FROM mgl_rls;
-- users: requests may read profile columns but never password hashes, and may not change accounts directly
REVOKE ALL ON mgl.app_user FROM mgl_rls;
GRANT SELECT (id, email, name, role, team_id, title, active, must_change, last_login, created_at, updated_at) ON mgl.app_user TO mgl_rls;
REVOKE INSERT, UPDATE, DELETE ON mgl.team FROM mgl_rls;
-- QuickBooks / company secrets in app_setting: requests may read only non-secret keys through the API (enforced in code); block direct token reads
DROP POLICY IF EXISTS app_setting_safe ON mgl.app_setting;
ALTER TABLE mgl.app_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_setting_safe ON mgl.app_setting USING (key NOT IN ('qbo_refresh_token')) WITH CHECK (key NOT IN ('qbo_refresh_token'));
COMMIT;
