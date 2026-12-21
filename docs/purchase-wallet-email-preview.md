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
No update service is added: after a refund or entitlement change the Wallet
snapshot can be stale. The back/details link opens the current private PDF.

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
