/** Customer-facing SOLVEX core contract. Daisy and node-mesh systems are not represented here. */

export const SOLVEX_REVIEWER_ROLES = ["OWNER", "ADMIN"] as const;

export const PROBLEM_REVIEW_DECISIONS = ["ACCEPT_FOR_ANALYSIS", "RETURN_FOR_REVISION", "CLOSE"] as const;
export const SOLUTION_REVIEW_DECISIONS = ["ACCEPT_FOR_CUSTOMER_REVIEW", "REJECT"] as const;

export type ProblemReviewDecision = (typeof PROBLEM_REVIEW_DECISIONS)[number];
export type SolutionReviewDecision = (typeof SOLUTION_REVIEW_DECISIONS)[number];

const CAPABILITY_KEYS = [
  "problem_intake",
  "solution_job_queue",
  "worker_dispatch",
  "solution_generation",
  "marketplace_orders",
  "publication",
] as const;

export type SolvexCapabilityKey = (typeof CAPABILITY_KEYS)[number];

export type SolvexCapability = {
  key: SolvexCapabilityKey;
  reported: string;
  authorized: false;
};

export function isSolvexReviewer(role: string | undefined): boolean {
  return SOLVEX_REVIEWER_ROLES.includes(String(role ?? "").toUpperCase() as (typeof SOLVEX_REVIEWER_ROLES)[number]);
}

/** Engine strings are displayed as reported. Absence is NOT_REPORTED, never success. */
export function readSolvexCapabilities(input: unknown): SolvexCapability[] {
  const record = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const capabilities = record.capabilities && typeof record.capabilities === "object" && !Array.isArray(record.capabilities)
    ? record.capabilities as Record<string, unknown>
    : {};
  return CAPABILITY_KEYS.map(key => ({
    key,
    reported: typeof capabilities[key] === "string" && capabilities[key].trim() ? String(capabilities[key]) : "NOT_REPORTED",
    authorized: false,
  }));
}

/** Bind each job read to both its tenant problem and exact job identifier. */
export function problemScopedJobPath(problemId: string, jobId: string): string {
  return `/api/enterprise/problems/${encodeURIComponent(problemId)}/solution-jobs/${encodeURIComponent(jobId)}`;
}

/** A missing or false authorization flag stays closed. Only an explicit true is recorded. */
export function authorizationLabel(value: unknown, closed: string): string {
  if (value === false || value === "NOT_GRANTED" || value === "NOT_AUTHORIZED") return closed;
  if (value === true) return "ENGINE_REPORTED_TRUE";
  if (typeof value === "string" && value.trim()) return value;
  return "NOT_CONFIRMED";
}

export function evidenceReleaseLabel(state: unknown): "CUSTOMER_EVIDENCE_RELEASED" | "CUSTOMER_EVIDENCE_NOT_RELEASED" | "NOT_CONFIRMED" {
  if (state === "CUSTOMER_EVIDENCE_RELEASED") return "CUSTOMER_EVIDENCE_RELEASED";
  if (state === "CUSTOMER_EVIDENCE_NOT_RELEASED") return "CUSTOMER_EVIDENCE_NOT_RELEASED";
  return "NOT_CONFIRMED";
}

export function assertReviewDecision<T extends string>(value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error("Review decision is not one of the engine's accepted values.");
  }
  return value as T;
}
