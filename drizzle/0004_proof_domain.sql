CREATE TABLE IF NOT EXISTS customer_problems (
  id varchar(24) PRIMARY KEY, tenantId varchar(128) NOT NULL, requirements text NOT NULL,
  constraints text NOT NULL, desiredOutcomes text NOT NULL, confidentialityClassification varchar(40) NOT NULL,
  ownerId int NOT NULL, status varchar(40) NOT NULL DEFAULT 'REQUIREMENTS_CAPTURED',
  createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY customer_problems_tenant_owner_idx (tenantId, ownerId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS acceptance_criteria (
  id varchar(24) PRIMARY KEY, problemId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  criterionText text NOT NULL, measurableTestMethod text NOT NULL, agreedByActorId int,
  version int NOT NULL, status varchar(24) NOT NULL DEFAULT 'PROPOSED', createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY acceptance_criteria_tenant_problem_idx (tenantId, problemId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS solution_jobs (
  id varchar(24) PRIMARY KEY, problemId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  state varchar(48) NOT NULL DEFAULT 'REQUIREMENTS_CAPTURED', approvalReferences text NOT NULL,
  createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY solution_jobs_tenant_problem_idx (tenantId, problemId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS solution_artifacts (
  id varchar(24) PRIMARY KEY, jobId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  artifactId varchar(160) NOT NULL, sha256 varchar(64) NOT NULL, sourceLocation text,
  generationStatus varchar(40) NOT NULL, immutableContentReference text, createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY solution_artifacts_tenant_job_idx (tenantId, jobId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS proof_test_runs (
  id varchar(24) PRIMARY KEY, jobId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  artifactDigest varchar(64) NOT NULL, testType varchar(48) NOT NULL, runnerReference text,
  result varchar(32) NOT NULL, logsReference text, createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY proof_test_runs_tenant_job_idx (tenantId, jobId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS verification_assessments (
  id varchar(24) PRIMARY KEY, jobId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  proofPackageId varchar(24), verifierIdentity varchar(160), method text NOT NULL,
  verdict varchar(32) NOT NULL DEFAULT 'UNVERIFIED', status varchar(32) NOT NULL DEFAULT 'UNVERIFIED',
  createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY verification_assessments_tenant_job_idx (tenantId, jobId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS proof_packages (
  id varchar(24) PRIMARY KEY, jobId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  evidenceReferences text NOT NULL, reproducibilityMetadata text NOT NULL, limitationSummary text NOT NULL,
  packageStatus varchar(32) NOT NULL DEFAULT 'UNVERIFIED', manifestSha256 varchar(64),
  createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY proof_packages_tenant_job_idx (tenantId, jobId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS delivery_decisions (
  id varchar(24) PRIMARY KEY, proofPackageId varchar(24) NOT NULL, tenantId varchar(128) NOT NULL,
  reviewerId int NOT NULL, decision varchar(32) NOT NULL, reason text NOT NULL,
  createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY delivery_decisions_tenant_package_idx (tenantId, proofPackageId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS proof_operation_approvals (
  id varchar(24) PRIMARY KEY, tenantId varchar(128) NOT NULL, problemId varchar(24) NOT NULL,
  jobId varchar(24), artifactDigest varchar(64),
  approvalType enum('REQUIREMENTS_SUBMISSION','ARTIFACT_GENERATION','SANDBOX_EXECUTION','EXTERNAL_INTEGRATION_TESTS','CUSTOMER_DEMONSTRATION','DELIVERY_APPROVAL') NOT NULL,
  status enum('PENDING','APPROVED','REJECTED','REVOKED') NOT NULL DEFAULT 'PENDING',
  requestedBy int NOT NULL, decidedBy int, reason text, createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, decidedAt timestamp NULL,
  KEY proof_approvals_tenant_scope_idx (tenantId, problemId, jobId)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS proof_stage_events (
  id varchar(24) PRIMARY KEY, tenantId varchar(128) NOT NULL, problemId varchar(24) NOT NULL,
  jobId varchar(24), stage varchar(48) NOT NULL, state varchar(32) NOT NULL, actorId int,
  source varchar(48) NOT NULL, linkedRecordId varchar(24), evidenceAvailable int NOT NULL DEFAULT 0,
  limitation text, createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY proof_stage_events_tenant_job_idx (tenantId, jobId)
);
