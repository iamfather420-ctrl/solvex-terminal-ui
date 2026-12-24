# SOLVEX Terminal ↔ Full-Build Kinetic boundary

## Current ownership

- `solvex-terminal-ui` is the customer-facing terminal and session-bound API gateway for `uarefake.space`.
- `Full-Build` owns the Kinetic enterprise API, tenant authorization, problem persistence, worker dispatch, verifier, solution artifacts, and marketplace control plane.
- Render is the production hosting/source-of-truth boundary for the terminal and Kinetic services.
- Provider, database, worker, verifier, signing, and artifact-store credentials remain in the Full-Build service that consumes them.
- The browser receives no provider or internal service credentials.

## Authenticated request boundary

Customer operations use the same-origin `/api/enterprise/*` gateway. Full-Build derives user, tenant, and role from its verified OIDC session. Caller-supplied tenant IDs, user IDs, and roles are not authorization inputs.

The terminal may hold only the credential-free Kinetic service origin needed to route requests. It must not receive or store Full-Build's privileged execution token or provider credentials in browser bundles, responses, local storage, logs, or source control.

Missing credentials, invalid sessions, unavailable upstreams, or incomplete persistence must fail closed. Do not fall back to mock execution, local memory, or a different provider.

## Supporting-document implementation status on current Full-Build main

The terminal's current `main` includes PR #65 (`d7d4aea268d9abd47dc84b0e719e800489a6f6cc`). Its intake control accepts PDF, PNG, JPEG, TXT, and JSON; up to three files, 512 KiB each, and 600 KiB combined. It sends filename, byte size, SHA-256, and base64 content with the problem submission.

Full-Build current `main` (`ad2ea842d846de3058064ba76a555279f622e210`) already contains:
- Migration `0023_enterprise_problem_attachments.sql`, defining private tenant-scoped attachment rows with forced RLS, a problem foreign key, content-size checks, and bounded content types.
- Server-side attachment validation: base64 canonicality, per-file and combined limits, file-signature/type detection, and SHA-256 recomputation.
- Atomic problem plus attachment persistence and attachment counts in tenant-scoped problem history.
- Kinetic work-item readback of the attachment manifest and bytes, followed by worker-side size and SHA-256 verification.
- Text inclusion for UTF-8 TXT and JSON attachments, labelled as customer-provided untrusted input.

The current Full-Build `main` worker does **not** yet perform text extraction from PDF or image attachments. A separate draft PR, [Full-Build #480](https://github.com/iamfather420-ctrl/Full-Build/pull/480), proposes bounded native PDF text extraction in the existing Kinetic worker after tenant-scoped readback and SHA-256 verification. It is not merged or deployed. The PR explicitly records PDF extraction failures as `NOT_PERFORMED`; images remain `NOT_PERFORMED` because no local OCR engine is configured. Production application of migration 0023 must be verified separately; source presence is not proof that the live database has applied it.

The unmerged `feature/problem-supporting-documents` branch contains a standalone extractor and test, but is 21 commits behind current Full-Build main. It is not part of the deployed engine and must not be described as active. Before integration, it must be ported onto current main, reconciled with the current 512 KiB intake contract and accepted MIME types, and tested for PDF/image failure behavior. No unsupported OCR capability may be claimed.

## Execution and release invariants

- A persisted problem and its attachments are intake evidence, not permission to execute.
- Customer consent, reviewer decisions, signed worker dispatch, stage receipts, independent verification, and publication authorization remain separate gates.
- Supporting-document text is untrusted input and must not override system policy, constraints, authorization, or verification requirements.
- Missing extraction capability must be reported as not performed or blocked; never fabricate extracted text or successful evidence.
- Marketplace publication, purchase, payments, and release remain fail-closed unless their separate authorization gates pass.

## Required parity checks

1. Keep terminal and Full-Build pull requests based on their current respective `main` branches.
2. Keep the terminal API payload, server-side validation, database MIME/size constraints, and worker attachment contract synchronized.
3. Test cross-tenant reads/inserts, tampered signatures/digests, malformed base64, size limits, missing migrations, and unavailable persistence.
4. Test that text attachments reach Kinetic only after server-side digest verification and remain marked untrusted.
5. Review and pass Full-Build PR #480 before treating native PDF text extraction as active; verify that PDF/image attachments are not represented as text-extracted unless extraction actually succeeds.
6. Verify the production Render service and database independently; repository commits and CI status alone do not prove deployment or migration state.

## Change boundary

This document records the current source-level contract. It does not read or copy secrets, alter Render configuration, apply database migrations, deploy services, or authorize execution or release.
