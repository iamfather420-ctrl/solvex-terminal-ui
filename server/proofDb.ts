import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "./db";
import { customerProblems, acceptanceCriteria, solutionJobs, proofOperationApprovals, proofStageEvents } from "../drizzle/schema";

export async function createCustomerProblem(input: {
  tenantId: string; ownerId: number; title: string; requirements: string;
  constraints: string; desiredOutcomes: string; confidentialityClassification: string;
  criteria: Array<{ criterionText: string; measurableTestMethod: string }>;
}) {
  const database = await getDb();
  if (!database) throw new Error("Proof persistence is unavailable; intake is blocked.");
  const problemId = nanoid(16);
  const jobId = nanoid(16);
  await database.insert(customerProblems).values({
    id: problemId, tenantId: input.tenantId, ownerId: input.ownerId, title: input.title,
    requirements: input.requirements, constraints: input.constraints, desiredOutcomes: input.desiredOutcomes,
    confidentialityClassification: input.confidentialityClassification, status: "REQUIREMENTS_CAPTURED",
  });
  if (input.criteria.length) {
    await database.insert(acceptanceCriteria).values(input.criteria.map((criterion) => ({
      id: nanoid(16), tenantId: input.tenantId, problemId, criterionText: criterion.criterionText,
      measurableTestMethod: criterion.measurableTestMethod, agreedByActorId: input.ownerId, version: 1, status: "PROPOSED",
    })));
  }
  await database.insert(solutionJobs).values({
    id: jobId, tenantId: input.tenantId, problemId, state: "REQUIREMENTS_CAPTURED",
    approvalReferences: "[]", createdBy: input.ownerId,
  });
  await database.insert(proofStageEvents).values({
    id: nanoid(16), tenantId: input.tenantId, problemId, jobId, stage: "REQUIREMENTS_CAPTURED",
    state: "PASS", actorId: input.ownerId, source: "AUTHENTICATED_CUSTOMER_INTAKE",
    evidenceAvailable: 1, limitation: "Acceptance criteria remain PROPOSED until explicitly agreed.",
  });
  return { problemId, jobId };
}
export async function listCustomerProblems(tenantId: string, ownerId: number) {
  const database = await getDb();
  if (!database) throw new Error("Proof persistence is unavailable.");
  return database.select().from(customerProblems)
    .where(and(eq(customerProblems.tenantId, tenantId), eq(customerProblems.ownerId, ownerId)))
    .orderBy(desc(customerProblems.createdAt)).limit(50);
}
export async function listProofStageEvents(tenantId: string, problemId: string) {
  const database = await getDb();
  if (!database) throw new Error("Proof persistence is unavailable.");
  return database.select().from(proofStageEvents)
    .where(and(eq(proofStageEvents.tenantId, tenantId), eq(proofStageEvents.problemId, problemId)))
    .orderBy(desc(proofStageEvents.createdAt)).limit(100);
}
export async function requestProofApproval(input: {
  tenantId: string; problemId: string; jobId: string; artifactDigest: string | null;
  approvalType: "REQUIREMENTS_SUBMISSION" | "ARTIFACT_GENERATION" | "SANDBOX_EXECUTION" | "EXTERNAL_INTEGRATION_TESTS" | "CUSTOMER_DEMONSTRATION" | "DELIVERY_APPROVAL";
  requestedBy: number;
}) {
  const database = await getDb();
  if (!database) throw new Error("Proof persistence is unavailable.");
  const [problem] = await database.select({ id: customerProblems.id }).from(customerProblems)
    .where(and(eq(customerProblems.id, input.problemId), eq(customerProblems.tenantId, input.tenantId))).limit(1);
  const [job] = await database.select({ id: solutionJobs.id }).from(solutionJobs)
    .where(and(eq(solutionJobs.id, input.jobId), eq(solutionJobs.problemId, input.problemId), eq(solutionJobs.tenantId, input.tenantId))).limit(1);
  if (!problem || !job) throw new Error("Problem/job scope is invalid for this authenticated tenant.");
  const id = nanoid(16);
  await database.insert(proofOperationApprovals).values({
    id, tenantId: input.tenantId, problemId: input.problemId, jobId: input.jobId,
    artifactDigest: input.artifactDigest, approvalType: input.approvalType, status: "PENDING", requestedBy: input.requestedBy,
  });
  return { id, status: "PENDING" as const };
}
export async function decideProofApproval(input: {
  tenantId: string; id: string; reviewerId: number; decision: "APPROVED" | "REJECTED"; reason: string;
}) {
  const database = await getDb();
  if (!database) throw new Error("Proof persistence is unavailable.");
  const [approval] = await database.select().from(proofOperationApprovals)
    .where(and(eq(proofOperationApprovals.id, input.id), eq(proofOperationApprovals.tenantId, input.tenantId))).limit(1);
  if (!approval || approval.status !== "PENDING") throw new Error("Pending tenant-scoped approval was not found.");
  await database.update(proofOperationApprovals).set({
    status: input.decision, decidedBy: input.reviewerId, reason: input.reason, decidedAt: new Date(),
  }).where(and(eq(proofOperationApprovals.id, input.id), eq(proofOperationApprovals.tenantId, input.tenantId), eq(proofOperationApprovals.status, "PENDING")));
  return { id: input.id, decision: input.decision };
}
