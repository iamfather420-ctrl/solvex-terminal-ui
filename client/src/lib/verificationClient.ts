import { isVerificationJobId } from "./verificationRouting";
import { parseProductReadback, type ProductReadback } from "@shared/productReadback";

export type { ProductReadback };

export const VERIFICATION_CANDIDATES_PATH = "/api/enterprise/marketplace/verification-candidates";

const SHA256 = /^[a-f0-9]{64}$/i;
const INTERNAL_NAME = /full[-\s]?build|solvex-kinetic-120-clone\.onrender\.com|kinetic-120/gi;

export type VerificationFetch = typeof fetch;

export type ProductCheck = {
  name: string;
  mandatory: boolean;
  passed: boolean;
  detail: string;
};

export type VerificationExecution = {
  executed: boolean;
  runtime: string | null;
  durationMs: number | null;
  result: unknown;
  error: string | null;
};

export type VerificationVerdict = {
  verdict: string;
  evidenceSha256: string | null;
  reason: string | null;
};

export type VerificationPrice = {
  priceCents: number;
  currency: string;
  policyVersion: string | null;
  policyStatus: string | null;
  factors: Array<{ name: string; amountCents: number | null; explanation: string | null }>;
  rationaleSha256: string | null;
};

export type TerminalVerificationRecord = {
  jobId: string;
  productId: string | null;
  /** Stage 22 product readback: link/availability/release/SHA, or honest absence. */
  product: ProductReadback;
  state: string;
  artifactSha256: string | null;
  sourceSha256: string | null;
  version: number | null;
  sizeBytes: number | null;
  provenance: { createdAt: string | null; sourceDigest: string | null } | null;
  execution: VerificationExecution | null;
  checks: ProductCheck[];
  verdict: VerificationVerdict | null;
  price: VerificationPrice | null;
  publicationBlockedReasons: string[];
  productPageUrl: string | null;
  verificationPageUrl: string | null;
  executionAuthorized: false;
};

export type VerificationEvidence = {
  artifactSha256: string | null;
  evidenceSha256: string | null;
  checks: ProductCheck[];
  sbom: { format: string | null; components: Array<{ name: string; sha256: string; sizeBytes: number | null }> } | null;
  execution: VerificationExecution | null;
  verdict: string | null;
};

export type VerificationFailureKind =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "invalid_id"
  | "unavailable"
  | "failed"
  | "untrusted";

export type VerificationFailure = {
  ok: false;
  kind: VerificationFailureKind;
  status: number;
  message: string;
};

export type VerificationSuccess<T> = { ok: true; data: T };

export type VerificationResult<T> = VerificationSuccess<T> | VerificationFailure;

export type EvidenceInspection =
  | { status: "matched"; evidence: VerificationEvidence }
  | { status: "pending"; message: string }
  | { status: "failed"; message: string; evidence: VerificationEvidence | null }
  | { status: "mismatched"; message: string; evidence: VerificationEvidence | null };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function customerSafeText(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(INTERNAL_NAME, "SOLVEX service").trim();
}

export function customerSafeMessage(payload: unknown, fallback: string): string {
  const record = asRecord(payload);
  const message = asString(record?.message) ?? asString(record?.state) ?? fallback;
  return customerSafeText(message) || fallback;
}

function parseChecks(value: unknown): ProductCheck[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    const record = asRecord(item);
    const name = asString(record?.name);
    if (!record || !name) return [];
    return [{
      name,
      mandatory: record.mandatory === true,
      passed: record.passed === true,
      detail: customerSafeText(asString(record.detail) ?? ""),
    }];
  });
}

function parseExecution(value: unknown): VerificationExecution | null {
  const record = asRecord(value);
  if (!record) return null;
  return {
    executed: record.executed === true,
    runtime: asString(record.runtime),
    durationMs: asNumber(record.durationMs),
    result: record.result ?? null,
    error: asString(record.error) ? customerSafeText(asString(record.error)) : null,
  };
}

function parseVerdict(value: unknown): VerificationVerdict | null {
  if (typeof value === "string" && value.trim()) {
    return { verdict: value, evidenceSha256: null, reason: null };
  }
  const record = asRecord(value);
  const verdict = asString(record?.verdict);
  if (!record || !verdict) return null;
  return {
    verdict,
    evidenceSha256: asString(record.evidenceSha256),
    reason: asString(record.reason) ? customerSafeText(asString(record.reason)) : null,
  };
}

function parsePrice(value: unknown): VerificationPrice | null {
  const record = asRecord(value);
  const priceCents = asNumber(record?.priceCents);
  const currency = asString(record?.currency);
  if (!record || priceCents === null || !Number.isInteger(priceCents) || priceCents < 0 || !currency) return null;
  const factors = Array.isArray(record.factors)
    ? record.factors.flatMap(item => {
      const factor = asRecord(item);
      const name = asString(factor?.name);
      if (!factor || !name) return [];
      return [{
        name,
        amountCents: asNumber(factor.amountCents),
        explanation: asString(factor.explanation) ? customerSafeText(asString(factor.explanation)) : null,
      }];
    })
    : [];
  return {
    priceCents,
    currency,
    policyVersion: asString(record.policyVersion),
    policyStatus: asString(record.policyStatus),
    factors,
    rationaleSha256: asString(record.rationaleSha256),
  };
}

export function parseTerminalVerification(value: unknown): TerminalVerificationRecord | null {
  const record = asRecord(value);
  const jobId = asString(record?.jobId);
  const state = asString(record?.state);
  if (!record || !jobId || !state) return null;
  if (record.executionAuthorized === true) return null;
  const product = parseProductReadback(record, { jobStatus: state });
  return {
    jobId,
    productId: product.productId,
    product,
    state,
    artifactSha256: asString(record.artifactSha256),
    sourceSha256: asString(record.sourceSha256),
    version: asNumber(record.version),
    sizeBytes: asNumber(record.sizeBytes),
    provenance: asRecord(record.provenance)
      ? {
        createdAt: asString(asRecord(record.provenance)?.createdAt),
        sourceDigest: asString(asRecord(record.provenance)?.sourceDigest),
      }
      : null,
    execution: parseExecution(record.execution),
    checks: parseChecks(record.checks),
    verdict: parseVerdict(record.verdict),
    price: parsePrice(record.price),
    publicationBlockedReasons: Array.isArray(record.publicationBlockedReasons)
      ? record.publicationBlockedReasons.filter((item): item is string => typeof item === "string")
      : [],
    productPageUrl: asString(record.productPageUrl),
    verificationPageUrl: asString(record.verificationPageUrl),
    executionAuthorized: false,
  };
}

export function parseVerificationEvidence(value: unknown): VerificationEvidence | null {
  const record = asRecord(value);
  if (!record) return null;
  const sbomRecord = asRecord(record.sbom);
  return {
    artifactSha256: asString(record.artifactSha256),
    evidenceSha256: asString(record.evidenceSha256),
    checks: parseChecks(record.checks),
    sbom: sbomRecord
      ? {
        format: asString(sbomRecord.format),
        components: Array.isArray(sbomRecord.components)
          ? sbomRecord.components.flatMap(item => {
            const component = asRecord(item);
            const name = asString(component?.name);
            const sha256 = asString(component?.sha256);
            if (!component || !name || !sha256) return [];
            return [{ name, sha256, sizeBytes: asNumber(component.sizeBytes) }];
          })
          : [],
      }
      : null,
    execution: parseExecution(record.execution),
    verdict: typeof record.verdict === "string" ? record.verdict : asString(asRecord(record.verdict)?.verdict),
  };
}

export function priceDisplay(record: TerminalVerificationRecord): {
  amount: string | null;
  awaitingPolicyApproval: boolean;
  label: string;
} {
  const awaitingPolicyApproval = record.price?.policyStatus === "PENDING_OWNER_APPROVAL"
    || record.state === "PRICE_COMPUTED_AWAITING_POLICY_APPROVAL"
    || record.publicationBlockedReasons.includes("PRICING_POLICY_PENDING_OWNER_APPROVAL");
  if (!record.price) {
    const pricedStates = new Set([
      "PRICE_COMPUTED_AWAITING_POLICY_APPROVAL",
      "AWAITING_LICENSE_POLICY",
      "ELIGIBLE",
      "PUBLISHED",
    ]);
    if (awaitingPolicyApproval || pricedStates.has(record.state) || record.verdict?.verdict === "VERIFIED") {
      return {
        amount: null,
        awaitingPolicyApproval: true,
        label: "awaiting pricing-policy approval",
      };
    }
    return {
      amount: null,
      awaitingPolicyApproval: false,
      label: "Price not computed",
    };
  }
  const amount = `${(record.price.priceCents / 100).toFixed(2)} ${record.price.currency}`;
  return {
    amount,
    awaitingPolicyApproval,
    label: awaitingPolicyApproval ? `${amount} · awaiting pricing-policy approval` : amount,
  };
}

export function inspectEvidenceBinding(
  verification: TerminalVerificationRecord,
  evidence: VerificationEvidence | null,
): EvidenceInspection {
  if (!evidence) {
    return { status: "pending", message: "Evidence for this artifact has not been returned." };
  }
  if (!verification.artifactSha256 || !SHA256.test(verification.artifactSha256)) {
    return { status: "failed", message: "The verification record does not include a usable artifact checksum.", evidence };
  }
  if (!evidence.artifactSha256 || evidence.artifactSha256.toLowerCase() !== verification.artifactSha256.toLowerCase()) {
    return {
      status: "mismatched",
      message: "The evidence checksum does not match the exact artifact on this verification record.",
      evidence,
    };
  }
  if (
    verification.verdict?.evidenceSha256
    && evidence.evidenceSha256
    && verification.verdict.evidenceSha256.toLowerCase() !== evidence.evidenceSha256.toLowerCase()
  ) {
    return {
      status: "mismatched",
      message: "The evidence digest does not match the independent verdict for this artifact.",
      evidence,
    };
  }
  if (evidence.execution && evidence.execution.executed === false) {
    return {
      status: "failed",
      message: evidence.execution.error || "Isolated execution recorded a failure for this artifact.",
      evidence,
    };
  }
  if (evidence.checks.some(check => check.mandatory && !check.passed) || evidence.verdict === "REJECTED") {
    return {
      status: "failed",
      message: "The evidence bundle records a failed check or a rejected verdict for this artifact.",
      evidence,
    };
  }
  if (!evidence.evidenceSha256 && !evidence.checks.length && !evidence.verdict) {
    return { status: "pending", message: "Evidence for this artifact is still pending." };
  }
  return { status: "matched", evidence };
}

function failureFromStatus(status: number, payload: unknown): VerificationFailure {
  if (status === 401) {
    return { ok: false, kind: "unauthorized", status, message: customerSafeMessage(payload, "Sign in to continue.") };
  }
  if (status === 403) {
    return { ok: false, kind: "forbidden", status, message: customerSafeMessage(payload, "This tenant session cannot open that verification record.") };
  }
  if (status === 404) {
    return { ok: false, kind: "not_found", status, message: customerSafeMessage(payload, "The requested product or verification record was not found.") };
  }
  if (status === 400) {
    return { ok: false, kind: "invalid_id", status, message: customerSafeMessage(payload, "The requested identifier is invalid.") };
  }
  if (status === 502 || status === 503 || status === 504) {
    return { ok: false, kind: "unavailable", status, message: customerSafeMessage(payload, "Verification is temporarily unavailable.") };
  }
  return { ok: false, kind: "failed", status, message: customerSafeMessage(payload, "The verification request could not be completed.") };
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return {};
  try { return JSON.parse(text) as unknown; }
  catch { return { message: `SOLVEX returned an invalid response (HTTP ${response.status}).` }; }
}

async function verificationFetch(
  path: string,
  init: RequestInit,
  fetchImpl: VerificationFetch,
): Promise<{ response: Response; payload: unknown } | VerificationFailure> {
  try {
    const response = await fetchImpl(path, {
      credentials: "include",
      cache: "no-store",
      ...init,
      headers: { Accept: "application/json", ...(init.headers ?? {}) },
    });
    return { response, payload: await readJson(response) };
  } catch {
    return { ok: false, kind: "unavailable", status: 0, message: "Verification is temporarily unavailable." };
  }
}

export async function listVerificationCandidates(
  fetchImpl: VerificationFetch = fetch,
): Promise<VerificationResult<TerminalVerificationRecord[]>> {
  const result = await verificationFetch(VERIFICATION_CANDIDATES_PATH, { method: "GET" }, fetchImpl);
  if ("ok" in result) return result;
  if (!result.response.ok) return failureFromStatus(result.response.status, result.payload);
  const body = asRecord(result.payload);
  if (!body || !Array.isArray(body.candidates)) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "The verification list response was incomplete." };
  }
  if (body.executionAuthorized === true) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "The verification list claimed execution authority and was rejected." };
  }
  const candidates = body.candidates.flatMap(item => {
    const parsed = parseTerminalVerification(item);
    return parsed ? [parsed] : [];
  });
  if (candidates.length !== body.candidates.length) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "One or more verification records could not be trusted." };
  }
  return { ok: true, data: candidates };
}

export async function readVerificationRecord(
  jobId: string,
  fetchImpl: VerificationFetch = fetch,
): Promise<VerificationResult<TerminalVerificationRecord>> {
  if (!isVerificationJobId(jobId)) {
    return { ok: false, kind: "invalid_id", status: 400, message: "The requested identifier is invalid." };
  }
  const result = await verificationFetch(
    `/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}/verification`,
    { method: "GET" },
    fetchImpl,
  );
  if ("ok" in result) return result;
  if (!result.response.ok) return failureFromStatus(result.response.status, result.payload);
  const body = asRecord(result.payload);
  const parsed = parseTerminalVerification(body?.verification);
  if (!parsed || parsed.jobId !== jobId) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "The verification record did not match the requested job." };
  }
  if (body?.executionAuthorized === true) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "The verification record claimed execution authority and was rejected." };
  }
  return { ok: true, data: parsed };
}

export async function readVerificationEvidence(
  jobId: string,
  fetchImpl: VerificationFetch = fetch,
): Promise<VerificationResult<VerificationEvidence>> {
  if (!isVerificationJobId(jobId)) {
    return { ok: false, kind: "invalid_id", status: 400, message: "The requested identifier is invalid." };
  }
  const result = await verificationFetch(
    `/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}/verification/evidence`,
    { method: "GET" },
    fetchImpl,
  );
  if ("ok" in result) return result;
  if (!result.response.ok) return failureFromStatus(result.response.status, result.payload);
  const body = asRecord(result.payload);
  const parsed = parseVerificationEvidence(body?.evidence);
  if (!parsed) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "The evidence bundle was incomplete." };
  }
  if (body?.executionAuthorized === true) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "The evidence response claimed execution authority and was rejected." };
  }
  return { ok: true, data: parsed };
}

export async function requestReverification(
  jobId: string,
  confirmed: boolean,
  fetchImpl: VerificationFetch = fetch,
): Promise<VerificationResult<TerminalVerificationRecord>> {
  if (!confirmed) {
    return { ok: false, kind: "failed", status: 0, message: "Re-verification requires explicit confirmation." };
  }
  if (!isVerificationJobId(jobId)) {
    return { ok: false, kind: "invalid_id", status: 400, message: "The requested identifier is invalid." };
  }
  const result = await verificationFetch(
    `/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}/verification/reverify`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
    fetchImpl,
  );
  if ("ok" in result) return result;
  if (!result.response.ok) return failureFromStatus(result.response.status, result.payload);
  const body = asRecord(result.payload);
  const parsed = parseTerminalVerification(body?.verification);
  if (!parsed || parsed.jobId !== jobId) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "Re-verification did not return a matching record." };
  }
  if (body?.executionAuthorized === true || parsed.executionAuthorized !== false) {
    return { ok: false, kind: "untrusted", status: result.response.status, message: "Re-verification claimed execution authority and was rejected." };
  }
  return { ok: true, data: parsed };
}

export function stateLabel(state: string): string {
  const labels: Record<string, string> = {
    GENERATED: "Generated",
    INDEPENDENTLY_VERIFIED: "Independently verified",
    TERMINAL_VERIFIABLE: "Ready for terminal verification",
    PRICE_COMPUTED_AWAITING_POLICY_APPROVAL: "Price computed · awaiting pricing-policy approval",
    AWAITING_LICENSE_POLICY: "Awaiting license policy",
    ELIGIBLE: "Eligible for publication review",
    PUBLISHED: "Published",
    WITHDRAWN: "Withdrawn",
    FAILED: "Failed",
  };
  return labels[state] ?? state;
}
