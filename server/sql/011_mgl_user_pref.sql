-- Personal preferences per user (e.g. which carriers are shown in Booking and in what order).
CREATE TABLE IF NOT EXISTS mgl.user_pref (
  user_id    int  NOT NULL REFERENCES mgl.app_user(id) ON DELETE CASCADE,
  key        text NOT NULL CHECK (key ~ '^[a-z0-9_.-]{1,40}$'),
  value      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
-- only the server (system context) reads/writes it, always for the signed-in user
REVOKE ALL ON mgl.user_pref FROM mgl_rls;
