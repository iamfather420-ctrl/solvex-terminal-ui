import { lazy, Suspense, useEffect, useState } from "react";
import { FileCheck2, LockKeyhole, LogOut, UserRound } from "lucide-react";
import { startLogin } from "@/const";
import { LegalFooterLinks } from "@/components/LegalFooterLinks";
import { signOutNeonAuthSession } from "@/components/useNeonAuthClient";

const UnifiedTerminalWorkspace = lazy(() => import("@/components/UnifiedTerminalWorkspace").then(module => ({ default: module.UnifiedTerminalWorkspace })));

type TenantSession = {
  user?: { email?: string };
  tenant?: { tenant_id?: string; user_id?: string; role?: string; email?: string };
};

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
          <a
            className="uarefake-header-button hidden sm:inline-flex"
            href="https://uarefake.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            Public Storefront
          </a>
          {authenticated && (
            <a className="uarefake-header-button hidden sm:inline-flex" href="/verification">
              Verification
            </a>
          )}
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
          {(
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
          <picture>
            <source srcSet="/solvex-banner-800.webp 800w, /solvex-banner.webp 1600w" sizes="(max-width: 800px) 100vw, 1320px" type="image/webp" />
            <img
              src="/solvex-banner.jpg"
              alt="SOLVEX Infinite Space Solution Engine — The ultimate solution without limits"
              width={1600}
              height={800}
              fetchPriority="high"
              decoding="async"
            />
          </picture>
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

                {sessionError && <p className="status-text status-blocked" role="alert">{sessionError}</p>}
        <Suspense fallback={<p className="status-text status-waiting">Loading the SOLVEX workspace…</p>}>
          <UnifiedTerminalWorkspace authenticated={authenticated} role={session?.tenant?.role} />
        </Suspense>

                        <footer className="uarefake-footer">
          <span><FileCheck2 size={13} /> SOLVEX · INFINITE SPACE SOLUTION ENGINE</span>
          <LegalFooterLinks />
          <span>HUMAN ROOT OF TRUST · FAIL-CLOSED BY DEFAULT</span>
        </footer>
      </main>
    </div>
  );
}
