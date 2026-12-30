# Independent provider lock evidence (experimental; NOT a release authorization)

This is an isolated, source-only prototype. It does not replace, relax or connect
to the production build guard, protected preflight, commissioning or handoff.
The currently published artifact and authorization remain unchanged.

## Proposed trust channel

A consumer creates a random 256-bit challenge for exactly one phase, immutable
candidate SHA/deploy ID and incumbent SHA/deploy ID, expiring after five minutes.
An operator dispatches the dedicated GitHub workflow on protected main. It
uses only the existing main-restricted release-certification-read environment
and its existing provider credential. It does not call a Netlify write API,
dispatch builds, publish, or create a grant. It verifies the locked provider
pointer before and after its reads, checks the candidate, and, for handoff,
uses full existing ready-deploy pagination and exact runtime identity.

A successful GitHub workflow and exact step containing the digest of the fresh
challenge are evidence. Consumers fetch run and job details directly over HTTPS
from GitHub's public API; no artifact download token or Netlify credential is
needed. The proof is authenticated GitHub metadata, not a standalone
cryptographic signature. It does not substitute for all required production
workflow certification, publication, or authorization.

The trust tuple (repository numeric ID, installed workflow ID, independently
reviewed exact main SHA) must be obtained outside the candidate and verified
against the immutable workflow and its transitive script blobs. It must NOT
come from a challenge, mutable environment supplied by the candidate, or a
candidate's self-attestation. The code deliberately does not install that trust
tuple. A new nonce is required for each gate invocation, with no caching of
successful proofs. A failed, expired or unavailable check is a HOLD.

## Installation gates (not satisfied by this prototype)

1. Verify the environment restriction and secret metadata, not the secret.
   Install the reviewed issuer on protected main through a separately approved
   release path that does not bypass the incumbent's maintenance, build, or
   publication controls. A draft or PR preview cannot execute a main-only
   protected secret. There is a bootstrap dependency; this change does not
   claim to solve it by merging itself.
2. Independently verify real GitHub run/step metadata and end-to-end challenge
   exchange, including real Netlify in-flight state and lookup semantics.
   The prototype accepts only an exact building state during build checkpoints
   and a ready, unpublished, unique candidate at handoff. The recent list
   identifies the in-flight deploy (not an exhaustive list of historical
   in-progress artifacts); the ready list is exhaustively bounded and fails
   closed when incomplete.
3. Measure runner startup latency and bounded build waits within the existing
   free budget. No automatic workflow dispatch is implemented. A manual
   dispatch needs fresh exact inputs and a runner available within expiry.
   Verify a supported credential-free consumer and secure independently
   pinned trust distribution before connecting any guard.
4. Design the protected server-side two-step handoff challenge and single-use
   server-side state, so a fresh check is completed before the existing grant
   operation. Preserve the incumbent's lock, all runtime sale/commissioning
   and compatibility checks, exact production certification, existing owner
   authorization and original deadlines. Do not make a browser-provided run ID
   or digest sufficient by itself.
5. Independently test loss of lock during and between phases, stale/duplicate
   candidate, failed or skipped workflow, expiry, replay, time skew,
   rate-limit/unavailable provider, and actual manual protected publication.
   A GitHub proof is a point-in-time observation, not a lock lease; it cannot
   prevent a subsequent provider state change. Keep the final direct provider
   review and existing protected release controls until equivalence is proven.

The existing required workflows and release guard must remain unchanged
during this work. The new workflow is dispatch-only and only runs on main.
No production invocation, automatic publication, configuration changes,
credential provisioning or sale changes are authorized by this prototype.
