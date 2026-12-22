# Private purchase documents in Wallet and email previews

This release depends on the realm purchase-document changes in PR #168. Keep
the release isolated until the integrated candidate and exact published
production SHA pass every mandatory check and the protected sales-preserving
handoff is independently commissioned and verified. Do not change sales,
admission, invitation campaign settings or provider credentials.

## Wallet

The PDF in an authenticated guest's Passport is the authoritative itemized
receipt or gold VIP document. These features use native generic passes, not a
PDF import. Both Wallet cards are reference snapshots, never an admission QR.
The existing admission credential and waiver requirements remain unchanged.
Wallet refresh is optional; after the exact release is certified on published
production, verify existing Apple/Google provider access, signing, private
object behavior, and no-cost function/provider headroom before separately
authorizing WILDONES_PURCHASE_WALLET_REFRESH_ENABLED=true. Leave it unset
until this review. No new paid service or credential is commissioned.
Guests must add/re-add the pass after the update service is enabled. Existing
downloaded snapshots without registration cannot be automatically located.

The update service:
- Stores a private snapshot manifest for an explicitly requested pass only,
  with stable reference ID and a per-pass random Apple authentication token.
- Registers/unregisters Apple Wallet devices using the per-pass authorization,
  hashes device-library identifiers at rest, and sends empty APNs update
  notifications only to registered devices when a newer verified snapshot
  is pending. The signed pass download uses the same serial and token.
- Patches existing Google Generic objects only; no creation or retry of a
  customer sale in the scheduler. The issuer/class binding is preserved.
- Reconciles current receipt state, known net amount and verified VIP benefits
  against ticket, payment, entitlement and active account records; unknown
  amounts are not estimated. Invalidated VIP or identity becomes inactive,
  with no benefits or purchase details and a sign-in fallback.
- Runs a bounded rotating sweep every 15 minutes (up to four registered
  device records and four Google references per run). Delivery is eventual,
  not guaranteed within 15 minutes; latency depends on volume and provider/
  device availability. Apple push acceptance is not proof of device refresh.
  Failed reads do not assert a refund, and failed provider calls are retried
  on a later sweep. The current authenticated Passport is authoritative.
- Never creates admission credentials, invokes checkout, modifies payment
  or entitlement records, sends email, or authorizes First Light invitations.

Commissioning requires an independently approved release and real-device
evidence for signed Apple registration, APNs, Google PATCH, updated benefits,
refund and disputed status, revocation/restore, and account isolation using
already-authorized no-charge synthetic fixtures. Do not configure or exercise
live provider resources for certification without separate approval. Existing
PDFs remain available where verified.

Apple uses the project's already approved Pass Type ID, Team ID, signing
certificate, private key and WWDR certificate. Verify the signing chain and
physical Apple Wallet rendering before enabling. Google uses the existing
enabled issuer, service account and an issuer-owned, approved Generic class
via WILDONES_GOOGLE_WALLET_DOCUMENT_CLASS. Review class access, artwork,
cross-account isolation and real-device saving before enabling. When
configuration is absent, the PDF remains the fallback. No new provider
account or payment is required or authorized by this implementation.

## Master Admin → Email Health → Transactional email preview

Use synthetic samples to select a realm and render the actual candidate
templates. Inspect subject, sender, mobile/desktop HTML and plain text.
The isolated iframe has no scripts and all sample links are inert.
Invitation previews—including First Light—are non-sendable here. Preview
availability never constitutes campaign authorization or design approval.

Optional owner-only tests are disabled by default. Once the exact production
release and sender/domain are certified, an authorized operator may configure
WILDONES_TRANSACTIONAL_PREVIEW_TEST_ENABLED=true and a single independently
verified WILDONES_TRANSACTIONAL_PREVIEW_TEST_RECIPIENT using the supported
protected configuration workflow. Do not set either in previews or staging.
The caller cannot provide a recipient, custom content or a real customer
record. A fresh Master Admin session, same-origin request, reviewed preview
digest, explicit confirmation and manual provider headroom attestation are
required. The durable conditional claim allows one attempted preview per
Honolulu day across all realms; failures do not retry or trigger alert emails.
Headroom attestation is not an automated quota query. Leave test sending
disabled until explicitly approved and every prerequisite can be verified.
An accepted message is not delivered; use the existing tracked Email Health
and verified Resend event evidence to inspect delivery and failures.

Run the focused purchase-document and Wallet/preview suites using
`node --test scripts/test-purchase-documents.mjs scripts/test-purchase-wallet-preview.mjs`.
The suites mock provider operations and never send an email or create a payment.
