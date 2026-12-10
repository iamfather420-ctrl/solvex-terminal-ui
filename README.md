# UAREFAKE — SOLVEX Terminal

The single customer-facing terminal for the SOLVEX Infinite Space Solution Engine.

## Customer workflow

- Customers sign in at `https://uarefake.space` and submit a real enterprise problem with its constraints.
- The verified enterprise service persists each problem under the authenticated tenant.
- The submitting tenant member can start a bounded pre-purchase candidate trial from the same page.
- The terminal reads job and stage receipts from the enterprise service and displays the candidate test lifecycle.
- Independent assessment, factual verification, delivery, payment, publication, and production release remain separate controls. A candidate test never grants those authorities.

## Runtime architecture

- **Customer interface:** React + Vite, served by the Render web service `solvex-terminal-ui` at `uarefake.space`.
- **Same-origin API gateway:** Render terminal proxies `/api/auth/*` and `/api/enterprise/*` to the canonical Kinetic service.
- **Identity and tenant authority:** Kinetic owns OIDC, verified membership, and session cookies.
- **Persistence and engine execution:** Kinetic uses the enterprise Neon database and dispatches tenant-scoped jobs to the configured worker.
- **Domain boundary:** `.space` is the customer entry point. The terminal does not require a separate local MySQL database for customer intake or proof workflow.

## Development

- `pnpm dev` — local development server.
- `pnpm build` — production frontend and API build.
- `pnpm check` — TypeScript validation.
- `pnpm test` — test suite.

Problem submission is not solution execution. Each later stage must be backed by its own authorized enterprise API response and evidence receipt.
