const UPSTREAM = "https://solvex-kinetic-120-clone.onrender.com";
const KINETIC_HOST = "solvex-kinetic-120-clone.onrender.com";
const PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space"]);

function first(value) {
  return (Array.isArray(value) ? value[0] : value ?? "").split(",")[0].trim();
}

export function isUpstreamApiPath(path) {
  return path === "/api/login"
    || path === "/api/callback"
    || path === "/api/logout"
    || path.startsWith("/api/auth/")
    || path.startsWith("/api/mobile-auth/")
    || path.startsWith("/api/enterprise/")
    || path.startsWith("/api/guest-preview/");
}

export function isLocalApiPath(path) {
  return path === "/api/health"
    || path === "/api/platform/config.js"
    || path === "/api/mcp"
    || path === "/api/agent/run"
    || path.startsWith("/api/trpc")
    || path.startsWith("/api/terminal/")
    || path.startsWith("/api/storage/");
}

export function resolveApiPath(url, queryPath, prefix) {
  const incoming = new URL(url ?? "/", "https://uarefake.space");
  let path = incoming.pathname;
  if (path.includes("[...path]") || !path.startsWith(prefix)) {
    const parts = Array.isArray(queryPath)
      ? queryPath.map(String)
      : typeof queryPath === "string"
        ? queryPath.split("/").filter(Boolean)
        : [];
    if (!parts.length) return null;
    path = `${prefix}${parts.map(part => encodeURIComponent(part)).join("/")}`;
  }
  return path;
}

export function browserFacingLocation(value) {
  let parsed;
  try { parsed = new URL(value, UPSTREAM); }
  catch { return null; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const path = `${parsed.pathname}${parsed.search}`;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (parsed.hostname === KINETIC_HOST || PUBLIC_HOSTS.has(parsed.hostname)) return path;
  if (parsed.hostname.endsWith(".neonauth.c-4.us-east-2.aws.neon.tech")) return parsed.toString();
  return null;
}

export function kineticUpstreamPath(path) {
  if (path === "/api/guest-preview" || path.startsWith("/api/guest-preview/")) {
    return path.replace(/^\/api\/guest-preview(?=\/|$)/, "/kinetic/guest-preview");
  }
  return path;
}

export async function proxyToKinetic(req, res, path) {
  const host = first(req.headers.host).toLowerCase();
  if (!PUBLIC_HOSTS.has(host)) {
    res.status(400).json({ state: "UNTRUSTED_PUBLIC_HOST" });
    return;
  }
  const incoming = new URL(req.url ?? "/", "https://uarefake.space");
  const headers = new Headers();
  for (const name of ["accept", "content-type", "cookie", "authorization", "origin", "user-agent", "x-request-id", "x-correlation-id"]) {
    const value = first(req.headers[name]);
    if (value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", host);
  headers.set("x-forwarded-proto", "https");
  const forwardedFor = first(req.headers["x-forwarded-for"]);
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);

  let body;
  if (!["GET", "HEAD"].includes(req.method.toUpperCase()) && req.body != null) {
    body = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body);
  }
  if (typeof body === "string" && Buffer.byteLength(body, "utf8") > 1_000_000) {
    res.status(413).json({ state: "REQUEST_TOO_LARGE" });
    return;
  }

  const target = new URL(kineticUpstreamPath(path) + incoming.search, UPSTREAM);
  const upstream = await fetch(target, {
    method: req.method,
    headers,
    body,
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(65_000),
  });
  const location = upstream.headers.get("location");
  let safeLocation = null;
  if (location) {
    safeLocation = browserFacingLocation(location);
    if (!safeLocation) {
      res.setHeader("Cache-Control", "no-store");
      res.status(502).json({ state: "UNTRUSTED_REDIRECT" });
      return;
    }
  }
  res.status(upstream.status);
  if (safeLocation) res.setHeader("location", safeLocation);
  for (const name of ["content-type", "cache-control", "pragma", "vary", "www-authenticate", "retry-after", "etag"]) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  const getSetCookie = upstream.headers.getSetCookie;
  const cookies = getSetCookie?.call(upstream.headers);
  if (cookies?.length) res.setHeader("set-cookie", cookies);
  else {
    const combined = upstream.headers.get("set-cookie");
    if (combined) res.setHeader("set-cookie", combined.split(/,(?=\s*[A-Za-z0-9!#$%&'*+.^_|~-]+=)/));
  }
  if (!upstream.headers.has("cache-control")) res.setHeader("Cache-Control", "no-store");
  if (req.method.toUpperCase() === "HEAD" || upstream.status === 204 || upstream.status === 304) {
    res.end();
    return;
  }
  res.end(Buffer.from(await upstream.arrayBuffer()));
}
