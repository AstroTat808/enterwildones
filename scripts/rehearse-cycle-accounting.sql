\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'accounting_qa' OR current_user<>'accounting_qa' THEN RAISE EXCEPTION 'disposable fixture database required'; END IF;
END $$;
INSERT INTO wildones_finance_bills(bill_id,cycle_id,scope,vendor,invoice_ref,category,bill_date,due_date,description,amount_cents)
VALUES('00000000-0000-4000-8000-000000000001','wild-ones-cycle-2026-2027','aureva-2026','QA Vendor','INV-1','production','2027-01-01','2027-01-20','synthetic only',10000);
INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,method,reference)
VALUES('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','payment',4000,'2027-01-02','ach','P-1');
DO $$ BEGIN
 IF (SELECT outstanding_cents FROM wildones_finance_balances WHERE bill_id='00000000-0000-4000-8000-000000000001')<>6000 THEN RAISE EXCEPTION 'wrong outstanding'; END IF;
 BEGIN
  INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,method,reference) VALUES('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','payment',6001,'2027-01-02','ach','P-2');
  RAISE EXCEPTION 'overpayment accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,reason) VALUES('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','void',0,'2027-01-02','QA');
  RAISE EXCEPTION 'paid bill void accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO wildones_finance_bills(bill_id,cycle_id,scope,vendor,invoice_ref,category,bill_date,description,amount_cents) VALUES('00000000-0000-4000-8000-000000000005','wild-ones-cycle-2026-2027','shared','qa vendor','inv-1','production','2027-01-01','duplicate',10000);
  RAISE EXCEPTION 'duplicate vendor bill accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE wildones_finance_bills SET amount_cents=1;
  RAISE EXCEPTION 'update accepted';
 EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
 BEGIN
  DELETE FROM wildones_finance_entries;
  RAISE EXCEPTION 'delete accepted';
 EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
 BEGIN
  TRUNCATE wildones_finance_documents;
  RAISE EXCEPTION 'truncate accepted';
 EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
END $$;
INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,reverses_id,reason)
VALUES('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000001','reversal',4000,'2027-01-03','00000000-0000-4000-8000-000000000002','QA correction');
DO $$ BEGIN
 IF (SELECT paid_cents FROM wildones_finance_balances WHERE bill_id='00000000-0000-4000-8000-000000000001')<>0 THEN RAISE EXCEPTION 'wrong reversal balance'; END IF;
 BEGIN
  INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,reverses_id,reason) VALUES('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000001','reversal',4000,'2027-01-03','00000000-0000-4000-8000-000000000002','duplicate reversal');
  RAISE EXCEPTION 'duplicate reversal accepted';
 EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
END $$;
INSERT INTO wildones_finance_documents(document_id,bill_id,kind,filename,media_type,sha256,contents)
VALUES('00000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000001','invoice','qa.pdf','application/pdf',repeat('a',64),convert_to('%PDF-1.4','UTF8'));
INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,reason)
VALUES('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000001','void',0,'2027-01-04','QA void');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM wildones_finance_balances WHERE bill_id='00000000-0000-4000-8000-000000000001' AND status='void' AND outstanding_cents=0 AND paid_cents=0) THEN RAISE EXCEPTION 'void balance wrong'; END IF;
 IF (SELECT COUNT(*) FROM wildones_finance_entries WHERE bill_id='00000000-0000-4000-8000-000000000001')<>3 THEN RAISE EXCEPTION 'history lost'; END IF;
 BEGIN
  INSERT INTO wildones_finance_entries(entry_id,bill_id,kind,amount_cents,effective_date,method,reference) VALUES('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','payment',100,'2027-01-05','cash','after void');
  RAISE EXCEPTION 'post-void payment accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO wildones_finance_requests(request_id,action,payload_sha256,result)
VALUES('00000000-0000-4000-8000-000000000001','create_bill',repeat('b',64),'{}');
DO $$ BEGIN
 BEGIN
  INSERT INTO wildones_finance_requests(request_id,action,payload_sha256,result)
  VALUES('00000000-0000-4000-8000-000000000001','create_bill',repeat('c',64),'{}');
  RAISE EXCEPTION 'duplicate request accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE wildones_finance_requests SET result='{}';
  RAISE EXCEPTION 'request modified';
 EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
END $$;
ROLLBACK;
\echo 'PASS: relational invoice uniqueness, balances, overpayment guard, reversal, void, document preservation, immutable records.'
