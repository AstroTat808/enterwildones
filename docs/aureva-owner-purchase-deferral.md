# AUREVA owner-approved purchase deferral

This is a prospective launch-policy alternative, not a manual payment override.

- The original $155 live test remains the default. A published, exact-SHA
  certified AUREVA build can accept a typed owner/admin decision while sales
  are closed, all production sources are present, the 200-seat inventory is
  reconciled and empty, no active sandbox admissions or live Stripe sessions
  exist, and the **only** cross-system finding is the absent controlled order.
- The approval is bound to the published SHA, archived, audit logged, and
  expires in at most seven days. It does not open sales. All manual rehearsal,
  waiver, physical device, refund, safety, pricing, archive, release and
  identity requirements are unchanged. Evidence must describe what occurred;
  an old sandbox ticket is not evidence of live settlement.
- After a fresh certificate and explicit protected sales authorization,
  the first observed paid admission from a non-rehearsal identity is checked
  every five minutes against the live Stripe account and matching payment,
  identity, invitation, ticket indexes, issued Neon seat, price snapshot and
  purchased add-on entitlements (including drink ledger). No $155 cart is
  required of a real customer. Optional add-ons not bought by the customer
  are not certified. No waiver signature or physical activity is fabricated.
- A mismatch, source failure, expired approval or stale monitor fails closed
  for further sales. Existing issued tickets are left intact. The monitor
  never writes the sales authorization or creates a charge/refund, and
  records terminal findings in Launch History. The first verification is
  bounded to the first observed paid session (ordered by Stripe creation time
  and ID); several checkouts may be in flight during a polling interval.
  If the owner closes sales or changes the deployment, normal protected
  authorization is required again.
- Before deployment, review all source and workflow checks. After deployment,
  refresh the Operation First Light production report to expose the contextual
  deferral control and eligibility. The protected controls must be used to grant
  the owner decision for the new SHA; development or deploy previews cannot record it. No sales are
  opened merely by deploying this change.

## Reusing rehearsal evidence

John Doe's historical sandbox retirement preserved the old ticket, payments,
invitation, physical-usage records and archive digest. The verified historical
record can support the specific invitation/approval/fulfillment and actual
recorded check-in/add-on activity without buying again. It cannot by itself
prove duplicate-scan rejection, final drink-credit rejection, signed-waiver
QR behavior, separate late-stay scan, failed checkout, refund,
site inspection or a documented safety/fallback exercise. AUREVA insurance is
owner-managed externally and is excluded from mandatory internal verification;
this does not certify coverage or change insurance obligations. Use the ordinary
manual rehearsal controls to record only evidence actually available and
leave unknown checks pending. The protected live-order deferral does not
approve manual items or change the guest records.
