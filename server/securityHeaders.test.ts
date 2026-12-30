import { describe, expect, it } from "vitest";
import { TERMINAL_CSP, isAllowedBrowserOrigin } from "./_core/securityHeaders";
import { getSessionCookieOptions } from "./_core/cookies";

describe("terminal security headers and cookies", () => {
  it("sets first-party Lax cookies with Secure and HttpOnly", () => {
    expect(getSessionCookieOptions({} as never)).toEqual({
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: true,
    });
  });

  it("keeps CSP compatible with the Kinetic backend, Neon Auth, and Daisy audio blobs", () => {
    expect(TERMINAL_CSP).toContain("frame-ancestors 'none'");
    expect(TERMINAL_CSP).toContain("https://solvex-kinetic-120-clone.onrender.com");
    expect(TERMINAL_CSP).toContain("script-src 'self' 'wasm-unsafe-eval' https://solvex-kinetic-120-clone.onrender.com");
    expect(TERMINAL_CSP).not.toContain("'unsafe-eval'");
    expect(TERMINAL_CSP).toContain("media-src 'self' blob:");
    expect(TERMINAL_CSP).toContain("neonauth.c-4.us-east-2.aws.neon.tech");
  });

  it("allows same-site terminal origins and rejects foreign mutating origins", () => {
    expect(isAllowedBrowserOrigin({ headers: { origin: "https://uarefake.space", host: "uarefake.space" } } as never)).toBe(true);
    expect(isAllowedBrowserOrigin({ headers: { host: "uarefake.space" } } as never)).toBe(true);
    expect(isAllowedBrowserOrigin({ headers: { origin: "https://evil.example", host: "uarefake.space" } } as never)).toBe(false);
  });
});
