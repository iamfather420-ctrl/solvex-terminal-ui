import "dotenv/config";
import express, { type Request, type Response } from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { authenticateSolvexRequest } from "./context";
import { subscribe, interruptCommand, requestCommand } from "../terminal";
import * as db from "../db";
import { nanoid } from "nanoid";
import { registerStorageProxy } from "./storageProxy";
import { isUsableChatCompletion } from "../openaiResponse";
import { executeSolvexJitArtifact, getEnterpriseCustomerSolutionJob, inspectSolvexReadiness, listEnterpriseCustomerProblems, retrieveSolvexEvidence, retrieveSolvexJitArtifact, runSolvexVerification, startEnterpriseCustomerTrial } from "../solvexAdapter";

async function authenticate(req: Request) {
  const user = await authenticateSolvexRequest(req);
  if (!user) throw new Error("A valid SOLVEX tenant session is required");
  return user;
}

function jsonRpc(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function jsonRpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function mcpHandler(req: Request, res: Response) {
  const expected = process.env.MCP_BEARER_TOKEN?.trim();
  const supplied = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
  if (!expected || supplied !== expected) return res.status(401).json({ error: "MCP bearer authentication is not configured or is invalid" });
  const body = req.body as { id?: unknown; method?: string; params?: any };
  const id = body.id ?? null;
  try {
    if (body.method === "initialize") return res.json(jsonRpc(id, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "shared-workspace", version: "0.1.0" } }));
    if (body.method === "notifications/initialized") return res.status(202).end();
    if (body.method === "tools/list") return res.json(jsonRpc(id, { tools: [
      { name: "workspace_status", description: "Read capability state without exposing secrets.", inputSchema: { type: "object", properties: {} } },
      { name: "projects_list", description: "List registered projects.", inputSchema: { type: "object", properties: {} } },
      { name: "terminal_request", description: "Request a guarded command in a configured project workspace.", inputSchema: { type: "object", required: ["projectId", "command"], properties: { projectId: { type: "string" }, command: { type: "string" }, cwd: { type: "string" } } } },
      { name: "terminal_interrupt", description: "Interrupt a running command.", inputSchema: { type: "object", required: ["commandId"], properties: { commandId: { type: "string" } } } },
      { name: "activity_list", description: "Read the append-only activity trail.", inputSchema: { type: "object", properties: { projectId: { type: "string" } } } },
      { name: "solvex_readiness", description: "Inspect the real SOLVEX Kinetic readiness endpoint.", inputSchema: { type: "object", properties: {} } },
      { name: "solvex_retrieve_jit", description: "Request an existing SOLVEX-generated JIT artifact and verify its returned SHA-256.", inputSchema: { type: "object", required: ["title", "description"], properties: { title: { type: "string" }, description: { type: "string" }, category: { type: "string" }, tenantId: { type: "string" } } } },
      { name: "solvex_execute_jit", description: "Execute an exact retrieved SOLVEX JIT artifact through the protected Full-Build validator.", inputSchema: { type: "object", required: ["artifact", "record"], properties: { artifact: { type: "object" }, record: { type: "object" } } } },
      { name: "solvex_verify", description: "Invoke the real protected SOLVEX Kinetic verification path and bind its artifact digest.", inputSchema: { type: "object", required: ["title", "description", "expectedArtifactSha256"], properties: { title: { type: "string" }, description: { type: "string" }, category: { type: "string" }, tenantId: { type: "string" }, expectedArtifactSha256: { type: "string" } } } },
      { name: "solvex_evidence", description: "Retrieve the real SOLVEX evidence receipt for a generated problem ID.", inputSchema: { type: "object", required: ["problemId"], properties: { problemId: { type: "string" } } } },
    ] }));
    if (body.method !== "tools/call") return res.json(jsonRpcError(id, -32601, "Method not found"));
    const name = body.params?.name as string;
    const args = body.params?.arguments ?? {};
    if (name === "workspace_status") return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify({ runner: process.env.WORKSPACE_ROOT ? "configured" : "waiting", browser: "blocked", androidChatGPTDirectMcp: false }) }] }));
    const owner = process.env.MANUS_OWNER_OPEN_ID ? await db.getUserByOpenId(process.env.MANUS_OWNER_OPEN_ID) : undefined;
    const actorId = owner?.id ?? 0;
    if (name === "projects_list") return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(await db.listProjects(actorId)) }] }));
    if (name === "terminal_request") {
      const result = await requestCommand({ projectId: String(args.projectId), command: String(args.command), cwd: args.cwd ? String(args.cwd) : ".", requestedBy: actorId });
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    if (name === "terminal_interrupt") {
      const result = await interruptCommand(String(args.commandId), actorId);
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    if (name === "activity_list") return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(await db.listActivity(actorId, args.projectId ? String(args.projectId) : undefined)) }] }));
    if (name === "solvex_readiness") {
      const result = await inspectSolvexReadiness();
      await db.insertActivity({ id: nanoid(12), kind: "integration", title: "SOLVEX readiness inspected", detail: "Read the configured SOLVEX readiness endpoint", actorId });
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    if (name === "solvex_retrieve_jit") {
      const result = await retrieveSolvexJitArtifact({ title: String(args.title), description: String(args.description), category: args.category ? String(args.category) : undefined, tenantId: args.tenantId ? String(args.tenantId) : undefined });
      await db.insertActivity({ id: nanoid(12), kind: "integration", title: "SOLVEX JIT artifact retrieved", detail: `Artifact ${result.artifact.artifactId} retrieved with verified SHA-256 ${result.artifact.sha256}`, actorId });
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    if (name === "solvex_execute_jit") {
      const result = await executeSolvexJitArtifact({ artifact: args.artifact, record: args.record });
      await db.insertActivity({ id: nanoid(12), kind: "integration", title: "SOLVEX JIT artifact executed", detail: `Exact artifact execution completed for SHA-256 ${String(result.artifactSha256)}`, actorId });
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    if (name === "solvex_verify") {
      const result = await runSolvexVerification({ title: String(args.title), description: String(args.description), category: args.category ? String(args.category) : undefined, tenantId: args.tenantId ? String(args.tenantId) : undefined, expectedArtifactSha256: String(args.expectedArtifactSha256) });
      await db.insertActivity({ id: nanoid(12), kind: "integration", title: "SOLVEX verification pipeline invoked", detail: `Verification bound to artifact SHA-256 ${String((result.artifactBinding as { actualSha256?: string }).actualSha256 ?? "unknown")}`, actorId });
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    if (name === "solvex_evidence") {
      const result = await retrieveSolvexEvidence(String(args.problemId));
      await db.insertActivity({ id: nanoid(12), kind: "integration", title: "SOLVEX evidence retrieved", detail: `Evidence receipt retrieved for ${String(args.problemId)}`, actorId });
      return res.json(jsonRpc(id, { content: [{ type: "text", text: JSON.stringify(result) }] }));
    }
    return res.json(jsonRpcError(id, -32602, "Unknown tool"));
  } catch (error) {
    return res.json(jsonRpcError(id, -32000, error instanceof Error ? error.message : "MCP operation failed"));
  }
}

async function agentHandler(req: Request, res: Response) {
  let user: Awaited<ReturnType<typeof authenticate>>;
  try {
    user = await authenticate(req);
  } catch { return res.status(401).json({ error: "Sign in is required for the standalone agent endpoint" }); }
  const operation = typeof req.body?.solvexOperation === "string" ? req.body.solvexOperation : "";
  if (operation) {
    if (operation !== "readiness" && user.role !== "admin") {
      return res.status(403).json({ error: "SOLVEX operator access is required for this operation." });
    }
    try {
      let result: unknown;
      if (operation === "readiness") result = await inspectSolvexReadiness();
      else if (operation === "retrieve_jit") result = await retrieveSolvexJitArtifact(req.body?.input ?? {});
      else if (operation === "execute_jit") result = await executeSolvexJitArtifact(req.body?.input ?? {});
      else if (operation === "verify") result = await runSolvexVerification(req.body?.input ?? {});
      else if (operation === "evidence") result = await retrieveSolvexEvidence(String(req.body?.problemId ?? ""));
      else return res.status(400).json({ error: "Unknown solvexOperation" });
      await db.insertActivity({ id: nanoid(12), kind: "integration", title: `SOLVEX agent operation: ${operation}`, detail: "Authenticated SOLVEX adapter operation completed", actorId: user.id });
      return res.json({ path: "solvex-adapter", operation, result });
    } catch (error) {
      return res.status(502).json({ error: "SOLVEX operation failed", detail: error instanceof Error ? error.message : "SOLVEX adapter failed" });
    }
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return res.status(503).json({ error: "OpenAI API agent is not configured. Add a server-side OPENAI_API_KEY secret." });
  const instruction = typeof req.body?.instruction === "string" ? req.body.instruction.trim() : "";
  if (!instruction) return res.status(400).json({ error: "instruction is required" });
  const base = (process.env.OPENAI_API_BASE || "https://api.openai.com/v1").replace(/\/$/, "");
  const response = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", messages: [{ role: "system", content: "You are the UAREFAKE SOLVEX Terminal agent. Be explicit about what is configured, never claim Android ChatGPT has direct MCP connectivity, and never issue destructive commands without a human approval record." }, { role: "user", content: instruction }], temperature: 0.2 }) });
  const payload = await response.json();
  if (!isUsableChatCompletion(response.ok, payload)) return res.status(response.ok ? 502 : response.status).json({ error: "OpenAI request failed", detail: payload?.error?.message ?? "Provider returned no usable completion" });
  await db.insertActivity({ id: nanoid(12), kind: "agent", title: "Standalone OpenAI agent response", detail: instruction.slice(0, 500), actorId: 0 });
  return res.json({ path: "openai-api", provider: "OpenAI-compatible chat completions", response: payload });
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "shared-workspace", runner: process.env.WORKSPACE_ROOT ? "configured" : "waiting" }));
  app.get("/api/platform/config.js", (_req, res) => res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript()));
  registerStorageProxy(app);
  // Enterprise customer UI bridge: authenticate the browser session here, then use
  // the server-held service credential for tenant-scoped Kinetic operations.
  app.get("/api/enterprise/problems", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    let user;
    try { user = await authenticateSolvexRequest(req); }
    catch { return res.status(503).json({ state: "TENANT_SESSION_UNAVAILABLE" }); }
    if (!user) return res.status(401).json({ state: "AUTHORIZATION_REQUIRED" });
    try {
      const problems = await listEnterpriseCustomerProblems(String(user.tenantId ?? ""));
      return res.status(200).json({ state: "TENANT_SCOPED_READ", count: problems.length, problems });
    } catch (error) {
      return res.status(502).json({ state: "ENTERPRISE_PROBLEM_READ_BLOCKED", detail: error instanceof Error ? error.message : "Problem readback failed." });
    }
  });
  app.get("/api/enterprise/solution-jobs/:jobId", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    let user;
    try { user = await authenticateSolvexRequest(req); }
    catch { return res.status(503).json({ state: "TENANT_SESSION_UNAVAILABLE" }); }
    if (!user) return res.status(401).json({ state: "AUTHORIZATION_REQUIRED" });
    try {
      const job = await getEnterpriseCustomerSolutionJob(String(user.tenantId ?? ""), req.params.jobId);
      return res.status(200).json({ state: "TENANT_SCOPED_SOLUTION_JOB", job });
    } catch (error) {
      return res.status(502).json({ state: "SOLUTION_JOB_READBACK_BLOCKED", detail: error instanceof Error ? error.message : "Job readback failed." });
    }
  });
  app.post("/api/enterprise/problems/:problemId/customer-trial", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    let user;
    try { user = await authenticateSolvexRequest(req); }
    catch { return res.status(503).json({ state: "TENANT_SESSION_UNAVAILABLE" }); }
    if (!user) return res.status(401).json({ state: "AUTHORIZATION_REQUIRED" });
    const userId = (req as Request & { tenantUserId?: string }).tenantUserId;
    if (!userId) return res.status(401).json({ state: "VERIFIED_TENANT_USER_REQUIRED" });
    try {
      const result = await startEnterpriseCustomerTrial({
        problemId: req.params.problemId,
        tenantId: String(user.tenantId ?? ""),
        userId,
      });
      return res.status(200).json(result);
    } catch (error) {
      return res.status(502).json({ state: "CUSTOMER_TRIAL_NOT_CONFIRMED", detail: error instanceof Error ? error.message : "Customer trial dispatch failed." });
    }
  });

  app.get("/api/terminal/stream/:id", async (req, res) => {
    let user: Awaited<ReturnType<typeof authenticate>>;
    try { user = await authenticate(req); } catch { return res.status(401).end(); }
    const command = await db.getCommand(req.params.id, user.id);
    if (!command) return res.status(404).end();
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    res.write(`event: snapshot\ndata: ${JSON.stringify({ output: command.output, status: command.status })}\n\n`);
    const unsubscribe = subscribe(command.id, event => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
    const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 15000);
    req.on("close", () => { clearInterval(heartbeat); unsubscribe(); });
  });
  app.post("/api/terminal/:id/interrupt", async (req, res) => {
    try { const user = await authenticate(req); const command = await db.getCommand(req.params.id, user.id); if (!command) return res.status(404).json({ error: "Command not found" }); return res.json(await interruptCommand(req.params.id, user.id)); }
    catch (error) { return res.status(401).json({ error: error instanceof Error ? error.message : "Interrupt rejected" }); }
  });
  app.post("/api/mcp", mcpHandler);
  app.post("/api/agent/run", agentHandler);
  registerOAuthRoutes(app);
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  return app;
}
