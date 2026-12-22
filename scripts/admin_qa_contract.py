"""Versioned, shared inventory for mandatory exact-SHA admin UI evidence.

The runner and fail-closed aggregate must agree on both viewport dimensions;
changing only the reported case count can never omit a landscape case.
"""
SCHEMA_VERSION = 2
ENGINES = ("chromium", "webkit")
# Baseline phone/tablet/desktop plus small and modern phone landscape.
VIEWPORTS = ((320,568), (568,320), (768,1024), (844,390), (1440,1000))
VIEWPORT_HEIGHTS = dict(VIEWPORTS)
LANDSCAPE_PHONE_WIDTHS = {568,844}
MENU_CHECKS = frozenset({
    "modal", "fullHeight", "lowerPanelHit", "closeReachable",
    "search", "categories", "allLinksReachable", "lastLinkReachable",
    "scrollLockRestored", "keyboardClose", "focusRestored", "closeButton",
    "backgroundInert",
})

def menu_contract(path, width):
    """The only structural N/A cases: staff routes have no Master Admin menu,
    the full-width phone drawer has no backdrop, and rotation is exercised
    from each required landscape viewport."""
    if path in ("/bar", "/check-in"):
        return {"status":"not_applicable", "reason":"staff-route-no-admin-menu"}
    return {
        "status":"passed", **dict.fromkeys(sorted(MENU_CHECKS), True),
        "backdrop": True if width > 600 else "not_applicable-full-width",
        "orientationChange": True if width in LANDSCAPE_PHONE_WIDTHS else "not_applicable-not-phone-landscape",
    }
