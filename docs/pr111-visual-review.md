# PR #111 screenshot review

Run 48207642926 / artifact 16237904421 / exact SHA `20edc5ae808b7f12d8f7e15d8f372bde4cbd0633`.

The 69-case comparison passed 61 cases and failed 8. The 7 listed in seed_vip_visual_baseline.py were visually reviewed: intentional VIP purchase wording, gold purchased credential, and itemized VIP purchase selection. The 430px purchased case was NOT approved because the screenshot exposed an unintended skip-link overlay. The unfocused skip link is now visually clipped while remaining keyboard-focusable, and that case requires a clean new capture and narrow review.

The previous integrated baseline remains immutable. Only those seven reviewed case references are replaced; all other screenshots and original comparison thresholds are retained. The recorded hashes identify the exact inspected images, not a claim that re-rendered images will be byte-identical. This is not production launch authorization.
