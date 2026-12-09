export const PROOF_STAGES = [
  "GENERATED", "BUILT", "FUNCTIONALLY_TESTED", "RUNTIME_VERIFIED",
  "INDEPENDENTLY_ASSESSED", "APPROVED_FOR_DELIVERY",
] as const;
export type ProofStage = typeof PROOF_STAGES[number];
export type ProofState = "NOT_STARTED" | "PASS" | "FAIL" | "UNVERIFIED" | "BLOCKED";
export type ApprovalType =
  | "REQUIREMENTS_SUBMISSION" | "ARTIFACT_GENERATION" | "SANDBOX_EXECUTION"
  | "EXTERNAL_INTEGRATION_TESTS" | "CUSTOMER_DEMONSTRATION" | "DELIVERY_APPROVAL";
export interface ApprovalScope {
  tenantId: string; problemId: string; jobId: string; artifactDigest: string;
}
export interface ScopedApproval extends ApprovalScope {
  approvalType: ApprovalType; status: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";
}
export interface ProofFacts {
  artifactExists: boolean;
  artifactDigest: string | null;
  buildPassed: boolean;
  functionalTestsPassed: boolean;
  functionalTestDigest: string | null;
  runtimeVerified: boolean;
  runtimeDigest: string | null;
  independentAssessment: "VERIFIED" | "FAILED" | "UNVERIFIED";
  verifierIsIndependent: boolean;
  evidencePackageComplete: boolean;
  customerDemoReady: boolean;
  deliveryApproval: "APPROVED" | "PENDING" | "REJECTED";
  blockers?: string[];
}
export interface ProofStageView {
  stage: ProofStage; state: ProofState; limitation: string | null;
}
export function approvalMatchesScope(approval: ScopedApproval, scope: ApprovalScope, type: ApprovalType): boolean {
  return approval.approvalType === type && approval.status === "APPROVED"
    && approval.tenantId === scope.tenantId && approval.problemId === scope.problemId
    && approval.jobId === scope.jobId && approval.artifactDigest === scope.artifactDigest;
}
export function deriveProofStages(facts: ProofFacts): ProofStageView[] {
  const digest = facts.artifactDigest;
  const generated = facts.artifactExists && !!digest && /^[a-f0-9]{64}$/i.test(digest);
  const built = generated && facts.buildPassed;
  const functionallyTested = built && facts.functionalTestsPassed && facts.functionalTestDigest === digest;
  const runtimeVerified = functionallyTested && facts.runtimeVerified && facts.runtimeDigest === digest;
  const independent = runtimeVerified && facts.independentAssessment === "VERIFIED" && facts.verifierIsIndependent;
  const delivery = independent && facts.evidencePackageComplete && facts.customerDemoReady && facts.deliveryApproval === "APPROVED";
  const state = (passed: boolean, attempted: boolean, limitation: string): ProofState =>
    passed ? "PASS" : attempted ? "FAIL" : "BLOCKED";
  const stages: ProofStageView[] = [
    { stage: "GENERATED", state: generated ? "PASS" : "BLOCKED", limitation: generated ? null : "No hash-identified artifact." },
    { stage: "BUILT", state: state(built, generated && !facts.buildPassed, "Build has not passed."), limitation: built ? null : "Build evidence is missing or failed." },
    { stage: "FUNCTIONALLY_TESTED", state: state(functionallyTested, built && !!facts.functionalTestDigest, "Agreed functional tests have not passed for this digest."), limitation: functionallyTested ? null : "Functional test evidence is missing, failed, or bound to another digest." },
    { stage: "RUNTIME_VERIFIED", state: state(runtimeVerified, functionallyTested && !!facts.runtimeDigest, "Exact artifact digest has not been verified in bounded runtime."), limitation: runtimeVerified ? null : "Runtime evidence is missing, failed, or bound to another digest." },
    { stage: "INDEPENDENTLY_ASSESSED", state: facts.independentAssessment === "FAILED" ? "FAIL" : independent ? "PASS" : "UNVERIFIED", limitation: independent ? null : "Independent factual assessment is unavailable or not separate from worker execution." },
    { stage: "APPROVED_FOR_DELIVERY", state: delivery ? "PASS" : facts.deliveryApproval === "REJECTED" ? "FAIL" : "BLOCKED", limitation: delivery ? null : "Complete evidence package, customer demo readiness, and scoped human approval are all required." },
  ];
  return stages.map((item) => ({ ...item, limitation: item.limitation ?? (facts.blockers?.join("; ") || null) }));
}
export function isPurchaseEligible(facts: ProofFacts): boolean {
  const stages = deriveProofStages(facts);
  return stages.every((stage) => stage.state === "PASS") && !(facts.blockers?.length);
}
