import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { InsertUser, User, activityEvents, approvalRequests, evidence, projects, terminalCommands, users, workspaceSessions, customerProblems, acceptanceCriteria, proofOperationApprovals, proofStageEvents, solutionJobs, solutionArtifacts, proofTestRuns } from "../drizzle/schema";
import { ENV } from './_core/env';

const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_LOST_CODES = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE"]);

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql = typeof query === "string" ? query : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

function createDb(uri: string) {
  const pool = mysql.createPool({ uri, connectionLimit: 10, maxIdle: 5, idleTimeout: IDLE_TIMEOUT_MS });
  for (const method of ["query", "execute"] as const) {
    const run = pool[method].bind(pool) as (...args: unknown[]) => Promise<unknown>;
    const runWithRetry = async (...args: unknown[]) => {
      try { return await run(...args); }
      catch (error) { if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error; return run(...args); }
    };
    Object.assign(pool, { [method]: runWithRetry });
  }
  return drizzle(pool);
}

let _db: ReturnType<typeof createDb> | null = null;
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try { _db = createDb(process.env.DATABASE_URL); }
    catch (error) { console.warn("[Database] Failed to connect:", error); _db = null; }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  for (const field of ["tenantId", "tenantRole", "name", "email", "loginMethod"] as const) {
    if (user[field] !== undefined) { values[field] = user[field] ?? null; updateSet[field] = user[field] ?? null; }
  }
  if (user.lastSignedIn !== undefined) { values.lastSignedIn = user.lastSignedIn; updateSet.lastSignedIn = user.lastSignedIn; }
  if (user.role !== undefined) { values.role = user.role; updateSet.role = user.role; }
  else if (user.openId === ENV.ownerOpenId) { values.role = 'admin'; updateSet.role = 'admin'; }
  values.lastSignedIn ??= new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string): Promise<User | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function listProjects(ownerId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(projects).where(eq(projects.createdBy, ownerId)).orderBy(desc(projects.updatedAt));
}

export async function getProject(id: string, ownerId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.createdBy, ownerId))).limit(1);
  return result[0];
}

export async function listSessions(ownerId: number, projectId?: string) {
  const db = await getDb();
  if (!db) return [];
  return projectId
    ? db.select().from(workspaceSessions).where(and(eq(workspaceSessions.projectId, projectId), eq(workspaceSessions.createdBy, ownerId))).orderBy(desc(workspaceSessions.lastSeenAt))
    : db.select().from(workspaceSessions).where(eq(workspaceSessions.createdBy, ownerId)).orderBy(desc(workspaceSessions.lastSeenAt));
}
export async function listCommands(projectId?: string, ownerId?: number) {
  const db = await getDb();
  if (!db) return [];
  if (projectId && ownerId !== undefined) return db.select().from(terminalCommands).where(and(eq(terminalCommands.projectId, projectId), eq(terminalCommands.requestedBy, ownerId))).orderBy(desc(terminalCommands.createdAt)).limit(25);
  if (projectId) return db.select().from(terminalCommands).where(eq(terminalCommands.projectId, projectId)).orderBy(desc(terminalCommands.createdAt)).limit(25);
  if (ownerId !== undefined) return db.select().from(terminalCommands).where(eq(terminalCommands.requestedBy, ownerId)).orderBy(desc(terminalCommands.createdAt)).limit(25);
  return [];
}
export async function getCommand(id: string, ownerId?: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(terminalCommands).where(ownerId === undefined ? eq(terminalCommands.id, id) : and(eq(terminalCommands.id, id), eq(terminalCommands.requestedBy, ownerId))).limit(1);
  return result[0];
}

export async function listApprovals(ownerId: number, projectId?: string) {
  const db = await getDb();
  if (!db) return [];
  return projectId
    ? db.select().from(approvalRequests).where(and(eq(approvalRequests.projectId, projectId), eq(approvalRequests.requestedBy, ownerId))).orderBy(desc(approvalRequests.createdAt)).limit(20)
    : db.select().from(approvalRequests).where(eq(approvalRequests.requestedBy, ownerId)).orderBy(desc(approvalRequests.createdAt)).limit(20);
}
export async function listActivity(ownerId: number, projectId?: string) {
  const db = await getDb();
  if (!db) return [];
  return projectId
    ? db.select().from(activityEvents).where(and(eq(activityEvents.projectId, projectId), eq(activityEvents.actorId, ownerId))).orderBy(desc(activityEvents.createdAt)).limit(40)
    : db.select().from(activityEvents).where(eq(activityEvents.actorId, ownerId)).orderBy(desc(activityEvents.createdAt)).limit(40);
}
export async function listEvidence(ownerId: number, projectId?: string) {
  const db = await getDb();
  if (!db) return [];
  const ownedProjects = await db.select({ id: projects.id }).from(projects).where(eq(projects.createdBy, ownerId));
  const ids = projectId ? ownedProjects.filter(project => project.id === projectId).map(project => project.id) : ownedProjects.map(project => project.id);
  if (!ids.length) return [];
  return db.select().from(evidence).where(inArray(evidence.projectId, ids)).orderBy(desc(evidence.createdAt)).limit(20);
}
export async function insertActivity(values: typeof activityEvents.$inferInsert) {
  const db = await getDb();
  if (!db) return;
  await db.insert(activityEvents).values(values);
}

export async function insertCommand(values: typeof terminalCommands.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(terminalCommands).values(values);
}

export async function updateCommand(id: string, values: Partial<typeof terminalCommands.$inferInsert>) {
  const db = await getDb();
  if (!db) return;
  await db.update(terminalCommands).set(values).where(eq(terminalCommands.id, id));
}

export async function insertApproval(values: typeof approvalRequests.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(approvalRequests).values(values);
}

export async function updateApproval(id: string, values: Partial<typeof approvalRequests.$inferInsert>) {
  const db = await getDb();
  if (!db) return;
  await db.update(approvalRequests).set(values).where(eq(approvalRequests.id, id));
}

export async function createProject(values: typeof projects.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(projects).values(values);
}

export async function createSession(values: typeof workspaceSessions.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(workspaceSessions).values(values);
}

export async function getSession(id: string, ownerId?: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(workspaceSessions).where(ownerId === undefined ? eq(workspaceSessions.id, id) : and(eq(workspaceSessions.id, id), eq(workspaceSessions.createdBy, ownerId))).limit(1);
  return result[0];
}

export async function getControllingSession(projectId: string, ownerId: number) {
  const sessions = await listSessions(ownerId, projectId);
  return sessions.find(session => ["observing", "running", "paused", "manual"].includes(session.status));
}

export async function updateSession(id: string, values: Partial<typeof workspaceSessions.$inferInsert>) {
  const db = await getDb();
  if (!db) return;
  await db.update(workspaceSessions).set(values).where(eq(workspaceSessions.id, id));
}

export { activityEvents, approvalRequests, evidence, projects, terminalCommands, users, workspaceSessions };


export async function createCustomerProblem(values: typeof customerProblems.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(customerProblems).values(values);
}
export async function getCustomerProblemBySource(tenantId: string, sourceSystem: string, sourceProblemId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select().from(customerProblems).where(and(
    eq(customerProblems.tenantId, tenantId),
    eq(customerProblems.sourceSystem, sourceSystem),
    eq(customerProblems.sourceProblemId, sourceProblemId),
  )).limit(1);
  return rows[0];
}
export async function listCustomerProblems(tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(customerProblems).where(eq(customerProblems.tenantId, tenantId)).orderBy(desc(customerProblems.createdAt)).limit(50);
}
export async function getCustomerProblem(id: string, tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select().from(customerProblems).where(and(eq(customerProblems.id, id), eq(customerProblems.tenantId, tenantId))).limit(1);
  return rows[0];
}
export async function createAcceptanceCriterion(values: typeof acceptanceCriteria.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(acceptanceCriteria).values(values);
}
export async function listAcceptanceCriteria(problemId: string, tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(acceptanceCriteria).where(and(eq(acceptanceCriteria.problemId, problemId), eq(acceptanceCriteria.tenantId, tenantId))).orderBy(desc(acceptanceCriteria.version));
}
export async function createProofOperationApproval(values: typeof proofOperationApprovals.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(proofOperationApprovals).values(values);
}
export async function listProofOperationApprovals(tenantId: string, problemId?: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const where = problemId
    ? and(eq(proofOperationApprovals.tenantId, tenantId), eq(proofOperationApprovals.problemId, problemId))
    : eq(proofOperationApprovals.tenantId, tenantId);
  return db.select().from(proofOperationApprovals).where(where).orderBy(desc(proofOperationApprovals.createdAt)).limit(100);
}
export async function decideProofOperationApproval(input: {
  id: string; tenantId: string; decidedBy: number; status: "APPROVED" | "REJECTED"; reason: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.update(proofOperationApprovals).set({
    status: input.status, decidedBy: input.decidedBy, reason: input.reason, decidedAt: new Date(),
  }).where(and(eq(proofOperationApprovals.id, input.id), eq(proofOperationApprovals.tenantId, input.tenantId), eq(proofOperationApprovals.status, "PENDING")));
  return result;
}
export async function consumeProofOperationApproval(input: {
  id: string; tenantId: string; problemId: string; jobId: string | null;
  artifactDigest: string | null; approvalType: "REQUIREMENTS_SUBMISSION" | "ARTIFACT_GENERATION" | "SANDBOX_EXECUTION";
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.update(proofOperationApprovals).set({
    status: "REVOKED", reason: "Consumed for one authorized operation.", decidedAt: new Date(),
  }).where(and(
    eq(proofOperationApprovals.id, input.id),
    eq(proofOperationApprovals.tenantId, input.tenantId),
    eq(proofOperationApprovals.problemId, input.problemId),
    input.jobId === null ? isNull(proofOperationApprovals.jobId) : eq(proofOperationApprovals.jobId, input.jobId),
    input.artifactDigest === null
      ? isNull(proofOperationApprovals.artifactDigest)
      : eq(proofOperationApprovals.artifactDigest, input.artifactDigest),
    eq(proofOperationApprovals.approvalType, input.approvalType),
    eq(proofOperationApprovals.status, "APPROVED"),
  ));
  return Number((result as unknown as { affectedRows?: number }).affectedRows ?? 0) === 1;
}

export async function listProofStageEvents(problemId: string, tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(proofStageEvents).where(and(eq(proofStageEvents.problemId, problemId), eq(proofStageEvents.tenantId, tenantId))).orderBy(desc(proofStageEvents.createdAt)).limit(100);
}

export async function listSolutionJobs(problemId: string, tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(solutionJobs).where(and(
    eq(solutionJobs.problemId, problemId),
    eq(solutionJobs.tenantId, tenantId),
  )).orderBy(desc(solutionJobs.createdAt)).limit(50);
}

export async function listSolutionArtifacts(jobId: string, tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select({
    id: solutionArtifacts.id,
    jobId: solutionArtifacts.jobId,
    tenantId: solutionArtifacts.tenantId,
    artifactId: solutionArtifacts.artifactId,
    sha256: solutionArtifacts.sha256,
    sourceLocation: solutionArtifacts.sourceLocation,
    generationStatus: solutionArtifacts.generationStatus,
    createdAt: solutionArtifacts.createdAt,
  }).from(solutionArtifacts).where(and(
    eq(solutionArtifacts.jobId, jobId),
    eq(solutionArtifacts.tenantId, tenantId),
  )).orderBy(desc(solutionArtifacts.createdAt)).limit(50);
}

export async function getSolutionJob(id: string, tenantId: string, problemId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select().from(solutionJobs).where(and(
    eq(solutionJobs.id, id), eq(solutionJobs.tenantId, tenantId), eq(solutionJobs.problemId, problemId),
  )).limit(1);
  return rows[0];
}
export async function getSolutionArtifact(jobId: string, tenantId: string, digest: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select().from(solutionArtifacts).where(and(
    eq(solutionArtifacts.jobId, jobId), eq(solutionArtifacts.tenantId, tenantId), eq(solutionArtifacts.sha256, digest),
  )).limit(1);
  return rows[0];
}
export async function insertProofStageEvent(values: typeof proofStageEvents.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(proofStageEvents).values(values);
}

export async function createSolutionJob(values: typeof solutionJobs.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(solutionJobs).values(values);
}


export async function createSolutionArtifact(values: typeof solutionArtifacts.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(solutionArtifacts).values(values);
}

export async function updateSolutionJobState(input: {
  id: string; tenantId: string; problemId: string; state: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(solutionJobs).set({ state: input.state }).where(and(
    eq(solutionJobs.id, input.id),
    eq(solutionJobs.tenantId, input.tenantId),
    eq(solutionJobs.problemId, input.problemId),
  ));
}

export async function createProofTestRun(values: typeof proofTestRuns.$inferInsert) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(proofTestRuns).values(values);
}

export async function listProofTestRuns(jobId: string, tenantId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(proofTestRuns).where(and(
    eq(proofTestRuns.jobId, jobId),
    eq(proofTestRuns.tenantId, tenantId),
  )).orderBy(desc(proofTestRuns.createdAt)).limit(100);
}
