import { useState } from "react";
import { ArrowUpRight, CheckCircle2, CircleDot, FileCheck2, LockKeyhole, LogOut, ShieldCheck, Workflow } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { SolvexProblemIntake } from "@/components/SolvexProblemIntake";

function StatusTile({ label, value, detail, tone = "neutral" }: {
  label: string;
  value: string;
  detail: string;
  tone?: "neutral" | "ready" | "gated";
}) {
  return (
    <section className={`terminal-status terminal-status-${tone}`}>
      <span className="terminal-status-label">{label}</span>
      <strong>{value}</strong>
      <p>{detail}</p>
    </section>
  );
}

const stages = [
  { number: "01", title: "Problem intake", detail: "Capture the real business problem and its constraints.", state: "active" },
  { number: "02", title: "Human review", detail: "An authorized person reviews the submitted problem.", state: "gated" },
  { number: "03", title: "Solution generation", detail: "The engine works only after the required authorization.", state: "gated" },
  { number: "04", title: "Independent verification", detail: "Check the solution and its supporting evidence independently.", state: "gated" },
  { number: "05", title: "Evidence + JIT software", detail: "Return proof and company-tailored software when the required checks pass.", state: "gated" },
] as const;

export default function Home() {
  const auth = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const identity = auth.user?.name || auth.user?.email || "Authenticated user";

  const logout = async () => {
    setLoggingOut(true);
    try {
      await auth.logout();
      toast.success("Signed out");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sign-out failed");
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="uarefake-shell">
      <header className="uarefake-header">
        <a className="uarefake-brand" href="/" aria-label="UAREFAKE SOLVEX Terminal home">
          <span className="uarefake-brand-mark">U/</span>
          <span>
            <strong>UAREFAKE</strong>
            <small>SOLVEX TERMINAL</small>
          </span>
        </a>
        <div className="uarefake-header-right">
          <span className={`uarefake-session ${auth.isAuthenticated ? "is-verified" : "is-observer"}`}>
            <span className="uarefake-session-dot" />
            {auth.isAuthenticated ? "SESSION VERIFIED" : "OBSERVER"}
          </span>
          {auth.isAuthenticated ? (
            <>
              <span className="uarefake-user" title={identity}>{identity}</span>
              <button className="uarefake-header-button" onClick={logout} disabled={loggingOut}>
                <LogOut size={14} /> {loggingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <button className="uarefake-header-button uarefake-header-primary" onClick={() => startLogin()}>
              <LockKeyhole size={14} /> Sign in
            </button>
          )}
        </div>
      </header>

      <main className="uarefake-main">
        <section className="uarefake-hero">
          <div className="uarefake-eyebrow"><span /> INFINITE SPACE SOLUTION ENGINE</div>
          <h1>Real problems.<br /><em>Factual solutions. Verifiable proof.</em></h1>
          <p>
            Submit an enterprise problem, preserve its constraints, and move it through
            a controlled solution process. The terminal keeps identity, authorization,
            execution, verification, and release distinct.
          </p>
          <div className="uarefake-hero-rule">
            <span>CAPABILITY ≠ AUTHORITY ≠ AUTHORIZATION ≠ EXECUTION</span>
            <span className="uarefake-hero-index">SOLVEX / 001</span>
          </div>
        </section>

        <section className="terminal-status-grid" aria-label="Terminal operating boundaries">
          <StatusTile
            label="IDENTITY"
            value={auth.isAuthenticated ? "AUTHENTICATED" : "SIGN-IN REQUIRED"}
            detail={auth.isAuthenticated ? "Session is available to the terminal." : "Sign in to access tenant-scoped intake."}
            tone={auth.isAuthenticated ? "ready" : "neutral"}
          />
          <StatusTile
            label="INTAKE"
            value="TENANT-SCOPED"
            detail="Problem records are associated with the verified tenant."
            tone="ready"
          />
          <StatusTile
            label="EXECUTION"
            value="HUMAN-GATED"
            detail="Submission does not authorize generation or execution."
            tone="gated"
          />
          <StatusTile
            label="RELEASE"
            value="PROVE BEFORE POWER"
            detail="Verification and evidence remain separate release controls."
            tone="gated"
          />
        </section>

        <SolvexProblemIntake />

        <section className="terminal-lifecycle panel">
          <div className="panel-topline">
            <div className="panel-title">
              <span className="panel-index">02</span>
              <Workflow size={16} />
              <span>SOLUTION LIFECYCLE</span>
            </div>
            <span className="terminal-lifecycle-caption">CONTROLLED STAGES</span>
          </div>
          <div className="terminal-stage-list">
            {stages.map((stage, index) => (
              <div className={`terminal-stage terminal-stage-${stage.state}`} key={stage.number}>
                <span className="terminal-stage-number">{stage.number}</span>
                <div className="terminal-stage-copy">
                  <strong>{stage.title}</strong>
                  <p>{stage.detail}</p>
                </div>
                <span className="terminal-stage-state">
                  {stage.state === "active" ? <><CheckCircle2 size={13} /> INTAKE</> : <><CircleDot size={13} /> GATED</>}
                </span>
                {index < stages.length - 1 && <span className="terminal-stage-connector" />}
              </div>
            ))}
          </div>
          <div className="terminal-boundary-note">
            <ShieldCheck size={16} />
            <p>
              A persisted problem is not a solution. No stage is marked complete without
              its corresponding system response and evidence.
            </p>
          </div>
        </section>

        <footer className="uarefake-footer">
          <span><FileCheck2 size={13} /> SOLVEX · INFINITE SPACE SOLUTION ENGINE</span>
          <span>HUMAN ROOT OF TRUST · FAIL-CLOSED BY DEFAULT</span>
        </footer>
      </main>
    </div>
  );
}
