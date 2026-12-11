import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowUpRight, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { summarizeEnterpriseReadiness } from "@shared/solvexReadiness";

type TenantSession = {
  user?: { email?: string };
  tenant?: { user_id?: string; tenant_id?: string; role?: string; email?: string };
};
type Problem = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  solution_job_id?: string | null;
  solution_job_status?: string | null;
};
type JobView = {
  state?: string;
  worker_dispatch?: string;
  publication_authorization?: string;
  job?: { status?: string; source_sha256?: string | null };
};
type EvidenceView = { state?: string; required?: string[] };
type SubmissionReceipt = { tenant_id: string; problem: Problem };

async function readJson<T>(response: Response): Promise<T> {
  const raw = await response.text();
  try {
    return (raw ? JSON.parse(raw) : {}) as T;
  } catch {
    const type = response.headers.get("content-type") || "unknown";
    throw new Error(`Enterprise API returned HTML or invalid JSON (HTTP ${response.status}, ${type}). The .space gateway did not return an API receipt.`);
  }
}

export function SolvexProblemIntake() {
  const [session, setSession] = useState<TenantSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [databaseConnected, setDatabaseConnected] = useState(false);
  const [readinessDetail, setReadinessDetail] = useState("Checking tenant and enterprise readiness…");
  const [problems, setProblems] = useState<Problem[]>([]);
  const [submissionReceipt, setSubmissionReceipt] = useState<SubmissionReceipt | null>(null);
  const [jobs, setJobs] = useState<Record<string, JobView>>({});
  const [evidence, setEvidence] = useState<Record<string, EvidenceView>>({});
  const [engineBoundary, setEngineBoundary] = useState("Engine dispatch has not been read.");
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/tenant-session", {
        credentials: "include",
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setSession(null);
        setProblems([]);
        setJobs({});
        setEvidence({});
        setReady(false);
        setDatabaseConnected(false);
        setReadinessDetail("Sign in to verify tenant access.");
        setEngineBoundary("Worker readiness is unavailable until a tenant session is verified.");
        return;
      }
      if (!response.ok) throw new Error(`Tenant session check failed (HTTP ${response.status}).`);

      const identity = await readJson<TenantSession>(response);
      if (!identity.tenant?.tenant_id || !identity.tenant?.user_id) {
        throw new Error("Verified tenant claims were not returned.");
      }
      setSession(identity);
      let cachedReceipt: SubmissionReceipt | null = null;
      try {
        const rawReceipt = window.sessionStorage.getItem("solvex:last-problem-receipt");
        if (rawReceipt) {
          const parsed = JSON.parse(rawReceipt) as SubmissionReceipt;
          if (parsed?.tenant_id === identity.tenant.tenant_id && parsed.problem?.id) cachedReceipt = parsed;
          else {
            window.sessionStorage.removeItem("solvex:last-problem-receipt");
            setNotice("A previous submission belongs to a different business tenant session and is intentionally hidden. Sign in to the tenant used for that submission to view it.");
          }
        }
      } catch {
        window.sessionStorage.removeItem("solvex:last-problem-receipt");
      }

      const readyResponse = await fetch("/api/enterprise/readyz", {
        credentials: "include",
        cache: "no-store",
      });
      const readyBody = await readJson<unknown>(readyResponse);
      const readiness = summarizeEnterpriseReadiness(readyBody, readyResponse.ok);
      setReady(readiness.intakeReady);
      setDatabaseConnected(readiness.databaseConnected);
      setReadinessDetail(readiness.detail);
      let nextEngineBoundary = readiness.engineDetail;

      const listResponse = await fetch("/api/enterprise/problems?limit=20", {
        credentials: "include",
        cache: "no-store",
      });
      if (!listResponse.ok) {
        throw new Error(`Tenant problem history could not be read (HTTP ${listResponse.status}).`);
      }
      const listBody = await readJson<{ problems?: Problem[] }>(listResponse);
      const nextProblems = Array.isArray(listBody.problems) ? listBody.problems : [];
      setProblems(nextProblems);
      if (cachedReceipt && nextProblems.some(problem => problem.id === cachedReceipt!.problem.id)) {
        window.sessionStorage.removeItem("solvex:last-problem-receipt");
        setSubmissionReceipt(null);
      } else {
        setSubmissionReceipt(cachedReceipt);
      }

      const sessionBoundary = await fetch("/api/enterprise/session", { credentials: "include", cache: "no-store" });
      if (sessionBoundary.ok) {
        const boundary = await readJson<{ capabilities?: { worker_dispatch?: string; solution_generation?: string } }>(sessionBoundary);
        const dispatch = boundary.capabilities?.worker_dispatch ?? "NOT_REPORTED";
        nextEngineBoundary += ` · Session capability report: worker_dispatch=${dispatch} (capability report only; not a worker health check).`;
      } else {
        nextEngineBoundary += ` · Tenant capability boundary was not confirmed (HTTP ${sessionBoundary.status}).`;
      }
      setEngineBoundary(nextEngineBoundary);

      const nextJobs: Record<string, JobView> = {};
      const nextEvidence: Record<string, EvidenceView> = {};
      for (const problem of nextProblems) {
        if (!problem.solution_job_id) continue;
        const jobResponse = await fetch(`/api/enterprise/solution-jobs/${encodeURIComponent(problem.solution_job_id)}`, {
          credentials: "include", cache: "no-store",
        });
        nextJobs[problem.id] = jobResponse.ok
          ? await readJson<JobView>(jobResponse)
          : { state: `JOB_READ_FAILED_HTTP_${jobResponse.status}` };
        const evidenceResponse = await fetch(`/api/enterprise/solution-jobs/${encodeURIComponent(problem.solution_job_id)}/customer-evidence`, {
          credentials: "include", cache: "no-store",
        });
        nextEvidence[problem.id] = await readJson<EvidenceView>(evidenceResponse).catch(() => ({ state: "EVIDENCE_NOT_CONFIRMED" }));
      }
      setJobs(nextJobs);
      setEvidence(nextEvidence);
    } catch (cause) {
      setReady(false);
      setDatabaseConnected(false);
      setReadinessDetail("Tenant or enterprise readiness verification could not be completed.");
      setError(cause instanceof Error ? cause.message : "Enterprise session check failed.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(true); }, 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || !session) {
      setError("Submission is blocked until tenant identity and persistence are verified.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/enterprise/problems", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          industry: industry.trim(),
          description: description.trim(),
          constraints: constraints.split("\n").map(value => value.trim()).filter(Boolean),
        }),
      });
      const payload = await readJson<{ state?: string; problem?: Problem; message?: string }>(response);
      if (!response.ok || !["PERSISTED_PENDING_REVIEW", "PERSISTED_CUSTOMER_TRIAL_AVAILABLE"].includes(payload.state ?? "") || !payload.problem?.id || !session.tenant?.tenant_id) {
        throw new Error(payload.message || payload.state || `Problem submission was not confirmed (HTTP ${response.status}).`);
      }
      const receipt: SubmissionReceipt = { tenant_id: session.tenant.tenant_id, problem: payload.problem };
      window.sessionStorage.setItem("solvex:last-problem-receipt", JSON.stringify(receipt));
      setSubmissionReceipt(receipt);
      setNotice(
        `Persisted under the verified tenant. Problem ID: ${payload.problem?.id ?? "confirmed"}. Start the customer-controlled solution and bounded test below.`,
      );
      setTitle("");
      setIndustry("");
      setDescription("");
      setConstraints("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Submission failed.");
    } finally {
      setBusy(false);
    }
  };

  const role = session?.tenant?.role?.toUpperCase() ?? "";
  const canSubmit = Boolean(session && ready && ["OWNER", "ADMIN", "CUSTOMER", "VERIFIER"].includes(role));

  return (
    <section className="panel solvex-intake-panel" id="solvex-intake" style={{ marginBottom: 22 }}>
      <div className="panel-topline">
        <div className="panel-title">
          <span className="panel-index">01</span>
          <ShieldCheck size={16} />
          <span>ENTERPRISE PROBLEM INTAKE</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className={ready ? "status-text status-configured" : "status-text status-blocked"}>
            {loading ? "CHECKING" : ready ? "INTAKE READY" : "READINESS BLOCKED"}
          </span>
          <button className="button button-small" type="button" onClick={() => void load()} disabled={loading || busy} aria-label="Refresh tenant and persistence status">
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>
      <div style={{ padding: "18px 20px 20px" }}>
        <div className="eyebrow">INFINITE SPACE SOLUTION ENGINE · TENANT-ISOLATED INTAKE</div>
        <h2 style={{ margin: "8px 0", fontSize: 22 }}>Submit a real business problem</h2>
        <p className="lede" style={{ marginBottom: 14 }}>
          Describe the business problem and its constraints. Identity and tenant membership are checked before access;
          the record is persisted before review. Submission does not authorize solution generation, execution, or release.
        </p>

        {!session && !loading && (
          <a className="button button-primary" href="/api/login?returnTo=%2F">
            <LockKeyhole size={14} /> Continue with SOLVEX enterprise sign-in
          </a>
        )}
        {loading && <p className="status-text">Checking enterprise identity and tenant access…</p>}

        {session && (
          <div className="terminal-tenant-card">
            <div><span>IDENTITY</span><strong>{session.tenant?.email ?? session.user?.email ?? "Verified"}</strong></div>
            <div><span>ROLE</span><strong>{role || "UNSPECIFIED"}</strong></div>
            <div><span>TENANT</span><strong><code>{session.tenant?.tenant_id}</code></strong></div>
            <div><span>DATABASE</span><strong className={databaseConnected ? "tenant-ready" : "tenant-blocked"}>{databaseConnected ? "CONNECTED" : "NOT CONFIRMED"}</strong></div>
          </div>
        )}

        <div className="terminal-readiness-note" role="status">
          <span className={ready ? "terminal-readiness-indicator is-ready" : "terminal-readiness-indicator"} />
          <div><p>{readinessDetail}</p><p className="status-text">{engineBoundary}</p></div>
        </div>

        <div className="terminal-boundary-note" style={{ margin: "14px 0 16px" }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <p>
            A problem record is not a solution. Human authorization, solution generation, independent verification,
            factual evidence, and release remain separate controls.
          </p>
        </div>

        {session && canSubmit && (
          <form onSubmit={submit} className="terminal-intake-form">
            <label>Problem title
              <input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="What business problem needs solving?" />
            </label>
            <label>Industry
              <input required maxLength={120} value={industry} onChange={event => setIndustry(event.target.value)} placeholder="Manufacturing, logistics, financial services…" />
            </label>
            <label>Problem description
              <textarea required minLength={20} maxLength={20000} rows={5} value={description} onChange={event => setDescription(event.target.value)} placeholder="Describe the situation, affected systems, constraints, and desired outcome…" />
            </label>
            <label>Constraints <span>(one per line)</span>
              <textarea maxLength={12000} rows={3} value={constraints} onChange={event => setConstraints(event.target.value)} placeholder="Budget, compliance, timing, integrations…" />
            </label>
            <button className="button button-primary" type="submit" disabled={busy || loading || !ready || !title.trim() || !industry.trim() || description.trim().length < 20}>
              {busy ? "Persisting securely…" : "Submit problem for human review"} <ArrowUpRight size={14} />
            </button>
          </form>
        )}

        {session && !canSubmit && !loading && (
          <p className="status-text status-blocked" role="alert">
            {ready ? "This tenant role is not authorized to submit problem records." : "Submission is disabled until Full-Build confirms database and worker configuration readiness."}
          </p>
        )}

        {submissionReceipt && !problems.some(problem => problem.id === submissionReceipt.problem.id) && (
          <div className="terminal-problem-history" role="status">
            <div className="panel-title">SAVED SUBMISSION RECEIPT <span>{submissionReceipt.problem.status}</span></div>
            <div className="terminal-problem-row">
              <div>
                <strong>{submissionReceipt.problem.title}</strong>
                <small>{submissionReceipt.problem.id}</small>
                <small>{new Date(submissionReceipt.problem.created_at).toLocaleString()} · persisted under the verified tenant</small>
              </div>
              <span>{submissionReceipt.problem.status}</span>
            </div>
            <p className="status-text status-blocked" style={{ marginTop: 10 }}>The submission endpoint confirmed this record, but the tenant-scoped history request did not return it. The receipt is shown only for the same verified tenant. Refresh or sign in to the business tenant used for submission; SOLVEX will not bypass tenant isolation.</p>
          </div>
        )}

        {problems.length > 0 && (
          <div className="terminal-problem-history">
            <div className="panel-title">TENANT-SCOPED PROBLEM RECORDS <span>{problems.length} SHOWN</span></div>
            <p className="status-text">{engineBoundary} Submission does not start a solution job.</p>
            {problems.map(problem => {
              const label = problem.status === "RECEIVED" || problem.status === "IN_REVIEW"
                ? "PENDING_REVIEW"
                : problem.status || "UNKNOWN";
              const job = jobs[problem.id];
              const proof = evidence[problem.id];
              return (
                <div className="terminal-problem-row" key={problem.id}>
                  <div>
                    <strong>{problem.title}</strong>
                    <small>{problem.id}</small>
                    <small>
                      Intake {label}
                      {problem.solution_job_id
                        ? ` · job ${job?.job?.status ?? problem.solution_job_status ?? job?.state ?? "UNVERIFIED"}`
                        : " · solution NOT_STARTED"}
                      {problem.solution_job_id
                        ? ` · evidence ${proof?.state ?? "UNVERIFIED"} · release ${job?.publication_authorization ?? "NOT_GRANTED"}`
                        : ""}
                    </small>
                  </div>
                  <span>{label}</span>
                </div>
              );
            })}
          </div>
        )}

        {session && <a className="terminal-signout-link" href="/api/logout">End enterprise session</a>}
        {error && <p className="status-text status-blocked" role="alert" style={{ marginTop: 12 }}>{error}</p>}
        {notice && <p className="status-text status-configured" role="status" style={{ marginTop: 12 }}>{notice}</p>}
      </div>
    </section>
  );
}
