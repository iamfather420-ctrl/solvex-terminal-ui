import type { IncomingMessage, ServerResponse } from "node:http";

type GatewayRequest = IncomingMessage & { method: string; query?: Record<string, string | string[] | undefined>; body?: unknown };
type GatewayResponse = ServerResponse & {
  status(code: number): GatewayResponse;
  json(body: unknown): GatewayResponse;
};

const UPSTREAM = "https://solvex-kinetic-120-clone.onrender.com";
const PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space"]);

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").split(",")[0].trim();
}

function isLocalApiPath(path: string): boolean {
  return path === "/api/health" || path === "/api/platform/config.js" || path === "/api/mcp" || path === "/api/agent/run"
    || path.startsWith("/api/trpc") || path.startsWith("/api/terminal/") || path.startsWith("/api/storage/");
}

function resolveApiPath(url: string | undefined, queryPath: string | string[] | undefined): string | null {
  const incoming = new URL(url ?? "/", "https://uarefake.space");
  if (!incoming.pathname.includes("[...path]") && incoming.pathname.startsWith("/api/")) return incoming.pathname;
  const parts = Array.isArray(queryPath) ? queryPath.map(String) : typeof queryPath === "string" ? queryPath.split("/").filter(Boolean) : [];
  if (!parts.length) return null;
  return `/api/${parts.map(part => encodeURIComponent(part)).join("/")}`;
}

function browserFacingLocation(value: string): string | null {
  let parsed: URL;
  try { parsed = new URL(value, UPSTREAM); } catch { return null; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const path = `${parsed.pathname}${parsed.search}`;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (parsed.hostname === "solvex-kinetic-120-clone.onrender.com" || PUBLIC_HOSTS.has(parsed.hostname)) return path;
  if (parsed.hostname.endsWith(".neonauth.c-4.us-east-2.aws.neon.tech")) return parsed.toString();
  return null;
}

function send(res: GatewayResponse, code: number, body: unknown) {
  if (typeof res.status === "function") {
    res.status(code).json(body);
    return;
  }
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

let localAppPromise: Promise<{ (req: unknown, res: unknown): unknown }> | undefined;

/** Single-segment routes such as /api/login and /api/callback. Inlined so the function loads by itself. */
export default async function apiPath(req: GatewayRequest, res: GatewayResponse) {
  try {
    res.setHeader("x-solvex-gateway", "root-inline");
    const path = resolveApiPath(req.url, req.query?.path);
    if (!path) return send(res, 404, { state: "API_ROUTE_NOT_FOUND" });
    const upstreamPath = path === "/api/login" || path === "/api/callback" || path === "/api/logout"
      || path.startsWith("/api/auth/") || path.startsWith("/api/mobile-auth/")
      || path.startsWith("/api/enterprise/") || path.startsWith("/api/guest-preview/");
    if (!upstreamPath) {
      if (!isLocalApiPath(path)) return send(res, 404, { state: "API_ROUTE_NOT_FOUND" });
      const incoming = new URL(req.url ?? "/", "https://uarefake.space");
      const localUrl = new URL(incoming.toString());
      localUrl.pathname = path;
      if (incoming.pathname.includes("[...path]")) localUrl.searchParams.delete("path");
      req.url = localUrl.pathname + localUrl.search;
      // @ts-ignore dist/apiApp.js is emitted by the package build before Vercel functions are bundled.
      localAppPromise ??= import("../dist/apiApp.js").then(module => module.createApiApp());
      return (await localAppPromise)(req, res);
    }
    const host = first(req.headers.host).toLowerCase();
    if (!PUBLIC_HOSTS.has(host)) return send(res, 400, { state: "UNTRUSTED_PUBLIC_HOST" });
    const incoming = new URL(req.url ?? "/", "https://uarefake.space");
    const headers = new Headers();
    for (const name of ["accept", "content-type", "cookie", "authorization", "origin", "user-agent"]) {
      const value = first(req.headers[name]);
      if (value) headers.set(name, value);
    }
    headers.set("x-forwarded-host", host);
    headers.set("x-forwarded-proto", "https");
    let body: BodyInit | undefined;
    if (!["GET", "HEAD"].includes(req.method.toUpperCase()) && req.body != null) {
      body = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body);
    }
    const targetPath = path.startsWith("/api/guest-preview/")
      ? path.replace(/^\/api\/guest-preview(?=\/)/, "/kinetic/guest-preview")
      : path;
    const upstream = await fetch(new URL(targetPath + incoming.search, UPSTREAM), {
      method: req.method, headers, body, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(65_000),
    });
    const location = upstream.headers.get("location");
    if (location) {
      const safe = browserFacingLocation(location);
      if (!safe) return send(res, 502, { state: "UNTRUSTED_REDIRECT" });
      res.status(upstream.status);
      res.setHeader("location", safe);
    } else res.status(upstream.status);
    const getSetCookie = (upstream.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const cookies = getSetCookie?.call(upstream.headers);
    if (cookies?.length) res.setHeader("set-cookie", cookies);
    else {
      const combined = upstream.headers.get("set-cookie");
      if (combined) res.setHeader("set-cookie", combined.split(/,(?=\s*[A-Za-z0-9!#$%&'*+.^_|~-]+=)/));
    }
    if (!upstream.headers.has("cache-control")) res.setHeader("cache-control", "no-store");
    const type = upstream.headers.get("content-type");
    if (type) res.setHeader("content-type", type);
    if (req.method === "HEAD" || upstream.status === 204) return res.end();
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("[SOLVEX terminal gateway]", error instanceof Error ? error.message : "failed");
    if (!res.headersSent) send(res, 502, { state: "ENTERPRISE_UPSTREAM_UNAVAILABLE" });
  }
}
