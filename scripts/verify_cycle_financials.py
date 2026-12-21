"""Synthetic, responsive browser verification; no production financial records."""
import argparse
from datetime import datetime,timezone
import json
from playwright.sync_api import sync_playwright, expect

def fixture():
    realms=[]
    for i,(event_id,name,realm,starts,amount) in enumerate([
        ("aureva-2026","AUREVA","light","2027-01-23T19:00:00-10:00",18000),
        ("halora-2027","HALORA","balance","2027-03-20T15:00:00-10:00",9000),
        ("sunveil-2027","SUNVEIL","fire","2027-06-19T15:00:00-10:00",5500),
        ("nocturne-2027","NOCTURNE","night","2027-09-05T15:00:00-10:00",0)]):
        realms.append(dict(eventId=event_id,name=name,realm=realm,cycleOrder=i+1,startsAt=starts,status="planned",grossCents=amount,settledRefundCents=0,unknownRefunds=0,admissionRevenueCents=amount,addonRevenueCents=0,recordedNetCents=amount,vipNetCents=0,vipUpgradeNetCents=0,refundedBundleAddonsCents=0,paymentRecords=int(amount>0),recognizedPayments=int(amount>0),paidAdmissionOrders=int(amount>0),sandboxExcluded=0,pendingExcluded=0,reviewExcluded=0,settledInactive=0,duplicateRefunded=0))
    totals={k:sum(r[k] for r in realms) for k,v in realms[0].items() if isinstance(v,int) and k!="cycleOrder"}
    return dict(cycleId="wild-ones-cycle-2026-2027",currency="usd",source="enterwildones-recorded-live-usd-payments",generatedAt=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),realms=realms,totals=totals)

def main():
    import visual_regression as visual
    from seed_passport_visual_baseline import reference_server
    cli=argparse.ArgumentParser()
    cli.add_argument("--browser",choices=("chromium","webkit"),required=True)
    args=cli.parse_args()
    out=visual.OUT/("cycle-financials-"+args.browser)
    out.mkdir(parents=True,exist_ok=True)
    with reference_server(visual,visual.SITE) as base,sync_playwright() as p:
        browser=getattr(p,args.browser).launch()
        for width,height in [(320,720),(390,844),(768,1024),(1440,1000)]:
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<900,has_touch=width<900,color_scheme="dark",reduced_motion="reduce")
            page=context.new_page();errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            state={"status":200,"data":fixture()}
            page.route("**/api/admin/financials",lambda route:route.fulfill(status=state["status"],content_type="application/json",body=json.dumps(state["data"])))
            def ledger(route):
                if state.get("locked"):
                    route.fulfill(status=503,content_type="application/json",body='{"locked":true}')
                    return
                rows=[dict(scope=k,incurredCents=10000 if i==0 else 0,paidCents=2500 if i==0 else 0,outstandingCents=7500 if i==0 else 0,feeCents=0,billCount=1 if i==0 else 0,overdueCount=0) for i,k in enumerate([r["eventId"] for r in state["data"]["realms"]]+["shared"])]
                payload=dict(cycleId=state["data"]["cycleId"],generatedAt=state["data"]["generatedAt"],currency="usd",scopes=rows,totals={k:sum(r[k] for r in rows) for k in rows[0] if k!="scope"})
                route.fulfill(status=200,content_type="application/json",body=json.dumps(payload))
            page.route("**/api/admin/accounting?view=summary",ledger)
            def export_csv(route):
                assert route.request.headers["x-requested-with"]=="CycleFinancials"
                assert "realm=halora-2027" in route.request.url
                route.fulfill(status=200,content_type="text/csv",body="event_id,recordedNetCents\r\nhalora-2027,9000\r\n")
            page.route("**/api/admin/financials?export=*",export_csv)
            page.goto(base+"/admin/financials",wait_until="domcontentloaded")
            expect(page.locator("#finance-data")).to_be_visible()
            expect(page.locator("#cycle-receipts")).to_contain_text("$325.00")
            expect(page.locator(".realm-finance")).to_have_count(4)
            expect(page.locator("#cycle-profit-status")).to_contain_text("0 of 4 realm budgets")
            expect(page.locator("#cycle-profit .finance-metric")).to_have_count(0)
            expect(page.locator("#actual-ledger-metrics")).to_contain_text("$75.00")
            expect(page.locator("#actual-ledger-metrics")).to_contain_text("$225.00")
            for i,realm in enumerate(state["data"]["realms"]):
                page.select_option("#finance-realm",realm["eventId"])
                expect(page.locator(".realm-finance")).to_have_count(1)
                expect(page.locator(".realm-finance h3")).to_have_text(realm["name"])
                expect(page.locator("#realm-budgets .realm-budget:visible")).to_have_count(1)
                expect(page.locator("#shared-form")).to_be_hidden()
                expect(page.locator("#actual-ledger-realms h3")).to_have_text(realm["name"])
                expect(page.locator("#open-accounting")).to_have_attribute("href","/admin/accounting?realm="+realm["eventId"])
                if i==1:
                    expect(page.locator("#cycle-receipts")).to_contain_text("$90.00")
                    with page.expect_download() as download:
                        page.locator("#receipts-csv").click()
                    assert download.value.suggested_filename.startswith("receipts-halora-2027-")
                    assert "halora-2027,9000" in download.value.path().read_text()
            page.select_option("#finance-realm","all")
            budgets=page.locator("#realm-budgets .realm-budget")
            expect(budgets).to_have_count(4)
            expect(page.locator("#split-panel")).to_be_hidden()
            for budget in budgets.all():
                budget.locator("summary").click()
                for key,value in {"target":"200","incurred":"50","incurredFees":"5","production":"60","staff":"40","variable":"20","other":"10","futureReceipts":"250","futureFees":"10"}.items():
                    budget.locator("input[name='"+key+"']").fill(value)
                budget.locator("input[name='confirmed']").check()
                budget.locator("button[type='submit']").click()
                expect(budget.locator(".budget-status")).to_contain_text("Budget applied")
                budget.locator("summary").click()
            expect(page.locator("#realm-comparison .realm-finance").first).to_contain_text("$235.00")
            expect(page.locator("#cycle-profit-status")).to_contain_text("4 of 4 realm budgets")
            page.locator("#shared-target").fill("30")
            page.locator("#shared-incurred").fill("15")
            page.locator("#shared-remaining").fill("25")
            page.locator("#shared-confirm").check()
            page.locator("#shared-form button[type='submit']").click()
            expect(page.locator("#cycle-profit")).to_contain_text("$505.00")
            expect(page.locator("#cycle-profit")).to_contain_text("$820.00")
            expect(page.locator("#cycle-profit")).to_contain_text("$10.00")
            first=page.locator("#realm-comparison .realm-finance").first
            expect(first).to_contain_text("Budget less recorded bills")
            expect(first).to_contain_text("-$45.00")
            expect(page.locator("#realm-comparison .realm-finance").last).not_to_contain_text("Budget less recorded bills")
            page.locator("#split-panel summary").click()
            shares=page.locator("#split-inputs input")
            for i,value in enumerate(["10.01","0","19.99","9.99"]):
                shares.nth(i).fill(value)
            expect(page.locator("#split-status")).to_contain_text("$0.01 left")
            expect(first).not_to_contain_text("Projected profit after shared costs")
            shares.last.fill("10.01")
            expect(page.locator("#split-status")).to_contain_text("$0.01 over")
            shares.last.fill("10")
            expect(page.locator("#split-status")).to_contain_text("$40.00 assigned")
            expect(first).to_contain_text("$224.99")
            expect(page.locator("#cycle-profit")).to_contain_text("$505.00")
            page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
            page.wait_for_timeout(400)
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),f"Horizontal overflow at {width}"
            page.screenshot(path=str(out/f"{width}.png"),full_page=True,animations="disabled",caret="hide")
            page.locator("#finance-refresh").click()
            expect(page.locator("#cycle-profit")).to_contain_text("$505.00")
            expect(first).to_contain_text("$224.99")
            page.select_option("#finance-realm","aureva-2026")
            expect(first).to_contain_text("$224.99")
            expect(page.locator("#split-panel")).to_be_hidden()
            page.select_option("#finance-realm","all")
            state["locked"]=True
            page.locator("#finance-refresh").click()
            expect(page.locator("#actual-ledger-status")).to_contain_text("Accounting is locked")
            expect(first).not_to_contain_text("Budget less recorded bills")
            expect(first).to_contain_text("$224.99")
            expect(page.locator("#actual-ledger-metrics")).to_be_empty()
            page.locator("#clear-split").click()
            expect(first).not_to_contain_text("Projected profit after shared costs")
            expect(shares.first).to_have_value("")
            shares.first.fill("5")
            page.locator("#shared-remaining").fill("26")
            expect(shares.first).to_have_value("")
            expect(page.locator("#split-panel")).to_be_hidden()
            expect(page.locator("#cycle-profit .finance-metric")).to_have_count(0)
            state["data"]["generatedAt"]="2000-01-01T00:00:00Z"
            page.locator("#finance-refresh").click()
            expect(page.locator("#finance-data")).to_be_hidden()
            state["data"]=fixture()
            page.locator("#finance-refresh").click()
            expect(page.locator("#finance-data")).to_be_visible()
            state["status"]=503
            page.locator("#finance-refresh").click()
            expect(page.locator("#finance-data")).to_be_hidden()
            expect(page.locator("#finance-status")).to_contain_text("Previous financial results hidden")
            assert not errors,errors
            context.close()
        browser.close()
    print(f"Four Realms financials {args.browser}: 4 responsive widths, receipts, budgets, shared expenses, refresh and unavailable-state checks passed.")
    return 0
if __name__=="__main__":
    raise SystemExit(main())
