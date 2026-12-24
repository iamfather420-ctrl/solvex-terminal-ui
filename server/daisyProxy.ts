import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authenticateSolvexRequest } from "./_core/context";

const router = Router();

const ChatBodySchema = z.object({
  prompt: z.string().trim().min(1).max(8_000),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(8_000),
  }).strict()).max(20).default([]),
}).strict().superRefine((body, context) => {
  const total = body.prompt.length + body.history.reduce((sum, item) => sum + item.content.length, 0);
  if (total > 20_000) context.addIssue({ code: "custom", message: "Conversation exceeds the allowed size." });
});

const SubmitBodySchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(20).max(12_000),
  category: z.string().trim().min(1).max(120).optional(),
  constraints: z.array(z.string().trim().min(1).max(500)).max(16).optional(),
  customerConfirmed: z.literal(true),
}).strict();
type ProxyEnvironment = Record<string, string | undefined>;

export function resolveDaisyInternalTarget(
  env: ProxyEnvironment = process.env,
  pathname = "/api/daisy-internal/chat",
): URL | null {
  const raw = env.DAISY_RENDER_BASE_URL?.trim();
  const allowedHost = env.DAISY_RENDER_ALLOWED_HOST?.trim().toLowerCase();
  if (!raw || !allowedHost || !pathname.startsWith("/api/daisy-internal/")) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash ||
        url.hostname.toLowerCase() !== allowedHost) return null;
    return new URL(pathname, url);
  } catch {
    return null;
  }
}

function blocked(res: Response, status: number, code: string, message: string) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json({ success: false, status: "BLOCKED", code, message });
}

type SignedTenantRequest = Request & { solvexSignedTenantToken?: string };

router.post("/problems/submit", async (req, res) => {
  let user: Awaited<ReturnType<typeof authenticateSolvexRequest>>;
  try {
    user = await authenticateSolvexRequest(req);
  } catch {
    return blocked(res, 503, "TENANT_SESSION_VALIDATION_UNAVAILABLE", "The SOLVEX tenant session could not be validated.");
  }
  if (!user) return blocked(res, 401, "AUTHENTICATED_TENANT_REQUIRED", "Sign in with a verified SOLVEX tenant account to submit a reviewed problem.");

  const signedToken = (req as SignedTenantRequest).solvexSignedTenantToken;
  if (!signedToken || signedToken.length < 32 || signedToken.length > 8_200) {
    return blocked(res, 503, "SIGNED_TENANT_TOKEN_UNAVAILABLE", "The verified tenant session did not provide a usable signed token.");
  }
  const parsed = SubmitBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return blocked(res, 400, "EXPLICIT_REVIEWED_SUBMISSION_REQUIRED", "Review the problem and confirm it before the canonical engine will run. Chat does not submit a problem.");
  }
  const proxySecret = process.env.DAISY_PROXY_SHARED_SECRET?.trim();
  if (!proxySecret || proxySecret.length < 32) {
    return blocked(res, 503, "DAISY_PROXY_SECRET_MISSING", "The first-party Daisy service connection is not configured.");
  }
  const target = resolveDaisyInternalTarget(process.env, "/api/daisy-internal/problems/submit");
  if (!target) return blocked(res, 503, "DAISY_RENDER_ENDPOINT_NOT_CONFIGURED", "The pinned Daisy Render endpoint is not configured.");

  try {
    const upstream = await fetch(target, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${signedToken}`,
        "x-daisy-proxy-key": proxySecret,
      },
      body: JSON.stringify(parsed.data),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
    });
    const raw = await upstream.text();
    if (raw.length > 1_000_000) return blocked(res, 502, "DAISY_RESPONSE_TOO_LARGE", "Daisy returned a response larger than the terminal accepts.");
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch {
      return blocked(res, 502, "DAISY_INVALID_RESPONSE", "Daisy returned an invalid response.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return blocked(res, 502, "DAISY_INVALID_RESPONSE", "Daisy returned an invalid response.");
    }
    const result = payload as Record<string, unknown>;
    if (result.releaseAuthorized !== false || result.jitReleased !== false) {
      return blocked(res, 502, "DAISY_UNSAFE_ENGINE_RESPONSE", "The engine response did not keep release blocked. It was not shown as authorized.");
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(upstream.status).json(result);
  } catch {
    return blocked(res, 502, "DAISY_SERVICE_UNREACHABLE", "The canonical engine did not complete the reviewed submission.");
  }
});


router.get("/os/status", async (req, res) => {
  let user: Awaited<ReturnType<typeof authenticateSolvexRequest>>;
  try { user = await authenticateSolvexRequest(req); }
  catch { return blocked(res, 503, "TENANT_SESSION_VALIDATION_UNAVAILABLE", "The SOLVEX tenant session could not be validated."); }
  if (!user) return blocked(res, 401, "AUTHENTICATED_TENANT_REQUIRED", "Sign in with a verified SOLVEX tenant account to view Daisy OS status.");

  const signedToken = (req as SignedTenantRequest).solvexSignedTenantToken;
  if (!signedToken || signedToken.length < 32 || signedToken.length > 8_200) return blocked(res, 503, "SIGNED_TENANT_TOKEN_UNAVAILABLE", "The verified tenant session did not provide a usable signed token.");
  const proxySecret = process.env.DAISY_PROXY_SHARED_SECRET?.trim();
  if (!proxySecret || proxySecret.length < 32) return blocked(res, 503, "DAISY_PROXY_SECRET_MISSING", "The first-party Daisy OS connection is not configured.");
  const target = resolveDaisyInternalTarget(process.env, "/api/daisy-internal/os/status");
  if (!target) return blocked(res, 503, "DAISY_RENDER_ENDPOINT_NOT_CONFIGURED", "The pinned Daisy OS endpoint is not configured.");

  try {
    const upstream = await fetch(target, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${signedToken}`, "x-daisy-proxy-key": proxySecret },
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
    });
    const raw = await upstream.text();
    if (raw.length > 64_000) return blocked(res, 502, "DAISY_OS_RESPONSE_TOO_LARGE", "Daisy OS returned an oversized status response.");
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch { return blocked(res, 502, "DAISY_OS_INVALID_RESPONSE", "Daisy OS returned an invalid status response."); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return blocked(res, 502, "DAISY_OS_INVALID_RESPONSE", "Daisy OS returned an invalid status response.");
    const result = payload as Record<string, unknown>;
    if (!upstream.ok || result.success !== true || result.status !== "OK" || !result.data || typeof result.data !== "object") {
      return blocked(res, 502, "DAISY_OS_STATUS_UNAVAILABLE", "Daisy OS status could not be verified.");
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ success: true, status: "OK", data: result.data });
  } catch {
    return blocked(res, 502, "DAISY_OS_UNREACHABLE", "The first-party Daisy OS service did not respond.");
  }
});

router.post("/os/ask", async (req, res) => {
  let user: Awaited<ReturnType<typeof authenticateSolvexRequest>>;
  try { user = await authenticateSolvexRequest(req); }
  catch { return blocked(res, 503, "TENANT_SESSION_VALIDATION_UNAVAILABLE", "The SOLVEX tenant session could not be validated."); }
  if (!user) return blocked(res, 401, "AUTHENTICATED_TENANT_REQUIRED", "Sign in with a verified SOLVEX tenant account to use Daisy OS.");
  const tenantId = String(user.tenantId ?? "");
  if (!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(tenantId)) return blocked(res, 503, "TENANT_SCOPE_UNAVAILABLE", "The verified tenant scope is unavailable.");
  const signedToken = (req as SignedTenantRequest).solvexSignedTenantToken;
  if (!signedToken || signedToken.length < 32 || signedToken.length > 8_200) return blocked(res, 503, "SIGNED_TENANT_TOKEN_UNAVAILABLE", "The verified tenant session did not provide a usable signed token.");

  const parsed = z.object({ prompt: z.string().trim().min(1).max(4000) }).strict().safeParse(req.body);
  if (!parsed.success) return blocked(res, 400, "INVALID_DAISY_OS_REQUEST", "The Daisy OS request is invalid or too large.");
  const proxySecret = process.env.DAISY_PROXY_SHARED_SECRET?.trim();
  if (!proxySecret || proxySecret.length < 32) return blocked(res, 503, "DAISY_PROXY_SECRET_MISSING", "The first-party Daisy OS connection is not configured.");
  const target = resolveDaisyInternalTarget(process.env, "/api/daisy-internal/os/ask");
  if (!target) return blocked(res, 503, "DAISY_RENDER_ENDPOINT_NOT_CONFIGURED", "The pinned Daisy OS endpoint is not configured.");

  try {
    const upstream = await fetch(target, {
      method: "POST",
      headers: {
        Accept: "application/json", "Content-Type": "application/json",
        Authorization: `Bearer ${signedToken}`, "x-daisy-proxy-key": proxySecret,
      },
      body: JSON.stringify(parsed.data), redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(70_000),
    });
    const raw = await upstream.text();
    if (raw.length > 128_000) return blocked(res, 502, "DAISY_OS_RESPONSE_TOO_LARGE", "Daisy OS returned an oversized response.");
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch { return blocked(res, 502, "DAISY_OS_INVALID_RESPONSE", "Daisy OS returned an invalid response."); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return blocked(res, 502, "DAISY_OS_INVALID_RESPONSE", "Daisy OS returned an invalid response.");
    const result = payload as Record<string, unknown>;
    if (!upstream.ok || result.success !== true || result.status !== "OK" || typeof result.text !== "string" || !result.text.trim()) {
      return blocked(res, 503, "DAISY_OS_NOT_READY", "Daisy OS could not produce a local response.");
    }
    const recall = result.memory_recall && typeof result.memory_recall === "object"
      ? result.memory_recall as Record<string, unknown> : {};
    const capture = result.learning_bubble_capture && typeof result.learning_bubble_capture === "object"
      ? result.learning_bubble_capture as Record<string, unknown> : {};
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      success: true, status: "OK", text: result.text,
      evidence_label: "UNVERIFIED", tool_execution: "NOT_PERFORMED",
      memory: { status: typeof recall.status === "string" ? recall.status : "UNKNOWN", count: Number.isInteger(recall.count) ? recall.count : 0 },
      learning: { status: typeof capture.status === "string" ? capture.status : "UNKNOWN", trainingEligibility: "INELIGIBLE" },
    });
  } catch {
    return blocked(res, 502, "DAISY_OS_UNREACHABLE", "The first-party Daisy OS service did not complete the request.");
  }
});

router.post("/chat", async (req, res) => {
  let user: Awaited<ReturnType<typeof authenticateSolvexRequest>>;
  try {
    user = await authenticateSolvexRequest(req);
  } catch {
    return blocked(res, 503, "TENANT_SESSION_VALIDATION_UNAVAILABLE", "The SOLVEX tenant session could not be validated.");
  }
  if (!user) return blocked(res, 401, "AUTHENTICATED_TENANT_REQUIRED", "Sign in with a verified SOLVEX tenant account to use Daisy.");

  const signedToken = (req as SignedTenantRequest).solvexSignedTenantToken;
  if (!signedToken || signedToken.length < 32 || signedToken.length > 8_200) {
    return blocked(res, 503, "SIGNED_TENANT_TOKEN_UNAVAILABLE", "The verified tenant session did not provide a usable signed token.");
  }

  const parsed = ChatBodySchema.safeParse(req.body);
  if (!parsed.success) return blocked(res, 400, "INVALID_CHAT_REQUEST", "The Daisy chat request is invalid or too large.");

  const proxySecret = process.env.DAISY_PROXY_SHARED_SECRET?.trim();
  if (!proxySecret || proxySecret.length < 32) {
    return blocked(res, 503, "DAISY_PROXY_SECRET_MISSING", "The first-party Daisy service connection is not configured.");
  }
  const target = resolveDaisyInternalTarget();
  if (!target) return blocked(res, 503, "DAISY_RENDER_ENDPOINT_NOT_CONFIGURED", "The pinned Daisy Render endpoint is not configured.");

  try {
    const upstream = await fetch(target, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${signedToken}`,
        "x-daisy-proxy-key": proxySecret,
      },
      body: JSON.stringify(parsed.data),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(70_000),
    });
    const raw = await upstream.text();
    if (raw.length > 1_000_000) return blocked(res, 502, "DAISY_RESPONSE_TOO_LARGE", "Daisy returned a response larger than the terminal accepts.");
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch {
      return blocked(res, 502, "DAISY_INVALID_RESPONSE", "Daisy returned an invalid response.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return blocked(res, 502, "DAISY_INVALID_RESPONSE", "Daisy returned an invalid response.");
    }
    const result = payload as Record<string, unknown>;
    if (upstream.ok && (result.success !== true || result.status !== "OK" ||
        typeof result.text !== "string" || !result.text.trim())) {
      return blocked(res, 502, "DAISY_UNVERIFIED_OUTPUT", "Daisy did not return a usable first-party model response.");
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(upstream.status).json(result);
  } catch {
    return blocked(res, 502, "DAISY_SERVICE_UNREACHABLE", "The first-party Daisy service did not complete the request.");
  }
});

export default router;
