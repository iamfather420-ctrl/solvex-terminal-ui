import { int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  tenantId: varchar("tenantId", { length: 128 }),
  tenantRole: varchar("tenantRole", { length: 32 }),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const projects = mysqlTable("projects", {
  id: varchar("id", { length: 24 }).primaryKey(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  rootPath: varchar("rootPath", { length: 512 }),
  repoUrl: varchar("repoUrl", { length: 512 }),
  branch: varchar("branch", { length: 160 }).default("main").notNull(),
  status: mysqlEnum("status", ["active", "blocked", "archived"]).default("active").notNull(),
  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const workspaceSessions = mysqlTable("workspace_sessions", {
  id: varchar("id", { length: 24 }).primaryKey(),
  projectId: varchar("projectId", { length: 24 }).notNull(),
  status: mysqlEnum("status", ["idle", "observing", "running", "paused", "manual", "stopped"]).default("idle").notNull(),
  createdBy: int("createdBy").notNull(),
  connectedAt: timestamp("connectedAt").defaultNow().notNull(),
  lastSeenAt: timestamp("lastSeenAt").defaultNow().notNull(),
});

export const terminalCommands = mysqlTable("terminal_commands", {
  id: varchar("id", { length: 24 }).primaryKey(),
  sessionId: varchar("sessionId", { length: 24 }),
  projectId: varchar("projectId", { length: 24 }).notNull(),
  command: text("command").notNull(),
  cwd: varchar("cwd", { length: 512 }).default(".").notNull(),
  status: mysqlEnum("status", ["queued", "awaiting_approval", "running", "completed", "stopped", "failed", "rejected"]).default("queued").notNull(),
  output: text("output").notNull(),
  exitCode: int("exitCode"),
  requestedBy: int("requestedBy").notNull(),
  approvedBy: int("approvedBy"),
  startedAt: timestamp("startedAt"),
  finishedAt: timestamp("finishedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const approvalRequests = mysqlTable("approval_requests", {
  id: varchar("id", { length: 24 }).primaryKey(),
  projectId: varchar("projectId", { length: 24 }).notNull(),
  commandId: varchar("commandId", { length: 24 }),
  type: varchar("type", { length: 80 }).notNull(),
  summary: text("summary").notNull(),
  status: mysqlEnum("status", ["pending", "approved", "rejected"]).default("pending").notNull(),
  requestedBy: int("requestedBy").notNull(),
  decidedBy: int("decidedBy"),
  reason: text("reason"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  decidedAt: timestamp("decidedAt"),
});

export const activityEvents = mysqlTable("activity_events", {
  id: varchar("id", { length: 24 }).primaryKey(),
  projectId: varchar("projectId", { length: 24 }),
  sessionId: varchar("sessionId", { length: 24 }),
  commandId: varchar("commandId", { length: 24 }),
  kind: varchar("kind", { length: 64 }).notNull(),
  title: varchar("title", { length: 180 }).notNull(),
  detail: text("detail"),
  actorId: int("actorId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const evidence = mysqlTable("evidence", {
  id: varchar("id", { length: 24 }).primaryKey(),
  projectId: varchar("projectId", { length: 24 }).notNull(),
  kind: varchar("kind", { length: 64 }).notNull(),
  label: varchar("label", { length: 180 }).notNull(),
  uri: text("uri"),
  metadata: text("metadata"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type WorkspaceSession = typeof workspaceSessions.$inferSelect;
export type TerminalCommand = typeof terminalCommands.$inferSelect;
export type ApprovalRequest = typeof approvalRequests.$inferSelect;
export type ActivityEvent = typeof activityEvents.$inferSelect;
export type Evidence = typeof evidence.$inferSelect;

export { customerProblems, acceptanceCriteria, solutionJobs, solutionArtifacts, proofTestRuns, verificationAssessments, proofPackages, deliveryDecisions, proofOperationApprovals, proofStageEvents } from "./proof-schema";
