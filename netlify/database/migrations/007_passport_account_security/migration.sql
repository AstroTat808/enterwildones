ALTER TABLE wildones_passport_passwords ADD COLUMN IF NOT EXISTS suspended boolean NOT NULL DEFAULT false;
ALTER TABLE wildones_passport_magic_links ADD COLUMN IF NOT EXISTS credential_version bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS wildones_passport_security_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id text NOT NULL, action text NOT NULL, outcome text NOT NULL,
 actor text NOT NULL, reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wildones_passport_security_history_user ON wildones_passport_security_history(user_id,created_at DESC);
