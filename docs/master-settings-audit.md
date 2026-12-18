# Enter Wild Ones production configuration review

Reviewed December 17, 2026 HST against main e303433. The table covers 48 Netlify project names previously observed. Presence in the dashboard does not prove production scope, correct values or service health. Reader names are relative to netlify/functions. Event-specific readers construct names dynamically.

## Findings

- 43 operational settings, one presence-only QR gate and four capacity names with no identified runtime reader. No keys deleted. No duplicate values inspected.
- The inventory code builds TICKET_CAPACITY for each event. HALORA, SUNVEIL and NOCTURNE need that setting before inventory commissioning. Review external consumers before retiring the shorter names.
- Both scan and ticket tokens currently use TICKET_ACCESS_SECRET. TICKET_QR_SECRET remains required by sales and readiness checks. Any separation needs a transition for issued credentials.
- Neon production returned an AUREVA capacity of 200 and commissioned=true. Stripe live listed an enabled checkout webhook at the expected route. Resend reported the root domain verified and five recent deliveries. These checks do not validate runtime secrets, exact sender subdomain, webhook processing or a live purchase.
- Remaining checks include live Passport, Turnstile, migration, staff scans and redemption, wallet issuance and protected waiver recovery. No payments, sign-ins, notifications, or guest changes were initiated.

## Operating the editor

Use Master Admin → Environment & Settings. Search by key or purpose. Review the diff before applying. Admin values override matching environment defaults on the next participating request. Reset removes an override. No plaintext credentials are shown. The latest 100 revisions retain changed names, timestamp and a session fingerprint. This is not a full rollback log. Save a record of prior business terms before editing.

The editor retains certified AUREVA terms and rejects reductions below the effective capacity. The existing locked inventory transaction applies approved capacity at the next inventory operation. Tiered prices override general admission. Add-ons need both price and credits or departure time. The VIP amount is computed. A missing settings object means no overrides. Unavailable or malformed storage blocks participating requests with 503. Gate and bar staff endpoints are independent of this read.

Configuration status uses a reviewed catalog. New external variables require a catalog entry. Secret checks report presence only. A new release must go through normal launch certification. Verify the live site after deployment before editing production settings.

## Runtime readers

| Netlify name | Purpose | Selected source files |
|---|---|---|
| `DATABASE_URL` | Neon database connection for inventory and relational records | `_admission-inventory.mjs`, `_bundle-refunds.mjs`, `_commissioning-control.mjs`, `_cycle-rewards.mjs`, `_drink-ledger.mjs`, `_passport-auth.mjs`, `_password-store.mjs`, `_sales-control.mjs`, `admin-community-history.mjs`, `admin-community.mjs`, `admin-readiness.mjs` |
| `RESEND_API_KEY` | Authorizes sending through Resend | `_email-service.mjs`, `_sales-control.mjs`, `admin-community-launch.mjs`, `admin-readiness.mjs`, `apply.mjs`, `passport-config.mjs`, `passport-email.mjs`, `passport-request.mjs` |
| `STRIPE_SECRET_KEY` | Creates Stripe checkouts and manages payments and refunds | `_sales-control.mjs`, `_stripe.mjs`, `admin-readiness.mjs`, `create-addon-checkout.mjs`, `create-checkout.mjs` |
| `STRIPE_WEBHOOK_SECRET` | Verifies Stripe payment notifications | `_sales-control.mjs`, `_stripe.mjs`, `admin-readiness.mjs` |
| `WILDONES_ADMIN_KEY` | Master Admin login credential | `_admin-auth.mjs`, `_sales-control.mjs`, `admin-auth.mjs`, `admin-readiness.mjs` |
| `WILDONES_ADMIN_SESSION_SECRET` | Signs administrator sessions | `_admin-auth.mjs`, `_sales-control.mjs`, `admin-auth.mjs`, `admin-readiness.mjs` |
| `WILDONES_APPLICATION_NOTIFY_TO` | New application recipient | `apply.mjs` |
| `WILDONES_AUREVA_2026_CAPACITY` | No inventory reader. Review before removal. Use TICKET_CAPACITY. | No matching runtime reader |
| `WILDONES_AUREVA_2026_COMMISSIONING_CHECKOUT_EMAILS` | Restricts controlled checkout to authorized addresses | `_checkout-access.mjs` |
| `WILDONES_AUREVA_2026_DRINK_PACKAGE_CREDITS` | Drinks per package, 1–24 | `_addons.mjs`, `_sales-control.mjs` |
| `WILDONES_AUREVA_2026_DRINK_PACKAGE_PRICE_CENTS` | Drink package in cents | `_addons.mjs`, `_sales-control.mjs` |
| `WILDONES_AUREVA_2026_LATE_STAY_DEPARTURE_TIME` | Departure, e.g. 10:00 AM HST (enter 10:00 AM) | `_addons.mjs`, `_sales-control.mjs` |
| `WILDONES_AUREVA_2026_LATE_STAY_PRICE_CENTS` | Late checkout in cents | `_addons.mjs`, `_sales-control.mjs` |
| `WILDONES_AUREVA_2026_TICKET_CAPACITY` | Maximum admissions including active holds | `_admission-inventory.mjs`, `_sales-control.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE1_ENDS_AT` | Phase 1 end, ISO timestamp with UTC offset | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE1_NAME` | Phase 1 label | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE1_PRICE_CENTS` | Phase 1 admission in cents | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE2_ENDS_AT` | Phase 2 end, ISO timestamp with UTC offset | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE2_NAME` | Phase 2 label | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE2_PRICE_CENTS` | Phase 2 admission in cents | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE3_NAME` | Phase 3 label | `_payments.mjs` |
| `WILDONES_AUREVA_2026_TICKET_PHASE3_PRICE_CENTS` | Phase 3 admission in cents | `_payments.mjs` |
| `WILDONES_AUREVA_2026_VENUE_ADDRESS` | Private guest arrival address | `_venue.mjs`, `_sales-control.mjs` |
| `WILDONES_AUREVA_2026_VENUE_INSTRUCTIONS` | Directions and arrival notes | `_venue.mjs` |
| `WILDONES_AUREVA_2026_VENUE_NAME` | Private venue name | `_venue.mjs`, `_sales-control.mjs` |
| `WILDONES_BAR_KEY` | Bartender access credential | `_bar-auth.mjs`, `_sales-control.mjs`, `admin-readiness.mjs` |
| `WILDONES_BAR_SESSION_SECRET` | Signs bartender sessions | `_bar-auth.mjs`, `_sales-control.mjs`, `admin-readiness.mjs` |
| `WILDONES_CHECKIN_KEY` | Door staff access credential | `_checkin-auth.mjs`, `_sales-control.mjs`, `admin-readiness.mjs` |
| `WILDONES_CHECKIN_SESSION_SECRET` | Signs door staff sessions | `_checkin-auth.mjs`, `_sales-control.mjs`, `admin-readiness.mjs` |
| `WILDONES_COMMUNITY_CERTIFIED_SHA` | Commit approved for community launch | `admin-cohort.mjs`, `admin-community-launch.mjs` |
| `WILDONES_EMAIL_ALERT_TO` | Delivery alert recipient | `_email-service.mjs` |
| `WILDONES_EMAIL_AUTOMATION_ENABLED` | Run scheduled AUREVA email jobs | `aureva-email-scheduler.mjs` |
| `WILDONES_EMAIL_FROM` | Resend sender, optionally Name <address> | `_email-service.mjs`, `_sales-control.mjs`, `admin-community-launch.mjs`, `admin-readiness.mjs`, `apply.mjs`, `passport-config.mjs`, `passport-email.mjs`, `passport-request.mjs` |
| `WILDONES_HALORA_2027_CAPACITY` | No inventory reader. Review before removal. Use TICKET_CAPACITY. | No matching runtime reader |
| `WILDONES_HELP_EMAIL` | Guest support address | `_apple-wallet.mjs`, `_email-service.mjs`, `admin-applications.mjs`, `admin-operations.mjs`, `admin-waiver-resign.mjs`, `apply.mjs`, `aureva-email-scheduler.mjs`, `passport-request.mjs` |
| `WILDONES_INVITE_ACCESS_SECRET` | Protects invitation access | `_invitations.mjs`, `_sales-control.mjs`, `admin-readiness.mjs` |
| `WILDONES_LEGACY_IMPORT_ENABLED` | Permits legacy guest import in production | `_community.mjs` |
| `WILDONES_LEGACY_MIGRATION_SECRET` | Signs migration reviews and community launch approvals | `admin-community-launch.mjs`, `admin-legacy-migration.mjs`, `admin-request-archive.mjs` |
| `WILDONES_NOCTURNE_2027_CAPACITY` | No inventory reader. Review before removal. Use TICKET_CAPACITY. | No matching runtime reader |
| `WILDONES_PASSPORT_SESSION_SECRET` | Authenticates guest Passport sessions | `_passport-auth.mjs`, `_sales-control.mjs`, `admin-readiness.mjs`, `endorsement-claim.mjs`, `passport-config.mjs`, `passport-email.mjs`, `passport-endorsement.mjs` |
| `WILDONES_RECOVERY_APPROVAL` | Validates one-off historical cohort recovery proof | `admin-cohort.mjs` |
| `WILDONES_RESEND_WEBHOOK_SECRET` | Verifies Resend delivery events | `resend-webhook.mjs` |
| `WILDONES_SITE_URL` | Base address for guest links and redirects | `_email-service.mjs`, `_security.mjs`, `addon-confirmed.mjs`, `admin-applications.mjs`, `admin-operations.mjs`, `admin-waiver-resign.mjs`, `apply.mjs`, `aureva-email-scheduler.mjs`, `create-addon-checkout.mjs`, `create-checkout.mjs`, `passport-request.mjs`, `ticket-confirmed.mjs`, `ticket-qr.mjs`, `ticket-wallet.mjs`, `wallet-credential.mjs` |
| `WILDONES_SUNVEIL_2027_CAPACITY` | No inventory reader. Review before removal. Use TICKET_CAPACITY. | No matching runtime reader |
| `WILDONES_TICKET_ACCESS_SECRET` | Signs private ticket and scanner credentials | `_addon-return.mjs`, `_checkout-return.mjs`, `_sales-control.mjs`, `_ticket-token.mjs`, `admin-readiness.mjs`, `create-checkout.mjs` |
| `WILDONES_TICKET_QR_SECRET` | Required by launch checks. Scanner signing uses TICKET_ACCESS_SECRET | `_sales-control.mjs`, `admin-readiness.mjs` |
| `WILDONES_TURNSTILE_SECRET_KEY` | Validates challenge responses on the server | `_sales-control.mjs`, `_turnstile.mjs`, `admin-readiness.mjs`, `app-config.mjs`, `passport-config.mjs` |
| `WILDONES_TURNSTILE_SITE_KEY` | Identifies the Cloudflare challenge widget | `_sales-control.mjs`, `_turnstile.mjs`, `admin-readiness.mjs`, `app-config.mjs`, `passport-config.mjs` |
