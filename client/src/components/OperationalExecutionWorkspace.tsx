import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, FileCheck2, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";

function pretty(value: unknown) {
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function stateTone(value: string | undefined) {
  if (value === "PASS" || value === "APPROVED" || value === "HASH_VERIFIED" || value === "EXECUTED") return "status-text status-live";
  if (value === "FAIL" || value === "REJECTED" || value === "BLOCKED") return "status-text status-blocked";
  return "status-text";
}

function formatExecutionReceipt(run: {
  id: string;
  artifactDigest: string;
  testType: string;
  result: string;
  logsReference: string;
}) {
  let detail: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(run.logsReference);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) detail = parsed as Record<string, unknown>;
  } catch {
    detail = { receiptDetails: "Persisted execution details were not valid JSON." };
  }
  return [
    `$ SOLVEX_JIT_EXECUTE --artifact-sha256 ${run.artifactDigest}`,
    `RECEIPT: ${run.id}`,
    `STATE: ${String(detail.state ?? "UNKNOWN")}`,
    `TEST_TYPE: ${run.testType}`,
    `OUTCOME: ${run.result}`,
    `BOUNDARY: ${String(detail.executionBoundary ?? "UNKNOWN")}`,
    `MISSING: ${JSON.stringify(detail.missing ?? [])}`,
    `FACTUAL_VERIFICATION: ${String(detail.factualVerification ?? "UNVERIFIED")}`,
    `INDEPENDENT_VERIFICATION: ${String(detail.independentVerification ?? "UNVERIFIED")}`,
    "DELIVERY: BLOCKED",
  ].join("\n");
}

export function OperationalExecutionWorkspace({ authenticated }: { authenticated: boolean }) {
  const utils = trpc.useUtils();
  const problemsQuery = trpc.proof.problems.list.useQuery(undefined, { enabled: authenticated, retry: false });
  const problems = problemsQuery.data ?? [];
  const [selectedId, setSelectedId] = useState("");
  const selected = useMemo(() => problems.find(problem => problem.id === selectedId) ?? problems[0], [problems, selectedId]);
  const problemId = selected?.id ?? "";
  const criteriaQuery = trpc.proof.criteria.list.useQuery({ problemId }, { enabled: Boolean(problemId), retry: false });
  const jobsQuery = trpc.proof.jobs.list.useQuery({ problemId }, { enabled: Boolean(problemId), retry: false });
  const job = jobsQuery.data?.[0];
  const jobId = job?.id ?? "";
  const artifactsQuery = trpc.proof.artifacts.list.useQuery({ problemId, jobId }, { enabled: Boolean(problemId && jobId), retry: false });
  const testRunsQuery = trpc.proof.testRuns.list.useQuery({ problemId, jobId }, { enabled: Boolean(problemId && jobId), retry: false });
  const approvalsQuery = trpc.proof.approvals.list.useQuery({ problemId }, { enabled: Boolean(problemId), retry: false });
  const statusQuery = trpc.proof.status.useQuery({ problemId }, { enabled: Boolean(problemId), retry: false });

  const [criterionText, setCriterionText] = useState("");
  const [testMethod, setTestMethod] = useState("");
  const [recordText, setRecordText] = useState('{"input":"controlled test"}');
  const [artifactDigest, setArtifactDigest] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const addCriterion = trpc.proof.criteria.add.useMutation({ onSuccess: async () => { setCriterionText(""); setTestMethod(""); await criteriaQuery.refetch(); setNotice("Acceptance criterion recorded."); }, onError: cause => setError(cause.message) });
  const createJob = trpc.proof.jobs.create.useMutation({ onSuccess: async result => { await jobsQuery.refetch(); setNotice(`Solution job ${result.jobId} created. Generation remains a separate operation.`); }, onError: cause => setError(cause.message) });
  const generate = trpc.proof.jobs.generate.useMutation({ onSuccess: async result => { setArtifactDigest(result.sha256); await Promise.all([jobsQuery.refetch(), artifactsQuery.refetch(), statusQuery.refetch()]); setNotice(`Hash-verified artifact ${result.artifactId} generated with SHA-256 ${result.sha256}.`); }, onError: cause => setError(cause.message) });
  const executeValidator = trpc.proof.testRuns.executeValidator.useMutation({ onSuccess: async result => { await Promise.all([testRunsQuery.refetch(), statusQuery.refetch()]); setNotice(`Digest-bound validator execution returned ${result.result}.`); }, onError: cause => setError(cause.message) });
  const requestApproval = trpc.proof.approvals.request.useMutation({ onSuccess: async result => { await approvalsQuery.refetch(); setNotice(`Scoped ${result.status.toLowerCase()} approval request created.`); }, onError: cause => setError(cause.message) });

  const refresh = async () => {
    setError("");
    await Promise.all([problemsQuery.refetch(), criteriaQuery.refetch(), jobsQuery.refetch(), artifactsQuery.refetch(), testRunsQuery.refetch(), approvalsQuery.refetch(), statusQuery.refetch()]);
    setNotice("Tenant-scoped execution records refreshed.");
  };

  const selectedArtifact = artifactsQuery.data?.find(item => item.sha256 === artifactDigest) ?? artifactsQuery.data?.[0];
  const digest = artifactDigest || selectedArtifact?.sha256 || "";
  const criteria = criteriaQuery.data ?? [];
  const allCriteriaAgreed = criteria.length > 0 && criteria.every(item => item.status === "AGREED" && item.agreedByActorId);

  if (!authenticated) {
    return <section className="panel operational-workspace" aria-label="SOLVEX operational execution workspace"><div className="panel-topline"><div className="panel-title"><ShieldCheck size={16} /><span>OPERATIONAL EXECUTION WORKSPACE</span></div><span className="status-text status-blocked">AUTHENTICATION REQUIRED</span></div><div style={{ padding: 16 }}><p className="lede">Sign in to a verified tenant before reading or executing any problem, artifact, or evidence record.</p></div></section>;
  }

  return (
    <section className="panel operational-workspace" aria-label="SOLVEX operational execution workspace">
      <div className="panel-topline">
        <div className="panel-title"><FileCheck2 size={16} /><span>OPERATIONAL EXECUTION WORKSPACE</span></div>
        <button type="button" className="button button-small" onClick={() => void refresh()} disabled={problemsQuery.isFetching}><RefreshCw size={13} /> Refresh records</button>
      </div>
      <div style={{ padding: 16, display: "grid", gap: 14 }}>
        <p className="lede">This workspace calls the existing tenant-scoped proof operations. Each action returns and persists its own receipt; no later stage is inferred from an earlier one.</p>
        {error && <p className="status-text status-blocked" role="alert"><AlertCircle size={13} /> {error}</p>}
        {notice && <p className="status-text status-live" role="status">{notice}</p>}
        <label className="workspace-field">Problem selection
          <select value={selected?.id ?? ""} onChange={event => setSelectedId(event.target.value)} disabled={!problems.length}>
            <option value="">{problemsQuery.isLoading ? "Loading tenant problems…" : problems.length ? "Select a problem" : "No tenant problems available"}</option>
            {problems.map(problem => <option key={problem.id} value={problem.id}>{problem.requirements.slice(0, 100)} · {problem.status}</option>)}
          </select>
        </label>
        {selected && <>
          <div className="workspace-grid workspace-grid-four">
            <div className="terminal-status"><span className="terminal-status-label">PROBLEM</span><strong>{selected.id}</strong><p>{selected.status}</p></div>
            <div className="terminal-status"><span className="terminal-status-label">AUTHORIZATION</span><strong>SCOPED</strong><p>Tenant session verified; operation approvals remain separate.</p></div>
            <div className="terminal-status"><span className="terminal-status-label">JOB</span><strong>{job?.state ?? "NOT_STARTED"}</strong><p>{job?.id ?? "No solution job"}</p></div>
            <div className="terminal-status"><span className="terminal-status-label">PURCHASE</span><strong>BLOCKED</strong><p>Independent evidence and delivery approval are not inferred.</p></div>
          </div>
          <details open className="workspace-disclosure"><summary>Problem details</summary><pre>{selected.requirements}</pre><p className="status-text">Constraints: {selected.constraints}</p><p className="status-text">Desired outcomes: {selected.desiredOutcomes}</p></details>
          <div className="workspace-section"><div className="panel-title">ACCEPTANCE CRITERIA · {criteria.length}</div>
            {criteria.map(item => <div className="workspace-row" key={item.id}><div><strong>{item.criterionText}</strong><small>{item.measurableTestMethod}</small></div><span className={stateTone(item.status)}>{item.status}</span></div>)}
            <div className="workspace-form"><input value={criterionText} onChange={event => setCriterionText(event.target.value)} placeholder="Measurable acceptance criterion" maxLength={2000} /><input value={testMethod} onChange={event => setTestMethod(event.target.value)} placeholder="How will it be tested?" maxLength={2000} /><button type="button" className="button button-small" disabled={addCriterion.isPending || criterionText.trim().length < 5 || testMethod.trim().length < 5} onClick={() => addCriterion.mutate({ problemId, criterionText: criterionText.trim(), measurableTestMethod: testMethod.trim(), agreed: true })}><CheckCircle2 size={13} /> Agree criterion</button></div>
          </div>
          <div className="workspace-section"><div className="panel-title">SOLUTION + ARTIFACT OPERATIONS</div><div className="workspace-actions"><button type="button" className="button button-small" disabled={createJob.isPending || Boolean(job) || !allCriteriaAgreed} onClick={() => createJob.mutate({ problemId })}><Play size={13} /> Create solution job</button><button type="button" className="button button-small" disabled={generate.isPending || !jobId || job?.state !== "ACCEPTANCE_CRITERIA_AGREED"} onClick={() => generate.mutate({ problemId, jobId })}><Play size={13} /> Generate JIT artifact</button></div>
            {artifactsQuery.data?.map(item => <div className="workspace-row" key={item.id}><div><strong>{item.artifactId}</strong><small style={{ overflowWrap: "anywhere" }}>{item.sha256}</small></div><span className={stateTone(item.generationStatus)}>{item.generationStatus}</span></div>)}
          </div>
          <div className="workspace-section"><div className="panel-title">DIGEST-BOUND RUNTIME VALIDATOR</div><p className="status-text">The existing Kinetic validator executes against the selected artifact digest and persists a test receipt. It does not expose raw source to the browser.</p><div className="workspace-form"><select value={digest} onChange={event => setArtifactDigest(event.target.value)} disabled={!artifactsQuery.data?.length}><option value="">Select artifact digest</option>{artifactsQuery.data?.map(item => <option key={item.sha256} value={item.sha256}>{item.sha256}</option>)}</select><textarea value={recordText} onChange={event => setRecordText(event.target.value)} rows={3} placeholder="JSON test record" /><button type="button" className="button button-small" disabled={executeValidator.isPending || !jobId || !digest} onClick={() => { try { const record = JSON.parse(recordText) as Record<string, string | number | boolean | null>; executeValidator.mutate({ problemId, jobId, artifactDigest: digest, record }); } catch { setError("Test input must be valid JSON with at least one bounded field."); } }}><Play size={13} /> Execute validator</button></div>{testRunsQuery.data?.map(run => <div className="workspace-row" key={run.id}><div><strong>{run.testType}</strong><small>{run.artifactDigest} · {run.createdAt ? new Date(run.createdAt).toLocaleString() : "timestamp unavailable"}</small></div><span className={stateTone(run.result)}>{run.result}</span></div>)}</div>
          <div className="workspace-section">
            <div className="panel-title">VISIBLE JIT EXECUTION CONSOLE</div>
            <p className="status-text">Persisted output from exact-artifact validator runs. Raw JIT source is never sent to the browser; factual verification and delivery remain blocked.</p>
            <pre style={{ background: "#080d12", color: "#a7f3c6", border: "1px solid #243246", borderRadius: 8, padding: 12, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12, lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere", overflowX: "auto", maxHeight: 320 }}>
{testRunsQuery.data?.length ? testRunsQuery.data.slice(0, 3).map(formatExecutionReceipt).join("\n\n") : "$ waiting for exact-artifact execution"}
            </pre>
          </div>
          <div className="workspace-section"><div className="panel-title">AUTHORIZATION + EVIDENCE</div><div className="workspace-actions"><button type="button" className="button button-small" disabled={requestApproval.isPending || !jobId || !digest} onClick={() => requestApproval.mutate({ problemId, jobId, artifactDigest: digest, approvalType: "CUSTOMER_DEMONSTRATION" })}><ShieldCheck size={13} /> Request scoped demonstration approval</button></div>{approvalsQuery.data?.map(item => <div className="workspace-row" key={item.id}><div><strong>{item.approvalType}</strong><small>{item.id} · requested by {item.requestedBy}</small></div><span className={stateTone(item.status)}>{item.status}</span></div>)}<details className="workspace-disclosure"><summary>Persisted proof-stage events</summary><pre>{pretty(statusQuery.data ?? [])}</pre></details></div>
        </>}
      </div>
    </section>
  );
}
