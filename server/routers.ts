
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { nanoid } from "nanoid";
import { createHash, createHmac } from "node:crypto";
import * as db from "./db";
import { executeSolvexJitArtifact, retrieveSolvexJitArtifact, listEnterpriseCustomerProblems, type SolvexJitArtifact } from "./solvexAdapter";
import { requiresApproval, requestCommand, executeApprovedCommand, interruptCommand, pauseSession, resumeSession, takeSessionControl, handBackSessionControl, stopSession, runnerStatus } from "./terminal";

const statusCatalog = {
  database: { state: "live", label: "Managed database", detail: "Persistent control-plane records are available." },
  runner: runnerStatus(),
  browser: { state: "blocked", label: "Browser automation", detail: "Attach an authorized browser runner to enable this capability." },
  github: { state: "waiting", label: "Repository access", detail: "Connect an authorized GitHub credential before cloning or pushing." },
  mcp: { state: process.env.MCP_BEARER_TOKEN ? "configured" : "waiting", label: "Remote MCP", detail: process.env.MCP_BEARER_TOKEN ? "Bearer-authenticated endpoint is configured." : "Set MCP_BEARER_TOKEN to enable the remote bridge." },
  openai: { state: process.env.OPENAI_API_KEY ? "configured" : "waiting", label: "OpenAI API agent", detail: process.env.OPENAI_API_KEY ? "Server-side API credential is available." : "Set an OpenAI API secret to enable the standalone agent path." },
} as const;

const ADMIN_INBOX_ORIGIN = process.env.SOLVEX_AUTH_ORIGIN || "https://solvex-kinetic-120-clone.onrender.com";

function adminSessionToken(ctx: { req: { headers: { authorization?: string; cookie?: string } } }): string {
  const authorization = ctx.req.headers.authorization ?? "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const cookie = ctx.req.headers.cookie ?? "";
  const match = cookie.match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/);
  const token = bearer || match?.[1] || "";
  if (!/^[a-f0-9]{64}$/.test(token)) throw new TRPCError({ code: "UNAUTHORIZED", message: "A verified SOLVEX owner session is required." });
  return token;
}

function ctxTenantId(ctx: { tenantId?: string | null }): string {
  const tenantId = ctx.tenantId ?? "";
  if (!tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified SOLVEX tenant is required." });
  return tenantId;
}

async function callAdminInbox(ctx: { req: { headers: { authorization?: string; cookie?: string } }; tenantId?: string | null }, path: string, method = "GET", body?: unknown) {
  const endpointPath = `/api/admin/public-inquiries${path}`;
  const endpoint = new URL(endpointPath, ADMIN_INBOX_ORIGIN);
  const bodyText = body === undefined ? "" : JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const tenantId = ctxTenantId(ctx);
  const secret = process.env.SOLVEX_PUBLIC_INQUIRY_ADMIN_PROXY_SECRET?.trim();
  if (!secret) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Owner inbox proxy is not configured." });
  const signedPayload = `${timestamp}\n${method.toUpperCase()}\n${endpointPath}\n${tenantId}\n${bodyText}`;
  const signature = createHmac("sha256", secret).update(signedPayload).digest("hex");
  const response = await fetch(endpoint, {
    method,
    headers: {
      authorization: `Bearer ${adminSessionToken(ctx)}`,
      "x-solvex-admin-timestamp": timestamp,
      "x-solvex-admin-signature": signature,
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: bodyText }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => null);
  if (response.status === 401) throw new TRPCError({ code: "UNAUTHORIZED", message: "SOLVEX admin session is no longer valid." });
  if (response.status === 403) throw new TRPCError({ code: "FORBIDDEN", message: "Verified owner/admin authority is required." });
  if (!response.ok) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "SOLVEX admin inquiry service is unavailable." });
  return payload;
}

export const appRouter = router({
  system: systemRouter,
  adminInbox: router({
    list: adminProcedure.query(({ ctx }) => callAdminInbox(ctx, "")),
    update: adminProcedure.input(z.object({
      id: z.string().uuid(),
      status: z.enum(["NEW", "REVIEWING", "CLOSED", "SPAM"]).optional(),
      markRead: z.boolean().optional(),
    })).mutation(({ ctx, input }) => callAdminInbox(ctx, `/${input.id}`, "PATCH", { status: input.status, markRead: input.markRead })),
  }),
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      const sid = (ctx.req.headers.cookie ?? "").split(";").map(part => part.trim()).find(part => part.startsWith("sid="))?.slice(4);
      if (sid && /^[a-f0-9]{64}$/.test(sid)) {
        const origin = new URL(process.env.SOLVEX_AUTH_ORIGIN || "https://solvex-kinetic-120-clone.onrender.com").origin;
        const response = await fetch(`${origin}/api/logout`, {
          headers: { authorization: `Bearer ${sid}` },
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        });
        if (response.status >= 400 && response.status !== 401) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `Remote logout failed (HTTP ${response.status}); the local session cookie was retained.`,
          });
        }
      }
      ctx.res.clearCookie("sid", { path: "/", secure: true, sameSite: "lax", maxAge: 0 });
      return { success: true } as const;
    }),
  }),
  workspace: router({
    publicStatus: publicProcedure.query(() => ({ statuses: statusCatalog, contract: "MCP and OpenAI API integrations are separate. Android ChatGPT does not auto-attach to this endpoint." })),
    snapshot: protectedProcedure.query(async ({ ctx }) => ({ projects: await db.listProjects(ctx.user.id), sessions: await db.listSessions(ctx.user.id), commands: await db.listCommands(undefined, ctx.user.id), approvals: await db.listApprovals(ctx.user.id), activity: await db.listActivity(ctx.user.id), evidence: await db.listEvidence(ctx.user.id) })),
    createProject: protectedProcedure.input(z.object({ name: z.string().min(2).max(120), rootPath: z.string().max(512).optional(), repoUrl: z.string().url().max(512).optional(), branch: z.string().max(160).default("main") })).mutation(async ({ ctx, input }) => {
      const id = nanoid(12);
      const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}-${id.slice(0, 4)}`;
      await db.createProject({ id, slug, name: input.name, rootPath: input.rootPath, repoUrl: input.repoUrl, branch: input.branch, createdBy: ctx.user.id });
      await db.insertActivity({ id: nanoid(12), projectId: id, kind: "project", title: "Project registered", detail: input.name, actorId: ctx.user.id });
      return { id, slug };
    }),
    createSession: protectedProcedure.input(z.object({ projectId: z.string().min(1) })).mutation(async ({ ctx, input }) => {
      if (!(await db.getProject(input.projectId, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
      const id = nanoid(12);
      await db.createSession({ id, projectId: input.projectId, status: "observing", createdBy: ctx.user.id });
      await db.insertActivity({ id: nanoid(12), projectId: input.projectId, sessionId: id, kind: "session", title: "Shared session opened", detail: "Human observer connected", actorId: ctx.user.id });
      return { id };
    }),
    pause: protectedProcedure.input(z.object({ id: z.string().min(1) })).mutation(async ({ ctx, input }) => { if (!(await db.getSession(input.id, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found" }); return pauseSession(input.id, ctx.user.id); }),
    resume: protectedProcedure.input(z.object({ id: z.string().min(1) })).mutation(async ({ ctx, input }) => { if (!(await db.getSession(input.id, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found" }); return resumeSession(input.id, ctx.user.id); }),
    takeControl: protectedProcedure.input(z.object({ id: z.string().min(1) })).mutation(async ({ ctx, input }) => { if (!(await db.getSession(input.id, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found" }); return takeSessionControl(input.id, ctx.user.id); }),
    handBack: protectedProcedure.input(z.object({ id: z.string().min(1) })).mutation(async ({ ctx, input }) => { if (!(await db.getSession(input.id, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found" }); return handBackSessionControl(input.id, ctx.user.id); }),
    stop: protectedProcedure.input(z.object({ id: z.string().min(1) })).mutation(async ({ ctx, input }) => { if (!(await db.getSession(input.id, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found" }); return stopSession(input.id, ctx.user.id); }),
  }),
  terminal: router({
    request: protectedProcedure.input(z.object({ projectId: z.string().min(1), sessionId: z.string().optional(), command: z.string().min(1).max(2000), cwd: z.string().max(512).optional() })).mutation(async ({ ctx, input }) => {
      if (!(await db.getProject(input.projectId, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
      if (input.sessionId && !(await db.getSession(input.sessionId, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found" });
      try { return await requestCommand({ ...input, sessionId: input.sessionId ?? (await db.getControllingSession(input.projectId, ctx.user.id))?.id, requestedBy: ctx.user.id }); }
      catch (error) { throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Command rejected" }); }
    }),
    get: protectedProcedure.input(z.object({ id: z.string().min(1) })).query(async ({ ctx, input }) => {
      const command = await db.getCommand(input.id, ctx.user.id);
      if (!command) throw new TRPCError({ code: "NOT_FOUND", message: "Command not found" });
      return command;
    }),
    interrupt: protectedProcedure.input(z.object({ id: z.string().min(1) })).mutation(async ({ ctx, input }) => {
      if (!(await db.getCommand(input.id, ctx.user.id))) throw new TRPCError({ code: "NOT_FOUND", message: "Command not found" });
      try { return await interruptCommand(input.id, ctx.user.id); }
      catch (error) { throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Interrupt rejected" }); }
    }),
  }),
  approvals: router({
    list: protectedProcedure.query(({ ctx }) => db.listApprovals(ctx.user.id)),
    decide: protectedProcedure.input(z.object({ id: z.string().min(1), decision: z.enum(["approved", "rejected"]), reason: z.string().max(500).optional() })).mutation(async ({ ctx, input }) => {
      const approvals = await db.listApprovals(ctx.user.id);
      const approval = approvals.find(item => item.id === input.id);
      if (!approval) throw new TRPCError({ code: "NOT_FOUND", message: "Approval request not found" });
      await db.updateApproval(input.id, { status: input.decision, decidedBy: ctx.user.id, reason: input.reason, decidedAt: new Date() });
      await db.insertActivity({ id: nanoid(12), projectId: approval.projectId, commandId: approval.commandId ?? undefined, kind: "approval", title: `Approval ${input.decision}`, detail: input.reason ?? approval.summary, actorId: ctx.user.id });
      if (input.decision === "approved" && approval.commandId) await executeApprovedCommand(approval.commandId, ctx.user.id);
      if (input.decision === "rejected" && approval.commandId) await db.updateCommand(approval.commandId, { status: "rejected", finishedAt: new Date() });
      return { success: true } as const;
    }),
  }),

  proof: router({
    identity: protectedProcedure.query(({ ctx }) => ({ userId: ctx.user.id, tenantRole: ctx.tenantRole ?? null })),
    problems: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        // Read-through handoff: fetch only records belonging to the independently
        // authenticated tenant, then import each .com submission idempotently.
        let upstream;
        try {
          upstream = await listEnterpriseCustomerProblems(tenantId);
        } catch (error) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Customer intake handoff from uarefake.com failed closed." });
        }
        for (const item of upstream) {
          const localId = createHash("sha256").update("solvex-terminal|" + tenantId + "|" + item.id).digest("hex").slice(0, 24);
          if (await db.getCustomerProblem(localId, tenantId)) continue;
          await db.createCustomerProblem({
            id: localId, tenantId,
            requirements: item.title + "\n\n" + item.description,
            constraints: JSON.stringify(item.constraints), desiredOutcomes: JSON.stringify([]),
            confidentialityClassification: "CONFIDENTIAL", ownerId: ctx.user.id,
            status: "REQUIREMENTS_CAPTURED",
          });
          await db.insertProofStageEvent({
            id: nanoid(12), tenantId, problemId: localId, stage: "COM_PROBLEM_IMPORTED",
            state: "PASS", actorId: ctx.user.id, source: "UAREFAKE_COM_IMPORT",
            linkedRecordId: localId, evidenceAvailable: 1,
            limitation: "Imported tenant-bound uarefake.com submission " + item.id + " (" + item.status + "); customer acceptance criteria and JIT generation remain to be completed by the customer in this terminal.",
          });
        }
        return db.listCustomerProblems(tenantId);
      }),
      create: protectedProcedure.input(z.object({
        requirements: z.string().min(20).max(12000),
        constraints: z.array(z.string().max(500)).max(40).default([]),
        desiredOutcomes: z.array(z.string().max(500)).max(40).default([]),
        confidentialityClassification: z.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).default("CONFIDENTIAL"),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        const id = nanoid(12);
        await db.createCustomerProblem({
          id, tenantId, ownerId: ctx.user.id, requirements: input.requirements,
          constraints: JSON.stringify(input.constraints), desiredOutcomes: JSON.stringify(input.desiredOutcomes),
          confidentialityClassification: input.confidentialityClassification, status: "REQUIREMENTS_CAPTURED",
        });
        await db.insertProofStageEvent({ id: nanoid(12), tenantId, problemId: id, stage: "REQUIREMENTS_CAPTURED", state: "PASS", actorId: ctx.user.id, source: "AUTHENTICATED_INTAKE", linkedRecordId: id, evidenceAvailable: 1, limitation: "Problem intake only; no solution has been generated or verified." });
        await db.insertActivity({ id: nanoid(12), kind: "proof", title: "Customer problem captured", detail: `Problem ${id} captured under authenticated tenant ownership.`, actorId: ctx.user.id });
        return { id, status: "REQUIREMENTS_CAPTURED" as const };
      }),
    }),
    criteria: router({
      list: protectedProcedure.input(z.object({ problemId: z.string().min(1) })).query(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        return db.listAcceptanceCriteria(input.problemId, tenantId);
      }),
      add: protectedProcedure.input(z.object({
        problemId: z.string().min(1), criterionText: z.string().min(5).max(2000),
        measurableTestMethod: z.string().min(5).max(2000), agreed: z.boolean().default(false),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        const prior = await db.listAcceptanceCriteria(input.problemId, tenantId);
        const version = prior.length ? Math.max(...prior.map(item => item.version)) + 1 : 1;
        const id = nanoid(12);
        await db.createAcceptanceCriterion({
          id, problemId: input.problemId, tenantId, criterionText: input.criterionText,
          measurableTestMethod: input.measurableTestMethod, version,
          agreedByActorId: input.agreed ? ctx.user.id : null, status: input.agreed ? "AGREED" : "PROPOSED",
        });
        return { id, version, status: input.agreed ? "AGREED" as const : "PROPOSED" as const };
      }),
    }),
    jobs: router({
      list: protectedProcedure.input(z.object({ problemId: z.string().min(1) })).query(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        }
        return db.listSolutionJobs(input.problemId, tenantId);
      }),
      create: protectedProcedure.input(z.object({ problemId: z.string().min(1) })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        }
        const criteria = await db.listAcceptanceCriteria(input.problemId, tenantId);
        if (criteria.length === 0 || criteria.some(item => item.status !== "AGREED" || !item.agreedByActorId)) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A solution job requires customer-agreed, measurable acceptance criteria." });
        }
        // Authenticated tenant members may create a bounded pre-purchase candidate job.
        // Customer agreement on measurable criteria is the explicit intake authorization.
        const id = nanoid(12);
        await db.createSolutionJob({
          id, tenantId, problemId: input.problemId, state: "ACCEPTANCE_CRITERIA_AGREED",
          approvalReferences: JSON.stringify([]),
        });
        await db.insertProofStageEvent({
          id: nanoid(12), tenantId, problemId: input.problemId, jobId: id,
          stage: "ACCEPTANCE_CRITERIA_AGREED", state: "PASS", actorId: ctx.user.id,
          source: "CUSTOMER_SELF_SERVICE_ACCEPTANCE", linkedRecordId: id,
          evidenceAvailable: 1, limitation: "Tenant-scoped candidate job created; production execution, independent verification, delivery, and payment remain blocked.",
        });
        return { jobId: id, state: "ACCEPTANCE_CRITERIA_AGREED" as const };
      }),
      generate: protectedProcedure.input(z.object({
        problemId: z.string().min(1), jobId: z.string().min(1),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        const problem = await db.getCustomerProblem(input.problemId, tenantId);
        const job = await db.getSolutionJob(input.jobId, tenantId, input.problemId);
        if (!problem || !job) throw new TRPCError({ code: "NOT_FOUND", message: "Tenant-owned problem or solution job not found." });
        if (job.state !== "ACCEPTANCE_CRITERIA_AGREED") {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This job has already entered artifact generation; create a new job for a new artifact version." });
        }
        const criteria = await db.listAcceptanceCriteria(input.problemId, tenantId);
        if (!criteria.length || criteria.some(item => item.status !== "AGREED" || !item.agreedByActorId)) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "All acceptance criteria must be customer-agreed before generation." });
        }
        // Generation is a self-service pre-purchase operation after explicit criteria agreement.
        const parseList = (value: string, limit: number): string[] => {
          try {
            const parsed: unknown = JSON.parse(value);
            return Array.isArray(parsed)
              ? parsed.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
                .map(item => item.trim().slice(0, 300)).slice(0, limit)
              : [];
          } catch { return []; }
        };
        const constraints = parseList(problem.constraints, 16);
        const desiredOutcomes = parseList(problem.desiredOutcomes, 12);
        const agreedCriteriaText = criteria.map((item, index) =>
          `Criterion ${index + 1}: ${item.criterionText}\nMeasurable test method: ${item.measurableTestMethod}`,
        ).join("\n\n").slice(0, 5000);
        const generationDescription = [
          problem.requirements.slice(0, 5000),
          `Constraints: ${constraints.join("; ")}`.slice(0, 1000),
          `Desired outcomes: ${desiredOutcomes.join("; ")}`.slice(0, 1000),
          `CUSTOMER-AGREED ACCEPTANCE CRITERIA\n${agreedCriteriaText}`,
        ].join("\n\n").slice(0, 12000);
        let generated;
        try {
          generated = await retrieveSolvexJitArtifact({
            title: problem.requirements.slice(0, 300),
            description: generationDescription,
            category: "customer-provided",
            tenantId,
            constraints,
            desiredOutcomes,
          });
        } catch (error) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "SOLVEX artifact generation failed closed." });
        }
        const artifact = generated.artifact;
        const actualDigest = createHash("sha256").update(artifact.source, "utf8").digest("hex");
        if (actualDigest !== artifact.sha256 || artifact.productionAuthorized !== false || !/^PRB-[a-f0-9]{24}$/.test(artifact.problemId)) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Generated artifact failed local identity, digest, or authorization validation." });
        }
        const paradoxEater = generated.engine.paradoxEater && typeof generated.engine.paradoxEater === "object"
          ? generated.engine.paradoxEater as Record<string, unknown>
          : null;
        const activatedParadoxIds = Array.isArray(paradoxEater?.activatedParadoxIds)
          ? paradoxEater.activatedParadoxIds.filter((value): value is string => typeof value === "string" && value.length > 0)
          : [];
        const activatedCount = typeof paradoxEater?.activatedCount === "number"
          ? paradoxEater.activatedCount
          : activatedParadoxIds.length;
        if (!paradoxEater || activatedCount < 1 || activatedParadoxIds.length < 1) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "PARADOX_ENGINE_NOT_EXECUTED: the existing Kinetic engine returned zero activated paradoxes; artifact generation is blocked." });
        }
        const artifactRecordId = nanoid(12);
        await db.createSolutionArtifact({
          id: artifactRecordId, jobId: input.jobId, tenantId, artifactId: artifact.artifactId,
          sha256: actualDigest, artifactSource: artifact.source,
          sourceLocation: `kinetic-problem:${artifact.problemId}`,
          generationStatus: "HASH_VERIFIED", immutableContentReference: null,
        });
        await db.insertProofStageEvent({
          id: nanoid(12), tenantId, problemId: input.problemId, jobId: input.jobId,
          stage: "PARADOX_ENGINE", state: "PASS", actorId: ctx.user.id,
          source: "KINETIC_PARADOX_EATER", linkedRecordId: input.jobId, evidenceAvailable: 1,
          limitation: JSON.stringify({
            contract: "TRACKS_EXECUTED",
            activatedParadoxIds,
            activatedCount,
            engineStatus: generated.status,
          }),
        });
        await db.updateSolutionJobState({ id: input.jobId, tenantId, problemId: input.problemId, state: "ARTIFACT_GENERATED_HASH_VERIFIED" });
        await db.insertProofStageEvent({
          id: nanoid(12), tenantId, problemId: input.problemId, jobId: input.jobId,
          stage: "GENERATED", state: "PASS", actorId: ctx.user.id, source: "KINETIC_ADAPTER",
          linkedRecordId: artifactRecordId, evidenceAvailable: 1,
          limitation: "Generated source and SHA-256 were checked and persisted. Build, agreed functional tests, runtime verification, and independent factual assessment have not been established.",
        });
        return {
          artifactRecordId, artifactId: artifact.artifactId, sha256: actualDigest,
          sourceBytes: Buffer.byteLength(artifact.source, "utf8"), generationStatus: "HASH_VERIFIED",
          engineStatus: generated.status, factualVerification: "UNVERIFIED",
          independentVerification: "UNVERIFIED", productionAuthorized: false,
        } as const;
      }),
    }),
    artifacts: router({
      list: protectedProcedure.input(z.object({ problemId: z.string().min(1), jobId: z.string().min(1) })).query(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getSolutionJob(input.jobId, tenantId, input.problemId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Tenant-owned solution job not found." });
        }
        return db.listSolutionArtifacts(input.jobId, tenantId);
      }),
      get: protectedProcedure.input(z.object({
        problemId: z.string().min(1), jobId: z.string().min(1), artifactDigest: z.string().regex(/^[a-f0-9]{64}$/i),
      })).query(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getSolutionJob(input.jobId, tenantId, input.problemId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Tenant-owned solution job not found." });
        }
        const row = await db.getSolutionArtifact(input.jobId, tenantId, input.artifactDigest.toLowerCase());
        if (!row || typeof row.artifactSource !== "string") throw new TRPCError({ code: "NOT_FOUND", message: "Persisted artifact not found." });
        const actual = createHash("sha256").update(row.artifactSource, "utf8").digest("hex");
        if (actual !== row.sha256) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Persisted artifact content failed its SHA-256 integrity check." });
        // Generated source is never returned to the browser; execution retrieves it server-side.
        return { artifactId: row.artifactId, sha256: row.sha256, sourceBytes: Buffer.byteLength(row.artifactSource, "utf8"), generationStatus: row.generationStatus, productionAuthorized: false as const };
      }),
    }),
    testRuns: router({
      list: protectedProcedure.input(z.object({ problemId: z.string().min(1), jobId: z.string().min(1) })).query(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getSolutionJob(input.jobId, tenantId, input.problemId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Tenant-owned solution job not found." });
        }
        return db.listProofTestRuns(input.jobId, tenantId);
      }),
      executeValidator: protectedProcedure.input(z.object({
        problemId: z.string().min(1), jobId: z.string().min(1),
        artifactDigest: z.string().regex(/^[a-f0-9]{64}$/i),
        record: z.record(z.string().min(1).max(120), z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()]))
          .refine(value => Object.keys(value).length > 0 && Object.keys(value).length <= 40, "Test record must contain 1–40 bounded fields."),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getSolutionJob(input.jobId, tenantId, input.problemId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Tenant-owned solution job not found." });
        }
        const digest = input.artifactDigest.toLowerCase();
        const artifactRow = await db.getSolutionArtifact(input.jobId, tenantId, digest);
        if (!artifactRow || typeof artifactRow.artifactSource !== "string") {
          throw new TRPCError({ code: "NOT_FOUND", message: "Digest-bound artifact content not found." });
        }
        // Exact-digest, tenant-scoped validator execution is available before purchase;
        // it is not production execution or release authorization.
        const actualDigest = createHash("sha256").update(artifactRow.artifactSource, "utf8").digest("hex");
        if (actualDigest !== digest) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Persisted artifact content failed its SHA-256 integrity check; execution blocked." });
        const artifact: SolvexJitArtifact = {
          artifactId: artifactRow.artifactId, problemId: String(artifactRow.sourceLocation ?? "").replace(/^kinetic-problem:/, ""),
          sha256: digest, source: artifactRow.artifactSource, productionAuthorized: false,
        };
        let execution: Record<string, unknown>;
        try {
          execution = await executeSolvexJitArtifact({ artifact, record: input.record });
        } catch (error) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Exact-artifact execution failed closed." });
        }
        if (execution.state !== "EXECUTED" || execution.artifactSha256 !== digest || !["PASS", "FAIL"].includes(String(execution.testOutcome))) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Kinetic did not return a digest-bound validator execution receipt." });
        }
        const result = String(execution.testOutcome);
        const testRunId = nanoid(12);
        await db.createProofTestRun({
          id: testRunId, jobId: input.jobId, tenantId, artifactDigest: digest,
          testType: "GENERATED_VALIDATOR_CONTRACT", runnerReference: "SOLVEX_KINETIC_JIT_EXECUTE",
          result, logsReference: JSON.stringify({
            state: execution.state, missing: execution.missing,
            executionBoundary: execution.executionBoundary,
            factualVerification: execution.factualVerification,
            independentVerification: execution.independentVerification,
          }),
        });
        await db.insertProofStageEvent({
          id: nanoid(12), tenantId, problemId: input.problemId, jobId: input.jobId,
          stage: "ARTIFACT_EXECUTION", state: result, actorId: ctx.user.id,
          source: "DIGEST_BOUND_KINETIC_EXECUTION", linkedRecordId: testRunId, evidenceAvailable: 1,
          limitation: "Restricted generated-validator contract test only. This does not establish customer acceptance-criteria testing, a production runtime, or independent factual verification.",
        });
        return {
          testRunId, artifactDigest: digest, testType: "GENERATED_VALIDATOR_CONTRACT",
          result, missing: Array.isArray(execution.missing) ? execution.missing : [],
          executionBoundary: execution.executionBoundary,
          factualVerification: "UNVERIFIED", independentVerification: "UNVERIFIED",
          productionAuthorized: false, delivery: "BLOCKED",
        } as const;
      }),
    }),
    approvals: router({
      list: protectedProcedure.input(z.object({ problemId: z.string().min(1).optional() }).optional()).query(async ({ ctx, input }) => {
        if (!ctx.user.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        return db.listProofOperationApprovals(ctx.user.tenantId, input?.problemId);
      }),
      request: protectedProcedure.input(z.object({
        problemId: z.string().min(1), jobId: z.string().min(1).nullable().default(null),
        artifactDigest: z.string().regex(/^[a-f0-9]{64}$/i).nullable().default(null),
        approvalType: z.enum(["EXTERNAL_INTEGRATION_TESTS", "CUSTOMER_DEMONSTRATION", "DELIVERY_APPROVAL"]),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        const needsArtifact = ["EXTERNAL_INTEGRATION_TESTS", "CUSTOMER_DEMONSTRATION", "DELIVERY_APPROVAL"].includes(input.approvalType);
        if (!input.jobId || (needsArtifact && !input.artifactDigest)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Approval requires the exact operation scope; broad session approvals are not accepted." });
        }
        if (!(await db.getSolutionJob(input.jobId, tenantId, input.problemId))) throw new TRPCError({ code: "NOT_FOUND", message: "Solution job not found." });
        if (input.artifactDigest && !(await db.getSolutionArtifact(input.jobId, tenantId, input.artifactDigest))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Artifact digest is not registered to this tenant job." });
        }
        const id = nanoid(12);
        await db.createProofOperationApproval({
          id, tenantId, problemId: input.problemId, jobId: input.jobId,
          artifactDigest: input.artifactDigest, approvalType: input.approvalType,
          requestedBy: ctx.user.id, status: "PENDING",
        });
        return { id, status: "PENDING" as const };
      }),
      decide: protectedProcedure.input(z.object({
        id: z.string().min(1), decision: z.enum(["APPROVED", "REJECTED"]), reason: z.string().min(3).max(1000),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !["OWNER", "ADMIN"].includes(ctx.tenantRole ?? "")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "An active tenant OWNER or ADMIN membership is required to decide protected approvals." });
        }
        const rows = await db.listProofOperationApprovals(tenantId);
        const approval = rows.find(item => item.id === input.id);
        if (!approval) throw new TRPCError({ code: "NOT_FOUND", message: "Approval not found." });
        if (approval.requestedBy === ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "The requester cannot approve their own protected operation." });
        }
        if (approval.approvalType === "DELIVERY_APPROVAL" && !["OWNER", "ADMIN"].includes(ctx.user.tenantRole ?? "")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Delivery approval requires an OWNER or ADMIN tenant membership." });
        }
        await db.decideProofOperationApproval({ id: input.id, tenantId, decidedBy: ctx.user.id, status: input.decision, reason: input.reason });
        return { id: input.id, status: input.decision };
      }),
    }),
    status: protectedProcedure.input(z.object({ problemId: z.string().min(1) })).query(async ({ ctx, input }) => {
      const tenantId = ctx.user.tenantId;
      if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
      return db.listProofStageEvents(input.problemId, tenantId);
    }),
  }),
  activity: router({ list: protectedProcedure.query(({ ctx }) => db.listActivity(ctx.user.id)) }),
  capabilities: router({ requiresApproval: publicProcedure.input(z.object({ command: z.string() })).query(({ input }) => ({ requiresApproval: requiresApproval(input.command) })) }),
});

export type AppRouter = typeof appRouter;
