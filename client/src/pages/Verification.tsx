import { useEffect, useState } from "react";
import { FileCheck2, LockKeyhole, LogOut } from "lucide-react";
import { startLogin } from "@/const";
import { TerminalVerificationView } from "@/components/TerminalVerificationView";
import { signOutNeonAuthSession } from "@/components/useNeonAuthClient";
import { isVerificationJobId, verificationJobFromSearch } from "@/lib/verificationRouting";
import { LegalFooterLinks } from "@/components/LegalFooterLinks";

type TenantSession = {
  user?: { email?: string };
  tenant?: { tenant_id?: string; user_id?: string; role?: string; email?: string };
};

export default function Verification({
  requestedJobId,
}: {
  requestedJobId?: string | null;
}) {
  const query = verificationJobFromSearch(typeof window === "undefined" ? "" : window.location.search);
  const jobId = requestedJobId ?? query.jobId;
  const invalidJob = requestedJobId
    ? !isVerificationJobId(requestedJobId)
    : query.invalid;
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
          <a className="uarefake-header-button hidden sm:inline-flex" href="/">Workspace</a>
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
        </div>
      </header>

      <main className="uarefake-main">
        <section className="uarefake-hero">
          <div className="uarefake-eyebrow"><span /> TERMINAL VERIFICATION</div>
          <h1>Inspect the generated software.<br /><em>Confirm the proof yourself.</em></h1>
          <p>
            Review tenant-scoped verification records, checksums, evidence, and the backend-computed price
            before any marketplace publication. Guest execution stays off.
          </p>
        </section>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          {sessionError && <p className="verification-notice status-blocked" role="alert">{sessionError}</p>}
          {!sessionLoading && !authenticated && (
            <p className="verification-notice status-waiting" role="status">Sign in to open tenant verification records. Guest preview cannot verify generated software.</p>
          )}
        </div>
        <TerminalVerificationView
          authenticated={authenticated}
          requestedJobId={jobId}
          invalidJob={invalidJob}
        />
        <footer className="uarefake-footer">
          <span><FileCheck2 size={13} /> SOLVEX · INFINITE SPACE SOLUTION ENGINE</span>
          <LegalFooterLinks />
          <span>HUMAN ROOT OF TRUST · FAIL-CLOSED BY DEFAULT</span>
        </footer>
      </main>
    </div>
  );
}
