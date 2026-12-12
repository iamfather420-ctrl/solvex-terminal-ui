import { useEffect, useState } from "react";
import { CheckCircle2, CircleDot, FileCheck2, LockKeyhole, LogOut, ShieldCheck, UserRound, Workflow } from "lucide-react";
import { startLogin } from "@/const";
import { SolvexProblemIntake } from "@/components/SolvexProblemIntake";
import { ProofStatusPanel } from "@/components/ProofStatusPanel";
import { ProofWorkflowControls } from "@/components/ProofWorkflowControls";
import { AdminInquiryInbox } from "@/components/AdminInquiryInbox";
import { OperationalExecutionWorkspace } from "@/components/OperationalExecutionWorkspace";
import { signOutNeonAuthSession } from "@/components/useNeonAuthClient";

type TenantSession = {
  user?: { email?: string };
  tenant?: { tenant_id?: string; user_id?: string; role?: string; email?: string };
};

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
  { number: "02", title: "Acceptance criteria", detail: "Tenant members define and agree measurable criteria before creating a candidate.", state: "active" },
  { number: "03", title: "Candidate generation", detail: "Create a tenant-scoped JIT candidate after criteria agreement.", state: "active" },
  { number: "04", title: "Independent verification", detail: "Check the solution and its supporting evidence independently.", state: "gated" },
  { number: "05", title: "Evidence + JIT candidate", detail: "Run bounded pre-purchase tests; factual verification and delivery remain separate gates.", state: "active" },
] as const;

export default function Home() {
  const [session, setSession] = useState<TenantSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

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
        if (!response.ok) {
          throw new Error(response.status === 404
            ? "The tenant session route is not reachable from this host."
            : `Tenant session check failed (HTTP ${response.status}).`);
        }
        const identity = await response.json() as TenantSession;
        if (!identity.tenant?.tenant_id || !identity.tenant?.user_id) {
          throw new Error("Verified tenant claims were not returned.");
        }
        if (active) setSession(identity);
      } catch (error) {
        if (active) {
          setSession(null);
          setSessionError(error instanceof Error ? error.message : "Tenant session could not be checked.");
        }
      } finally {
        if (active) setSessionLoading(false);
      }
    };
    void loadSession();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let frame = 0;
    const updateParallax = () => {
      frame = 0;
      document.documentElement.style.setProperty(
        "--solvex-scroll-y",
        `${Math.min(window.scrollY * 0.12, 180)}px`,
      );
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateParallax);
    };
    updateParallax();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      document.documentElement.style.removeProperty("--solvex-scroll-y");
    };
  }, []);

  const authenticated = Boolean(session?.tenant?.tenant_id && session?.tenant?.user_id);
  const identity = session?.tenant?.email || session?.user?.email || "Verified tenant user";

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
          <span className={`uarefake-session ${authenticated ? "is-verified" : "is-observer"}`}>
            <span className="uarefake-session-dot" />
            {sessionLoading ? "CHECKING SESSION" : authenticated ? "TENANT VERIFIED" : "OBSERVER"}
          </span>
          {authenticated ? (
            <>
              <span className="uarefake-user" title={identity}>{identity}</span>
              <button className="uarefake-header-button" type="button" onClick={async () => {
                try { await signOutNeonAuthSession(); }
                catch (error) { console.error("[SOLVEX sign-out] Neon Auth session could not be ended", error); }
                window.location.assign("/api/logout");
              }}><LogOut size={14} /> Sign out</button>
            </>
          ) : (
            <button className="uarefake-header-button uarefake-header-primary" onClick={() => startLogin()}>
              <LockKeyhole size={14} /> Sign in
            </button>
          )}
          {import.meta.env.VITE_SOLVEX_GUEST_EXPERIMENT === "true" && (
            <button
              className="uarefake-header-button uarefake-header-primary uarefake-header-guest"
              type="button"
              onClick={() => window.location.assign("/guest-preview")}
            >
              <UserRound size={14} /> Enter as guest
            </button>
          )}
        </div>
      </header>

      <main className="uarefake-main">
        <section className="solvex-banner" aria-label="SOLVEX Infinite Space Solution Engine">
          <img
            src="/solvex-banner.png"
            alt="SOLVEX Infinite Space Solution Engine — The ultimate solution without limits"
          />
        </section>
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
            value={sessionLoading ? "CHECKING" : authenticated ? "TENANT VERIFIED" : "SIGN-IN REQUIRED"}
            detail={authenticated ? "Tenant identity and membership claims were returned by the enterprise service." : "Sign in to access tenant-scoped intake."}
            tone={authenticated ? "ready" : "neutral"}
          />
          <StatusTile
            label="INTAKE"
            value="TENANT-SCOPED"
            detail="Problem records are associated with the verified tenant."
            tone="ready"
          />
          <StatusTile
            label="EXECUTION"
            value="CANDIDATE SELF-SERVICE"
            detail="Candidate generation and bounded pre-purchase testing are tenant self-service; production remains gated."
            tone="gated"
          />
          <StatusTile
            label="RELEASE"
            value="PROVE BEFORE POWER"
            detail="Verification and evidence remain separate release controls."
            tone="gated"
          />
        </section>

        {sessionError && <p className="status-text status-blocked" role="alert">{sessionError}</p>}
        {session?.tenant?.role === "OWNER" && <AdminInquiryInbox />}
        <SolvexProblemIntake />
        <OperationalExecutionWorkspace authenticated={authenticated} />
        <ProofWorkflowControls authenticated={authenticated} />
        <ProofStatusPanel />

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
