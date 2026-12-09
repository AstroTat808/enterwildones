# Production Passport identity recovery

Open https://enterwildones.com/admin/passport-identity after signing in to Master Admin. The server-rendered page is authenticated and restricted to the canonical published production origin; it does not embed guest data in static assets or query strings.

If a link from an external site initially returns an authentication screen despite an existing Master Admin login, select **Continue with existing administrator session**. This makes a fresh same-origin navigation, allowing the browser to send its existing Strict session cookie. It does not create or bypass a session. If still unauthorized, sign in and navigate from that same browser tab.

1. Inspect the existing guest email. The tool reads the original email index, canonical user, phone index and deterministic application records for every realm with strong consistency. It does not list or disclose unrelated guests.
2. Review the original user ID and diagnostic results. If the user is active, the email and ID match, the phone index points to that ID, at least one application corroborates identity and there is no conflicting evidence, a missing email index may be restored. All other inconsistencies require manual investigation.
3. Type REPAIR EMAIL INDEX. The server re-reads the evidence, requires the original expected user ID, writes a strict audit record, creates the absent index conditionally (never overwrites it), reads it back and records successful verification. A race or failed audit blocks certification. If a repair reports uncertainty, inspect again before retrying.
4. Request a fresh sign-in link via /passport. Existing Turnstile, rate limiting, one-hour single-use tokens and normal guest inbox delivery remain mandatory. The admin recovery page cannot mint tokens, change emails, reactivate users, or issue tickets.

The public request logs report coarse outcomes without email addresses, tokens or provider response bodies. The existing guest, application, invitations, admissions, payment and waiver records remain untouched. The tool does not alter sender configuration or Stripe credentials.

Native browser forms under the protected no-referrer policy can send Origin: null. Recovery POSTs now require a valid signed browser session, a session-bound CSRF form value, and either the exact canonical origin or explicit same-origin Fetch Metadata for a missing/null Origin. Foreign and same-site-but-cross-origin requests are denied. The privacy policy and create-only recovery behavior remain unchanged. Bearer-only clients cannot operate this browser form.
