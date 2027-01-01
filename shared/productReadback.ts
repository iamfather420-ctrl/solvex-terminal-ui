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
 * - A "not generated / blocked" notice is produced only when the reported
 *   product status, or a terminal job status, actually indicates it. An
 *   in-progress or unknown job with no product yet says nothing.
 * - Parsing never fetches product bytes and grants no access; opening the
 *   product still goes through the authenticated /products/:productId page
 *   and its tenant-checked gateway.
 */

import { availabilityLabel, isProductId, releaseAuthorizedFrom, releaseLabel } from "./productOpen";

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
};

const SHA256 = /^[a-f0-9]{64}$/i;
const PRODUCT_PATH = /^\/products\/([A-Za-z0-9][A-Za-z0-9_-]{2,127})$/;

const NOT_GENERATED_STATES = new Set(["NOT_GENERATED", "NOT_CREATED", "NONE"]);
const BLOCKED_STATES = new Set(["BLOCKED", "UNAVAILABLE", "FAILED", "WITHDRAWN"]);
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
      return "Unavailable";
    case "FAILED":
      return "Generation failed";
    case "WITHDRAWN":
      return "Withdrawn";
    default:
      return availabilityLabel(availability);
  }
}

function absentLabelFor(availability: string | null, jobStatus: string | null | undefined): string | null {
  const productState = availability?.trim().toUpperCase() ?? "";
  if (NOT_GENERATED_STATES.has(productState)) {
    return "Product not generated — no product is recorded for this job.";
  }
  if (BLOCKED_STATES.has(productState)) {
    return `Product ${productState.toLowerCase()} — no product can be opened for this job.`;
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
  const productPath = validatedProductPath(productUrl, productId);

  const availability = firstString(sources, [
    "productStatus",
    "product_status",
    "productAvailability",
    "product_availability",
    "availability",
  ]) ?? (() => {
    // `status` is only a product status inside the nested product object;
    // a top-level status belongs to the job/record, never to the product.
    for (const root of roots) {
      const nested = cleanString(record(root.product).status);
      if (nested) return nested;
    }
    return null;
  })();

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
    absentLabel: productId ? null : absentLabelFor(availability, options.jobStatus),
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
