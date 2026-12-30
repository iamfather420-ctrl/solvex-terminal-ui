import type { CookieOptions, Request } from "express";

/** First-party SOLVEX session cookies. The terminal login/OIDC flow is same-site
 * on uarefake.space, so Lax is sufficient and blocks cross-site cookie sending.
 * Secure and HttpOnly stay required. SameSite=None is not used.
 */
export function getSessionCookieOptions(_req: Request): CookieOptions {
  return { httpOnly: true, path: "/", sameSite: "lax", secure: true };
}
