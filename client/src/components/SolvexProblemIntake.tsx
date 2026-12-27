import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowUpRight, LockKeyhole, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { signOutNeonAuthSession } from "./useNeonAuthClient";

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
  customer_trial_available?: boolean;
};
type JobView = {
  state?: string;
  worker_dispatch?: string;
  publication_authorization?: string;
  job?: { status?: string; source_sha256?: string | null };
};
type EvidenceView = { state?: string; required?: string[] };
type SupportingDocumentReceipt = {
  id: string; filename: string; mime_type: string; size_bytes: number; original_sha256: string;
  extraction_status: string; extracted_sha256: string | null; inclusion: string; independent_verification: string;
  job_id?: string | null;
};
type SubmissionReceipt = { tenant_id: string; problem: Problem; supporting_documents?: SupportingDocumentReceipt[] };
type SupportingFile = { id: string; file: File; uploadStatus: string; extractionStatus: string };
const SUPPORTING_FILE_EXTENSIONS = new Set(["pdf", "txt", "json", "png", "jpg", "jpeg"]);
const SUPPORTING_FILE_LIMIT = 512 * 1024;
const SUPPORTING_TOTAL_LIMIT = 600 * 1024;
const SUPPORTING_COUNT_LIMIT = 3;

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function readJson<T>(response: Response): Promise<T> {
  const raw = await response.text();
  try {
    return (raw ? JSON.parse(raw) : {}) as T;
  } catch {
    const type = response.headers.get("content-type") || "unknown";
    throw new Error(`Enterprise API returned HTML or invalid JSON (HTTP ${response.status}, ${type}). The .space gateway did not return an API receipt.`);
  }
}

export function SolvexProblemIntake({ draftDescription = "" }: { draftDescription?: string }) {
  const [session, setSession] = useState<TenantSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [readinessDetail, setReadinessDetail] = useState("Checking tenant persistence…");
  const [problems, setProblems] = useState<Problem[]>([]);
  const [submissionReceipt, setSubmissionReceipt] = useState<SubmissionReceipt | null>(null);
  const [jobs, setJobs] = useState<Record<string, JobView>>({});
  const [evidence, setEvidence] = useState<Record<string, EvidenceView>>({});
  const [engineBoundary, setEngineBoundary] = useState("Engine dispatch has not been read.");
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [expectedOutcome, setExpectedOutcome] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [engineBusy, setEngineBusy] = useState(false);
  const [engineNote, setEngineNote] = useState("");
  const [trialBusyId, setTrialBusyId] = useState<string | null>(null);
  const [supportingFiles, setSupportingFiles] = useState<SupportingFile[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const addSupportingFiles = (list: FileList | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    const accepted: SupportingFile[] = [];
    const failures: string[] = [];
    let total = supportingFiles.reduce((sum, item) => sum + item.file.size, 0);
    for (const file of incoming) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!SUPPORTING_FILE_EXTENSIONS.has(ext)) { failures.push(`${file.name}: unsupported file type.`); continue; }
      if (file.size <= 0) { failures.push(`${file.name}: empty files are not allowed.`); continue; }
      if (file.size > SUPPORTING_FILE_LIMIT) { failures.push(`${file.name}: exceeds the 512 KiB per-file limit.`); continue; }
      if (supportingFiles.length + accepted.length >= SUPPORTING_COUNT_LIMIT) { failures.push(`Maximum ${SUPPORTING_COUNT_LIMIT} attachments.`); break; }
      if (total + file.size > SUPPORTING_TOTAL_LIMIT) { failures.push("Attachments exceed the 600 KiB total limit."); continue; }
      total += file.size;
      accepted.push({ id: `${Date.now()}-${Math.random()}-${accepted.length}`, file, uploadStatus: "Selected; not uploaded", extractionStatus: "Pending server processing" });
    }
    if (accepted.length) setSupportingFiles(current => [...current, ...accepted]);
    if (failures.length) setError(failures.join(" "));
    if (fileInput.current) fileInput.current.value = "";
  };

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
        setReadinessDetail("Sign in to verify tenant access.");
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
      const readyBody = await readJson<{ status?: string; detail?: string; message?: string; intake?: { status?: string; reason?: string } }>(readyResponse);
      // Intake requires durable tenant persistence, not a healthy execution worker.
      // The overall readiness endpoint may be 503 while the independent intake gate is ready.
      const isReady = readyBody.intake?.status === "ready";
      setReady(isReady);
      setReadinessDetail(
        isReady
          ? "Tenant-scoped problem intake persistence is ready."
          : readyBody.intake?.reason
            ? `Tenant-scoped intake persistence is blocked (${readyBody.intake.reason}).`
            : readyBody.detail || readyBody.message || `Intake persistence readiness could not be confirmed (HTTP ${readyResponse.status}).`,
      );

      let nextProblems: Problem[] = [];
      try {
        const listResponse = await fetch("/api/enterprise/problems?limit=20", {
          credentials: "include",
          cache: "no-store",
        });
        if (!listResponse.ok) {
          throw new Error(`Tenant problem history could not be read (HTTP ${listResponse.status}).`);
        }
        const listBody = await readJson<{ problems?: Problem[] }>(listResponse);
        nextProblems = Array.isArray(listBody.problems) ? listBody.problems : [];
        setProblems(nextProblems);
      } catch (historyError) {
        // History readback is useful but must not override a successful intake
        // database probe or prevent a new durable submission.
        setProblems([]);
        setError(historyError instanceof Error ? historyError.message : "Tenant problem history could not be read.");
      }

      if (cachedReceipt) {
        try {
          const documentsResponse = await fetch(
            `/api/enterprise/problems/${encodeURIComponent(cachedReceipt.problem.id)}/supporting-documents`,
            { credentials: "include", cache: "no-store" },
          );
          if (documentsResponse.ok) {
            const documentsBody = await readJson<{ supporting_documents?: SupportingDocumentReceipt[] }>(documentsResponse);
            cachedReceipt = {
              ...cachedReceipt,
              supporting_documents: Array.isArray(documentsBody.supporting_documents)
                ? documentsBody.supporting_documents
                : cachedReceipt.supporting_documents ?? [],
            };
            window.sessionStorage.setItem("solvex:last-problem-receipt", JSON.stringify(cachedReceipt));
          }
        } catch {
          // Keep the last tenant-bound receipt if status refresh is temporarily unavailable.
        }
      }
      setSubmissionReceipt(cachedReceipt);

      const sessionBoundary = await fetch("/api/enterprise/session", { credentials: "include", cache: "no-store" });
      if (sessionBoundary.ok) {
        const boundary = await readJson<{ capabilities?: { worker_dispatch?: string; solution_generation?: string } }>(sessionBoundary);
        const dispatch = boundary.capabilities?.worker_dispatch ?? "NOT_REPORTED";
        setEngineBoundary(dispatch === "NOT_CONFIGURED" ? "BLOCKED: worker dispatch is not configured." : `Worker dispatch: ${dispatch}.`);
      } else {
        setEngineBoundary(`Engine session boundary was not confirmed (HTTP ${sessionBoundary.status}).`);
      }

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
      setReadinessDetail("Tenant or persistence verification could not be completed.");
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

  useEffect(() => {
    const draft = draftDescription.trim();
    if (!draft) return;
    setDescription(draft.slice(0, 20_000));
    setTitle((current) => current.trim() ? current : draft.split(/[\\n.!?]/)[0].trim().slice(0, 160));
  }, [draftDescription]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || !session) {
      setError("Submission is blocked until tenant identity and persistence are verified.");
      return;
    }
    setBusy(true);
    setSupportingFiles(current => current.map(item => ({ ...item, uploadStatus: "Uploading" })));
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.append("title", title.trim());
      body.append("industry", industry.trim());
      body.append("description", description.trim());
      body.append("constraints", JSON.stringify(constraints.split("\n").map(value => value.trim()).filter(Boolean)));
      body.append("expected_outcome", expectedOutcome.trim());
      supportingFiles.forEach(item => body.append("supporting_documents", item.file, item.file.name));
      const response = await fetch("/api/enterprise/problems", {
        method: "POST",
        credentials: "include",
        body,
      });
      const payload = await readJson<{ state?: string; problem?: Problem; message?: string; supporting_documents?: SupportingDocumentReceipt[] }>(response);
      if (!response.ok || !["PERSISTED_PENDING_REVIEW", "PERSISTED_CUSTOMER_TRIAL_AVAILABLE"].includes(payload.state ?? "") || !payload.problem?.id || !session.tenant?.tenant_id) {
        throw new Error(payload.message || payload.state || `Problem submission was not confirmed (HTTP ${response.status}).`);
      }
      const receipt: SubmissionReceipt = {
        tenant_id: session.tenant.tenant_id,
        problem: payload.problem,
        supporting_documents: payload.supporting_documents ?? [],
      };
      window.sessionStorage.setItem("solvex:last-problem-receipt", JSON.stringify(receipt));
      setSubmissionReceipt(receipt);
      setNotice(`Persisted under the verified tenant. Problem ID: ${payload.problem.id}. Upload is confirmed; extraction and job-inclusion status are shown in the tenant-scoped receipt and refresh as the solution job progresses. Independent verification is separate.`);
      setTitle("");
      setIndustry("");
      setDescription("");
      setConstraints("");
      setExpectedOutcome("");
      setSupportingFiles([]);
      await load();
    } catch (cause) {
      setSupportingFiles(current => current.map(item => ({ ...item, uploadStatus: "Not confirmed; retained for retry" })));
      setError(cause instanceof Error ? cause.message : "Submission failed.");
    } finally {
      setBusy(false);
    }
  };

  const runCanonicalEngine = async () => {
    if (!session) {
      setError("The canonical engine requires a verified tenant session.");
      return;
    }
    setEngineBusy(true);
    setError("");
    setEngineNote("");
    try {
      const response = await fetch("/api/daisy/problems/submit", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          category: industry.trim(),
          constraints: constraints.split("\n").map(value => value.trim()).filter(Boolean),
          customerConfirmed: true,
        }),
      });
      const payload = await readJson<{
        success?: boolean;
        status?: string | null;
        state?: string | null;
        problemId?: string | null;
        releaseAuthorized?: boolean;
        marketplaceAdmission?: string;
        message?: string;
        code?: string;
      }>(response);
      if (!response.ok && payload.releaseAuthorized === undefined) {
        throw new Error(payload.message || payload.code || `Canonical engine did not run (HTTP ${response.status}).`);
      }
      if (payload.releaseAuthorized !== false) {
        throw new Error("The engine response did not keep release blocked. Nothing was treated as authorized.");
      }
      const outcome = payload.problemId
        ? `Canonical engine receipt ${payload.problemId}. Status ${payload.status ?? "recorded"}.`
        : `Canonical engine did not issue a solution receipt (${payload.status ?? payload.state ?? payload.code ?? "not confirmed"}).`;
      setEngineNote(`${outcome} Release remains blocked. Marketplace admission remains ${payload.marketplaceAdmission ?? "HUMAN_APPROVAL_REQUIRED"}. Sandbox acceptance: ${payload.success === true ? "yes" : "no"}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The canonical engine did not complete.");
    } finally {
      setEngineBusy(false);
    }
  };

  const startCustomerTrial = async (problem: Problem) => {
    if (!session || !problem.customer_trial_available) return;
    setTrialBusyId(problem.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/enterprise/problems/" + encodeURIComponent(problem.id) + "/customer-trial", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await readJson<{ state?: string; job_id?: string; job_status?: string; message?: string }>(response);
      if (!response.ok || !["CUSTOMER_TRIAL_DISPATCHED", "CUSTOMER_TRIAL_ALREADY_ACTIVE"].includes(payload.state ?? "")) {
        throw new Error(payload.message || payload.state || "Customer trial was not confirmed (HTTP " + response.status + ").");
      }
      setNotice(
        payload.state === "CUSTOMER_TRIAL_DISPATCHED"
          ? "Customer-controlled trial dispatched. Job " + (payload.job_id ?? "confirmed") + " is running; candidate verification and release remain separate and blocked until proven."
          : "A customer trial job already exists (" + (payload.job_status ?? "status unavailable") + "). No duplicate job was created; release remains blocked.",
      );
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer-controlled trial could not be started.");
    } finally {
      setTrialBusyId(null);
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
            {loading ? "CHECKING" : ready ? "PERSISTENCE READY" : "READINESS BLOCKED"}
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
            <div><span>PERSISTENCE</span><strong className={ready ? "tenant-ready" : "tenant-blocked"}>{ready ? "READY" : "BLOCKED"}</strong></div>
          </div>
        )}

        {draftDescription.trim() && (
          <p className="status-text" role="status" style={{ margin: "10px 0" }}>
            Prefilled from your Daisy conversation. Review and edit the title and description, choose the industry, and submit yourself. Nothing has been submitted or executed.
          </p>
        )}
        <div className="terminal-readiness-note" role="status">
          <span className={ready ? "terminal-readiness-indicator is-ready" : "terminal-readiness-indicator"} />
          <p>{readinessDetail}</p>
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
            <label>Expected outcome <span>(optional)</span>
              <textarea maxLength={12000} rows={3} value={expectedOutcome} onChange={event => setExpectedOutcome(event.target.value)} placeholder="What should improve or be delivered if the problem is solved?" />
            </label>
            <div className="supporting-documents" aria-label="Supporting documents">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <strong>Supporting documents</strong>
                <button className="button button-small" type="button" onClick={() => fileInput.current?.click()} disabled={busy || supportingFiles.length >= SUPPORTING_COUNT_LIMIT} aria-label="Add supporting documents">
                  <Plus size={14} /> Add files
                </button>
                <input ref={fileInput} type="file" multiple accept=".pdf,.txt,.json,.png,.jpg,.jpeg,application/pdf,text/plain,application/json,image/png,image/jpeg" style={{ display: "none" }} onChange={event => addSupportingFiles(event.target.files)} />
              </div>
              <p className="status-text">PDF, PNG, JPG/JPEG, TXT, JSON · up to 3 files, 512 KiB each, 600 KiB total. Files are sent with this problem submission; extraction is reported only by the server.</p>
              {supportingFiles.map(item => (
                <div key={item.id} className="terminal-problem-row" style={{ alignItems: "center" }}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ overflowWrap: "anywhere" }}>{item.file.name}</strong>
                    <small>{item.file.name.split(".").pop()?.toUpperCase()} · {formatFileSize(item.file.size)} · Upload: {item.uploadStatus} · Extraction: {item.extractionStatus}</small>
                  </div>
                  <button className="button button-small" type="button" onClick={() => setSupportingFiles(current => current.filter(file => file.id !== item.id))} disabled={busy} aria-label={`Remove ${item.file.name}`}><X size={14} /> Remove</button>
                </div>
              ))}
            </div>
            <button className="button button-primary" type="submit" disabled={busy || engineBusy || loading || !ready || !title.trim() || !industry.trim() || description.trim().length < 20}>
              {busy ? "Persisting securely…" : "Submit problem for human review"} <ArrowUpRight size={14} />
            </button>
            <button className="button" type="button" onClick={() => void runCanonicalEngine()} disabled={busy || engineBusy || loading || !title.trim() || !industry.trim() || description.trim().length < 20}>
              {engineBusy ? "Running the canonical engine…" : "Run this reviewed problem through the canonical engine"}
            </button>
            {engineNote && <p className="status-text" role="status">{engineNote}</p>}
          </form>
        )}

        {session && !canSubmit && !loading && (
          <p className="status-text status-blocked" role="alert">
            {ready ? "This tenant role is not authorized to submit problem records." : "Submission is disabled until enterprise persistence readiness is confirmed."}
          </p>
        )}

        {submissionReceipt && (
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
            {(submissionReceipt.supporting_documents ?? []).map(document => (
              <div className="terminal-problem-row" key={document.id}>
                <div>
                  <strong style={{ overflowWrap: "anywhere" }}>{document.filename}</strong>
                  <small>{document.mime_type} · {formatFileSize(document.size_bytes)} · Upload: CONFIRMED · Extraction: {document.extraction_status}</small>
                  <small>SHA-256: {document.original_sha256} · Job inclusion: {document.inclusion} · Independent verification: {document.independent_verification}</small>
                </div>
              </div>
            ))}
            {problems.some(problem => problem.id === submissionReceipt.problem.id) ? (
              <p className="status-text" style={{ marginTop: 10 }}>
                This problem is visible in tenant-scoped history. Document inclusion reflects the latest persisted Stage 1 receipt; independent verification remains separate.
              </p>
            ) : (
              <p className="status-text status-blocked" style={{ marginTop: 10 }}>
                The submission endpoint confirmed this record, but the tenant-scoped history request did not return it. The receipt is shown only for the same verified tenant. Refresh or sign in to the business tenant used for submission; SOLVEX will not bypass tenant isolation.
              </p>
            )}
          </div>
        )}

        {problems.length > 0 && (
          <div className="terminal-problem-history">
            <div className="panel-title">TENANT-SCOPED PROBLEM RECORDS <span>{problems.length} SHOWN</span></div>
            <p className="status-text">{engineBoundary} Submission is separate from trial authorization. The submitting customer can explicitly start a bounded pre-purchase trial.</p>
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
                    {problem.customer_trial_available && (!problem.solution_job_id || problem.solution_job_status === "QUEUED") && (
                      <div style={{ marginTop: 10 }}>
                        <p className="status-text" style={{ marginBottom: 8 }}>
                          Starting authorizes a bounded pre-purchase candidate test only. It does not authorize production access, purchase, publication, or release.
                        </p>
                        <button
                          className="button button-primary"
                          type="button"
                          onClick={() => void startCustomerTrial(problem)}
                          disabled={trialBusyId !== null || loading || !ready}
                        >
                          {trialBusyId === problem.id ? "Starting bounded trial…" : "Start bounded pre-purchase trial"}
                        </button>
                      </div>
                    )}
                  </div>
                  <span>{label}</span>
                </div>
              );
            })}
          </div>
        )}

        {session && <button className="terminal-signout-link" type="button" onClick={async () => {
          try { await signOutNeonAuthSession(); }
          catch (error) { console.error("[SOLVEX sign-out] Neon Auth session could not be ended", error); }
          window.location.assign("/api/logout");
        }}>End enterprise session</button>}
        {error && <p className="status-text status-blocked" role="alert" style={{ marginTop: 12 }}>{error}</p>}
        {notice && <p className="status-text status-configured" role="status" style={{ marginTop: 12 }}>{notice}</p>}
      </div>
    </section>
  );
}
