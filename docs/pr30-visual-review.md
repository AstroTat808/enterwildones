# Homepage Passport finale review

[Revision 15c47f0483027c8187fc1484b1c4951fe4b97e2a](https://github.com/AstroTat808/enterwildones/commit/15c47f0483027c8187fc1484b1c4951fe4b97e2a) generated [run 50633525653](https://github.com/AstroTat808/enterwildones/actions/runs/50633525653) and [artifact 17369203051](https://github.com/AstroTat808/enterwildones/actions/runs/50633525653/artifacts/17369203051). The archive SHA-256 matched `13f37cac8d4ddbbbc4e1be120095c56c8459ae8543ccc1e7d5e406bbf1c6b80b`.

The generic image loading scroll used to reset the footer and Passport targets to the hero. The corrected viewport comparisons center the requested element after image decoding. Exactly four of 69 comparisons differed. The two 1440px cases reach the same bottom scroll limit and have identical pixels. Both show the two-column panel with the footer. At 1920px the same centered layout leaves wider side margins. At the 390px footer position the heading has begun scrolling behind the sticky header, while the action, credential and footer remain visible.

Independent viewport captures show the complete heading, action and credential at their respective scroll positions at 320, 390, 430, 768, 1024, 1366, 1440 and 1920 CSS pixels. The first four stack the copy above the credential. The last four keep it alongside. The artwork retains its square proportions inside the card, with clear space around the emblem and lettering. All 24 captures were inspected. The geometry report has no failures.

Only these four images are eligible for replacement after digest verification. Rebuild them from the pinned checkout and preserve all 65 unrelated cases, including the earlier VIP screens. Run the full comparison on the proposed head.

* `home-footer-desktop.png` — `2cbec374769a91b32741dee843e8f71eebbe9e6138eeea72f1aad2c4814356a1`
* `home-footer-phone.png` — `da44399ba0d8699172610ae091e7c495049005d936c94925dab816b31c530c5b`
* `home-footer-wide.png` — `036f230b7764eef5e2894bc918bba7e8a797030fd5881ce75bda6b7dbcda3de1`
* `home-passport-close-desktop.png` — `2cbec374769a91b32741dee843e8f71eebbe9e6138eeea72f1aad2c4814356a1`
