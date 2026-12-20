"""Responsive browser rehearsal with synthetic guests, no provider connections."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def fixture():
    row={"phase":1,"name":"First Light","priceCents":5500,"orders":2,"standardOrders":0,"vipOrders":2,"activeAdmissions":2,"admissionNetCents":11000,"attachedAddonNetCents":12500}
    guest={"ticketId":"QA-VIP-1","guestName":"QA Guest Alpha","email":"alpha@example.invalid","ticketStatus":"paid","vipStatus":"active","source":"Original VIP","release":"FIRST LIGHT RELEASE","checkedIn":False,"drink":{"status":"active","ledgerVerified":True,"creditsPurchased":6,"creditsRedeemed":2,"creditsRemaining":4,"wristbandActivated":True},"lateStay":{"status":"active","departureTime":"10:00 AM","priceCents":2500},"ledgerNeedsReview":False,"payments":[{"paymentId":"cs_live_fixture","type":"VIP admission","status":"paid","originalCents":15500,"settledRefundCents":0,"refundItems":[]}]}
    empty={k:0 for k in row}
    return {"generatedAt":"2026-12-08T22:00:00Z","salesOpen":False,"ledgerAvailable":True,"offer":{"phase":1,"name":"FIRST LIGHT RELEASE","priceCents":5500},"capacity":{"capacity":200,"databaseCapacity":200,"issued":7,"held":2,"remaining":191,"ready":True,"occupiedTicketRecords":7,"complimentaryOccupied":1,"sandboxOccupied":0,"note":"Reconciled"},"revenue":{"currency":"usd","grossCents":31000,"settledRefundCents":7500,"unknownRefunds":0,"admissionRevenueCents":11000,"addonRevenueCents":12500,"totalNetRevenueCents":23500,"refundedBundleAddonsCents":7500,"reviewPayments":0,"excludedSandboxPayments":0},"vip":{"vipTicketSales":2,"vipUpgradeOrders":0,"vipUpgradeNetRevenueCents":0,"vipNetRevenueCents":23500},"tiers":{"rows":[row,{**empty,"phase":2,"name":"Full Radiance","priceCents":6500,"orders":0},{**empty,"phase":3,"name":"Zenith","priceCents":7500,"orders":0}],"unmatchedAdmissionOrders":0},"roster":[guest,{**guest,"ticketId":"QA-VIP-2","guestName":"QA Guest Beta","email":"beta@example.invalid","vipStatus":"inactive","drink":{**guest["drink"],"status":"refunded","creditsRedeemed":0,"creditsRemaining":6,"wristbandActivated":False},"payments":[{**guest["payments"][0],"paymentId":"cs_live_fixture_b","settledRefundCents":7500,"refundItems":[{"refundId":"re_fixture","addonType":"drink_package","status":"succeeded","amountCents":7500,"updatedAt":"2026-12-08T22:00:00Z"}]}]}],"rosterSummary":{"active":1,"inactive":1,"review":0,"ledgerReview":0,"unmatchedVipOrders":0}}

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
            context=browser.new_context(viewport={"width":width,"height":height},is_mobile=width<900,has_touch=width<900,color_scheme="dark",reduced_motion="reduce")
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            state={"status":200,"data":fixture()}
            page.route("**/api/admin/aureva-insights",lambda route:route.fulfill(status=state["status"],content_type="application/json",body=json.dumps(state["data"])))
            page.goto(base+"/admin/aureva-insights",wait_until="domcontentloaded")
            expect(page.locator("#insights-data")).to_be_visible()
            expect(page.locator("#capacity-legend")).to_contain_text("191 available")
            expect(page.locator("#revenue-metrics")).to_contain_text("$235.00")
            expect(page.locator("#revenue-metrics")).to_contain_text("$75.00")
            expect(page.locator("#roster-count")).to_have_text("2 of 2 guest records")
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
            state["data"]["capacity"].update({"ready":False,"remaining":None})
            page.locator("#refresh-insights").click()
            expect(page.locator("#capacity-legend")).to_contain_text("withheld")
            state["data"]["roster"]=[]
            state["data"]["rosterSummary"].update({"active":0,"inactive":0})
            page.locator("#refresh-insights").click()
            expect(page.locator("#roster-count")).to_have_text("0 of 0 guest records")
            expect(page.locator(".vip-guest")).to_have_count(0)
            state["status"]=503
            page.locator("#refresh-insights").click()
            expect(page.locator("#insights-data")).to_be_hidden()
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
