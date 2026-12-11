import { describe, expect, it } from "vitest";
import { summarizeEnterpriseReadiness } from "../shared/solvexReadiness";

describe("Full-Build enterprise readiness contract", () => {
  it("requires HTTP success, database connectivity, and the structured configured worker status", () => {
    const result = summarizeEnterpriseReadiness({
      status: "ready",
      database: { connected: true },
      worker: { status: "CONFIGURED", state: "WORKER_CONFIGURATION_PRESENT", readiness: "NOT_LIVE_VERIFIED", missing: [] },
    }, true);

    expect(result.intakeReady).toBe(true);
    expect(result.databaseConnected).toBe(true);
    expect(result.workerConfigured).toBe(true);
    expect(result.detail).toContain("live execution is not verified");
    expect(result.engineDetail).toContain("runtime_readiness=NOT_LIVE_VERIFIED");
  });

  it("blocks intake when the worker probe is blocked even if the database is connected", () => {
    const result = summarizeEnterpriseReadiness({
      status: "not_ready",
      database: { connected: true },
      worker: { status: "BLOCKED", state: "WORKER_HEALTH_UNAVAILABLE", missing: [] },
    }, false);

    expect(result.intakeReady).toBe(false);
    expect(result.databaseConnected).toBe(true);
    expect(result.workerConfigured).toBe(false);
    expect(result.detail).toContain("worker readiness is blocked");
    expect(result.engineDetail).toContain("WORKER_HEALTH_UNAVAILABLE");
  });

  it("blocks intake when database connectivity is absent even if worker configuration is present", () => {
    const result = summarizeEnterpriseReadiness({
      status: "not_ready",
      database: { connected: false },
      worker: { status: "CONFIGURED", state: "WORKER_CONFIGURATION_PRESENT" },
    }, false);

    expect(result.intakeReady).toBe(false);
    expect(result.databaseConnected).toBe(false);
    expect(result.workerConfigured).toBe(true);
    expect(result.detail).toContain("database persistence is not confirmed");
  });

  it("does not accept the legacy boolean worker shape as the new readiness contract", () => {
    const result = summarizeEnterpriseReadiness({
      status: "ready",
      database: { connected: true },
      worker: { configured: true },
    }, true);

    expect(result.intakeReady).toBe(false);
    expect(result.workerConfigured).toBe(false);
  });

  it("does not treat an HTTP failure as ready even if the payload says ready", () => {
    const result = summarizeEnterpriseReadiness({
      status: "ready",
      database: { connected: true },
      worker: { status: "CONFIGURED", state: "WORKER_CONFIGURATION_PRESENT" },
    }, false);

    expect(result.intakeReady).toBe(false);
  });
});
