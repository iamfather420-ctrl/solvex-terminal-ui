import { afterEach, expect, it, vi } from "vitest";
import { terminalDeploymentHealth } from "./deploymentHealth";

afterEach(() => vi.unstubAllEnvs());

it("reports only a valid Render deployment commit", () => {
  vi.stubEnv("RENDER_GIT_COMMIT", "A".repeat(40));
  vi.stubEnv("WORKSPACE_ROOT", "");
  expect(terminalDeploymentHealth()).toEqual({
    status: "ok", service: "shared-workspace", runner: "waiting", buildCommit: "a".repeat(40),
  });
  vi.stubEnv("RENDER_GIT_COMMIT", "not-a-commit");
  expect(terminalDeploymentHealth().buildCommit).toBeNull();
  vi.stubEnv("RENDER_GIT_COMMIT", "");
  expect(terminalDeploymentHealth().buildCommit).toBeNull();
});
