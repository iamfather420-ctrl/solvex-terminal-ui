# Stage 22 authenticated product-open (terminal)

Route: `GET /products/:productId` (uarefake.space) — full-screen generated
product with availability/release labels, artifact + evidence SHA-256,
download link, and original-problem link.

Same-origin gateway (`server/productGateway.ts`, Render server only; no
Vercel route — Render is production):

- `GET /api/products/:productId` → normalized manifest
- `GET /api/products/:productId/open` → product HTML (sandboxed, frameable
  only by this origin)
- `GET /api/products/:productId/download` → artifact attachment

Upstream Full-Build contract on the pinned Kinetic host
`solvex-kinetic-120-clone.onrender.com` (same three paths). The manifest
MUST include `productId`, `tenantId`, `title`, `productType`,
`availability`, `releaseAuthorization`, `artifactSha256`,
`evidenceSha256`, and `problemId`/`solutionJobId` (aliases accepted, see
`shared/productOpen.ts`). Full-Build must tenant-check all three routes;
the terminal gateway additionally verifies the tenant session and refuses
unauthenticated requests, tenant mismatches, and tenant-less manifests
before fetching product bytes.

A `GENERATED_VERIFIED_LOCAL` product with `releaseAuthorization: false`
is labelled not published / not release-authorized. Opening it here does
not publish, deploy, or sign anything.
