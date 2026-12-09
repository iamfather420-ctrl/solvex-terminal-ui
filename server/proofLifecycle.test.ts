import { describe, expect, it } from "vitest";
import { approvalMatchesScope, deriveProofStages, isPurchaseEligible, type ProofFacts, type ScopedApproval } from "./proofLifecycle";
const digest = "a".repeat(64);
const passing: ProofFacts = {
  artifactExists: true, artifactDigest: digest, buildPassed: true,
  functionalTestsPassed: true, functionalTestDigest: digest,
  runtimeVerified: true, runtimeDigest: digest,
  independentAssessment: "VERIFIED", verifierIsIndependent: true,
  evidencePackageComplete: true, customerDemoReady: true, deliveryApproval: "APPROVED",
};
describe("SOLVEX proof lifecycle", () => {
  it("keeps each stage distinct and requires exact digest binding", () => {
    const stages = deriveProofStages({ ...passing, functionalTestDigest: "b".repeat(64) });
    expect(stages[0].state).toBe("PASS");
    expect(stages[1].state).toBe("PASS");
    expect(stages[2].state).toBe("FAIL");
    expect(stages.slice(3).every(s => s.state !== "PASS")).toBe(true);
  });
  it("never treats structural or unavailable assessment as independent factual verification", () => {
    expect(isPurchaseEligible({ ...passing, independentAssessment: "UNVERIFIED" })).toBe(false);
    expect(isPurchaseEligible({ ...passing, verifierIsIndependent: false })).toBe(false);
  });
  it("requires human delivery approval and complete evidence", () => {
    expect(isPurchaseEligible({ ...passing, deliveryApproval: "PENDING" })).toBe(false);
    expect(isPurchaseEligible({ ...passing, evidencePackageComplete: false })).toBe(false);
    expect(isPurchaseEligible(passing)).toBe(true);
  });
  it("rejects approvals reused across tenant, problem, job, digest, or operation", () => {
    const scope = { tenantId: "t1", problemId: "p1", jobId: "j1", artifactDigest: digest };
    const approval: ScopedApproval = { ...scope, approvalType: "SANDBOX_EXECUTION", status: "APPROVED" };
    expect(approvalMatchesScope(approval, scope, "SANDBOX_EXECUTION")).toBe(true);
    expect(approvalMatchesScope({ ...approval, tenantId: "t2" }, scope, "SANDBOX_EXECUTION")).toBe(false);
    expect(approvalMatchesScope({ ...approval, artifactDigest: "b".repeat(64) }, scope, "SANDBOX_EXECUTION")).toBe(false);
    expect(approvalMatchesScope(approval, scope, "DELIVERY_APPROVAL")).toBe(false);
  });
});
