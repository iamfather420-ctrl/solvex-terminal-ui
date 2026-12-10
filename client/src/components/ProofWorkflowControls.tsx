import { useState } from "react";
import { AlertCircle, Play, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";

const sampleRecord = {
  observation: "synthetic sample",
  constraint: "synthetic sample",
  decision: "synthetic sample",
  evidenceReference: "synthetic sample",
  outcomeMeasure: "synthetic sample",
};

export function ProofWorkflowControls({ authenticated }: { authenticated: boolean }) {
  const utils = trpc.useUtils();
  const problems = trpc.proof.problems.list.useQuery(undefined, { enabled: authenticated, retry: false });
  const [problemId, setProblemId] = useState("");
  const selectedProblemId = problemId || problems.data?.[0]?.id || "";
  const criteria = trpc.proof.criteria.list.useQuery({ problemId: selectedProblemId }, { enabled: Boolean(authenticated && selectedProblemId), retry: false });
  const jobs = trpc.proof.jobs.list.useQuery({ problemId: selectedProblemId }, { enabled: Boolean(authenticated && selectedProblemId), retry: false });
  const [jobId, setJobId] = useState("");
  const selectedJobId = jobId || jobs.data?.[0]?.id || "";
  const artifacts = trpc.proof.artifacts.list.useQuery({ problemId: selectedProblemId, jobId: selectedJobId }, { enabled: Boolean(authenticated && selectedProblemId && selectedJobId), retry: false });
  const latestArtifact = artifacts.data?.[0];
  const [artifactDigest, setArtifactDigest] = useState("");
  const selectedDigest = artifactDigest || latestArtifact?.sha256 || "";
  const testRuns = trpc.proof.testRuns.list.useQuery({ problemId: selectedProblemId, jobId: selectedJobId }, { enabled: Boolean(authenticated && selectedProblemId && selectedJobId), retry: false });
  const [criterionText, setCriterionText] = useState("");
  const [testMethod, setTestMethod] = useState("");
  const [criterionAgreed, setCriterionAgreed] = useState(false);
  const [recordJson, setRecordJson] = useState(JSON.stringify(sampleRecord, null, 2));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const allCriteriaAgreed = Boolean(criteria.data?.length && criteria.data.every(item => item.status === "AGREED" && item.agreedByActorId));
  const invalidate = async () => Promise.all([
    utils.proof.criteria.list.invalidate(), utils.proof.jobs.list.invalidate(),
    utils.proof.artifacts.list.invalidate(), utils.proof.testRuns.list.invalidate(),
    utils.proof.status.invalidate(),
  ]);
  const addCriterion = trpc.proof.criteria.add.useMutation({ onSuccess: invalidate });
  const createJob = trpc.proof.jobs.create.useMutation({ onSuccess: async result => {
    setJobId(result.jobId); setArtifactDigest(""); await invalidate();
    setMessage(`Candidate job ${result.jobId} created. Production release remains blocked.`);
  }});
  const generate = trpc.proof.jobs.generate.useMutation({ onSuccess: async result => {
    setArtifactDigest(result.sha256); await invalidate();
    setMessage(`JIT candidate generated and SHA-256 checked: ${result.sha256}. Source remains server-side.`);
  }});
  const execute = trpc.proof.testRuns.executeValidator.useMutation({ onSuccess: async result => {
    await invalidate();
    setMessage(`Bounded validator result: ${result.result}. This is not production runtime verification or independent factual verification.`);
  }});
  const busy = addCriterion.isPending || createJob.isPending || generate.isPending || execute.isPending;
  const errors = [problems.error, criteria.error, jobs.error, artifacts.error, testRuns.error, addCriterion.error, createJob.error, generate.error, execute.error].filter(Boolean);
  const hasJob = Boolean(selectedJobId);
  const hasArtifact = Boolean(selectedDigest);
  const submitCriterion = async () => {
    setError(""); setMessage("");
    if (!selectedProblemId || !criterionText.trim() || !testMethod.trim()) return;
    try {
      await addCriterion.mutateAsync({ problemId: selectedProblemId, criterionText: criterionText.trim(), measurableTestMethod: testMethod.trim(), agreed: criterionAgreed });
      setCriterionText(""); setTestMethod(""); setCriterionAgreed(false);
      setMessage("Acceptance criterion recorded. It is agreed only when the explicit agreement box is selected.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Criterion could not be saved."); }
  };
  const runValidator = async () => {
    setError(""); setMessage("");
    try {
      const record = JSON.parse(recordJson) as Record<string, string | number | boolean | null>;
      await execute.mutateAsync({ problemId: selectedProblemId, jobId: selectedJobId, artifactDigest: selectedDigest, record });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Validator input must be valid JSON."); }
  };
  return (
    <section className="panel" aria-label="SOLVEX proof workflow controls" style={{ marginTop: 16 }}>
      <div className="panel-topline">
        <div className="panel-title"><ShieldCheck size={16} /><span>PROOF WORKFLOW CONTROLS</span></div>
        <span className="status-text status-blocked">DELIVERY LOCKED</span>
      </div>
      <div style={{ padding: 16, display: "grid", gap: 14 }}>
        <p className="lede">Authenticated tenant members can create, generate, and run bounded pre-purchase candidates. These actions do not authorize production execution, independent verification, delivery, or payment.</p>
        {problems.isLoading && <p className="status-text">LOADING TENANT PROBLEMS…</p>}
        {problems.error && <p className="status-text status-blocked">Tenant proof records are unavailable or membership is not verified.</p>}
        {(problems.data?.length ?? 0) > 0 && (
          <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)" }}>
            Customer problem
            <select value={selectedProblemId} onChange={event => { setProblemId(event.target.value); setJobId(""); setArtifactDigest(""); }} style={{ background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9 }}>
              {problems.data?.map(problem => <option key={problem.id} value={problem.id}>{problem.id} · {problem.status}</option>)}
            </select>
          </label>
        )}
        {selectedProblemId && <>
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <strong style={{ fontSize: 12 }}>1 · Customer-agreed acceptance criteria</strong>
            <p className="status-text">Define measurable pass/fail criteria. Each criterion must be explicitly agreed before a candidate job can be created.</p>
            <label className="terminal-intake-form">Criterion text
              <input value={criterionText} onChange={event => setCriterionText(event.target.value)} maxLength={2000} placeholder="What must the solution demonstrably do?" />
            </label>
            <label className="terminal-intake-form">Measurable test method
              <input value={testMethod} onChange={event => setTestMethod(event.target.value)} maxLength={2000} placeholder="How will pass or fail be measured?" />
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 11, margin: "8px 0" }}>
              <input type="checkbox" checked={criterionAgreed} onChange={event => setCriterionAgreed(event.target.checked)} /> I agree to this acceptance criterion and its measurable test method.
            </label>
            <button className="button button-small" type="button" disabled={busy || !criterionText.trim() || !testMethod.trim()} onClick={() => void submitCriterion()}>Add criterion</button>
            {criteria.data?.map(item => <p className="status-text" key={item.id}>{item.status} · {item.criterionText} — {item.measurableTestMethod}</p>)}
            <p className="status-text">{allCriteriaAgreed ? "All current criteria are agreed." : "Candidate creation stays blocked until every criterion is agreed."}</p>
          </div>
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <strong style={{ fontSize: 12 }}>2 · Create candidate job</strong>
            <p className="status-text">No separate owner/admin approval is required for this bounded pre-purchase step.</p>
            <button className="button button-small" type="button" disabled={busy || !allCriteriaAgreed || hasJob} onClick={() => createJob.mutate({ problemId: selectedProblemId })}>Create candidate job</button>
            {jobs.data?.map(item => <p className="status-text" key={item.id}>Job {item.id} · {item.state}</p>)}
          </div>
          {hasJob && <>
            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <strong style={{ fontSize: 12 }}>3 · Generate JIT candidate</strong>
              <p className="status-text">Generation is tenant-scoped and requires customer-agreed measurable criteria. Generated source remains on the SOLVEX server.</p>
              <button className="button button-small" type="button" disabled={busy || Boolean(latestArtifact)} onClick={() => generate.mutate({ problemId: selectedProblemId, jobId: selectedJobId })}>Generate and persist JIT candidate</button>
              {artifacts.data?.map(item => <p className="status-text" key={item.id}>Artifact {item.artifactId} · SHA-256 {item.sha256} · {item.generationStatus}</p>)}
            </div>
            {hasArtifact && <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <strong style={{ fontSize: 12 }}>4 · Run bounded pre-purchase test</strong>
              <p className="status-text">Executes the exact persisted artifact by digest through the restricted Kinetic validator path. This is not an isolated production runtime or independent verifier.</p>
              <label style={{ display: "grid", gap: 6, fontSize: 11, marginTop: 8 }}>Synthetic validator test record (JSON)
                <textarea rows={6} value={recordJson} onChange={event => setRecordJson(event.target.value)} />
              </label>
              <p className="status-text">Sample fields exercise the generated validator contract only; they do not prove customer acceptance criteria.</p>
              <button className="button button-small" type="button" disabled={busy || !selectedDigest} onClick={() => void runValidator()}><Play size={12} /> Run candidate test</button>
              {testRuns.data?.map(run => <p className="status-text" key={run.id}>Test {run.id} · {run.testType} · {run.result} · digest {run.artifactDigest}</p>)}
            </div>}
          </>}
        </>}
        {error && <p className="status-text status-blocked" role="alert">{error}</p>}
        {errors.map((item, index) => <p key={index} className="status-text status-blocked" role="alert">{item?.message}</p>)}
        {message && <p className="status-text" role="status">{message}</p>}
        <div className="terminal-boundary-note" style={{ marginTop: 10 }}>
          <AlertCircle size={15} />
          <p>A validator PASS is only a bounded test result. It does not mean built, functionally tested against agreed criteria, runtime verified, independently assessed, or approved for delivery. Purchase and production release remain blocked.</p>
        </div>
      </div>
    </section>
  );
}
