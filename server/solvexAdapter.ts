import { createHash } from "node:crypto";

export interface SolvexProblemInput {
  title: string;
  description: string;
  category?: string;
  tenantId?: string;
  constraints?: string[];
  unknowns?: string[];
  desiredOutcomes?: string[];
}

export interface SolvexJitArtifact {
  artifactId: string;
  problemId: string;
  sha256: string;
  source: string;
  productionAuthorized: false;
}

export class SolvexAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SolvexAdapterError";
  }
}

function baseUrl(): string {
  const raw = process.env.SOLVEX_KINETIC_URL?.trim();
  if (!raw) throw new SolvexAdapterError("SOLVEX_KINETIC_URL is not configured; SOLVEX access is blocked.");
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new SolvexAdapterError("SOLVEX_KINETIC_URL is invalid."); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new SolvexAdapterError("SOLVEX endpoint must be a credential-free HTTP(S) origin.");
  }
  return parsed.toString().replace(/\/$/, "");
}

function executionToken(): string {
  const token = process.env.SOLVEX_EXECUTION_TOKEN?.trim();
  if (!token) throw new SolvexAdapterError("SOLVEX_EXECUTION_TOKEN is not configured; protected SOLVEX operation is blocked.");
  return token;
}

async function request(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const response = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(120_000),
    redirect: "error",
  });
  const text = await response.text();
  if (text.length > 2 * 1024 * 1024) throw new SolvexAdapterError("SOLVEX response exceeded the adapter limit.");
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new SolvexAdapterError(`SOLVEX returned non-JSON HTTP ${response.status}.`); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new SolvexAdapterError("SOLVEX returned an invalid response envelope.");
  if (!response.ok) throw new SolvexAdapterError(`SOLVEX operation failed with HTTP ${response.status}: ${String((body as Record<string, unknown>).error ?? (body as Record<string, unknown>).state ?? "unknown")}`);
  return body as Record<string, unknown>;
}

function sha256(source: string): string {
  return createHash("sha256").update(source, "utf8").digest("hex");
}

function asArtifact(body: Record<string, unknown>): SolvexJitArtifact {
  const nested = body.jitArtifact && typeof body.jitArtifact === "object" ? body.jitArtifact as Record<string, unknown> : null;
  const universal = body.universalEngine && typeof body.universalEngine === "object" ? body.universalEngine as Record<string, unknown> : null;
  const universalArtifact = universal?.jitArtifact && typeof universal.jitArtifact === "object" ? universal.jitArtifact as Record<string, unknown> : null;
  const artifact = nested ?? universalArtifact;
  const source = typeof artifact?.source === "string" ? artifact.source : "";
  const digest = typeof artifact?.sha256 === "string" ? artifact.sha256.toLowerCase() : "";
  const problemId = typeof body.problemId === "string" ? body.problemId : typeof universal?.problemId === "string" ? universal.problemId : "";
  const artifactId = typeof artifact?.artifactId === "string" ? artifact.artifactId : "";
  if (!source || !/^[a-f0-9]{64}$/.test(digest) || sha256(source) !== digest || !problemId || !artifactId) {
    throw new SolvexAdapterError("SOLVEX did not return a complete hash-valid JIT artifact.");
  }
  return { artifactId, problemId, sha256: digest, source, productionAuthorized: false };
}

export async function inspectSolvexReadiness() {
  return request("/readyz");
}

export interface EnterpriseCustomerProblem {
  id: string;
  title: string;
  description: string;
  industry: string;
  constraints: string[];
  status: string;
  created_at: string;
  solution_job_id?: string | null;
  solution_job_status?: string | null;
}

export async function listEnterpriseCustomerProblems(tenantId: string): Promise<EnterpriseCustomerProblem[]> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
    throw new SolvexAdapterError("Verified tenant identity is invalid; customer problem handoff blocked.");
  }
  const body = await request("/api/enterprise/terminal/problems", {
    method: "POST",
    headers: { authorization: `Bearer ${executionToken()}` },
    body: JSON.stringify({ tenant_id: tenantId }),
  });
  if (body.state !== "TENANT_SCOPED_TERMINAL_HANDOFF" || body.tenant_id !== tenantId || !Array.isArray(body.problems)) {
    throw new SolvexAdapterError("Enterprise problem handoff failed tenant or response binding checks.");
  }
  return body.problems.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new SolvexAdapterError("Enterprise problem handoff contained an invalid record.");
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !/^[0-9a-f-]{36}$/i.test(row.id) ||
        typeof row.title !== "string" || typeof row.description !== "string" ||
        typeof row.industry !== "string" || !Array.isArray(row.constraints) ||
        row.constraints.some(value => typeof value !== "string") ||
        typeof row.status !== "string" || typeof row.created_at !== "string") {
      throw new SolvexAdapterError("Enterprise problem handoff record failed schema validation.");
    }
    return {
      id: row.id, title: row.title, description: row.description, industry: row.industry,
      constraints: row.constraints as string[], status: row.status, created_at: new Date(String(row.created_at)).toISOString(),
      solution_job_id: typeof row.solution_job_id === "string" ? row.solution_job_id : null,
      solution_job_status: typeof row.solution_job_status === "string" ? row.solution_job_status : null,
    };
  });
}


/** Starts a tenant-owned bounded trial through the trusted terminal-service bridge. */
export async function startEnterpriseCustomerTrial(input: { problemId: string; tenantId: string; userId: string }): Promise<Record<string, unknown>> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.problemId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.tenantId) ||
      !input.userId.trim() || input.userId.length > 256) {
    throw new SolvexAdapterError("Verified customer, tenant, or problem identity is invalid; trial dispatch blocked.");
  }
  const body = await request(`/api/enterprise/terminal/problems/${encodeURIComponent(input.problemId)}/customer-trial`, {
    method: "POST",
    headers: { authorization: `Bearer ${executionToken()}` },
    body: JSON.stringify({ tenant_id: input.tenantId, user_id: input.userId }),
  });
  if (!["CUSTOMER_TRIAL_DISPATCHED", "CUSTOMER_TRIAL_ALREADY_ACTIVE"].includes(String(body.state)) ||
      typeof body.job_id !== "string") {
    throw new SolvexAdapterError("SOLVEX did not confirm the tenant-bound customer trial dispatch.");
  }
  return body;
}

/** Reads the persisted 21-stage ledger for one job, never a client-generated progress value. */
export async function getEnterpriseCustomerSolutionJob(tenantId: string, jobId: string): Promise<Record<string, unknown>> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    throw new SolvexAdapterError("Verified tenant or solution-job identity is invalid.");
  }
  const body = await request(`/api/enterprise/terminal/solution-jobs/${encodeURIComponent(jobId)}/readback`, {
    method: "POST",
    headers: { authorization: `Bearer ${executionToken()}` },
    body: JSON.stringify({ tenant_id: tenantId }),
  });
  const job = body.job && typeof body.job === "object" && !Array.isArray(body.job)
    ? body.job as Record<string, unknown> : null;
  if (body.state !== "TENANT_SCOPED_TERMINAL_JOB_READBACK" || !job || job.id !== jobId || !Array.isArray(job.stages) || job.stages.length !== 21) {
    throw new SolvexAdapterError("SOLVEX job readback failed tenant binding or 21-stage ledger validation.");
  }
  return job;
}


/** Generation/retrieval only. It does not authorize production or publish anything. */
export async function retrieveSolvexJitArtifact(input: SolvexProblemInput): Promise<{
  artifact: SolvexJitArtifact;
  engine: Record<string, unknown>;
  solution: Record<string, unknown>;
  status: string;
  proofTerminal: Record<string, unknown>;
  independentVerifier: Record<string, unknown>;
}> {
  const body = await request("/kinetic/solve", { method: "POST", body: JSON.stringify(input) });
  const object = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const status = typeof body.status === "string" ? body.status : "UNKNOWN";
  return {
    artifact: asArtifact(body),
    engine: object(body.universalEngine),
    solution: object(body.solution),
    status,
    proofTerminal: object(body.jitProofTerminal),
    independentVerifier: object(body.independentVerifier),
  };
}

/** Exact-artifact execution only. The Full-Build route recomputes the digest. */
export async function executeSolvexJitArtifact(input: { artifact: SolvexJitArtifact; record: Record<string, unknown> }): Promise<Record<string, unknown>> {
  void input;
  throw new SolvexAdapterError(
    "EXACT_ARTIFACT_EXECUTION_UNAVAILABLE: the existing Kinetic service does not expose /kinetic/jit/execute; /kinetic/execute regenerates a solution and cannot be used as exact-artifact execution.",
  );
}

/** Invokes the real Kinetic execution/verification path and binds its generated artifact digest. */
export async function runSolvexVerification(input: SolvexProblemInput & { expectedArtifactSha256?: string }) {
  const body = await request("/kinetic/execute", {
    method: "POST",
    headers: { authorization: `Bearer ${executionToken()}` },
    body: JSON.stringify(input),
  });
  const engine = body.universalEngine && typeof body.universalEngine === "object" ? body.universalEngine as Record<string, unknown> : {};
  const actual = typeof engine.jitArtifactSha256 === "string" ? engine.jitArtifactSha256 : null;
  const expected = input.expectedArtifactSha256?.toLowerCase();
  if (expected && actual !== expected) throw new SolvexAdapterError("SOLVEX verification artifact digest did not match the retrieved artifact.");
  return { ...body, artifactBinding: { expectedSha256: expected ?? null, actualSha256: actual, matched: expected ? actual === expected : null } };
}

export async function retrieveSolvexEvidence(problemId: string) {
  if (!/^PRB-[a-f0-9]{24}$/.test(problemId)) throw new SolvexAdapterError("SOLVEX problem ID is invalid.");
  return request(`/kinetic/problems/${encodeURIComponent(problemId)}`);
}
