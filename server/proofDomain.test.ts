import { describe, expect, it } from "vitest";
import { approvalScopeMatches, derivePurchaseEligibility, PROOF_OPERATION_TYPES } from "./proofDomain";

describe("SOLVEX proof-before-purchase boundaries", () => {
  it("defines six distinct protected operation approval types", () => {
    expect(PROOF_OPERATION_TYPES).toHaveLength(6);
    expect(new Set(PROOF_OPERATION_TYPES).size).toBe(6);
  });

  it("does not let a session-wide or differently scoped approval authorize another job", () => {
    const granted = { tenantId: "tenant-a", problemId: "problem-1", jobId: "job-1", artifactDigest: "a".repeat(64), approvalType: "SANDBOX_EXECUTION" as const };
    expect(approvalScopeMatches(granted, { ...granted, jobId: "job-2" })).toBe(false);
    expect(approvalScopeMatches(granted, { ...granted, tenantId: "tenant-b" })).toBe(false);
    expect(approvalScopeMatches(granted, { ...granted, artifactDigest: "b".repeat(64) })).toBe(false);
    expect(approvalScopeMatches(granted, { ...granted, approvalType: "CUSTOMER_DEMONSTRATION" })).toBe(false);
    expect(approvalScopeMatches(granted, granted)).toBe(true);
  });

  it("keeps purchase eligibility blocked when any higher proof stage is missing", () => {
    const passed = {
      generated: "PASS" as const, built: "PASS" as const, functionallyTested: "PASS" as const,
      runtimeVerified: "PASS" as const, independentlyAssessed: "PASS" as const,
      proofPackageComplete: true, humanDeliveryApproved: true,
    };
    expect(derivePurchaseEligibility(passed)).toBe("PURCHASE_ELIGIBLE");
    expect(derivePurchaseEligibility({ ...passed, independentlyAssessed: "UNVERIFIED" })).toBe("BLOCKED");
    expect(derivePurchaseEligibility({ ...passed, runtimeVerified: "BLOCKED" })).toBe("BLOCKED");
    expect(derivePurchaseEligibility({ ...passed, proofPackageComplete: false })).toBe("BLOCKED");
    expect(derivePurchaseEligibility({ ...passed, humanDeliveryApproved: false })).toBe("BLOCKED");
  });
});
