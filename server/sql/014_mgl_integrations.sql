-- 014 · API & Integrations module: one place for email, QuickBooks, AI, INTTRA and carrier API settings.
-- Keys are stored encrypted (AES-256-GCM, key from MGL_SECRET_KEY in the server .env); values not saved here
-- fall back to the .env. Only the server's own (system) connection can read these tables.
BEGIN;
-- Management users who may open API & Integrations (granted by another API administrator; the first one by any Management user)
ALTER TABLE mgl.app_user ADD COLUMN IF NOT EXISTS api_admin boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS mgl.integration_config (
  key        text PRIMARY KEY CHECK (key ~ '^[a-z0-9_.]{2,80}$'),
  value      text,
  secret     boolean NOT NULL DEFAULT false,      -- value is encrypted
  hint       text,                                -- last 4 characters of a key, to recognise it
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- last test / real-use result per connection (email, quickbooks, ai, inttra, carrier.<id>)
CREATE TABLE IF NOT EXISTS mgl.integration_status (
  section text PRIMARY KEY,
  ok      boolean NOT NULL,
  message text,
  at      timestamptz NOT NULL DEFAULT now()
);

-- the QuickBooks item mapping used to live in the Quotation company settings: carry it over once
INSERT INTO mgl.integration_config (key, value, updated_by)
SELECT 'qbo.item_map', (value->'qb'->'map')::text, 'moved from Quotation settings'
FROM mgl.app_setting WHERE key = 'quotation_ui' AND jsonb_typeof(value->'qb'->'map') = 'object' AND value->'qb'->'map' <> '{}'::jsonb
ON CONFLICT (key) DO NOTHING;
INSERT INTO mgl.integration_config (key, value, updated_by)
SELECT 'qbo.default_item', value->'qb'->>'defItem', 'moved from Quotation settings'
FROM mgl.app_setting WHERE key = 'quotation_ui' AND coalesce(value->'qb'->>'defItem', '') <> ''
ON CONFLICT (key) DO NOTHING;

REVOKE ALL ON mgl.integration_config, mgl.integration_status FROM mgl_rls;
COMMIT;
