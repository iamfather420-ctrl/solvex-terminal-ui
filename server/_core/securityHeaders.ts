import type { Express, NextFunction, Request, Response } from "express";

const PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const TERMINAL_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval' https://solvex-kinetic-120-clone.onrender.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://solvex-kinetic-120-clone.onrender.com https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech https://*.neonauth.c-4.us-east-2.aws.neon.tech wss://uarefake.space wss://www.uarefake.space",
].join("; ");

export function applySecurityHeaders(res: Response): void {
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Content-Security-Policy", TERMINAL_CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
}

function requestHost(req: Request): string {
  return String(req.headers.host ?? "").split(",")[0].trim().toLowerCase();
}

function originHost(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedBrowserOrigin(req: Request): boolean {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (!origin) return true;
  const host = originHost(origin);
  if (!host) return false;
  if (PUBLIC_HOSTS.has(host)) return true;
  const incoming = requestHost(req).split(":")[0];
  return Boolean(incoming) && host === incoming;
}

export function registerSecurityMiddleware(app: Express): void {
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    applySecurityHeaders(res);
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) return next();
    if (isAllowedBrowserOrigin(req)) return next();
    res.status(403).json({ state: "ORIGIN_NOT_ALLOWED", message: "This request origin is not allowed." });
  });
}
