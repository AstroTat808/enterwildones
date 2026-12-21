-- Additive migration; execute in a reviewed transaction on an isolated
-- rehearsal database first. Never run automatically from a GET or deploy.
BEGIN;
-- Candidate 008 stays outside deploy discovery. Any live application requires
-- separate authorization and review of existing schema and access grants.

CREATE TABLE IF NOT EXISTS wildones_finance_bills (
  bill_id UUID PRIMARY KEY,
  cycle_id TEXT NOT NULL CHECK(cycle_id='wild-ones-cycle-2026-2027'),
  scope TEXT NOT NULL CHECK(scope IN ('aureva-2026','halora-2027','sunveil-2027','nocturne-2027','shared')),
  vendor TEXT NOT NULL CHECK(length(trim(vendor)) BETWEEN 1 AND 160),
  invoice_ref TEXT NOT NULL CHECK(length(trim(invoice_ref)) BETWEEN 1 AND 100),
  category TEXT NOT NULL CHECK(category IN ('talent','production','venue','staffing','security','marketing','insurance_permits','drink_fulfillment','merchandise','transport','processor_fees','other')),
  bill_date DATE NOT NULL,
  due_date DATE,
  description TEXT NOT NULL CHECK(length(description) BETWEEN 1 AND 1000),
  amount_cents BIGINT NOT NULL CHECK(amount_cents BETWEEN 1 AND 100000000),
  currency TEXT NOT NULL DEFAULT 'usd' CHECK(currency='usd'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK(due_date IS NULL OR due_date >= bill_date)
);
-- One vendor invoice belongs to exactly one realm or the shared cycle.
-- Voids retain their original reference. Corrected records need a distinct
-- reference (e.g. INV-123-R1), never an overwrite of the original.
CREATE UNIQUE INDEX IF NOT EXISTS wildones_finance_vendor_invoice_unique
 ON wildones_finance_bills(cycle_id,lower(trim(vendor)),lower(trim(invoice_ref)));
CREATE INDEX IF NOT EXISTS wildones_finance_bills_scope ON wildones_finance_bills(cycle_id,scope,bill_date,bill_id);
CREATE TABLE IF NOT EXISTS wildones_finance_entries (
  entry_id UUID PRIMARY KEY,
  bill_id UUID NOT NULL REFERENCES wildones_finance_bills(bill_id),
  kind TEXT NOT NULL CHECK(kind IN ('payment','reversal','void')),
  amount_cents BIGINT NOT NULL CHECK(amount_cents BETWEEN 0 AND 100000000),
  effective_date DATE NOT NULL,
  method TEXT,
  reference TEXT,
  reason TEXT,
  reverses_id UUID,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(bill_id,entry_id),
  FOREIGN KEY(bill_id,reverses_id) REFERENCES wildones_finance_entries(bill_id,entry_id),
  CHECK(
    (kind='payment' AND amount_cents>0 AND method IS NOT NULL AND reference IS NOT NULL AND method IN ('cash','check','ach','card','wire','other') AND length(trim(reference)) BETWEEN 1 AND 120 AND reverses_id IS NULL AND reason IS NULL)
    OR (kind='reversal' AND amount_cents>0 AND reverses_id IS NOT NULL AND reason IS NOT NULL AND length(trim(reason)) BETWEEN 1 AND 500 AND method IS NULL AND reference IS NULL)
    OR (kind='void' AND amount_cents=0 AND reverses_id IS NULL AND reason IS NOT NULL AND length(trim(reason)) BETWEEN 1 AND 500 AND method IS NULL AND reference IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS wildones_finance_one_reversal ON wildones_finance_entries(reverses_id) WHERE kind='reversal';
CREATE UNIQUE INDEX IF NOT EXISTS wildones_finance_one_void ON wildones_finance_entries(bill_id) WHERE kind='void';
CREATE UNIQUE INDEX IF NOT EXISTS wildones_finance_payment_ref ON wildones_finance_entries(bill_id,method,lower(trim(reference))) WHERE kind='payment';
CREATE INDEX IF NOT EXISTS wildones_finance_entries_bill ON wildones_finance_entries(bill_id,recorded_at);
CREATE TABLE IF NOT EXISTS wildones_finance_documents (
  document_id UUID PRIMARY KEY,
  bill_id UUID NOT NULL REFERENCES wildones_finance_bills(bill_id),
  kind TEXT NOT NULL CHECK(kind IN ('invoice','receipt','payment_proof','other')),
  filename TEXT NOT NULL CHECK(length(filename) BETWEEN 1 AND 120),
  media_type TEXT NOT NULL CHECK(media_type IN ('application/pdf','image/jpeg','image/png')),
  sha256 TEXT NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  contents BYTEA NOT NULL CHECK(octet_length(contents) BETWEEN 1 AND 1048576),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(bill_id,sha256)
);
CREATE TABLE IF NOT EXISTS wildones_finance_requests (
  request_id UUID PRIMARY KEY,
  action TEXT NOT NULL CHECK(action IN ('create_bill','record_payment','reverse_payment','void_bill','attach_document')),
  payload_sha256 TEXT NOT NULL CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
  result JSONB NOT NULL,
  actor TEXT NOT NULL DEFAULT 'master_admin' CHECK(actor='master_admin'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Payment validation is also enforced inside PostgreSQL, even if an
-- application path forgets a check. Lock the bill row before calculating
-- its outstanding balance, serializing concurrent payment/reversal/voids.
CREATE OR REPLACE FUNCTION wildones_finance_validate_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bill wildones_finance_bills%ROWTYPE; paid BIGINT; original wildones_finance_entries%ROWTYPE;
BEGIN
 SELECT * INTO bill FROM wildones_finance_bills WHERE bill_id=NEW.bill_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown bill' USING ERRCODE='23514'; END IF;
 IF NEW.effective_date<bill.bill_date THEN RAISE EXCEPTION 'entry predates bill' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM wildones_finance_entries WHERE bill_id=NEW.bill_id AND kind='void') THEN RAISE EXCEPTION 'bill void' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_cents WHEN 'reversal' THEN -amount_cents ELSE 0 END),0)
 INTO paid FROM wildones_finance_entries WHERE bill_id=NEW.bill_id;
 IF NEW.kind='payment' AND (NEW.amount_cents<=0 OR paid+NEW.amount_cents>bill.amount_cents) THEN
   RAISE EXCEPTION 'payment exceeds balance' USING ERRCODE='23514';
 ELSIF NEW.kind='reversal' THEN
   SELECT * INTO original FROM wildones_finance_entries WHERE bill_id=NEW.bill_id AND entry_id=NEW.reverses_id AND kind='payment';
   IF NOT FOUND OR NEW.amount_cents<>original.amount_cents OR NEW.amount_cents>paid OR NEW.effective_date<original.effective_date THEN
     RAISE EXCEPTION 'invalid payment reversal' USING ERRCODE='23514';
   END IF;
 ELSIF NEW.kind='void' AND paid<>0 THEN
   RAISE EXCEPTION 'reverse payments before void' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS wildones_finance_entry_guard ON wildones_finance_entries;
CREATE TRIGGER wildones_finance_entry_guard BEFORE INSERT ON wildones_finance_entries FOR EACH ROW EXECUTE FUNCTION wildones_finance_validate_entry();
CREATE OR REPLACE FUNCTION wildones_finance_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'append-only accounting record' USING ERRCODE='55000'; END $$;
DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['wildones_finance_bills','wildones_finance_entries','wildones_finance_documents','wildones_finance_requests'] LOOP
   EXECUTE format('DROP TRIGGER IF EXISTS wildones_finance_no_mutation ON %I',t);
   EXECUTE format('CREATE TRIGGER wildones_finance_no_mutation BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION wildones_finance_immutable()',t);
 END LOOP;
END $$;
CREATE OR REPLACE VIEW wildones_finance_balances AS
WITH entries AS (
 SELECT bill_id,COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_cents WHEN 'reversal' THEN -amount_cents ELSE 0 END),0)::bigint AS paid_cents,
 BOOL_OR(kind='void') AS voided FROM wildones_finance_entries GROUP BY bill_id
)
SELECT b.*,COALESCE(e.paid_cents,0) AS paid_cents,COALESCE(e.voided,false) AS voided,
 CASE WHEN COALESCE(e.voided,false) THEN 0 ELSE b.amount_cents-COALESCE(e.paid_cents,0) END AS outstanding_cents,
 CASE WHEN COALESCE(e.voided,false) THEN 'void' WHEN e.paid_cents=b.amount_cents THEN 'paid' WHEN b.due_date<(NOW() AT TIME ZONE 'Pacific/Honolulu')::date THEN 'overdue' WHEN COALESCE(e.paid_cents,0)>0 THEN 'partial' ELSE 'unpaid' END AS status
FROM wildones_finance_bills b LEFT JOIN entries e USING(bill_id);
COMMIT;
