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
    };
  });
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
  const tenantId = input.tenantId?.trim() ?? "";
  if (!/^[A-Za-z0-9:_-]{1,80}$/.test(tenantId)) {
    throw new SolvexAdapterError("Verified tenant identity is required for JIT generation.");
  }
  const body = await request("/kinetic/internal/solve-node-free", {
    method: "POST",
    headers: {
      authorization: `Bearer ${executionToken()}`,
      "x-solvex-tenant-id": tenantId,
    },
    body: JSON.stringify({ ...input, tenantId }),
  });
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

/** Execute only the exact tenant-scoped validator artifact already retrieved and digest-checked by the terminal server. */
export async function executeSolvexJitArtifact(input: { artifact: SolvexJitArtifact; record: Record<string, unknown> }): Promise<Record<string, unknown>> {
  const { artifact, record } = input;
  if (artifact.productionAuthorized !== false ||
      !/^JIT-[A-Za-z0-9_-]{1,80}$/.test(artifact.artifactId) ||
      !/^PRB-[a-f0-9]{24}$/.test(artifact.problemId) ||
      !/^[a-f0-9]{64}$/.test(artifact.sha256) ||
      typeof artifact.source !== "string" || !artifact.source ||
      sha256(artifact.source) !== artifact.sha256) {
    throw new SolvexAdapterError("Exact JIT artifact failed identity, authorization, or SHA-256 validation.");
  }
  if (!record || typeof record !== "object" || Array.isArray(record) || Object.keys(record).length < 1 || Object.keys(record).length > 40) {
    throw new SolvexAdapterError("Exact JIT validator record must contain 1–40 bounded fields.");
  }
  const body = await request("/kinetic/jit/execute", {
    method: "POST",
    headers: { authorization: `Bearer ${executionToken()}` },
    body: JSON.stringify({ source: artifact.source, expectedSha256: artifact.sha256, record }),
  });
  const outcome = body.testOutcome;
  const expectedResult = outcome === "PASS" ? "ACCEPTED" : outcome === "FAIL" ? "REJECTED" : "";
  if (body.state !== "EXECUTED" ||
      body.testType !== "GENERATED_VALIDATOR_CONTRACT" ||
      body.artifactSha256 !== artifact.sha256 ||
      body.result !== expectedResult || !expectedResult ||
      body.executionBoundary !== "IN_PROCESS_RESTRICTED_TEMPLATE_VM" ||
      body.factualVerification !== "UNVERIFIED" ||
      body.independentVerification !== "UNVERIFIED" ||
      body.productionAuthorized !== false ||
      body.delivery !== "BLOCKED" ||
      !Array.isArray(body.missing) || body.missing.some(item => typeof item !== "string")) {
    throw new SolvexAdapterError("Kinetic did not return a valid exact-artifact, fail-closed execution receipt.");
  }
  return body;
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
