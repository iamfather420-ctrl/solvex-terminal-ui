import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, FileCheck2, LoaderCircle, Play, RefreshCw, ShieldCheck } from "lucide-react";

type WorkspaceSession = { id: string; token: string; expiresAt: string };
type WorkspaceProblem = {
  id: string;
  engineProblemId?: string | null;
  title: string;
  industry: string;
  status: string;
  createdAt?: string;
  receipt?: Record<string, unknown>;
  solution?: unknown;
  paradoxExecution?: Record<string, unknown> | null;
  sandboxVerification?: Record<string, unknown> | null;
  independentVerifier?: Record<string, unknown>;
  jitArtifact?: { artifactId?: string | null; sha256: string; sourceReturned?: false } | null;
};
type RunReceipt = {
  state?: string;
  testOutcome?: string;
  artifactSha256?: string;
  executionBoundary?: string;
  missing?: string[];
  durationMs?: number;
  [key: string]: unknown;
};
type MarketplaceSession = { sessionId: string; expiresAt: string; maxRuns: number; productId?: string };

const SESSION_KEY = "solvex:anonymous-workspace-session";

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try { return (text ? JSON.parse(text) : {}) as T; }
  catch { throw new Error(`SOLVEX returned an invalid response (HTTP ${response.status}).`); }
}

export default function GuestPreview() {
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<WorkspaceProblem | null>(null);
  const [history, setHistory] = useState<WorkspaceProblem[]>([]);
  const [testRecord, setTestRecord] = useState("{\n  \"input\": \"CUSTOMER_TEST_VALUE\"\n}");
  const [running, setRunning] = useState(false);
  const [runReceipt, setRunReceipt] = useState<RunReceipt | null>(null);
  const [marketplaceSession, setMarketplaceSession] = useState<MarketplaceSession | null>(null);
  const [marketplaceBusy, setMarketplaceBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selectedProductId = new URLSearchParams(window.location.search).get("productId") ?? "";
  const storedGrant = window.sessionStorage.getItem("solvex.customer.guest-test-grant");

  const loadHistory = useCallback(async (active: WorkspaceSession) => {
    const response = await fetch(`/api/guest-preview/workspace-sessions/${active.id}/problems`, {
      headers: { Authorization: `Bearer ${active.token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = await readJson<{ problems?: WorkspaceProblem[] }>(response);
    const items = Array.isArray(body.problems) ? body.problems : [];
    setHistory(items);
    if (items.length && !problem) {
      const latest = items[0];
      setProblem(latest);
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
            await loadHistory(value);
            return;
          }
        } catch { /* create a fresh anonymous session below */ }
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
      setNotice("Your private, temporary workspace is ready. No account or guest identity was created.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the anonymous SOLVEX workspace.");
    } finally {
      setSessionLoading(false);
    }
  }, [loadHistory]);

  useEffect(() => { void createWorkspaceSession(); }, [createWorkspaceSession]);

  const submitProblem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session || submitting) return;
    setSubmitting(true);
    setError("");
    setNotice("");
    setRunReceipt(null);
    try {
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/problems`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          industry: industry.trim(),
          description: description.trim(),
          constraints: constraints.split("\n").map(value => value.trim()).filter(Boolean),
        }),
        cache: "no-store",
      });
      const body = await readJson<WorkspaceProblem & { state?: string; problemRecordId?: string; receipt?: Record<string, unknown> }>(response);
      if (!body.problemRecordId) throw new Error(body.state || `Problem processing was not confirmed (HTTP ${response.status}).`);
      const created: WorkspaceProblem = {
        id: body.problemRecordId,
        engineProblemId: body.engineProblemId,
        title: title.trim(),
        industry: industry.trim(),
        status: body.status ?? body.state ?? "UNKNOWN",
        receipt: body.receipt,
        solution: body.solution,
        paradoxExecution: body.paradoxExecution,
        sandboxVerification: body.sandboxVerification,
        independentVerifier: body.independentVerifier,
        jitArtifact: body.jitArtifact,
      };
      setProblem(created);
      setHistory(previous => [created, ...previous.filter(item => item.id !== created.id)]);
      const decomposition = body.receipt?.decomposition;
      const requiredEntities = decomposition && typeof decomposition === "object" && "capabilitiesRequired" in decomposition
        ? (decomposition as { capabilitiesRequired?: unknown }).capabilitiesRequired
        : null;
      if (Array.isArray(requiredEntities) && requiredEntities.every(key => typeof key === "string") && requiredEntities.length) {
        setTestRecord(JSON.stringify(Object.fromEntries(requiredEntities.map(key => [key as string, "CUSTOMER_TEST_VALUE"])), null, 2));
      } else {
        setTestRecord("{\n  \"input\": \"CUSTOMER_TEST_VALUE\"\n}");
      }
      setTitle("");
      setIndustry("");
      setDescription("");
      setConstraints("");
      setNotice(body.state || "Problem response received.");
      if (!response.ok) setError(body.state || `SOLVEX returned HTTP ${response.status}; review the actual receipt below.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Problem submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const runGeneratedJit = async () => {
    if (!session || !problem?.id || running) return;
    setRunning(true);
    setError("");
    setRunReceipt(null);
    try {
      const record = JSON.parse(testRecord);
      if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("Test data must be a JSON object.");
      const response = await fetch(`/api/guest-preview/workspace-sessions/${session.id}/problems/${problem.id}/runs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ record }),
        cache: "no-store",
      });
      const body = await readJson<{ state?: string; receipt?: RunReceipt }>(response);
      if (!body.receipt) throw new Error(body.state || `JIT test did not return a receipt (HTTP ${response.status}).`);
      setRunReceipt(body.receipt);
      setNotice(body.state || "JIT execution response received.");
      if (!response.ok) setError(body.state || `JIT execution returned HTTP ${response.status}.`);
      await loadHistory(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "JIT test could not be completed.");
    } finally {
      setRunning(false);
    }
  };

  const startMarketplaceTest = async () => {
    if (!session || marketplaceBusy || (!selectedProductId && !storedGrant)) return;
    setMarketplaceBusy(true);
    setError("");
    try {
      const response = await fetch("/api/guest-preview/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(storedGrant ? { grantToken: storedGrant } : { productId: selectedProductId }),
        cache: "no-store",
      });
      const body = await readJson<MarketplaceSession & { state?: string }>(response);
      if (!response.ok || !body.sessionId) throw new Error(body.state || `Marketplace testing is unavailable (HTTP ${response.status}).`);
      setMarketplaceSession(body);
      if (storedGrant) window.sessionStorage.removeItem("solvex.customer.guest-test-grant");
      setNotice("The selected approved artifact has an isolated test session.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Marketplace test session could not be created.");
    } finally {
      setMarketplaceBusy(false);
    }
  };

  const runMarketplaceJit = async () => {
    if (!session || !marketplaceSession || running) return;
    setRunning(true);
    setError("");
    try {
      const parsed = JSON.parse(testRecord);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Test data must be a JSON object.");
      const response = await fetch(`/api/guest-preview/sessions/${marketplaceSession.sessionId}/runs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ testInput: parsed }),
        cache: "no-store",
      });
      const body = await readJson<{ state?: string; receipt?: RunReceipt }>(response);
      if (!body.receipt) throw new Error(body.state || `Marketplace test returned HTTP ${response.status}.`);
      setRunReceipt(body.receipt);
      if (!response.ok) setError(body.state || "Marketplace test did not complete.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Marketplace test failed.");
    } finally {
      setRunning(false);
    }
  };

  const receipt = problem?.receipt ?? {};
  const paradox = problem?.paradoxExecution ?? (receipt.paradoxExecution as Record<string, unknown> | undefined);
  const verification = problem?.sandboxVerification ?? (receipt.sandboxVerification as Record<string, unknown> | undefined);
  const verifier = problem?.independentVerifier ?? (receipt.remoteVerifier as Record<string, unknown> | undefined);
  const solution = problem?.solution ?? receipt.solution;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-slate-100 sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-4xl">
        <a href="/" className="inline-flex items-center gap-2 text-sm text-cyan-300 hover:text-cyan-200">
          <ArrowLeft size={15} /> Back
        </a>
        <header className="mb-7 mt-7">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
            <ShieldCheck size={16} /> SOLVEX · Infinite Space Solution Engine
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Your problem-solving workspace</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
            Enter a business problem or open an existing approved JIT solution. Work and test before purchase; no account is needed.
          </p>
        </header>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Main workspace</h2>
              <p className="mt-1 text-xs text-slate-400">Problem intake and solution testing</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className={session ? "h-2 w-2 rounded-full bg-emerald-400" : "h-2 w-2 rounded-full bg-amber-400"} />
              {sessionLoading ? "Opening workspace…" : session ? "Temporary session ready" : "Workspace unavailable"}
              <button type="button" onClick={() => void createWorkspaceSession()} disabled={sessionLoading} aria-label="Refresh workspace" className="rounded p-1 hover:bg-slate-800 disabled:opacity-50">
                <RefreshCw size={14} />
              </button>
            </div>
          </div>

          <form onSubmit={submitProblem} className="space-y-4">
            <label className="block text-sm font-medium">What business problem needs solving?
              <input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="Short problem title" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-sm outline-none focus:border-cyan-500" />
            </label>
            <label className="block text-sm font-medium">Industry
              <input required maxLength={120} value={industry} onChange={event => setIndustry(event.target.value)} placeholder="Industry or business area" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-sm outline-none focus:border-cyan-500" />
            </label>
            <label className="block text-sm font-medium">Describe the problem
              <textarea required minLength={20} maxLength={20000} rows={5} value={description} onChange={event => setDescription(event.target.value)} placeholder="Describe the situation, constraints, affected systems, and desired outcome…" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-sm leading-6 outline-none focus:border-cyan-500" />
            </label>
            <label className="block text-sm font-medium">Constraints <span className="font-normal text-slate-500">(optional, one per line)</span>
              <textarea maxLength={12000} rows={2} value={constraints} onChange={event => setConstraints(event.target.value)} placeholder="Timing, budget, integrations, operational limits…" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-sm outline-none focus:border-cyan-500" />
            </label>
            <button type="submit" disabled={!session || sessionLoading || submitting || !title.trim() || !industry.trim() || description.trim().length < 20} className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-50">
              {submitting ? <><LoaderCircle size={16} className="animate-spin" /> Processing problem…</> : "Submit problem"}
            </button>
          </form>

          {selectedProductId && (
            <div className="mt-5 rounded-xl border border-slate-700 bg-slate-950 p-4">
              <p className="text-sm font-medium">Existing marketplace solution selected</p>
              <p className="mt-1 break-all font-mono text-xs text-slate-500">{selectedProductId}</p>
              <button type="button" onClick={() => void startMarketplaceTest()} disabled={!session || marketplaceBusy} className="mt-3 w-full rounded-lg border border-cyan-700 px-4 py-3 text-sm font-semibold text-cyan-200 hover:bg-cyan-950 disabled:opacity-50">
                {marketplaceBusy ? "Opening test session…" : "Test selected solution"}
              </button>
            </div>
          )}
          {storedGrant && (
            <div className="mt-5 rounded-xl border border-cyan-900 bg-cyan-950/30 p-4">
              <p className="text-sm font-medium">Customer-authorized JIT test grant detected</p>
              <button type="button" onClick={() => void startMarketplaceTest()} disabled={!session || marketplaceBusy} className="mt-3 w-full rounded-lg border border-cyan-700 px-4 py-3 text-sm font-semibold text-cyan-200 hover:bg-cyan-950 disabled:opacity-50">
                {marketplaceBusy ? "Opening test session…" : "Open authorized JIT test"}
              </button>
            </div>
          )}
        </section>

        {(problem || history.length > 0) && (
          <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Solution and proof</h2>
              <span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300">{problem?.status ?? "History"}</span>
            </div>
            {problem && (
              <>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-950 p-3">
                    <p className="text-xs text-slate-500">Paradox engine</p>
                    <p className="mt-1 text-sm font-medium">{String(paradox?.status ?? "NOT_REPORTED")}</p>
                    <p className="mt-1 text-xs text-slate-500">Execution: {String(paradox?.executed ?? paradox?.status === "PARADOX_EXECUTION_COMPLETE")}</p>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-3">
                    <p className="text-xs text-slate-500">Candidate sandbox verification</p>
                    <p className="mt-1 text-sm font-medium">{String(verification?.state ?? "NOT_REPORTED")}</p>
                    <p className="mt-1 text-xs text-slate-500">Accepted: {String(verification?.accepted === true)}</p>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-3 sm:col-span-2">
                    <p className="text-xs text-slate-500">Independent verifier response</p>
                    <p className="mt-1 text-sm font-medium">{verifier?.submitted === true ? (verifier.accepted === true ? "Request accepted by verifier endpoint" : "Request submitted; not accepted") : String(verifier?.reason ?? "NOT_CONFIGURED_OR_NOT_REPORTED")}</p>
                  </div>
                </div>
                {solution !== undefined && (
                  <details className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <summary className="cursor-pointer text-sm font-medium">View generated solution</summary>
                    <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-300">{JSON.stringify(solution, null, 2)}</pre>
                  </details>
                )}
                {problem.jitArtifact && (
                  <div className="mt-4 rounded-lg border border-cyan-900 bg-cyan-950/20 p-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-cyan-200"><FileCheck2 size={16} /> JIT artifact retrieved</div>
                    <p className="mt-2 break-all font-mono text-xs text-slate-400">SHA-256: {problem.jitArtifact.sha256}</p>
                    <p className="mt-1 text-xs text-slate-500">Source remains protected and is not returned to the browser.</p>
                  </div>
                )}
                {problem.jitArtifact && (
                  <div className="mt-4">
                    <label className="block text-sm font-medium" htmlFor="jit-test-record">Test data (JSON object)</label>
                    <textarea id="jit-test-record" value={testRecord} onChange={event => setTestRecord(event.target.value)} rows={5} spellCheck={false} className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500" />
                    <button type="button" onClick={() => void runGeneratedJit()} disabled={running} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">
                      {running ? <><LoaderCircle size={16} className="animate-spin" /> Running JIT test…</> : <><Play size={16} /> Run generated JIT software</>}
                    </button>
                  </div>
                )}
              </>
            )}
            {runReceipt && (
              <div className="mt-4 rounded-lg border border-slate-700 bg-slate-950 p-4">
                <p className="text-sm font-semibold">Execution receipt · {String(runReceipt.testOutcome ?? runReceipt.state ?? "RESULT")}</p>
                <p className="mt-1 text-xs text-slate-400">Boundary: {String(runReceipt.executionBoundary ?? "NOT_REPORTED")} · Duration: {String(runReceipt.durationMs ?? "—")} ms</p>
                {Array.isArray(runReceipt.missing) && <p className="mt-2 text-xs text-slate-400">Missing inputs: {runReceipt.missing.join(", ") || "none"}</p>}
                <pre className="mt-3 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-300">{JSON.stringify(runReceipt, null, 2)}</pre>
              </div>
            )}
            {history.length > 1 && (
              <details className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3">
                <summary className="cursor-pointer text-sm font-medium">Earlier submissions ({history.length - 1})</summary>
                <div className="mt-3 space-y-2">
                  {history.slice(1).map(item => (
                    <button key={item.id} type="button" onClick={() => setProblem(item)} className="block w-full rounded-lg bg-slate-900 p-3 text-left hover:bg-slate-800">
                      <span className="block text-sm font-medium">{item.title}</span>
                      <span className="mt-1 block text-xs text-slate-500">{item.status} · {item.id}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
            <div className="mt-4 rounded-lg border border-amber-900/60 bg-amber-950/20 p-3 text-xs leading-5 text-amber-200">
              Purchase, publication, and release are not authorized by candidate generation or a sandbox test. Independent verification and existing approval gates remain separate.
            </div>
          </section>
        )}

        {marketplaceSession && (
          <section className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-6">
            <h2 className="text-lg font-semibold">Marketplace test session</h2>
            <p className="mt-2 text-xs text-slate-400">Session {marketplaceSession.sessionId} · expires {new Date(marketplaceSession.expiresAt).toLocaleString()} · {marketplaceSession.maxRuns} runs</p>
            <button type="button" onClick={() => void runMarketplaceJit()} disabled={running} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-700 px-4 py-3 font-semibold text-cyan-200 hover:bg-cyan-950 disabled:opacity-50">
              <Play size={16} /> {running ? "Running marketplace test…" : "Run selected marketplace JIT"}
            </button>
          </section>
        )}

        {sessionLoading && <p className="mt-5 flex items-center gap-2 text-sm text-slate-400"><LoaderCircle size={16} className="animate-spin" /> Opening your temporary workspace…</p>}
        {error && <p className="mt-5 rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-sm text-rose-200" role="alert">{error}</p>}
        {notice && <p className="mt-5 rounded-lg border border-emerald-800 bg-emerald-950/30 p-3 text-sm text-emerald-200" role="status">{notice}</p>}

        <footer className="mt-7 flex flex-wrap justify-between gap-2 border-t border-slate-800 pt-4 text-xs text-slate-500">
          <span>PROVE BEFORE POWER</span>
          <span>CAPABILITY ≠ AUTHORITY ≠ AUTHORIZATION ≠ EXECUTION</span>
        </footer>
      </section>
    </main>
  );
}
