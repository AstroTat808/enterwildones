"""Rendered logo QA helpers shared with the isolated static-template browser audit."""
import json
from pathlib import Path
from time import monotonic

ROOT = Path(__file__).resolve().parents[1]
DETECTOR = (ROOT / "scripts/logo_layout.js").read_text(encoding="utf-8")
PATHS = [a["path"] for a in json.loads((ROOT / "scripts/logo-integrity-manifest.json").read_text())["assets"]
         if a["kind"] == "public" and a["padding"] > 0]
# Both engines use identical widths, including landscape and both sides of the
# 850px/900px navigation breakpoints. Heights are CSS pixels, not device pixels.
VIEWPORTS = [(320,568),(350,640),(351,640),(375,667),(390,844),(430,932),(431,932),(440,956),
             (600,960),(667,375),(768,1024),(844,390),(850,600),(851,600),(900,650),(901,650),(1024,768),
             (1366,768),(1440,1000),(1920,1080)]

def wait_for_compact_masthead(page, timeout_ms=4000):
    """Poll the real DOM using direct browser evaluation, not eval-based predicates.
    Keep the production CSP intact; both physical scroll position and compact
    class must be observed. A genuine failure remains a blocking audit error.
    """
    deadline = monotonic() + timeout_ms / 1000
    while monotonic() < deadline:
        state = page.evaluate("""() => {
            const root=document.scrollingElement || document.documentElement;
            return {top:Math.max(window.scrollY||0,root.scrollTop||0,document.body.scrollTop||0),
                    compact:document.body.classList.contains('masthead-scrolled')};
        }""")
        if state["top"] > 72 and state["compact"]:
            return
        page.wait_for_timeout(50)
    raise AssertionError("Physical scroll did not activate compact masthead within 4 seconds")

def self_test(browser):
    page = browser.new_page(viewport={"width":320,"height":568})
    # Synthetic art includes clear margins: cropping only the transparent border
    # is allowed, while cutting actual artwork must fail.
    svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect x="20" y="20" width="60" height="60" fill="gold"/></svg>'
    page.route("http://logo-fixture.test/**", lambda r: r.fulfill(
        status=200, content_type="image/svg+xml" if r.request.url.endswith(".svg") else "text/html",
        body=svg if r.request.url.endswith(".svg") else '<html></html>'))
    page.goto("http://logo-fixture.test/")
    page.set_content("""<style>
    img{display:block;width:100px;height:100px;object-fit:contain}
    #crop{height:50px;object-fit:cover}
    #stretch{height:50px;object-fit:fill}
    #rounded{border-radius:50%;width:60px;height:60px;object-fit:cover;transform:scale(1.2)}
    .clip{height:65px;overflow:hidden}
    .transparent-only{height:85px;overflow:hidden}
    </style>
    <img id="good" src="/art.svg"><img id="crop" src="/art.svg">
    <img id="stretch" src="/art.svg"><div class="clip"><img id="ancestor" src="/art.svg"></div>
    <div class="transparent-only"><img id="clear" src="/art.svg"></div>
    <img id="offscreen" src="/art.svg" style="position:absolute;left:275px;top:0">
    <img id="hidden" src="/art.svg" hidden style="display:none">
    <div style="width:100px;height:100px;overflow:hidden;border-radius:50%"><img id="circle" src="/art.svg" style="transform:scale(1.5)"></div>
    <img id="masked" src="/art.svg" style="clip-path:inset(0 0 30% 0)">
    """)
    report = page.evaluate(DETECTOR, {"paths":["/art.svg"]})
    by_id = lambda id: {x["code"] for x in report["findings"] if x["selector"] == id}
    assert report["scanned"] == 8, report
    assert "object-crop" in by_id("#crop"), report
    assert "distortion" in by_id("#stretch"), report
    assert "ancestor-crop" in by_id("#ancestor"), report
    assert "viewport-crop" in by_id("#offscreen"), report
    assert "rounded-crop" in by_id("#circle"), report
    assert "unverified-mask" in by_id("#masked"), report
    assert not by_id("#good") and not by_id("#clear") and not by_id("#hidden"), report
    # Exercise the actual polling mechanism with a restrictive, production-like
    # script policy. A same-origin script responds to physical scrolling. Do
    # not use bypass_csp or change the production policy to satisfy the test.
    def compact_fixture(route):
        if route.request.url.endswith("/compact.js"):
            route.fulfill(status=200,content_type="application/javascript",
                          body="addEventListener('scroll',()=>document.body.classList.toggle('masthead-scrolled',scrollY>72),{passive:true});")
        else:
            route.fulfill(status=200,content_type="text/html",
                          headers={"Content-Security-Policy":"script-src 'self'"},
                          body='<html><body><div style="height:1400px"></div><script src="/compact.js"></script></body></html>')
    page.route("http://logo-fixture.test/compact*",compact_fixture)
    page.goto("http://logo-fixture.test/compact")
    assert not page.evaluate("document.body.classList.contains('masthead-scrolled')")
    page.evaluate("window.scrollTo(0,180)")
    wait_for_compact_masthead(page)
    page.evaluate("window.scrollTo(0,0)")
    page.locator("body:not(.masthead-scrolled)").wait_for(state="attached",timeout=4000)
    # Ensure a missing compact state still fails rather than silently passing.
    try:
        wait_for_compact_masthead(page,timeout_ms=150)
    except AssertionError:
        pass
    else:
        raise AssertionError("Compact masthead audit accepted an unscrolled page")
    page.close()

def scan(page, evidence):
    initial = page.evaluate(DETECTOR, {"paths":PATHS})
    result = {"viewport":initial["viewport"],"scanned":initial["scanned"],"logos":initial["logos"],"excluded":initial["excluded"],
              "findings":[dict(f,phase="initial") for f in initial["findings"]]}
    if initial["findings"]:
        evidence.parent.mkdir(parents=True,exist_ok=True)
        initial_path=evidence.with_name(evidence.stem+"-initial.png")
        page.screenshot(path=str(initial_path),animations="disabled",full_page=False)
        result["initialScreenshot"]=initial_path.name
    # Check the real scroll-triggered compact masthead as well as the initial
    # header. Other page artwork is not re-evaluated at an arbitrary scroll offset.
    if page.evaluate("document.body.classList.contains('wo-guest-masthead') && document.documentElement.scrollHeight > innerHeight+100"):
        page.evaluate("window.scrollTo(0, 180)")
        wait_for_compact_masthead(page)
        compact=page.evaluate(DETECTOR, {"paths":PATHS,"headerOnly":True})
        if compact["findings"]:
            evidence.parent.mkdir(parents=True,exist_ok=True)
            compact_path=evidence.with_name(evidence.stem+"-compact.png")
            page.screenshot(path=str(compact_path),animations="disabled",full_page=False)
            result["compactScreenshot"]=compact_path.name
        result["compact"]=compact
        result["scanned"]+=compact["scanned"]
        result["findings"] += [dict(f,phase="compact") for f in compact["findings"]]
    return result
