/**
 * Stage 22 product readback contract (terminal client side).
 *
 * Full-Build job/verification readback exposes, when a product exists:
 *   productId, productUrl, product status/availability, artifactSha256
 * and absent/null values otherwise. This module parses those fields
 * defensively from unknown payloads (top level, or nested under `product`)
 * for the verification page and the workspace job/evidence panels.
 *
 * Safety rules:
 * - A product link is only ever the same-origin path `/products/:productId`
 *   for a validated productId. A supplied productUrl is honoured only when
 *   it is exactly that path; absolute URLs, protocol-relative URLs,
 *   backslashes, queries, and paths naming a different product are dropped
 *   in favour of the constructed canonical path (no open redirect).
 * - Availability/release/SHA are shown only when actually reported and
 *   well-formed; absence is never dressed up as success.
 * - Openable is fail-closed: only an explicitly PASSED status together
 *   with an explicitly available availability (GENERATED_VERIFIED_LOCAL /
 *   HOSTED / RELEASED — the values Full-Build emits) links. A productId
 *   whose status/availability is absent, UNKNOWN, NOT_AVAILABLE, or
 *   unrecognized gets an honest not-confirmed/blocked notice, no link.
 * - A "not generated / blocked" notice is produced only when the reported
 *   product status, or a terminal job status, actually indicates it. An
 *   in-progress or unknown job with no product yet says nothing.
 * - Parsing never fetches product bytes and grants no access; opening the
 *   product still goes through the authenticated /products/:productId page
 *   and its tenant-checked gateway.
 */

import {
  availabilityLabel,
  isProductId,
  isProductOpenable,
  releaseAuthorizedFrom,
  releaseLabel,
} from "./productOpen";

export type ProductReadback = {
  productId: string | null;
  /** Validated same-origin `/products/:productId`, or null when no product. */
  productPath: string | null;
  /** Raw reported product status/availability, when present. */
  availability: string | null;
  availabilityLabel: string | null;
  /** null when release authorization was not reported at all. */
  releaseAuthorized: boolean | null;
  releaseLabel: string | null;
  artifactSha256: string | null;
  /** Honest absent-state notice, only when status indicates it. */
  absentLabel: string | null;
  /**
   * True only when a productId exists AND the reported status is
   * explicitly PASSED AND the reported availability is explicitly
   * GENERATED_VERIFIED_LOCAL/HOSTED/RELEASED. Absent/UNKNOWN/
   * NOT_AVAILABLE/BLOCKED/FAILED/unrecognized in either field is not
   * openable. A BLOCKED Stage 22 row still carries productId+productUrl
   * upstream; presence of an id never makes it openable.
   */
  openable: boolean;
};

const SHA256 = /^[a-f0-9]{64}$/i;
const PRODUCT_PATH = /^\/products\/([A-Za-z0-9][A-Za-z0-9_-]{2,127})$/;

const NOT_GENERATED_STATES = new Set(["NOT_GENERATED", "NOT_CREATED", "NONE"]);
const BLOCKED_STATES = new Set(["BLOCKED", "UNAVAILABLE", "NOT_AVAILABLE", "FAILED", "WITHDRAWN"]);
const TERMINAL_JOB_STATES = new Set([
  "FAILED",
  "BLOCKED",
  "WITHDRAWN",
  "CANCELLED",
  "CANCELED",
  "REJECTED",
  "HUMAN_REVIEW_REJECTED",
]);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cleanString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) return null;
  // Reject control characters; the value is rendered as text, never markup.
  if (Array.from(trimmed).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
  return trimmed;
}

function firstString(sources: Record<string, unknown>[], keys: string[]): string | null {
  for (const source of sources) {
    for (const key of keys) {
      const value = cleanString(source[key]);
      if (value) return value;
    }
  }
  return null;
}

function firstPresent(sources: Record<string, unknown>[], keys: string[]): unknown {
  for (const source of sources) {
    for (const key of keys) {
      if (source[key] !== undefined && source[key] !== null) return source[key];
    }
  }
  return undefined;
}

/**
 * The only link this module will ever produce for a product. A supplied
 * productUrl is used only when it is exactly the canonical same-origin
 * path for this productId; anything else falls back to that path.
 */
export function validatedProductPath(productUrl: unknown, productId: string | null): string | null {
  if (!productId || !isProductId(productId)) return null;
  const canonical = `/products/${encodeURIComponent(productId)}`;
  if (typeof productUrl === "string" && productUrl === canonical) return productUrl;
  return canonical;
}

function productIdFromUrl(productUrl: unknown): string | null {
  if (typeof productUrl !== "string") return null;
  const match = PRODUCT_PATH.exec(productUrl);
  return match && isProductId(match[1]) ? match[1] : null;
}

function labelForAvailability(availability: string): string {
  switch (availability.trim().toUpperCase()) {
    case "NOT_GENERATED":
    case "NOT_CREATED":
      return "Not generated";
    case "UNAVAILABLE":
    case "NOT_AVAILABLE":
      return "Not available";
    case "UNKNOWN":
      return "Availability not confirmed";
    case "FAILED":
      return "Generation failed";
    case "WITHDRAWN":
      return "Withdrawn";
    default:
      return availabilityLabel(availability);
  }
}

function absentLabelFor(
  states: Array<string | null>,
  jobStatus: string | null | undefined,
  hasProductRecord = false,
): string | null {
  const normalized = states.map(state => state?.trim().toUpperCase() ?? "");
  const notGenerated = normalized.find(state => NOT_GENERATED_STATES.has(state));
  if (notGenerated) {
    return hasProductRecord
      ? "Product not generated — a product record exists for this job, but there is no product to open."
      : "Product not generated — no product is recorded for this job.";
  }
  const blocked = normalized.find(state => BLOCKED_STATES.has(state));
  if (blocked) {
    return blocked === "NOT_AVAILABLE"
      ? "Product not available — no product can be opened for this job."
      : `Product ${blocked.toLowerCase()} — no product can be opened for this job.`;
  }
  if (hasProductRecord) {
    // A product record exists but its status/availability was absent,
    // UNKNOWN, or unrecognized: fail closed without claiming it blocked.
    return "Product not confirmed openable — its generated status/availability was not confirmed, so no product can be opened for this job.";
  }
  const jobState = typeof jobStatus === "string" ? jobStatus.trim().toUpperCase() : "";
  if (TERMINAL_JOB_STATES.has(jobState)) {
    return "Product not generated — this job ended without a generated product.";
  }
  return null;
}

/**
 * Parse product readback fields from one payload object, or several in
 * priority order (e.g. job object first, then its enclosing response).
 * Each source's nested `product` object is consulted after the source
 * itself. Unknown/missing/wrong-typed fields are treated as absent.
 */
export function parseProductReadback(
  input: unknown,
  options: { jobStatus?: string | null } = {},
): ProductReadback {
  const roots = (Array.isArray(input) ? input : [input]).map(record);
  const sources = roots.flatMap(root => [root, record(root.product)]);

  const productUrl = firstString(sources, ["productUrl", "product_url"]);
  const reportedId = firstString(sources, ["productId", "product_id"]);
  const productId = reportedId && isProductId(reportedId)
    ? reportedId
    : productIdFromUrl(productUrl);
  // Status and availability are checked independently and fail closed:
  // BOTH must explicitly report the generated/passed + available pair
  // Full-Build emits; a good value in one never rescues the other.
  const productStatus = firstString(sources, ["productStatus", "product_status"]) ?? (() => {
    // `status` is only a product status inside the nested product object;
    // a top-level status belongs to the job/record, never to the product.
    for (const root of roots) {
      const nested = cleanString(record(root.product).status);
      if (nested) return nested;
    }
    return null;
  })();
  const productAvailability = firstString(sources, [
    "productAvailability",
    "product_availability",
    "availability",
  ]);
  const availability = productAvailability ?? productStatus;
  // Deterministic blocked-record ids (prod-blocked-<digest>) are never
  // openable, even if a payload omits the status fields.
  const blockedRecordId = productId?.startsWith("prod-blocked-") ?? false;
  const openable =
    productId !== null &&
    !blockedRecordId &&
    isProductOpenable(productStatus, productAvailability);
  const productPath = openable ? validatedProductPath(productUrl, productId) : null;

  const releaseValue = firstPresent(sources, [
    "releaseAuthorization",
    "releaseAuthorized",
    "productReleaseAuthorization",
    "approvedForCommercialRelease",
  ]);
  const releaseAuthorized = releaseValue === undefined
    ? null
    : releaseAuthorizedFrom(releaseValue);

  const sha = firstString(sources, ["artifactSha256", "artifact_sha256"]);
  const artifactSha256 = sha && SHA256.test(sha) ? sha.toLowerCase() : null;

  return {
    productId,
    productPath,
    availability,
    availabilityLabel: availability ? labelForAvailability(availability) : null,
    releaseAuthorized,
    releaseLabel: releaseAuthorized === null ? null : releaseLabel(releaseAuthorized),
    artifactSha256,
    absentLabel: openable
      ? null
      : absentLabelFor(
          blockedRecordId && !productStatus && !productAvailability
            ? ["BLOCKED"]
            : [productStatus, productAvailability],
          options.jobStatus,
          productId !== null,
        ),
    openable,
  };
}

const READBACK_KEYS = [
  "productId",
  "product_id",
  "productUrl",
  "product_url",
  "productStatus",
  "product_status",
  "productAvailability",
  "product_availability",
  "availability",
  "artifactSha256",
  "artifact_sha256",
  "releaseAuthorization",
  "releaseAuthorized",
  "product",
] as const;

/**
 * Copy product readback fields from an enclosing response payload onto its
 * job object (only where the job does not already carry them), so panels
 * that retain just the job still see fields reported alongside it.
 */
export function withProductReadbackFields<T extends Record<string, unknown>>(
  job: T,
  payload: unknown,
): T {
  const source = record(payload);
  const merged: Record<string, unknown> = { ...job };
  for (const key of READBACK_KEYS) {
    if ((merged[key] === undefined || merged[key] === null) && source[key] !== undefined && source[key] !== null) {
      merged[key] = source[key];
    }
  }
  return merged as T;
}
