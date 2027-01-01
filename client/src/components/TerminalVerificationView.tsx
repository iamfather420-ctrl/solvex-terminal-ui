import { useCallback, useEffect, useMemo, useState } from "react";
import { FileCheck2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  inspectEvidenceBinding,
  listVerificationCandidates,
  priceDisplay,
  readVerificationEvidence,
  readVerificationRecord,
  requestReverification,
  stateLabel,
  type EvidenceInspection,
  type TerminalVerificationRecord,
  type VerificationEvidence,
  type VerificationFailure,
} from "@/lib/verificationClient";
import { isVerificationJobId, verificationRecordPath } from "@/lib/verificationRouting";
import { publishedProductLink } from "@/lib/publishedProductLink";
import { ProductReadbackNotice } from "@/components/ProductReadbackNotice";

type LoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "error"; failure: VerificationFailure };

function FailureNotice({ failure }: { failure: VerificationFailure }) {
  const tone = failure.kind === "unauthorized" || failure.kind === "forbidden" ? "status-waiting" : "status-blocked";
  return <p className={`verification-notice ${tone}`} role="alert">{failure.message}</p>;
}

function CheckList({ checks }: { checks: TerminalVerificationRecord["checks"] }) {
  if (!checks.length) return <p className="muted" style={{ fontSize: 12 }}>No checks have been recorded for this artifact.</p>;
  return (
    <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
      {checks.map(check => (
        <li key={check.name} style={{ fontSize: 12, color: check.passed ? "#cfe8c4" : "#ffb0a6" }}>
          <strong>{check.name}</strong>
          {check.mandatory ? " · mandatory" : ""}
          {` · ${check.passed ? "passed" : "failed"}`}
          {check.detail ? ` — ${check.detail}` : ""}
        </li>
      ))}
    </ul>
  );
}

export function TerminalVerificationView({
  authenticated,
  requestedJobId,
  invalidJob = false,
}: {
  authenticated: boolean;
  requestedJobId?: string | null;
  invalidJob?: boolean;
}) {
  const [candidates, setCandidates] = useState<TerminalVerificationRecord[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(requestedJobId && isVerificationJobId(requestedJobId) ? requestedJobId : null);
  const [record, setRecord] = useState<TerminalVerificationRecord | null>(null);
  const [evidence, setEvidence] = useState<VerificationEvidence | null>(null);
  const [listState, setListState] = useState<LoadState>({ kind: "idle" });
  const [detailState, setDetailState] = useState<LoadState>({ kind: "idle" });
  const [evidenceState, setEvidenceState] = useState<LoadState>({ kind: "idle" });
  const [confirmReverify, setConfirmReverify] = useState(false);
  const [reverifyBusy, setReverifyBusy] = useState(false);
  const [reverifyMessage, setReverifyMessage] = useState("");

  const inspection: EvidenceInspection | null = useMemo(() => {
    if (!record) return null;
    if (evidenceState.kind === "error") {
      return { status: "failed", message: evidenceState.failure.message, evidence: null };
    }
    if (evidenceState.kind !== "ready") return { status: "pending", message: "Loading evidence for the exact artifact." };
    return inspectEvidenceBinding(record, evidence);
  }, [record, evidence, evidenceState]);

  const loadList = useCallback(async () => {
    if (!authenticated) {
      setCandidates([]);
      setListState({
        kind: "error",
        failure: { ok: false, kind: "unauthorized", status: 401, message: "Sign in to your verified SOLVEX tenant to view verification records." },
      });
      return;
    }
    setListState({ kind: "loading" });
    const result = await listVerificationCandidates();
    if (!result.ok) {
      setCandidates([]);
      setListState({ kind: "error", failure: result });
      return;
    }
    setCandidates(result.data);
    setListState({ kind: "ready" });
  }, [authenticated]);

  const loadRecord = useCallback(async (jobId: string) => {
    if (!authenticated) {
      setRecord(null);
      setEvidence(null);
      setDetailState({
        kind: "error",
        failure: { ok: false, kind: "unauthorized", status: 401, message: "Sign in to your verified SOLVEX tenant to open this verification record." },
      });
      return;
    }
    setDetailState({ kind: "loading" });
    setEvidenceState({ kind: "loading" });
    setConfirmReverify(false);
    setReverifyMessage("");
    const verification = await readVerificationRecord(jobId);
    if (!verification.ok) {
      setRecord(null);
      setEvidence(null);
      setDetailState({ kind: "error", failure: verification });
      setEvidenceState({ kind: "idle" });
      return;
    }
    setRecord(verification.data);
    setDetailState({ kind: "ready" });
    const bundle = await readVerificationEvidence(jobId);
    if (!bundle.ok) {
      setEvidence(null);
      setEvidenceState({ kind: "error", failure: bundle });
      return;
    }
    setEvidence(bundle.data);
    setEvidenceState({ kind: "ready" });
  }, [authenticated]);

  useEffect(() => { void loadList(); }, [loadList]);

  useEffect(() => {
    if (invalidJob) {
      setSelectedJobId(null);
      setRecord(null);
      setEvidence(null);
      setDetailState({
        kind: "error",
        failure: { ok: false, kind: "invalid_id", status: 400, message: "The requested identifier is invalid." },
      });
      return;
    }
    if (requestedJobId && isVerificationJobId(requestedJobId)) {
      setSelectedJobId(requestedJobId);
    }
  }, [invalidJob, requestedJobId]);

  useEffect(() => {
    if (selectedJobId) void loadRecord(selectedJobId);
  }, [selectedJobId, loadRecord]);

  const onSelect = (jobId: string) => {
    setSelectedJobId(jobId);
    window.history.replaceState(null, "", verificationRecordPath(jobId));
  };

  const onReverify = async () => {
    if (!selectedJobId || !confirmReverify || reverifyBusy) return;
    setReverifyBusy(true);
    setReverifyMessage("");
    const result = await requestReverification(selectedJobId, true);
    setReverifyBusy(false);
    setConfirmReverify(false);
    if (!result.ok) {
      setReverifyMessage(result.message);
      return;
    }
    setRecord(result.data);
    setReverifyMessage("Re-verification completed. Execution remains unauthorized.");
    const bundle = await readVerificationEvidence(selectedJobId);
    if (!bundle.ok) {
      setEvidence(null);
      setEvidenceState({ kind: "error", failure: bundle });
      return;
    }
    setEvidence(bundle.data);
    setEvidenceState({ kind: "ready" });
    void loadList();
  };

  const price = record ? priceDisplay(record) : null;

  return (
    <section className="panel" aria-label="SOLVEX terminal verification" style={{ marginTop: 18 }}>
      <div className="panel-topline">
        <div className="panel-title">
          <FileCheck2 size={16} />
          <span>TERMINAL VERIFICATION</span>
        </div>
        <button className="button button-small" type="button" onClick={() => { void loadList(); if (selectedJobId) void loadRecord(selectedJobId); }}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div style={{ padding: 16, display: "grid", gap: 16 }}>
        <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.6 }}>
          Independently verified generated software can be inspected here before marketplace publication.
          Re-verification re-runs isolated checks for this tenant record and grants no execution authority.
        </p>

        {listState.kind === "loading" && <p className="verification-notice status-waiting">Loading tenant verification records…</p>}
        {listState.kind === "error" && <FailureNotice failure={listState.failure} />}
        {listState.kind === "ready" && candidates.length === 0 && (
          <p className="verification-notice status-waiting">No verification records are available for this tenant.</p>
        )}

        {candidates.length > 0 && (
          <div style={{ display: "grid", gap: 8 }}>
            {candidates.map(candidate => (
              <div key={candidate.jobId} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                <button
                  type="button"
                  className="button"
                  onClick={() => onSelect(candidate.jobId)}
                  style={{
                    flex: 1,
                    justifyContent: "space-between",
                    borderColor: selectedJobId === candidate.jobId ? "var(--lime-dim)" : undefined,
                  }}
                >
                  <span className="mono" style={{ fontSize: 11 }}>{candidate.jobId}</span>
                  <span className="status-text">{stateLabel(candidate.state)}</span>
                </button>
                {candidate.product.productPath && (
                  <a className="button button-small" href={candidate.product.productPath}>
                    Open product
                  </a>
                )}
              </div>
            ))}
          </div>
        )}

        {detailState.kind === "loading" && <p className="verification-notice status-waiting">Loading the selected verification record…</p>}
        {detailState.kind === "error" && <FailureNotice failure={detailState.failure} />}

        {record && detailState.kind === "ready" && (
          <div style={{ display: "grid", gap: 14 }}>
            <div>
              <p className="verification-notice status-configured">{stateLabel(record.state)}</p>
              <p className="mono" style={{ margin: "8px 0 0", fontSize: 12 }}>Job {record.jobId}</p>
              <ProductReadbackNotice readback={record.product} />
              {publishedProductLink(record, inspection?.status === "matched") && (
                <p style={{ margin: "8px 0 0", fontSize: 12 }}>
                  <a href={publishedProductLink(record, inspection?.status === "matched")!} rel="noreferrer">
                    View published product on uarefake.com
                  </a>
                </p>
              )}
            </div>

            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>Checksums and provenance</h3>
              <p className="mono" style={{ margin: 0, fontSize: 11 }}>Artifact SHA-256: {record.artifactSha256 ?? "not recorded"}</p>
              <p className="mono" style={{ margin: "4px 0 0", fontSize: 11 }}>Source SHA-256: {record.sourceSha256 ?? "not recorded"}</p>
              <p className="mono" style={{ margin: "4px 0 0", fontSize: 11 }}>
                Provenance digest: {record.provenance?.sourceDigest ?? "not recorded"}
                {record.provenance?.createdAt ? ` · created ${record.provenance.createdAt}` : ""}
              </p>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: 11 }}>
                Version {record.version ?? "not recorded"}
                {record.sizeBytes !== null ? ` · ${record.sizeBytes} bytes` : ""}
              </p>
            </div>

            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>Isolated execution receipt</h3>
              {record.execution ? (
                <>
                  <p className="verification-notice" style={{ margin: 0 }}>
                    {record.execution.executed ? "Executed" : "Not executed"}
                    {record.execution.runtime ? ` · ${record.execution.runtime}` : ""}
                  </p>
                  {record.execution.error && <p className="verification-notice status-blocked">{record.execution.error}</p>}
                </>
              ) : (
                <p className="verification-notice status-waiting">No isolated execution receipt is recorded yet.</p>
              )}
              <p className="muted" style={{ margin: "6px 0 0", fontSize: 11 }}>Execution authorized: no</p>
            </div>

            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>Checks</h3>
              <CheckList checks={record.checks} />
            </div>

            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>Verdict</h3>
              {record.verdict ? (
                <>
                  <p className={`verification-notice ${record.verdict.verdict === "VERIFIED" ? "status-live" : "status-blocked"}`}>
                    {record.verdict.verdict}
                  </p>
                  {record.verdict.evidenceSha256 && <p className="mono" style={{ margin: "6px 0 0", fontSize: 11 }}>Evidence SHA-256: {record.verdict.evidenceSha256}</p>}
                  {record.verdict.reason && <p className="muted" style={{ margin: "6px 0 0", fontSize: 12 }}>{record.verdict.reason}</p>}
                </>
              ) : (
                <p className="verification-notice status-waiting">Independent verdict pending.</p>
              )}
            </div>

            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>Price</h3>
              <p className="verification-notice status-waiting">{price?.label ?? "awaiting pricing-policy approval"}</p>
              {record.publicationBlockedReasons.length > 0 && (
                <p className="muted" style={{ margin: "6px 0 0", fontSize: 11 }}>
                  Publication remains blocked: {record.publicationBlockedReasons.join(", ")}
                </p>
              )}
            </div>

            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 13 }}>Evidence for the exact artifact</h3>
              {inspection?.status === "pending" && <p className="verification-notice status-waiting">{inspection.message}</p>}
              {inspection?.status === "mismatched" && (
                <p className="verification-notice status-blocked" role="alert"><ShieldAlert size={13} /> {inspection.message}</p>
              )}
              {inspection?.status === "failed" && (
                <p className="verification-notice status-blocked" role="alert"><ShieldAlert size={13} /> {inspection.message}</p>
              )}
              {inspection?.status === "matched" && (
                <p className="verification-notice status-live"><ShieldCheck size={13} /> Evidence is bound to artifact {inspection.evidence.artifactSha256}.</p>
              )}
              {evidence && inspection?.status !== "mismatched" && (
                <div style={{ marginTop: 8 }}>
                  <p className="mono" style={{ margin: 0, fontSize: 11 }}>Evidence artifact SHA-256: {evidence.artifactSha256 ?? "not recorded"}</p>
                  <p className="mono" style={{ margin: "4px 0 0", fontSize: 11 }}>Evidence SHA-256: {evidence.evidenceSha256 ?? "not recorded"}</p>
                  {evidence.sbom && (
                    <p className="muted" style={{ margin: "4px 0 0", fontSize: 11 }}>
                      SBOM {evidence.sbom.format ?? "unspecified"} · {evidence.sbom.components.length} component{evidence.sbom.components.length === 1 ? "" : "s"}
                    </p>
                  )}
                  <div style={{ marginTop: 8 }}><CheckList checks={evidence.checks} /></div>
                </div>
              )}
              {evidence && inspection?.status === "mismatched" && (
                <p className="muted" style={{ margin: "8px 0 0", fontSize: 12 }}>
                  The mismatched bundle is withheld from the verified evidence display.
                </p>
              )}
            </div>

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={confirmReverify}
                  onChange={event => setConfirmReverify(event.target.checked)}
                />
                <span>I confirm re-verification of this exact tenant artifact. This does not authorize execution, publication, or purchase.</span>
              </label>
              <button
                className="button button-primary"
                type="button"
                style={{ marginTop: 10 }}
                disabled={!confirmReverify || reverifyBusy}
                onClick={() => void onReverify()}
              >
                {reverifyBusy ? "Requesting re-verification…" : "Request re-verification"}
              </button>
              {reverifyMessage && <p className="verification-notice" style={{ marginTop: 8 }}>{reverifyMessage}</p>}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
