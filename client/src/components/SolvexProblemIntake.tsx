import { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, FileCode2, LockKeyhole, ShieldCheck } from "lucide-react";

type EngineResult = {
  artifact?: { artifactId?: string; problemId?: string; sha256?: string; source?: string; productionAuthorized?: false };
  engine?: Record<string, unknown>;
  solution?: Record<string, unknown>;
  status?: string;
  proofTerminal?: Record<string, unknown>;
  independentVerifier?: Record<string, unknown>;
};

function pretty(value: unknown) {
  return JSON.stringify(value ?? {}, null, 2);
}

export function SolvexProblemIntake({ isAdmin }: { isAdmin: boolean }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Enterprise / B2B");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [desiredOutcomes, setDesiredOutcomes] = useState("");
  const [result, setResult] = useState<EngineResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [engineReady, setEngineReady] = useState<"checking" | "ready" | "blocked">("checking");
  const [engineDetail, setEngineDetail] = useState("Checking the configured Kinetic endpoint…");

  useEffect(() => {
    if (!isAdmin) {
      setEngineReady("blocked");
      setEngineDetail("Terminal administrator access is required.");
      return;
    }
    let cancelled = false;
    fetch("/api/agent/run", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ solvexOperation: "readiness" }),
    }).then(async response => {
      const payload = await response.json() as { result?: { status?: string; reason?: string }; error?: string; detail?: string };
      if (!response.ok) throw new Error(payload.detail || payload.error || `Readiness request failed (HTTP ${response.status})`);
      if (payload.result?.status !== "ready") throw new Error(payload.result?.reason || "Kinetic service did not report ready.");
      if (!cancelled) {
        setEngineReady("ready");
        setEngineDetail("Kinetic readiness endpoint reports ready.");
      }
    }).catch(cause => {
      if (!cancelled) {
        setEngineReady("blocked");
        setEngineDetail(cause instanceof Error ? cause.message : "Kinetic readiness could not be confirmed.");
      }
    });
    return () => { cancelled = true; };
  }, [isAdmin]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAdmin || engineReady !== "ready") return;
    if (!title.trim() || !description.trim()) {
      setError("A problem title and description are required.");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/agent/run", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          solvexOperation: "retrieve_jit",
          input: {
            title: title.trim(),
            category: category.trim(),
            description: description.trim(),
            constraints: constraints.split("\n").map(value => value.trim()).filter(Boolean),
            desiredOutcomes: desiredOutcomes.split("\n").map(value => value.trim()).filter(Boolean),
          },
        }),
      });
      const payload = await response.json() as { result?: EngineResult; error?: string; detail?: string };
      if (!response.ok) throw new Error(payload.detail || payload.error || `SOLVEX request failed (HTTP ${response.status})`);
      if (!payload.result?.artifact?.sha256 || !payload.result.solution) {
        throw new Error("SOLVEX returned an incomplete candidate; no result was accepted.");
      }
      setResult(payload.result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "SOLVEX request failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel solvex-intake-panel" id="solvex-intake" style={{ marginBottom: 22 }}>
      <div className="panel-topline">
        <div className="panel-title"><span className="panel-index">00</span><ShieldCheck size={16} /><span>INFINITE SPACE SOLUTION ENGINE</span></div>
        <span className={isAdmin ? "status-text status-configured" : "status-text status-blocked"}>{isAdmin ? "OPERATOR ACCESS" : "ACCESS BLOCKED"}</span>
      </div>
      <div style={{ padding: "18px 20px 20px" }}>
        <div className="eyebrow">REAL PROBLEM INTAKE · KINETIC ENGINE</div>
        <h2 style={{ margin: "8px 0", fontSize: 22 }}>Submit an enterprise problem</h2>
        <p className="lede" style={{ marginBottom: 14 }}>The connected Kinetic service returns a problem-specific solution candidate and hash-validated JIT artifact. No production execution or release is authorized.</p>
        <div style={{ display: "flex", gap: 9, alignItems: "flex-start", padding: 12, border: "1px solid var(--border, #343a40)", borderRadius: 8, marginBottom: 16 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>Operator sandbox only. The current node-free Kinetic path uses an unspecified tenant when no trusted tenant claim is present, keeps receipts in process memory, and does not establish factual verification or customer evidence. Do not submit confidential customer data here. Enterprise OIDC tenant binding and durable evidence must be connected before customer use.</p>
        </div>
        {!isAdmin ? (
          <p className="status-text status-blocked"><LockKeyhole size={13} /> Sign in with a terminal administrator account to use the operator intake.</p>
        ) : (
          <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
            <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Problem title
              <input value={title} onChange={event => setTitle(event.target.value)} maxLength={300} required placeholder="What business problem needs solving?" style={{ width: "100%", padding: 11, borderRadius: 6, border: "1px solid var(--border, #343a40)", background: "var(--surface, #11151a)", color: "inherit" }} />
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Category
              <input value={category} onChange={event => setCategory(event.target.value)} maxLength={80} style={{ width: "100%", padding: 11, borderRadius: 6, border: "1px solid var(--border, #343a40)", background: "var(--surface, #11151a)", color: "inherit" }} />
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Problem description
              <textarea value={description} onChange={event => setDescription(event.target.value)} maxLength={12000} required rows={5} placeholder="Describe the current state, symptoms, affected systems, and what is not working…" style={{ width: "100%", padding: 11, borderRadius: 6, border: "1px solid var(--border, #343a40)", background: "var(--surface, #11151a)", color: "inherit", resize: "vertical" }} />
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Constraints (one per line)
              <textarea value={constraints} onChange={event => setConstraints(event.target.value)} rows={2} placeholder="Budget, compliance, integration, timing…" style={{ width: "100%", padding: 11, borderRadius: 6, border: "1px solid var(--border, #343a40)", background: "var(--surface, #11151a)", color: "inherit", resize: "vertical" }} />
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Desired outcomes (one per line)
              <textarea value={desiredOutcomes} onChange={event => setDesiredOutcomes(event.target.value)} rows={2} placeholder="What measurable result should the solution achieve?" style={{ width: "100%", padding: 11, borderRadius: 6, border: "1px solid var(--border, #343a40)", background: "var(--surface, #11151a)", color: "inherit", resize: "vertical" }} />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button className="button button-primary" type="submit" disabled={busy || !title.trim() || !description.trim()}>{busy ? "Running Kinetic…" : <>Run SOLVEX candidate <ArrowUpRight size={14} /></>}</button>
            </div>
          </form>
        )}
        {error && <p className="status-text status-blocked" role="alert" style={{ marginTop: 12 }}>{error}</p>}
        {result && (
          <div style={{ marginTop: 20, display: "grid", gap: 12 }}>
            <div style={{ padding: 12, border: "1px solid var(--border, #343a40)", borderRadius: 8 }}>
              <div className="eyebrow">ENGINE RESPONSE</div>
              <strong>{result.status || "CANDIDATE RETURNED"}</strong>
              <p style={{ margin: "6px 0 0", fontSize: 12 }}>Problem: {result.artifact?.problemId || "not supplied"} · Artifact: {result.artifact?.artifactId || "not supplied"}</p>
              <p style={{ margin: "6px 0 0", fontSize: 12, overflowWrap: "anywhere" }}>SHA-256: {result.artifact?.sha256}</p>
            </div>
            <div>
              <div className="panel-title"><FileCode2 size={15} /><span>SOLUTION CANDIDATE</span></div>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 420, overflow: "auto", padding: 12, borderRadius: 8, background: "var(--surface, #11151a)", fontSize: 12 }}>{pretty(result.solution)}</pre>
            </div>
            <div>
              <div className="panel-title"><FileCode2 size={15} /><span>GENERATED JIT ARTIFACT</span></div>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 320, overflow: "auto", padding: 12, borderRadius: 8, background: "var(--surface, #11151a)", fontSize: 11 }}>{result.artifact?.source || "No source returned"}</pre>
            </div>
            <div>
              <div className="panel-title"><ShieldCheck size={15} /><span>VERIFICATION & RELEASE BOUNDARY</span></div>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 280, overflow: "auto", padding: 12, borderRadius: 8, background: "var(--surface, #11151a)", fontSize: 11 }}>{pretty({ verification: result.engine?.verification, authorization: result.engine?.authorization, persistence: result.engine?.persistence, proofTerminal: result.proofTerminal, independentVerifier: result.independentVerifier })}</pre>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
