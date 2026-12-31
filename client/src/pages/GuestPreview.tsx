import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, FileCheck2, LoaderCircle, Play, RefreshCw, ShieldCheck } from "lucide-react";

type WorkspaceSession = { id: string; token: string; expiresAt: string };
type GuestProblem = {
  id: string;
  title: string;
  industry: string;
  status: string;
  createdAt?: string;
  jobId?: string | null;
  jobStatus?: string | null;
};
type JobStage = {
  stage_number: number;
  stage_name: string;
  status: string;
  duration_ms?: number | null;
  customer_evidence?: Record<string, unknown> | null;
};
type SolutionJob = {
  id: string;
  status: string;
  sourceSha256?: string | null;
  jitCandidateId?: string | null;
  jitCandidateSha256?: string | null;
  jitCandidateFormat?: string | null;
  stages: JobStage[];
  guestTestAvailable: boolean;
};
type CatalogSolution = { productId: string; sku: string; name: string };
type PublishedMarketplaceProduct = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  platform: string;
  priceCents: number;
  currency: string;
  verified: boolean;
  availability: string;
  productPageUrl: string;
  verificationPageUrl: string;
};
type MarketplaceSession = { sessionId: string; expiresAt: string; maxRuns: number; productId?: string };
type TestReceipt = { state?: string; passed?: boolean; outcome?: string; artifact_sha256?: string; [key: string]: unknown };
type AndroidArtifactBuild = { state?: string; artifactId?: string; artifactSha256?: string; sizeBytes?: number; reason?: string; androidBuild?: { packageName?: string; unitTestCount?: number; sourceCommit?: string; signatureVerified?: boolean; unitTestsPassed?: boolean } };

type ParsedProblemSubmission = { title: string; industry: string; constraints: string[]; expectedOutcome: string };

function parseProblemSubmission(raw: string): ParsedProblemSubmission {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const cleanLabel = (value: string) => value
    .replace(/^\d+[.)]\s*/, "")
    .replace(/^\*+|\*+$/g, "")
    .replace(/^_+|_+$/g, "")
    .replace(/:$/, "")
    .trim()
    .toLowerCase();
  const headings = lines.map((line, index) => {
    const match = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
    return match ? { index, level: match[1].length, title: cleanLabel(match[2]) } : null;
  }).filter((item): item is { index: number; level: number; title: string } => Boolean(item));
  const section = (...names: string[]) => {
    const accepted = names.map(cleanLabel);
    const found = headings.find(item => accepted.includes(item.title));
    if (!found) return "";
    const end = headings.find(item => item.index > found.index && item.level <= found.level)?.index ?? lines.length;
    return lines.slice(found.index + 1, end).join("\n").trim();
  };
  const inline = (...names: string[]) => {
    const accepted = names.map(name => name.toLowerCase());
    const found = lines.find(line => {
      const match = line.match(/^\s*(?:[-*+]\s*)?([^:：]{2,60})\s*[:：]\s*(.+)\s*$/);
      return Boolean(match && accepted.includes(cleanLabel(match[1])));
    });
    const match = found?.match(/^\s*(?:[-*+]\s*)?[^:：]{2,60}\s*[:：]\s*(.+)\s*$/);
    return match?.[1]?.trim() ?? "";
  };
  const firstHeading = headings.find(item => item.level === 1);
  const titleSection = section("Short Business Problem Title", "Business Problem Title", "Problem Title", "Title");
  const genericTitleHeadings = new Set(["short business problem title", "business problem title", "problem title", "title"]);
  const headingTitle = firstHeading && !genericTitleHeadings.has(firstHeading.title) ? firstHeading.title : "";
  const firstContentLine = lines.find(line => line.trim() && !/^\s*[-*_]{3,}\s*$/.test(line));
  const title = titleSection.split("\n").map(line => line.trim()).find(Boolean) || headingTitle ||
    inline("Short Business Problem Title", "Business Problem Title", "Problem Title", "Title") ||
    firstContentLine?.replace(/^\s*#+\s*/, "").trim() || "";
  const industry = section("Industry", "Industry / Sector", "Business Industry") ||
    inline("Industry", "Industry / Sector", "Business Industry") || "Business";
  const constraintsText = section("Constraints", "Constraints and Requirements", "Requirements") ||
    inline("Constraints", "Requirements");
  const constraints = constraintsText.split("\n")
    .map(line => line.trim().replace(/^[-*+]\s+/, "").replace(/^\d+[.)]\s+/, ""))
    .filter(Boolean).slice(0, 40).map(line => line.slice(0, 300));
  const expectedOutcome = section("Required Production Outcome", "Production Outcome", "Expected Production Outcome", "Expected Outcome") ||
    inline("Required Production Outcome", "Production Outcome", "Expected Production Outcome", "Expected Outcome");
  return {
    title: title.replace(/^\s*#+\s*/, "").slice(0, 160) || "Untitled problem",
    industry: industry.slice(0, 120),
    constraints,
    expectedOutcome: expectedOutcome.slice(0, 4000),
  };
}

const SESSION_KEY = "solvex:anonymous-workspace-session";
const GRANT_KEY = "solvex:anonymous-workspace-grant";

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try { return (text ? JSON.parse(text) : {}) as T; }
  catch { throw new Error(`SOLVEX returned an invalid response (HTTP ${response.status}).`); }
}

export default function GuestPreview() {
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [fullSubmission, setFullSubmission] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<GuestProblem | null>(null);
  const [job, setJob] = useState<SolutionJob | null>(null);
  const [history, setHistory] = useState<GuestProblem[]>([]);
  const [catalog, setCatalog] = useState<CatalogSolution[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogMessage, setCatalogMessage] = useState("");
  const [publishedProducts, setPublishedProducts] = useState<PublishedMarketplaceProduct[]>([]);
  const [publishedCatalogState, setPublishedCatalogState] = useState("LOADING");
  const [trialBusy, setTrialBusy] = useState(false);
  const [grantBusy, setGrantBusy] = useState(false);
  const [artifactBuildBusy, setArtifactBuildBusy] = useState(false);
  const [artifactDownloadBusy, setArtifactDownloadBusy] = useState(false);
  const [artifactBuild, setArtifactBuild] = useState<AndroidArtifactBuild | null>(null);
  const [testInput, setTestInput] = useState("{\n  \"input\": \"CUSTOMER_TEST_VALUE\"\n}");
  const [marketplaceSession, setMarketplaceSession] = useState<MarketplaceSession | null>(null);
  const [running, setRunning] = useState(false);
  const [receipt, setReceipt] = useState<TestReceipt | null>(null);
  const [assessment, setAssessment] = useState<Record<string, unknown> | null>(null);
  const [evidence, setEvidence] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [focusTerminal, setFocusTerminal] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const progressRef = useRef<HTMLElement | null>(null);
  const [selectedProductId, setSelectedProductId] = useState(() => new URLSearchParams(window.location.search).get("productId") ?? "");

  useEffect(() => {
    let active = true;
    void fetch("/api/enterprise/marketplace/catalog", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    }).then(async response => {
      const body = await readJson<{ state?: string; products?: PublishedMarketplaceProduct[]; execution_authorized?: boolean }>(response);
      if (!response.ok || body.state !== "AUTHORITATIVE_PUBLISHED_CATALOG" || body.execution_authorized !== false) {
        throw new Error(body.state || "CANONICAL_MARKETPLACE_CATALOG_UNAVAILABLE");
      }
      if (active) {
        setPublishedProducts(Array.isArray(body.products) ? body.products : []);
        setPublishedCatalogState("AUTHORITATIVE_PUBLISHED_CATALOG");
      }
    }).catch(() => {
      if (active) {
        setPublishedProducts([]);
        setPublishedCatalogState("CANONICAL_MARKETPLACE_CATALOG_UNAVAILABLE");
      }
    });
    return () => { active = false; };
  }, []);

  const loadProblem = useCallback(async (active: WorkspaceSession, problemId: string) => {
    const response = await fetch(`/api/guest-preview/workspace-sessions/${active.id}/problems/${problemId}`, {
      headers: { Authorization: `Bearer ${active.token}`, Accept: "application/json" },
      cache: "no-store",
    });
    const body = await readJson<{ problem?: GuestProblem; job?: SolutionJob | null }>(response);
    if (!response.ok || !body.problem) throw new Error("Problem status is not available yet.");
    setProblem(body.problem);
    setJob(body.job ?? null);
    return body;
  }, []);

  const loadHistory = useCallback(async (active: WorkspaceSession) => {
    const response = await fetch(`/api/guest-preview/workspace-sessions/${active.id}/problems`, {
      headers: { Authorization: `Bearer ${active.token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = await readJson<{ problems?: GuestProblem[] }>(response);
    const items = Array.isArray(body.problems) ? body.problems : [];
    setHistory(items);
    if (items.length) {
      setTerminalOpen(true);
      setProblem(previous => previous ?? items[0]);
      const current = items[0];
      try { await loadProblem(active, current.id); } catch { /* retain the actual persisted problem receipt */ }
    }
  }, [loadProblem]);

  const loadCatalog = useCallback(async (active: WorkspaceSession) => {
    setCatalogLoading(true);
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${active.id}/catalog`, {
        headers: { Authorization: `Bearer ${active.token}`, Accept: "application/json" },
        cache: "no-store",
      });
      const body = await readJson<{ solutions?: CatalogSolution[]; state?: string }>(response);
      if (!response.ok) throw new Error(body.state || "Approved catalog is unavailable.");
      setCatalog(Array.isArray(body.solutions) ? body.solutions : []);
      setCatalogMessage("");
    } catch {
      setCatalog([]);
      setCatalogMessage("Approved solutions could not be loaded right now.");
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const createWorkspaceSession = useCallback(async () => {
    setSessionLoading(true);
    setError("");
    try {
      const cached = window.sessionStorage.getItem(SESSION_KEY);
      if (cached) {
        try {
          const value = JSON.parse(cached) as WorkspaceSession;
          if (value.id && value.token && Date.parse(value.expiresAt) > Date.now()) {
            setSession(value);
            // Enable problem intake as soon as the authenticated workspace exists.
            // History and catalog hydration are secondary and must not block submission.
            setSessionLoading(false);
            void loadHistory(value).catch(() => undefined);
            void loadCatalog(value);
            return;
          }
        } catch { /* create a fresh temporary session */ }
        window.sessionStorage.removeItem(SESSION_KEY);
      }
      const response = await fetch("/api/guest-preview/workspace-sessions", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      const body = await readJson<{ state?: string; sessionId?: string; sessionToken?: string; expiresAt?: string }>(response);
      if (!response.ok || !body.sessionId || !body.sessionToken || !body.expiresAt) {
        throw new Error(body.state || `Account-free workspace is unavailable (HTTP ${response.status}).`);
      }
      const created = { id: body.sessionId, token: body.sessionToken, expiresAt: body.expiresAt };
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(created));
      setSession(created);
      setNotice("Temporary workspace ready. No account or guest identity was created.");
      // Do not hold the submit button disabled while optional history/catalog requests load.
      setSessionLoading(false);
      void loadHistory(created).catch(() => undefined);
      void loadCatalog(created);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the anonymous SOLVEX workspace.");
    } finally {
      setSessionLoading(false);
    }
  }, [loadHistory, loadCatalog]);

  useEffect(() => { void createWorkspaceSession(); }, [createWorkspaceSession]);

  useEffect(() => {
    if (!focusTerminal || !problem?.id) return;
    window.requestAnimationFrame(() => progressRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    setFocusTerminal(false);
  }, [focusTerminal, problem?.id]);

  useEffect(() => {
    if (!session || !problem?.id || !job || !["QUEUED", "RUNNING"].includes(job.status)) return;
    const timer = window.setInterval(() => { void loadProblem(session, problem.id).catch(() => undefined); }, 8000);
    return () => window.clearInterval(timer);
  }, [session, problem?.id, job?.status, loadProblem]);

  const submitProblem = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || submitting) return;
    const parsed = parseProblemSubmission(fullSubmission);
    if (!parsed.title || fullSubmission.trim().length < 20) {
      setError("Paste the problem you want SOLVEX to solve (at least 20 characters).");
      return;
    }
    setSubmitting(true);
    setError("");
    setNotice("");
    setReceipt(null);
    setArtifactBuild(null);
    setJob(null);
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/problems`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          title: parsed.title, industry: parsed.industry || "Business", description: fullSubmission.trim(),
          constraints: parsed.constraints, expected_outcome: parsed.expectedOutcome || undefined,
        }),
        cache: "no-store",
      });
      const body = await readJson<{ state?: string; problem?: GuestProblem; jobId?: string; jobStatus?: string; workerState?: string; workerMissing?: string[] }>(response);
      if (!body.problem?.id) throw new Error(body.state || `Problem persistence was not confirmed (HTTP ${response.status}).`);
      setProblem(body.problem);
      setHistory(previous => [body.problem!, ...previous.filter(item => item.id !== body.problem!.id)]);
      setFocusTerminal(true);
      setTerminalOpen(true);
      setNotice("Problem accepted. Your SOLVEX terminal is open. Trial status will reflect the actual worker response.");
      if (body.state === "CUSTOMER_TRIAL_WORKER_NOT_READY") {
        setError(`Problem was saved. The existing enterprise worker is not ready: ${body.workerState ?? "NOT_CONFIGURED"}. The terminal receipt remains available.`);
      } else if (!response.ok) {
        setError(body.state || `Problem was saved, but automatic trial dispatch returned HTTP ${response.status}.`);
      } else if (body.jobId) {
        await loadProblem(session, body.problem.id);
      } else {
        await startTrial(body.problem.id);
      }
      setFullSubmission("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Problem submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  async function startTrial(requestedProblemId = problem?.id) {
    if (!session || !requestedProblemId || trialBusy) return;
    setTrialBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/problems/${requestedProblemId}/customer-trial`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, Accept: "application/json" },
        cache: "no-store",
      });
      const body = await readJson<{ state?: string; jobId?: string; reason?: string }>(response);
      setNotice(body.state || "Trial request returned.");
      if (!response.ok && body.state !== "CUSTOMER_TRIAL_ALREADY_ACTIVE") setError(body.reason || body.state || `Trial request returned HTTP ${response.status}.`);
      await loadProblem(session, requestedProblemId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer trial could not be started.");
    } finally {
      setTrialBusy(false);
    }
  }

  const buildMotorolaAndroidArtifact = async () => {
    if (!session || !job || artifactBuildBusy) return;
    setArtifactBuildBusy(true);
    setArtifactBuild(null);
    setError("");
    setNotice("");
    try {
      const url = "/api/guest-preview/workspace-sessions/" + session.id + "/jobs/" + job.id + "/build-software-artifact";
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: "Bearer " + session.token, Accept: "application/json" },
        cache: "no-store",
      });
      const body = await readJson<AndroidArtifactBuild>(response);
      setArtifactBuild(body);
      if (!response.ok) setError(body.reason || body.state || "Android APK build was blocked (HTTP " + response.status + ").");
      else setNotice(body.state === "SOFTWARE_ARTIFACT_ALREADY_EXISTS"
        ? "A private Android artifact is already stored for this job."
        : "Private Android APK candidate stored. Installation and release remain separate.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Android APK build could not be confirmed.");
    } finally {
      setArtifactBuildBusy(false);
    }
  };
  const downloadMotorolaAndroidArtifact = async () => {
    if (!session || !job || !artifactBuild?.artifactId || artifactDownloadBusy) return;
    setArtifactDownloadBusy(true);
    setError("");
    try {
      const url = "/api/guest-preview/workspace-sessions/" + session.id + "/jobs/" + job.id + "/software-artifact";
      const response = await fetch(url, { headers: { Authorization: "Bearer " + session.token, Accept: "application/vnd.android.package-archive" }, cache: "no-store" });
      if (!response.ok) throw new Error("Private APK download failed (HTTP " + response.status + ").");
      const blob = await response.blob();
      if (blob.size < 1 || blob.size > 40 * 1024 * 1024) throw new Error("APK download size is outside the allowed artifact bounds.");
      const objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "solvex-mobile-motorola.apk";
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Mobile browsers may read the object URL after the click handler returns.
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 30_000);
      setNotice("Private Motorola APK downloaded. Device installation and release remain unverified.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Private APK download could not be confirmed.");
    } finally {
      setArtifactDownloadBusy(false);
    }
  };
  const createGuestTestGrant = async () => {
    if (!session || !job || grantBusy) return;
    setGrantBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/jobs/${job.id}/guest-test-grants`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, Accept: "application/json" },
        cache: "no-store",
      });
      const grant = await readJson<{ state?: string; grantToken?: string; reason?: string }>(response);
      if (!response.ok || !grant.grantToken) throw new Error(grant.reason || grant.state || "Customer JIT test grant was not issued.");
      window.sessionStorage.setItem(GRANT_KEY, grant.grantToken);
      const testResponse = await fetch("/api/guest-preview/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ grantToken: grant.grantToken }),
        cache: "no-store",
      });
      const testSession = await readJson<MarketplaceSession & { state?: string }>(testResponse);
      if (!testResponse.ok || !testSession.sessionId) throw new Error(testSession.state || "Protected terminal test session was not created.");
      setMarketplaceSession(testSession);
      window.sessionStorage.removeItem(GRANT_KEY);
      setNotice("Protected customer JIT test session created.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer test grant could not be created.");
    } finally {
      setGrantBusy(false);
    }
  };

  const startMarketplaceTest = async () => {
    if (!session || !selectedProductId || grantBusy) return;
    setGrantBusy(true);
    setError("");
    try {
      const response = await fetch("/api/guest-preview/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ productId: selectedProductId }),
        cache: "no-store",
      });
      const body = await readJson<MarketplaceSession & { state?: string }>(response);
      if (!response.ok || !body.sessionId) throw new Error(body.state || `Marketplace test is unavailable (HTTP ${response.status}).`);
      setMarketplaceSession(body);
      setNotice("Marketplace test session created.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Marketplace test session could not be created.");
    } finally {
      setGrantBusy(false);
    }
  };

  const requestIndependentAssessment = async () => {
    if (!session || !job || !receipt?.passed) return;
    setRunning(true);
    setError("");
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/jobs/${job.id}/independent-assessment`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, Accept: "application/json" },
        cache: "no-store",
      });
      const body = await readJson<Record<string, unknown>>(response);
      setAssessment(body);
      if (!response.ok) setError(String(body.reason ?? body.state ?? "Independent assessment is blocked."));
      else setNotice(String(body.state ?? "Independent assessment response received."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Independent assessment could not be requested.");
    } finally {
      setRunning(false);
    }
  };

  const refreshCustomerEvidence = async () => {
    if (!session || !job) return;
    setRunning(true);
    setError("");
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/jobs/${job.id}/customer-evidence`, {
        headers: { Authorization: `Bearer ${session.token}`, Accept: "application/json" },
        cache: "no-store",
      });
      const body = await readJson<Record<string, unknown>>(response);
      setEvidence(body);
      if (!response.ok) setError(String(body.state ?? "Customer evidence is not released yet."));
      else setNotice("Customer evidence package retrieved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customer evidence could not be retrieved.");
    } finally {
      setRunning(false);
    }
  };

  const runMarketplaceJit = async () => {
    if (!session || !marketplaceSession || running) return;
    setRunning(true);
    setError("");
    setReceipt(null);
    try {
      const parsed = JSON.parse(testInput);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Test input must be a JSON object.");
      const response = await fetch(`/api/guest-preview/sessions/${marketplaceSession.sessionId}/runs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ testInput: parsed }),
        cache: "no-store",
      });
      const body = await readJson<{ state?: string; receipt?: TestReceipt }>(response);
      if (!body.receipt) throw new Error(body.state || `Test run did not return a receipt (HTTP ${response.status}).`);
      setReceipt(body.receipt);
      if (!response.ok) setError(body.state || "Test execution did not complete.");
      else setNotice(body.state || "Test completed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "JIT test could not be completed.");
    } finally {
      setRunning(false);
    }
  };

  const passedStages = job?.stages?.filter(stage => stage.status === "PASSED").length ?? 0;
  const stageCount = job?.stages?.length ?? 0;
  const canBuildMotorolaAndroidArtifact = Boolean(session && problem && job && /motorola/i.test(problem.title) && /android/i.test(problem.title) && job.status === "REVIEW_REQUIRED" && stageCount === 21 && passedStages === 21 && job.jitCandidateId);
  const savedGrant = window.sessionStorage.getItem(GRANT_KEY);

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-slate-100 sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-4xl">
        <a href="https://uarefake.com" className="inline-flex items-center gap-2 text-sm text-cyan-300 hover:text-cyan-200"><ArrowLeft size={15} /> Back to SOLVEX</a>
        <header className="mb-7 mt-7">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300"><ShieldCheck size={16} /> SOLVEX · Infinite Space Solution Engine</div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Your problem-solving workspace</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Submit a business problem or test an existing approved JIT solution. No account or guest identity is required before purchase.</p>
        </header>

        <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5" aria-label="Canonical published marketplace catalog">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Published SOLVEX marketplace</h2>
              <p className="mt-1 text-xs text-slate-400">Live published records from the same canonical catalog used by uarefake.com and the SOLVEX Android app.</p>
            </div>
            <a href="https://uarefake.com/marketplace" className="text-xs font-medium text-cyan-300 hover:text-cyan-200">Open marketplace</a>
          </div>
          {publishedCatalogState === "LOADING" ? <p className="mt-3 text-sm text-slate-400">Loading canonical published products…</p> :
            publishedCatalogState !== "AUTHORITATIVE_PUBLISHED_CATALOG" ? <p className="mt-3 text-sm text-amber-300">The canonical catalog is temporarily unavailable. No cached or unverified products are shown.</p> :
              publishedProducts.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {publishedProducts.map(product => <a key={product.id} href={product.productPageUrl} className="rounded-lg border border-slate-800 bg-slate-950 p-3 hover:border-cyan-700">
                  <span className="block text-sm font-medium text-slate-100">{product.name}</span>
                  <span className="mt-1 block text-xs text-slate-400">{product.category} · {product.platform} · {product.verified ? "Independently verified" : "Not verified"}</span>
                  <span className="mt-2 block text-xs text-slate-500">{product.description}</span>
                </a>)}
              </div> : <p className="mt-3 text-sm text-slate-400">No products are currently published in the canonical catalog. Verified candidates remain unpublished until pricing and license policy requirements are satisfied.</p>}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-lg font-semibold">Main workspace</h2><p className="mt-1 text-xs text-slate-400">One place to submit, follow, and test a solution</p></div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className={session ? "h-2 w-2 rounded-full bg-emerald-400" : "h-2 w-2 rounded-full bg-amber-400"} />
              {sessionLoading ? "Opening workspace…" : session ? "Temporary session ready" : "Workspace unavailable"}
              <button type="button" onClick={() => void createWorkspaceSession()} disabled={sessionLoading} aria-label="Refresh workspace" className="rounded p-1 hover:bg-slate-800 disabled:opacity-50"><RefreshCw size={14} /></button>
            </div>
          </div>

          <form onSubmit={submitProblem} className="space-y-4">
            <label className="block text-sm font-medium">Complete problem submission
              <span className="mt-1 block text-xs font-normal text-slate-400">Paste everything in one shot: problem title, industry, short business problem, problem description, constraints, required production outcome, and the actual problem to generate.</span>
              <textarea required minLength={20} maxLength={20000} rows={14} value={fullSubmission} onChange={event => setFullSubmission(event.target.value)} placeholder={"# Problem title\n\n## Industry\n...\n\n## Short Business Problem\n...\n\n## Problem Description\n...\n\n## Constraints\n...\n\n## Actual Problem to Generate\n...\n\n### Required Production Outcome\n..."} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 font-mono text-xs leading-6 outline-none focus:border-cyan-500" />
            </label>
            <p className="text-xs leading-5 text-slate-500">Submitting starts the existing bounded pre-purchase solution trial. It does not authorize purchase, publication, or release.</p>
            <button type="submit" disabled={!session || sessionLoading || submitting || fullSubmission.trim().length < 20} className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-50">
              {submitting ? <><LoaderCircle size={16} className="animate-spin" /> Submitting problem…</> : "Submit problem"}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="text-sm font-semibold">Approved solutions available to test</h3><p className="mt-1 text-xs text-slate-500">Only active marketplace products with an approved JIT test binding appear here.</p></div>
              <span className="text-xs text-slate-500">{catalogLoading ? "Loading catalog…" : `${catalog.length} available`}</span>
            </div>
            {catalogLoading ? <p className="mt-3 text-sm text-slate-400">Checking approved solutions…</p> :
              catalog.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {catalog.map(item => <button key={item.productId} type="button" onClick={() => setSelectedProductId(item.productId)} className={`rounded-lg border p-3 text-left transition ${selectedProductId === item.productId ? "border-cyan-500 bg-cyan-950/30" : "border-slate-800 bg-slate-950 hover:border-slate-600"}`}>
                  <span className="block text-sm font-medium text-slate-100">{item.name}</span><span className="mt-1 block text-xs text-slate-500">{item.sku}</span>
                </button>)}
              </div> : <p className="mt-3 rounded-lg bg-slate-950 p-3 text-sm leading-6 text-slate-400">{catalogMessage || "There are no approved JIT products enabled for public testing yet. You can submit a business problem above to start a new solution."}</p>}
          </div>

          {selectedProductId && (
            <div className="mt-5 rounded-xl border border-slate-700 bg-slate-950 p-4">
              <p className="text-sm font-medium">Existing marketplace solution selected</p>
              <p className="mt-1 break-all font-mono text-xs text-slate-500">{selectedProductId}</p>
              <button type="button" onClick={() => void startMarketplaceTest()} disabled={!session || grantBusy} className="mt-3 w-full rounded-lg border border-cyan-700 px-4 py-3 text-sm font-semibold text-cyan-200 hover:bg-cyan-950 disabled:opacity-50">
                {grantBusy ? "Opening test session…" : "Test selected solution"}
              </button>
            </div>
          )}
        </section>

        {(problem || history.length > 0) && (
          <section ref={progressRef} id="solution-terminal" tabIndex={-1} role={terminalOpen ? "dialog" : undefined} aria-modal={terminalOpen ? true : undefined} aria-label="SOLVEX terminal for accepted problem" className={terminalOpen ? "fixed inset-0 z-[100] m-0 min-h-screen w-full max-w-none overflow-y-auto rounded-none border-0 bg-slate-950 p-4 shadow-2xl outline-none sm:p-8" : "mt-5 scroll-mt-6 rounded-2xl border border-cyan-900/70 bg-slate-900/90 p-4 outline-none sm:p-6"}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-semibold">Your SOLVEX terminal</h2><p className="mt-1 text-xs text-slate-400">{problem?.title}</p></div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => session && problem && void loadProblem(session, problem.id)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800">Refresh status</button>
                {terminalOpen && <button type="button" onClick={() => setTerminalOpen(false)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800">Back to intake</button>}
              </div>
            </div>
            {problem && <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-slate-800 px-3 py-1">{problem.status}</span>
              {job && <span className="rounded-full bg-slate-800 px-3 py-1">Job: {job.status}</span>}
            </div>}
            {problem && <p className="mt-2 break-all font-mono text-[11px] text-slate-500">Submission receipt: {problem.id}{job ? ` · Solution job: ${job.id}` : ""}</p>}
            {job && (
              <>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-950 p-3"><p className="text-xs text-slate-500">Enterprise pipeline</p><p className="mt-1 text-sm font-medium">{job.status}</p><p className="mt-1 text-xs text-slate-500">{passedStages} of {stageCount || 21} stages passed</p></div>
                  <div className="rounded-lg bg-slate-950 p-3"><p className="text-xs text-slate-500">JIT candidate</p><p className="mt-1 text-sm font-medium">{job.jitCandidateId ? "Generated" : "Not generated yet"}</p><p className="mt-1 break-all font-mono text-xs text-slate-500">{job.jitCandidateSha256 ?? "Awaiting artifact digest"}</p></div>
                </div>
                {job.stages?.length > 0 && (
                  <details className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <summary className="cursor-pointer text-sm font-medium">Execution stages and evidence ({stageCount})</summary>
                    <div className="mt-3 space-y-2">
                      {job.stages.map(stage => <div key={stage.stage_number} className="flex items-center justify-between gap-3 border-b border-slate-800 py-2 text-xs">
                        <span className="text-slate-300">{stage.stage_number}. {stage.stage_name}</span>
                        <span className={stage.status === "PASSED" ? "text-emerald-300" : stage.status === "FAILED" ? "text-rose-300" : "text-slate-400"}>{stage.status}</span>
                        {stage.customer_evidence && <details className="mt-2 basis-full rounded bg-slate-900 p-2"><summary className="cursor-pointer text-xs text-slate-400">View stage evidence</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-300">{JSON.stringify(stage.customer_evidence, null, 2)}</pre></details>}
                      </div>)}
                    </div>
                  </details>
                )}
                {canBuildMotorolaAndroidArtifact && (
                  <div className="mt-4 rounded-lg border border-emerald-900/70 bg-emerald-950/10 p-3">
                    <p className="text-sm font-medium text-emerald-200">Native Motorola Android build</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Builds the pinned SOLVEX Mobile source against this completed job. It does not rerun the 21 stages, execute the customer app, install it, or authorize release.</p>
                    <button type="button" onClick={() => void buildMotorolaAndroidArtifact()} disabled={artifactBuildBusy} className="mt-3 w-full rounded-lg bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50">
                      {artifactBuildBusy ? "Building private Android APK…" : "Build private Android APK"}
                    </button>
                    {artifactBuild && (
                      <div className="mt-3 rounded bg-slate-950 p-3 text-xs text-slate-300">
                        <p className="font-semibold">{artifactBuild.state || "Build response"}</p>
                        {artifactBuild.artifactId && <p className="mt-1 break-all">Artifact: {artifactBuild.artifactId}</p>}
                        {artifactBuild.artifactSha256 && <p className="mt-1 break-all font-mono">SHA-256: {artifactBuild.artifactSha256}</p>}
                        {artifactBuild.sizeBytes !== undefined && <p className="mt-1">Size: {artifactBuild.sizeBytes.toLocaleString()} bytes</p>}
                        {artifactBuild.androidBuild && <p className="mt-1">Package: {artifactBuild.androidBuild.packageName || "—"} · Unit tests: {artifactBuild.androidBuild.unitTestCount ?? "—"} · Signature verified: {String(artifactBuild.androidBuild.signatureVerified === true)}</p>}
                        {artifactBuild.reason && <p className="mt-1 text-amber-200">{artifactBuild.reason}</p>}
                        {artifactBuild.artifactId && <button type="button" onClick={() => void downloadMotorolaAndroidArtifact()} disabled={artifactDownloadBusy} className="mt-3 w-full rounded-lg border border-emerald-700 px-3 py-2 font-semibold text-emerald-200 disabled:opacity-50">{artifactDownloadBusy ? "Downloading APK…" : "Download private APK"}</button>}
                      </div>
                    )}
                  </div>
                )}
                {job.status === "REVIEW_REQUIRED" && job.jitCandidateId && (
                  <div className="mt-4 rounded-lg border border-cyan-900 bg-cyan-950/20 p-3">
                    <p className="text-sm font-medium text-cyan-200">JIT candidate ready for customer testing</p>
                    <p className="mt-1 text-xs text-slate-400">The candidate remains protected. Its source is not exposed to the browser.</p>
                    {job.guestTestAvailable ? (
                      <button type="button" onClick={() => void createGuestTestGrant()} disabled={grantBusy} className="mt-3 w-full rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
                        {grantBusy ? "Preparing protected test…" : "Open protected JIT test"}
                      </button>
                    ) : <p className="mt-3 text-xs text-amber-200">The dedicated guest runner is not currently execution-verified. Testing remains blocked.</p>}
                  </div>
                )}
                {["QUEUED", "RUNNING"].includes(job.status) && <p className="mt-4 text-xs text-cyan-200">The existing enterprise worker is processing this job. This status refreshes automatically.</p>}
              </>
            )}
            {problem && !job && (
              <div className="mt-4 rounded-lg border border-amber-900/60 bg-amber-950/20 p-3">
                <p className="text-sm font-medium">Problem received and persisted</p>
                <p className="mt-1 text-xs text-amber-200">Your submission receipt is saved. No solution job exists yet, so generation has not started. This terminal will show the job here once the worker accepts it.</p>
                <button type="button" onClick={() => void startTrial(problem.id)} disabled={trialBusy} className="mt-3 w-full rounded-lg border border-amber-800 px-4 py-3 text-sm font-semibold text-amber-100 hover:bg-amber-950 disabled:opacity-50">
                  {trialBusy ? "Checking worker readiness…" : "Retry trial dispatch"}
                </button>
              </div>
            )}
            {history.length > 1 && (
              <details className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3">
                <summary className="cursor-pointer text-sm font-medium">Earlier submissions ({history.length - 1})</summary>
                <div className="mt-3 space-y-2">
                  {history.slice(1).map(item => <button key={item.id} type="button" onClick={() => { setProblem(item); setJob(null); setArtifactBuild(null); if (session) void loadProblem(session, item.id); }} className="block w-full rounded-lg bg-slate-900 p-3 text-left hover:bg-slate-800">
                    <span className="block text-sm font-medium">{item.title}</span><span className="mt-1 block text-xs text-slate-500">{item.status} · {item.id}</span>
                  </button>)}
                </div>
              </details>
            )}
            <div className="mt-4 rounded-lg border border-amber-900/60 bg-amber-950/20 p-3 text-xs leading-5 text-amber-200">Generation and customer testing do not authorize independent verification, marketplace publication, purchase, or release. Those existing controls remain separate.</div>
          </section>
        )}

        {marketplaceSession && (
          <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-6">
            <h2 className="text-lg font-semibold">Protected JIT test</h2>
            <p className="mt-2 text-xs text-slate-400">Session {marketplaceSession.sessionId} · expires {new Date(marketplaceSession.expiresAt).toLocaleString()} · {marketplaceSession.maxRuns} runs</p>
            <label className="mt-4 block text-sm font-medium">Test input (JSON object)
              <textarea value={testInput} onChange={event => setTestInput(event.target.value)} rows={5} spellCheck={false} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500" />
            </label>
            <button type="button" onClick={() => void runMarketplaceJit()} disabled={running} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
              {running ? <><LoaderCircle size={16} className="animate-spin" /> Running JIT test…</> : <><Play size={16} /> Run JIT software</>}
            </button>
            {receipt && <pre className="mt-4 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 text-xs text-slate-300">{JSON.stringify(receipt, null, 2)}</pre>}
            {receipt?.passed === true && job && (
              <button type="button" onClick={() => void requestIndependentAssessment()} disabled={running} className="mt-4 w-full rounded-lg border border-cyan-700 px-4 py-3 text-sm font-semibold text-cyan-200 hover:bg-cyan-950 disabled:opacity-50">
                {running ? "Requesting independent assessment…" : "Request independent verification"}
              </button>
            )}
            {assessment && (
              <div className="mt-4 rounded-lg border border-slate-700 bg-slate-950 p-3">
                <p className="text-sm font-semibold">Independent assessment response</p>
                <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-300">{JSON.stringify(assessment, null, 2)}</pre>
                <p className="mt-2 text-xs text-amber-200">Integrity assessment is not factual verification or release authorization.</p>
                <button type="button" onClick={() => void refreshCustomerEvidence()} disabled={running} className="mt-3 w-full rounded-lg border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50">
                  Refresh customer evidence
                </button>
              </div>
            )}
            {evidence && <pre className="mt-4 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 text-xs text-slate-300">{JSON.stringify(evidence, null, 2)}</pre>}
          </section>
        )}

        {sessionLoading && <p className="mt-5 flex items-center gap-2 text-sm text-slate-400"><LoaderCircle size={16} className="animate-spin" /> Opening your temporary workspace…</p>}
        {error && <p className="mt-5 rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-sm text-rose-200" role="alert">{error}</p>}
        {notice && <p className="mt-5 rounded-lg border border-emerald-800 bg-emerald-950/30 p-3 text-sm text-emerald-200" role="status">{notice}</p>}
        <footer className="mt-7 flex flex-wrap justify-between gap-2 border-t border-slate-800 pt-4 text-xs text-slate-500"><span>PROVE BEFORE POWER</span><span className="flex flex-wrap gap-3"><a href="https://uarefake.com/#terms" target="_blank" rel="noopener noreferrer">Terms</a><a href="https://uarefake.com/#privacy" target="_blank" rel="noopener noreferrer">Privacy</a><a href="https://uarefake.com/#refund" target="_blank" rel="noopener noreferrer">Refund</a><a href="https://uarefake.com/#license" target="_blank" rel="noopener noreferrer">License</a></span><span>CAPABILITY ≠ AUTHORITY ≠ AUTHORIZATION ≠ EXECUTION</span></footer>
      </section>
    </main>
  );
}
