# Passport identity, health and communications

## Production-only workflow

The existing Community Management directory now loads without depending on a
150-record request archive or campaign certificate. It shows original identity,
verified login address, each realm's activity, and both approved-request and
verified-attendance migration provenance.

Use **Master Admin → Passport Health & Activation** for source reconciliation,
weighted health, diagnostic findings, daily historical snapshots and activation
status. A score is not reported when a required source is unavailable. It is an
internal record-association score, not a certification of external systems.
Scheduled checks write aggregate-only snapshots; no campaign mail is scheduled.

## Sender and release
All direct Resend senders use Wild Ones <access@enterwildones.com>. Update the
production-only WILDONES_EMAIL_FROM value to match after deployment; do not
change or expose the Resend key. The legacy sender is recognized solely for
historical signed QA webhooks. Confirm real provider delivery before launch.

## Identity review and approval
Use Preview Merge Accounts for a non-destructive audit of two identities. Fresh
successful email-login evidence is checked separately for each existing
account. The existing approved recovery pilot groups directory histories and
suppresses the secondary identity for activation. It does **not** transfer
ownership of admissions, rewards, immutable waiver evidence or payment records
or grant another identity access to them. Never suspend or delete a secondary
identity until an independently certified entitlement and authentication
transfer exists. Use the existing protected identity repair for missing
original email indexes; verified changed-login aliases are diagnosed without
rewriting records.

## Activation control
- Initial state is paused; authorization is explicit and bound to the exact
  published SHA, reviewed archive digest and pilot ID.
- Re-certification preserves the previous certificate's history.
- A current certificate, fresh admin login, verified pilot, verified health
  sources, zero critical identity findings and matching sender are required.
- Activation claims are per Passport, and the existing daily cap remains.
- Already activated and grouped secondary accounts are suppressed.
- Retrying is intentionally conservative: a persisted explicit Resend 429
  rejection, unchanged recipient, a five-minute cooldown and a fresh admin
  session are needed. Only one retry claim is permitted. Ambiguous transport
  errors, accepted messages, bounce/complaint outcomes, and inconsistent
  claims are held for human reconciliation; no new token is sent automatically.
- Pause prevents subsequent claims; a provider call already in progress may
  complete. Delivery acceptance and login activation are reported separately.

Before authorizing the community, verify the owner's current login and actual
account records in production, review both identities, confirm a real pilot
email through the configured provider, and complete the pilot sign-in/load.
Review the exact-SHA release checks first. No production actions are taken
by local tests.

### Login evidence
Successful single-use email authentication stores a hashed proof linked to the current address and credential versions independently of optional password security. A completed Passport load must match the signed session proof. Protected grouping demands fresh successful sign-in on both records. Previously recorded pilot login/load evidence remains valid for 24 hours only when the verified address change predates both steps and the credential version is unchanged. No email token or session secret is retained in the evidence store.
