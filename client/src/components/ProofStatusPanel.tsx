import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Circle, RefreshCw, ShieldAlert } from "lucide-react";
import { authorizationLabel, evidenceReleaseLabel, problemScopedJobPath } from "@shared/solvexCoreBoundary";
import { parseProductReadback } from "@shared/productReadback";
import { ProductReadbackNotice } from "@/components/ProductReadbackNotice";

type Problem = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  solution_job_id?: string | null;
  solution_job_status?: string | null;
};

type Stage = {
  stage_number: number;
  stage_name: string;
  status: string;
  duration_ms?: number | null;
  source_sha256?: string | null;
  reason?: string | null;
  recorded_at?: string | null;
};

type JobResponse = {
  state?: string;
  // Stage 22 product readback fields, present only when a product exists.
  productId?: unknown;
  productUrl?: unknown;
  productStatus?: unknown;
  productAvailability?: unknown;
  availability?: unknown;
  artifactSha256?: unknown;
  releaseAuthorization?: unknown;
  product?: unknown;
  job?: {
    id: string;
    status: string;
    source_sha256?: string | null;
    created_at?: string;
    stages?: Stage[];
    productId?: unknown;
    productUrl?: unknown;
    productStatus?: unknown;
    productAvailability?: unknown;
    availability?: unknown;
    artifactSha256?: unknown;
    releaseAuthorization?: unknown;
    product?: unknown;
  };
  worker_dispatch?: string;
  publication_authorization?: string;
  delivery_authorized?: boolean;
  production_deployment_authorized?: boolean;
};

type EvidenceResponse = {
  state?: string;
  required?: string[];
};

function stageTone(status: string): "pass" | "fail" | "pending" {
  if (status === "PASSED" || status === "PASS") return "pass";
  if (status === "FAILED" || status === "FAIL" || status === "BLOCKED") return "fail";
  return "pending";
}

export function ProofStatusPanel() {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [selectedProblemId, setSelectedProblemId] = useState("");
  const [jobs, setJobs] = useState<Record<string, JobResponse>>({});
  const [evidence, setEvidence] = useState<Record<string, EvidenceResponse>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/enterprise/problems?limit=20", {
        credentials: "include",
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setProblems([]);
        setJobs({});
        setEvidence({});
        setNotice("Sign in to your verified SOLVEX tenant to view proof records.");
        return;
      }
      if (!response.ok) throw new Error(`Tenant-scoped proof records could not be read (HTTP ${response.status}).`);

      const payload = await response.json() as { problems?: Problem[] };
      const nextProblems = Array.isArray(payload.problems) ? payload.problems : [];
      const nextJobs: Record<string, JobResponse> = {};
      const nextEvidence: Record<string, EvidenceResponse> = {};

      await Promise.all(nextProblems.filter(problem => problem.solution_job_id).map(async problem => {
        const jobId = problem.solution_job_id!;
        const [jobResponse, evidenceResponse] = await Promise.all([
          fetch(problemScopedJobPath(problem.id, jobId), {
            credentials: "include", cache: "no-store",
          }),
          fetch(`/api/enterprise/solution-jobs/${encodeURIComponent(jobId)}/customer-evidence`, {
            credentials: "include", cache: "no-store",
          }),
        ]);
        const jobBody: JobResponse & {
          publication_authorized?: boolean;
          delivery_authorized?: boolean;
          production_deployment_authorized?: boolean;
        } = jobResponse.ok
          ? await jobResponse.json() as JobResponse & {
              publication_authorized?: boolean;
              delivery_authorized?: boolean;
              production_deployment_authorized?: boolean;
            }
          : { state: `JOB_READ_FAILED_HTTP_${jobResponse.status}` };
        nextJobs[problem.id] = {
          ...jobBody,
          publication_authorization: authorizationLabel(jobBody.publication_authorized ?? jobBody.publication_authorization, "NOT_GRANTED"),
        };
        const evidenceBody = await evidenceResponse.json().catch(() => ({
          state: `EVIDENCE_READ_FAILED_HTTP_${evidenceResponse.status}`,
        })) as EvidenceResponse;
        nextEvidence[problem.id] = {
          ...evidenceBody,
          state: evidenceReleaseLabel(evidenceBody.state) === "NOT_CONFIRMED" && evidenceBody.state
            ? evidenceBody.state
            : evidenceReleaseLabel(evidenceBody.state),
        };
      }));

      setProblems(nextProblems);
      setJobs(nextJobs);
      setEvidence(nextEvidence);
      setSelectedProblemId(current =>
        current && nextProblems.some(problem => problem.id === current)
          ? current
          : nextProblems[0]?.id ?? "",
      );
      setNotice("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Proof status could not be verified.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedProblem = problems.find(problem => problem.id === selectedProblemId) ?? problems[0] ?? null;
  const selectedJobResponse = selectedProblem ? jobs[selectedProblem.id] : undefined;
  const selectedJob = selectedJobResponse?.job;
  const selectedEvidence = selectedProblem ? evidence[selectedProblem.id] : undefined;
  const stages = Array.isArray(selectedJob?.stages) ? selectedJob.stages : [];

  return (
    <section className="panel" aria-label="SOLVEX proof status" style={{ marginTop: 16 }}>
      <div className="panel-topline">
        <div className="panel-title"><ShieldAlert size={16} /><span>PROOF BEFORE PURCHASE</span></div>
        <span className="status-text status-blocked">PURCHASE GATE CLOSED</span>
      </div>
      <div style={{ padding: 16 }}>
        <p className="lede" style={{ marginBottom: 12 }}>
          Proof records are read from the authenticated enterprise service. A completed stage never implies a later stage passed.
        </p>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <span className="status-text">{loading ? "REFRESHING TENANT PROOF…" : `${problems.length} TENANT PROBLEM(S)`}</span>
          <button type="button" className="button button-small" onClick={() => { void load(); }} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
        {error && <p className="status-text status-blocked" role="alert">{error}</p>}
        {notice && <p className="status-text" role="status">{notice}</p>}
        {!loading && !error && !notice && problems.length === 0 && (
          <p className="status-text">NO CUSTOMER PROBLEMS RECORDED FOR THIS TENANT.</p>
        )}
        {problems.length > 0 && (
          <>
            <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)", marginBottom: 14 }}>
              Customer problem
              <select value={selectedProblem?.id ?? ""} onChange={event => setSelectedProblemId(event.target.value)} style={{ background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9 }}>
                {problems.map(problem => <option key={problem.id} value={problem.id}>{problem.title} · {problem.status}</option>)}
              </select>
            </label>
            {selectedProblem && (
              <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 11 }}>{selectedProblem.title}</strong>
                  <span className="status-text">{selectedProblem.status}</span>
                </div>
                <p style={{ color: "var(--dim)", font: "9px 'IBM Plex Mono'", margin: 0, overflowWrap: "anywhere" }}>
                  {selectedProblem.id}
                </p>
              </div>
            )}
            {!selectedProblem?.solution_job_id && (
              <div className="terminal-boundary-note">
                <AlertCircle size={15} />
                <p>No solution job exists for this problem. Human review is required before solution generation; submission alone grants no execution authority.</p>
              </div>
            )}
            {selectedProblem?.solution_job_id && (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8, marginBottom: 12 }}>
                  <div className="terminal-status">
                    <span className="terminal-status-label">SOLUTION JOB</span>
                    <strong>{selectedJob?.status ?? selectedJobResponse?.state ?? "LOADING"}</strong>
                  </div>
                  <div className="terminal-status">
                    <span className="terminal-status-label">WORKER DISPATCH</span>
                    <strong>{selectedJobResponse?.worker_dispatch ?? "NOT_CONFIRMED"}</strong>
                  </div>
                </div>
                {selectedJob?.source_sha256 && (
                  <p className="status-text" style={{ overflowWrap: "anywhere" }}>
                    Artifact digest recorded: {selectedJob.source_sha256}
                  </p>
                )}
                <ProductReadbackNotice
                  readback={parseProductReadback([selectedJob, selectedJobResponse], {
                    jobStatus: selectedJob?.status ?? selectedProblem.solution_job_status,
                  })}
                />
                <div style={{ borderTop: "1px solid var(--line)", marginTop: 10 }}>
                  <div className="panel-title" style={{ padding: "12px 0" }}>RECORDED PIPELINE STAGES · {stages.length}</div>
                  {stages.length === 0 && <p className="status-text">NO STAGE RECEIPTS RECORDED.</p>}
                  {stages.map(stage => {
                    const tone = stageTone(stage.status);
                    const passed = tone === "pass";
                    const failed = tone === "fail";
                    return (
                      <div key={stage.stage_number} style={{ display: "grid", gridTemplateColumns: "18px minmax(0,1fr)", gap: 9, padding: "9px 0", borderTop: "1px solid var(--line)" }}>
                        <span style={{ color: passed ? "var(--lime)" : failed ? "var(--coral)" : "var(--dim)" }}>
                          {passed ? <CheckCircle2 size={15} /> : failed ? <AlertCircle size={15} /> : <Circle size={15} />}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <strong style={{ fontSize: 11 }}>{String(stage.stage_number).padStart(2, "0")} · {stage.stage_name}</strong>
                            <span className={passed ? "status-text status-live" : failed ? "status-text status-blocked" : "status-text"}>{stage.status}</span>
                          </div>
                          {stage.reason && <p style={{ color: "var(--muted)", fontSize: 10, margin: "4px 0" }}>{stage.reason}</p>}
                          {stage.recorded_at && <p style={{ color: "var(--dim)", font: "9px 'IBM Plex Mono'", margin: 0 }}>Recorded {new Date(stage.recorded_at).toLocaleString()}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="terminal-boundary-note" style={{ marginTop: 12 }}>
                  <AlertCircle size={15} />
                  <p>
                    Customer evidence: {selectedEvidence?.state ?? "NOT_CONFIRMED"}. Publication: {selectedJobResponse?.publication_authorization ?? "NOT_GRANTED"}. Delivery and production deployment remain unauthorized.
                    {selectedEvidence?.required?.length ? ` Required: ${selectedEvidence.required.join(", ")}.` : ""}
                  </p>
                </div>
              </>
            )}
            <div style={{ borderTop: "1px solid var(--line)", marginTop: 16, paddingTop: 14 }}>
              <strong style={{ fontSize: 11, letterSpacing: "0.08em" }}>SEALED JIT SOFTWARE</strong>
              <div className="terminal-boundary-note" style={{ marginTop: 8 }}>
                <ShieldAlert size={15} />
                <p>
                  Raw JIT source is not sent to this browser. Secure sandbox execution must return a test receipt without exposing the software. This view does not claim that a sandbox test has run or authorize purchase.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
