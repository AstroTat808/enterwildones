# Multi-event ticketing security model

## Invariants

Every admission path is scoped by `eventId`. The event identity must agree across the invitation or access grant, Stripe Checkout metadata, payment record, ticket record, signed ticket token, waiver, Apple Wallet pass, private venue lookup, and staff check-in session.

Ticket prices are never hard-coded. Each event requires a valid single-price configuration (`WILDONES_<EVENT_ID>_TICKET_PRICE_CENTS`) or a complete phased-price schedule (`TICKET_PHASE1_*`, `TICKET_PHASE2_*`, optional `TICKET_PHASE3_*`). Ordinary public checkout requires `ticketSalesOpen=true` (only explicitly allowlisted commissioning identities may transact while closed). All paid **and complimentary** admissions require an approved positive `WILDONES_<EVENT_ID>_TICKET_CAPACITY` and deployed admission-inventory database migration.

The current invitation flow intentionally supports one named ticket per invitation. Invitations with `maxTickets > 1` fail closed until a separate group-attendee identity flow is implemented, because every admitted participant needs an independently attributable ticket and waiver.

## Payment lifecycle

1. A redeemed event invitation creates an event-scoped signed access cookie.
2. `/ticket-access` verifies the cookie against the persisted invitation.
3. `/api/ticket/checkout` re-verifies event, invitation, user, application, sales state and configured price before creating Stripe Checkout.
4. Stripe receives `event_id`, `invitation_id`, `application_id`, `user_id`, `purchase_type`, and expected amount metadata.
5. `/api/stripe/webhook` verifies Stripe signatures and finalizes paid sessions.
6. `/ticket-confirmed` independently retrieves the Checkout Session and can finalize a paid ticket when the webhook is delayed.
7. Ticket identity is deterministic from the event + invitation so webhook and browser recovery converge on one ticket.
8. Duplicate paid sessions for an already-fulfilled invitation are automatically submitted for duplicate refund.
9. Refund and dispute events deactivate the server-side ticket. A won dispute can restore a disputed ticket; refunds remain inactive.

## Digital admission

The signed ticket token contains `eventId`, `ticketId`, `userId`, and expiration. Its signature is checked on every ticket, waiver, QR, Wallet and check-in request.

The QR remains locked until the current event waiver is signed. Private venue name, address, instructions and map link are also withheld until the ticket is active and the waiver is current.

## Waiver

The waiver text is versioned and hashed. The signed record captures the event, ticket, user, signer name, timestamp, user agent and a hash of the client IP. Changing the waiver text/version makes older waiver records non-current and re-locks gate readiness until re-signed.

The proposed waiver revision names Wild Ones LLC and Koa's Events LLC separately, discloses foreseeable festival and optional late-stay risks, and preserves non-waivable rights, including negligence claims under HRS § 663-1.54 where applicable. The signature POST requires the exact current version and event-specific text hash shown by the ticket form; missing or stale fields return 409 without recording consent. New records capture the complete accepted text and affirmative consent; the dedicated `wildones-waiver-history` store retains prior records and each new acceptance before the current record is overwritten. Historical v1 records contain a hash, not a text snapshot; retain the source revision as evidence. History is access-controlled but is not a WORM or independently timestamped evidence system.

Before production release: review event-specific hazards and entity names, verify a full pre-purchase waiver preview and conspicuous notice, review legal scope and insurer requirements, provide an accessible retained copy, certify stale-form rejection and QR/Wallet/check-in re-locking using isolated fixtures, and document site safety instructions, ability-to-participate measures, and incident procedures. Existing signers of the previous version will need to review and sign the new version; never backdate or migrate signatures. Do not roll this change out during admission without an operational plan.

## Check-in

Staff sessions are bound to one `eventId`. A valid ticket for another Wild Ones event is rejected as `WRONG EVENT`. Check-in re-verifies ticket status and waiver state server-side; the QR image itself is never the source of truth.

## Apple Wallet

One Wild Ones Pass Type identity can serve all realms. Passes use event-specific grouping, branding, dates and private venue data. Wallet generation requires an active ticket, a current waiver, signing certificates, and configured private venue details.

## Public-sale events

The current admission implementation is invitation-authenticated. Events configured for direct public sale, such as a future public SUNVEIL release, need the dedicated public-buyer identity step before `ticketSalesOpen` is enabled. Do not bypass identity by removing the invitation checks from checkout.

## Capacity and concurrency controls

The server must reserve seats in Postgres before creating Stripe Checkout. New inventory starts `commissioned=false`: a protected, explicitly confirmed admin operation must reconcile historical paid, complimentary, disputed and pending-refund tickets before admitting any paid or comp request.
The transaction locks one event-capacity row using `FOR UPDATE`. It counts
both `held` and `issued` reservations and rejects SOLD_OUT and duplicate
user/invitation activity. This is independent of front-end counts and applies
also to complimentary tickets. Issuance is idempotent for the same session.

An unresolved Checkout session continues occupying inventory; elapsed time
alone cannot release inventory because an asynchronous charge might succeed.
Only Stripe-confirmed expiry/failure and full refunds release inventory.
Manual reconciliation is required for orphaned or historical checkouts.
Disputed admissions retain their capacity until the payment outcome is settled.
Launch Control must reconcile the count of issued reservations against active
and disputed tickets before enabling admission sales.

**Migration:** `netlify/database/migrations/003_admission-capacity/migration.sql`.
Testing must include a 1-seat two-buyer race, comp admission races, webhook
replay, refund/rebuy, Stripe expiry, and reconciliation of any legacy tickets.

## Waiver evidence center and late-stay policy

The authenticated `/admin/waivers` page lists event-specific waiver readiness, outstanding supplemental waivers, historical evidence and hash verification. Its print view is designed for browser Save as PDF; JSON is the original evidence export. No direct PDF generator or certificate-based PDF signature is implied. Legacy signatures without exact text snapshots are explicitly labeled incomplete. Admin evidence access requires a successful conditional create-only audit write; the signed records themselves are archived before unlocking admission.

The independent late-stay waiver is required for every active `late_stay` entitlement, whether bundled or bought later. QR, ticket venue details, Wallet issuance and admission scan share `waiverGate`. A separate check-in mode verifies current entitlement and both agreements after admission; staff must verify matching government-issued photo ID and use this mode before assigning late-stay credentials and during the transition to overnight access. There is no offline bypass. Refunded or disputed add-ons do not confer late access. Current venue and safety rules must be communicated in person.

Archive writes are content-addressed and use Netlify Blobs conditional create-only writes. This is application-level append-only, not provider-enforced WORM. Before claiming immutability, configure independent retention-locked object storage under a separate administrative account, a least-privilege writer with no delete/retention-change permissions, encryption, retention and legal-hold policies approved by counsel, verifiable replication, and a documented restore test. Never expose signature archives or ticket tokens in a public bucket. The archive is not a substitute for legal review or evidence of actual risk instruction.

## Pre-purchase disclosure and event-day operational release

Admission checkout requires affirmative acknowledgement of the exact current participant waiver preview; selecting a bundled late-stay add-on requires a second, independently versioned acknowledgement. Standalone late-stay purchases enforce the same disclosure. The server validates both version and hash before creating Stripe checkout; checkout records retain acknowledgement metadata. These are disclosures, not electronic signatures. The authenticated ticket holder must separately sign after purchase. Previously opened Stripe sessions and existing paid tickets remain subject to actual signature enforcement at the gate.

The release checklist now includes explicit legal approval, insurance, physical inspection, guest safety instructions, overnight verification and independent archive recovery. None may be marked passed without documented evidence. Event-day readiness remains NO-GO until these items pass. A system status is not a guarantee of coverage or legal enforceability.

### On-site operating checklist

- Confirm the exact entities and event-specific hazards with Hawaiʻi counsel and insurers; confirm whether policy endorsements list both LLCs and any other required parties. Record policy/endorsement references securely, not in public source or guest-visible notes.
- Inspect walking and parking surfaces, lighting, drainage, electrical systems, cables, stage barriers, emergency routes, weather exposure and designated sleeping areas before opening. Log time, inspector, issues, remediation and reinspection. Stop or relocate activities if hazards remain uncontrolled.
- Post the actual risk disclosures and safety rules; brief staff on assistance, guest ability to participate, signs of medical distress or dangerous intoxication, evacuation, emergency contacts and escalation. Do not treat a self-certification as a medical assessment.
- At admission, verify the name and age on photo ID and server-validated credential. No screenshot-only, manual override or offline admission when waiver status is unverifiable. Provide an accessible way to review and sign without coercion; arrange an approved refund or other remedy where required for guests who decline new terms. Do not force guests to drive impaired.
- At overnight transition, use the separate late-stay scan mode; check ID, active entitlement and both current signatures; verify marked sleeping/parking areas and communicate no-idling, fire, exhaust, emergency access, and checkout procedures. Provide safe transportation options and emergency assistance.
- Preserve incident reports, inspection records, staff briefings and evidence exports under a restricted access and counsel-approved retention/hold plan. Treat them as sensitive personal records. Never store actual guest evidence in GitHub.

## Independent legal archive and evidence exports

See `docs/legal-evidence-operations.md` for deployment prerequisites, legal holds, restore verification, existing-record reconciliation, PDF limitations, incident reporting and the re-sign campaign. Production acceptance now requires independently verified dual-account WORM receipts. No secrets or retention defaults are committed. Never deploy until the retention and privacy policy is approved and both accounts have passed a real restore drill.

### AUREVA VIP upgrades

New VIP purchases combine one admission with both configured add-ons in one itemized Stripe checkout. Existing active ticket holders pay only for missing entitlements; their original admission price and ticket ID remain unchanged. All missing benefits are itemized in one protected add-on-only Stripe checkout. A ticket-scoped PostgreSQL advisory lock prevents competing individual and VIP carts, including legacy sessions. Persisted pre-Stripe snapshots, session identity, amount and currency checks, and payment-scoped fulfillment/refund locks prevent duplicate benefits. Individual partial refunds use original item prices and never refund the original admission. Refunded/disputed/ambiguous entitlement records require review and cannot be repurchased automatically. VIP visuals are computed from an active admission plus both active entitlements, not a browser flag or historical pass label. A refund removes VIP presentation when either entitlement ceases to be active. The separate late-stay acknowledgement and signing requirements remain in effect.

### VIP master reporting

The Master Dashboard separates gross original VIP orders, dedicated VIP upgrade orders, active VIP guests, active guests upgraded after admission, and net VIP/upgrade revenue. Revenue uses canonical live USD Stripe records (not test sessions, checkout aliases or pending payments), subtracts unique settled refunds once, and excludes disputed or unallocated-refund payments until reconciliation. Active guest counts require an active admission and both paid, active benefits tied to the same ticket and user; complimentary admission with two paid live benefits is eligible. VIP revenue is already included in ordinary admission/add-on revenue; legacy independently purchased add-ons are not labeled dedicated upgrade revenue. Reporting is read-only.

### AUREVA sales and VIP reporting

The Master Admin menu links to /admin/aureva-insights. Its protected GET endpoint reads paginated event records and queries inventory and drink ledgers without initialization or writes. Remaining admissions require matching commissioned capacity, held and issued counts and occupied ticket identities. The sales indicator uses the existing runtime authorization check.

The report uses canonical live USD payments and the original admission tier before reward credits. Net receipts reflect the payment after credits and settled refunds. Item refunds already included in a provider summary are counted once. Disputed and unresolved payments are shown separately and excluded from gross and net amounts. Fully refunded orders have zero net receipts. A missing full refund amount leaves the refund total unavailable. VIP and upgrades are subsets of receipts. This snapshot does not establish processor payout or bank settlement.

The roster joins tickets to matching guest and payment identities. It shows verified ledger balances and flags discrepancies. Refreshes read independent stores and may span concurrent webhook updates. A failed refresh hides previous figures. The search runs locally in the authenticated view.

### AUREVA command, exports and forecasting

Master Admin → AUREVA Sales & VIP Roster uses the existing read-only snapshot. Recorded arrivals cannot establish occupancy. Verify waivers and departure eligibility separately. Active drink balances require matching ticket, payment, benefit and Neon records. Missing or inconsistent ledger evidence withholds totals.

Only signed-in administrators on the production origin can request CSV from the dashboard. The API accepts a single export parameter (vip-roster or financial-reconciliation) and requires the dashboard request header. Each private, uncached download reads a fresh snapshot and logs the report type, admin role, event and UTC snapshot time without guest details. Restrict access to downloaded files. Roster exports contain guest contact data. Financial exports omit contact data and sandbox payments. Match by ticket, session and payment intent. Blank amounts indicate missing evidence. Excluded records contribute zero to reported net. Never add refund item detail to its payment summary. Net receipts reconcile to the snapshot before fees and taxes. They do not establish bank settlement.

Each forecast models the available unheld seats at one eligible release price with a user-selected VIP share rounded to whole guests. It combines recorded net receipts with hypothetical gross additional receipts. Future refunds, fees, taxes and later upgrades are excluded. Inventory, pricing and event time must be verifiable. Scenarios cannot reserve seats or authorize sales.

### AUREVA monitor and profitability

Use the aggregate display on a supervised administrator device only. The screen is a presentation mode within an authorized session. Exiting exposes the dashboard again. It refreshes every 30 seconds while visible and clears after a failed fetch or 75 seconds without a successful refresh. Native fullscreen and display wake locks depend on browser permissions. Escape and Exit monitor close the display.

Profitability uses the verified USD net receipts, unheld capacity, eligible prices and chosen VIP mix from the forecast. Enter every cost explicitly, including zeros. These inputs are unsaved scenarios. No expense, vendor obligation, pricing, or sales setting is written. Include each cost only once. Each prospective guest has one hypothetical checkout. Estimated percentage fees round to cents per checkout, then add a flat fee. Fixed costs, labor, existing variable costs and incurred fees form the base. Future VIPs incur both the per-guest cost and VIP increment. The model tests all whole seat counts through sellout for first and sustained break-even. Unresolved receipts, invalid costs or unavailable inventory withhold estimates.

### Four Realms financials

The Master Admin financial page scopes the configured 2026–2027 cycle to all four events or one realm. Only one cycle is configured. This includes NOCTURNE 2027, excludes the separate 2026 festival and uses the existing AUREVA event ID. Authenticated production snapshots read canonical records without writes. The selected CSV contains aggregate USD cents by event with source and generation time. Empty refund amounts indicate unresolved evidence. Gross less settled refunds equals recorded net when all amounts are known. VIP and upgrade columns are subsets. No processor payouts or external sales are inferred.

For each realm, enter the original expense target separately from incurred and remaining costs. Include incurred and projected fees once. Positive variance is under budget. The cycle adds shared expenses once, with no automatic allocation. Forecast receipts are explicit scenarios. AUREVA release-based estimates are available in Sales & VIP. No scenario inputs are persisted. Projections are withheld for unresolved receipts, incomplete budgets or stale snapshots.

The optional shared cost scenario accepts four explicit USD shares after all budgets and shared costs are confirmed. Their sum must match incurred plus remaining shared costs to the cent. Only the realm projections after shared costs change. No allocation policy is assumed, persisted or posted. The cycle deducts overhead once. Editing shared costs clears the split.

When commissioned, recorded bills are compared separately with each confirmed direct budget and its entered incurred costs. Both comparisons include fees once and use bill amounts before payments. Neither payments nor outstanding balances are new expenses. No comparison appears for an empty, locked, stale or unreconciled ledger.

### Accounts payable commissioning boundary

The protected accounting endpoint returns a locked response before any database connection. No request, deployment flag or environment setting unlocks the ledger. The financial view keeps ledger totals unavailable until commissioning. Vendor bills, reversals and payment history are a proposed USD accounts payable subledger. No processor or bank instructions are issued. Recording an existing payment reduces the outstanding balance once. Manual forecasts do not post expenses.

Migration candidate 008 is stored under scripts/commissioning/008_cycle_accounting outside the Netlify migration path. CI applies migrations 001–007 in an empty disposable PostgreSQL service, rolls back the candidate transaction and checks that no new ledger tables remain, applies and reapplies it, and rehearses duplicate requests, reversals, voids, immutable history and concurrent payments using synthetic records.

Production requires separate owner authorization and verified schema compatibility, backup and restoration evidence, named actor and access controls, and review of invoice identity, accounting dates, currency, expense recognition and allocation policy. File signatures and hashes do not replace attachment scanning or retention controls. Keep attachments disabled until those controls are verified. A separately reviewed and certified activation change must follow migration verification. The owner must separately authorize real financial data entry. No automatic production migration, historical import, vendor disbursement or double-entry general ledger is provided.
