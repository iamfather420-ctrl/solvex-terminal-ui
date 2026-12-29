import { useCallback, useEffect, useState } from "react";
import { Cpu, RefreshCw, Server } from "lucide-react";
import {
  fetchOperatorCatalog,
  type OperatorStatusReport,
  type UniversalOperatorCatalog,
} from "@/lib/universalOperators";

function availabilityClass(value: string): string {
  if (value === "WORKER_CONFIGURED") return "status-ready";
  if (value === "ROUTE_AVAILABLE") return "status-partial";
  return "status-blocked";
}

export function UniversalOperatorDashboard({
  authenticated,
}: {
  authenticated: boolean;
}) {
  const [catalog, setCatalog] = useState<UniversalOperatorCatalog | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!authenticated) {
      setCatalog(null);
      setError("Sign in with a verified tenant session to load the operator catalog.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await fetchOperatorCatalog();
      if (result.status === 401 || result.status === 403) {
        setCatalog(null);
        setError("AUTHORIZATION_REQUIRED — tenant session required.");
        return;
      }
      if (!result.ok || result.body.schema !== "SOLVEX_UNIVERSAL_OPERATOR_CATALOG_V1") {
        setCatalog(null);
        setError(
          result.body.state === "AUTHORIZATION_REQUIRED"
            ? "AUTHORIZATION_REQUIRED"
            : `Operator catalog unavailable (HTTP ${result.status}). Backend route may not be mounted yet.`,
        );
        return;
      }
      setCatalog({
        schema: "SOLVEX_UNIVERSAL_OPERATOR_CATALOG_V1",
        operators: (result.body.operators ?? []) as OperatorStatusReport[],
        routeAvailableCount: result.body.routeAvailableCount ?? 0,
        workerConfiguredCount: result.body.workerConfiguredCount ?? 0,
        unavailableCount: result.body.unavailableCount ?? 0,
        physicalDeviceVerifiedAny: false,
      });
    } catch (err) {
      setCatalog(null);
      setError(err instanceof Error ? err.message : "Operator catalog request failed.");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="universal-operator-dashboard" aria-label="Universal Operator dashboard">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <div className="panel-title">
          <Server size={16} />
          <span>UNIVERSAL OPERATORS</span>
        </div>
        <button type="button" className="uarefake-header-button" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      <p className="terminal-lifecycle-caption" style={{ marginBottom: 12 }}>
        ONE REGISTRY · SHARED WITH UNIFIED APK · CAPABILITY ≠ EXECUTION
      </p>

      {error && (
        <p className="status-text status-blocked" role="alert">{error}</p>
      )}

      {catalog && (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 14, fontSize: 12 }}>
            <span>Route available: <strong>{catalog.routeAvailableCount}</strong></span>
            <span>Worker configured: <strong>{catalog.workerConfiguredCount}</strong></span>
            <span>Unavailable: <strong>{catalog.unavailableCount}</strong></span>
            <span>Physical device verified: <strong>false</strong></span>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            {catalog.operators.map((op) => (
              <article
                key={op.id}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                  padding: 12,
                  background: "var(--panel-elevated, transparent)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Cpu size={14} /> {op.displayName}
                  </strong>
                  <span className={`status-text ${availabilityClass(op.availability)}`}>
                    {op.availability}
                  </span>
                </div>
                <p style={{ margin: "8px 0 4px", fontSize: 12, opacity: 0.85 }}>
                  Platforms: {op.platforms.join(", ") || "—"}
                  {op.adapterFamily ? ` · adapter: ${op.adapterFamily}` : ""}
                </p>
                <p style={{ margin: "0 0 6px", fontSize: 12 }}>
                  Max claim without evidence: <code>{op.maxClaimWithoutEvidence}</code>
                </p>
                {op.capabilities.length > 0 && (
                  <p style={{ margin: "0 0 6px", fontSize: 12 }}>
                    Capabilities: {op.capabilities.join(", ")}
                  </p>
                )}
                {op.blockers.length > 0 && (
                  <p className="status-text status-blocked" style={{ margin: 0, fontSize: 12 }}>
                    Blockers: {op.blockers.join(", ")}
                    {op.missingEnv.length > 0 ? ` · missing: ${op.missingEnv.join(", ")}` : ""}
                  </p>
                )}
                {op.workerConfigured && (
                  <p className="status-text status-ready" style={{ margin: "6px 0 0", fontSize: 12 }}>
                    Worker env present — execution still requires separate authorization and evidence.
                  </p>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
