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
- **Daisy assistant:** the terminal exposes a same-origin `/api/daisy/chat` route. The server validates the customer's SOLVEX session, forwards only the signed tenant token to the pinned Daisy Render service, and never accepts a browser-supplied tenant ID. Daisy receives the canonical instruction and bounded conversation history. The current chat endpoint does not assert or expose live Tether Bubble topology.
- **Daisy boundary:** chat is explanatory and cannot execute nodes, create JIT software, verify a solution, or authorize release. Explicit problem execution remains in the authenticated Kinetic / enterprise lifecycle.

## Development

- `pnpm dev` — local development server.
- `pnpm build` — production frontend and API build.
- `pnpm check` — TypeScript validation.
- `pnpm test` — test suite.

Problem submission is not solution execution. Each later stage must be backed by its own authorized enterprise API response and evidence receipt.

## Daisy terminal configuration

The terminal service requires these server-side variables:

- `DAISY_RENDER_BASE_URL`: the HTTPS origin of the Daisy Render service.
- `DAISY_RENDER_ALLOWED_HOST`: the exact hostname pinned to that origin.
- `DAISY_PROXY_SHARED_SECRET`: a shared secret of at least 32 characters, also configured on the Daisy Render service as `DAISY_PROXY_SHARED_SECRET`.

The Daisy service also requires its existing `DATABASE_URL` for signed tenant-token verification. Keep all secret values in Render's environment settings; never commit them or expose them to the browser.
