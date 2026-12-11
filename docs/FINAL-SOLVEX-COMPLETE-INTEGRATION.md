# FINAL SOLVEX COMPLETE INTEGRATION — ONE COORDINATED BUILD

Inspect the entire `iamfather420-ctrl/Full-Build` repository and all related SOLVEX repositories, branches, workflows, integrations, and deployment configurations.

Our destination is the existing operational terminal:

`https://uarefake.space`

The objective is to get every SOLVEX component accounted for, integrated, authenticated, persistent, and tested in one coordinated effort.

## 1. ONLY TWO EXCLUSIONS

Do not touch:

- Daisy AI UI OS.
- Daisy and its Daisy-specific systems.

These must remain completely separate and intact.

Everything else that belongs to SOLVEX is in scope.

Do not merge or duplicate applications. Preserve the existing terminal and Render Kinetic execution architecture.

## 2. COMPLETE GITHUB AUDIT

Inspect all relevant repositories, branches, commits, source files, configuration files, GitHub Actions, deployment workflows, and existing integrations.

Inspect all SOLVEX functionality, including:

- Enterprise intake.
- Paradox Engine and paradox catalog.
- Solution generation.
- Independent verification.
- Evidence Engine.
- JIT software generation.
- Worker dispatch and execution.
- Artifact storage.
- Customer workspaces.
- Tenant-scoped persistence.
- Review and approval.
- Marketplace and purchase eligibility.
- Security and authorization.
- Audit trails and receipts.
- All supporting APIs and services.

Do not assume code is operational merely because it exists.

## 3. ALL AUTHENTICATION AND OIDC

Reconcile every authentication mechanism.

Inspect:

- Neon OIDC.
- Google/Gmail OAuth, if configured.
- Email OTP, if configured.
- OAuth authorization-code flow and PKCE.
- Issuer, client ID, audience, JWKS, and redirect URI.
- Callback and logout URLs.
- Session creation, expiration, refresh, and revocation.
- Tenant and membership claims.
- Role and permission resolution.
- Frontend authentication initialization.
- Backend authentication middleware.
- Protected APIs.
- CSRF and same-origin protections.
- Login-state storage and multi-replica compatibility.

Reconcile the different `AUTH_*` and `OIDC_*` environment-variable conventions.

Establish the correct authentication configuration for `uarefake.space`.

Test actual browser login, callback, tenant resolution, session persistence, logout, and unauthorized access rejection.

## 4. ALL PRODUCTION CONFIGURATION AND SECRETS

Inspect the GitHub repository configuration, GitHub Actions secrets and variables, deployment configuration, and available Vercel and Render integrations.

Identify every required environment variable and determine which service consumes it.

Include:

- OIDC configuration.
- Neon database credentials.
- API authentication secrets.
- Worker execution credentials.
- Worker replay-control credentials.
- Verifier credentials and signing configuration.
- Artifact storage credentials.
- Render service configuration.
- Vercel deployment configuration.
- Any other required SOLVEX provider credentials.

Create a complete secret inventory containing:

- Variable name.
- Purpose.
- Required service.
- Current configuration status.
- Whether it is missing, configured, or unverified.
- Whether it needs to be moved or reconciled.

**Security requirements:**

- Never print secret values.
- Never commit secrets.
- Never expose private keys or tokens in reports.
- Never copy production credentials into source code.
- Never rotate or replace credentials without approval.
- Use authorized secret-management interfaces and masked status checks.

Once the audit identifies the correct configuration, prepare the complete secure configuration plan for `uarefake.space` and Render Kinetic.

## 5. COMPLETE NEON DATABASE INTEGRATION

Audit all Neon projects, branches, schemas, migrations, roles, grants, and RLS policies.

Reconcile migrations 0005–0010 and verify the actual migration ledger.

Identify:

- Authoritative production database.
- Correct enterprise branch.
- Required runtime database role.
- Dedicated worker database role.
- Dedicated verifier database role.
- Worker replay-control storage.
- Tenant isolation.
- Durable problem, solution, artifact, and evidence persistence.

Resolve all memory-only and non-persisted execution paths.

Verify persistence after application restart.

Do not delete, overwrite, or migrate production data without approval and backup.

## 6. RENDER KINETIC AND EXECUTION

Verify the existing execution engine and all its dependencies.

Inspect:

- Worker URL and readiness.
- Signed dispatch.
- Worker identity.
- Replay protection.
- Sandbox configuration.
- Runtime execution.
- Stage receipts.
- Artifact retrieval.
- Error handling.
- Recovery and retry.
- Independent verifier communication.

Do not invoke unsafe legacy global-state pipelines for enterprise tenants.

Do not create a second execution engine.

## 7. ARTIFACT STORAGE AND INDEPENDENT VERIFICATION

Verify private artifact storage, bucket provisioning, credentials, object integrity, SHA-256 binding, and authorized retrieval.

Verify that independent verification uses a genuinely separate identity and trusted signing authority.

Keep the documented Stage 14 external OpenAI evaluator disabled unless a separately approved architecture changes that requirement.

No worker may independently certify its own execution.

## 8. CUSTOMER WORKFLOW

Verify the complete SOLVEX workflow:

1. Customer sign-in.
2. Tenant identification.
3. Problem intake.
4. Durable problem persistence.
5. Problem review.
6. Solution-job creation.
7. Paradox execution.
8. Solution generation.
9. JIT artifact generation.
10. Independent verification.
11. Evidence generation.
12. Customer evidence readback.
13. Customer-controlled testing.
14. Final approval.
15. Purchase eligibility assessment.

Every stage must be authenticated, authorized, and auditable.

Maintain:

- Capability ≠ Authority ≠ Authorization ≠ Execution.
- Information ≠ Evidence ≠ Proof.
- Prove Before Power.
- Proof before purchase.

## 9. BUILD, TEST, AND DEPLOYMENT RECONCILIATION

Inspect all build systems, package managers, lockfiles, missing source modules, CI workflows, branch protection, and deployment targets.

Identify the exact source commit and deployment currently serving `uarefake.space`.

Verify:

- Build.
- Typecheck.
- Unit tests.
- Integration tests.
- OIDC tests.
- Tenant isolation.
- API authorization.
- Worker execution.
- Artifact persistence.
- Independent verification.
- End-to-end customer workflow.
- Backup and restore.
- Rollback.
- Monitoring and recovery.

Distinguish local tests, CI tests, preview deployments, and production verification.

## 10. FINAL CONSOLIDATED REPORT

Deliver one complete report with:

1. Everything discovered in Full-Build.
2. Every SOLVEX component.
3. Every required source file.
4. Every missing implementation.
5. Every authentication and OIDC dependency.
6. Every required secret name and consuming service.
7. Every Neon migration and database requirement.
8. Every Render worker and execution dependency.
9. Every artifact storage and verifier dependency.
10. Every API and frontend connection.
11. Every security and authorization requirement.
12. Every build and deployment dependency.
13. Every outstanding blocker.
14. Exact files requiring modification.
15. Exact implementation sequence.
16. Test and verification evidence.

Classify each item as:

- Implemented and verified.
- Implemented but disconnected.
- Configuration missing.
- Implementation missing.
- Tested locally only.
- Verified in CI only.
- Production verification missing.
- External provider required.
- Owner approval required.

## 11. EXECUTION RULES

Audit everything first, then prepare one coordinated implementation plan.

Do not leave SOLVEX functionality behind simply because it exists in another repository or service.

Do not blindly copy entire repositories or duplicate systems.

Do not modify Daisy or Daisy AI UI OS.

Do not change production DNS, secrets, Neon data, or production deployments without explicit approval.

Do not enable payments, marketplace publication, or release authority prematurely.

**FINAL OBJECTIVE**

One complete SOLVEX system operating through `uarefake.space`, using the existing terminal, Render Kinetic, Neon, and the correct authenticated integrations.

Everything belonging to SOLVEX must be accounted for.

Only Daisy and Daisy AI UI OS are excluded.

Find everything. Integrate everything. Test everything. Prove everything before production deployment.
