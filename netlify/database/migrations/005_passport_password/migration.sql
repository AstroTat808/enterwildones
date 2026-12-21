-- Apply only to the authorized production database after release review.
CREATE TABLE IF NOT EXISTS wildones_passport_passwords (
  user_id text PRIMARY KEY, password_hash text NOT NULL,
  version bigint NOT NULL DEFAULT 1 CHECK(version>0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wildones_passport_password_grants (
  token_id text PRIMARY KEY, user_id text NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wildones_password_rate (
  rate_key text PRIMARY KEY, bucket bigint NOT NULL,
  attempts integer NOT NULL CHECK(attempts>=1)
);
