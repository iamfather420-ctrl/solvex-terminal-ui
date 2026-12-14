import { useState } from "react";
import { FileCheck2, Play, ShieldCheck, TerminalSquare, Workflow } from "lucide-react";
import { SolvexReviewGate } from "@/components/SolvexReviewGate";
import { SolvexProblemIntake } from "@/components/SolvexProblemIntake";
import { ProofStatusPanel } from "@/components/ProofStatusPanel";
import { ProofWorkflowControls } from "@/components/ProofWorkflowControls";
import { AdminInquiryInbox } from "@/components/AdminInquiryInbox";
import { OperationalExecutionWorkspace } from "@/components/OperationalExecutionWorkspace";

type TabId = "intake" | "operations" | "terminal" | "evidence" | "review";

const tabs: { id: TabId; label: string; icon: typeof TerminalSquare }[] = [
  { id: "intake", label: "PROBLEM INTAKE", icon: FileCheck2 },
  { id: "operations", label: "WORKSPACE", icon: Workflow },
  { id: "terminal", label: "LIVE TERMINAL", icon: TerminalSquare },
  { id: "evidence", label: "EVIDENCE", icon: Play },
  { id: "review", label: "REVIEW GATE", icon: ShieldCheck },
];

export function UnifiedTerminalWorkspace({
  authenticated,
  role,
}: {
  authenticated: boolean;
  role?: string;
}) {
  const visibleTabs = authenticated && ["OWNER", "ADMIN"].includes(String(role ?? "").toUpperCase())
    ? tabs
    : tabs.filter(tab => tab.id !== "review");

  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const path = window.location.pathname;
    if (path === "/intake" || new URLSearchParams(window.location.search).get("tab") === "intake") return "intake";
    if (path === "/workspace" || new URLSearchParams(window.location.search).get("tab") === "operations") return "operations";
    if (new URLSearchParams(window.location.search).get("tab") === "evidence") return "evidence";
    return "terminal";
  });

  return (
    <section className="panel" aria-label="Unified SOLVEX customer terminal" style={{ marginTop: 18 }}>
      <div className="panel-topline">
        <div className="panel-title">
          <TerminalSquare size={16} />
          <span>ONE SOLVEX TERMINAL · CUSTOMER WORKSPACE</span>
        </div>
        <span className="terminal-lifecycle-caption">TENANT-BOUND · FAIL-CLOSED</span>
      </div>
      <div
        role="tablist"
        aria-label="SOLVEX terminal workspaces"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 6,
          padding: 12,
          borderBottom: "1px solid var(--line)",
        }}
      >
        {visibleTabs.map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`solvex-tab-${id}`}
              aria-selected={selected}
              aria-controls="solvex-terminal-tabpanel"
              onClick={() => setActiveTab(id)}
              className={selected ? "button" : "button button-small"}
              style={{
                minWidth: 0,
                justifyContent: "center",
                opacity: selected ? 1 : 0.72,
                borderColor: selected ? "var(--accent)" : "var(--line)",
                fontSize: 10,
                padding: "10px 6px",
                whiteSpace: "normal",
              }}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <div
        id="solvex-terminal-tabpanel"
        role="tabpanel"
        aria-labelledby={`solvex-tab-${activeTab}`}
        style={{ padding: 12, minWidth: 0 }}
      >
        {activeTab === "intake" && (
          <>
            {role === "OWNER" && <AdminInquiryInbox />}
            <SolvexProblemIntake />
          </>
        )}
        {activeTab === "operations" && (
          <OperationalExecutionWorkspace authenticated={authenticated} />
        )}
        {activeTab === "terminal" && (
          <ProofWorkflowControls authenticated={authenticated} />
        )}
        {activeTab === "evidence" && <ProofStatusPanel />}
        {activeTab === "review" && <SolvexReviewGate authenticated={authenticated} role={role} />}
      </div>
      <div className="terminal-boundary-note" style={{ margin: "0 12px 12px" }}>
        <span>CAPABILITY ≠ AUTHORITY ≠ AUTHORIZATION ≠ EXECUTION</span>
        <span>PROVE BEFORE POWER · PROOF BEFORE PURCHASE</span>
      </div>
    </section>
  );
}
