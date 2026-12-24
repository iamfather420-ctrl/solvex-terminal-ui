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

function resolveApiPath(url: string | undefined, queryPath: string | string[] | undefined): string | null {
  const incoming = new URL(url ?? "/", "https://uarefake.space");
  if (!incoming.pathname.includes("[...path]") && incoming.pathname.startsWith("/api/enterprise/")) return incoming.pathname;
  const parts = Array.isArray(queryPath) ? queryPath.map(String) : typeof queryPath === "string" ? queryPath.split("/").filter(Boolean) : [];
  if (!parts.length) return null;
  return `/api/enterprise/${parts.map(part => encodeURIComponent(part)).join("/")}`;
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

/** Nested /api/enterprise/* function. Inlined so Vercel does not load a second module. */
export default async function enterprisePath(req: GatewayRequest, res: GatewayResponse) {
  try {
    res.setHeader("x-solvex-gateway", "enterprise-inline");
    const path = resolveApiPath(req.url, req.query?.path);
    if (!path?.startsWith("/api/enterprise/")) return send(res, 404, { state: "API_ROUTE_NOT_FOUND" });
    if (/^multipart\/form-data\b/i.test(first(req.headers["content-type"]))) {
      return send(res, 415, { state: "MULTIPART_UNSUPPORTED_ON_VERCEL", message: "Supporting-document submissions require the streaming Render enterprise gateway." });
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
    if (typeof body === "string" && Buffer.byteLength(body, "utf8") > 1_000_000) return send(res, 413, { state: "REQUEST_TOO_LARGE" });
    const upstream = await fetch(new URL(path + incoming.search, UPSTREAM), {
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
    console.error("[SOLVEX enterprise gateway]", error instanceof Error ? error.message : "failed");
    if (!res.headersSent) send(res, 502, { state: "ENTERPRISE_UPSTREAM_UNAVAILABLE" });
  }
}
