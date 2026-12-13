import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import {
  PROBLEM_REVIEW_DECISIONS,
  SOLUTION_REVIEW_DECISIONS,
  assertReviewDecision,
  isSolvexReviewer,
  readSolvexCapabilities,
  type ProblemReviewDecision,
  type SolutionReviewDecision,
  type SolvexCapability,
} from "@shared/solvexCoreBoundary";

type Problem = { id: string; title: string; status: string; solution_job_id?: string | null };

async function readBody(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text();
  const parsed: unknown = raw ? JSON.parse(raw) : {};
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Enterprise API returned a non-object response (HTTP ${response.status}).`);
  }
  const body = parsed as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(String(body.message || body.reason || body.state || `Enterprise request failed (HTTP ${response.status}).`));
  }
  return body;
}

export function SolvexReviewGate({ authenticated, role }: { authenticated: boolean; role?: string }) {
  const [capabilities, setCapabilities] = useState<SolvexCapability[]>(() => readSolvexCapabilities(null));
  const [problems, setProblems] = useState<Problem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const reviewer = authenticated && isSolvexReviewer(role);
  const selected = problems.find(problem => problem.id === selectedId) ?? null;

  const load = useCallback(async () => {
    if (!authenticated) {
      setCapabilities(readSolvexCapabilities(null));
      setProblems([]);
      return;
    }
    const session = await fetch("/api/enterprise/session", { credentials: "include", cache: "no-store" });
    if (session.ok) setCapabilities(readSolvexCapabilities(await session.json()));
    else setCapabilities(readSolvexCapabilities(null));
    if (!isSolvexReviewer(role)) return;
    const list = await fetch("/api/enterprise/problems?limit=50", { credentials: "include", cache: "no-store" });
    if (!list.ok) return;
    const body = await list.json() as { problems?: Problem[] };
    const next = Array.isArray(body.problems) ? body.problems : [];
    setProblems(next);
    setSelectedId(current => current && next.some(problem => problem.id === current) ? current : next[0]?.id ?? "");
  }, [authenticated, role]);

  useEffect(() => { void load().catch(() => setError("SOLVEX core boundary could not be read.")); }, [load]);

  const postReview = async (path: string, decision?: string) => {
    setBusy(true);
    setError("");
    setReceipt("");
    try {
      const response = await fetch(path, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(decision ? { decision, notes: notes.trim() } : {}),
      });
      const body = await readBody(response);
      const state = typeof body.state === "string" ? body.state : "ENGINE_RESPONSE_RECORDED";
      setReceipt(`${state}. Marketplace publication, delivery, and production release are not granted by this response.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The engine did not confirm this review.");
    } finally {
      setBusy(false);
    }
  };

  const reviewProblem = (decision: ProblemReviewDecision) => {
    if (!selected) return;
    void postReview(`/api/enterprise/problems/${encodeURIComponent(selected.id)}/review`, assertReviewDecision(decision, PROBLEM_REVIEW_DECISIONS));
  };
  const reviewSolution = (decision: SolutionReviewDecision) => {
    if (!selected?.solution_job_id) return;
    void postReview(`/api/enterprise/solution-jobs/${encodeURIComponent(selected.solution_job_id)}/review`, assertReviewDecision(decision, SOLUTION_REVIEW_DECISIONS));
  };

  return (
    <section className="panel" aria-label="SOLVEX core boundary" style={{ marginTop: 16 }}>
      <div className="panel-topline">
        <div className="panel-title"><ShieldCheck size={16} /><span>SOLVEX CORE BOUNDARY</span></div>
        <span className="status-text status-blocked">ENGINE AUTHORITY SEPARATE</span>
      </div>
      <div style={{ padding: 16, display: "grid", gap: 12 }}>
        <p className="lede">These states come from the existing Kinetic enterprise service. A reported capability is not purchase, publication, or production authority.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 }}>
          {capabilities.map(item => (
            <div className="terminal-status" key={item.key}>
              <span className="terminal-status-label">{item.key.replace(/_/g, " ").toUpperCase()}</span>
              <strong style={{ overflowWrap: "anywhere" }}>{item.reported}</strong>
            </div>
          ))}
        </div>
        {!reviewer && <p className="status-text">Human problem review, final solution review, and independent integrity assessment stay with OWNER or ADMIN. This session cannot start them.</p>}
        {reviewer && (
          <>
            <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)" }}>
              Tenant problem
              <select value={selected?.id ?? ""} onChange={event => setSelectedId(event.target.value)} style={{ background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9 }}>
                {problems.map(problem => <option key={problem.id} value={problem.id}>{problem.title} · {problem.status}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)" }}>
              Review notes
              <textarea maxLength={2000} rows={3} value={notes} onChange={event => setNotes(event.target.value)} />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {PROBLEM_REVIEW_DECISIONS.map(decision => (
                <button key={decision} className="button button-small" type="button" disabled={!selected || busy} onClick={() => reviewProblem(decision)}>{decision}</button>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {SOLUTION_REVIEW_DECISIONS.map(decision => (
                <button key={decision} className="button button-small" type="button" disabled={!selected?.solution_job_id || busy} onClick={() => reviewSolution(decision)}>{decision}</button>
              ))}
              <button className="button button-small" type="button" disabled={!selected?.solution_job_id || busy} onClick={() => selected?.solution_job_id && void postReview(`/api/enterprise/solution-jobs/${encodeURIComponent(selected.solution_job_id)}/independent-assessment`)}>
                REQUEST INDEPENDENT ASSESSMENT
              </button>
            </div>
            <p className="status-text">Independent assessment is integrity-only. The engine keeps factual verification unverified and release blocked unless a later, separate gate says otherwise.</p>
          </>
        )}
        {error && <p className="status-text status-blocked" role="alert">{error}</p>}
        {receipt && <p className="status-text" role="status">{receipt}</p>}
      </div>
    </section>
  );
}
