import type { Request, Response } from "express";

const KINETIC_HOST = "solvex-kinetic-120-clone.onrender.com";
const PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space"]);

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").split(",")[0].trim();
}

export function isDaisyCanonicalPath(path: string): boolean {
  const pathname = path.split("?")[0] ?? path;
  return pathname === "/api/daisy/voice/profile"
    || pathname === "/api/daisy/voice/speak"
    || pathname === "/api/daisy/voice/client"
    || pathname === "/api/daisy/voice/client.mjs"
    || /^\/api\/daisy\/voice\/weights\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(pathname)
    || /^\/api\/daisy\/voice\/runtime\/[A-Za-z0-9._-]+$/.test(pathname)
    || pathname === "/api/daisy/session";
}

export async function proxyDaisyCanonical(req: Request, res: Response): Promise<void> {
  const host = first(req.headers.host).toLowerCase();
  if (!PUBLIC_HOSTS.has(host.split(":")[0] ?? host)) {
    res.status(400).json({ ok: false, code: "UNTRUSTED_PUBLIC_HOST", fallbackVoice: null });
    return;
  }
  const path = req.originalUrl.split("#")[0] ?? req.path;
  if (!isDaisyCanonicalPath(path.split("?")[0] ?? path) && !(path.startsWith("/api/daisy/session"))) {
    res.status(404).json({ ok: false, code: "DAISY_ROUTE_NOT_FOUND", fallbackVoice: null });
    return;
  }
  const method = req.method.toUpperCase();
  if (path.startsWith("/api/daisy/voice/profile") && method !== "GET" && method !== "HEAD") {
    res.status(405).json({ ok: false, code: "METHOD_NOT_ALLOWED", fallbackVoice: null });
    return;
  }
  if (path.startsWith("/api/daisy/voice/speak") && method !== "POST") {
    res.status(405).json({ ok: false, code: "METHOD_NOT_ALLOWED", fallbackVoice: null });
    return;
  }
  if ((path.startsWith("/api/daisy/voice/client")
    || path.startsWith("/api/daisy/voice/weights/")
    || path.startsWith("/api/daisy/voice/runtime/")) && !["GET", "HEAD"].includes(method)) {
    res.status(405).json({ ok: false, code: "METHOD_NOT_ALLOWED", fallbackVoice: null });
    return;
  }

  const headers = new Headers({ accept: first(req.headers.accept) || "application/json" });
  for (const name of ["content-type", "cookie", "authorization", "origin", "user-agent"]) {
    const value = first(req.headers[name]);
    if (value) headers.set(name, value);
  }
  headers.set("x-forwarded-host", host);
  headers.set("x-forwarded-proto", "https");
  if (!headers.has("origin")) headers.set("origin", `https://${host.split(":")[0]}`);

  let body: string | undefined;
  if (!["GET", "HEAD"].includes(method) && req.body != null) {
    body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }

  try {
    const upstream = await fetch(new URL(path, `https://${KINETIC_HOST}`), {
      method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(70_000),
    });
    res.status(upstream.status);
    res.setHeader("Cache-Control", "no-store");
    const type = upstream.headers.get("content-type");
    if (type) res.setHeader("content-type", type);
    if (method === "HEAD" || upstream.status === 204) {
      res.end();
      return;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (!buffer.length && upstream.status >= 500) {
      res.status(503).json({
        ok: false,
        code: "DAISY_CANONICAL_VOICE_UNAVAILABLE",
        message: "Canonical Daisy voice is unavailable.",
        fallbackVoice: null,
        audioBase64: null,
      });
      return;
    }
    res.end(buffer);
  } catch {
    res.status(503).json({
      ok: false,
      code: "DAISY_CANONICAL_VOICE_UNAVAILABLE",
      message: "Canonical Daisy voice is unavailable.",
      fallbackVoice: null,
      audioBase64: null,
    });
  }
}
