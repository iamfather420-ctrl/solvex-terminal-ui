export const CUSTOMER_PROOF_STAGES = [
  "GENERATED",
  "BUILT",
  "FUNCTIONALLY_TESTED",
  "RUNTIME_VERIFIED",
  "INDEPENDENTLY_ASSESSED",
  "APPROVED_FOR_DELIVERY",
] as const;

export type CustomerProofStage = typeof CUSTOMER_PROOF_STAGES[number];
export type ProofState = "NOT_STARTED" | "PENDING" | "PASS" | "FAIL" | "UNVERIFIED" | "BLOCKED";

export const PROOF_STAGE_LABELS: Record<CustomerProofStage, string> = {
  GENERATED: "Generated",
  BUILT: "Built",
  FUNCTIONALLY_TESTED: "Functionally tested",
  RUNTIME_VERIFIED: "Runtime verified",
  INDEPENDENTLY_ASSESSED: "Independently assessed",
  APPROVED_FOR_DELIVERY: "Approved for delivery",
};

export type ProofStageRecord = {
  stage: CustomerProofStage;
  state: ProofState;
  timestamp: string | null;
  actorOrSource: string | null;
  linkedRecordId: string | null;
  evidenceAvailable: boolean;
  limitation: string | null;
  nextPermittedAction: string;
};

export const PROOF_OPERATION_TYPES = [
  "REQUIREMENTS_SUBMISSION",
  "ARTIFACT_GENERATION",
  "SANDBOX_EXECUTION",
  "EXTERNAL_INTEGRATION_TESTS",
  "CUSTOMER_DEMONSTRATION",
  "DELIVERY_APPROVAL",
] as const;

export type ProofOperationType = typeof PROOF_OPERATION_TYPES[number];

export type ApprovalScope = {
  tenantId: string;
  problemId: string;
  jobId: string | null;
  artifactDigest: string | null;
  approvalType: ProofOperationType;
};

export function approvalScopeMatches(
  granted: ApprovalScope,
  requested: ApprovalScope,
): boolean {
  return granted.tenantId === requested.tenantId
    && granted.problemId === requested.problemId
    && granted.jobId === requested.jobId
    && granted.artifactDigest === requested.artifactDigest
    && granted.approvalType === requested.approvalType;
}

/** Higher stages are never inferred from a lower-stage pass. */
export function isPurchaseEligible(input: {
  generated: boolean;
  built: boolean;
  functionallyTested: boolean;
  runtimeVerified: boolean;
  independentlyAssessed: boolean;
  proofPackageComplete: boolean;
  humanDeliveryApproved: boolean;
}): boolean {
  return input.generated
    && input.built
    && input.functionallyTested
    && input.runtimeVerified
    && input.independentlyAssessed
    && input.proofPackageComplete
    && input.humanDeliveryApproved;
}

export function derivePurchaseEligibility(input: {
  generated: ProofState;
  built: ProofState;
  functionallyTested: ProofState;
  runtimeVerified: ProofState;
  independentlyAssessed: ProofState;
  proofPackageComplete: boolean;
  humanDeliveryApproved: boolean;
}): "PURCHASE_ELIGIBLE" | "BLOCKED" {
  const passed = (state: ProofState) => state === "PASS";
  return isPurchaseEligible({
    generated: passed(input.generated),
    built: passed(input.built),
    functionallyTested: passed(input.functionallyTested),
    runtimeVerified: passed(input.runtimeVerified),
    independentlyAssessed: passed(input.independentlyAssessed),
    proofPackageComplete: input.proofPackageComplete,
    humanDeliveryApproved: input.humanDeliveryApproved,
  }) ? "PURCHASE_ELIGIBLE" : "BLOCKED";
}
