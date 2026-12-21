# Exact-head regression gate (candidate implementation)

The new PR-only Platform Regression Gate uses the existing responsive suite cases
across every existing Chromium and WebKit viewport, including all WebKit shards.
It checks out the **PR head**, runs on loopback, blocks service workers and
non-fixture network/write requests, records per-case verdicts, and requires the
complete exact-head artifact matrix. Existing approved screenshot references,
Lighthouse, Turnstile, logo, admin-interface QA, Release Certification, provider
checks and hosted production checks stay mandatory; this does not replace them.

This is an initial milestone. Additional transactional and protected workflow
coverage, keyboard/focus/accessibility tests, and review of safe synthetic
fixtures are required before final PR readiness. The local environment has not
yet run the browser binaries. Neither a passing unit test nor an incomplete
browser matrix is evidence of release certification.

## Required GitHub status configuration (proposal; not applied)

1. Separately obtain authorization from the repository owner for changes to
   existing main branch protections/rulesets. Inspect existing required contexts
   and their expected app identities first; preserve all existing requirements.
2. After the reviewable PR has an actual successful Actions run on its exact
   reviewed head, identify the exact aggregate check name **Platform Regression
   Gate** and GitHub Actions app identity from that run. Do not select a matrix job
   as a substitute. Confirm no ambiguity with other workflows/check names.
3. With separately approved admin authority, add this context to the existing
   required-status list, retaining branch up-to-date, reviewer, and all existing
   release/visual/security gates. Do not change bypass actors or disable any
   existing rule. Review the resulting configuration and record its version.
4. Verify on an isolated synthetic PR that missing, stale, canceled, skipped,
   incorrect-head and failed aggregate checks cannot merge; verify complete
   passing contexts and correct base are required. Never merge that PR simply
   to test protection. No production deployment or mutation is part of this
   configuration procedure.

Until the new context is configured after separate authorization, treat it as an
additional manually mandatory check (never a replacement or a waiver).
