"""Synthetic browser verification of admin accounting. No production writes."""
from datetime import datetime, timezone
import argparse
import json
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
import visual_regression as visual
from seed_passport_visual_baseline import reference_server

def main():
    cli=argparse.ArgumentParser()
    cli.add_argument("--browser",choices=("chromium","webkit"),required=True)
    args=cli.parse_args()
    out=visual.OUT/("cycle-accounting-"+args.browser);out.mkdir(parents=True,exist_ok=True)
    with reference_server(visual,visual.SITE) as base,sync_playwright() as p:
        browser=getattr(p,args.browser).launch()
        for width,height in [(320,720),(390,844),(768,1024),(1440,1000)]:
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<900,has_touch=width<900,reduced_motion="reduce")
            page=context.new_page();errors=[];page.on("pageerror",lambda err:errors.append(str(err)))
            bill={"billId":"00000000-0000-4000-8000-000000000001","scope":"aureva-2026","vendor":"QA Production","invoiceRef":"QA-100","category":"production","billDate":"2027-01-01","dueDate":"2027-01-20","description":"Synthetic invoice","amountCents":10000,"paidCents":0,"outstandingCents":10000,"status":"unpaid"}
            entries=[];writes=[];state={"exists":False}
            def route(r):
                url=urlparse(r.request.url);query=parse_qs(url.query)
                if r.request.method=="POST":
                    b=r.request.post_data_json;writes.append(b)
                    if b["action"]=="create_bill":state["exists"]=True
                    elif b["action"]=="record_payment":
                        bill.update(paidCents=2500,outstandingCents=7500,status="partial")
                        entries.append(dict(entryId="00000000-0000-4000-8000-000000000002",kind="payment",amountCents=2500,effectiveDate="2027-01-02",reference="QA-PAY"))
                    elif b["action"]=="attach_document":state["document"]=True
                    r.fulfill(status=200,content_type="application/json",body=json.dumps(dict(billId=bill["billId"],recordId=b["requestId"],action=b["action"])));return
                if "billId" in query:
                    docs=[dict(documentId="00000000-0000-4000-8000-000000000003",filename="qa.pdf",kind="invoice",sizeBytes=14)] if state.get("document") else []
                    r.fulfill(status=200,content_type="application/json",body=json.dumps(dict(bill=bill,entries=entries,documents=docs)));return
                scopes=[]
                for scope in ["aureva-2026","halora-2027","sunveil-2027","nocturne-2027","shared"]:
                    active=scope=="aureva-2026" and state["exists"]
                    scopes.append(dict(scope=scope,billCount=int(active),incurredCents=10000 if active else 0,paidCents=bill["paidCents"] if active else 0,outstandingCents=bill["outstandingCents"] if active else 0,overdueCount=0,feeCents=0))
                totals={k:sum(s[k] for s in scopes) for k in scopes[0] if k!="scope"}
                r.fulfill(status=200,content_type="application/json",body=json.dumps(dict(currency="usd",generatedAt=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),cycleId="wild-ones-cycle-2026-2027",scopes=scopes,totals=totals,bills=[bill] if state["exists"] else [],page=1,hasNext=False)))
            def locked(r):
                assert r.request.method=="GET"
                r.fulfill(status=503,content_type="application/json",body=json.dumps(dict(locked=True,error="Accounting is locked. Migration 008 and access controls require separate approval and verification.")))
            page.route("**/api/admin/accounting*",locked)
            page.goto(base+"/admin/accounting",wait_until="domcontentloaded")
            expect(page.locator("#ledger-data")).to_be_hidden()
            expect(page.locator("#ledger-status")).to_contain_text("Accounting is locked")
            page.screenshot(path=str(out/f"locked-{width}.png"),full_page=True,animations="disabled",caret="hide")
            expect(page.locator("#ledger-summary")).to_be_empty()
            expect(page.locator("#bill-form")).to_be_hidden()
            page.unroute("**/api/admin/accounting*",locked)
            page.route("**/api/admin/accounting*",route)
            page.goto(base+"/admin/accounting",wait_until="domcontentloaded")
            expect(page.locator("#ledger-data")).to_be_visible()
            expect(page.locator("#ledger-scopes article")).to_have_count(5)
            for realm,name in [("nocturne-2027","NOCTURNE"),("sunveil-2027","SUNVEIL"),("halora-2027","HALORA"),("aureva-2026","AUREVA")]:
                page.goto(base+"/admin/accounting?realm="+realm,wait_until="domcontentloaded")
                expect(page.locator("#ledger-title")).to_contain_text(name)
                expect(page.locator("#ledger-scopes h3")).to_have_text(name)
                expect(page.locator("#back-financials")).to_have_attribute("href","/admin/financials?realm="+realm)
                expect(page.locator("#bill-form select[name=scope]")).to_have_value(realm)
            form=page.locator("#bill-form")
            for name,value in {"vendor":"QA Production","invoiceRef":"QA-100","billDate":"2027-01-01","dueDate":"2027-01-20","description":"Synthetic invoice","amount":"100.00"}.items():form.locator("input[name='"+name+"']").fill(value)
            form.locator("select[name='category']").select_option("production")
            form.locator("button[type='submit']").click()
            expect(page.locator("#detail-content")).to_contain_text("$100.00 outstanding")
            pay=page.locator(".ledger-detail-block").filter(has=page.get_by_role("heading",name="Record payment already made",exact=True))
            pay.locator("input[name='amount']").fill("25.00");pay.locator("input[name='effectiveDate']").fill("2027-01-02");pay.locator("input[name='reference']").fill("QA-PAY")
            pay.locator("button[type='submit']").click()
            expect(page.locator("#detail-content")).to_contain_text("$75.00 outstanding")
            expect(page.locator("#ledger-summary")).to_contain_text("$75.00")
            attach=page.locator(".ledger-detail-block").filter(has=page.get_by_role("heading",name="Attach invoice or receipt",exact=True))
            attach.locator("input[type='file']").set_input_files({"name":"qa.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.4\nQA\n"})
            attach.locator("button[type='submit']").click()
            expect(page.locator("#detail-content")).to_contain_text("qa.pdf")
            assert [w["action"] for w in writes]==["create_bill","record_payment","attach_document"]
            assert len({w["requestId"] for w in writes})==3
            assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),f"Overflow {width}"
            page.screenshot(path=str(out/f"{width}.png"),full_page=True,animations="disabled",caret="hide")
            assert not errors,errors
            context.close()
        browser.close()
    print("PASS: four responsive widths, bill entry, payment, receipt attachment and balances.")
    return 0
if __name__=="__main__":raise SystemExit(main())
