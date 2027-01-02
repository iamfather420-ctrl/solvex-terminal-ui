import { describe, expect, it, vi } from "vitest";
import { createProductGatewayHandler, isProductGatewayHost, parseProductRoute } from "./productGateway";

/**
 * MOCKED Full-Build contract: fetch is stubbed; no live Kinetic call is made.
 * These tests prove the terminal gateway's fail-closed behavior against the
 * documented GET /api/products/:id[/open|/download] contract only.
 */

const PRODUCT_ID = "prod-11111111-2222-4333-8444-555555555555";
const SHA = "a".repeat(64);

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    productId: PRODUCT_ID,
    tenantId: "tenant-a",
    title: "Clinic scheduler",
    productType: "web_app",
    status: "PASSED",
    availability: "GENERATED_VERIFIED_LOCAL",
    releaseAuthorization: false,
    artifactSha256: SHA,
    evidenceSha256: "b".repeat(64),
    problemId: "problem-1",
    solutionJobId: "job-1",
    ...overrides,
  };
}

function stubRes() {
  const headers = new Map<string, string>();
  let status = 0;
  let body = "";
  const res: any = {
    headersSent: false,
    status(code: number) { status = code; return res; },
    set(name: string, value: string) { headers.set(name.toLowerCase(), value); return res; },
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); return res; },
    json(value: unknown) { body = JSON.stringify(value); res.headersSent = true; return res; },
    end(value?: Buffer) { if (value) body = value.toString("utf8"); res.headersSent = true; return res; },
  };
  return { res, headers, get status() { return status; }, get body() { return body; } };
}

function mockFetch(opts: {
  sessionStatus?: number;
  sessionTenant?: string;
  manifestBody?: unknown;
  manifestStatus?: number;
  openBody?: string;
  verifyBody?: unknown;
  verifyStatus?: number;
}) {
  return vi.fn(async (url: URL) => {
    if (url.pathname === "/api/auth/tenant-session") {
      const status = opts.sessionStatus ?? 200;
      return new Response(
        JSON.stringify(
          status === 200
            ? { tenant: { tenant_id: opts.sessionTenant ?? "tenant-a", user_id: "user-1" } }
            : { state: "UNAUTHENTICATED" },
        ),
        { status, headers: { "content-type": "application/json" } },
      );
    }
    if (url.pathname === `/api/enterprise/products/${PRODUCT_ID}`) {
      return new Response(JSON.stringify(opts.manifestBody ?? manifest()), {
        status: opts.manifestStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === `/api/enterprise/products/${PRODUCT_ID}/open`) {
      return new Response(opts.openBody ?? "<!doctype html><title>Clinic scheduler</title>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }
    if (url.pathname === `/api/enterprise/products/${PRODUCT_ID}/verify-artifact`) {
      return new Response(
        JSON.stringify(
          opts.verifyBody ?? {
            state: "STAGE22_ARTIFACT_VERIFICATION",
            verification: "MATCH",
            productId: PRODUCT_ID,
            expectedBundleSha256: SHA,
            actualBundleSha256: SHA,
            reason: "BUNDLE_AND_ARTIFACT_DIGESTS_MATCH",
          },
        ),
        { status: opts.verifyStatus ?? 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.pathname === `/api/enterprise/products/${PRODUCT_ID}/download`) {
      return new Response("artifact-bytes", {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      });
    }
    return new Response("{}", { status: 404 });
  });
}

async function run(path: string, fetchImpl: ReturnType<typeof mockFetch>, host = "uarefake.space") {
  const handler = createProductGatewayHandler({
    fetchImpl: fetchImpl as unknown as typeof fetch,
    upstreamBase: "https://solvex-kinetic-120-clone.onrender.com",
  });
  const stub = stubRes();
  await handler(
    { method: "GET", originalUrl: path, headers: { host, cookie: "sid=session" } } as any,
    stub.res,
  );
  return stub;
}

describe("product gateway routing", () => {
  it("parses manifest/open/download and rejects malformed ids", () => {
    expect(parseProductRoute(`/api/products/${PRODUCT_ID}`)).toEqual({ productId: PRODUCT_ID, action: "manifest" });
    expect(parseProductRoute(`/api/products/${PRODUCT_ID}/open`)).toEqual({ productId: PRODUCT_ID, action: "open" });
    expect(parseProductRoute(`/api/products/${PRODUCT_ID}/download`)).toEqual({ productId: PRODUCT_ID, action: "download" });
    expect(parseProductRoute(`/api/products/${PRODUCT_ID}/verify-artifact`)).toEqual({ productId: PRODUCT_ID, action: "verify-artifact" });
    expect(parseProductRoute("/api/products/../open")).toBeNull();
    expect(parseProductRoute("/api/products/x")).toBeNull();
    expect(parseProductRoute(`/api/products/${PRODUCT_ID}/delete`)).toBeNull();
    expect(isProductGatewayHost("uarefake.space")).toBe(true);
    expect(isProductGatewayHost("evil.example")).toBe(false);
  });
});

describe("product gateway fail-closed auth (mocked contract)", () => {
  it("unauthenticated: 401 and the product is never fetched", async () => {
    const fetchImpl = mockFetch({ sessionStatus: 401 });
    const stub = await run(`/api/products/${PRODUCT_ID}/open`, fetchImpl);
    expect(stub.status).toBe(401);
    expect(stub.body).toContain("AUTHENTICATION_REQUIRED");
    expect(fetchImpl.mock.calls.map(c => (c[0] as URL).pathname)).toEqual(["/api/auth/tenant-session"]);
  });

  it("tenant mismatch: 403 and open/download bytes are never fetched", async () => {
    const fetchImpl = mockFetch({ sessionTenant: "tenant-b" });
    const stub = await run(`/api/products/${PRODUCT_ID}/download`, fetchImpl);
    expect(stub.status).toBe(403);
    expect(stub.body).toContain("PRODUCT_TENANT_MISMATCH");
    expect(fetchImpl.mock.calls.map(c => (c[0] as URL).pathname)).not.toContain(
      `/api/products/${PRODUCT_ID}/download`,
    );
  });

  it("manifest without tenantId fails closed", async () => {
    const { tenantId: _dropped, ...noTenant } = manifest();
    const stub = await run(`/api/products/${PRODUCT_ID}`, mockFetch({ manifestBody: noTenant }));
    expect(stub.status).toBe(502);
    expect(stub.body).toContain("PRODUCT_MANIFEST_INVALID");
  });

  it("untrusted host is refused before any upstream call", async () => {
    const fetchImpl = mockFetch({});
    const stub = await run(`/api/products/${PRODUCT_ID}`, fetchImpl, "evil.example");
    expect(stub.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("product gateway authorized flow (mocked contract)", () => {
  it("returns a labelled manifest: generated-verified-local is not published", async () => {
    const stub = await run(`/api/products/${PRODUCT_ID}`, mockFetch({}));
    expect(stub.status).toBe(200);
    const body = JSON.parse(stub.body);
    expect(body.artifactSha256).toBe(SHA);
    expect(body.evidenceSha256).toBe("b".repeat(64));
    expect(body.releaseAuthorized).toBe(false);
    expect(body.releaseLabel).toContain("Not release-authorized");
    expect(body.availabilityLabel).toContain("not published");
    expect(body.openUrl).toBe(`/api/products/${PRODUCT_ID}/open`);
    expect(body.downloadUrl).toBe(`/api/products/${PRODUCT_ID}/download`);
    expect(body.problemUrl).toBe("/verification/job-1");
  });

  it("serves open HTML sandboxed and frameable only by this origin", async () => {
    const stub = await run(`/api/products/${PRODUCT_ID}/open`, mockFetch({}));
    expect(stub.status).toBe(200);
    expect(stub.body).toContain("Clinic scheduler");
    expect(stub.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(stub.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    expect(stub.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
    expect(stub.headers.get("cache-control")).toBe("no-store");
  });

  it("serves download as an attachment", async () => {
    const stub = await run(`/api/products/${PRODUCT_ID}/download`, mockFetch({}));
    expect(stub.status).toBe(200);
    expect(stub.body).toBe("artifact-bytes");
    expect(stub.headers.get("content-disposition")).toContain("attachment");
  });
});

describe("product gateway blocked products (mocked contract)", () => {
  it.each(["BLOCKED", "UNAVAILABLE", "NOT_AVAILABLE", "FAILED", "WITHDRAWN", "NOT_GENERATED", "UNKNOWN"])(
    "%s manifest: open/download refused 409 PRODUCT_BLOCKED before fetching bytes",
    async state => {
      for (const action of ["open", "download"]) {
        const fetchImpl = mockFetch({
          manifestBody: manifest({ status: state, availability: state }),
        });
        const stub = await run(`/api/products/${PRODUCT_ID}/${action}`, fetchImpl);
        expect(stub.status).toBe(409);
        expect(stub.body).toContain("PRODUCT_BLOCKED");
        const paths = fetchImpl.mock.calls.map(c => (c[0] as URL).pathname);
        expect(paths).not.toContain(`/api/enterprise/products/${PRODUCT_ID}/${action}`);
      }
    },
  );

  it("blocked availability wins over a passed status, and vice versa", async () => {
    for (const overrides of [
      { status: "PASSED", availability: "BLOCKED" },
      { status: "BLOCKED", availability: "GENERATED_VERIFIED_LOCAL" },
      // Real BLOCKED pair Full-Build emits.
      { status: "BLOCKED", availability: "NOT_AVAILABLE" },
      { status: "FAILED", availability: "NOT_AVAILABLE" },
    ]) {
      const fetchImpl = mockFetch({ manifestBody: manifest(overrides) });
      const stub = await run(`/api/products/${PRODUCT_ID}/open`, fetchImpl);
      expect(stub.status).toBe(409);
      expect(fetchImpl.mock.calls.map(c => (c[0] as URL).pathname)).not.toContain(
        `/api/enterprise/products/${PRODUCT_ID}/open`,
      );
    }
  });

  it("absent/UNKNOWN status or availability fails closed 409, bytes never fetched", async () => {
    const { status: _s, availability: _a, ...noPair } = manifest();
    for (const manifestBody of [
      noPair,
      manifest({ status: "UNKNOWN", availability: "UNKNOWN" }),
      manifest({ status: "PASSED", availability: "NOT_AVAILABLE" }),
      manifest({ status: "PASSED", availability: undefined }),
      manifest({ status: undefined, availability: "GENERATED_VERIFIED_LOCAL" }),
    ]) {
      for (const action of ["open", "download"]) {
        const fetchImpl = mockFetch({ manifestBody });
        const stub = await run(`/api/products/${PRODUCT_ID}/${action}`, fetchImpl);
        expect(stub.status).toBe(409);
        expect(stub.body).toContain("PRODUCT_BLOCKED");
        expect(fetchImpl.mock.calls.map(c => (c[0] as URL).pathname)).not.toContain(
          `/api/enterprise/products/${PRODUCT_ID}/${action}`,
        );
      }
      const stub = await run(`/api/products/${PRODUCT_ID}`, mockFetch({ manifestBody }));
      expect(JSON.parse(stub.body).openable).toBe(false);
    }
  });

  it("blocked manifest route still returns the honestly labelled manifest", async () => {
    const stub = await run(
      `/api/products/${PRODUCT_ID}`,
      mockFetch({ manifestBody: manifest({ status: "BLOCKED", availability: "BLOCKED" }) }),
    );
    expect(stub.status).toBe(200);
    const body = JSON.parse(stub.body);
    expect(body.openable).toBe(false);
    expect(body.status).toBe("BLOCKED");
    expect(body.availabilityLabel).toBe("Blocked");
    expect(body.verifyUrl).toBe(`/api/products/${PRODUCT_ID}/verify-artifact`);
  });
});

describe("product gateway verify-artifact (mocked contract)", () => {
  it.each(["MATCH", "MISMATCH", "BLOCKED"])(
    "passes %s through labelled, never upgraded",
    async verification => {
      const stub = await run(
        `/api/products/${PRODUCT_ID}/verify-artifact`,
        mockFetch({
          verifyBody: {
            state: "STAGE22_ARTIFACT_VERIFICATION",
            verification,
            productId: PRODUCT_ID,
            reason: "TEST_REASON",
          },
        }),
      );
      expect(stub.status).toBe(200);
      const body = JSON.parse(stub.body);
      expect(body.verification).toBe(verification);
      expect(body.verificationLabel).toContain(verification);
      expect(body.reason).toBe("TEST_REASON");
    },
  );

  it("tenant mismatch is refused before verify-artifact is fetched", async () => {
    const fetchImpl = mockFetch({ sessionTenant: "tenant-b" });
    const stub = await run(`/api/products/${PRODUCT_ID}/verify-artifact`, fetchImpl);
    expect(stub.status).toBe(403);
    expect(stub.body).toContain("PRODUCT_TENANT_MISMATCH");
    expect(fetchImpl.mock.calls.map(c => (c[0] as URL).pathname)).not.toContain(
      `/api/enterprise/products/${PRODUCT_ID}/verify-artifact`,
    );
  });

  it("unrecognized verification payload fails closed, never MATCH", async () => {
    const stub = await run(
      `/api/products/${PRODUCT_ID}/verify-artifact`,
      mockFetch({ verifyBody: { verification: "PROBABLY_FINE", productId: PRODUCT_ID } }),
    );
    expect(stub.status).toBe(502);
    expect(stub.body).not.toContain("MATCH");
  });

  it("verification for a different product fails closed", async () => {
    const stub = await run(
      `/api/products/${PRODUCT_ID}/verify-artifact`,
      mockFetch({ verifyBody: { verification: "MATCH", productId: "prod-other-123456" } }),
    );
    expect(stub.status).toBe(502);
  });
});
