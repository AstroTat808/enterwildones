#!/usr/bin/env python3
"""Validate WebKit cleanup watchdog and non-weakened interactive masthead contract."""
import runpy
import json
import subprocess
import unittest
from unittest.mock import MagicMock, patch
from pathlib import Path
from tempfile import TemporaryDirectory

SRC = Path(__file__).resolve().with_name("production_visual_qa.py")
AUDIT = runpy.run_path(str(SRC))


class WebKitCleanups(unittest.TestCase):
    def test_admin_modal_requires_visible_panel_link_and_focus_restoration(self):
        for panel_ok, link_ok, restored in [(False,True,True),(True,False,True),
                                             (True,True,False),(True,True,True)]:
            with self.subTest(panel=panel_ok, link=link_ok, restored=restored):
                page = MagicMock()
                summary, directory, modal = MagicMock(), MagicMock(), MagicMock()
                summary.count.return_value = 1
                summary.first = summary
                directory.first = directory
                directory.get_attribute.return_value = ""
                page.evaluate.return_value = True
                page.locator.side_effect = {
                    "details.mobile-menu summary": summary,
                    "details.mobile-menu": directory,
                    "dialog[data-admin-sidebar-dialog][open]": modal,
                }.__getitem__
                summary.evaluate.side_effect = [panel_ok, restored]
                modal.locator.return_value.first.evaluate.return_value = link_ok
                with patch.dict(AUDIT["mobile_menu"].__globals__, {"touch_menu_control": MagicMock()}) as env:
                    result = AUDIT["mobile_menu"](page,430,"webkit")
                    self.assertEqual(result, panel_ok and link_ok and restored)
                    self.assertEqual(env["touch_menu_control"].call_count, 2 if panel_ok and link_ok else 1)
                if panel_ok and link_ok:
                    modal.wait_for.assert_called_with(state="detached",timeout=4000)

    def test_launch_sigsegv_retries_once_with_identical_options(self):
        launch = AUDIT["launch_browser"]
        crash = type("TargetClosedError", (Exception,), {})(
            "BrowserType.launch: closed\n<process did exit: exitCode=null, signal=SIGSEGV>")
        engine = MagicMock()
        engine.launch.side_effect = [crash, "browser", crash]
        with patch.dict(launch.__globals__, {"_startup_retry_used":False}), patch("time.sleep"):
            self.assertEqual(launch(engine,headless=True),"browser")
            self.assertEqual(engine.launch.call_args_list[0],engine.launch.call_args_list[1])
            with self.assertRaises(type(crash)):
                launch(engine)
            self.assertEqual(engine.launch.call_count,3)

    def test_repeated_launch_crash_fails_and_unrelated_errors_never_retry(self):
        launch = AUDIT["launch_browser"]
        closed = type("TargetClosedError", (Exception,), {})
        signature = "<process did exit: exitCode=null, signal=SIGSEGV>"
        for error, attempts in [(closed("BrowserType.launch: "+signature),2),
                                (closed("Page.goto: "+signature),1),
                                (closed("BrowserType.launch: timeout"),1),
                                (AssertionError("BrowserType.launch: "+signature),1),
                                (RuntimeError("visual mismatch"),1)]:
            engine = MagicMock()
            engine.launch.side_effect = error
            with patch.dict(launch.__globals__, {"_startup_retry_used":False}), patch("time.sleep"):
                with self.assertRaises(type(error)):
                    launch(engine)
                self.assertEqual(engine.launch.call_count,attempts)

    def test_menu_scroll_requires_visible_hit_without_stability_wait(self):
        control = MagicMock()
        control.evaluate.return_value = False
        self.assertFalse(AUDIT["scroll_menu_control"](control))
        script = control.evaluate.call_args.args[0]
        self.assertIn("behavior:'instant'",script)
        self.assertIn("document.elementFromPoint",script)
        self.assertIn("dialog:modal",script)
        control.scroll_into_view_if_needed.assert_not_called()

    def test_webkit_cleanup_success_path(self):
        with TemporaryDirectory() as root:
            calls = []
            AUDIT["guarded_browser_cleanup"](
                lambda: calls.append("closed"), Path(root), "sample-case", "webkit"
            )
            self.assertEqual(calls, ["closed"])
            self.assertFalse((Path(root)/"cleanup-timeout.json").exists())

    def test_chromium_cleanup_path_unchanged(self):
        with TemporaryDirectory() as root:
            calls = []
            AUDIT["guarded_browser_cleanup"](
                lambda: calls.append("closed"), Path(root), "sample-case", "chromium"
            )
            self.assertEqual(calls, ["closed"])

    def test_touch_only_mobile_webkit_scroll_avoids_mouse_wheel(self):
        class TouchOnlyPage:
            def __init__(self):
                self.position = 0
                self.mouse = self

            def wheel(self, *args):
                raise AssertionError("Mouse.wheel must never run in mobile WebKit")

            def evaluate(self, expression, *args):
                if expression.startswith("top=>"):
                    self.position = int(args[0])
                if expression == "window.scrollY":
                    return self.position

            def wait_for_timeout(self, milliseconds):
                pass

        for width in (320, 390, 430, 768):
            with self.subTest(width=width):
                page = TouchOnlyPage()
                offset = AUDIT["scroll_guest_masthead"](page, "webkit", width, 1800)
                self.assertGreater(offset, 72)
                self.assertEqual(offset, page.position)

    def test_desktop_wheel_falls_back_to_real_scroll_when_needed(self):
        class DesktopPage:
            def __init__(self):
                self.mouse = self
                self.position = 0
                self.wheel_calls = 0

            def wheel(self, dx, dy):
                self.wheel_calls += 1

            def evaluate(self, expression, *args):
                if expression.startswith("top=>"):
                    self.position = int(args[0])
                if expression == "window.scrollY":
                    return self.position

            def wait_for_timeout(self, milliseconds):
                pass

        page = DesktopPage()
        offset = AUDIT["scroll_guest_masthead"](page, "webkit", 1024, 1800)
        self.assertEqual(page.wheel_calls, 1)
        self.assertGreater(offset, 72)

    def test_guest_masthead_recovers_from_suppressed_mobile_webkit_scroll_events(self):
        source = (SRC.parents[1] / "site/assets/js/branding.js").read_text(encoding="utf-8")
        self.assertIn("window.addEventListener('scroll',schedule,{passive:true})", source)
        self.assertIn("document.addEventListener('scroll',schedule,{passive:true,capture:true})", source)
        self.assertIn("document.scrollingElement||document.documentElement", source)
        self.assertIn("window.scrollY||0", source)
        self.assertIn("setInterval(()=>{if(!document.hidden)apply();},250)", source)
        self.assertIn("document.body.classList.contains('masthead-scrolled')!==compact", source)
        self.assertIn("window.addEventListener('pagehide',()=>clearInterval(recovery)", source)
        self.assertIn("if(top>2)observedPhysicalScroll=true", source)
        self.assertIn("if(!observedPhysicalScroll && !compact)return", source)
        self.assertIn("if(top<=2)observedPhysicalScroll=false", source)

    def test_masthead_measurement_waits_for_delayed_stylesheets(self):
        page = MagicMock()
        page.evaluate.side_effect = [False, False, True]
        AUDIT["wait_for_guest_masthead_styles"](page)
        self.assertEqual(page.evaluate.call_count, 3)
        self.assertEqual(page.wait_for_timeout.call_count, 2)
        expression = page.evaluate.call_args.args[0]
        self.assertIn("canonical.sheet.cssRules.length > 0", expression)
        self.assertIn("sheets.every(link => !!link.sheet && !link.sheet.disabled)", expression)

    def test_masthead_missing_stylesheet_fails_closed(self):
        page = MagicMock()
        page.evaluate.return_value = False
        with self.assertRaisesRegex(RuntimeError, "stylesheets did not load"):
            AUDIT["wait_for_guest_masthead_styles"](page)
        self.assertEqual(page.evaluate.call_count, 100)
        self.assertEqual(page.wait_for_timeout.call_count, 100)

    def test_passport_preloads_canonical_masthead_without_reordering_css(self):
        passport = (SRC.parents[1] / "site/passport.html").read_text(encoding="utf-8")
        preload = '<link rel="preload" as="style" href="/assets/css/masthead-lockup.css">'
        self.assertIn(preload, passport)
        self.assertLess(passport.index(preload), passport.index('/assets/js/branding.js'))
        source = SRC.read_text(encoding="utf-8")
        self.assertLess(source.index("  wait_for_guest_masthead_styles(page)"),
                        source.index("  validate_masthead(metrics,False)"))
        self.assertIn("validate_masthead(compact_metrics,True)", source)
        self.assertIn("guest masthead did not compact after scroll", source)

    def test_webkit_masthead_requires_actual_scroll_class(self):
        source = SRC.read_text(encoding="utf-8")
        self.assertIn("page.mouse.wheel(0,top)", source)
        self.assertIn('if browser_name=="webkit" and width<900:', source)
        self.assertIn('page.evaluate("top=>window.scrollTo({top,behavior:\'auto\'})",top)', source)
        self.assertIn('page.touchscreen.tap(hit["x"],hit["y"])', source)
        self.assertIn('document.elementFromPoint(x,y)', source)
        self.assertIn('page.locator("details.mobile-menu[open] nav a:visible").count()>0', source)
        self.assertNotIn('s.tap(timeout=10000)', source)
        self.assertIn("page.on(\"crash\"", source)
        self.assertIn('full_page=(browser_name!="webkit")', source)
        self.assertNotIn("page.mouse.wheel(0,min(220,max_scroll))", source)
        self.assertIn("page.locator('body.masthead-scrolled').wait_for", source)
        self.assertIn("if max_scroll>90:", source)
        self.assertIn("WEBKIT_FAIL_FAST", source)
        self.assertIn("WEBKIT_CLEANUP_TIMEOUT", source)
        self.assertIn("os._exit(1)", source)


class PassportImageReadiness(unittest.TestCase):
    def test_readiness_predicate_rejects_missing_delayed_and_broken_assets(self):
        helper = runpy.run_path(str(SRC.with_name("passport_image_readiness.py")))
        script = """
const ready = eval(process.argv[1]);
const good = {complete: true, naturalWidth: 256};
let images = Array.from({length: 5}, () => ({...good}));
global.document = {querySelectorAll: selector => {
  if (selector !== '#realms .passport-card-logo') throw new Error('wrong selector');
  return images;
}};
const results = [ready()];
images[2] = {complete: false, naturalWidth: 0}; results.push(ready());
images[2] = {...good}; results.push(ready());
images[1] = {complete: true, naturalWidth: 0}; results.push(ready());
images[1] = {...good}; images.pop(); results.push(ready());
images = []; results.push(ready());
images = Array.from({length: 6}, () => ({...good})); results.push(ready());
console.log(JSON.stringify(results));
"""
        result = subprocess.check_output(["node", "-e", script, helper["PASSPORT_IMAGES_READY"]], text=True)
        self.assertEqual(json.loads(result), [True, False, True, False, False, False, False])

    def test_bounded_wait_propagates_timeout(self):
        helper = runpy.run_path(str(SRC.with_name("passport_image_readiness.py")))
        page = MagicMock()
        helper["wait_for_passport_images"](page)
        page.wait_for_function.assert_called_once_with(helper["PASSPORT_IMAGES_READY"], timeout=10_000)
        page.wait_for_function.side_effect = TimeoutError("credential image not ready")
        with self.assertRaisesRegex(TimeoutError, "credential image not ready"):
            helper["wait_for_passport_images"](page)

    def test_workflow_keeps_image_and_layout_assertions(self):
        workflow = (SRC.parents[1] / ".github/workflows/passport-visual-qa.yml").read_text(encoding="utf-8")
        self.assertIn("scripts/passport_image_readiness.py", workflow)
        self.assertLess(workflow.index("wait_for_passport_images(page)"), workflow.index("brokenImages:"))
        self.assertIn("!x.complete||x.naturalWidth===0", workflow)
        self.assertIn("or r.get('brokenImages')", workflow)
        self.assertIn("assert not failures", workflow)
        self.assertNotIn("page.wait_for_timeout(500)", workflow)


if __name__ == "__main__":
    unittest.main()
