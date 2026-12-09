# UAREFAKE — SOLVEX Terminal

The public terminal interface for the SOLVEX Infinite Space Solution Engine.

## Operating boundary

- Accepts real enterprise problems through tenant-authenticated intake.
- Confirms the tenant session and enterprise persistence readiness before enabling submission.
- Persists problem records for authorized human review.
- Keeps authorization, solution generation, execution, independent verification, evidence, and release as separate stages.
- Does not present an unconfigured shell runner, browser adapter, or external AI agent as an operational SOLVEX capability.

## Architecture

- **Frontend:** React + Vite, deployed on Vercel at `uarefake.space`.
- **Enterprise identity and API:** same-origin gateway to the existing Render Kinetic service.
- **Engine execution:** remains on the separate Render Kinetic service; the Vercel frontend is not the execution engine.
- **Domain boundary:** this repository serves `uarefake.space`. It does not configure or deploy `uarefake.com`.

## Development

- `pnpm dev` — local development server.
- `pnpm build` — production frontend and API build.
- `pnpm check` — TypeScript validation.
- `pnpm test` — test suite.

Problem submission is not solution execution. Any later stage must be backed by its own authorized API response and evidence.
