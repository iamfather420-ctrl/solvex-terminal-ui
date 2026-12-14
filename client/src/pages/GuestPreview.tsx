import { useMemo, useState } from "react";
import { createAuthClient } from "@neon/auth";
import { ArrowLeft, Fingerprint, ShieldCheck, Play, Clock, FileCheck2 } from "lucide-react";

type GuestVisitor = { id: string; tenant_id: string; expires_at: string };
type GuestSession = { sessionId: string; productId: string; expiresAt: string; maxRuns: number };
type PreviewReceipt = {
  status: string;
  passed: boolean;
  runtime?: string;
  durationMs?: number;
  artifactSha256?: string;
  result?: unknown;
  error?: string | null;
  independentVerification?: string;
  purchaseAuthorized?: boolean;
  releaseAuthorized?: boolean;
  sourceDownloadAllowed?: boolean;
};

const env = import.meta.env as unknown as Record<string, string | undefined>;
const authUrl = env.VITE_SOLVEX_GUEST_AUTH_URL ?? "";
const dataApiUrl = (env.VITE_SOLVEX_GUEST_DATA_API_URL ?? "").replace(/\/$/, "");
const experimentEnabled = Boolean(authUrl && dataApiUrl);

export default function GuestPreview() {
  const auth = useMemo(() => {
    if (!experimentEnabled) return null;
    return createAuthClient(authUrl, { allowAnonymous: true }) as unknown as {
      getJWTToken?: () => Promise<string | null>;
    };
  }, []);
  const productId = useMemo(() => new URLSearchParams(window.location.search).get("productId") ?? "", []);
  const [visitor, setVisitor] = useState<GuestVisitor | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [session, setSession] = useState<GuestSession | null>(null);
  const [testInput, setTestInput] = useState("{\n  \"input\": {}\n}");
  const [receipt, setReceipt] = useState<PreviewReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [runBusy, setRunBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const startGuestIdentity = async () => {
    if (!auth || !experimentEnabled) return;
    setBusy(true);
    setError("");
    setStatus("");
    setVisitor(null);
    setGuestToken(null);
    setSession(null);
    setReceipt(null);
    try {
      const token = await auth.getJWTToken?.();
      if (!token) throw new Error("Neon did not return an anonymous guest token.");
      const registerResponse = await fetch(`${dataApiUrl}/rpc/register_guest_visitor`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "Content-Profile": "solvex_guest_api" },
        body: "{}",
        cache: "no-store",
      });
      const registerBody = await registerResponse.json().catch(() => null);
      if (!registerResponse.ok) throw new Error(registerBody?.message || registerBody?.details || `Guest registration failed (HTTP ${registerResponse.status}).`);
      const registered = Array.isArray(registerBody) ? registerBody[0] : registerBody;
      if (!registered?.id || !registered?.tenant_id || !registered?.expires_at) throw new Error("Neon did not return a complete guest visitor receipt.");

      const verifyResponse = await fetch(
        `${dataApiUrl}/guest_visitors?select=id,tenant_id,expires_at&limit=1`,
        { headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Accept-Profile": "solvex_guest_api" }, cache: "no-store" },
      );
      const verifyBody = await verifyResponse.json().catch(() => null);
      if (!verifyResponse.ok) throw new Error(verifyBody?.message || `Guest isolation read-back failed (HTTP ${verifyResponse.status}).`);
      const ownRows = Array.isArray(verifyBody) ? verifyBody : [];
      if (!ownRows.some((row: GuestVisitor) => row.id === registered.id && row.tenant_id === registered.tenant_id)) {
        throw new Error("RLS read-back did not return the visitor created for this guest identity.");
      }
      setVisitor(registered as GuestVisitor);
      setGuestToken(token);
      setStatus("Guest identity created and read back through Neon Data API. Tenant RLS is active.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Guest identity setup failed.");
    } finally {
      setBusy(false);
    }
  };

  const createTestSession = async () => {
    if (!guestToken || !productId) return;
    setSessionBusy(true);
    setError("");
    setStatus("");
    setReceipt(null);
    try {
      const response = await fetch("/api/guest-preview/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${guestToken}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ productId }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.state || `Guest test session could not be created (HTTP ${response.status}).`);
      setSession(payload as GuestSession);
      setStatus("An isolated guest test session was created for this approved product.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Guest test session failed.");
    } finally {
      setSessionBusy(false);
    }
  };

  const runGuestTest = async () => {
    if (!guestToken || !session) return;
    setRunBusy(true);
    setError("");
    setStatus("");
    setReceipt(null);
    try {
      const parsed = JSON.parse(testInput);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Test input must be a JSON object.");
      const response = await fetch(`/api/guest-preview/sessions/${session.sessionId}/runs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${guestToken}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ testInput: parsed }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.state || `Guest test did not complete (HTTP ${response.status}).`);
      setReceipt(payload?.receipt as PreviewReceipt);
      setStatus("Guest preview completed. This receipt is not independent verification or release approval.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Guest preview failed.");
    } finally {
      setRunBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-10 text-slate-100">
      <section className="mx-auto w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
        <a href="/" className="inline-flex items-center gap-2 text-sm text-cyan-300 hover:text-cyan-200">
          <ArrowLeft size={15} /> Back to terminal
        </a>
        <div className="mt-8 flex items-center gap-3 text-cyan-300">
          <Fingerprint size={22} />
          <p className="text-xs font-semibold uppercase tracking-[0.22em]">SOLVEX · Guest testing</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold">Enter as a guest</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          Anyone can enter as a guest — no account, email address, invitation, or company membership is required.
          Create a temporary isolated identity. Product testing is available when an approved solution is listed; guest access never grants purchase, release, or source access.
        </p>

        {!experimentEnabled ? (
          <div className="mt-7 rounded-xl border border-amber-800 bg-amber-950/30 p-4 text-sm text-amber-200" role="status">
            Guest identity service is not configured on this deployment. Public guest entry requires the anonymous identity and Data API endpoints.
          </div>
        ) : (
          <>
            {!productId && (
              <div className="mt-6 rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-slate-300" role="status">
                No marketplace product was selected. Open this terminal from an approved solution listing to begin a product-specific test.
              </div>
            )}
            <button
              type="button"
              onClick={() => void startGuestIdentity()}
              disabled={busy}
              className="mt-7 w-full rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:cursor-wait disabled:opacity-50"
            >
              {busy ? "Creating isolated guest identity…" : visitor ? "Refresh guest identity" : "Continue as guest"}
            </button>

            {visitor && (
              <div className="mt-5 space-y-3 rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm">
                <div className="flex items-center gap-2 text-emerald-300"><ShieldCheck size={16} /> RLS read-back passed</div>
                <div><span className="text-slate-500">Guest tenant</span><p className="mt-1 break-all font-mono text-xs">{visitor.tenant_id}</p></div>
                <div><span className="text-slate-500">Visitor receipt</span><p className="mt-1 break-all font-mono text-xs">{visitor.id}</p></div>
                <div><span className="text-slate-500">Identity expiry</span><p className="mt-1 font-mono text-xs">{new Date(visitor.expires_at).toLocaleString()}</p></div>
              </div>
            )}

            {visitor && productId && !session && (
              <button
                type="button"
                onClick={() => void createTestSession()}
                disabled={sessionBusy}
                className="mt-5 w-full rounded-lg border border-cyan-700 bg-cyan-950/50 px-4 py-3 font-semibold text-cyan-100 hover:bg-cyan-900/60 disabled:cursor-wait disabled:opacity-50"
              >
                {sessionBusy ? "Creating isolated test session…" : "Create isolated test session"}
              </button>
            )}

            {session && (
              <div className="mt-5 space-y-4 rounded-xl border border-slate-700 bg-slate-950 p-4">
                <div className="flex items-center gap-2 text-cyan-300"><Clock size={16} /> Guest test session</div>
                <p className="break-all font-mono text-xs text-slate-400">Session {session.sessionId}</p>
                <p className="text-xs text-slate-500">Expires {new Date(session.expiresAt).toLocaleString()} · Maximum runs {session.maxRuns}</p>
                <label className="block text-sm font-medium text-slate-200" htmlFor="guest-test-input">Test input (JSON object)</label>
                <textarea
                  id="guest-test-input"
                  value={testInput}
                  onChange={event => setTestInput(event.target.value)}
                  rows={6}
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  onClick={() => void runGuestTest()}
                  disabled={runBusy}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:cursor-wait disabled:opacity-50"
                >
                  <Play size={16} /> {runBusy ? "Running isolated preview…" : "Run guest preview"}
                </button>
              </div>
            )}

            {receipt && (
              <div className="mt-5 space-y-3 rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm">
                <div className="flex items-center gap-2 text-cyan-300"><FileCheck2 size={16} /> Preview receipt · {receipt.status}</div>
                <p className="text-xs text-slate-400">Passed: {String(receipt.passed)} · Runtime: {receipt.runtime ?? "QuickJS WASM"} · Duration: {receipt.durationMs ?? "—"} ms</p>
                {receipt.artifactSha256 && <p className="break-all font-mono text-xs text-slate-500">Artifact SHA-256: {receipt.artifactSha256}</p>}
                {receipt.result !== undefined && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 text-xs text-slate-200">{JSON.stringify(receipt.result, null, 2)}</pre>}
                {receipt.error && <p className="rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-xs text-rose-200">{receipt.error}</p>}
                <p className="text-xs text-amber-300">Independent verification: {receipt.independentVerification ?? "NOT_PERFORMED"} · Purchase: {String(receipt.purchaseAuthorized === true)} · Release: {String(receipt.releaseAuthorized === true)} · Source download: {String(receipt.sourceDownloadAllowed === true)}</p>
              </div>
            )}
          </>
        )}

        {error && <p className="mt-4 rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-sm text-rose-200" role="alert">{error}</p>}
        {status && <p className="mt-4 rounded-lg border border-emerald-800 bg-emerald-950/30 p-3 text-sm text-emerald-200" role="status">{status}</p>}

        <div className="mt-7 border-t border-slate-800 pt-5 text-xs leading-5 text-slate-500">
          <p>PROVE BEFORE POWER · Each anonymous identity is isolated by its own tenant claim.</p>
          <p className="mt-2">Guest preview output is not independent verification. Purchase, release, and source delivery remain disabled.</p>
        </div>
      </section>
    </main>
  );
}
