import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowUpRight, LockKeyhole, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { signOutNeonAuthSession } from "./useNeonAuthClient";
import { parseProductReadback } from "@shared/productReadback";
import { ProductReadbackNotice } from "@/components/ProductReadbackNotice";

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
    status?: string;
    source_sha256?: string | null;
    productId?: unknown;
    productUrl?: unknown;
    productStatus?: unknown;
    productAvailability?: unknown;
    availability?: unknown;
    artifactSha256?: unknown;
    releaseAuthorization?: unknown;
    product?: unknown;
  };
};
type EvidenceView = { state?: string; required?: string[] };
type SupportingDocumentReceipt = {
  id: string; filename: string; mime_type: string; size_bytes: number; original_sha256: string;
  extraction_status: string; extracted_sha256: string | null; inclusion: string; independent_verification: string;
};
type SubmissionReceipt = { tenant_id: string; problem: Problem; supporting_documents?: SupportingDocumentReceipt[] };
type SupportingFile = { id: string; file: File; uploadStatus: string; extractionStatus: string };
const SUPPORTING_FILE_EXTENSIONS = new Set(["pdf", "txt", "json", "png", "jpg", "jpeg"]);
const SUPPORTING_FILE_LIMIT = 512 * 1024;
const SUPPORTING_TOTAL_LIMIT = 600 * 1024;
const SUPPORTING_COUNT_LIMIT = 3;

type EngineeringSpec = {
  businessProblemTitle: string;
  industry: string;
  completeProblemDescription: string;
  operatingEnvironment: string;
  requiredSystemCapabilities: string;
  requiredInputsDataSources: string;
  processingDecisionLogic: string;
  integrationInterfaceRequirements: string;
  securityPrivacyAuthorization: string;
  functionalRequirements: string;
  nonfunctionalRequirements: string;
  constraintsProhibitedBehaviors: string;
  failureHandlingRecovery: string;
  requiredOutputsDeliverables: string;
  verificationAcceptanceCriteria: string;
  productionDeploymentRequirements: string;
  finalEndResult: string;
};
type ParsedProblemSubmission = {
  title: string;
  industry: string;
  constraints: string[];
  expectedOutcome: string;
  engineeringSpec: EngineeringSpec;
  missingSections: string[];
};

function parseProblemSubmission(raw: string): ParsedProblemSubmission {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const headings = lines.map((line, index) => {
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!match) return null;
    const title = match[2].replace(/^\d+[.)]\s*/, "").replace(/[*_]/g, "").trim();
    return { index, level: match[1].length, title: title.toLowerCase().replace(/[^a-z0-9]+/g, "") };
  }).filter((item): item is { index: number; level: number; title: string } => Boolean(item));

  const section = (...names: string[]) => {
    const aliases = new Set(names.map(name => name.toLowerCase().replace(/[^a-z0-9]+/g, "")));
    const found = headings.find(item => aliases.has(item.title));
    if (!found) return "";
    const next = headings.find(item => item.index > found.index && item.level <= found.level);
    return lines.slice(found.index + 1, next?.index ?? lines.length).join("\n").trim();
  };
  const pick = (...names: string[]) => section(...names);

  const engineeringSpec: EngineeringSpec = {
    businessProblemTitle: pick("Business Problem Title", "Short Business Problem Title", "Problem Title", "Title"),
    industry: pick("Industry", "Industry Sector", "Business Industry"),
    completeProblemDescription: pick("Complete Problem Description", "Problem Description"),
    operatingEnvironment: pick("Operating Environment"),
    requiredSystemCapabilities: pick("Required System Capabilities"),
    requiredInputsDataSources: pick("Required Inputs and Data Sources", "Required Inputs Data Sources", "Required Inputs"),
    processingDecisionLogic: pick("Processing and Decision Logic", "Processing Decision Logic"),
    integrationInterfaceRequirements: pick("Integration Requirements", "Integration and Interface Requirements", "Integration Interface Requirements"),
    securityPrivacyAuthorization: pick("Security Privacy and Authorization", "Security, Privacy and Authorization"),
    functionalRequirements: pick("Functional Requirements"),
    nonfunctionalRequirements: pick("Nonfunctional Requirements", "Non-Functional Requirements"),
    constraintsProhibitedBehaviors: pick("Constraints and Prohibited Behaviors", "Constraints"),
    failureHandlingRecovery: pick("Failure Handling and Recovery", "Failure Handling Recovery"),
    requiredOutputsDeliverables: pick("Required Outputs and Deliverables", "Required Outputs Deliverables"),
    verificationAcceptanceCriteria: pick("Verification and Acceptance Criteria", "Verification Acceptance Criteria"),
    productionDeploymentRequirements: pick("Production Deployment Requirements"),
    finalEndResult: pick("Final End Result", "End Result", "Required Production Outcome", "Expected Production Outcome", "Expected Outcome"),
  };
  const labels: Record<keyof EngineeringSpec, string> = {
    businessProblemTitle: "Business Problem Title",
    industry: "Industry",
    completeProblemDescription: "Complete Problem Description",
    operatingEnvironment: "Operating Environment",
    requiredSystemCapabilities: "Required System Capabilities",
    requiredInputsDataSources: "Required Inputs and Data Sources",
    processingDecisionLogic: "Processing and Decision Logic",
    integrationInterfaceRequirements: "Integration and Interface Requirements",
    securityPrivacyAuthorization: "Security, Privacy and Authorization",
    functionalRequirements: "Functional Requirements",
    nonfunctionalRequirements: "Nonfunctional Requirements",
    constraintsProhibitedBehaviors: "Constraints and Prohibited Behaviors",
    failureHandlingRecovery: "Failure Handling and Recovery",
    requiredOutputsDeliverables: "Required Outputs and Deliverables",
    verificationAcceptanceCriteria: "Verification and Acceptance Criteria",
    productionDeploymentRequirements: "Production Deployment Requirements",
    finalEndResult: "Final End Result",
  };
  const missingSections = (Object.keys(engineeringSpec) as Array<keyof EngineeringSpec>)
    .filter(key => !engineeringSpec[key].trim()).map(key => labels[key]);
  const title = engineeringSpec.businessProblemTitle.split("\n").map(line => line.trim()).find(Boolean) ?? "";
  const industry = engineeringSpec.industry.split("\n").map(line => line.trim()).find(Boolean) ?? "";
  const constraints = engineeringSpec.constraintsProhibitedBehaviors.split("\n")
    .map(line => line.trim().replace(/^[-*+]\s+/, "").replace(/^\d+[.)]\s+/, ""))
    .filter(Boolean);
  return {
    title: title.slice(0, 160),
    industry: industry.slice(0, 120),
    constraints,
    expectedOutcome: engineeringSpec.finalEndResult,
    engineeringSpec,
    missingSections,
  };
}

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
  const [fullSubmission, setFullSubmission] = useState("");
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
        setSubmissionReceipt(cachedReceipt);
      } catch (historyError) {
        setProblems([]);
        setSubmissionReceipt(cachedReceipt);
        setError(historyError instanceof Error ? historyError.message : "Tenant problem history could not be read.");
      }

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
    setFullSubmission(draft.slice(0, 20_000));
  }, [draftDescription]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || !session) {
      setError("Submission is blocked until tenant identity and persistence are verified.");
      return;
    }
    const parsed = parseProblemSubmission(fullSubmission);
    if (!parsed.title || !parsed.industry || fullSubmission.trim().length < 20 || parsed.missingSections.length > 0) {
      setError(parsed.missingSections.length
        ? "The engineering intake is incomplete. Missing sections: " + parsed.missingSections.join("; ")
        : "Include a business problem title and an Industry section.");
      return;
    }
    setBusy(true);
    setSupportingFiles(current => current.map(item => ({ ...item, uploadStatus: "Uploading" })));
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.append("title", parsed.title);
      body.append("industry", parsed.industry);
      body.append("description", parsed.engineeringSpec.completeProblemDescription);
      body.append("constraints", JSON.stringify(parsed.constraints));
      body.append("expected_outcome", parsed.expectedOutcome);
      body.append("engineering_spec", JSON.stringify(parsed.engineeringSpec));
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
      setNotice(`Persisted under the verified tenant. Problem ID: ${payload.problem.id}. Upload is confirmed; extraction results are shown in the receipt below. Document inclusion in a solution job remains NOT_STARTED.`);
      setFullSubmission("");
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
    const parsed = parseProblemSubmission(fullSubmission);
    if (parsed.missingSections.length > 0) {
      setError("The engineering intake is incomplete. Missing sections: " + parsed.missingSections.join("; "));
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
          title: parsed.title,
          description: parsed.engineeringSpec.completeProblemDescription,
          category: parsed.industry,
          constraints: parsed.constraints,
          engineering_spec: parsed.engineeringSpec,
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
            <LockKeyhole size={14} /> Continue with verified business sign-in
          </a>
        )}

        {session && (
          <p className="status-text status-configured" style={{ marginBottom: 12 }}>
            Signed in as {session.user?.email || session.tenant?.email || session.tenant?.user_id}. Tenant {session.tenant?.tenant_id}. Role {session.tenant?.role || "unknown"}.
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
            <label>Complete problem submission
              <span style={{ display: "block", marginTop: 4 }}>Paste one complete engineering intake containing all 17 required sections. SOLVEX validates and stores each section separately before the problem enters the pipeline.</span>
              <textarea required minLength={20} maxLength={20000} rows={18} value={fullSubmission} onChange={event => setFullSubmission(event.target.value)} placeholder={"# BUSINESS PROBLEM TITLE\n...\n\n# INDUSTRY\n...\n\n# 1. COMPLETE PROBLEM DESCRIPTION\n...\n\n# 2. OPERATING ENVIRONMENT\n...\n\n# 3. REQUIRED SYSTEM CAPABILITIES\n...\n\n# 4. REQUIRED INPUTS AND DATA SOURCES\n...\n\n# 5. PROCESSING AND DECISION LOGIC\n...\n\n# 6. INTEGRATION AND INTERFACE REQUIREMENTS\n...\n\n# 7. SECURITY, PRIVACY AND AUTHORIZATION\n...\n\n# 8. FUNCTIONAL REQUIREMENTS\n...\n\n# 9. NONFUNCTIONAL REQUIREMENTS\n...\n\n# 10. CONSTRAINTS AND PROHIBITED BEHAVIORS\n...\n\n# 11. FAILURE HANDLING AND RECOVERY\n...\n\n# 12. REQUIRED OUTPUTS AND DELIVERABLES\n...\n\n# 13. VERIFICATION AND ACCEPTANCE CRITERIA\n...\n\n# 14. PRODUCTION DEPLOYMENT REQUIREMENTS\n...\n\n# 15. FINAL END RESULT\n..."} style={{ width: "100%", marginTop: 8, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: 1.55 }} />
            </label>
            <div className="supporting-documents" aria-label="Problem resolution supporting documents">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <strong>Problem resolution supporting documents</strong>
                <button className="button button-small" type="button" onClick={() => fileInput.current?.click()} disabled={busy || supportingFiles.length >= SUPPORTING_COUNT_LIMIT} aria-label="Add problem resolution supporting documents">
                  <Plus size={13} /> Add files
                </button>
              </div>
              <input ref={fileInput} type="file" multiple accept=".pdf,.txt,.json,.png,.jpg,.jpeg,application/pdf,text/plain,application/json,image/png,image/jpeg" hidden onChange={event => addSupportingFiles(event.target.files)} />
              <p className="status-text" style={{ marginTop: 8 }}>PDF, TXT, JSON, PNG, or JPEG. Up to 3 files, 512 KiB each, 600 KiB total. Files upload with the problem and are stored for the pipeline; inclusion in a solution job is separate.</p>
              {supportingFiles.length > 0 && (
                <ul style={{ marginTop: 10, paddingLeft: 18 }}>
                  {supportingFiles.map(item => (
                    <li key={item.id} style={{ marginBottom: 6 }}>
                      {item.file.name} ({formatFileSize(item.file.size)}) — {item.uploadStatus}
                      <button type="button" className="button button-small" style={{ marginLeft: 8 }} onClick={() => setSupportingFiles(current => current.filter(x => x.id !== item.id))} disabled={busy} aria-label={`Remove ${item.file.name}`}>
                        <X size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
              <button className="button button-primary" type="submit" disabled={busy || !ready}>
                {busy ? "Persisting…" : "Submit problem for review"}
              </button>
              <button className="button" type="button" onClick={() => void runCanonicalEngine()} disabled={engineBusy || !session}>
                {engineBusy ? "Running engine…" : "Run canonical engine (release stays blocked)"}
              </button>
            </div>
            {engineNote && <p className="status-text status-configured" style={{ marginTop: 10 }}>{engineNote}</p>}
            <p className="status-text" style={{ marginTop: 8 }}>{engineBoundary}</p>
          </form>
        )}

        {session && !canSubmit && !loading && (
          <p className="status-text status-blocked">This tenant role cannot submit intake records.</p>
        )}

        {submissionReceipt && (
          <div className="terminal-receipt" style={{ marginTop: 16 }}>
            <strong>Last submission receipt</strong>
            <p>Problem {submissionReceipt.problem.id} · tenant {submissionReceipt.tenant_id}</p>
            {(submissionReceipt.supporting_documents ?? []).length > 0 && (
              <ul>
                {submissionReceipt.supporting_documents!.map(doc => (
                  <li key={doc.id}>{doc.filename} · {doc.extraction_status} · inclusion {doc.inclusion}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {session && problems.length > 0 && (
          <div className="terminal-problem-list" style={{ marginTop: 18 }}>
            <div className="eyebrow">TENANT PROBLEM HISTORY</div>
            {problems.map(problem => {
              const label = problem.status || "RECORDED";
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
                    {problem.solution_job_id && (
                      <ProductReadbackNotice
                        readback={parseProductReadback([job?.job, job], {
                          jobStatus: job?.job?.status ?? problem.solution_job_status,
                        })}
                      />
                    )}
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
