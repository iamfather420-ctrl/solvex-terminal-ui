# Terminal supporting-document transport

The `.space` intake adds a single authenticated `FormData` request to `POST /api/enterprise/problems`. Text fields use `title`, `industry`, `description`, JSON-encoded `constraints`, and optional `expected_outcome`; each attachment is repeated under `supporting_documents`. Browser requests use same-origin cookies (`credentials: include`) and do not send tenant identity as authority.

## Client limits (must match Full-Build main intake contract)

Aligned with Full-Build `problem_attachments` / worker bounds on `main` (`023b9bf…`):

- **Maximum 3 files**
- **512 KiB (524288 bytes) per file**
- **600 KiB (614400 bytes) combined**
- **Types:** PDF, PNG, JPEG, TXT, JSON only

These UI checks are usability guards. Authoritative validation remains on the server (content type, size, SHA-256). Uploaded documents are **information**, not evidence or proof.

## Transport notes

The Render gateway streams multipart (with a separate transport ceiling) and only forwards multipart on that exact POST route. The Vercel enterprise catch-all is JSON-only and returns HTTP 415 for multipart instead of forwarding an empty or corrupted body. The UI retains selected files unless a recognized successful problem-persistence receipt is returned.

This terminal repository does not implement Kinetic attachment persistence, object storage, extraction, or solution-job integration. Those remain Full-Build responsibilities. Do not describe a green terminal UI check as secure storage, extraction, or document content reaching a Kinetic job until disposable/authenticated E2E evidence exists.
