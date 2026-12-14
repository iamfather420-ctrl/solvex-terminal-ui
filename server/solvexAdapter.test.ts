import { afterEach, describe, expect, it, vi } from "vitest";
import { executeSolvexJitArtifact, retrieveSolvexJitArtifact } from "./solvexAdapter";

describe("SOLVEX Kinetic adapter credential boundary", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SOLVEX_KINETIC_URL;
    delete process.env.SOLVEX_EXECUTION_TOKEN;
  });

  it("does not retrieve or generate JIT artifacts directly from the terminal service", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(retrieveSolvexJitArtifact({
      title: "Test",
      description: "A bounded enterprise test problem",
      tenantId: "tenant:customer-1",
    })).rejects.toThrow("SIGNED_ENTERPRISE_WORKER_DISPATCH_REQUIRED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not execute exact JIT artifacts with a terminal-held Kinetic credential", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(executeSolvexJitArtifact({
      artifact: {
        artifactId: "JIT-aaaaaaaaaaaaaaaaaaaaaaaa",
        problemId: "PRB-aaaaaaaaaaaaaaaaaaaaaaaa",
        sha256: "a".repeat(64),
        source: "not-exposed-to-terminal",
        productionAuthorized: false,
      },
      record: { input: "bounded-test" },
    })).rejects.toThrow("SIGNED_ENTERPRISE_WORKER_DISPATCH_REQUIRED");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
