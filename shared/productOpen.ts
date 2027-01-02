/**
 * Stage 22 product-open contract (terminal client side).
 *
 * Full-Build (authoritative backend, Kinetic host) is expected to implement:
 *   GET /api/products/:productId          -> manifest JSON (see below)
 *   GET /api/products/:productId/open     -> generated product (HTML for web_app)
 *   GET /api/products/:productId/download -> artifact bytes (attachment)
 *   GET /api/enterprise/products/:productId/verify-artifact -> MATCH/MISMATCH/BLOCKED
 * All three are tenant-authenticated server-side in Full-Build. The terminal
 * gateway (server/productGateway.ts) re-checks the tenant session and the
 * manifest tenant before proxying any of them; this module only normalizes
 * and labels what the gateway returns. It never grants access by itself.
 *
 * Manifest fields accepted (flat, or nested under `product` / `manifest`):
 *   productId|id, tenantId|tenant_id, title|name, productType|type|kind,
 *   availability, releaseAuthorization (boolean | string |
 *   { authorized|releaseAuthorized|state }), artifactSha256|sha256|digest,
 *   evidenceSha256|evidenceDigest|evidence{sha256|digest},
 *   problemId|submissionId, problemTitle, solutionJobId|jobId,
 *   problemUrl (same-origin path only; anything else is dropped).
 * tenantId is REQUIRED by the terminal gateway: a manifest without it, or
 * with a tenant different from the verified session tenant, fails closed.
 */

export type ProductManifest = {
  productId: string;
  tenantId: string;
  title: string;
  productType: string;
  /** Raw reported product status (e.g. PASSED, BLOCKED); UNKNOWN if absent. */
  status: string;
  availability: string;
  /**
   * Fail-closed: true ONLY when status is explicitly PASSED and
   * availability is explicitly an available value (see
   * isProductOpenable). Absent/UNKNOWN/NOT_AVAILABLE/BLOCKED/FAILED or
   * any unrecognized value is NOT openable. A BLOCKED Stage 22 record
   * still carries a real productId/productUrl upstream — presence of an
   * id is NOT an openable product, so surfaces must not
   * link/open/download it.
   */
  openable: boolean;
  releaseAuthorized: boolean;
  releaseLabel: string;
  availabilityLabel: string;
  artifactSha256: string | null;
  evidenceSha256: string | null;
  problemId: string | null;
  problemTitle: string | null;
  solutionJobId: string | null;
  problemUrl: string;
  openUrl: string;
  downloadUrl: string;
  verifyUrl: string;
};

/** Product states that must never be presented or proxied as openable. */
export const NOT_OPENABLE_PRODUCT_STATES = new Set([
  "BLOCKED",
  "UNAVAILABLE",
  "NOT_AVAILABLE",
  "FAILED",
  "WITHDRAWN",
  "NOT_GENERATED",
  "NOT_CREATED",
  "NONE",
  "UNKNOWN",
]);

export function isProductNotOpenable(...states: Array<string | null | undefined>): boolean {
  return states.some(
    state => typeof state === "string" && NOT_OPENABLE_PRODUCT_STATES.has(state.trim().toUpperCase()),
  );
}

/**
 * The only status/availability pair that may be presented or proxied as
 * an openable product, matching what Full-Build actually emits
 * (stage22-persistence.ts / http.ts, migrations 0041+0043):
 *   status:       PASSED (BLOCKED/FAILED records are never openable)
 *   availability: GENERATED_VERIFIED_LOCAL for a PASSED product;
 *                 HOSTED / RELEASED are the other DB-allowed available
 *                 values. BLOCKED/FAILED records carry NOT_AVAILABLE.
 * Anything else — absent, UNKNOWN, NOT_AVAILABLE, or an unrecognized
 * string in either field — fails closed: not openable.
 */
export const OPENABLE_PRODUCT_STATUSES = new Set(["PASSED"]);
export const OPENABLE_PRODUCT_AVAILABILITIES = new Set([
  "GENERATED_VERIFIED_LOCAL",
  "HOSTED",
  "RELEASED",
]);

export function isProductOpenable(
  status: string | null | undefined,
  availability: string | null | undefined,
): boolean {
  return (
    typeof status === "string" &&
    OPENABLE_PRODUCT_STATUSES.has(status.trim().toUpperCase()) &&
    typeof availability === "string" &&
    OPENABLE_PRODUCT_AVAILABILITIES.has(availability.trim().toUpperCase())
  );
}

const PRODUCT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/;
const SHA256 = /^[a-f0-9]{64}$/i;

export function isProductId(value: unknown): value is string {
  return typeof value === "string" && PRODUCT_ID.test(value);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function digest(...values: unknown[]): string | null {
  const value = str(...values);
  return value && SHA256.test(value) ? value.toLowerCase() : null;
}

export function releaseAuthorizedFrom(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "string") {
    return ["AUTHORIZED", "RELEASE_AUTHORIZED", "APPROVED", "RELEASED", "PUBLISHED"].includes(
      value.trim().toUpperCase(),
    );
  }
  if (!value || typeof value !== "object") return false;
  const obj = record(value);
  if (obj.authorized === true || obj.releaseAuthorized === true || obj.approved === true) return true;
  const state = obj.state ?? obj.status;
  return typeof state === "string" ? releaseAuthorizedFrom(state) : false;
}

export function availabilityLabel(availability: string): string {
  switch (availability.trim().toUpperCase()) {
    case "GENERATED_VERIFIED_LOCAL":
      return "Generated and verified locally — not published";
    case "GENERATED":
    case "GENERATED_UNVERIFIED":
      return "Generated — verification not confirmed";
    case "PUBLISHED":
    case "RELEASED":
      return "Published";
    case "HOSTED":
      return "Hosted";
    case "BLOCKED":
      return "Blocked";
    case "UNAVAILABLE":
    case "NOT_AVAILABLE":
      return "Not available";
    case "UNKNOWN":
      return "Availability not confirmed";
    case "FAILED":
      return "Generation failed";
    case "WITHDRAWN":
      return "Withdrawn";
    case "NOT_GENERATED":
    case "NOT_CREATED":
      return "Not generated";
    default:
      return availability ? `Availability: ${availability}` : "Availability not confirmed";
  }
}

export function releaseLabel(authorized: boolean): string {
  return authorized ? "Release authorized" : "Not release-authorized — do not treat as published";
}

function sameOriginPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}

/** Returns null when the payload cannot be trusted as this product's manifest. */
export function normalizeProductManifest(payload: unknown, expectedProductId: string): ProductManifest | null {
  const root = record(payload);
  const body = { ...root, ...record(root.product), ...record(root.manifest) };
  const productId = str(body.productId, body.id);
  if (!productId || productId !== expectedProductId || !isProductId(productId)) return null;
  const tenantId = str(body.tenantId, body.tenant_id);
  if (!tenantId) return null;
  const status = str(body.status, body.productStatus, body.product_status) ?? "UNKNOWN";
  const availability =
    str(body.availability, body.productAvailability, body.product_availability, body.state) ?? "UNKNOWN";
  const releaseAuthorized = releaseAuthorizedFrom(
    body.releaseAuthorization ?? body.releaseAuthorized ?? body.approvedForCommercialRelease,
  );
  const evidence = record(body.evidence);
  const problemId = str(body.problemId, body.submissionId, body.problem_id);
  const solutionJobId = str(body.solutionJobId, body.jobId, body.solution_job_id);
  const problemUrl =
    sameOriginPath(body.problemUrl) ??
    (solutionJobId ? `/verification/${encodeURIComponent(solutionJobId)}` : "/workspace");
  return {
    productId,
    tenantId,
    title: str(body.title, body.name) ?? "Generated product",
    productType: str(body.productType, body.type, body.kind) ?? "unknown",
    status,
    availability,
    // Deterministic blocked-record ids are never openable, even if a
    // payload inconsistently claims PASSED/available alongside one.
    openable: !productId.startsWith("prod-blocked-") && isProductOpenable(status, availability),
    releaseAuthorized,
    releaseLabel: releaseLabel(releaseAuthorized),
    availabilityLabel: availabilityLabel(availability),
    artifactSha256: digest(body.artifactSha256, body.sha256, body.digest),
    evidenceSha256: digest(body.evidenceSha256, body.evidenceDigest, evidence.sha256, evidence.digest),
    problemId,
    problemTitle: str(body.problemTitle, body.originalProblemTitle),
    solutionJobId,
    problemUrl,
    openUrl: `/api/products/${encodeURIComponent(productId)}/open`,
    downloadUrl: `/api/products/${encodeURIComponent(productId)}/download`,
    verifyUrl: `/api/products/${encodeURIComponent(productId)}/verify-artifact`,
  };
}

export type ArtifactVerification = {
  productId: string;
  /** Exactly as reported upstream; never upgraded (BLOCKED stays BLOCKED). */
  verification: "MATCH" | "MISMATCH" | "BLOCKED";
  verificationLabel: string;
  reason: string | null;
  expectedBundleSha256: string | null;
  actualBundleSha256: string | null;
  expectedArtifactSha256: string | null;
  actualArtifactSha256: string | null;
};

export function artifactVerificationLabel(verification: string): string {
  switch (verification.trim().toUpperCase()) {
    case "MATCH":
      return "Artifact verification: MATCH — stored bytes match the recorded digest";
    case "MISMATCH":
      return "Artifact verification: MISMATCH — stored bytes do not match the recorded digest";
    case "BLOCKED":
      return "Artifact verification: BLOCKED — artifact could not be verified";
    default:
      return "Artifact verification: not confirmed";
  }
}

/**
 * Normalize a Full-Build verify-artifact payload. Returns null unless the
 * payload reports an exact MATCH/MISMATCH/BLOCKED for this product; an
 * absent or unrecognized result is never dressed up as a match.
 */
export function normalizeArtifactVerification(
  payload: unknown,
  expectedProductId: string,
): ArtifactVerification | null {
  const root = record(payload);
  const body = { ...root, ...record(root.product), ...record(root.verificationResult) };
  const reportedId = str(body.productId, body.id);
  if (reportedId && reportedId !== expectedProductId) return null;
  const raw = str(body.verification, body.status);
  const verification = raw?.trim().toUpperCase();
  if (verification !== "MATCH" && verification !== "MISMATCH" && verification !== "BLOCKED") {
    return null;
  }
  const reasonRaw = str(body.reason);
  const reason =
    reasonRaw && reasonRaw.length <= 300 && !/[\u0000-\u001f\u007f]/.test(reasonRaw)
      ? reasonRaw
      : null;
  return {
    productId: expectedProductId,
    verification,
    verificationLabel: artifactVerificationLabel(verification),
    reason,
    expectedBundleSha256: digest(body.expectedBundleSha256),
    actualBundleSha256: digest(body.actualBundleSha256),
    expectedArtifactSha256: digest(body.expectedArtifactSha256, body.artifactSha256),
    actualArtifactSha256: digest(body.actualArtifactSha256),
  };
}
