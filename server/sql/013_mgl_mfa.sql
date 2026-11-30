-- 013 · Two-step sign-in (TOTP authenticator app, RFC 6238) with one-time recovery codes.
-- Columns are readable only by the server's own (system) connection: 009 grants the request role (mgl_rls)
-- a fixed list of app_user columns, so these new ones stay hidden from user requests.
BEGIN;
ALTER TABLE mgl.app_user ADD COLUMN IF NOT EXISTS mfa_secret     text;        -- base32 secret while two-step sign-in is on
ALTER TABLE mgl.app_user ADD COLUMN IF NOT EXISTS mfa_pending    text;        -- secret being set up, not confirmed yet
ALTER TABLE mgl.app_user ADD COLUMN IF NOT EXISTS mfa_recovery   text[];      -- SHA-256 of each unused recovery code
ALTER TABLE mgl.app_user ADD COLUMN IF NOT EXISTS mfa_last_step  bigint;      -- last accepted 30-second step (a code works once)
ALTER TABLE mgl.app_user ADD COLUMN IF NOT EXISTS mfa_enabled_at timestamptz;
-- password accepted, code still to come: short-lived ticket (only its SHA-256 is stored)
CREATE TABLE IF NOT EXISTS mgl.mfa_challenge (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES mgl.app_user(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  attempts   int NOT NULL DEFAULT 0
);
REVOKE ALL ON mgl.mfa_challenge FROM mgl_rls;
COMMIT;
