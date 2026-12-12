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
  });

  it("calls the existing /kinetic/solve endpoint and extracts universalEngine.jitArtifact", async () => {
    process.env.SOLVEX_KINETIC_URL = "https://kinetic.example";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("https://kinetic.example/kinetic/solve");
      return responseFor({
        status: "SOLUTION_GENERATED_DISTRIBUTION_BLOCKED",
        problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
        solution: { solutionId: "SOL-aaaaaaaaaaaaaaaaaaaaaaaa" },
        universalEngine: {
          problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
          jobId: "JOB-aaaaaaaaaaaaaaaaaaaaaaaa",
          paradoxEater: { activatedParadoxIds: ["paradox-1"], activatedCount: 1 },
          jitArtifact: { artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa", source, sha256 },
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await retrieveSolvexJitArtifact({ title: "Test", description: "A bounded enterprise test problem" });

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
    vi.stubGlobal("fetch", vi.fn(async () => responseFor({ universalEngine: { problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa" } })));

    await expect(retrieveSolvexJitArtifact({ title: "Test", description: "A bounded enterprise test problem" }))
      .rejects.toThrow("complete hash-valid JIT artifact");
  });

  it("does not mistake solution regeneration for exact-artifact execution", async () => {
    await expect(executeSolvexJitArtifact({
      artifact: {
        artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa",
        problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
        sha256,
        source,
        productionAuthorized: false,
      },
      record: { input: "boundary" },
    })).rejects.toThrow("EXACT_ARTIFACT_EXECUTION_UNAVAILABLE");
  });
});
