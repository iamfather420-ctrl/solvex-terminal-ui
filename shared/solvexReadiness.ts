export type EnterpriseReadinessSummary = {
  intakeReady: boolean;
  databaseConnected: boolean;
  workerConfigured: boolean;
  detail: string;
  engineDetail: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/**
 * Interpret Full-Build's enterprise /readyz contract.
 * A configured worker is not proof of a live execution or a completed dispatch.
 */
export function summarizeEnterpriseReadiness(input: unknown, httpOk: boolean): EnterpriseReadinessSummary {
  const body = asRecord(input);
  const database = asRecord(body.database);
  const worker = asRecord(body.worker);
  const databaseConnected = database.connected === true;
  const workerConfigured = worker.status === "CONFIGURED";
  const workerState = typeof worker.state === "string" ? worker.state : "NOT_REPORTED";
  const runtimeReadiness = typeof worker.readiness === "string" ? worker.readiness : "NOT_REPORTED";
  const intakeReady = httpOk && body.status === "ready" && databaseConnected && workerConfigured;

  const engineDetail = [
    `Worker probe: ${typeof worker.status === "string" ? worker.status : "NOT_REPORTED"}`,
    `state=${workerState}`,
    `runtime_readiness=${runtimeReadiness}`,
    typeof worker.worker_id === "string" ? `worker_id=${worker.worker_id}` : "",
    Array.isArray(worker.missing) && worker.missing.length
      ? `missing=${worker.missing.filter((item): item is string => typeof item === "string").join(",")}`
      : "",
  ].filter(Boolean).join(" · ");

  if (!databaseConnected) {
    return {
      intakeReady: false,
      databaseConnected: false,
      workerConfigured,
      detail: `Enterprise database persistence is not confirmed (HTTP readiness ${httpOk ? "200" : "blocked"}).`,
      engineDetail,
    };
  }

  if (!workerConfigured) {
    return {
      intakeReady: false,
      databaseConnected: true,
      workerConfigured: false,
      detail: `Database connectivity is confirmed, but isolated worker readiness is blocked (${workerState}). Intake remains disabled until Full-Build confirms worker configuration.`,
      engineDetail,
    };
  }

  if (!intakeReady) {
    return {
      intakeReady: false,
      databaseConnected: true,
      workerConfigured: true,
      detail: "Database and worker configuration were reported, but Full-Build did not return a successful ready response. Intake remains disabled.",
      engineDetail,
    };
  }

  const runtimeNote = runtimeReadiness === "LIVE_VERIFIED"
    ? "The worker reports live readiness; this still does not substitute for a signed dispatch receipt."
    : runtimeReadiness === "NOT_REPORTED"
      ? "Worker configuration is present, but runtime readiness was not reported."
      : `Worker configuration is present, but live execution is not verified (${runtimeReadiness}).`;

  return {
    intakeReady: true,
    databaseConnected: true,
    workerConfigured: true,
    detail: `Enterprise database connectivity is confirmed. ${runtimeNote}`,
    engineDetail,
  };
}
