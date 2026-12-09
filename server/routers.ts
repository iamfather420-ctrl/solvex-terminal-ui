
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { nanoid } from "nanoid";
import * as db from "./db";
import * as proofDb from "./proofDb";
import { requiresApproval, requestCommand, executeApprovedCommand, interruptCommand, pauseSession, resumeSession, takeSessionControl, handBackSessionControl, stopSession, runnerStatus } from "./terminal";

const statusCatalog = {
  database: { state: "live", label: "Managed database", detail: "Persistent control-plane records are available." },
  runner: runnerStatus(),
  browser: { state: "blocked", label: "Browser automation", detail: "Attach an authorized browser runner to enable this capability." },
  github: { state: "waiting", label: "Repository access", detail: "Connect an authorized GitHub credential before cloning or pushing." },
  mcp: { state: process.env.MCP_BEARER_TOKEN ? "configured" : "waiting", label: "Remote MCP", detail: process.env.MCP_BEARER_TOKEN ? "Bearer-authenticated endpoint is configured." : "Set MCP_BEARER_TOKEN to enable the remote bridge." },
  openai: { state: process.env.OPENAI_API_KEY ? "configured" : "waiting", label: "OpenAI API agent", detail: process.env.OPENAI_API_KEY ? "Server-side API credential is available." : "Set an OpenAI API secret to enable the standalone agent path." },
} as const;

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      const sid = (ctx.req.headers.cookie ?? "").split(";").map(part => part.trim()).find(part => part.startsWith("sid="))?.slice(4);
      if (sid && /^[a-f0-9]{64}$/.test(sid)) {
                const origin = (process.env.SOLVEX_AUTH_ORIGIN || "https://solvex-kinetic-120-clone.onrender.com").replace(/\/+$/, "");
        try { await fetch(`${origin}/api/logout`, { headers: { authorization: `Bearer ${sid}` }, redirect: "manual", signal: AbortSignal.timeout(8000) }); } catch { /* clear local cookie even if remote logout is unavailable */ }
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
    problems: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        if (!ctx.user.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        return db.listCustomerProblems(ctx.user.tenantId);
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
    approvals: router({
      list: protectedProcedure.input(z.object({ problemId: z.string().min(1).optional() }).optional()).query(async ({ ctx, input }) => {
        if (!ctx.user.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        return db.listProofOperationApprovals(ctx.user.tenantId, input?.problemId);
      }),
      request: protectedProcedure.input(z.object({
        problemId: z.string().min(1), jobId: z.string().min(1).nullable().default(null),
        artifactDigest: z.string().regex(/^[a-f0-9]{64}$/i).nullable().default(null),
        approvalType: z.enum(["REQUIREMENTS_SUBMISSION", "ARTIFACT_GENERATION", "SANDBOX_EXECUTION", "EXTERNAL_INTEGRATION_TESTS", "CUSTOMER_DEMONSTRATION", "DELIVERY_APPROVAL"]),
      })).mutation(async ({ ctx, input }) => {
        const tenantId = ctx.user.tenantId;
        if (!tenantId || !(await db.getCustomerProblem(input.problemId, tenantId))) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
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
        if (!tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "A verified tenant membership is required." });
        const rows = await db.listProofOperationApprovals(tenantId);
        const approval = rows.find(item => item.id === input.id);
        if (!approval) throw new TRPCError({ code: "NOT_FOUND", message: "Approval not found." });
        if (approval.requestedBy === ctx.user.id && approval.approvalType === "DELIVERY_APPROVAL") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Delivery approval requires a different authorized reviewer." });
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
  proof: router({
    createProblem: protectedProcedure.input(z.object({
      title: z.string().min(3).max(300),
      requirements: z.string().min(20).max(20000),
      constraints: z.string().max(12000).default(""),
      desiredOutcomes: z.string().max(12000).default(""),
      confidentialityClassification: z.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).default("INTERNAL"),
      acceptanceCriteria: z.array(z.object({
        criterionText: z.string().min(5).max(3000),
        measurableTestMethod: z.string().min(5).max(3000),
      })).max(30).default([]),
    })).mutation(async ({ ctx, input }) => {
      if (!ctx.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "Verified tenant membership is required." });
      try {
        return await proofDb.createCustomerProblem({
          ...input, tenantId: ctx.tenantId, ownerId: ctx.user.id,
          criteria: input.acceptanceCriteria,
        });
      } catch (error) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Proof intake blocked." });
      }
    }),
    listProblems: protectedProcedure.query(async ({ ctx }) => {
      if (!ctx.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "Verified tenant membership is required." });
      return proofDb.listCustomerProblems(ctx.tenantId, ctx.user.id);
    }),
    stageEvents: protectedProcedure.input(z.object({ problemId: z.string().min(1) })).query(async ({ ctx, input }) => {
      if (!ctx.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "Verified tenant membership is required." });
      const problems = await proofDb.listCustomerProblems(ctx.tenantId, ctx.user.id);
      if (!problems.some(problem => problem.id === input.problemId)) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
      return proofDb.listProofStageEvents(ctx.tenantId, input.problemId);
    }),
    requestApproval: protectedProcedure.input(z.object({
      problemId: z.string().min(1), jobId: z.string().min(1), artifactDigest: z.string().regex(/^[a-f0-9]{64}$/i).nullable(),
      approvalType: z.enum(["REQUIREMENTS_SUBMISSION", "ARTIFACT_GENERATION", "SANDBOX_EXECUTION", "EXTERNAL_INTEGRATION_TESTS", "CUSTOMER_DEMONSTRATION", "DELIVERY_APPROVAL"]),
    })).mutation(async ({ ctx, input }) => {
      if (!ctx.tenantId) throw new TRPCError({ code: "FORBIDDEN", message: "Verified tenant membership is required." });
      try { return await proofDb.requestProofApproval({ ...input, tenantId: ctx.tenantId, requestedBy: ctx.user.id }); }
      catch (error) { throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Approval request blocked." }); }
    }),
    decideApproval: protectedProcedure.input(z.object({
      id: z.string().min(1), decision: z.enum(["APPROVED", "REJECTED"]), reason: z.string().min(3).max(1000),
    })).mutation(async ({ ctx, input }) => {
      if (!ctx.tenantId || !["OWNER", "ADMIN"].includes(ctx.tenantRole ?? "")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "An active tenant OWNER or ADMIN membership is required." });
      }
      try { return await proofDb.decideProofApproval({ ...input, tenantId: ctx.tenantId, reviewerId: ctx.user.id }); }
      catch (error) { throw new TRPCError({ code: "PRECONDITION_FAILED", message: error instanceof Error ? error.message : "Approval decision blocked." }); }
    }),
  }),
  activity: router({ list: protectedProcedure.query(({ ctx }) => db.listActivity(ctx.user.id)) }),
  capabilities: router({ requiresApproval: publicProcedure.input(z.object({ command: z.string() })).query(({ input }) => ({ requiresApproval: requiresApproval(input.command) })) }),
});

export type AppRouter = typeof appRouter;
