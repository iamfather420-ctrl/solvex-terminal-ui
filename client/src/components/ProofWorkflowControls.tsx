import { useMemo, useState } from "react";
import { AlertCircle, Play, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";

const sampleRecord = {
  observation: "synthetic sample",
  constraint: "synthetic sample",
  decision: "synthetic sample",
  evidenceReference: "synthetic sample",
  outcomeMeasure: "synthetic sample",
};

export function ProofWorkflowControls({ tenantRole, authenticated }: { tenantRole?: string; authenticated: boolean }) {
  const utils = trpc.useUtils();
  const identity = trpc.proof.identity.useQuery(undefined, { enabled: authenticated, retry: false });
  const problems = trpc.proof.problems.list.useQuery(undefined, { enabled: authenticated, retry: false });
  const [problemId, setProblemId] = useState("");
  const selectedProblemId = problemId || problems.data?.[0]?.id || "";
  const criteria = trpc.proof.criteria.list.useQuery(
    { problemId: selectedProblemId },
    { enabled: Boolean(selectedProblemId), retry: false },
  );
  const approvals = trpc.proof.approvals.list.useQuery(
    { problemId: selectedProblemId },
    { enabled: Boolean(selectedProblemId), retry: false },
  );
  const jobs = trpc.proof.jobs.list.useQuery(
    { problemId: selectedProblemId },
    { enabled: Boolean(selectedProblemId), retry: false },
  );
  const [jobId, setJobId] = useState("");
  const selectedJobId = jobId || jobs.data?.[0]?.id || "";
  const artifacts = trpc.proof.artifacts.list.useQuery(
    { problemId: selectedProblemId, jobId: selectedJobId },
    { enabled: Boolean(selectedProblemId && selectedJobId), retry: false },
  );
  const latestArtifact = artifacts.data?.[0];
  const [artifactDigest, setArtifactDigest] = useState("");
  const selectedDigest = artifactDigest || latestArtifact?.sha256 || "";
  const artifact = trpc.proof.artifacts.get.useQuery(
    { problemId: selectedProblemId, jobId: selectedJobId, artifactDigest: selectedDigest },
    { enabled: Boolean(selectedProblemId && selectedJobId && selectedDigest), retry: false },
  );
  const testRuns = trpc.proof.testRuns.list.useQuery(
    { problemId: selectedProblemId, jobId: selectedJobId },
    { enabled: Boolean(selectedProblemId && selectedJobId), retry: false },
  );

  const [criterionText, setCriterionText] = useState("");
  const [testMethod, setTestMethod] = useState("");
  const [criterionAgreed, setCriterionAgreed] = useState(false);
  const [recordJson, setRecordJson] = useState(JSON.stringify(sampleRecord, null, 2));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const role = identity.data?.tenantRole ?? tenantRole ?? "";
  const allCriteriaAgreed = Boolean(criteria.data?.length && criteria.data.every(item => item.status === "AGREED" && item.agreedByActorId));
  const approvalRows = approvals.data ?? [];
  const requirementsApproval = approvalRows.find(item => item.approvalType === "REQUIREMENTS_SUBMISSION" && item.status === "APPROVED");
  const generationApproval = approvalRows.find(item => item.approvalType === "ARTIFACT_GENERATION" && item.jobId === selectedJobId && item.status === "APPROVED" && !item.artifactDigest);
  const executionApproval = approvalRows.find(item => item.approvalType === "SANDBOX_EXECUTION" && item.jobId === selectedJobId && item.artifactDigest?.toLowerCase() === selectedDigest.toLowerCase() && item.status === "APPROVED");
  const canReview = ["OWNER", "ADMIN"].includes(role.toUpperCase());

  const invalidate = async () => {
    await Promise.all([
      utils.proof.problems.list.invalidate(),
      utils.proof.criteria.list.invalidate(),
      utils.proof.approvals.list.invalidate(),
      utils.proof.jobs.list.invalidate(),
      utils.proof.artifacts.list.invalidate(),
      utils.proof.testRuns.list.invalidate(),
      utils.proof.status.invalidate(),
    ]);
  };
  const addCriterion = trpc.proof.criteria.add.useMutation({ onSuccess: invalidate });
  const requestApproval = trpc.proof.approvals.request.useMutation({ onSuccess: invalidate });
  const decideApproval = trpc.proof.approvals.decide.useMutation({ onSuccess: invalidate });
  const createJob = trpc.proof.jobs.create.useMutation({
    onSuccess: async result => { setJobId(result.jobId); await invalidate(); setMessage(`Solution job ${result.jobId} created. Artifact generation remains separately gated.`); },
  });
  const generate = trpc.proof.jobs.generate.useMutation({
    onSuccess: async result => { setArtifactDigest(result.sha256); await invalidate(); setMessage(`Artifact generated and SHA-256 checked: ${result.sha256}. It is not yet functionally or independently verified.`); },
  });
  const execute = trpc.proof.testRuns.executeValidator.useMutation({
    onSuccess: async result => { await invalidate(); setMessage(`Validator contract result: ${result.result}. This is not customer acceptance proof or independent verification.`); },
  });

  const busy = addCriterion.isPending || requestApproval.isPending || decideApproval.isPending || createJob.isPending || generate.isPending || execute.isPending;
  const errors = [identity.error, addCriterion.error, requestApproval.error, decideApproval.error, createJob.error, generate.error, execute.error, artifact.error, testRuns.error].filter(Boolean);
  const criteriaCount = criteria.data?.length ?? 0;

  const submitCriterion = async () => {
    setError(""); setMessage("");
    if (!selectedProblemId || !criterionText.trim() || !testMethod.trim()) return;
    try {
      await addCriterion.mutateAsync({ problemId: selectedProblemId, criterionText: criterionText.trim(), measurableTestMethod: testMethod.trim(), agreed: criterionAgreed });
      setCriterionText(""); setTestMethod(""); setCriterionAgreed(false);
      setMessage("Acceptance criterion recorded. It counts as agreed only if the explicit agreement box was selected.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Criterion could not be saved."); }
  };
  const request = async (approvalType: "REQUIREMENTS_SUBMISSION" | "ARTIFACT_GENERATION" | "SANDBOX_EXECUTION") => {
    setError(""); setMessage("");
    try {
      await requestApproval.mutateAsync({
        problemId: selectedProblemId,
        jobId: approvalType === "REQUIREMENTS_SUBMISSION" ? null : selectedJobId,
        artifactDigest: approvalType === "SANDBOX_EXECUTION" ? selectedDigest : null,
        approvalType,
      });
      setMessage(`${approvalType} approval requested. A different tenant OWNER or ADMIN must decide it.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Approval request failed."); }
  };
  const runValidator = async () => {
    setError(""); setMessage("");
    try {
      const record = JSON.parse(recordJson) as Record<string, string | number | boolean | null>;
      await execute.mutateAsync({ problemId: selectedProblemId, jobId: selectedJobId, artifactDigest: selectedDigest, record });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Validator input must be valid JSON."); }
  };

  const approvalsByScope = useMemo(() => approvalRows.slice().sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime()), [approvalRows]);

  return (
    <section className="panel" aria-label="SOLVEX proof workflow controls" style={{ marginTop: 16 }}>
      <div className="panel-topline">
        <div className="panel-title"><ShieldCheck size={16} /><span>PROOF WORKFLOW CONTROLS</span></div>
        <span className="status-text status-blocked">DELIVERY LOCKED</span>
      </div>
      <div style={{ padding: 16, display: "grid", gap: 14 }}>
        <p className="lede">Advance a tenant-owned problem through customer-agreed criteria, one-use approvals, generated JIT source, and digest-bound validator execution. This panel does not authorize delivery.</p>
        {problems.isLoading && <p className="status-text">LOADING TENANT PROBLEMS…</p>}
        {problems.error && <p className="status-text status-blocked">Proof-domain database unavailable or tenant membership not verified.</p>}
        {(problems.data?.length ?? 0) > 0 && (
          <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)" }}>
            Customer problem
            <select value={selectedProblemId} onChange={event => { setProblemId(event.target.value); setJobId(""); setArtifactDigest(""); }} style={{ background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9 }}>
              {problems.data?.map(problem => <option key={problem.id} value={problem.id}>{problem.id} · {problem.status}</option>)}
            </select>
          </label>
        )}
        {!problems.isLoading && !problems.error && (problems.data?.length ?? 0) === 0 && <p className="status-text">Create a tenant problem first.</p>}

        {selectedProblemId && (
          <>
            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <strong style={{ fontSize: 12 }}>1 · Acceptance criteria</strong>
              <p className="status-text">Each criterion needs measurable test method and explicit customer agreement.</p>
              <label className="terminal-intake-form">Criterion text
                <input value={criterionText} onChange={event => setCriterionText(event.target.value)} maxLength={2000} placeholder="What must the solution demonstrably do?" />
              </label>
              <label className="terminal-intake-form">Measurable test method
                <input value={testMethod} onChange={event => setTestMethod(event.target.value)} maxLength={2000} placeholder="How will the customer determine pass or fail?" />
              </label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 11, margin: "8px 0" }}>
                <input type="checkbox" checked={criterionAgreed} onChange={event => setCriterionAgreed(event.target.checked)} />
                I explicitly agree to this acceptance criterion and its measurable test method.
              </label>
              <button className="button button-small" type="button" disabled={busy || !criterionText.trim() || !testMethod.trim()} onClick={() => void submitCriterion()}>Add criterion</button>
              {criteriaCount > 0 && <ul style={{ margin: "10px 0", paddingLeft: 18, fontSize: 11 }}>{criteria.data?.map(item => <li key={item.id}>{item.status} · {item.criterionText} <span style={{ color: "var(--muted)" }}>— {item.measurableTestMethod}</span></li>)}</ul>}
              <p className="status-text">{allCriteriaAgreed ? "All current criteria are agreed." : "Job creation remains blocked until every criterion is agreed."}</p>
            </div>

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <strong style={{ fontSize: 12 }}>2 · Requirements approval and job</strong>
              <p className="status-text">Request approval, then a different tenant OWNER or ADMIN must approve it before a job can be created.</p>
              <button className="button button-small" type="button" disabled={busy || !allCriteriaAgreed || approvalRows.some(item => item.approvalType === "REQUIREMENTS_SUBMISSION" && ["PENDING","APPROVED"].includes(item.status))} onClick={() => void request("REQUIREMENTS_SUBMISSION")}>Request requirements approval</button>
              <button className="button button-small" type="button" disabled={busy || !allCriteriaAgreed || !requirementsApproval} onClick={() => createJob.mutate({ problemId: selectedProblemId })}>Create solution job</button>
              {jobs.data?.map(item => <p className="status-text" key={item.id}>Job {item.id} · {item.state}</p>)}
            </div>

            {selectedJobId && (
              <>
                <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                  <strong style={{ fontSize: 12 }}>3 · Generate the JIT artifact</strong>
                  <p className="status-text">Generation requires a separate, one-use approval scoped to this tenant, problem, and job.</p>
                  <button className="button button-small" type="button" disabled={busy || Boolean(generationApproval) || Boolean(latestArtifact) || approvalRows.some(item => item.approvalType === "ARTIFACT_GENERATION" && item.jobId === selectedJobId && item.status === "PENDING")} onClick={() => void request("ARTIFACT_GENERATION")}>Request artifact-generation approval</button>
                  <button className="button button-small" type="button" disabled={busy || !generationApproval || Boolean(latestArtifact)} onClick={() => generate.mutate({ problemId: selectedProblemId, jobId: selectedJobId })}>Generate and persist JIT artifact</button>
                  {artifacts.data?.map(item => <p className="status-text" key={item.id}>Artifact {item.artifactId} · SHA-256 {item.sha256} · {item.generationStatus}</p>)}
                  {artifact.data && <details style={{ marginTop: 8 }}><summary className="status-text">Inspect exact persisted JIT source</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 280, overflow: "auto", fontSize: 10 }}>{artifact.data.source}</pre></details>}
                </div>

                {selectedDigest && (
                  <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                    <strong style={{ fontSize: 12 }}>4 · Execute exact persisted artifact</strong>
                    <p className="status-text">This is a restricted generated-validator contract check in the Kinetic service process. It is not an isolated production runtime or independent verifier.</p>
                    <button className="button button-small" type="button" disabled={busy || Boolean(executionApproval) || approvalRows.some(item => item.approvalType === "SANDBOX_EXECUTION" && item.jobId === selectedJobId && item.artifactDigest?.toLowerCase() === selectedDigest.toLowerCase() && item.status === "PENDING")} onClick={() => void request("SANDBOX_EXECUTION")}>Request exact-digest execution approval</button>
                    <label style={{ display: "grid", gap: 6, fontSize: 11, marginTop: 8 }}>Synthetic validator test record (JSON)
                      <textarea rows={6} value={recordJson} onChange={event => setRecordJson(event.target.value)} />
                    </label>
                    <p className="status-text">The sample fields only exercise the generated validator contract; they are not the customer's agreed acceptance tests.</p>
                    <button className="button button-small" type="button" disabled={busy || !executionApproval || !selectedDigest} onClick={() => void runValidator()}><Play size={12} /> Execute exact artifact</button>
                    {testRuns.data?.map(run => <p className="status-text" key={run.id}>Test {run.id} · {run.testType} · {run.result} · digest {run.artifactDigest}</p>)}
                  </div>
                )}
              </>
            )}

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <strong style={{ fontSize: 12 }}>Pending and recorded approvals</strong>
              {approvalsByScope.map(item => (
                <div key={item.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11 }}>{item.approvalType} · {item.status}</div>
                    <div className="status-text">Approval {item.id} · requester {item.requestedBy} · job {item.jobId ?? "none"} · digest {item.artifactDigest ?? "none"}</div>
                  </div>
                  {canReview && identity.data?.userId !== undefined && identity.data.userId !== item.requestedBy && item.status === "PENDING" && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button className="button button-small" type="button" disabled={busy} onClick={() => decideApproval.mutate({ id: item.id, decision: "APPROVED", reason: "Approved for this exact scoped operation." })}>Approve</button>
                      <button className="button button-small" type="button" disabled={busy} onClick={() => decideApproval.mutate({ id: item.id, decision: "REJECTED", reason: "Rejected by tenant reviewer." })}>Reject</button>
                    </div>
                  )}
                  {item.status === "PENDING" && identity.data?.userId === item.requestedBy && <span className="status-text">Requester cannot self-approve</span>}
                </div>
              ))}
            </div>
          </>
        )}
        {error && <p className="status-text status-blocked" role="alert">{error}</p>}
        {errors.map((item, index) => <p key={index} className="status-text status-blocked" role="alert">{item?.message}</p>)}
        {message && <p className="status-text" role="status">{message}</p>}
        <div className="terminal-boundary-note" style={{ marginTop: 10 }}>
          <AlertCircle size={15} />
          <p>Even a validator PASS does not mark the artifact built, functionally tested against agreed criteria, runtime verified, independently assessed, or approved for delivery. Purchase and production release stay blocked.</p>
        </div>
      </div>
    </section>
  );
}
