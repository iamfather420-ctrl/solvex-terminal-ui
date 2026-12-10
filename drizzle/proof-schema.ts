import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, uniqueIndex } from "drizzle-orm/mysql-core";

const id = (name: string) => varchar(name, { length: 24 }).primaryKey();
const tenant = () => varchar("tenantId", { length: 128 }).notNull();
const createdAt = () => timestamp("createdAt").defaultNow().notNull();

export const customerProblems = mysqlTable("customer_problems", {
  id: id("id"), tenantId: tenant(), sourceSystem: varchar("sourceSystem", { length: 16 }), sourceProblemId: varchar("sourceProblemId", { length: 64 }), requirements: text("requirements").notNull(),
  constraints: text("constraints").notNull(), desiredOutcomes: text("desiredOutcomes").notNull(),
  confidentialityClassification: varchar("confidentialityClassification", { length: 40 }).notNull(),
  ownerId: int("ownerId").notNull(), status: varchar("status", { length: 40 }).default("REQUIREMENTS_CAPTURED").notNull(),
  createdAt: createdAt(), updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ sourceIdentity: uniqueIndex("customer_problems_source_identity_uq").on(table.tenantId, table.sourceSystem, table.sourceProblemId) }));
export const acceptanceCriteria = mysqlTable("acceptance_criteria", {
  id: id("id"), problemId: varchar("problemId", { length: 24 }).notNull(), tenantId: tenant(),
  criterionText: text("criterionText").notNull(), measurableTestMethod: text("measurableTestMethod").notNull(),
  agreedByActorId: int("agreedByActorId"), version: int("version").notNull(),
  status: varchar("status", { length: 24 }).default("PROPOSED").notNull(), createdAt: createdAt(),
});
export const solutionJobs = mysqlTable("solution_jobs", {
  id: id("id"), problemId: varchar("problemId", { length: 24 }).notNull(), tenantId: tenant(),
  state: varchar("state", { length: 48 }).default("REQUIREMENTS_CAPTURED").notNull(),
  approvalReferences: text("approvalReferences").notNull(), createdAt: createdAt(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const solutionArtifacts = mysqlTable("solution_artifacts", {
  id: id("id"), jobId: varchar("jobId", { length: 24 }).notNull(), tenantId: tenant(),
  artifactId: varchar("artifactId", { length: 160 }).notNull(), sha256: varchar("sha256", { length: 64 }).notNull(),
  artifactSource: text("artifactSource"), sourceLocation: text("sourceLocation"), generationStatus: varchar("generationStatus", { length: 40 }).notNull(),
  immutableContentReference: text("immutableContentReference"), createdAt: createdAt(),
});
export const proofTestRuns = mysqlTable("proof_test_runs", {
  id: id("id"), jobId: varchar("jobId", { length: 24 }).notNull(), tenantId: tenant(),
  artifactDigest: varchar("artifactDigest", { length: 64 }).notNull(), testType: varchar("testType", { length: 48 }).notNull(),
  runnerReference: text("runnerReference"), result: varchar("result", { length: 32 }).notNull(),
  logsReference: text("logsReference"), createdAt: createdAt(),
});
export const verificationAssessments = mysqlTable("verification_assessments", {
  id: id("id"), jobId: varchar("jobId", { length: 24 }).notNull(), tenantId: tenant(),
  proofPackageId: varchar("proofPackageId", { length: 24 }), verifierIdentity: varchar("verifierIdentity", { length: 160 }),
  method: text("method").notNull(), verdict: varchar("verdict", { length: 32 }).default("UNVERIFIED").notNull(),
  status: varchar("status", { length: 32 }).default("UNVERIFIED").notNull(), createdAt: createdAt(),
});
export const proofPackages = mysqlTable("proof_packages", {
  id: id("id"), jobId: varchar("jobId", { length: 24 }).notNull(), tenantId: tenant(),
  evidenceReferences: text("evidenceReferences").notNull(), reproducibilityMetadata: text("reproducibilityMetadata").notNull(),
  limitationSummary: text("limitationSummary").notNull(), packageStatus: varchar("packageStatus", { length: 32 }).default("UNVERIFIED").notNull(),
  manifestSha256: varchar("manifestSha256", { length: 64 }), createdAt: createdAt(),
});
export const deliveryDecisions = mysqlTable("delivery_decisions", {
  id: id("id"), proofPackageId: varchar("proofPackageId", { length: 24 }).notNull(), tenantId: tenant(),
  reviewerId: int("reviewerId").notNull(), decision: varchar("decision", { length: 32 }).notNull(),
  reason: text("reason").notNull(), createdAt: createdAt(),
});
export const proofOperationApprovals = mysqlTable("proof_operation_approvals", {
  id: id("id"), tenantId: tenant(), problemId: varchar("problemId", { length: 24 }).notNull(),
  jobId: varchar("jobId", { length: 24 }), artifactDigest: varchar("artifactDigest", { length: 64 }),
  approvalType: mysqlEnum("approvalType", ["REQUIREMENTS_SUBMISSION", "ARTIFACT_GENERATION", "SANDBOX_EXECUTION", "EXTERNAL_INTEGRATION_TESTS", "CUSTOMER_DEMONSTRATION", "DELIVERY_APPROVAL"]).notNull(),
  status: mysqlEnum("status", ["PENDING", "APPROVED", "REJECTED", "REVOKED"]).default("PENDING").notNull(),
  requestedBy: int("requestedBy").notNull(), decidedBy: int("decidedBy"), reason: text("reason"),
  createdAt: createdAt(), decidedAt: timestamp("decidedAt"),
});
export const proofStageEvents = mysqlTable("proof_stage_events", {
  id: id("id"), tenantId: tenant(), problemId: varchar("problemId", { length: 24 }).notNull(),
  jobId: varchar("jobId", { length: 24 }), stage: varchar("stage", { length: 48 }).notNull(),
  state: varchar("state", { length: 32 }).notNull(), actorId: int("actorId"),
  source: varchar("source", { length: 48 }).notNull(), linkedRecordId: varchar("linkedRecordId", { length: 24 }),
  evidenceAvailable: int("evidenceAvailable").default(0).notNull(), limitation: text("limitation"), createdAt: createdAt(),
});
