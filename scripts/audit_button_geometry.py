#!/usr/bin/env python3
"""Read-only button geometry audit of every static HTML template and known synthetic route.
No payment, email, live API, real identity, or state-changing interaction is performed.
"""
import argparse, json, os, threading
from pathlib import Path
from http.server import ThreadingHTTPServer
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import production_visual_qa as qa
import serve_pr_visual_qa as local
from verify_aureva_insights import fixture as insights_fixture
from verify_cycle_financials import fixture as finance_fixture

ROOT = Path(__file__).resolve().parents[1]
DETECTOR = (ROOT / "scripts/button_geometry.js").read_text(encoding="utf-8")
VIEWPORTS = [(320,568),(390,844),(768,1024),(1440,900)]

def inventory():
    cases = [case for suite in qa.SUITES.values() for case in suite]
    cases.append(qa.Case("cycle-finance-auth","/admin/financials","plain","#realm-comparison .realm-finance"))
    cases.append(qa.Case("aureva-insights-auth","/admin/aureva-insights","plain","#roster-list .vip-guest"))
    cases.append(qa.Case("wallet-auth","/wallet/","passport","#tickets article"))
    cases.append(qa.Case("passport-vip-preview","/passport?vipPreview=1","plain","[data-demo-master]"))
    cases += [qa.Case("passport-"+state, "/passport", "passport-"+state, "#account:not([hidden])")
              for state in ("redeemed-locked","redeemed-eligible","purchased")]
    routes = {}
    for file in sorted((ROOT / "site").rglob("*.html")):
        rel = file.relative_to(ROOT / "site").as_posix()
        path = "/" if rel=="index.html" else "/" + rel.removesuffix(".html")
        if path.endswith("/index"): path=path.removesuffix("index")
        if path.startswith("/admin-"): path=path.replace("/admin-","/admin/",1)
        routes[path]=rel
    for case in cases:
        path=urlparse(case.path).path
        for prefix,template in (("/apply/","apply.html"),("/public-tickets/","public-tickets.html")):
            if path.startswith(prefix):routes[path]=template
        if path=="/ticket/addons":routes[path]="ticket-addons.html"
    # Every physical template must be represented even if no protected fixture exists.
    tested={routes.get(urlparse(c.path).path) for c in cases}
    for path,rel in routes.items():
        if rel not in tested:
            cases.append(qa.Case("template:"+rel,path,"plain",None))
    return cases,routes

def detector_self_test(browser):
    page=browser.new_page(viewport={"width":320,"height":568})
    page.set_content("""<style>button{display:block;font:16px Arial;height:48px;margin:8px}
    #bad{width:66px;height:80px}#clip{width:30px;white-space:nowrap;overflow:hidden}
    #good{width:260px}#tiny{width:16px;height:16px;padding:0}</style>
    <button id="bad">Open Wild Ones Wallet</button><button id="good">Open Wild Ones Wallet</button>
    <button id="clip">Clipped text</button><button id="tiny">X</button><button hidden>Hidden</button>""")
    report=page.evaluate(DETECTOR)
    by_id=lambda id:{x["code"] for x in report["findings"] if x["selector"]==id}
    assert report["scanned"]==4,report
    assert "label-three-or-more-lines" in by_id("#bad"),report
    assert "label-or-content-overflow" in by_id("#clip"),report
    assert "target-under-24px" in by_id("#tiny"),report
    assert not by_id("#good"),report
    page.close()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--browser",choices=["chromium","webkit"],required=True)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--logo-layout",action="store_true",help="Audit registered logo artwork instead of buttons")
    parser.add_argument("--viewport-group",type=int,choices=range(4),help="One of four logo viewport shards")
    args=parser.parse_args()
    if args.viewport_group is not None and not args.logo_layout:
        parser.error("--viewport-group requires --logo-layout")
    viewports=VIEWPORTS
    if args.logo_layout:
        import logo_layout_audit as logo
        viewports=[v for i,v in enumerate(logo.VIEWPORTS) if args.viewport_group is None or i%4==args.viewport_group]
    cases,routes=inventory()
    local.ROUTES.update(routes)
    server=ThreadingHTTPServer(("127.0.0.1",0),local.Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base=f"http://127.0.0.1:{server.server_port}"
    rows=[]
    try:
        with sync_playwright() as p:
            browser=getattr(p,args.browser).launch()
            if args.logo_layout:logo.self_test(browser)
            else:detector_self_test(browser)
            for width,height in viewports:
                options={"viewport":{"width":width,"height":height},"is_mobile":width<900,"has_touch":width<900,
                         "reduced_motion":"reduce","service_workers":"block"}
                if args.logo_layout:options["device_scale_factor"]=3 if width in (430,440) else 2 if width<900 else 1
                context=browser.new_context(**options)
                for case in cases:
                    page=context.new_page()
                    unmatched=set()
                    def isolate(route):
                        url=urlparse(route.request.url)
                        if url.netloc!=urlparse(base).netloc:
                            route.abort()
                        elif url.path.startswith("/api/"):
                            if url.path=="/api/events" and route.request.method=="GET":
                                route.continue_()
                            else:
                                unmatched.add(route.request.method+" "+url.path)
                                route.fulfill(status=401,content_type="application/json",body='{"authenticated":false,"error":"No synthetic fixture"}')
                        elif route.request.method!="GET":
                            route.abort()
                        else:route.continue_()
                    page.route("**/*",isolate)
                    qa.fixtures(page,case.state)
                    if case.name=="cycle-finance-auth":
                        page.route("**/api/admin/financials",lambda r:qa.fulfill(r,finance_fixture()))
                        page.route("**/api/admin/accounting?view=summary",lambda r:r.fulfill(status=503,content_type="application/json",body='{"locked":true}'))
                    if case.path=="/admin/accounting":
                        page.route("**/api/admin/accounting*",lambda r:r.fulfill(status=503,content_type="application/json",body='{"locked":true,"error":"Accounting is locked."}'))
                    if case.name=="aureva-insights-auth":
                        page.route("**/api/admin/aureva-insights",lambda r:qa.fulfill(r,insights_fixture()))
                    if case.name=="passport-vip-preview":
                        preview=qa.passport_purchase_fixture("purchased")
                        preview["adminVipPreviewAvailable"]=True
                        for entry in preview["realms"]:
                            entry["event"].update(startsAt="2027-01-23T19:00:00-10:00",timezone="Pacific/Honolulu")
                        page.route("**/api/passport",lambda r:qa.fulfill(r,preview))
                    if case.name=="wallet-auth":
                        wallet=json.loads(json.dumps(qa.PASSPORT))
                        for x in wallet["realms"]:
                            x["event"].update(startsAt="2027-01-23T19:00:00-10:00",timezone="Pacific/Honolulu")
                        page.route("**/api/passport",lambda r:qa.fulfill(r,wallet))
                    row={"case":case.name,"path":case.path,"width":width,"browser":args.browser}
                    if args.logo_layout:row["height"]=height
                    try:
                        response=page.goto(base+case.path,wait_until="domcontentloaded",timeout=20000)
                        row["status"]=response.status if response else 0
                        if case.name=="aureva-insights-auth":
                            page.wait_for_selector(case.wait,state="visible",timeout=4000)
                            if urlparse(page.url).path!=case.path or page.locator(".vip-guest").count()!=2:
                                raise AssertionError("Authenticated insights fixture missing")
                        if case.name=="cycle-finance-auth":
                            page.wait_for_selector(case.wait,state="visible",timeout=4000)
                            if urlparse(page.url).path!=case.path or page.locator(".realm-finance").count()!=4:
                                raise AssertionError("Missing Four Realms finance fixture")
                            page.locator(".realm-budget").evaluate_all("items=>items.forEach(d=>d.open=true)")
                        if case.name=="passport-vip-preview":
                            page.wait_for_selector(case.wait,state="visible",timeout=4000)
                            page.wait_for_selector("[data-demo-wallet-pass]",state="visible",timeout=4000)
                            page.evaluate("document.fonts.ready")
                            geometry=page.evaluate("""() => {
                              const seals=[...document.querySelectorAll(\'[data-demo-ticket] .vip-credential-seal,[data-demo-wallet-pass] .vip-credential-seal\')];
                              const gaps=seals.map(seal=>{const r=seal.querySelector(\'.vip-seal-realm\').getBoundingClientRect();const t=seal.querySelector(\'.vip-seal-tier\').getBoundingClientRect();const s=seal.getBoundingClientRect();const parent=seal.closest(\'article\').getBoundingClientRect();return {gap:t.left-r.right,verticalOverlap:Math.min(t.bottom,r.bottom)-Math.max(t.top,r.top),clipped:t.right>s.right+1||r.left<s.left-1||s.left<parent.left-1||s.right>parent.right+1}});
                              return {gaps,realms:document.querySelectorAll(\'[data-demo-ticket]\').length,wallets:document.querySelectorAll(\'[data-demo-wallet-pass]\').length,scenes:[...new Set([...document.querySelectorAll(\'[data-demo-ticket]\')].map(e=>getComputedStyle(e).backgroundImage))].length,actualProgress:document.querySelector(\'#cycleFraction\').textContent,actualLinks:document.querySelectorAll(\'[data-demo-wallet-pass] a,[data-demo-wallet-pass] button,[data-demo-ticket] a[href*=token]\').length};
                            }""")
                            row["vipPreviewGeometry"]=geometry
                            if geometry["realms"]!=4 or geometry["wallets"]!=4 or geometry["scenes"]!=4 or len(geometry["gaps"])!=8 or geometry["actualProgress"]!="0 / 4" or geometry["actualLinks"] or any(v["gap"]<6 or v["verticalOverlap"]<=0 or v["clipped"] for v in geometry["gaps"]):
                                raise AssertionError("VIP seal spacing, clipping, realm palette or non-issued mockup invariant failed: "+str(geometry))
                            # Every demo can open and flip the display-only credential.
                            # No QR/token, native Wallet action or real benefit can enter this dialog.
                            signature_results=[]
                            for control in page.locator("[data-demo-ticket] [data-vip-signature-open]").all():
                                control.click()
                                dialog=page.locator("dialog.vip-signature-dialog[open]")
                                dialog.wait_for(state="visible",timeout=4000)
                                assert dialog.locator(".vip-signature-front").get_attribute("aria-hidden")=="false"
                                assert "VIP PASS · DEMO" in dialog.inner_text()
                                flip=dialog.locator(".vip-signature-flip")
                                flip.click()
                                assert flip.get_attribute("aria-pressed")=="true"
                                assert dialog.locator(".vip-signature-back").get_attribute("aria-hidden")=="false"
                                assert dialog.locator(".vip-signature-front").get_attribute("aria-hidden")=="true"
                                assert "Sample drink package" in dialog.inner_text() and "Sample Late Checkout" in dialog.inner_text()
                                assert dialog.locator("a,form,input,.qr,[src*=token],[href*=token]").count()==0
                                bounds=dialog.bounding_box()
                                assert bounds and bounds["width"]<=width and bounds["x"]>=0
                                assert flip.bounding_box()["height"]>=44
                                assert dialog.locator(".vip-signature-rotor").evaluate("e=>getComputedStyle(e).transform")=="none"
                                flip.click()
                                assert flip.get_attribute("aria-pressed")=="false"
                                page.keyboard.press("Escape")
                                assert dialog.count()==0
                                assert control.evaluate("e=>document.activeElement===e")
                                signature_results.append(True)
                            assert len(signature_results)==4
                            assert page.locator("#cycleFraction").inner_text()=="0 / 4"
                            assert page.locator("[data-demo-wallet-pass] [data-vip-signature-open]").count()==0
                            # Also exercise the motion-enabled variant. Verify the foil
                            # is animated and the rotor actually turns, not just its text.
                            page.emulate_media(reduced_motion="no-preference")
                            try:
                                page.locator("[data-demo-ticket] [data-vip-signature-open]").first.click()
                                dialog=page.locator("dialog.vip-signature-dialog[open]")
                                dialog.wait_for(state="visible",timeout=4000)
                                foil=dialog.locator(".vip-signature-front .vip-ticket-foil")
                                assert foil.evaluate("e=>getComputedStyle(e,'::before').animationName")=="vip-foil-reveal"
                                dialog.locator(".vip-signature-flip").click()
                                page.wait_for_timeout(700)
                                assert dialog.locator(".vip-signature-rotor").evaluate("e=>getComputedStyle(e).transform")!="none"
                                assert dialog.locator(".vip-signature-back").get_attribute("aria-hidden")=="false"
                                dialog.locator(".vip-signature-close").click()
                                assert dialog.count()==0
                            finally:
                                page.emulate_media(reduced_motion="reduce")
                            row["vipSignatureFlip"]={"tested":len(signature_results),"reducedMotion":True,"animatedFoilAndRotation":True,"actualProgressUnchanged":True}

                        if case.wait:
                            try:page.wait_for_selector(case.wait,state="visible",timeout=4000)
                            except Exception:row["coverageNote"]="Expected fixture state did not render; only visible controls were inspected."
                        page.wait_for_timeout(250)
                        page.evaluate("Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,1500))])")
                        if args.logo_layout:
                            proof=args.output.parent/"screenshots"/f"{width}x{height}-{len(rows)}.png"
                            row.update(logo.scan(page,proof))
                            if abs(row["viewport"]["width"]-width)>2:
                                row["scanError"]="CSS viewport does not match requested width"
                        else:row.update(page.evaluate(DETECTOR))
                        if unmatched:row["unmatchedFixtureEndpoints"]=sorted(unmatched)
                        if case.name.startswith("template:"):
                            row["coverageNote"]="Static template initial state only; authenticated/generated states require their own fixtures."
                    except Exception as exc:
                        row["scanError"]=str(exc)[:500]
                    rows.append(row)
                    page.close()
                context.close()
            browser.close()
    finally:
        server.shutdown();server.server_close()
    expected=len(cases)*len(viewports)
    report={"browser":args.browser,"expectedCases":expected,"cases":rows,
            "staticTemplates":sorted(set(routes.values())),
            "limitations":"Server-generated pages and unexercised interactive states are not claimed as covered. Two-line labels and compact controls require review; geometry findings are diagnostic until reviewed."}
    if args.logo_layout:
        report["limitations"]="Registered rendered image logos on static templates and synthetic fixture states; unexercised interactive states, CSS backgrounds, email clients and native Wallet surfaces are outside this layout scan."
        report["viewports"]=viewports
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(report,indent=2),encoding="utf-8")
    if args.logo_layout:
        findings=[(r["path"],r["width"],r["height"],f) for r in rows for f in r.get("findings",[])]
        errors=[r for r in rows if r.get("scanError") or r.get("status",0)>=400]
        scanned=sum(r.get("scanned",0) for r in rows)
        summary=f"{args.browser}: {len(rows)}/{expected} route/state/viewport scans; {scanned} logo instances; {len(findings)} clipping/distortion or unverifiable geometry findings; {len(errors)} scan errors."
        print(summary)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as stream:
                stream.write("## Rendered logo layout audit\n\n"+summary+"\n\nSee JSON findings and failure screenshots.\n")
        if findings:print(json.dumps(findings[:15],indent=2))
        if errors:print(json.dumps(errors[:6],indent=2))
        return int(len(rows)!=expected or not scanned or bool(findings) or bool(errors))
    counts={k:sum(1 for row in rows for f in row.get("findings",[]) if f["severity"]==k) for k in ("high","review")}
    errors=[r for r in rows if r.get("scanError") or r.get("status",0)>=400]
    incomplete=[r for r in rows if r.get("coverageNote") or r.get("unmatchedFixtureEndpoints")]
    summary=f"{args.browser}: {len(rows)}/{expected} pages/states/viewports; {sum(r.get('scanned',0) for r in rows)} controls; {counts['high']} high-priority and {counts['review']} review findings; {len(incomplete)} limited-coverage cases."
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as stream:
            stream.write("## Button geometry audit\n\n"+summary+"\n\nSee the JSON artifact for exact route, selector, dimensions, wrapping and coverage notes.\n")
    if counts["high"]:print(f"::warning::Button geometry audit found {counts['high']} high-priority findings; inspect the JSON artifact.")
    if errors:print(json.dumps(errors[:6],indent=2))
    return int(len(rows)!=expected or bool(errors))

if __name__=="__main__":raise SystemExit(main())

