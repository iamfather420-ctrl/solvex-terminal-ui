import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { executeSolvexJitArtifact, retrieveSolvexJitArtifact } from "./solvexAdapter";

const source = 'export function validateRecord(record) { return { ok: Boolean(record.input), missing: [] }; }';
const sha256 = createHash("sha256").update(source, "utf8").digest("hex");

const responseFor = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
});

describe("SOLVEX Kinetic adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SOLVEX_KINETIC_URL;
    delete process.env.SOLVEX_EXECUTION_TOKEN;
  });

  it("uses the tenant-bound internal Kinetic route and extracts its exact JIT source", async () => {
    process.env.SOLVEX_KINETIC_URL = "https://kinetic.example";
    process.env.SOLVEX_EXECUTION_TOKEN = "test-execution-token";
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://kinetic.example/kinetic/internal/solve-node-free");
      const headers = init?.headers as Record<string, string>;
      expect(headers.authorization).toBe("Bearer test-execution-token");
      expect(headers["x-solvex-tenant-id"]).toBe("tenant:customer-1");
      const requestBody = JSON.parse(String(init?.body));
      expect(requestBody.tenantId).toBe("tenant:customer-1");
      return responseFor({
        status: "UNIVERSAL_CANDIDATE_SANDBOX_ACCEPTED_DISTRIBUTION_BLOCKED",
        problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
        solution: { solutionId: "SOL-aaaaaaaaaaaaaaaaaaaaaaaa" },
        jitArtifact: { artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa", source, sha256 },
        universalEngine: {
          problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
          jobId: "JOB-aaaaaaaaaaaaaaaaaaaaaaaa",
          paradoxEater: { activatedParadoxIds: ["paradox-1"], activatedCount: 1 },
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await retrieveSolvexJitArtifact({ title: "Test", description: "A bounded enterprise test problem", tenantId: "tenant:customer-1" });

    expect(result.artifact).toMatchObject({
      artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa",
      problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
      sha256,
      source,
      productionAuthorized: false,
    });
    expect(result.engine).toMatchObject({ jobId: "JOB-aaaaaaaaaaaaaaaaaaaaaaaa" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("fails closed when the existing engine does not return a complete artifact", async () => {
    process.env.SOLVEX_KINETIC_URL = "https://kinetic.example";
    process.env.SOLVEX_EXECUTION_TOKEN = "test-execution-token";
    vi.stubGlobal("fetch", vi.fn(async () => responseFor({ universalEngine: { problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa" } })));

    await expect(retrieveSolvexJitArtifact({
      title: "Test", description: "A bounded enterprise test problem", tenantId: "tenant:customer-1",
    })).rejects.toThrow("complete hash-valid JIT artifact");
  });

  it("executes the exact digest-bound JIT artifact through Kinetic without regenerating a solution", async () => {
    process.env.SOLVEX_KINETIC_URL = "https://kinetic.example";
    process.env.SOLVEX_EXECUTION_TOKEN = "test-execution-token";
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://kinetic.example/kinetic/jit/execute");
      const headers = init?.headers as Record<string, string>;
      expect(headers.authorization).toBe("Bearer test-execution-token");
      const body = JSON.parse(String(init?.body));
      expect(body).toEqual({ source, expectedSha256: sha256, record: { input: "boundary" } });
      return responseFor({
        contract: "SOLVEX_JIT_EXECUTION_RECEIPT_V1",
        state: "EXECUTED",
        testType: "GENERATED_VALIDATOR_CONTRACT",
        result: "ACCEPTED",
        testOutcome: "PASS",
        missing: [],
        artifactSha256: sha256,
        executionBoundary: "IN_PROCESS_RESTRICTED_TEMPLATE_VM",
        factualVerification: "UNVERIFIED",
        independentVerification: "UNVERIFIED",
        productionAuthorized: false,
        delivery: "BLOCKED",
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await executeSolvexJitArtifact({
      artifact: {
        artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa",
        problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
        sha256,
        source,
        productionAuthorized: false,
      },
      record: { input: "boundary" },
    });

    expect(result).toMatchObject({ state: "EXECUTED", testOutcome: "PASS", artifactSha256: sha256, productionAuthorized: false, delivery: "BLOCKED" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("refuses a changed artifact before contacting Kinetic", async () => {
    process.env.SOLVEX_KINETIC_URL = "https://kinetic.example";
    process.env.SOLVEX_EXECUTION_TOKEN = "test-execution-token";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(executeSolvexJitArtifact({
      artifact: {
        artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa",
        problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
        sha256,
        source: source + " // changed",
        productionAuthorized: false,
      },
      record: { input: "boundary" },
    })).rejects.toThrow("SHA-256 validation");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
