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

### AUREVA live insights

Administrator-only GET /api/admin/aureva-insights serves the /admin/aureva-insights page, reachable from every Master Admin menu. It reads all event-scoped canonical records with bounded parallelism, excludes checkout aliases and sandbox sessions from revenue, and uses original saved price/tier identities. Unclassified historical orders remain separate. Remaining admission is reported only when commissioned relational held/issued inventory reconciles with occupied ticket records; the read-only query does not initialize, reserve, release or commission seats. Existing sandbox and complimentary occupied seats are separately flagged, never silently released. VIP history includes active, inactive/refunded and review-needed guests; drink balances are verified against the transactional Neon ledger, not cached values. Refund summaries distinguish actual recorded item refunds from uncertain or unallocated payments. Search is local to the authenticated page, with 30-second visible-tab refresh, a manual refresh, and no stale figures after failures. All displayed data is derived from recorded webhook/ledger snapshots, not a synchronous Stripe balance API or an atomic cross-store read. No new paid services or changes to production capacity, payments, waiver access or entitlements.

### AUREVA command, exports and forecasting

The authenticated insights API also offers GET ?export=vip-roster and ?export=financial-reconciliation. Downloads are newly read snapshots, UTF-8 CSV with escaped fields and formula-injection defense, private/no-store, with no secret tokens or card data. VIP roster includes necessary guest contact and entitlement/refund history; financial export contains one row per canonical non-sandbox payment record, identity match, disposition and original/settled/net amounts, with incomplete refund evidence labeled. Its net columns use the same payment reducer as the dashboard, not processor payout/bank reconciliation. Event-day command counts verified live or complimentary admissions and recorded check-ins, current VIP holders, active paid late-stay benefits and verified active Neon drink ledger credits; unresolved and orphan records are flagged, unavailable drink totals withheld. Check-in is not current occupancy, and late-stay benefit is not waiver/entry authorization. Forecast is planning only: verified unheld remaining seats at each current/future approved release, with whole-guest VIP mix and original recorded net receipts plus projected gross receipts. Forecast unavailable if inventory or pricing cannot reconcile, or event has ended. No payment, inventory or entitlement mutation; existing 30-second visible-tab refresh; no new services.

### Dedicated monitor and event profitability

The AUREVA insights command section opens an aggregate-only fullscreen monitor (native Fullscreen API when allowed; fixed-screen fallback otherwise), with HST timestamps, 30-second visible-tab polling independent of the ordinary auto-refresh toggle, a 75-second freshness timeout, immediate clearing on failed fetch, optional best-effort screen wake lock, and keyboard/visible exit. No guest names, IDs, financial data or waiver information are shown on that monitor. It is still an authenticated administrator view, not a public display or physical occupancy counter. The profitability calculator is entirely local and unsaved. It combines verified net receipt records and available unheld inventory with explicit user budget inputs for production, staff, existing guest costs, future per-guest/VIP incremental costs, already-incurred fees and estimated future percentage/flat fees. One checkout per new guest, integer cents, whole guest VIP mix, original release prices, bounded break-even enumeration. Includes projected costs, profit/loss, margin and first/sustained break-even. No fee contract, actual expense or staffing assumption is supplied automatically. Withholds results if data cannot reconcile; no payment/expense recording or sales authorization.

### Four Realms financial comparison

Master Admin /admin/financials reads authenticated aggregate-only /api/admin/financials for the four configured 2027 cycle event IDs. It uses paginated canonical live USD recorded payment snapshots, checks cross-realm session/intent/refund identity, excludes sandbox, pending, ambiguous, incomplete and duplicate-refunded records, and reports review counts. VIP and upgrade receipts are subsets, not added to total. No 2026 NOCTURNE records, external POS sales, Stripe payouts, bank feeds or expense data are imported. Any incomplete read or duplicate identity withholds all totals. Realm budget assumptions (incurred costs and fees, remaining production/staffing/fulfillment/other costs, future gross receipts and fees) are private, explicitly confirmed and unsaved. No zero-cost assumption is made for missing values. Shared incurred and planned overhead is deducted once at cycle level; realm contribution is before shared costs. Profit and margin are scenario estimates only, and cycle projection requires every realm plus shared budgets confirmed. Refresh 60 seconds while visible; failures or stale snapshots hide results. No provider charges, business-store writes or new paid services.

### Permanent Four Realms expense/AP ledger

/admin/accounting is a private, persistent Neon subledger for the four configured cycle events plus shared overhead. Migration 004 is additive and must be rehearsed and applied explicitly; missing tables fail closed, not zero balances. It records vendor invoice/receipt references, expense category, invoice and due dates, USD integer cents, partial/full payments, reversals, voids and original PDF/JPEG/PNG attachments (1 MiB each). Invoice refs are unique per normalized vendor and cycle, payment refs per bill/method, and document hashes per bill. Original records and transactional request/audit records are append-only; correction requires reversing payments before voiding and creating a replacement reference. Row locks and database triggers prevent overpayment, duplicate reversals and voiding paid bills. Request UUID plus normalized payload hash supports safe retry; never sends vendor money. Files are authenticated, stored in Neon transactionally, hash-verified and forced to download; signature/size checks do not constitute malware scanning. The admin credential is shared, so audit actor is master_admin, not an identified individual. Database owners can bypass triggers; independent retention-locked backups and disaster recovery have not been configured by this change. No bank reconciliation, chart of accounts, tax reporting, historical import, or true double-entry general ledger. Review costs against external accounting records before reporting profit. No production migration, provider charge, new service or payment credentials are authorized by this change.

The finance dashboard reads recorded incurred/paid/outstanding ledger amounts separately from unsaved planning budgets and does not add the two sources together. A failed or unmigrated ledger leaves its panel unavailable without inventing expenses. Accounting Database Certification runs migration and actual PostgreSQL concurrency checks on a disposable CI service only; both it and the release/browser certification must pass before migration or launch.
