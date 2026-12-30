import { useState } from "react";
import { Cpu, FileCheck2, Play, ShieldCheck, TerminalSquare, Workflow } from "lucide-react";
import { SolvexReviewGate } from "@/components/SolvexReviewGate";
import { SolvexProblemIntake } from "@/components/SolvexProblemIntake";
import { ProofStatusPanel } from "@/components/ProofStatusPanel";
import { ProofWorkflowControls } from "@/components/ProofWorkflowControls";
import { AdminInquiryInbox } from "@/components/AdminInquiryInbox";
import { OperationalExecutionWorkspace } from "@/components/OperationalExecutionWorkspace";
import { DaisyAssistant } from "@/components/DaisyAssistant";
import { UniversalOperatorDashboard } from "@/components/UniversalOperatorDashboard";
import { TerminalVerificationView } from "@/components/TerminalVerificationView";
import { verificationJobFromSearch } from "@/lib/verificationRouting";

type Panel = "operations" | "terminal" | "evidence" | "review" | "operators" | "verification";

export function UnifiedTerminalWorkspace({
  authenticated,
  role,
}: {
  authenticated: boolean;
  role?: string;
}) {
  const [daisyDraft, setDaisyDraft] = useState("");
  const canReview = authenticated && ["OWNER", "ADMIN"].includes(String(role ?? "").toUpperCase());
  const requestedPanel = new URLSearchParams(window.location.search).get("tab");
  const initiallyOpen: Panel | undefined =
    requestedPanel === "operations" ? "operations"
      : requestedPanel === "terminal" ? "terminal"
        : requestedPanel === "evidence" ? "evidence"
          : requestedPanel === "operators" ? "operators"
            : requestedPanel === "review" && canReview ? "review"
              : requestedPanel === "verification" ? "verification"
              : undefined;
  const verificationJob = verificationJobFromSearch(window.location.search);

  return (
    <section className="panel" aria-label="Unified SOLVEX customer terminal" style={{ marginTop: 18 }}>
      <div className="panel-topline">
        <div className="panel-title">
          <TerminalSquare size={16} />
          <span>YOUR SOLVEX WORKSPACE</span>
        </div>
        <span className="terminal-lifecycle-caption">ONE WORKSPACE · PROVE BEFORE POWER</span>
      </div>

      <section aria-labelledby="solvex-main-workspace-title" style={{ padding: 16, minWidth: 0 }}>
        <div className="panel-title" id="solvex-main-workspace-title" style={{ marginBottom: 12 }}>
          <FileCheck2 size={16} />
          <span>START WITH YOUR BUSINESS PROBLEM</span>
        </div>
        {role === "OWNER" && <AdminInquiryInbox />}
        <SolvexProblemIntake draftDescription={daisyDraft} />
        <DaisyAssistant authenticated={authenticated} onPrepareProblem={(description) => {
          setDaisyDraft(description);
          document.getElementById("solvex-intake")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }} />
      </section>

      <div style={{ borderTop: "1px solid var(--line)", padding: "4px 16px 14px" }}>
        <p className="terminal-lifecycle-caption" style={{ margin: "10px 0 12px" }}>
          YOUR WORKFLOW · OPEN A SECTION WHEN YOU NEED IT
        </p>

        <details className="solvex-workspace-detail" open={initiallyOpen === "operators"}>
          <summary>
            <span><Cpu size={15} /> Universal operators</span>
            <small>Shared catalog with unified APK · truthful availability</small>
          </summary>
          <div style={{ padding: "12px 0 4px" }}>
            <UniversalOperatorDashboard authenticated={authenticated} />
          </div>
        </details>

        <details className="solvex-workspace-detail" open={initiallyOpen === "operations"}>
          <summary>
            <span><Workflow size={15} /> Solution progress</span>
            <small>Generation and execution status</small>
          </summary>
          <div style={{ padding: "12px 0 4px" }}>
            <OperationalExecutionWorkspace authenticated={authenticated} />
          </div>
        </details>

        <details className="solvex-workspace-detail" open={initiallyOpen === "terminal"}>
          <summary>
            <span><Play size={15} /> Run and test JIT software</span>
            <small>Customer-controlled pre-purchase testing</small>
          </summary>
          <div style={{ padding: "12px 0 4px" }}>
            <ProofWorkflowControls authenticated={authenticated} />
          </div>
        </details>

        <details className="solvex-workspace-detail" open={initiallyOpen === "evidence"}>
          <summary>
            <span><FileCheck2 size={15} /> Evidence and receipts</span>
            <small>Actual results and supporting records</small>
          </summary>
          <div style={{ padding: "12px 0 4px" }}>
            <ProofStatusPanel />
          </div>
        </details>

        <details className="solvex-workspace-detail" open={initiallyOpen === "verification" || verificationJob.present}>
          <summary>
            <span><FileCheck2 size={15} /> Terminal verification</span>
            <small>Inspect independently verified generated software</small>
          </summary>
          <div style={{ padding: "12px 0 4px" }}>
            <TerminalVerificationView
              authenticated={authenticated}
              requestedJobId={verificationJob.jobId}
              invalidJob={verificationJob.invalid}
            />
          </div>
        </details>

        {canReview && (
          <details className="solvex-workspace-detail" open={initiallyOpen === "review"}>
            <summary>
              <span><ShieldCheck size={15} /> Approval and release controls</span>
              <small>Restricted administrative controls</small>
            </summary>
            <div style={{ padding: "12px 0 4px" }}>
              <SolvexReviewGate authenticated={authenticated} role={role} />
            </div>
          </details>
        )}
      </div>

      <div className="terminal-boundary-note" style={{ margin: "0 16px 14px" }}>
        <span>CAPABILITY ≠ AUTHORITY ≠ AUTHORIZATION ≠ EXECUTION</span>
        <span>INFORMATION ≠ EVIDENCE ≠ PROOF</span>
      </div>
    </section>
  );
}
