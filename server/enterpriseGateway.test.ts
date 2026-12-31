import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import { browserFacingLocation, isUpstreamApiPath, kineticUpstreamPath, proxyToKinetic, resolveApiPath, type GatewayResponse } from "./enterpriseGateway";

function responseStub() {
  const headers = new Map<string, string | number | readonly string[]>();
  let status = 0;
  let body = "";
  const res = {
    headersSent: false,
    status(code: number) { status = code; return res; },
    json(value: unknown) { body = JSON.stringify(value); res.headersSent = true; return res; },
    setHeader(name: string, value: string | number | readonly string[]) { headers.set(name.toLowerCase(), value); return res; },
    end(value?: Buffer) { if (value) body = value.toString("utf8"); res.headersSent = true; return res; },
  } as GatewayResponse;
  return { res, get status() { return status; }, get body() { return body; }, headers };
}

describe("terminal enterprise gateway", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("recognizes the enterprise and auth contracts the terminal calls", () => {
    for (const route of [
      "/api/login",
      "/api/callback",
      "/api/logout",
      "/api/auth/tenant-session",
      "/api/enterprise/session",
      "/api/enterprise/readyz",
      "/api/enterprise/problems",
      "/api/enterprise/operators",
      "/api/enterprise/operators/ios",
      "/api/enterprise/operators/android",
      "/api/enterprise/solution-jobs/00000000-0000-4000-8000-000000000000",
      "/api/enterprise/solution-jobs/00000000-0000-4000-8000-000000000000/customer-evidence",
      "/api/enterprise/solution-jobs/00000000-0000-4000-8000-000000000000/verification",
      "/api/enterprise/solution-jobs/00000000-0000-4000-8000-000000000000/verification/evidence",
      "/api/enterprise/solution-jobs/00000000-0000-4000-8000-000000000000/verification/reverify",
      "/api/enterprise/marketplace/verification-candidates",
      "/api/enterprise/marketplace/catalog",
      "/api/guest-preview/sessions",
      "/api/guest-preview/sessions/00000000-0000-4000-8000-000000000000/runs",
    ]) expect(isUpstreamApiPath(route)).toBe(true);
    expect(isUpstreamApiPath("/api/kinetic/execute")).toBe(false);
    expect(isUpstreamApiPath("/kinetic/solve-node-free")).toBe(false);
  });

  it("maps browser guest-preview API paths to the Kinetic route namespace", () => {
    expect(kineticUpstreamPath("/api/guest-preview/sessions")).toBe("/kinetic/guest-preview/sessions");
    expect(kineticUpstreamPath("/api/guest-preview/sessions/00000000-0000-4000-8000-000000000000/runs"))
      .toBe("/kinetic/guest-preview/sessions/00000000-0000-4000-8000-000000000000/runs");
    expect(kineticUpstreamPath("/api/enterprise/problems")).toBe("/api/enterprise/problems");
    expect(kineticUpstreamPath("/api/enterprise/operators")).toBe("/api/enterprise/operators");
  });

  it("rebuilds nested Vercel paths from the catch-all query", () => {
    expect(resolveApiPath("/api/auth/[...path]", "tenant-session", "/api/auth/")).toBe("/api/auth/tenant-session");
    expect(resolveApiPath("/api/enterprise/problems", undefined, "/api/enterprise/")).toBe("/api/enterprise/problems");
    expect(resolveApiPath("/api/enterprise/operators", undefined, "/api/enterprise/")).toBe("/api/enterprise/operators");
    expect(resolveApiPath("/api/enterprise/[...path]", undefined, "/api/enterprise/")).toBeNull();
  });

  it("rebuilds nested Vercel paths for operator detail", () => {
    expect(resolveApiPath("/api/enterprise/[...path]", "operators", "/api/enterprise/")).toBe("/api/enterprise/operators");
    expect(resolveApiPath("/api/enterprise/[...path]", "operators/ios", "/api/enterprise/")).toBe("/api/enterprise/operators/ios");
  });

  it("rewrites a Render redirect to a same-origin path and rejects other destinations", () => {
    expect(browserFacingLocation("https://solvex-kinetic-120-clone.onrender.com/workspace")).toBe("/workspace");
    expect(browserFacingLocation("https://uarefake.space/")).toBe("/");
    const neon = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth/oauth2/authorize";
    expect(browserFacingLocation(neon)).toBe(neon);
    expect(browserFacingLocation("https://attacker.example/workspace")).toBeNull();
    expect(browserFacingLocation("http://uarefake.space/")).toBeNull();
  });

  it("proxies guest preview requests to the Kinetic guest-preview route with identity and body intact", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ state: "GUEST_PREVIEW_DISABLED", releaseAuthorized: false }), {
      status: 503, headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const stub = responseStub();
    await proxyToKinetic({
      method: "POST",
      url: "/api/guest-preview/sessions",
      headers: { host: "uarefake.space", authorization: "Bearer guest-token", "content-type": "application/json" },
      body: { grantToken: "opaque-grant" },
    }, stub.res, "/api/guest-preview/sessions");
    expect(stub.status).toBe(503);
    expect(stub.body).toContain("GUEST_PREVIEW_DISABLED");
    const [target, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(target.pathname).toBe("/kinetic/guest-preview/sessions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer guest-token");
    expect(init.body).toBe(JSON.stringify({ grantToken: "opaque-grant" }));
  });

  it("proxies operator catalog requests to Kinetic /api/enterprise/operators unchanged", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      state: "AUTHORIZATION_REQUIRED",
    }), { status: 401, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const stub = responseStub();
    await proxyToKinetic({
      method: "GET",
      url: "/api/enterprise/operators",
      headers: { host: "uarefake.space", accept: "application/json" },
    }, stub.res, "/api/enterprise/operators");
    expect(stub.status).toBe(401);
    expect(stub.body).toContain("AUTHORIZATION_REQUIRED");
    const [target] = fetchMock.mock.calls[0] as unknown as [URL];
    expect(target.pathname).toBe("/api/enterprise/operators");
  });

  it("does not expose the Render host when the upstream callback redirects", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, {
      status: 302,
      headers: {
        location: "https://solvex-kinetic-120-clone.onrender.com/",
        "set-cookie": "sid=abc; HttpOnly; Secure; SameSite=Lax; Path=/",
      },
    })));
    const stub = responseStub();
    await proxyToKinetic({
      method: "GET",
      url: "/api/callback?code=not-a-real-code",
      headers: { host: "uarefake.space", cookie: "state=present" },
    }, stub.res, "/api/callback");
    expect(stub.status).toBe(302);
    expect(stub.headers.get("location")).toBe("/");
    expect(String(stub.headers.get("location"))).not.toContain("onrender.com");
    expect(String(stub.headers.get("set-cookie"))).toContain("sid=abc");
  });

  it("fails closed on an untrusted redirect and an untrusted host", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: "https://attacker.example/workspace" },
    })));
    const untrustedRedirect = responseStub();
    await proxyToKinetic({ method: "GET", url: "/api/login", headers: { host: "uarefake.space" } }, untrustedRedirect.res, "/api/login");
    expect(untrustedRedirect.status).toBe(502);
    expect(untrustedRedirect.body).toContain("UNTRUSTED_REDIRECT");

    const untrustedHost = responseStub();
    await proxyToKinetic({ method: "GET", url: "/api/auth/tenant-session", headers: { host: "evil.example" } }, untrustedHost.res, "/api/auth/tenant-session");
    expect(untrustedHost.status).toBe(400);
    expect(untrustedHost.body).toContain("UNTRUSTED_PUBLIC_HOST");
  });

  it("keeps a nested auth and enterprise function without exceeding the function budget", () => {
    const root = path.resolve(import.meta.dirname, "../api");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          if (!name.startsWith("_")) walk(full);
        } else if (name.endsWith(".ts") && !name.endsWith(".d.ts")) files.push(path.relative(root, full));
      }
    };
    walk(root);
    expect(files).toContain("auth/[...path].ts");
    expect(files).toContain("enterprise/[...path].ts");
    expect(files.length).toBeLessThanOrEqual(12);
  });
});
