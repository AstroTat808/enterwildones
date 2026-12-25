-- Additive, separately commissioned migration. Never run from build, preview,
-- Wallet requests or a release watch; use the existing database's approved
-- migration process after the sales-preserving production handoff.
BEGIN;
CREATE TABLE IF NOT EXISTS wildones_founding_collectible_numbers (
  source_hash text PRIMARY KEY CHECK (source_hash ~ '^[a-f0-9]{64}$'),
  collectible_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE NOT NULL
    CHECK (collectible_number > 0),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Prevent accidental edits, recycling, deletion or truncation by the app.
CREATE OR REPLACE FUNCTION wildones_founding_numbers_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Founding collectible registry is append-only';
END;
$$;
DROP TRIGGER IF EXISTS founding_numbers_no_update_delete ON wildones_founding_collectible_numbers;
CREATE TRIGGER founding_numbers_no_update_delete BEFORE UPDATE OR DELETE
ON wildones_founding_collectible_numbers FOR EACH ROW
EXECUTE FUNCTION wildones_founding_numbers_immutable();
DROP TRIGGER IF EXISTS founding_numbers_no_truncate ON wildones_founding_collectible_numbers;
CREATE TRIGGER founding_numbers_no_truncate BEFORE TRUNCATE
ON wildones_founding_collectible_numbers FOR EACH STATEMENT
EXECUTE FUNCTION wildones_founding_numbers_immutable();
COMMIT;
