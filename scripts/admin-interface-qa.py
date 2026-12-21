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
from production_visual_qa import ADMIN_APPS, REALMS, OPS, OVERVIEW, PACKAGES, READINESS, fulfill

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
ORIGIN = "https://enterwildones.com"
STATIC_CSP = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'"

def audit(browser_type, options, output, engine):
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
    for width,height in [(320,568),(768,1024),(1440,1000)]:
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
                rec=rendered[path];return route.fulfill(status=200,headers=rec["headers"],body=rec["html"])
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
                    browser = browser_type.launch(**options)
                context = browser.new_context(viewport={"width":width,"height":height},device_scale_factor=1, service_workers="block")
                context.route("**/*",mock)
                page = context.new_page()
                page.on("pageerror",lambda exc:errors.append(str(exc)))
                page.goto(ORIGIN+path,wait_until="networkidle",timeout=15000)
                page.locator("h1:visible").first.wait_for(state="visible",timeout=5000)
                if path=="/admin/operations":
                    # Exercise every tab in the synthetic populated view.
                    for tab in page.locator("[data-tab]").all():tab.click()
                    page.locator('[data-tab="tickets"]').click()
                if path.startswith("/admin"):
                    menu=page.locator("[data-admin-directory]")
                    trigger=menu.locator(":scope > summary")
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
                    assert page.evaluate("document.documentElement.classList.contains('admin-drawer-open')"), "Page scroll not locked"
                    close=dialog.locator("[data-admin-nav-close]")
                    expect(close).to_be_focused()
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
                    # Expand all categories, scroll to the real last item and
                    # ensure it is actually reachable through the viewport.
                    dialog.locator("[data-admin-nav-group]").evaluate_all("(groups) => groups.forEach(g => g.open=true)")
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
                    dialog.locator("[data-admin-nav-close]").click()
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
                        # screen. Include typical phones and a short landscape
                        # viewport without changing the full route inventory.
                        for phone_width,phone_height in [(390,844),(430,932),(844,390)]:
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
                row={"path":path,"width":width,**geometry,"errors":errors.copy()}
                if output:page.screenshot(path=str(output/(path.strip("/").replace("/","-")+"-"+str(width)+".png")),full_page=False,animations="disabled")
                results.append(row)
                # Main controls: visible, non-overlapping, no unhandled page errors or document overflow.
                if row["overflow"]>2 or row["cramped"] or row["short"] or row["errors"] or row["missingMenu"]:
                    failures.append(row)
            except Exception as exc:
                failures.append({"path":path,"width":width,"error":str(exc)})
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
    report={"engine":engine,"sha":os.environ.get("QA_TARGET_SHA") or os.environ.get("GITHUB_SHA"),"cases":len(results),"expectedCases":len(all_paths)*3,"results":results,"failures":failures}
    if output:(output/"report.json").write_text(json.dumps(report,indent=2))
    for row in failures:
        description=f"{engine} · {row['path']} · {row['width']}px: "+json.dumps({k:v for k,v in row.items() if k not in {"path","width","controls"} and v},ensure_ascii=False)
        escaped=description[:800].replace("%","%25").replace("\r","%0D").replace("\n","%0A")
        print("::error title=Admin interface QA::ADMIN_INTERFACE_QA: "+escaped,flush=True)
    print(json.dumps({"engine":engine,"cases":len(results),"failures":failures},indent=2))
    if failures or len(results)!=len(all_paths)*3:raise SystemExit(1)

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
