"""Responsive browser rehearsal with synthetic guests, no provider connections."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import visual_regression as visual
from seed_passport_visual_baseline import reference_server

def fixture():
    row={"phase":1,"name":"First Light","priceCents":5500,"orders":2,"standardOrders":1,"vipOrders":1,"activeAdmissions":2,"admissionNetCents":11000,"attachedAddonNetCents":10000}
    guest={"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","email":"alpha@example.invalid","ticketStatus":"paid","vipStatus":"active","source":"Original VIP","release":"FIRST LIGHT RELEASE","checkedIn":False,"drink":{"status":"active","ledgerVerified":True,"creditsPurchased":6,"creditsRedeemed":2,"creditsRemaining":4,"wristbandActivated":True},"lateStay":{"status":"active","departureTime":"10:00 AM","priceCents":2500},"ledgerNeedsReview":False,"payments":[{"paymentId":"cs_live_fixture","type":"VIP admission","status":"paid","originalCents":15500,"settledRefundCents":0,"refundItems":[]}]}
    data = {"generatedAt":"2026-12-08T22:00:00Z","salesOpen":False,"ledgerAvailable":True,"offer":{"phase":1,"name":"FIRST LIGHT RELEASE","priceCents":5500},"capacity":{"capacity":200,"databaseCapacity":200,"issued":7,"held":2,"remaining":191,"ready":True,"occupiedTicketRecords":7,"complimentaryOccupied":1,"sandboxOccupied":0,"note":"Reconciled"},"revenue":{"admissionRevenueCents":11000,"addonRevenueCents":10000,"totalNetRevenueCents":21000,"refundedBundleAddonsCents":0,"reviewPayments":0,"excludedSandboxPayments":0},"vip":{"vipTicketSales":1,"vipUpgradeOrders":1,"vipUpgradeNetRevenueCents":10000,"vipNetRevenueCents":25500},"tiers":{"rows":[row,{**row,"phase":2,"name":"Full Radiance","priceCents":6500,"orders":0},{**row,"phase":3,"name":"Zenith","priceCents":7500,"orders":0}],"unmatchedAdmissionOrders":0},"roster":[guest,{**guest,"ticketId":"QA-VIP-2","guestName":"QA Guest Beta","email":"beta@example.invalid","vipStatus":"inactive","payments":[{**guest["payments"][0],"settledRefundCents":7500,"refundItems":[{"refundId":"re_fixture","addonType":"drink_package","status":"succeeded","amountCents":7500,"updatedAt":"2026-12-08T22:00:00Z"}]}]}],"rosterSummary":{"active":1,"inactive":1,"review":0,"ledgerReview":0,"unmatchedVipOrders":0}}
    data["command"]={"eligibleAdmissions":7,"checkedIn":1,"notCheckedIn":6,"checkinRate":14,"activeVip":1,"vipCheckedIn":1,"lateStayActive":1,"lateStayCheckedIn":1,"verifiedDrinkPackages":1,"wristbandsActivated":1,"drinkCreditsPurchased":6,"drinkCreditsRedeemed":2,"drinkCreditsRemaining":4,"reviewTickets":0,"orphanBenefits":0,"drinkLedgerReview":0,"drinkTotalsReady":True,"recentCheckins":[{"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","vip":True,"checkedInAt":"2027-01-23T19:00:00-10:00"}],"recentDrinkActivity":[{"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","vip":True,"creditsRedeemed":2,"creditsRemaining":4,"updatedAt":"2027-01-23T19:05:00-10:00"}],"lateStayGuests":[{"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","vip":True,"checkedIn":True,"departureTime":"10:00 AM"}]}
    data["forecast"]={"available":True,"remaining":191,"held":2,"currentNetCents":21000,"phases":[{"phase":1,"name":"First Light","admissionPriceCents":5500,"vipPriceCents":15500},{"phase":2,"name":"Full Radiance","admissionPriceCents":6500,"vipPriceCents":16500,"startsAt":"2027-01-10T00:00:00-10:00"},{"phase":3,"name":"Zenith","admissionPriceCents":7500,"vipPriceCents":17500,"startsAt":"2027-01-17T00:00:00-10:00"}]}
    return data

def main():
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
            page.route("**/api/admin/aureva-insights?export=*",lambda route:route.fulfill(status=200,content_type="text/csv; charset=utf-8",body="ticket_id,status\r\nQA-VIP-1,active\r\n"))
            # Exercise the fixed-screen fallback deterministically on both browsers.
            # Real fullscreen and wake lock remain browser/permission-dependent.
            page.add_init_script("Object.defineProperty(Element.prototype,'requestFullscreen',{configurable:true,value:()=>Promise.reject(new Error('QA fallback'))});")
            page.goto(base+"/admin/aureva-insights",wait_until="domcontentloaded")
            expect(page.locator("#insights-data")).to_be_visible()
            expect(page.locator("#capacity-legend")).to_contain_text("191 available")
            expect(page.locator("#roster-count")).to_have_text("2 of 2 guest records")
            expect(page.locator("#command-arrivals")).to_contain_text("QA Guest Alpha")
            expect(page.locator("#command-drinks")).to_contain_text("2 redeemed")
            expect(page.locator("#command-late")).to_contain_text("10:00 AM")
            expect(page.locator("#forecast-cards .tier-card")).to_have_count(3)
            page.locator("#forecast-vip-share").focus()
            page.locator("#forecast-vip-share").press("End")
            expect(page.locator("#forecast-share-label")).to_have_text("100%")
            expect(page.locator("#forecast-cards .tier-card").first).to_contain_text("$29,605.00")
            page.locator("#open-monitor").click()
            expect(page.locator("#command-monitor")).to_be_visible()
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(12)
            expect(page.locator("#command-monitor")).not_to_contain_text("QA Guest Alpha")
            expect(page.locator("#command-monitor")).not_to_contain_text("QA-VIP-1")
            expect(page.locator("#monitor-status")).to_contain_text("LIVE SNAPSHOT")
            expect(page.locator("#main")).to_be_hidden()
            if width==1440: page.screenshot(path=str(out/"monitor-1440.png"),animations="disabled",caret="hide")
            state["status"]=503
            page.locator("#monitor-refresh").click()
            expect(page.locator("#monitor-status")).to_contain_text("DATA UNAVAILABLE")
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(0)
            state["status"]=200
            page.locator("#monitor-refresh").click()
            expect(page.locator("#monitor-metrics .insight-metric")).to_have_count(12)
            page.locator("#close-monitor").click()
            expect(page.locator("#command-monitor")).to_be_hidden()
            expect(page.locator("#insights-data")).to_be_visible()
            for field,value in {"cost-talent":"10000","staff-count":"4","staff-hours":"8","staff-rate":"25","cost-existing":"300","cost-guest":"5","cost-vip":"20","fee-existing":"12","fee-percent":"2.90","fee-flat":"0.30"}.items():
                page.locator("#"+field).fill(value)
            page.locator("#profit-confirmed").check()
            page.locator("#profit-calculate").click()
            expect(page.locator("#profit-results")).to_be_visible()
            expect(page.locator("#profit-cards .profit-card").first).to_contain_text("$13,011.20")
            expect(page.locator("#profit-cards .profit-card").first).to_contain_text("88 additional paid admissions")
            page.locator("#cost-talent").fill("10001")
            expect(page.locator("#profit-results")).to_be_hidden()
            page.locator("#profit-reset").click()
            expect(page.locator("#profit-results")).to_be_hidden()

            for selector,kind in [("#export-vip","vip-roster"),("#export-finance","financial-reconciliation")]:
                with page.expect_download() as download:
                    page.locator(selector).click()
                assert download.value.suggested_filename.startswith("aureva-"+kind+"-")
                assert download.value.path().read_text().startswith("ticket_id,status")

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
            page.screenshot(path=str(out/f"{width}.png"),full_page=True,animations="disabled",caret="hide")
            state["data"]["capacity"].update({"ready":False,"remaining":None})
            page.locator("#refresh-insights").click()
            expect(page.locator("#capacity-legend")).to_contain_text("withheld")
            expect(page.locator("#forecast-controls")).to_be_hidden()
            state["status"]=503
            page.locator("#refresh-insights").click()
            expect(page.locator("#insights-data")).to_be_hidden()
            expect(page.locator("#insights-status")).to_contain_text("Previous data hidden")
            assert not errors,errors
            context.close()
        browser.close()
    print(f"AUREVA insights {args.browser}: 4 responsive widths, search, status filter, CSV downloads, refund history, command feeds, forecast, refresh and unavailable states passed.")
    return 0
if __name__=="__main__":
    raise SystemExit(main())
