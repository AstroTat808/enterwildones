"""Responsive browser rehearsal with synthetic guests, no provider connections."""
import argparse
from datetime import datetime,timezone,timedelta
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def fixture():
    row={"phase":1,"name":"First Light","priceCents":5500,"orders":2,"standardOrders":0,"vipOrders":2,"activeAdmissions":2,"admissionNetCents":11000,"attachedAddonNetCents":12500}
    guest={"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","email":"alpha@example.invalid","ticketStatus":"paid","vipStatus":"active","source":"Original VIP","release":"FIRST LIGHT RELEASE","checkedIn":False,"drink":{"status":"active","ledgerVerified":True,"creditsPurchased":6,"creditsRedeemed":2,"creditsRemaining":4,"wristbandActivated":True},"lateStay":{"status":"active","departureTime":"10:00 AM","priceCents":2500},"ledgerNeedsReview":False,"payments":[{"paymentId":"cs_live_fixture","type":"VIP admission","status":"paid","originalCents":15500,"settledRefundCents":0,"refundItems":[]}]}
    empty={k:0 for k in row}
    data={"eventId":"aureva-2026","eventTiming":{"startsAt":(datetime.now(timezone.utc)+timedelta(days=30)).isoformat(),"endsAt":(datetime.now(timezone.utc)+timedelta(days=30,hours=8)).isoformat(),"timezone":"Pacific/Honolulu"},"generatedAt":datetime.now(timezone.utc).isoformat(timespec="milliseconds"),"salesOpen":False,"velocity":{"available":True,"total":2,"last24h":1,"last7d":2,"observed24h":True,"observed7d":False},"ledgerAvailable":True,"offer":{"phase":1,"name":"FIRST LIGHT RELEASE","priceCents":5500},"capacity":{"capacity":200,"databaseCapacity":200,"issued":7,"held":2,"remaining":191,"ready":True,"occupiedTicketRecords":7,"complimentaryOccupied":1,"sandboxOccupied":0,"note":"Reconciled"},"revenue":{"currency":"usd","grossCents":31000,"settledRefundCents":7500,"unknownRefunds":0,"admissionRevenueCents":11000,"addonRevenueCents":12500,"totalNetRevenueCents":23500,"refundedBundleAddonsCents":7500,"reviewPayments":0,"excludedSandboxPayments":0},"vip":{"vipTicketSales":2,"vipUpgradeOrders":0,"vipUpgradeNetRevenueCents":0,"vipNetRevenueCents":23500},"tiers":{"rows":[row,{**empty,"phase":2,"name":"Full Radiance","priceCents":6500,"orders":0},{**empty,"phase":3,"name":"Zenith","priceCents":7500,"orders":0}],"unmatchedAdmissionOrders":0},"roster":[guest,{**guest,"ticketId":"QA-VIP-2","guestName":"QA Guest Beta","email":"beta@example.invalid","vipStatus":"inactive","drink":{**guest["drink"],"status":"refunded","creditsRedeemed":0,"creditsRemaining":6,"wristbandActivated":False},"payments":[{**guest["payments"][0],"paymentId":"cs_live_fixture_b","settledRefundCents":7500,"refundItems":[{"refundId":"re_fixture","addonType":"drink_package","status":"succeeded","amountCents":7500,"updatedAt":"2026-12-08T22:00:00Z"}]}]}],"rosterSummary":{"active":1,"inactive":1,"review":0,"ledgerReview":0,"unmatchedVipOrders":0}}

    data["command"]={"eligibleAdmissions":7,"checkedIn":1,"notCheckedIn":6,"checkinRate":14,"activeVip":1,"vipCheckedIn":1,"lateStayActive":1,"lateStayCheckedIn":1,"verifiedDrinkPackages":1,"wristbandsActivated":1,"drinkCreditsPurchased":6,"drinkCreditsRedeemed":2,"drinkCreditsRemaining":4,"reviewTickets":0,"orphanBenefits":0,"drinkLedgerReview":0,"drinkTotalsReady":True,"recentCheckins":[{"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","vip":True,"checkedInAt":"2027-01-23T19:00:00-10:00"}],"recentDrinkActivity":[{"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","vip":True,"creditsRedeemed":2,"creditsRemaining":4,"updatedAt":"2027-01-23T19:05:00-10:00"}],"lateStayGuests":[{"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","vip":True,"checkedIn":True,"departureTime":"10:00 AM"}]}
    data["forecast"]={"available":True,"remaining":191,"held":2,"currentNetCents":23500,"phases":[{"phase":1,"name":"First Light","admissionPriceCents":5500,"vipPriceCents":15500},{"phase":2,"name":"Full Radiance","admissionPriceCents":6500,"vipPriceCents":16500,"startsAt":"2027-01-10T00:00:00-10:00"},{"phase":3,"name":"Zenith","admissionPriceCents":7500,"vipPriceCents":17500,"startsAt":"2027-01-17T00:00:00-10:00"}]}
    return data

def main():
    import visual_regression as visual
    from seed_passport_visual_baseline import reference_server
    cli=argparse.ArgumentParser()
    cli.add_argument("--browser",choices=("chromium","webkit"),required=True)
    args=cli.parse_args()
    out=visual.OUT/("aureva-insights-"+args.browser)
    out.mkdir(parents=True,exist_ok=True)
    with reference_server(visual,visual.SITE) as base, sync_playwright() as p:
        browser=getattr(p,args.browser).launch()
        for width,height in [(320,720),(390,844),(768,1024),(1440,1000)]:
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<900,has_touch=width<900,color_scheme="dark",reduced_motion="reduce",accept_downloads=True)
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            state={"status":200,"data":fixture()}
            page.route("**/api/admin/aureva-insights",lambda route:route.fulfill(status=state["status"],content_type="application/json",body=json.dumps(state["data"])))
            def csv_download(route):
                assert route.request.headers.get("x-requested-with")=="AurevaInsights"
                assert route.request.url in {base+"/api/admin/aureva-insights?export="+kind for kind in ("vip-roster","financial-reconciliation")}
                route.fulfill(status=200,content_type="text/csv; charset=utf-8",body="ticket_id,status\r\nQA-VIP-1,active\r\n")
            page.route("**/api/admin/aureva-insights?export=*",csv_download)
            # Exercise the fixed-screen fallback deterministically on both browsers.
            # Real fullscreen and wake lock remain browser/permission-dependent.
            page.add_init_script("Object.defineProperty(Element.prototype,'requestFullscreen',{configurable:true,value:()=>Promise.reject(new Error('QA fallback'))});")
            page.goto(base+"/admin/aureva-insights",wait_until="domcontentloaded")
            expect(page.locator("#insights-data")).to_be_visible()
            expect(page.locator("#capacity-legend")).to_contain_text("191 available")
            expect(page.locator("#pulse-clock-label")).to_have_text("Event begins in")
            expect(page.locator("#pulse-countdown")).to_be_visible()
            expect(page.locator("#pulse-date")).to_contain_text("HST")
            expect(page.locator("#pulse-sales")).to_have_text("Sales locked")
            expect(page.locator("#pulse-available")).to_have_text("191")
            expect(page.locator("#pulse-paid")).to_have_text("2")
            expect(page.locator("#pulse-held")).to_have_text("2")
            expect(page.locator("#pulse-capacity")).to_have_text("200")
            expect(page.locator("#pulse-progress")).to_have_attribute("max","200")
            expect(page.locator("#pulse-progress")).to_have_attribute("value","2")
            expect(page.locator("#pulse-progress-label")).to_contain_text("4 other occupied / review")
            expect(page.locator("#momentum-net")).to_have_text("$235.00")
            expect(page.locator("#momentum-gross")).to_have_text("$310.00")
            expect(page.locator("#momentum-admission")).to_have_text("$110.00")
            expect(page.locator("#momentum-addon")).to_have_text("$125.00")
            expect(page.locator("#momentum-24h")).to_have_text("1")
            expect(page.locator("#momentum-7d")).to_have_text("2 · 0.3/day")
            expect(page.locator("#momentum-forecast-note")).to_contain_text("Sales are locked")
            state["data"]["salesOpen"]=True
            page.locator("#refresh-insights").click()
            expect(page.locator("#momentum-recent")).to_have_text("Insufficient history")
            expect(page.locator("#momentum-baseline")).to_have_text("Insufficient history")
            state["data"]["salesOpen"]=False
            state["data"]["generatedAt"]="2000-01-01T00:00:00Z"
            page.locator("#refresh-insights").click()
            expect(page.locator("#pulse-available")).to_have_text("—")
            expect(page.locator("#pulse-progress")).to_be_hidden()
            expect(page.locator("#pulse-countdown")).to_be_hidden()
            expect(page.locator("#momentum-net")).to_have_text("—")
            expect(page.locator("#momentum-24h")).to_have_text("—")
            state["data"]["generatedAt"]=datetime.now(timezone.utc).isoformat(timespec="milliseconds")
            page.locator("#refresh-insights").click()
            expect(page.locator("#pulse-paid")).to_have_text("2")
            expect(page.locator("#revenue-metrics")).to_contain_text("$235.00")
            expect(page.locator("#revenue-metrics")).to_contain_text("$75.00")
            expect(page.locator("#roster-count")).to_have_text("2 of 2 guest records")
            expect(page.locator("#command-arrivals")).to_contain_text("QA Guest Alpha")
            expect(page.locator("#command-drinks")).to_contain_text("2 redeemed")
            expect(page.locator("#command-late")).to_contain_text("10:00 AM")
            expect(page.locator("#forecast-cards .tier-card")).to_have_count(3)
            page.locator("#forecast-vip-share").focus()
            page.locator("#forecast-vip-share").press("End")
            expect(page.locator("#forecast-share-label")).to_have_text("100%")
            expect(page.locator("#forecast-cards .tier-card").first).to_contain_text("$29,605.00")
            for selector,kind in [("#export-vip","vip-roster"),("#export-finance","financial-reconciliation")]:
                with page.expect_download() as download:
                    page.locator(selector).click()
                assert download.value.suggested_filename.startswith("aureva-"+kind+"-")
                assert download.value.path().read_text().startswith("ticket_id,status")
            expect(page.locator("#forecast-cards .tier-card").first).to_contain_text("$29,840.00")
            page.locator("#vip-search").fill("alpha")
            expect(page.locator(".vip-guest")).to_have_count(1)
            page.locator(".vip-guest summary").click()
            expect(page.locator(".guest-detail")).to_be_visible()
            expect(page.locator(".guest-detail")).to_contain_text("10:00 AM")
            expect(page.locator(".guest-detail")).to_contain_text("Remaining")
            page.locator("#clear-vip-filter").click()
            page.locator("#vip-filter").select_option("inactive")
            expect(page.locator(".vip-guest")).to_have_count(1)
            page.locator(".vip-guest summary").click()
            expect(page.locator(".guest-payment")).to_contain_text("$75.00")
            page.locator("#clear-vip-filter").click()
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),f"Horizontal overflow at {width}"
            # Place the sticky masthead at the top for the full-page evidence.
            page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
            page.wait_for_timeout(550)
            # Clearing the filter restores both guests. Verify each disclosure
            # against its own ticket and retain the expanded refund history.
            expect(page.locator("#roster-count")).to_have_text("2 of 2 guest records")
            entries=page.locator("#roster-list .vip-entry")
            expect(entries).to_have_count(2)
            for ticket,guest,status in (("QA-VIP-1","QA Guest Alpha","ACTIVE VIP"),("QA-VIP-2","QA Guest Beta","INACTIVE")):
                entry=entries.filter(has=page.locator(f'details[data-ticket-id="{ticket}"]'))
                expect(entry).to_have_count(1)
                expect(entry.locator(".guest-heading strong")).to_have_text(guest)
                expect(entry.locator(".vip-guest summary")).to_have_accessible_name(f"{status} · Details for {guest} · {ticket}")
            expect(page.locator('details[data-ticket-id="QA-VIP-2"][open] .guest-payment')).to_contain_text("$75.00")
            page.screenshot(path=str(out/f"{width}.png"),full_page=True,animations="disabled",caret="hide")
            page.locator("#open-monitor").click()
            expect(page.locator("#command-monitor")).to_be_visible()
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(12)
            expect(page.locator("#command-monitor")).not_to_contain_text("QA Guest Alpha")
            expect(page.locator("#command-monitor")).not_to_contain_text("QA-VIP-1")
            expect(page.locator("#monitor-status")).to_contain_text("LIVE SNAPSHOT")
            expect(page.locator("#main")).to_be_hidden()
            page.screenshot(path=str(out/f"monitor-{width}.png"),animations="disabled",caret="hide")
            state["data"]["generatedAt"]="2000-01-01T00:00:00Z"
            page.locator("#monitor-refresh").click()
            expect(page.locator("#monitor-status")).to_contain_text("DATA UNAVAILABLE")
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(0)
            state["data"]["generatedAt"]=datetime.now(timezone.utc).isoformat(timespec="milliseconds")
            page.locator("#monitor-refresh").click()
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(12)
            state["status"]=503
            page.locator("#monitor-refresh").click()
            expect(page.locator("#monitor-status")).to_contain_text("DATA UNAVAILABLE")
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(0)
            state["status"]=200
            page.locator("#monitor-refresh").click()
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(12)
            if width==768:
                page.keyboard.press("Escape")
            else:
                page.locator("#close-monitor").click()
            expect(page.locator("#command-monitor")).to_be_hidden()
            expect(page.locator("#insights-data")).to_be_visible()
            for field in ("cost-production","cost-venue","cost-admin","cost-other","staff-extra"):
                page.locator("#"+field).fill("0")
            for field,value in {"cost-talent":"10000","staff-count":"4","staff-hours":"8","staff-rate":"25","cost-existing":"300","cost-guest":"5","cost-vip":"20","fee-existing":"12","fee-percent":"2.90","fee-flat":"0.30"}.items():
                page.locator("#"+field).fill(value)
            page.locator("#profit-confirmed").check()
            page.locator("#profit-calculate").click()
            expect(page.locator("#profit-results")).to_be_visible()
            expect(page.locator("#profit-cards .profit-card").first).to_contain_text("$13,036.20")
            expect(page.locator("#profit-cards .profit-card").first).to_contain_text("87 additional paid admissions")
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            assert page.locator("#profit-cost-metrics strong, .profit-card > strong").evaluate_all("""nodes => nodes.length === 9 && nodes.every(n=>{
              const r=document.createRange();r.selectNodeContents(n);
              return r.getClientRects().length===1 && n.scrollWidth<=n.clientWidth+1;
            })"""), f"Split or clipped currency at {width}"
            page.locator("#profit-results").screenshot(path=str(out/f"results-{width}.png"),animations="disabled")
            state["data"]["revenue"]["reviewPayments"]=1
            page.locator("#refresh-insights").click()
            expect(page.locator("#profit-results")).to_be_hidden()
            expect(page.locator("#profit-status")).to_contain_text("Resolve outstanding")
            state["data"]["revenue"]["reviewPayments"]=0
            page.locator("#refresh-insights").click()
            expect(page.locator("#profit-results")).to_be_visible()
            page.locator("#cost-talent").fill("10001")
            expect(page.locator("#profit-results")).to_be_hidden()
            page.locator("#profit-reset").click()
            expect(page.locator("#profit-results")).to_be_hidden()

            state["data"]["capacity"].update({"ready":False,"remaining":None})
            page.locator("#refresh-insights").click()
            expect(page.locator("#capacity-legend")).to_contain_text("withheld")
            expect(page.locator("#pulse-available")).to_have_text("—")
            expect(page.locator("#pulse-paid")).to_have_text("—")
            expect(page.locator("#pulse-progress")).to_be_hidden()
            expect(page.locator("#forecast-controls")).to_be_hidden()
            state["data"]["roster"]=[]
            state["data"]["rosterSummary"].update({"active":0,"inactive":0})
            page.locator("#refresh-insights").click()
            expect(page.locator("#roster-count")).to_have_text("0 of 0 guest records")
            expect(page.locator(".vip-guest")).to_have_count(0)
            state["status"]=503
            page.locator("#refresh-insights").click()
            expect(page.locator("#insights-data")).to_be_hidden()
            expect(page.locator("#command-arrivals")).to_be_empty()
            expect(page.locator("#insights-status")).to_contain_text("Previous data hidden")
            # Session expiry must clear the roster and return to sign-in.
            state["status"]=401
            page.route(base+"/admin",lambda route:route.fulfill(status=200,content_type="text/html",body="<h1>Sign in</h1>"))
            page.locator("#refresh-insights").click()
            expect(page).to_have_url(base+"/admin")
            expect(page.get_by_role("heading",name="Sign in")).to_be_visible()
            assert not errors,errors
            context.close()
        browser.close()
    print(f"AUREVA insights {args.browser}: 4 responsive widths, search, status filter, refund history, refresh and unavailable states passed.")
    return 0
if __name__=="__main__":
    raise SystemExit(main())
