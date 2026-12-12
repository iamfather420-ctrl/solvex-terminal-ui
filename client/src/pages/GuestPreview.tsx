import { useMemo, useState } from "react";
import { createAuthClient } from "@neon/auth";
import { ArrowLeft, Fingerprint, ShieldCheck } from "lucide-react";

type GuestVisitor = {
  id: string;
  tenant_id: string;
  expires_at: string;
};

const env = import.meta.env as unknown as Record<string, string | undefined>;
const authUrl = env.VITE_SOLVEX_GUEST_AUTH_URL ?? "";
const dataApiUrl = (env.VITE_SOLVEX_GUEST_DATA_API_URL ?? "").replace(/\/$/, "");
const experimentEnabled = env.VITE_SOLVEX_GUEST_EXPERIMENT === "true" && Boolean(authUrl && dataApiUrl);

export default function GuestPreview() {
  const auth = useMemo(() => {
    if (!experimentEnabled) return null;
    return createAuthClient(authUrl, { allowAnonymous: true }) as unknown as {
      getJWTToken?: () => Promise<string | null>;
    };
  }, []);
  const [visitor, setVisitor] = useState<GuestVisitor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const startGuestIdentity = async () => {
    if (!auth || !experimentEnabled) return;
    setBusy(true);
    setError("");
    setStatus("");
    setVisitor(null);
    try {
      const token = await auth.getJWTToken?.();
      if (!token) throw new Error("Neon did not return an anonymous guest token.");

      const registerResponse = await fetch(`${dataApiUrl}/rpc/register_guest_visitor`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: "{}",
        cache: "no-store",
      });
      const registerBody = await registerResponse.json().catch(() => null);
      if (!registerResponse.ok) {
        throw new Error(registerBody?.message || registerBody?.details || `Guest registration failed (HTTP ${registerResponse.status}).`);
      }
      const registered = Array.isArray(registerBody) ? registerBody[0] : registerBody;
      if (!registered?.id || !registered?.tenant_id || !registered?.expires_at) {
        throw new Error("Neon did not return a complete guest visitor receipt.");
      }

      const verifyResponse = await fetch(
        `${dataApiUrl}/guest_visitors?select=id,tenant_id,expires_at&limit=1`,
        { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" },
      );
      const verifyBody = await verifyResponse.json().catch(() => null);
      if (!verifyResponse.ok) {
        throw new Error(verifyBody?.message || `Guest isolation read-back failed (HTTP ${verifyResponse.status}).`);
      }
      const ownRows = Array.isArray(verifyBody) ? verifyBody : [];
      if (!ownRows.some((row: GuestVisitor) => row.id === registered.id && row.tenant_id === registered.tenant_id)) {
        throw new Error("RLS read-back did not return the visitor created for this guest identity.");
      }

      setVisitor(registered as GuestVisitor);
      setStatus("Guest identity created and read back through Neon Data API. Tenant RLS is active.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Guest identity experiment failed.");
    } finally {
      setBusy(false);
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
          <p className="text-xs font-semibold uppercase tracking-[0.22em]">SOLVEX · Guest identity experiment</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold">Isolated guest workspace</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          This experiment tests anonymous identity issuance, tenant-scoped persistence, and RLS read-back.
          It does not run JIT software or grant purchase, release, or source access.
        </p>

        {!experimentEnabled ? (
          <div className="mt-7 rounded-xl border border-amber-800 bg-amber-950/30 p-4 text-sm text-amber-200" role="status">
            Guest experiment is not enabled on this deployment. The Neon development branch is not connected to this build.
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void startGuestIdentity()}
              disabled={busy}
              className="mt-7 w-full rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white hover:bg-cyan-500 disabled:cursor-wait disabled:opacity-50"
            >
              {busy ? "Creating isolated guest identity…" : "Start guest identity test"}
            </button>
            {error && <p className="mt-4 rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-sm text-rose-200" role="alert">{error}</p>}
            {status && <p className="mt-4 rounded-lg border border-emerald-800 bg-emerald-950/30 p-3 text-sm text-emerald-200" role="status">{status}</p>}
            {visitor && (
              <div className="mt-5 space-y-3 rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm">
                <div className="flex items-center gap-2 text-emerald-300"><ShieldCheck size={16} /> RLS read-back passed</div>
                <div><span className="text-slate-500">Guest tenant</span><p className="mt-1 break-all font-mono text-xs">{visitor.tenant_id}</p></div>
                <div><span className="text-slate-500">Visitor receipt</span><p className="mt-1 break-all font-mono text-xs">{visitor.id}</p></div>
                <div><span className="text-slate-500">Identity expiry</span><p className="mt-1 font-mono text-xs">{new Date(visitor.expires_at).toLocaleString()}</p></div>
              </div>
            )}
          </>
        )}

        <div className="mt-7 border-t border-slate-800 pt-5 text-xs leading-5 text-slate-500">
          <p>PROVE BEFORE POWER · Guest identity is temporary. Each anonymous identity is isolated by its own tenant claim.</p>
          <p className="mt-2">Execution remains disabled until an approved artifact catalog and isolated runner handoff exist.</p>
        </div>
      </section>
    </main>
  );
}
