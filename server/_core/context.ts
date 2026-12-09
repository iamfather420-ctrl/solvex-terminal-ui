import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { Request } from "express";
import { createHash } from "node:crypto";
import { parse as parseCookieHeader } from "cookie";
import type { User } from "../../drizzle/schema";
import * as db from "../db";

const AUTH_ORIGIN = (process.env.SOLVEX_AUTH_ORIGIN || "https://solvex-kinetic-120-clone.onrender.com").replace(/\/+$/, "");

/** Validate the host-local SOLVEX sid against the canonical tenant-session endpoint. */
export async function authenticateSolvexRequest(req: Request): Promise<User | null> {
  const cookies = parseCookieHeader(req.headers.cookie ?? "");
  const bearer = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
  const sid = bearer || cookies.sid || "";
  if (!/^[a-f0-9]{64}$/.test(sid)) return null;

  const response = await fetch(`${AUTH_ORIGIN}/api/auth/tenant-session`, {
    method: "GET",
    headers: { authorization: `Bearer ${sid}`, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const payload = await response.json() as {
    user?: { id?: string | number; email?: string; firstName?: string | null; lastName?: string | null };
    tenant?: { tenant_id?: string; user_id?: string | number; email?: string; role?: string };
    signed_token?: string;
  };
  const tenantId = payload.tenant?.tenant_id;
  (req as Request & { tenantRole?: string | null }).tenantRole = payload.tenant?.role ?? null;
  const userId = payload.tenant?.user_id ?? payload.user?.id;
  const email = payload.tenant?.email ?? payload.user?.email;
  if (!tenantId || userId === undefined || !email || !payload.signed_token) return null;

  // A tenant-qualified stable key prevents the same identity in two tenants from
  // sharing a local workspace owner record. The client cannot supply this value.
  const openId = createHash("sha256").update(`solvex-tenant:${tenantId}:user:${userId}`).digest("hex");
  await db.upsertUser({
    openId,
    tenantId,
    tenantRole: payload.tenant?.role ?? undefined,
    email,
    name: [payload.user?.firstName, payload.user?.lastName].filter(Boolean).join(" ") || email,
    loginMethod: "solvex_oidc",
    lastSignedIn: new Date(),
  });
  return (await db.getUserByOpenId(openId)) ?? null;
}

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
  tenantId: string | null;
  tenantRole: string | null;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  let user: User | null = null;
  try { user = await authenticateSolvexRequest(opts.req); }
  catch (error) { console.warn("[SOLVEX auth] Session validation unavailable:", error instanceof Error ? error.message : "unknown error"); }
  const tenantRole = (opts.req as Request & { tenantRole?: string }).tenantRole ?? null;
  return { req: opts.req, res: opts.res, user, tenantId: user?.tenantId ?? null, tenantRole };
}
