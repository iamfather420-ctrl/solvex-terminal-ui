import type { Request, Response } from "express";
import { Readable } from "node:stream";

const KINETIC_HOST = "solvex-kinetic-120-clone.onrender.com";
const PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space"]);

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").split(",")[0].trim();
}

function unavailable(res: Response): void {
  res.status(503).json({
    ok: false,
    code: "DAISY_CANONICAL_VOICE_UNAVAILABLE",
    message: "Canonical Daisy voice is unavailable.",
    fallbackVoice: null,
    audioBase64: null,
  });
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
    const immutableAsset = path.includes("/weights/") || path.includes("/runtime/");
    const cacheControl = upstream.headers.get("cache-control");
    const cacheable = upstream.status >= 200 && upstream.status < 300 && (immutableAsset || path.endsWith("/client.mjs"));
    res.setHeader("Cache-Control", cacheable ? (cacheControl || (immutableAsset ? "public, max-age=31536000, immutable" : "public, max-age=300")) : "no-store");
    for (const name of ["content-type", "content-length", "etag", "last-modified", "x-checksum-sha256"]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (method === "HEAD" || upstream.status === 204) {
      res.end();
      return;
    }
    if (upstream.status >= 500) {
      const errorBody = Buffer.from(await upstream.arrayBuffer());
      if (!errorBody.length) {
        unavailable(res);
      } else {
        res.end(errorBody);
      }
      return;
    }
    if (!upstream.body) {
      res.end();
      return;
    }
    const stream = Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream<Uint8Array>);
    stream.on("error", () => {
      if (!res.headersSent) unavailable(res);
      else res.destroy();
    });
    res.on("close", () => {
      if (!res.writableEnded) stream.destroy();
    });
    stream.pipe(res);
  } catch {
    if (!res.headersSent) unavailable(res);
    else res.destroy();
  }
}
