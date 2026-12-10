import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowUpRight, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";

type TenantSession = {
  user?: { email?: string };
  tenant?: { user_id?: string; tenant_id?: string; role?: string; email?: string };
};

export function SolvexProblemIntake() {
  const [session, setSession] = useState<TenantSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [desiredOutcomes, setDesiredOutcomes] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const problems = trpc.proof.problems.list.useQuery(undefined, {
    enabled: Boolean(session?.tenant?.tenant_id),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const utils = trpc.useUtils();
  const createProblem = trpc.proof.problems.create.useMutation({
    onSuccess: async (created) => {
      await utils.proof.problems.list.invalidate();
      setNotice(`Problem ${created.id} is persisted under the authenticated tenant. No solution job or execution has been started.`);
      setTitle("");
      setIndustry("");
      setDescription("");
      setConstraints("");
      setDesiredOutcomes("");
    },
  });

  useEffect(() => {
    let active = true;
    const loadSession = async () => {
      setSessionLoading(true);
      setSessionError("");
      try {
        const response = await fetch("/api/auth/tenant-session", {
          credentials: "include",
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          if (active) setSession(null);
          return;
        }
        if (!response.ok) throw new Error(`Tenant session check failed (HTTP ${response.status}).`);
        const identity = await response.json() as TenantSession;
        if (!identity.tenant?.tenant_id || !identity.tenant?.user_id) {
          throw new Error("Verified tenant claims were not returned.");
        }
        if (active) setSession(identity);
      } catch (cause) {
        if (active) {
          setSession(null);
          setSessionError(cause instanceof Error ? cause.message : "Tenant session could not be checked.");
        }
      } finally {
        if (active) setSessionLoading(false);
      }
    };
    void loadSession();
    return () => { active = false; };
  }, []);

  const role = session?.tenant?.role?.toUpperCase() ?? "";
  const canSubmit = Boolean(session && ["OWNER", "ADMIN", "CUSTOMER", "VERIFIER"].includes(role));
  const ready = Boolean(session && problems.isSuccess);
  const busy = createProblem.isPending;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || !session) {
      setError("Submission is blocked until authenticated tenant identity and proof-domain persistence are confirmed.");
      return;
    }
    setError("");
    setNotice("");
    const requirementText = [
      `Problem: ${title.trim()}`,
      `Industry: ${industry.trim()}`,
      "",
      description.trim(),
    ].join("\n");
    try {
      await createProblem.mutateAsync({
        requirements: requirementText,
        constraints: constraints.split("\n").map(value => value.trim()).filter(Boolean).slice(0, 40),
        desiredOutcomes: desiredOutcomes.split("\n").map(value => value.trim()).filter(Boolean).slice(0, 40),
        confidentialityClassification: "CONFIDENTIAL",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Problem persistence failed.");
    }
  };

  const problemRows = problems.data ?? [];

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
            {sessionLoading || problems.isLoading ? "CHECKING" : ready ? "TENANT PERSISTENCE READY" : "READINESS BLOCKED"}
          </span>
          <button className="button button-small" type="button" onClick={() => void problems.refetch()} disabled={problems.isFetching || busy} aria-label="Refresh tenant proof records">
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>
      <div style={{ padding: "18px 20px 20px" }}>
        <div className="eyebrow">INFINITE SPACE SOLUTION ENGINE · TENANT-ISOLATED PROOF DOMAIN</div>
        <h2 style={{ margin: "8px 0", fontSize: 22 }}>Submit a real business problem</h2>
        <p className="lede" style={{ marginBottom: 14 }}>
          The problem is written to the terminal's tenant-scoped proof records. Requirements, acceptance, generation,
          execution, verification, and delivery remain separate stages.
        </p>

        {!session && !sessionLoading && (
          <a className="button button-primary" href="/api/login?returnTo=%2F">
            <LockKeyhole size={14} /> Continue with SOLVEX enterprise sign-in
          </a>
        )}
        {(sessionLoading || problems.isLoading) && <p className="status-text">Checking enterprise identity and proof-domain persistence…</p>}

        {session && (
          <div className="terminal-tenant-card">
            <div><span>IDENTITY</span><strong>{session.tenant?.email ?? session.user?.email ?? "Verified"}</strong></div>
            <div><span>ROLE</span><strong>{role || "UNSPECIFIED"}</strong></div>
            <div><span>TENANT</span><strong><code>{session.tenant?.tenant_id}</code></strong></div>
            <div><span>PERSISTENCE</span><strong className={ready ? "tenant-ready" : "tenant-blocked"}>{ready ? "READY" : "BLOCKED"}</strong></div>
          </div>
        )}

        <div className="terminal-readiness-note" role="status">
          <span className={ready ? "terminal-readiness-indicator is-ready" : "terminal-readiness-indicator"} />
          <p>{ready ? "Authenticated tenant-scoped proof records are readable." : problems.error?.message || sessionError || "Tenant identity and database access must be verified before intake."}</p>
        </div>

        <div className="terminal-boundary-note" style={{ margin: "14px 0 16px" }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <p>
            A problem record is not a solution. Authenticated tenant members can self-serve candidate generation
            and bounded pre-purchase testing after agreeing measurable criteria. Production release and delivery remain gated.
          </p>
        </div>

        {session && canSubmit && (
          <form onSubmit={submit} className="terminal-intake-form">
            <label>Problem title
              <input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="What business problem needs solving?" />
            </label>
            <label>Industry or operating context
              <input required maxLength={120} value={industry} onChange={event => setIndustry(event.target.value)} placeholder="Manufacturing, logistics, financial services…" />
            </label>
            <label>Problem description
              <textarea required minLength={20} maxLength={9000} rows={5} value={description} onChange={event => setDescription(event.target.value)} placeholder="Describe the situation, affected systems, constraints, and desired outcome…" />
            </label>
            <label>Constraints <span>(one per line)</span>
              <textarea maxLength={12000} rows={3} value={constraints} onChange={event => setConstraints(event.target.value)} placeholder="Budget, compliance, timing, integrations…" />
            </label>
            <label>Desired outcomes <span>(one per line)</span>
              <textarea maxLength={12000} rows={3} value={desiredOutcomes} onChange={event => setDesiredOutcomes(event.target.value)} placeholder="Measurable business outcomes, service levels, target reductions…" />
            </label>
            <button className="button button-primary" type="submit" disabled={busy || sessionLoading || !ready || !title.trim() || !industry.trim() || description.trim().length < 20}>
              {busy ? "Persisting securely…" : "Capture problem in proof lifecycle"} <ArrowUpRight size={14} />
            </button>
          </form>
        )}

        {session && !canSubmit && !sessionLoading && (
          <p className="status-text status-blocked" role="alert">This tenant role is not authorized to submit problem records.</p>
        )}

        {problemRows.length > 0 && (
          <div className="terminal-problem-history">
            <div className="panel-title">TENANT-SCOPED PROOF PROBLEMS <span>{problemRows.length} SHOWN</span></div>
            {problemRows.map(problem => (
              <div className="terminal-problem-row" key={problem.id}>
                <div>
                  <strong>{problem.requirements.split("\n").find(line => line.startsWith("Problem: "))?.slice(9) || "Customer problem"}</strong>
                  <small>{problem.id}</small>
                  <small>{problem.status} · {new Date(problem.createdAt).toLocaleString()} · acceptance criteria and solution job not implied</small>
                </div>
                <span>{problem.confidentialityClassification}</span>
              </div>
            ))}
          </div>
        )}

        {session && <a className="terminal-signout-link" href="/api/logout">End enterprise session</a>}
        {(error || createProblem.error) && <p className="status-text status-blocked" role="alert" style={{ marginTop: 12 }}>{error || createProblem.error?.message}</p>}
        {notice && <p className="status-text status-configured" role="status" style={{ marginTop: 12 }}>{notice}</p>}
      </div>
    </section>
  );
}
