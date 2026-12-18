# AUREVA no-charge rehearsal lab and launch report

## Isolation boundary

On published production, a current Master Admin session opens
`/admin/rehearsal-lab`. This is a read-only page request. It creates a random,
non-production EWOQA1 fixture and synthetic QR. The lab's client-side state
is local to one browser document, reset on reload, and never persisted. The
real staff scanner component runs with a local synthetic transport; the page's
CSP independently blocks network connections and forms. There are no Stripe,
Neon, ticket, waiver, invitation, email, sales or admission-inventory writes.
The lab accepts only the exact synthetic fixture, and production tokens are
rejected by it. Production signed credentials contain a payload and signature;
the fixture does not. No personal details are entered.

## Device procedure

1. Open on two authorized devices; use the synthetic fixture link to pair
   displays. Simulate payment and required waiver acceptance on both devices.
2. Observe no QR after failed or cancelled checkout. Start a paid simulation,
   observe the locked QR, and simulate participant acceptance; with late stay,
   also simulate the supplemental waiver.
3. On the scanner device, scan the other screen's QR; repeat in the same
   scanner session to verify duplicate rejection. In late-stay mode, verify
   admission, both waivers, entitlement and simulated photo-ID confirmation.
4. Disconnect the scanner device (or toggle the lab's synthetic network fault).
   Verify it fails closed. Reconnect and retry manually. Observe actual camera
   permission and camera recovery on the physical device.
5. Reset to an unused fixture before simulating refunds. Verify individual
   entitlements and admission state. Download the local synthetic evidence.
6. Record the physical-device observations and exact deployed build in the
   ordinary rehearsal checklist only if they occurred. The report is synthetic,
   not signed production proof. Separate real provider cancellation/refund
   evidence and actual legal, safety and staff approvals are still
   required; AUREVA insurance is owner-managed through an outside party and does not require internal sign-off; the lab never advances a launch gate. Duplicate detection is
   scoped to one browser document, not a multi-device shared database.

## Manual review

- Participant and separate late-stay agreements: review both released LLCs,
  event-specific risks, disclosure timing, voluntary versioned consent,
  limitations of release and access gating. Do not assume legal sufficiency.
- Insurance (AUREVA only): managed externally by the owner. Internal verification
  is informational and does not block launch or event-day readiness. This policy
  does not verify coverage, alter insurance obligations, or delete prior evidence.
  Other realms retain their existing insurance verification requirement.
- Event instructions: record lead and date, emergency access/contacts,
  lighting/terrain/weather plan, safe alcohol/transport, late-stay restrictions,
  guest instructions, ability to participate, escalation and camera/network
  fallback. Do not claim a staff briefing or inspection until conducted.

## Final report

Launch History offers a protected final JSON report once runtime sales are
verified open. It re-reads the current authorization and checks its exact
build, archived GO certificate, request and verified history-record digests.
A cross-record inconsistency, stale build or closed runtime returns no report.
The export is built from immutable existing evidence, not an independent
sales authorization. It distinguishes owner-deferred first-customer checking
from a verified controlled live order. Separate first-customer monitoring
remains mandatory. No sales authorization or certificate generation policy
was weakened.
