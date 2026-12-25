# Responsive Logo Integrity

The existing Logo Integrity gate verifies artwork hashes, decoding, dimensions and transparent clearance. The rendered layout audit complements it: every physical static template and the known public, guest, admin and staff synthetic route/state inventory are rendered in Chromium and WebKit, at identical CSS viewport sizes:

- Phones: 320×568, 350×640, 351×640, 375×667, 390×844, 430×932, 431×932, 440×956.
- Intermediate and tablets: 600×960, 667×375 (landscape), 768×1024, 844×390 (landscape), 850×600, 851×600, 900×650, 901×650, 1024×768.
- Desktop: 1366×768, 1440×1000, 1920×1080.

The detector measures decoded visible pixels rather than treating a transparent canvas edge as artwork. It projects the artwork through the computed content box, object fit and position, checks aspect ratio, rectangular and rounded clipping ancestors, horizontal viewport bounds, and the masthead bounds. It also checks the scroll-triggered compact masthead where the page has enough scrollable content. Unsupported transform/mask geometry and failed scans are findings, not passes. Explicitly hidden content is recorded separately; intentional decorative watermarks are outside the brand lockup contract.

A synthetic self-test checks intact artwork, clipping, distortion, ancestor clipping, viewport clipping, transparent padding, rounded clipping and masked artwork. The existing button audit remains unchanged in its default mode.

The four shards per engine run on pull requests, main pushes, and the scheduled Production visual QA workflow. All eight must succeed for Production QA Gate. No screenshot baseline, logo asset hash or existing threshold is changed. Reports include exact route, viewport dimensions, browser, asset, measured artwork bounds, phase and failure reason; failure viewport screenshots are retained alongside JSON. A viewport screenshot may not include a below-the-fold offending element; use the reported selector and geometry to locate it.

This is a finite regression matrix, not proof for every possible device or continuously variable width. Browser jobs use isolated local source and synthetic fixtures: no live guest, email, payment, reward or sales actions. Hosted artwork and screenshot certification remains the responsibility of the existing production checks. Hidden or unexercised application states, CSS background branding, native Wallet rendering, and email-client rendering are outside the rendered image audit; source integrity for registered packaged artwork is still checked separately.

The compact masthead audit polls actual scroll position and the compact class using direct browser DOM evaluation. The restrictive content security policy remains enabled; a synthetic CSP fixture confirms the test does not depend on dynamic JavaScript evaluation and that a missing compact state fails. Narrow event pages use a shrinkable grid track so the official realm artwork cannot grow to the intrinsic width of a headline or metadata badge. The original artwork, thresholds, and screenshot baselines remain unchanged.
