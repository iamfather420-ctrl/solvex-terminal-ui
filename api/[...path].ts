import type { IncomingMessage, ServerResponse } from "node:http";

type GatewayRequest = IncomingMessage & { method: string; query: Record<string, string | string[] | undefined>; body?: unknown };
interface GatewayResponse extends ServerResponse { status(code: number): this; json(body: unknown): this }

const UPSTREAM = "https://solvex-kinetic-120-clone.onrender.com";
const ALLOWED_PATH = (path: string) =>
  path === "/api/login" ||
  path === "/api/callback" ||
  path === "/api/logout" ||
  path.startsWith("/api/auth/") ||
  path.startsWith("/api/mobile-auth/") ||
  path.startsWith("/api/enterprise/");

const LOCAL_APP_PATH = (path: string) =>
  path === "/api/health" ||
  path === "/api/platform/config.js" ||
  path === "/api/mcp" ||
  path === "/api/agent/run" ||
  path.startsWith("/api/trpc") ||
  path.startsWith("/api/terminal/") ||
  path.startsWith("/api/storage/");

let localAppPromise: Promise<any> | undefined;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").split(",")[0].trim();
}

/** Same-origin gateway to the existing Render OIDC + tenant-scoped enterprise API. */
export default async function apiPath(req: GatewayRequest, res: GatewayResponse) {
  const incoming = new URL(req.url ?? "/", "https://uarefake.space");
  let path = incoming.pathname;
  if (path.includes("[...path]")) {
    const raw = req.query.path;
    const parts = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? raw.split("/").filter(Boolean) : [];
    if (!parts.length) return res.status(404).json({ state: "API_ROUTE_NOT_FOUND" });
    path = `/api/${parts.map(part => encodeURIComponent(part)).join("/")}`;
  } else if (!path.startsWith("/api/")) {
    path = `/api/${path.replace(/^\/+/, "")}`;
  }
  const host = first(req.headers.host).toLowerCase();
  if (host !== "uarefake.space" && host !== "www.uarefake.space") {
    return res.status(400).json({ state: "UNTRUSTED_PUBLIC_HOST" });
  }

  if (!ALLOWED_PATH(path)) {
    if (!LOCAL_APP_PATH(path)) return res.status(404).json({ state: "API_ROUTE_NOT_FOUND" });
    const localUrl = new URL(incoming.toString());
    localUrl.pathname = path;
    if (incoming.pathname.includes("[...path]")) localUrl.searchParams.delete("path");
    req.url = localUrl.pathname + localUrl.search;
    try {
      // @ts-ignore dist/index.js is emitted by the package build before Vercel functions are bundled.
      localAppPromise ??= import("../dist/apiApp.js").then(module => module.createApiApp());
      const localApp = await localAppPromise;
      return localApp(req as any, res as any);
    } catch (error) {
      console.error("[SOLVEX terminal API bootstrap]", error);
      return res.status(500).json({ state: "TERMINAL_API_BOOTSTRAP_FAILED", detail: error instanceof Error ? error.message : String(error) });
    }
  }

  const headers = new Headers();
  for (const name of ["accept", "content-type", "cookie", "authorization", "origin", "user-agent", "x-request-id", "x-correlation-id"]) {
    const value = first(req.headers[name]);
    if (value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", host);
  headers.set("x-forwarded-proto", "https");
  const forwardedFor = first(req.headers["x-forwarded-for"]);
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);

  let body: BodyInit | undefined;
  if (!["GET", "HEAD"].includes(req.method.toUpperCase()) && req.body != null) {
    body = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body);
  }
  if (typeof body === "string" && Buffer.byteLength(body, "utf8") > 1_000_000) {
    return res.status(413).json({ state: "REQUEST_TOO_LARGE" });
  }

  try {
    const target = new URL(path + incoming.search, UPSTREAM);
    const upstream = await fetch(target, {
      method: req.method, headers, body, redirect: "manual", cache: "no-store",
      signal: AbortSignal.timeout(65_000),
    });
    res.status(upstream.status);
    const location = upstream.headers.get("location");
    if (location) {
      let parsed: URL;
      try { parsed = new URL(location, UPSTREAM); } catch { return res.status(502).json({ state: "UNTRUSTED_REDIRECT" }); }
      const allowedHost = parsed.hostname === "solvex-kinetic-120-clone.onrender.com" ||
        parsed.hostname === "uarefake.space" || parsed.hostname.endsWith(".neonauth.c-4.us-east-2.aws.neon.tech");
      if (parsed.protocol !== "https:" || !allowedHost) return res.status(502).json({ state: "UNTRUSTED_REDIRECT" });
      res.setHeader("location", parsed.hostname === "solvex-kinetic-120-clone.onrender.com" ? parsed.pathname + parsed.search : parsed.toString());
    }
    for (const name of ["content-type", "cache-control", "pragma", "vary", "www-authenticate", "retry-after", "etag"]) {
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
    if (req.method.toUpperCase() === "HEAD" || upstream.status === 204 || upstream.status === 304) return res.end();
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    if (!res.headersSent) return res.status(502).setHeader("Cache-Control", "no-store").json({ state: "ENTERPRISE_UPSTREAM_UNAVAILABLE" });
  }
}
