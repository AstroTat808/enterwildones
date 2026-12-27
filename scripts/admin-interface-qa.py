#!/usr/bin/env python3
"""Offline browser checks of every admin and staff route. Real handler HTML, synthetic API data.
All browser requests are intercepted; no production requests, messages or mutations occur.
"""
import argparse
import json
import mimetypes
import os
import re
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright
from admin_qa_contract import SCHEMA_VERSION, VIEWPORTS, LANDSCAPE_PHONE_WIDTHS, menu_contract
from production_visual_qa import launch_browser, ADMIN_APPS, REALMS, OPS, OVERVIEW, PACKAGES, READINESS, fulfill

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
ORIGIN = "https://enterwildones.com"
STATIC_CSP = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'"

def audit(browser_type, options, output, engine):
    if not __debug__:
        raise RuntimeError("Admin QA requires Python assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        dest = Path(tmp)/"pages.json"
        clean = {k:os.environ[k] for k in ("PATH","HOME","SYSTEMROOT","TEMP","TMP") if k in os.environ}
        subprocess.run(["node","scripts/validate-admin-navigation.mjs","--render",str(dest)],cwd=ROOT,env=clean,check=True)
        rendered = json.loads(dest.read_text())
    paths = {"/admin"+("/"+p.stem.removeprefix("admin-") if p.stem!="admin" else ""):p for p in SITE.glob("admin*.html")}
    paths.update({"/bar":SITE/"bar.html","/check-in":SITE/"check-in.html"})
    all_paths = sorted(set(paths)|set(rendered))
    results, failures = [], []
    browser = None
    for width,height in VIEWPORTS:
        errors=[]
        health_requests=[]
        # Every network request (including production-looking URLs) is handled locally.
        def mock(route):
            request=route.request
            parsed=urlparse(request.url); path=parsed.path
            if page.url.startswith(ORIGIN+"/admin/interface-health") and (path.startswith("/api/") or path.startswith("/admin")):
                health_requests.append((request.method,path))
            if parsed.netloc!="enterwildones.com":
                route.abort();return
            if path=="/admin/interface-health" and parsed.query=="format=wallet-logos":
                return fulfill(route,{"assets":[{"name":name,"state":"passed","detail":"Synthetic valid PNG"} for name in ("icon.png","icon@2x.png","icon@3x.png","logo.png","logo@2x.png","logo@3x.png")]})
            if path=="/admin/interface-health" and parsed.query:
                return fulfill(route,{"sha":"a"*40,"state":"passed","reason":"Synthetic exact-build evidence","findings":[]})
            if path=="/admin/people" and request.method=="POST":
                # All identities and source records here are synthetic, including a
                # historical-only pending request and a verified founding member.
                body=request.post_data_json or {}
                if body.get("action")=="intelligence":
                    assert body=={"action":"intelligence"}
                    guest={"key":"passport:qa-person","name":"Synthetic Founding Wild One with a long name","founding":True,"collectibleNumbers":["FWO-0042"],"netCents":8000,"grossCents":15500,"refundCents":7500,"spendingCoverage":"partial","historicalPaymentsUnavailable":True,"attendance":2,"realms":["light","night"],"loyaltyTier":"Champion","tierIndex":3,"loyaltyReview":False,"activityReview":False,"reviewRequired":0,"recognition":["Top 10 recorded spending","Top 10 loyalty & attendance"],"alreadyHasNextRealm":False,"propensity":{"score":70,"repeatOrderScenarioCents":8000,"conditionalLifetimeCents":16000}}
                    rank={"key":guest["key"],"name":guest["name"],"rank":1}
                    return fulfill(route,{"generatedAt":"2027-02-15T00:00:00Z","nextRealm":{"name":"HALORA"},"summary":{"included":1,"excluded":0,"archiveOnly":1,"uncertain":0,"recordedNetCents":8000,"recordedSpenders":1,"historicalPaymentGaps":1,"verifiedVisits":2,"founding":1,"numberedFounders":1},"missing":[],"rosters":{"spending":[rank],"loyalty":[rank],"attendance":[rank]},"rows":[guest]})
                if body.get("action")=="intelligence-export":
                    assert body=={"action":"intelligence-export"}
                    return route.fulfill(status=200,content_type="text/csv; charset=utf-8",body="Guest,Collectible number\r\nSynthetic,FWO-0042\r\n")
                if body.get("action")=="timeline":
                    return fulfill(route,{"events":[{"id":"fixture-1","category":"Attendance","title":"Verified NOCTURNE attendance","at":"2026-09-07T02:00:00Z","event":"NOCTURNE 2026","status":"verified","source":"Verified import"},{"id":"fixture-2","category":"Applications","title":"Application submitted","at":None,"event":"NOCTURNE 2026","source":"Historical archive"}],"total":2,"nextOffset":None,"missing":["cycleAudit"],"exceptions":0,"spending":{"currency":"USD","grossCents":15500,"settledRefundCents":7500,"netCents":8000,"paidOrders":1,"fullyRefundedOrders":0,"excludedSandbox":1,"excludedPending":0,"excludedDuplicateRefunds":0,"reviewRequired":0,"coverage":"partial"}})
                if body.get("action")=="report":
                    assert body=={"action":"report","key":"passport:qa-person"}
                    return route.fulfill(status=200,content_type="text/csv; charset=utf-8",body="Record type,Description\r\nActivity,Synthetic history\r\n")
                rows=[
                    {"key":"passport:qa-person","primary":"qa-person","name":"Synthetic Founding Wild One with a long name","accounts":[{"id":"qa-person","name":"Synthetic Founding Wild One","email":"founding-guest@example.invalid","original":"original@example.invalid","phone":"0000000001","status":"active","login":"2026-12-20T00:00:00Z","realms":["Ticket paid","","","2026 migration: verified"]}],"requests":[{"sourceId":"qa-approved","fullName":"Synthetic Founding Wild One","email":"founding-guest@example.invalid","phone":"0000000001","status":"approved","whyNocturne":"Synthetic long historical application detail."}],"memberships":[{"userId":"qa-person","sourceId":"qa-approved","status":"founding","attendance":"verified","ticketId":"QA-TICKET-1","checkedInAt":"2026-09-07T02:00:00Z","recognition":{"founding":True}}],"review":False,"sharedContact":False},
                    {"key":"request:qa-pending","primary":None,"name":"Synthetic Pending Applicant","accounts":[],"requests":[{"sourceId":"qa-pending","fullName":"Synthetic Pending Applicant","email":"pending@example.invalid","status":"pending"}],"memberships":[],"review":False,"sharedContact":False}
                ]
                if body.get("filter")=="pending":rows=rows[1:]
                elif body.get("filter")=="founding":rows=rows[:1]
                query=str(body.get("query","")).lower()
                if query:rows=[r for r in rows if query in json.dumps(r).lower()]
                return fulfill(route,{"summary":{"applications":2,"decisions":{"approved":1,"pending":1,"declined":0,"shortlist":0},"passportRecords":1,"passportEntries":1,"directoryEntries":2,"linkedRequests":1,"archiveOnly":1,"memberships":1,"founding":1,"sourceExceptions":0,"sharedContactEntries":0},"events":["AUREVA","HALORA","SUNVEIL","NOCTURNE"],"total":len(rows),"offset":0,"rows":rows,"nextOffset":None})
            if path=="/admin/community" and parsed.query:
                return fulfill(route,{"counts":{"imported":114,"founding":60,"campaignEligible":56},"rewards":[],"migrationEnabled":False,"communityEnabled":True,"salesOpen":False})
            if path=="/api/admin/passport-cohort":
                action=(request.post_data_json or {}).get("action")
                if action=="report":
                    return fulfill(route,{"digest":"qa","ready":False,"metrics":{"delivered":20,"accepted":22,"deliveryRate":90,"activated":3,"provisioned":22,"activationRate":14,"converted":0,"conversionRate":0},"review":[{"id":"qa1","name":"Synthetic applicant with a long display name","status":"approved","linked":False}],"campaign":{"authorized":False,"certificateCurrent":False,"counts":{"accepted":22,"delivered":20,"failed":1},"rows":[{"id":"qa-fixture","state":"retry_eligible","attempts":1}]}})
                if action=="directory":return fulfill(route,{"people":[],"events":[]})
                if action=="invitationReport":return fulfill(route,{"accepted":22,"delivered":20,"failed":1,"tickets":3,"buyers":3,"rate":15,"cents":16500})
            if path=="/api/admin/request-archive":return fulfill(route,{"error":"Synthetic archive unavailable"},503)
            if path=="/api/admin/auth":return fulfill(route,{"authenticated":True})
            if path=="/api/admin/applications":return fulfill(route,ADMIN_APPS)
            if path=="/api/admin/overview":return fulfill(route,OVERVIEW)
            if path=="/api/admin/operations":return fulfill(route,OPS)
            if path=="/api/admin/package-report":return fulfill(route,PACKAGES)
            if path=="/api/admin/email-health":return fulfill(route,{"summary":{"total":12,"delivered":10,"failed":1},"messages":[{"kind":"Activation","recipient":"qa@example.invalid","status":"delivered","subject":"Synthetic activation","attempts":1}]})
            if path=="/api/admin/readiness":
                if "commissioningReport=1" in parsed.query:
                    from datetime import datetime,timezone
                    return fulfill(route,{"report":{"eventId":"aureva-2026","generatedAt":datetime.now(timezone.utc).isoformat()},"canOpen":False,"salesOpen":False,"gates":[{"id":"release","label":"Reviewed release","detail":"Synthetic blocked gate","required":True,"status":"blocked"}],"reasons":["Synthetic review required"]})
                return fulfill(route,READINESS)
            if path in {"/api/bar","/api/check-in"}:
                if request.method=="GET":return fulfill(route,{"authenticated":True,"event":REALMS[0]})
                return fulfill(route,{"error":"Fixture does not permit mutation"},403)
            if path.startswith("/api/"):return fulfill(route,{"error":"Unconfigured synthetic endpoint"},503)
            if path in rendered:
                rec=rendered[path]
                if path=="/admin/users" and parsed.query=="user=usr_qa_mobile_directory_long_identifier":
                    rec=rec["profileFixture"]
                return route.fulfill(status=200,headers=rec["headers"],body=rec["html"])
            file=(paths.get(path) or SITE/path.lstrip("/")).resolve()
            if SITE not in file.parents or not file.is_file():return route.fulfill(status=404,body="Not found")
            mime=mimetypes.guess_type(file)[0] or "application/octet-stream"
            if file.suffix in {".mjs",".js"}:mime="application/javascript"
            return route.fulfill(status=200,headers={"Content-Type":mime,"Content-Security-Policy":STATIC_CSP},body=file.read_bytes())
        for path in all_paths:
            errors.clear()
            health_requests.clear()
            context = None
            try:
                # Fresh isolated contexts prevent stale requests/listeners or a crashed
                # renderer from poisoning the remaining route and viewport cases.
                if browser is None or not browser.is_connected():
                    browser = launch_browser(browser_type, **options)
                context = browser.new_context(viewport={"width":width,"height":height},device_scale_factor=1, has_touch=width<900, service_workers="block")
                context.route("**/*",mock)
                page = context.new_page()
                page.on("pageerror",lambda exc:errors.append(str(exc)))
                page.goto(ORIGIN+path,wait_until="networkidle",timeout=15000)
                page.locator("h1:visible").first.wait_for(state="visible",timeout=5000)
                if path=="/admin/users":
                    cards=page.locator(".user-directory-cards")
                    table=page.locator(".user-directory-table")
                    if width<=1023:
                        expect(cards).to_be_visible()
                        expect(table).to_be_hidden()
                        card=cards.locator(".user-directory-card")
                        expect(card).to_have_count(1)
                        expect(card).to_contain_text("Synthetic Mobile Guest")
                        expect(card).to_contain_text("synthetic.mobile.directory.long.email@example.test")
                        for label in ("Contact","Instagram","Loyalty / 100","Lifetime value","Attendance"):
                            expect(card.get_by_text(label,exact=True)).to_be_visible()
                        action=card.get_by_role("link",name="View profile")
                        expect(action).to_have_attribute("href","/admin/users?user=usr_qa_mobile_directory_long_identifier")
                        box=action.bounding_box()
                        assert box and box["height"]>=44, "Directory profile action is too small"
                        assert card.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"), "Guest card content overflows"
                    else:
                        expect(cards).to_be_hidden()
                        expect(table).to_be_visible()
                        expect(table.get_by_role("columnheader")).to_have_count(8)
                        expect(table.get_by_text("Synthetic Mobile Guest",exact=True)).to_be_visible()
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), "User Management horizontal overflow"
                    page.goto(ORIGIN+path+"?user=usr_qa_mobile_directory_long_identifier",wait_until="networkidle")
                    profile=page.locator(".guest-profile")
                    expect(profile.locator(".guest-profile-hero")).to_contain_text("Synthetic Mobile Guest")
                    expect(profile.locator(".guest-contact")).to_contain_text("synthetic.mobile.directory.long.email@example.test")
                    shortcuts=profile.locator(".guest-profile-nav a")
                    assert shortcuts.count()==8
                    for shortcut in shortcuts.all():
                        href=shortcut.get_attribute("href")
                        assert profile.locator(href).count()==1
                        assert shortcut.bounding_box()["height"]>=44
                    profile.get_by_role("link",name="Account security",exact=True).click()
                    expect(page.locator("#guest-security")).to_be_visible()
                    expect(profile.locator('input[name="confirm"][pattern="UPDATE PROFILE"]')).to_be_visible()
                    expect(profile.get_by_role("button",name="Save profile name")).to_be_visible()
                    assert profile.locator(".guest-record-cards").count()>0
                    assert profile.locator(".guest-record-table").count()>0
                    if width<=1023:
                        expect(profile.locator(".guest-record-cards").first).to_be_visible()
                        expect(profile.locator(".guest-record-table").first).to_be_hidden()
                        for card in profile.locator(".guest-record-card").all():
                            assert card.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"), "Profile record overflows"
                    else:
                        expect(profile.locator(".guest-record-cards").first).to_be_hidden()
                        expect(profile.locator(".guest-record-table").first).to_be_visible()
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), "Guest profile horizontal overflow"
                    page.goto(ORIGIN+path,wait_until="networkidle")
                if path=="/admin/people":
                    expect(page.locator("#peopleStatus")).to_have_text("2 matching entries · Showing 1–2",timeout=5000)
                    expect(page.locator(".people-tag.founding")).to_have_text("✦ Founding Wild One")
                    expect(page.locator("#intelligenceResults")).to_be_hidden()
                    page.locator("#intelligenceLoad").click()
                    expect(page.locator("#intelligenceResults")).to_be_visible()
                    expect(page.locator("#intelligenceMetrics")).to_contain_text("$80.00")
                    expect(page.locator("#intelligenceRosters")).to_contain_text("Top 10 loyalty & attendance")
                    expect(page.locator("#intelligenceRows")).to_contain_text("FWO-0042")
                    expect(page.locator("#intelligenceRows")).to_contain_text("70 / 100")
                    expect(page.locator("#intelligenceMethod")).to_contain_text("not a calibrated probability")
                    page.locator("#intelligenceSort").select_option("propensity")
                    page.locator("#intelligenceQuery").fill("missing")
                    expect(page.locator("#intelligenceRows")).to_contain_text("No matching eligible guest records")
                    page.locator("#intelligenceQuery").fill("FWO-0042")
                    expect(page.locator("#intelligenceRows")).to_contain_text("FWO-0042")
                    page.locator("#intelligenceExport").click()
                    expect(page.locator("#intelligenceStatus")).to_contain_text("snapshot was exported")
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), "Guest Intelligence horizontal overflow"
                    page.locator(".people-record summary").first.click()
                    expect(page.locator(".people-record[open]").get_by_text("Original NOCTURNE application",exact=True)).to_be_visible()
                    expect(page.get_by_text("QA-TICKET-1",exact=True)).to_be_visible()
                    panel=page.locator(".people-record[open] .people-timeline")
                    panel.get_by_role("button",name="Load activity").click()
                    expect(panel.get_by_text("Verified NOCTURNE attendance",exact=True)).to_be_visible()
                    expect(panel.get_by_text("Time not recorded",exact=True)).to_be_visible()
                    expect(panel.get_by_text("Unavailable sources:",exact=False)).to_be_visible()
                    expect(panel.get_by_role("button",name="All recorded activity shown")).to_be_disabled()
                    expect(panel.locator(".people-spending")).to_contain_text("$80.00")
                    expect(panel.locator(".people-spending")).to_contain_text("Incomplete coverage")
                    panel.get_by_role("button",name="Export guest history (CSV)").click()
                    expect(panel.get_by_text("Guest history exported.",exact=False)).to_be_visible()
                    page.locator("#peopleFilterStatus").select_option("pending")
                    expect(page.locator("#peopleStatus")).to_have_text("1 matching entries · Showing 1–1")
                    expect(page.locator(".people-record summary")).to_contain_text("Synthetic Pending Applicant")
                    page.locator("#peopleFilterStatus").select_option("all")
                    expect(page.locator("#peopleStatus")).to_have_text("2 matching entries · Showing 1–2")
                    page.locator("#peopleQuery").fill("qa-approved")
                    page.locator("#peopleFilter button").click()
                    expect(page.locator("#peopleStatus")).to_have_text("1 matching entries · Showing 1–1")
                    page.locator("#peopleQuery").fill("")
                    page.locator("#peopleFilter button").click()
                    expect(page.locator("#peopleStatus")).to_have_text("2 matching entries · Showing 1–2")
                if path=="/admin/operations":
                    if width in LANDSCAPE_PHONE_WIDTHS:
                        assert page.locator('.ops-toolbar').evaluate(
                            "el => getComputedStyle(el).position === 'static'"
                        ), "Landscape filter toolbar must scroll with the page"
                    # Exercise every tab in the synthetic populated view.
                    for tab in page.locator("[data-tab]").all():tab.click()
                    page.locator('[data-tab="tickets"]').click()
                # Only assign a passing contract after every interaction below has passed.
                if path.startswith("/admin"):
                    menu=page.locator("[data-admin-directory]")
                    trigger=menu.locator(":scope > summary")
                    if width in LANDSCAPE_PHONE_WIDTHS:
                        trigger.tap(timeout=5000)
                    else:
                        trigger.click()
                    dialog=page.locator("[data-admin-sidebar-dialog][open]")
                    dialog.wait_for(state="visible",timeout=4000)
                    search=dialog.locator("[data-admin-nav-search]")
                    search.wait_for(state="visible",timeout=4000)
                    panel=dialog.locator(".admin-sidebar-panel")
                    box=panel.bounding_box()
                    assert box and box["x"]>=-2 and box["x"]+box["width"]<=width+2, "Sidebar extends beyond viewport"
                    assert box["y"]<=2 and box["y"]+box["height"]>=height-2, "Drawer clipped vertically by header"
                    # Geometry alone previously passed even when Safari clipped the
                    # panel to the masthead. Hit-test the actual visible lower panel.
                    assert panel.evaluate("""(el) => {
                      const b=el.getBoundingClientRect();
                      return el.contains(document.elementFromPoint(b.left+b.width/2,b.bottom-12));
                    }"""), "Lower drawer obscured by document content"
                    assert dialog.evaluate("(el) => el.matches(':modal')"), "Admin menu must use modal top layer"
                    # The backdrop/inert page must be the actual browser modal,
                    # not a visual overlay that lets pointer/keyboard input leak.
                    assert page.evaluate("""() => {
                      const active=document.activeElement;
                      const modal=document.querySelector('[data-admin-sidebar-dialog][open]');
                      return modal && modal.matches(':modal') && modal.contains(active);
                    }"""), "Modal did not take keyboard focus"
                    if width <= 600:
                        assert box["width"] >= width-2, "Phone drawer does not fill viewport"
                    assert page.evaluate("document.documentElement.classList.contains('admin-drawer-open')"), "Page scroll not locked"
                    close=dialog.locator("[data-admin-nav-close]")
                    expect(close).to_be_focused()
                    assert close.evaluate("""(el) => {
                      const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
                      return b.height>=44 && b.width>=44 && el.contains(hit);
                    }"""), "Close control obscured or too small"
                    # Attempt to focus the underlying trigger; the native modal
                    # must keep focus inside and prevent background interaction.
                    trigger.evaluate("(el) => el.focus()")
                    assert dialog.evaluate("(el) => el.contains(document.activeElement)"), "Background is not inert"
                    if output and width in LANDSCAPE_PHONE_WIDTHS:
                        page.screenshot(path=str(output/(path.strip("/").replace("/","-")+f"-menu-{width}x{height}.png")),animations="disabled")
                    search.fill("passport health")
                    dialog.locator('nav a[href="/admin/passport-health"]').wait_for(state="visible")
                    assert not dialog.locator('nav a[href="/admin/waivers"]').is_visible(), "Sidebar search did not hide unrelated links"
                    search.fill("no-matching-page-qa")
                    expect(dialog.locator("[data-admin-nav-count]")).to_contain_text("No matching",timeout=4000)
                    search.fill("")
                    group=dialog.locator("[data-admin-nav-group]").first
                    group.locator(":scope > summary").click()
                    assert group.get_attribute("open") is None, "Category failed to collapse"
                    group.locator(":scope > summary").click()
                    assert group.get_attribute("open") is not None, "Category failed to expand"
                    if width in LANDSCAPE_PHONE_WIDTHS:
                        # Rotate the viewport while the actual drawer is open.
                        # The panel must survive the change, remain scrollable
                        # and return to the original landscape dimensions.
                        for rotated_width,rotated_height in [(height,width),(width,height)]:
                            page.set_viewport_size({"width":rotated_width,"height":rotated_height})
                            expect(dialog).to_be_visible()
                            rotated_box=panel.bounding_box()
                            assert rotated_box and rotated_box["y"]<=2 and rotated_box["y"]+rotated_box["height"]>=rotated_height-2, f"Drawer clipped during rotation at {rotated_width}x{rotated_height}"
                            assert panel.evaluate("""(el) => {
                              const b=el.getBoundingClientRect();
                              return el.contains(document.elementFromPoint(b.left+b.width/2,b.bottom-12));
                            }"""), f"Drawer obscured during rotation at {rotated_width}x{rotated_height}"
                            assert dialog.evaluate("(el) => el.matches(':modal')"), "Modal lost on rotation"
                            assert page.evaluate("document.documentElement.classList.contains('admin-drawer-open')"), "Scroll lock lost on rotation"
                    # Expand all categories, scroll to the real last item and
                    # ensure it is actually reachable through the viewport.
                    dialog.locator("[data-admin-nav-group]").evaluate_all("(groups) => groups.forEach(g => g.open=true)")
                    # Every declared destination must be reachable, not merely
                    # present in the DOM. Check each link at its actual hit point
                    # after scrolling it into the panel's visible area.
                    unreachable=dialog.locator("nav a").evaluate_all("""(links) => {
                      const failed=[];
                      for (const el of links) {
                        el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
                        const b=el.getBoundingClientRect();
                        const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
                        if (b.width<=0 || b.height<44 || !el.contains(hit)) failed.push(el.getAttribute('href'));
                      }
                      return failed;
                    }""")
                    assert not unreachable, f"Unreachable navigation destinations: {unreachable}"
                    last=dialog.locator("nav a").last
                    last.scroll_into_view_if_needed()
                    assert last.evaluate("""(el) => {
                      const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
                      return el.contains(hit);
                    }"""), "Last navigation item is not reachable"
                    search.focus()
                    search.press("Escape")
                    expect(dialog).to_have_count(0)
                    assert menu.get_attribute("open") is None, "Escape failed to close sidebar"
                    expect(trigger).to_be_focused()
                    assert not page.evaluate("document.documentElement.classList.contains('admin-drawer-open')"), "Scroll lock not restored"
                    trigger.click()
                    if width in LANDSCAPE_PHONE_WIDTHS:
                        close.tap(timeout=5000)
                    else:
                        close.click()
                    expect(dialog).to_have_count(0)
                    assert menu.get_attribute("open") is None, "Close failed to close sidebar"
                    expect(trigger).to_be_focused()
                    if width>600:
                        trigger.click()
                        page.mouse.click(width-10,height//2)
                        expect(dialog).to_have_count(0)
                        expect(trigger).to_be_focused()
                    if path=="/admin/operations" and width==320:
                        # The reported failure was on an iPhone-sized operations
                        # screen. Additionally include typical portrait phones without
                        # duplicating the mandatory full landscape route cases.
                        for phone_width,phone_height in [(390,844),(430,932)]:
                            page.set_viewport_size({"width":phone_width,"height":phone_height})
                            trigger.click()
                            dialog.wait_for(state="visible",timeout=4000)
                            actual=dialog.locator(".admin-sidebar-panel")
                            bounds=actual.bounding_box()
                            assert bounds and bounds["y"]<=2 and bounds["y"]+bounds["height"]>=phone_height-2, f"Drawer clipped at {phone_width}x{phone_height}"
                            assert actual.evaluate("""(el) => {
                              const b=el.getBoundingClientRect();
                              return el.contains(document.elementFromPoint(b.left+b.width/2,b.bottom-12));
                            }"""), f"Drawer obscured at {phone_width}x{phone_height}"
                            if output:
                                page.screenshot(path=str(output/f"admin-operations-menu-{phone_width}x{phone_height}.png"),animations="disabled")
                            dialog.locator("[data-admin-nav-close]").click()
                            expect(dialog).to_have_count(0)
                            expect(trigger).to_be_focused()
                        page.set_viewport_size({"width":width,"height":height})
                if path=="/admin/interface-health":
                    expect(page.locator("#health-browser")).to_have_text("Passed",timeout=15000)
                    page.locator("#health-run").click()
                    expect(page.locator("#health-status")).to_have_text(re.compile(r"^Scan complete"),timeout=15000)
                    assert int(page.locator("#health-ok").inner_text())>0
                    assert page.locator('[data-kind="logo"]').count()>=13
                    assert page.locator('[data-kind="wallet-logo"] .health-state').get_attribute("data-state")=="reachable"
                    assert page.locator('[data-kind="logo"] .health-state[data-state="pending"]').count()==0
                    assert not any(method!="GET" for method,_ in health_requests), "Health scan made a non-GET request"
                    assert not any(p in {"/api/admin/create-invites","/api/admin/passport-cohort","/api/admin/request-archive","/api/admin/legacy-migration","/api/admin/community-launch","/api/check-in","/api/bar"} for _,p in health_requests), "Health scan attempted a protected action"
                    page.locator("#health-filter").fill("Passport")
                    assert page.locator('[data-health-row]:visible').count()>0
                    page.locator("#health-filter").fill("")
                geometry=page.evaluate("""() => {
                  const visible=e=>{
                    // Native closed disclosure descendants can retain stale rectangles
                    // although they are neither painted nor interactive. Test the summary
                    // itself and all controls actually exposed to the operator.
                    for(let node=e;node;node=node.parentElement){
                      if(node.hidden)return false;
                      if(node.matches('details:not([open])')){
                        const summary=[...node.children].find(child=>child.tagName==='SUMMARY');
                        if(!summary||!summary.contains(e))return false;
                      }
                    }
                    const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                    return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.visibility!=='collapse'&&s.display!=='none';
                  };
                  const controls=[...document.querySelectorAll('main button, main .actions>a,main a.button')].filter(visible);
                  const pairs=[];
                  for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
                    const a=controls[i].getBoundingClientRect(),b=controls[j].getBoundingClientRect();
                    const vertical=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
                    const hgap=Math.max(a.left,b.left)-Math.min(a.right,b.right);
                    if(vertical>10&&hgap<6&&!controls[i].contains(controls[j])&&!controls[j].contains(controls[i]))pairs.push([controls[i].innerText,controls[j].innerText]);
                  }
                  return {overflow:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),
                    controls:controls.length,cramped:pairs,short:controls.filter(e=>e.getBoundingClientRect().height<40).map(e=>e.innerText),
                    missingMenu:location.pathname.startsWith('/admin')&&!document.querySelector('[aria-label="Master admin pages"]')};
                }""")
                row={"path":path,"width":width,"height":height,"menuChecks":menu_contract(path,width),**geometry,"errors":errors.copy()}
                if output:page.screenshot(path=str(output/(path.strip("/").replace("/","-")+"-"+str(width)+".png")),full_page=False,animations="disabled")
                results.append(row)
                # Main controls: visible, non-overlapping, no unhandled page errors or document overflow.
                if row["overflow"]>2 or row["cramped"] or row["short"] or row["errors"] or row["missingMenu"]:
                    failures.append(row)
            except Exception as exc:
                failures.append({"path":path,"width":width,"height":height,"error":str(exc)})
                # Never relabel the crashed case as passed. Restart the browser for
                # subsequent cases to collect independent evidence rather than a cascade.
                if browser is not None:
                    try: browser.close()
                    except Exception: pass
                    browser = None
            finally:
                if context is not None:
                    try: context.close()
                    except Exception: pass
        if browser is not None:
            browser.close()
            browser = None
        print(f"Audited {len(all_paths)} routes at {width}px",flush=True)
    report={"schemaVersion":SCHEMA_VERSION,"engine":engine,"sha":os.environ.get("QA_TARGET_SHA") or os.environ.get("GITHUB_SHA"),"cases":len(results),"expectedCases":len(all_paths)*len(VIEWPORTS),"results":results,"failures":failures}
    if output:(output/"report.json").write_text(json.dumps(report,indent=2))
    for row in failures:
        description=f"{engine} · {row['path']} · {row['width']}px: "+json.dumps({k:v for k,v in row.items() if k not in {"path","width","controls"} and v},ensure_ascii=False)
        escaped=description[:800].replace("%","%25").replace("\r","%0D").replace("\n","%0A")
        print("::error title=Admin interface QA::ADMIN_INTERFACE_QA: "+escaped,flush=True)
    print(json.dumps({"engine":engine,"cases":len(results),"failures":failures},indent=2))
    if failures or len(results)!=len(all_paths)*len(VIEWPORTS):raise SystemExit(1)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser",choices=["chromium","webkit"],default="chromium")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    if args.output:args.output.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as p:
        engine=getattr(p,args.browser)
        options={"headless":True}
        if args.browser=="chromium" and not Path(engine.executable_path).exists() and shutil.which("chromium"):
            options["executable_path"]=shutil.which("chromium")
        audit(engine,options,args.output,args.browser)

