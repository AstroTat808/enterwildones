# Restricted Netlify deployment metadata extension — qualification only

This isolated source is intended to qualify a private extension with **only
`site:read`** for the Enter Wild Ones team and one project. It is not an
installable or commissioned extension: the SDK wrapper, private extension
hosting/registration, and unattended machine authentication have not yet
been exercised against Netlify. Do not register/install it on the live team
until all requirements below are verified. No change has been made to the
application release readers, workflows, build guards, grant policy,
production configuration, or sales authorization.

## Security boundary

- The extension manifest requests project read only; it does not request
  environment, user, publishing, or project-write scopes.
- The endpoint requires the SDK's authenticated team/project context for
  exactly the Wild Ones project. A caller cannot supply a site ID, arbitrary
  URL, provider path, deploy ID, bearer token, or provider HTTP method.
- The only operations are current locked production incumbent (including a
  second publication-pointer read) and bounded ready/main deployment pages.
  A deploy ID for the incumbent is selected by the provider itself. Unknown
  locks, malformed identities, mixed project deploys, missing metadata and
  provider failures block. Pagination preserves duplicates rather than
  inventing a single candidate. A full tenth page is incomplete evidence.
- The provider token stays in the authenticated SDK execution context.
  Never export it to GitHub, the application, browser, or build environment.
  Response values are a strict allowlist. No secrets, raw provider payloads,
  or provider error text are returned. No cache and no redirects.
- The response is explicitly marked `qualificationOnly: true`. It must
  never be accepted by the existing build guard, hosted certification, grant
  preflight, dashboard, or release runtime as production authorization.
- No injected functions, build hooks, scheduler or write/publish endpoint.

## Offline test

From this directory, run `node --test test/metadata.test.mjs`. This tests
the actual metadata adapter with synthetic SDK context/provider data; it
does not exercise or establish the real provider permission scope. The
SDK endpoint wrapper uses the documented `withNetlifySDKContext` interface;
the SDK package and generated project scaffold are deliberately not installed
or deployed by the Wild Ones repo. The missing scaffold must be generated
and locked as a dedicated private extension project after qualification
prerequisites are met. Never associate the extension with the live
Enter Wild Ones deployment project itself.

## Commissioning hold — independent proof needed

Netlify documents private extensions and the SDK as available on all team
plans. Extensions are installed at team level and API scopes are determined
by the installed extension. The SDK provides a provider credential to the
authenticated extension UI endpoint, and endpoints may also be invoked from
extension build-event handlers. These facts alone do not establish a
supported unattended read-only credential or transport for external
GitHub Actions jobs and the application's unpublished production functions.

1. Verify extension setup remains free on the actual Free Legacy plan and
   confirm headroom for extension and release builds and the shared team
   free limits. The observed team usage was 228 of 300 build minutes and
   40 of 100 GB bandwidth; re-read immediately before action. No upgrade,
   paid add-on, or staging site is authorized.
2. Generate a dedicated SDK scaffold with pinned dependencies, verify
   the real SDK middleware's authenticated context and project check, review
   the private extension source, and test against a permitted non-mutating
   provider metadata request. Confirm the precise SDK token scope actually
   permits both publication pointer and fully paginated production deploy
   reads while prohibiting project writes, env reads/writes and unrelated
   actions. No real write attempt is needed to prove a permission denial;
   inspect provider scope/permissions instead.
3. **Block on missing headless identity.** Establish the provider-supported,
   authenticated, non-exported, non-replayable channel by which each
   independent GitHub certification job, production build guard, candidate
   preflight and read-only Deployment Center can obtain live metadata.
   An authenticated interactive UI endpoint, unsigned copy/paste,
   cached snapshot, owner PAT, or exposing/extracting the installation
   credential is not a substitute. Demonstrate exact identity, completeness,
   freshness and denial of unauthorized callers. The existing checks must
   continue to reject missing/ambiguous/stale data and unexpected skips.
4. Only then implement an independently reviewed exact provider reader
   replacement preserving the existing checks (including before/after build
   lock/pointer checks, all candidate certification jobs, hosted identity,
   fresh preflight and independent sales authorization). Until this step
   is complete all original credential dependencies remain fail-closed.
5. Follow the full zero-downtime runbook in
   `docs/zero-downtime-certification.md`, including actual candidate
   isolation, shared storage CAS, production configuration parity, exact
   candidate authorization and separate forward publication approval.
   Preserve the locked incumbent and live sales. No real charge, issue,
   waiver change, email, or fulfillment rehearsal is made by this extension.

Provider references:
- https://developers.netlify.com/sdk/get-started/introduction/
- https://developers.netlify.com/sdk/get-started/installation-flow/
- https://developers.netlify.com/sdk/endpoints/overview/
- https://developers.netlify.com/sdk/endpoints/values-and-methods/
- https://developers.netlify.com/sdk/publish/publish-extensions/
- https://docs.netlify.com/manage/billing/billing-for-legacy-plans/legacy-pricing-plans/
