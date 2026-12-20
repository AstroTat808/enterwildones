# GitHub Actions runner recovery

## Distinguish runner allocation from application failures

When a workflow job fails before any step runs, inspect the exact run attempt's job record: runner label, runner ID/name, steps, conclusion and timestamps. No assigned runner and no executed steps may indicate a startup or dispatch failure, rather than an application test failure. A successful Netlify build does not establish that a GitHub-hosted runner was allocated.

The **Runner Dispatch Diagnostic** requests Ubuntu 24.04 and 22.04 separately without checking out the repository, installing dependencies, reading secrets or calling external services. Both jobs must execute their proof step successfully to establish that both runner labels were available at that time. A pass is not proof of the original failure's cause or of future availability.

## Recovery procedure

1. Preserve the failed workflow's run ID, attempt, job ID, exact commit SHA and observed failure. Do not change application code to mask an unassigned runner.
2. Run the diagnostic via Actions (`workflow_dispatch`), or on a PR modifying the diagnostic itself. Inspect both job records and summaries. If a runner is still unassigned, investigate the repository's Actions policy, runner availability and applicable GitHub billing/quota controls without assuming a specific cause. Do not change repository visibility, billing, secrets or release policy as a workaround.
3. Once runners are available, rerun the actual failed workflow on the same exact commit where possible. If the platform will not permit another attempt, document the reason and create a legitimate corrective commit on the PR branch if needed. A different SHA requires fresh certification.
4. Inspect every applicable mandatory job in Build Check, Launch Certification, Production visual QA (including approved screenshot regression, logo integrity and browser/viewport coverage), Release Certification, and all other required checks. Honor existing event-specific applicability only. A missing, pending, failed or skipped required job blocks merge. Diagnose executed test failures independently.
5. Merge only the certified exact PR head against the current main. After merge, verify the published Netlify production deploy for the exact merge commit and its complete post-deployment certification before merging the next release.

The diagnostic is deliberately independent. It changes no release gate, test threshold, cancellation policy or application behavior. It is never a substitute for build, launch, visual, payment, security, accessibility or release certification.
