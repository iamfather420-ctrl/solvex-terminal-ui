import { describe, expect, it, vi } from "vitest";
import {
  inspectEvidenceBinding,
  listVerificationCandidates,
  parseTerminalVerification,
  priceDisplay,
  readVerificationEvidence,
  readVerificationRecord,
  requestReverification,
  type TerminalVerificationRecord,
} from "./verificationClient";
import {
  shouldOpenVerificationWorkspace,
  verificationJobFromSearch,
  verificationRecordPath,
} from "./verificationRouting";

const JOB = "b9a8c7d6-e5f4-4a3b-8c2d-1e0f9a8b7c6d";
const ARTIFACT = "a".repeat(64);
const SOURCE = "b".repeat(64);
const EVIDENCE = "c".repeat(64);

function verificationPayload(overrides: Record<string, unknown> = {}) {
  return {
    jobId: JOB,
    productId: "11111111-1111-4111-8111-111111111111",
    state: "PRICE_COMPUTED_AWAITING_POLICY_APPROVAL",
    artifactSha256: ARTIFACT,
    sourceSha256: SOURCE,
    version: 1,
    sizeBytes: 128,
    provenance: { createdAt: "2026-12-30T18:00:00.000Z", sourceDigest: SOURCE },
    execution: { executed: true, runtime: "QUICKJS", durationMs: 12, result: { ok: true }, error: null },
    checks: [{ name: "sha256_integrity", mandatory: true, passed: true, detail: "Artifact bytes match the recorded SHA-256." }],
    verdict: { verdict: "VERIFIED", evidenceSha256: EVIDENCE, reason: null },
    price: {
      priceCents: 4900,
      currency: "USD",
      policyVersion: "proposed-2026-12-30",
      policyStatus: "PENDING_OWNER_APPROVAL",
      factors: [{ name: "category_base", amountCents: 2500, explanation: "Category base." }],
      rationaleSha256: "d".repeat(64),
    },
    publicationBlockedReasons: ["PRICING_POLICY_PENDING_OWNER_APPROVAL", "LICENSE_POLICY_REQUIRED"],
    productPageUrl: "https://uarefake.com/marketplace/products/product-11111111",
    verificationPageUrl: `https://uarefake.space/workspace?job=${JOB}`,
    executionAuthorized: false,
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("terminal verification client", () => {
  it("displays a successful tenant verification record with price awaiting policy approval", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith("/verification-candidates")) {
        return jsonResponse(200, { candidates: [verificationPayload()], executionAuthorized: false });
      }
      if (path.endsWith("/verification")) {
        return jsonResponse(200, { verification: verificationPayload(), executionAuthorized: false });
      }
      throw new Error(`unexpected ${path}`);
    });

    const list = await listVerificationCandidates(fetchImpl as typeof fetch);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.data).toHaveLength(1);
    expect(list.data[0]?.jobId).toBe(JOB);
    expect(list.data[0]?.artifactSha256).toBe(ARTIFACT);
    expect(list.data[0]?.verdict?.verdict).toBe("VERIFIED");
    expect(priceDisplay(list.data[0]!).label).toContain("49.00 USD");
    expect(priceDisplay(list.data[0]!).label).toContain("awaiting pricing-policy approval");
    expect(list.data[0]?.executionAuthorized).toBe(false);

    const detail = await readVerificationRecord(JOB, fetchImpl as typeof fetch);
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.data.provenance?.sourceDigest).toBe(SOURCE);
    expect(detail.data.checks[0]?.passed).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith("/api/enterprise/marketplace/verification-candidates", expect.objectContaining({
      credentials: "include",
      cache: "no-store",
    }));
  });

  it("requests re-verification only after explicit confirmation and keeps execution unauthorized", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {
      verification: verificationPayload({ state: "TERMINAL_VERIFIABLE" }),
      executionAuthorized: false,
    }));

    await expect(requestReverification(JOB, false, fetchImpl as typeof fetch)).resolves.toMatchObject({
      ok: false,
      message: "Re-verification requires explicit confirmation.",
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    const result = await requestReverification(JOB, true, fetchImpl as typeof fetch);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.executionAuthorized).toBe(false);
    expect(fetchImpl).toHaveBeenCalledWith(
      `/api/enterprise/solution-jobs/${JOB}/verification/reverify`,
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
  });

  it("reports unauthorized and cross-tenant failures without inventing a record", async () => {
    const unauthorized = await listVerificationCandidates(vi.fn(async () => jsonResponse(401, {
      state: "AUTHORIZATION_REQUIRED",
      message: "Sign in to continue.",
    })) as typeof fetch);
    expect(unauthorized).toMatchObject({ ok: false, kind: "unauthorized", message: "Sign in to continue." });

    const hidden = await readVerificationRecord(JOB, vi.fn(async () => jsonResponse(404, {
      state: "NOT_FOUND",
      message: "The requested product or verification record was not found.",
    })) as typeof fetch);
    expect(hidden).toMatchObject({
      ok: false,
      kind: "not_found",
      message: "The requested product or verification record was not found.",
    });

    const forbidden = await readVerificationEvidence(JOB, vi.fn(async () => jsonResponse(403, {
      state: "FORBIDDEN",
      message: "This tenant session cannot open that verification record.",
    })) as typeof fetch);
    expect(forbidden).toMatchObject({ ok: false, kind: "forbidden" });
  });

  it("rejects mismatched or failed evidence for the exact artifact", async () => {
    const record = parseTerminalVerification(verificationPayload()) as TerminalVerificationRecord;
    const mismatched = inspectEvidenceBinding(record, {
      artifactSha256: "e".repeat(64),
      evidenceSha256: EVIDENCE,
      checks: record.checks,
      sbom: null,
      execution: record.execution,
      verdict: "VERIFIED",
    });
    expect(mismatched.status).toBe("mismatched");

    const digestMismatch = inspectEvidenceBinding(record, {
      artifactSha256: ARTIFACT,
      evidenceSha256: "f".repeat(64),
      checks: record.checks,
      sbom: null,
      execution: record.execution,
      verdict: "VERIFIED",
    });
    expect(digestMismatch.status).toBe("mismatched");

    const failed = inspectEvidenceBinding(record, {
      artifactSha256: ARTIFACT,
      evidenceSha256: EVIDENCE,
      checks: [{ name: "isolated_execution", mandatory: true, passed: false, detail: "Isolated execution did not succeed." }],
      sbom: null,
      execution: { executed: false, runtime: "NONE", durationMs: 0, result: null, error: "ISOLATED_EXECUTION_FAILED" },
      verdict: "REJECTED",
    });
    expect(failed.status).toBe("failed");

    const matched = inspectEvidenceBinding(record, {
      artifactSha256: ARTIFACT,
      evidenceSha256: EVIDENCE,
      checks: record.checks,
      sbom: { format: "SOLVEX_LOCAL_SBOM_V1", components: [{ name: "node-esm-default-function-v1", sha256: ARTIFACT, sizeBytes: 128 }] },
      execution: record.execution,
      verdict: "VERIFIED",
    });
    expect(matched.status).toBe("matched");
  });

  it("shows empty and unavailable backend states honestly", async () => {
    const empty = await listVerificationCandidates(vi.fn(async () => jsonResponse(200, {
      candidates: [],
      executionAuthorized: false,
    })) as typeof fetch);
    expect(empty).toEqual({ ok: true, data: [] });

    const unavailable = await listVerificationCandidates(vi.fn(async () => jsonResponse(503, {
      state: "VERIFICATION_UNAVAILABLE",
      message: "Verification is temporarily unavailable.",
    })) as typeof fetch);
    expect(unavailable).toMatchObject({
      ok: false,
      kind: "unavailable",
      message: "Verification is temporarily unavailable.",
    });

    const network = await readVerificationRecord(JOB, vi.fn(async () => {
      throw new Error("offline");
    }) as typeof fetch);
    expect(network).toMatchObject({ ok: false, kind: "unavailable" });

    const untrusted = await readVerificationRecord(JOB, vi.fn(async () => jsonResponse(200, {
      verification: verificationPayload({ executionAuthorized: true }),
      executionAuthorized: true,
    })) as typeof fetch);
    expect(untrusted).toMatchObject({ ok: false, kind: "untrusted" });
  });

  it("opens backend verification links on the matching workspace job", () => {
    expect(verificationRecordPath(JOB)).toBe(`/workspace?job=${JOB}`);
    expect(shouldOpenVerificationWorkspace("/workspace", `?job=${JOB}`)).toBe(true);
    expect(shouldOpenVerificationWorkspace("/workspace", "")).toBe(false);
    expect(verificationJobFromSearch(`?job=${JOB}`)).toEqual({ present: true, jobId: JOB, invalid: false });
    expect(verificationJobFromSearch("?job=not-a-job")).toEqual({ present: true, jobId: "not-a-job", invalid: true });
  });

  it("exposes the Stage 22 product link from readback fields when a product exists", () => {
    const record = parseTerminalVerification(verificationPayload({
      productUrl: "/products/11111111-1111-4111-8111-111111111111",
      productStatus: "PASSED",
      productAvailability: "GENERATED_VERIFIED_LOCAL",
      releaseAuthorization: false,
    })) as TerminalVerificationRecord;
    expect(record.product.productPath).toBe("/products/11111111-1111-4111-8111-111111111111");
    expect(record.product.availabilityLabel).toContain("not published");
    expect(record.product.releaseAuthorized).toBe(false);
    expect(record.product.artifactSha256).toBe(ARTIFACT);
    expect(record.product.absentLabel).toBeNull();
  });

  it("rejects an off-origin productUrl and reports honest absence for a failed job", () => {
    const redirected = parseTerminalVerification(verificationPayload({
      productUrl: "https://evil.example/products/11111111-1111-4111-8111-111111111111",
      productStatus: "PASSED",
      productAvailability: "GENERATED_VERIFIED_LOCAL",
    })) as TerminalVerificationRecord;
    expect(redirected.product.productPath).toBe("/products/11111111-1111-4111-8111-111111111111");
    // Same id with no confirmed status/availability: no link (fail-closed).
    const unconfirmed = parseTerminalVerification(verificationPayload({
      productUrl: "/products/11111111-1111-4111-8111-111111111111",
    })) as TerminalVerificationRecord;
    expect(unconfirmed.product.openable).toBe(false);
    expect(unconfirmed.product.productPath).toBeNull();
    expect(unconfirmed.product.absentLabel).toContain("not confirmed openable");

    const absent = parseTerminalVerification(verificationPayload({
      productId: null,
      productUrl: null,
      productStatus: null,
      state: "FAILED",
    })) as TerminalVerificationRecord;
    expect(absent.productId).toBeNull();
    expect(absent.product.productPath).toBeNull();
    expect(absent.product.absentLabel).toContain("not generated");
  });

  it("strips internal service names from customer-facing verification text", async () => {
    const result = await readVerificationRecord(JOB, vi.fn(async () => jsonResponse(200, {
      verification: verificationPayload({
        checks: [{ name: "sha256_integrity", mandatory: true, passed: true, detail: "Checked by Full-Build worker" }],
      }),
      executionAuthorized: false,
    })) as typeof fetch);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.checks[0]?.detail).not.toMatch(/Full-Build/i);
    expect(JSON.stringify(result.data)).not.toMatch(/Full-Build/i);
  });
});
