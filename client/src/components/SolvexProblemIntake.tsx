import { useEffect, useState } from "react";
import { AlertTriangle, LockKeyhole, ShieldCheck } from "lucide-react";

type TenantSession = { user?: { email?: string }; tenant?: { user_id?: string; tenant_id?: string; role?: string; email?: string } };
type Problem = { id: string; title: string; status: string; created_at: string };

export function SolvexProblemIntake() {
  const [session, setSession] = useState<TenantSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/auth/tenant-session", { credentials: "include", cache: "no-store" });
      if (!response.ok) { setSession(null); setProblems([]); return; }
      const identity = await response.json() as TenantSession;
      if (!identity.tenant?.tenant_id || !identity.tenant?.user_id) throw new Error("Verified tenant claims were not returned.");
      setSession(identity);
      const [ready, list] = await Promise.all([
        fetch("/api/enterprise/readyz", { credentials: "include", cache: "no-store" }),
        fetch("/api/enterprise/problems?limit=20", { credentials: "include", cache: "no-store" }),
      ]);
      if (!ready.ok) throw new Error("Enterprise database readiness is not confirmed.");
      const readyBody = await ready.json() as { status?: string };
      if (readyBody.status !== "ready") throw new Error("Enterprise persistence is not ready; intake remains blocked.");
      if (!list.ok) throw new Error("Tenant-scoped problem history could not be read.");
      const listBody = await list.json() as { problems?: Problem[] };
      setProblems(Array.isArray(listBody.problems) ? listBody.problems : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enterprise session check failed.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/enterprise/problems", {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(), industry: industry.trim(), description: description.trim(),
          constraints: constraints.split("\n").map(value => value.trim()).filter(Boolean),
        }),
      });
      const payload = await response.json() as { state?: string; problem?: Problem; message?: string };
      if (!response.ok || payload.state !== "PERSISTED_PENDING_REVIEW") throw new Error(payload.message || payload.state || "Problem submission was not confirmed.");
      setNotice(`Persisted under verified tenant. Problem ID: ${payload.problem?.id ?? "confirmed"} — awaiting authorized human review. No solution job has been started.`);
      setTitle(""); setIndustry(""); setDescription(""); setConstraints("");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Submission failed."); }
    finally { setBusy(false); }
  };

  const role = session?.tenant?.role?.toUpperCase() ?? "";
  const canSubmit = Boolean(session && ["OWNER", "ADMIN", "CUSTOMER", "VERIFIER"].includes(role));

  return <section className="panel solvex-intake-panel" id="solvex-intake" style={{ marginBottom: 22 }}>
    <div className="panel-topline">
      <div className="panel-title"><span className="panel-index">00</span><ShieldCheck size={16} /><span>INFINITE SPACE SOLUTION ENGINE</span></div>
      <span className={session ? "status-text status-configured" : "status-text status-blocked"}>{session ? "VERIFIED TENANT SESSION" : "SIGN-IN REQUIRED"}</span>
    </div>
    <div style={{ padding: "18px 20px 20px" }}>
      <div className="eyebrow">ENTERPRISE OIDC · TENANT-SCOPED INTAKE</div>
      <h2 style={{ margin: "8px 0", fontSize: 22 }}>Submit a real business problem</h2>
      <p className="lede" style={{ marginBottom: 14 }}>Your identity and active tenant membership are verified by the existing SOLVEX enterprise OIDC service. Problems are persisted before human review; intake does not itself authorize generation, execution, or release.</p>
      {!session && !loading && <a className="button button-primary" href="/api/login?returnTo=%2F"><LockKeyhole size={14} /> Continue with SOLVEX enterprise sign-in</a>}
      {loading && <p className="status-text">Checking enterprise identity and tenant access…</p>}
      {session && <div style={{ padding: 12, border: "1px solid var(--border, #343a40)", borderRadius: 8, marginBottom: 14, fontSize: 12 }}>
        <div>Identity: {session.tenant?.email ?? session.user?.email ?? "verified"}</div>
        <div>Role: {role}</div><div>Tenant: <code>{session.tenant?.tenant_id}</code></div>
      </div>}
      <div style={{ display: "flex", gap: 9, alignItems: "flex-start", padding: 12, border: "1px solid var(--border, #343a40)", borderRadius: 8, marginBottom: 16 }}>
        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>A submitted problem is not yet a solution. An authorized OWNER or ADMIN must review it; solution-job creation, independent verification, factual evidence, and release remain separate controls.</p>
      </div>
      {session && canSubmit && <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Problem title
          <input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="What business problem needs solving?" />
        </label>
        <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Industry
          <input required maxLength={120} value={industry} onChange={event => setIndustry(event.target.value)} placeholder="Manufacturing, logistics, financial services…" />
        </label>
        <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Problem description
          <textarea required minLength={20} maxLength={20000} rows={5} value={description} onChange={event => setDescription(event.target.value)} placeholder="Describe the situation, affected systems, constraints and desired outcome…" />
        </label>
        <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Constraints (one per line)
          <textarea maxLength={12000} rows={3} value={constraints} onChange={event => setConstraints(event.target.value)} placeholder="Budget, compliance, timing, integrations…" />
        </label>
        <button className="button button-primary" type="submit" disabled={busy || !title.trim() || !industry.trim() || description.trim().length < 20}>{busy ? "Persisting securely…" : "Submit problem for human review"}</button>
      </form>}
      {session && <div style={{ marginTop: 16 }}>
        <div className="panel-title">TENANT-SCOPED PROBLEM RECORDS</div>
        {problems.length ? problems.map(problem => <div key={problem.id} style={{ padding: 10, borderBottom: "1px solid var(--border, #343a40)", fontSize: 12 }}><strong>{problem.title}</strong><div>{problem.status} · {problem.id}</div></div>) : <p className="status-text">No persisted problems returned for this tenant.</p>}
      </div>}
      {error && <p className="status-text status-blocked" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      {notice && <p className="status-text status-configured" role="status" style={{ marginTop: 12 }}>{notice}</p>}
      {session && <a href="/api/logout" style={{ display: "inline-block", marginTop: 12 }}>Sign out of enterprise session</a>}
    </div>
  </section>;
}
