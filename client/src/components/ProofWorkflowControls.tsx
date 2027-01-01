import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Circle, LoaderCircle, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { parseProductReadback, withProductReadbackFields } from "@shared/productReadback";
import { ProductReadbackNotice } from "@/components/ProductReadbackNotice";

type Problem = {
  id: string;
  title: string;
  status: string;
  solution_job_id?: string | null;
  solution_job_status?: string | null;
};
type Stage = {
  stage_number: number;
  stage_name: string;
  status: string;
  reason?: string | null;
  duration_ms?: number | null;
  source_sha256?: string | null;
  recorded_at?: string | null;
  customer_evidence?: Record<string, unknown>;
};
type Job = {
  id?: string;
  status?: string;
  stages?: Stage[];
  source_sha256?: string | null;
  jit_candidate_sha256?: string | null;
  jit_candidate_format?: string | null;
  guest_test_available?: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  // Stage 22 product readback fields, present only when a product exists.
  productId?: unknown;
  productUrl?: unknown;
  productStatus?: unknown;
  productAvailability?: unknown;
  availability?: unknown;
  artifactSha256?: unknown;
  releaseAuthorization?: unknown;
  product?: unknown;
};
type ApiPayload = {
  state?: string;
  message?: string;
  reason?: string;
  problems?: Problem[];
  job_id?: string;
  job?: Job;
  trial_scope?: string;
  worker_readiness?: { status?: string };
  worker_state?: string;
  worker_failure_stage?: string;
  worker_missing?: string[];
  grantToken?: string;
  grantId?: string;
  production_release_authorized?: boolean;
  delivery_authorized?: boolean;
  productId?: unknown;
  productUrl?: unknown;
  productStatus?: unknown;
  productAvailability?: unknown;
  availability?: unknown;
  artifactSha256?: unknown;
  releaseAuthorization?: unknown;
  product?: unknown;
};

async function readApi(response: Response): Promise<ApiPayload> {
  const raw = await response.text();
  let payload: ApiPayload = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed as ApiPayload;
  } catch {
    const contentType = response.headers.get("content-type") || "unknown";
    throw new Error(`Enterprise API returned a non-JSON response (HTTP ${response.status}, ${contentType}). The gateway did not return an enterprise receipt.`);
  }
  if (!response.ok) {
    const base = payload.message || payload.reason || payload.state || `Enterprise request failed (HTTP ${response.status}).`;
    const diagnostics = [
      payload.worker_state ? `Worker state: ${payload.worker_state}` : "",
      payload.worker_failure_stage ? `Worker failure stage: ${payload.worker_failure_stage}` : "",
      payload.worker_missing?.length ? `Missing or invalid worker configuration: ${payload.worker_missing.join(", ")}` : "",
    ].filter(Boolean);
    throw new Error([base, ...diagnostics].join(" — "));
  }
  return payload;
}

const terminalStates = new Set(["FAILED", "BLOCKED", "REVIEW_REQUIRED", "HUMAN_REVIEW_ACCEPTED", "HUMAN_REVIEW_REJECTED"]);
const SAFE_TERMINAL_EVIDENCE_KEYS = [
  "kinetic_execution",
  "candidate_attached",
  "kinetic_engine_status",
  "kinetic_problem_id",
  "kinetic_job_id",
  "kinetic_jit_artifact_sha256",
  "jit_artifact_readback_verified",
  "jit_artifact_source_bytes",
  "jit_artifact_source_sha256",
  "jit_artifact_execution_verified",
  "jit_artifact_execution_state",
  "jit_artifact_sha256",
  "jit_artifact_problem_id",
  "jit_artifact_execution_boundary",
  "jit_artifact_valid_record_outcome",
  "jit_artifact_invalid_record_outcome",
  "jit_artifact_required_entity_count",
  "jit_artifact_missing_field_rejected",
  "jit_artifact_valid_duration_ms",
  "jit_artifact_invalid_duration_ms",
  "verification_status",
  "payload_sha256",
  "bytes",
  "customer_text_stored_in_evidence",
] as const;

function terminalEvidenceLines(evidence?: Record<string, unknown>): string[] {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return [];
  return SAFE_TERMINAL_EVIDENCE_KEYS.flatMap(key => {
    const value = evidence[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return [`  ${key}: ${String(value).slice(0, 240)}`];
    }
    return [];
  });
}


export function ProofWorkflowControls({ authenticated }: { authenticated: boolean }) {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [testingCandidate, setTestingCandidate] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selected = useMemo(() => problems.find(problem => problem.id === selectedId) ?? problems[0] ?? null, [problems, selectedId]);
  const selectedJob = selected?.solution_job_id ? jobs[selected.solution_job_id] : undefined;
  const active = Boolean(selectedJob?.status && !terminalStates.has(selectedJob.status));

  const load = useCallback(async (quiet = false) => {
    if (!authenticated) {
      setProblems([]);
      setJobs({});
      setSelectedId("");
      return;
    }
    if (!quiet) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/enterprise/problems?limit=50", { credentials: "include", cache: "no-store" });
      const payload = await readApi(response);
      const next = Array.isArray(payload.problems) ? payload.problems : [];
      setProblems(next);
      setSelectedId(current => current && next.some(problem => problem.id === current) ? current : next[0]?.id ?? "");
      const entries = await Promise.all(next.filter(problem => problem.solution_job_id).map(async problem => {
        const jobId = problem.solution_job_id as string;
        try {
          const jobResponse = await fetch(`/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}`, { credentials: "include", cache: "no-store" });
          const jobPayload = await readApi(jobResponse);
          return [jobId, withProductReadbackFields(jobPayload.job ?? {}, jobPayload)] as const;
        } catch {
          return [jobId, { status: "READBACK_UNAVAILABLE" }] as const;
        }
      }));
      setJobs(Object.fromEntries(entries));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer proof workflow could not be loaded.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const jobId = selected?.solution_job_id;
    if (!authenticated || !active || !jobId) return;
    let stopped = false;
    const refreshCurrentJob = async () => {
      try {
        const response = await fetch(`/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}`, {
          credentials: "include",
          cache: "no-store",
        });
        const payload = await readApi(response);
        if (!stopped) setJobs(current => ({ ...current, [jobId]: withProductReadbackFields(payload.job ?? {}, payload) }));
      } catch {
        // Keep the last authenticated receipt snapshot visible during a transient poll failure.
      }
    };
    void refreshCurrentJob();
    const timer = window.setInterval(() => { void refreshCurrentJob(); }, 1200);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [authenticated, active, selected?.solution_job_id]);

  const startTrial = async () => {
    if (!selected || starting) return;
    setStarting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/enterprise/problems/${encodeURIComponent(selected.id)}/customer-trial`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await readApi(response);
      setNotice(`Customer trial accepted: ${payload.state || "DISPATCHED"}. Job ${payload.job_id || "created"}. Production release, delivery, and payment remain unauthorized.`);
      await load(true);
      if (payload.job_id) {
        setProblems(current => current.map(problem => problem.id === selected.id
          ? { ...problem, solution_job_id: payload.job_id, solution_job_status: "QUEUED" }
          : problem));
        setJobs(current => ({ ...current, [payload.job_id as string]: current[payload.job_id as string] ?? { status: "QUEUED" } }));
        try {
          const jobResponse = await fetch(`/api/enterprise/solution-jobs/${encodeURIComponent(payload.job_id)}`, {
            credentials: "include",
            cache: "no-store",
          });
          const jobPayload = await readApi(jobResponse);
          setJobs(current => ({ ...current, [payload.job_id as string]: withProductReadbackFields(jobPayload.job ?? {}, jobPayload) }));
        } catch {
          // The active-job poll will retry; dispatch acceptance remains distinct from readback.
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer trial was not confirmed.");
    } finally {
      setStarting(false);
    }
  };

  const startCustomerJitTest = async () => {
    const jobId = selected?.solution_job_id;
    if (!jobId || testingCandidate) return;
    setTestingCandidate(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}/guest-test-grants`,
        {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const payload = await readApi(response);
      if (!payload.grantToken) throw new Error("The enterprise service did not return a customer test grant.");
      window.sessionStorage.setItem("solvex.customer.guest-test-grant", payload.grantToken);
      window.location.assign(`/guest-preview?jobId=${encodeURIComponent(jobId)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer JIT test grant was not confirmed.");
      setTestingCandidate(false);
    }
  };

  const stages = Array.isArray(selectedJob?.stages) ? selectedJob.stages : [];
  const passedStages = stages.filter(stage => stage.status === "PASSED").length;
  const runningStage = stages.find(stage => stage.status === "RUNNING");
  const stoppedStage = stages.find(stage => stage.status === "FAILED" || stage.status === "BLOCKED");
  const hasJob = Boolean(selected?.solution_job_id);
  const jobStatus = selectedJob?.status ?? selected?.solution_job_status ?? "";
  // A queued job already has its 21-stage receipt rows, but has not yet been
  // dispatched. Keep the customer start control available for that exact job.
  const canStartTrial = Boolean(selected) && (!hasJob || jobStatus === "QUEUED");

  return (
    <section className="panel" aria-label="SOLVEX customer candidate trial" style={{ marginTop: 16 }}>
      <div className="panel-topline">
        <div className="panel-title"><ShieldCheck size={16} /><span>CUSTOMER SOLUTION + TEST TERMINAL</span></div>
        <span className="status-text status-blocked">PRODUCTION RELEASE LOCKED</span>
      </div>
      <div style={{ padding: 16, display: "grid", gap: 12 }}>
        <p className="lede">Submit the problem, start its bounded candidate run, and watch the recorded test stages here. The trial is tenant-scoped; it does not authorize production execution, independent approval, delivery, or payment.</p>
        {!authenticated && <p className="status-text">Sign in to your verified tenant to start a customer-controlled trial.</p>}
        {authenticated && (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <span className="status-text">{loading ? "LOADING CUSTOMER PROBLEMS…" : `${problems.length} TENANT PROBLEM(S)`}</span>
              <button type="button" className="button button-small" onClick={() => void load()} disabled={loading}><RefreshCw size={13} /> Refresh</button>
            </div>
            {problems.length > 0 && (
              <>
                <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)" }}>
                  Select submitted problem
                  <select value={selected?.id ?? ""} onChange={event => setSelectedId(event.target.value)} style={{ background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9 }}>
                    {problems.map(problem => <option key={problem.id} value={problem.id}>{problem.title} · {problem.status}</option>)}
                  </select>
                </label>
                {selected && (
                  <div className="terminal-status">
                    <span className="terminal-status-label">CUSTOMER PROBLEM</span>
                    <strong>{selected.title}</strong>
                    <p>{selected.id}</p>
                    <p className="status-text">Intake: {selected.status}</p>
                  </div>
                )}
                {canStartTrial && selected && (
                  <div style={{ display: "grid", gap: 8 }}>
                    <p className="status-text">{hasJob ? "A candidate job is queued with its 21 stages initialized. Start dispatches this existing job; it does not create a duplicate." : "No candidate job is attached yet. Starting a trial uses the verified tenant session and the problem already persisted for this tenant."}</p>
                    <button className="button" type="button" disabled={starting} onClick={() => void startTrial()}><Play size={15} /> {starting ? "STARTING CUSTOMER TRIAL…" : hasJob ? "START BOUNDED TEST" : "START SOLUTION + BOUNDED TEST"}</button>
                  </div>
                )}
                {hasJob && jobStatus === "REVIEW_REQUIRED" && selectedJob?.source_sha256 && selectedJob?.jit_candidate_sha256 && selectedJob?.jit_candidate_format === "node-esm-default-function-v1" && selectedJob?.guest_test_available === true && (
                  <div style={{ display: "grid", gap: 8, border: "1px solid var(--line-strong)", borderRadius: 8, padding: 12 }}>
                    <div className="panel-title">STAGE 4 · CUSTOMER JIT CANDIDATE TEST</div>
                    <p className="status-text">The exact candidate artifact is ready for a bounded customer-controlled test. The grant is tenant-owned, short-lived, digest-bound, and limited to three runs. Stage 5 independent verification remains separate and cannot begin until a successful Stage 4 receipt is persisted.</p>
                    <p className="status-text">Candidate SHA-256: <code>{selectedJob.jit_candidate_sha256}</code></p>
                    <button className="button" type="button" disabled={testingCandidate} onClick={() => void startCustomerJitTest()}>
                      <Play size={15} /> {testingCandidate ? "PREPARING CUSTOMER TEST…" : "TEST EXACT JIT CANDIDATE"}
                    </button>
                  </div>
                )}
                {hasJob && jobStatus === "REVIEW_REQUIRED" && selectedJob?.jit_candidate_sha256 && selectedJob?.guest_test_available === false && (
                  <div className="terminal-status">
                    JIT candidate persisted. Customer Stage 4 execution is currently disabled until the isolated guest runner passes its production execution probe.
                  </div>
                )}
                {hasJob && (
                  <div className="terminal-status">
                    <span className="terminal-status-label">SOLUTION JOB</span>
                    <strong>{selectedJob?.status ?? selected?.solution_job_status ?? "LOADING"}</strong>
                    {selectedJob?.source_sha256 && <p className="status-text" style={{ overflowWrap: "anywhere" }}>Candidate SHA-256: {selectedJob.source_sha256}</p>}
                    <p className="status-text">The exact job and every stage state are read back from the enterprise service. A stage is checked off only after its receipt is persisted and returned.</p>
                    <ProductReadbackNotice readback={parseProductReadback(selectedJob, { jobStatus })} />
                  </div>
                )}
                <section aria-label="Live SOLVEX execution terminal" style={{ border: "1px solid var(--line-strong)", borderRadius: 8, overflow: "hidden", background: "#080d0c", marginTop: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", background: "#111a17", borderBottom: "1px solid var(--line)", fontFamily: "ui-monospace, monospace", fontSize: 10, letterSpacing: ".08em" }}>
                    <span style={{ color: "var(--lime, #c7f36b)" }}>SOLVEX · LIVE EXECUTION TERMINAL</span>
                    <span style={{ color: selectedJob?.status === "RUNNING" ? "var(--lime, #c7f36b)" : "var(--muted)" }}>{selectedJob?.status ?? "AWAITING JOB"}</span>
                  </div>
                  <pre style={{ margin: 0, padding: 14, maxHeight: 340, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#d8e5dc", font: "11px/1.75 ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                    {[
                      "SOLVEX SERVER-RECORDED EXECUTION STREAM",
                      "PROVE BEFORE POWER",
                      selectedJob?.id || selected?.solution_job_id ? `JOB_ID  ${selectedJob?.id ?? selected?.solution_job_id}` : "JOB_ID  awaiting customer trial",
                      `JOB_STATE  ${selectedJob?.status ?? selected?.solution_job_status ?? "NOT_STARTED"}`,
                      selectedJob?.source_sha256 ? `CANDIDATE_SHA256  ${selectedJob.source_sha256}` : "CANDIDATE_SHA256  not assigned",
                      "",
                      ...stages.flatMap(stage => {
                        const stamp = stage.recorded_at ? new Date(stage.recorded_at).toISOString() : "not-recorded";
                        const rows = [`[${stamp}] STAGE ${String(stage.stage_number).padStart(2, "0")} ${stage.stage_name} :: ${stage.status}`];
                        if (typeof stage.duration_ms === "number") rows.push(`  duration_ms: ${stage.duration_ms}`);
                        if (stage.source_sha256) rows.push(`  source_sha256: ${stage.source_sha256}`);
                        if (stage.reason) rows.push(`  reason: ${stage.reason.slice(0, 500)}`);
                        rows.push(...terminalEvidenceLines(stage.customer_evidence));
                        return rows;
                      }),
                      stages.length ? "" : "Waiting for persisted worker-stage receipts.",
                      stoppedStage ? `PIPELINE_STOPPED  stage_${stoppedStage.stage_number}  ${stoppedStage.status}` : selectedJob?.status === "RUNNING" ? "PIPELINE  RUNNING · polling authoritative job receipts" : "PIPELINE  no active execution reported",
                      "RELEASE_AUTHORIZATION  WITHHELD",
                      "INDEPENDENT_VERIFICATION  separate gate; never inferred from candidate-stage output",
                    ].join("\\n")}
                  </pre>
                  <div style={{ borderTop: "1px solid var(--line)", padding: "8px 12px", color: "var(--muted)", fontSize: 10, lineHeight: 1.5 }}>
                    Read-only view of tenant-scoped job and persisted stage evidence. It displays bounded JIT validator execution receipts from the signed worker without exposing JIT source or granting release authority.
                  </div>
                </section>
                {stages.length > 0 && (
                  <div style={{ display: "grid", gap: 0, borderTop: "1px solid var(--line)" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "12px 0" }}>
                      <div className="panel-title">LIVE CANDIDATE TEST · 21 ORDERED STAGES</div>
                      <strong className="status-text">{passedStages}/21 PASSED</strong>
                    </div>
                    <div style={{ height: 4, background: "var(--line)", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ width: `${(passedStages / 21) * 100}%`, height: "100%", background: "var(--success, #39b980)", transition: "width 180ms ease" }} />
                    </div>
                    {selectedJob?.status === "RUNNING" && !runningStage && !stoppedStage && (
                      <p className="status-text" role="status" style={{ padding: "10px 0" }}>CANDIDATE PREPARATION · Waiting for Stage 1 to begin.</p>
                    )}
                    {stages.map(stage => {
                      const passed = stage.status === "PASSED";
                      const running = stage.status === "RUNNING";
                      const blocked = stage.status === "BLOCKED" || stage.status === "FAILED";
                      return (
                        <div key={stage.stage_number} style={{ display: "grid", gridTemplateColumns: "24px minmax(0,1fr) auto", gap: 9, alignItems: "start", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
                          <span aria-label={passed ? "Receipt passed" : running ? "Stage running" : blocked ? "Stage blocked" : "Not started"} style={{ color: passed ? "var(--success, #39b980)" : blocked ? "var(--danger, #e36b6b)" : running ? "var(--accent)" : "var(--muted)", paddingTop: 1 }}>
                            {passed ? <CheckCircle2 size={17} /> : running ? <LoaderCircle size={17} className="animate-spin" /> : blocked ? <AlertCircle size={17} /> : <Circle size={17} />}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: 11 }}>{String(stage.stage_number).padStart(2, "0")} · {stage.stage_name}</strong>
                            {running && <p className="status-text" role="status">RUNNING · Awaiting this stage's completion receipt.</p>}
                            {stage.reason && <p className="status-text">{stage.reason}</p>}
                            {stage.recorded_at && (
                              <p className="status-text" style={{ overflowWrap: "anywhere" }}>
                                RECEIPT {passed ? "CONFIRMED" : "RECORDED"} · {new Date(stage.recorded_at).toLocaleString()}
                                {typeof stage.duration_ms === "number" ? ` · ${stage.duration_ms} ms` : ""}
                              </p>
                            )}
                            {stage.source_sha256 && (
                              <p className="status-text" style={{ overflowWrap: "anywhere" }}>SOURCE SHA-256 · {stage.source_sha256}</p>
                            )}
                          </div>
                          <span className="status-text" style={{ color: passed ? "var(--success, #39b980)" : blocked ? "var(--danger, #e36b6b)" : running ? "var(--accent)" : "var(--muted)", whiteSpace: "nowrap" }}>
                            {passed ? "CHECKED OFF" : running ? "IN PROGRESS" : stage.status}
                          </span>
                        </div>
                      );
                    })}
                    {stoppedStage && <p className="status-text status-blocked" role="alert">Pipeline stopped at Stage {stoppedStage.stage_number}. Later stages remain NOT_STARTED.</p>}
                  </div>
                )}
                {hasJob && stages.length === 0 && <p className="status-text">The job exists, but stage receipts have not yet been returned. Refreshing automatically while the job is active.</p>}
              </>
            )}
            {!loading && problems.length === 0 && <p className="status-text">No tenant problems recorded yet. Submit the business problem above to begin.</p>}
          </>
        )}
        {error && <p className="status-text status-blocked" role="alert"><AlertCircle size={13} /> {error}</p>}
        {notice && <p className="status-text" role="status">{notice}</p>}
        <div className="terminal-boundary-note">
          <ShieldCheck size={15} />
          <p>Candidate testing is not independent factual verification. Production authority, delivery, and payment remain separate and blocked.</p>
        </div>
      </div>
    </section>
  );
}
