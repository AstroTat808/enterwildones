# Master Admin environment and settings

The authenticated /admin/settings route shows configuration presence and purpose, grouped by service and realm. A configured key does not prove connectivity, delivery, valid credentials or launch readiness. Optional keys and legacy capacity names are labeled separately. Values are absent from the read-only HTML. No application configuration is sent to an external service.

The production export is read only. It never loads the business settings store, exposes form fields or accepts changes. Each existing handler continues using the deployed configuration. Gate, bar, Wallet, Passport, alert controls, payments, checkout and webhooks have no new storage dependency. The dashboard links to existing health and launch checks.

## Commissioning boundary

The request-scoped adapter and revisioned editor are tested with synthetic data only. A separate reviewed change must commission reads and writes together. Confirm the authorized editable fields and roles, agree on audit retention, validate paired add-ons and effective capacity against inventory, prove consistent pricing across checkout and fulfillment, and verify failure isolation for asynchronous delivery and payment handlers before activation. No query parameter, environment toggle or admin action in this release can activate them.

The test store uses conditional create and compare-and-set updates. A stale revision returns a conflict. Invalid or unavailable state fails closed. Recent revisions retain up to 100 timestamps, session fingerprints and field names without values. This history cannot reconstruct previous settings. Email automation, rewards, permissions, secrets, sales status and checkout access lists are outside the editable catalog.
