# PR #111 screenshot review

Run 48207642926 / artifact 16237904421 / exact SHA `20edc5ae808b7f12d8f7e15d8f372bde4cbd0633`.

The 69-case comparison passed 61 cases and failed 8. The 7 listed in seed_vip_visual_baseline.py were visually reviewed: intentional VIP purchase wording, gold purchased credential, and itemized VIP purchase selection. The 430px purchased case was NOT approved because the screenshot exposed an unintended skip-link overlay. The unfocused skip link is now visually clipped while remaining keyboard-focusable, and that case requires a clean new capture and narrow review.

The previous integrated baseline remains immutable. Only those seven reviewed case references are replaced; all other screenshots and original comparison thresholds are retained. The recorded hashes identify the exact inspected images, not a claim that re-rendered images will be byte-identical. This is not production launch authorization.

## Corrected mobile capture review

Run 48208950237 / artifact 16240022078 / exact SHA `8d746a2ee90dccd6f322b93f1aa2377ce2f46850`: 68 of 69 comparisons passed; only the deliberately unapproved 430px purchased VIP case differed. The actual corrected image was opened and inspected: gold credential, VIP seal, admission and waiver labels, add-on indicators, and both navigation buttons are visible with no skip-link overlay or clipping. Exact inspected PNG SHA-256: `5ba3eb9ca874d5ca45e9636c04ef914abf05bd1ae4018f8ec07db9b6abea20de`. Approve only that case from this immutable corrected source. Preserve all other approved references and unchanged comparator thresholds. A new exact-SHA certification remains mandatory.
