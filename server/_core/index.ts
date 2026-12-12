import "dotenv/config";
import express, { type Request, type Response } from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { authenticateSolvexRequest } from "./context";
import { subscribe, interruptCommand, requestCommand } from "../terminal";
import * as db from "../db";
import { nanoid } from "nanoid";
import { runOpenAIIntegrationTest } from "../openaiIntegrationTest";
import { runLlmIntegrationSuite } from "../llmIntegrationSuite";
import { registerStorageProxy } from "./storageProxy";
import { isUsableChatCompletion } from "../openaiResponse";
import { executeSolvexJitArtifact, inspectSolvexReadiness, retrieveSolvexEvidence, retrieveSolvexJitArtifact, runSolvexVerification } from "../solvexAdapter";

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

const SOLVEX_AUTH_PATHS = new Set(["/api/login", "/api/callback", "/api/logout", "/api/auth/tenant-session"]);
const SOLVEX_KINETIC_HOST = "solvex-kinetic-120-clone.onrender.com";
const SOLVEX_PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space", "uarefake.com", "www.uarefake.com"]);
const NEON_AUTH_HOST_SUFFIX = ".neonauth.c-4.us-east-2.aws.neon.tech";

/** Keep browser redirects on SOLVEX's public hosts or the configured Neon Auth provider.
 * Render is an upstream transport only; its hostname must never reach the browser.
 */
function browserFacingAuthLocation(value: string): string | null {
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const path = `${url.pathname}${url.search}`;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (host === SOLVEX_KINETIC_HOST || SOLVEX_PUBLIC_HOSTS.has(host)) return path;
  if (host.endsWith(NEON_AUTH_HOST_SUFFIX) && host !== NEON_AUTH_HOST_SUFFIX.slice(1)) return url.toString();
  return null;
}

/** Same-origin browser auth gateway. Kinetic remains authoritative for OIDC and tenant sessions. */
async function proxySolvexAuth(req: Request, res: Response) {
  const path = req.path;
  if (!SOLVEX_AUTH_PATHS.has(path)) return res.status(404).json({ state: "AUTH_ROUTE_NOT_FOUND" });
  let base: URL;
  try {
    base = new URL(process.env.SOLVEX_KINETIC_URL || "https://solvex-kinetic-120-clone.onrender.com");
  } catch {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  if (base.protocol !== "https:" || base.hostname.toLowerCase() !== SOLVEX_KINETIC_HOST || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }

  const target = new URL(path + (req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : ""), base);
  const headers = new Headers({ accept: req.headers.accept || "application/json" });
  for (const name of ["cookie", "authorization", "user-agent", "x-request-id", "x-correlation-id"]) {
    const value = req.headers[name];
    if (typeof value === "string" && value) headers.set(name, value);
  }
  const incomingHost = (req.headers.host || "").split(",")[0].trim().toLowerCase();
  if (SOLVEX_PUBLIC_HOSTS.has(incomingHost)) headers.set("x-forwarded-host", incomingHost);
  headers.set("x-forwarded-proto", "https");

  try {
    const upstream = await fetch(target, { method: req.method, headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(65000) });
    res.status(upstream.status);
    const location = upstream.headers.get("location");
    if (location) {
      const safeLocation = browserFacingAuthLocation(location);
      if (!safeLocation) {
        return res.status(502).set("Cache-Control", "no-store").json({ state: "UNTRUSTED_AUTH_REDIRECT" });
      }
      res.setHeader("location", safeLocation);
    }
    for (const name of ["content-type", "cache-control", "pragma", "vary", "www-authenticate", "retry-after", "expires", "etag"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    const getSetCookie = (upstream.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const cookies = getSetCookie?.call(upstream.headers);
    if (cookies?.length) res.setHeader("set-cookie", cookies);
    else {
      const combined = upstream.headers.get("set-cookie");
      if (combined) res.setHeader("set-cookie", combined.split(/,(?=\s*[A-Za-z0-9!#$%&'*+.^_|~-]+=)/));
    }
    if (!upstream.headers.has("cache-control")) res.setHeader("Cache-Control", "no-store");
    if (req.method === "HEAD" || upstream.status === 204 || upstream.status === 304) return res.end();
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("[SOLVEX-AUTH-GATEWAY] upstream request failed", { method: req.method, path, error: error instanceof Error ? error.message : "unknown" });
    if (!res.headersSent) return res.status(502).set("Cache-Control", "no-store").json({ state: "KINETIC_AUTH_UPSTREAM_UNAVAILABLE" });
  }
}

/** Same-origin enterprise API gateway for the Render-hosted .space terminal.
 * Kinetic remains authoritative for tenant identity, persistence, and execution.
 * Never return the upstream HTML fallback as if it were an API response.
 */
async function proxySolvexEnterprise(req: Request, res: Response) {
  const incomingHost = (req.headers.host || "").split(",")[0].trim().toLowerCase();
  if (!SOLVEX_PUBLIC_HOSTS.has(incomingHost)) {
    return res.status(400).set("Cache-Control", "no-store").json({ state: "UNTRUSTED_PUBLIC_HOST" });
  }
  let base: URL;
  try {
    base = new URL(process.env.SOLVEX_KINETIC_URL || "https://solvex-kinetic-120-clone.onrender.com");
  } catch {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  if (base.protocol !== "https:" || base.hostname.toLowerCase() !== SOLVEX_KINETIC_HOST || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  const path = req.originalUrl.split("?")[0];
  if (!path.startsWith("/api/enterprise/")) {
    return res.status(404).set("Cache-Control", "no-store").json({ state: "ENTERPRISE_ROUTE_NOT_FOUND" });
  }
  const target = new URL(req.originalUrl, base);
  const headers = new Headers({ accept: req.headers.accept || "application/json" });
  for (const name of ["content-type", "cookie", "authorization", "origin", "user-agent", "x-request-id", "x-correlation-id"]) {
    const value = req.headers[name];
    if (typeof value === "string" && value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", incomingHost);
  headers.set("x-forwarded-proto", "https");
  let body: BodyInit | undefined;
  if (!["GET", "HEAD"].includes(req.method.toUpperCase()) && req.body !== undefined) {
    body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  try {
    const upstream = await fetch(target, {
      method: req.method, headers, body, redirect: "manual", cache: "no-store",
      signal: AbortSignal.timeout(70_000),
    });
    res.status(upstream.status);
    for (const name of ["content-type", "cache-control", "pragma", "vary", "www-authenticate", "retry-after", "expires", "etag", "location"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    const getSetCookie = (upstream.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const cookies = getSetCookie?.call(upstream.headers);
    if (cookies?.length) res.setHeader("set-cookie", cookies);
    else {
      const combined = upstream.headers.get("set-cookie");
      if (combined) res.setHeader("set-cookie", combined.split(/,(?=\\s*[A-Za-z0-9!#$%&'*+.^_|~-]+=)/));
    }
    if (!upstream.headers.has("cache-control")) res.setHeader("Cache-Control", "no-store");
    res.setHeader("x-solvex-gateway", "enterprise-render");
    if (req.method === "HEAD" || upstream.status === 204 || upstream.status === 304) return res.end();
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("[SOLVEX-ENTERPRISE-GATEWAY] upstream request failed", {
      method: req.method, path, error: error instanceof Error ? error.message : "unknown",
    });
    if (!res.headersSent) return res.status(502).set("Cache-Control", "no-store").json({
      state: "ENTERPRISE_UPSTREAM_UNAVAILABLE",
      message: "The SOLVEX enterprise service did not return a response. Retry shortly.",
    });
  }
}

/** Same-origin guest preview gateway. Neon Auth guest JWT is forwarded to Kinetic;
 * tenant identity and artifact selection remain server-derived in Kinetic.
 */
async function proxyGuestPreview(req: Request, res: Response) {
  const incomingHost = (req.headers.host || "").split(",")[0].trim().toLowerCase();
  if (!new Set(["uarefake.space", "www.uarefake.space"]).has(incomingHost)) {
    return res.status(400).set("Cache-Control", "no-store").json({ state: "UNTRUSTED_GUEST_PREVIEW_HOST" });
  }
  if (req.method !== "POST") return res.status(405).set("Allow", "POST").set("Cache-Control", "no-store").json({ state: "GUEST_PREVIEW_METHOD_NOT_ALLOWED" });
  let base: URL;
  try {
    base = new URL(process.env.SOLVEX_KINETIC_URL || "https://solvex-kinetic-120-clone.onrender.com");
  } catch {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  if (base.protocol !== "https:" || base.hostname.toLowerCase() !== SOLVEX_KINETIC_HOST ||
      base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  const incoming = new URL(req.originalUrl, "https://uarefake.space");
  const suffix = incoming.pathname.replace(/^\/api\/guest-preview/, "");
  if (!/^\/sessions(?:\/[0-9a-f-]{36}\/runs)?$/i.test(suffix)) {
    return res.status(404).set("Cache-Control", "no-store").json({ state: "GUEST_PREVIEW_ROUTE_NOT_FOUND" });
  }
  const body = req.body === undefined ? "{}" : JSON.stringify(req.body);
  if (Buffer.byteLength(body, "utf8") > 64 * 1024) {
    return res.status(413).set("Cache-Control", "no-store").json({ state: "GUEST_PREVIEW_REQUEST_TOO_LARGE" });
  }
  const headers = new Headers({ accept: "application/json", "content-type": "application/json" });
  const authorization = req.headers.authorization;
  if (typeof authorization === "string" && authorization) headers.set("authorization", authorization);
  for (const name of ["x-request-id", "x-correlation-id"]) {
    const value = req.headers[name];
    if (typeof value === "string" && value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", incomingHost);
  headers.set("x-forwarded-proto", "https");
  try {
    const target = new URL(`/kinetic/guest-preview${suffix}${incoming.search}`, base);
    const upstream = await fetch(target, {
      method: "POST", headers, body, redirect: "manual", cache: "no-store",
      signal: AbortSignal.timeout(70_000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(502).set("Cache-Control", "no-store").json({ state: "UNEXPECTED_GUEST_PREVIEW_REDIRECT" });
    }
    res.status(upstream.status);
    for (const name of ["content-type", "cache-control", "pragma", "retry-after"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("x-solvex-gateway", "guest-preview");
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("[SOLVEX-GUEST-PREVIEW-GATEWAY] upstream request failed", {
      method: req.method, path: incoming.pathname, error: error instanceof Error ? error.message : "unknown",
    });
    if (!res.headersSent) return res.status(502).set("Cache-Control", "no-store").json({
      state: "GUEST_PREVIEW_UPSTREAM_UNAVAILABLE",
    });
  }
}

/** Same-origin guest preview gateway. Neon Auth guest JWT is forwarded to Kinetic;
 * tenant identity and artifact selection remain server-derived in Kinetic.
 */
async function proxyGuestPreview(req: Request, res: Response) {
  const incomingHost = (req.headers.host || "").split(",")[0].trim().toLowerCase();
  if (!new Set(["uarefake.space", "www.uarefake.space"]).has(incomingHost)) {
    return res.status(400).set("Cache-Control", "no-store").json({ state: "UNTRUSTED_GUEST_PREVIEW_HOST" });
  }
  if (req.method !== "POST") return res.status(405).set("Allow", "POST").set("Cache-Control", "no-store").json({ state: "GUEST_PREVIEW_METHOD_NOT_ALLOWED" });
  let base: URL;
  try {
    base = new URL(process.env.SOLVEX_KINETIC_URL || "https://solvex-kinetic-120-clone.onrender.com");
  } catch {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  if (base.protocol !== "https:" || base.hostname.toLowerCase() !== SOLVEX_KINETIC_HOST ||
      base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    return res.status(503).set("Cache-Control", "no-store").json({ state: "KINETIC_UPSTREAM_NOT_CONFIGURED" });
  }
  const incoming = new URL(req.originalUrl, "https://uarefake.space");
  const suffix = incoming.pathname.replace(/^\/api\/guest-preview/, "");
  if (!/^\/sessions(?:\/[0-9a-f-]{36}\/runs)?$/i.test(suffix)) {
    return res.status(404).set("Cache-Control", "no-store").json({ state: "GUEST_PREVIEW_ROUTE_NOT_FOUND" });
  }
  const body = req.body === undefined ? "{}" : JSON.stringify(req.body);
  if (Buffer.byteLength(body, "utf8") > 64 * 1024) {
    return res.status(413).set("Cache-Control", "no-store").json({ state: "GUEST_PREVIEW_REQUEST_TOO_LARGE" });
  }
  const headers = new Headers({ accept: "application/json", "content-type": "application/json" });
  const authorization = req.headers.authorization;
  if (typeof authorization === "string" && authorization) headers.set("authorization", authorization);
  for (const name of ["x-request-id", "x-correlation-id"]) {
    const value = req.headers[name];
    if (typeof value === "string" && value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", incomingHost);
  headers.set("x-forwarded-proto", "https");
  try {
    const target = new URL(`/kinetic/guest-preview${suffix}${incoming.search}`, base);
    const upstream = await fetch(target, {
      method: "POST", headers, body, redirect: "manual", cache: "no-store",
      signal: AbortSignal.timeout(70_000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(502).set("Cache-Control", "no-store").json({ state: "UNEXPECTED_GUEST_PREVIEW_REDIRECT" });
    }
    res.status(upstream.status);
    for (const name of ["content-type", "cache-control", "pragma", "retry-after"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("x-solvex-gateway", "guest-preview");
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("[SOLVEX-GUEST-PREVIEW-GATEWAY] upstream request failed", {
      method: req.method, path: incoming.pathname, error: error instanceof Error ? error.message : "unknown",
    });
    if (!res.headersSent) return res.status(502).set("Cache-Control", "no-store").json({
      state: "GUEST_PREVIEW_UPSTREAM_UNAVAILABLE",
    });
  }
}

export async function createApp(server: ReturnType<typeof createServer> = createServer()) {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "shared-workspace", runner: process.env.WORKSPACE_ROOT ? "configured" : "waiting" }));
  // Browser OIDC endpoints stay same-origin on the Terminal UI host. Kinetic owns the
  // authorization-code flow, callback validation, cookies, and tenant-session authority.
  for (const path of SOLVEX_AUTH_PATHS) app.get(path, proxySolvexAuth);
  app.use("/api/enterprise", proxySolvexEnterprise);
  app.use("/api/guest-preview", proxyGuestPreview);
  app.use("/api/guest-preview", proxyGuestPreview);
  app.get("/api/platform/config.js", (_req, res) => res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript()));
  registerStorageProxy(app);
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
  // Legacy Manus OAuth implementation remains in the repository for compatibility,
  // but is intentionally not mounted. Tenant authentication is validated against
  // the canonical Full-Build SOLVEX OIDC session endpoint in context.ts.
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  if (process.env.NODE_ENV === "development") {
    const { setupVite } = await import("./vite");
    await setupVite(app, server);
  } else if (process.env.VERCEL !== "1") {
    const { serveStatic } = await import("./vite");
    serveStatic(app);
  }
  return app;
}

async function startServer() {
  const server = createServer();
  const app = await createApp(server);
  server.on("request", app);
  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => { console.error("Server failed:", error.message); process.exit(1); });
  server.listen(port, "0.0.0.0", () => console.log(`Server listening on port ${port}`));
  if (process.env.RUN_OPENAI_INTEGRATION_TEST === "1") void runOpenAIIntegrationTest();
  if (process.env.RUN_LLM_INTEGRATION_SUITE === "1") void runLlmIntegrationSuite();
}

if (process.env.VERCEL !== "1") {
  startServer().catch(error => { console.error(error); process.exit(1); });
}
