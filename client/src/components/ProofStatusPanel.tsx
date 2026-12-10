import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Circle, ShieldAlert } from "lucide-react";
import { trpc } from "@/lib/trpc";

const stages = [
  ["GENERATED", "Generated", "An artifact exists with a recorded identity."],
  ["BUILT", "Built", "The identified artifact passed its build step."],
  ["FUNCTIONALLY_TESTED", "Functionally tested", "Agreed tests have recorded results."],
  ["RUNTIME_VERIFIED", "Runtime verified", "The exact artifact digest ran in a bounded runtime."],
  ["INDEPENDENTLY_ASSESSED", "Independently assessed", "A separate verifier assessed evidence independent of the worker result."],
  ["APPROVED_FOR_DELIVERY", "Approved for delivery", "An authorized human accepted the evidence package."],
] as const;

export function ProofStatusPanel() {
  const [problemId, setProblemId] = useState("");
  const [engineProblemId, setEngineProblemId] = useState(() => {
    const candidate = new URLSearchParams(window.location.search).get("problemId") ?? "";
    return /^PRB-[a-f0-9]{24}$/.test(candidate) ? candidate : "";
  });
  const problems = trpc.proof.problems.list.useQuery(undefined, { retry: false });
  const jitSource = trpc.proof.jit.readSource.useQuery(
    { problemId: engineProblemId },
    { enabled: false, retry: false },
  );
  const selectedProblemId = problemId || problems.data?.[0]?.id || "";
  const status = trpc.proof.status.useQuery(
    { problemId: selectedProblemId },
    { enabled: Boolean(selectedProblemId), retry: false },
  );
  const latestByStage = useMemo(() => {
    const map = new Map<string, { id: string; state: string; source: string; actorId: number | null; linkedRecordId: string | null; createdAt: Date; evidenceAvailable: number; limitation: string | null }>();
    for (const event of status.data ?? []) {
      if (!map.has(event.stage)) map.set(event.stage, event);
    }
    return map;
  }, [status.data]);

  return (
    <section className="panel" aria-label="SOLVEX proof status" style={{ marginTop: 16 }}>
      <div className="panel-topline">
        <div className="panel-title"><ShieldAlert size={16} /><span>PROOF BEFORE PURCHASE</span></div>
        <span className="status-text status-blocked">PURCHASE GATE CLOSED</span>
      </div>
      <div style={{ padding: 16 }}>
        <p className="lede" style={{ marginBottom: 12 }}>
          Each proof stage is independent. Passing an earlier stage never implies a later stage passed.
        </p>
        {problems.isLoading && <p className="status-text">LOADING TENANT PROBLEMS…</p>}
        {problems.error && <p className="status-text status-blocked">Tenant-scoped proof intake is unavailable.</p>}
        {!problems.isLoading && !problems.error && (problems.data?.length ?? 0) === 0 && (
          <p className="status-text">NO CUSTOMER PROBLEMS RECORDED FOR THIS TENANT.</p>
        )}
        {(problems.data?.length ?? 0) > 0 && (
          <>
            <label style={{ display: "grid", gap: 6, fontSize: 11, color: "var(--muted)", marginBottom: 14 }}>
              Customer problem
              <select value={selectedProblemId} onChange={event => setProblemId(event.target.value)} style={{ background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9 }}>
                {problems.data?.map(problem => <option key={problem.id} value={problem.id}>{problem.id} · {problem.status}</option>)}
              </select>
            </label>
            {status.isLoading && <p className="status-text">LOADING PROOF RECORDS…</p>}
            {stages.map(([key, label, explanation]) => {
              const event = latestByStage.get(key);
              const passed = event?.state === "PASS";
              const failed = event?.state === "FAIL" || event?.state === "BLOCKED";
              return (
                <div key={key} style={{ display: "grid", gridTemplateColumns: "18px minmax(0,1fr)", gap: 9, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
                  <span style={{ color: passed ? "var(--lime)" : failed ? "var(--coral)" : "var(--dim)" }}>
                    {passed ? <CheckCircle2 size={15} /> : failed ? <AlertCircle size={15} /> : <Circle size={15} />}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong style={{ fontSize: 11 }}>{label}</strong>
                      <span className={passed ? "status-text status-live" : "status-text status-blocked"}>{event?.state ?? "NOT_STARTED"}</span>
                    </div>
                    <p style={{ color: "var(--muted)", fontSize: 10, margin: "4px 0" }}>{explanation}</p>
                    <p style={{ color: "var(--dim)", font: "9px 'IBM Plex Mono'", margin: 0, overflowWrap: "anywhere" }}>
                      {event ? `Record ${event.id} · linked ${event.linkedRecordId ?? "none"} · ${event.source} · actor ${event.actorId ?? "system"} · ${new Date(event.createdAt).toLocaleString()} · evidence ${event.evidenceAvailable ? "available" : "not recorded"}` : "No linked evidence record · timestamp not recorded · actor not recorded"}
                    </p>
                    {event?.limitation && <p style={{ color: "var(--amber)", fontSize: 10, margin: "5px 0 0" }}>Limitation: {event.limitation}</p>}
                    <p style={{ color: "var(--muted)", fontSize: 10, margin: "5px 0 0" }}>Next permitted action: {passed ? "Review the next stage prerequisites." : "Resolve the displayed blocker; no higher stage is implied."}</p>
                  </div>
                </div>
              );
            })}
            <div className="terminal-boundary-note" style={{ marginTop: 12 }}>
              <AlertCircle size={15} />
              <p>Purchase eligibility is not enabled by this display. Independent assessment and human delivery approval are not yet connected end to end.</p>
            </div>
            <div style={{ borderTop: "1px solid var(--line)", marginTop: 16, paddingTop: 16 }}>
              <strong style={{ fontSize: 11, letterSpacing: "0.08em" }}>RETRIEVE JIT SOURCE FROM KINETIC</strong>
              <p style={{ color: "var(--muted)", fontSize: 10, margin: "6px 0 10px" }}>
                Enter the engine problem reference shown in the .com submission receipt. Retrieval is tenant-scoped and server-authenticated; the service credential never reaches this browser.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 8 }}>
                <input
                  aria-label="Kinetic engine problem reference"
                  value={engineProblemId}
                  onChange={event => setEngineProblemId(event.target.value.trim())}
                  placeholder="PRB- followed by 24 hexadecimal characters"
                  spellCheck={false}
                  style={{ minWidth: 0, background: "var(--ink)", color: "var(--text)", border: "1px solid var(--line-strong)", borderRadius: 5, padding: 9, font: "10px 'IBM Plex Mono'" }}
                />
                <button
                  type="button"
                  disabled={!/^PRB-[a-f0-9]{24}$/.test(engineProblemId) || jitSource.isFetching}
                  onClick={() => { void jitSource.refetch(); }}
                  style={{ border: "1px solid var(--line-strong)", borderRadius: 5, padding: "8px 12px", background: "var(--panel)", color: "var(--text)", fontSize: 10, cursor: "pointer", opacity: !/^PRB-[a-f0-9]{24}$/.test(engineProblemId) || jitSource.isFetching ? 0.5 : 1 }}
                >
                  {jitSource.isFetching ? "RETRIEVING…" : "RETRIEVE"}
                </button>
              </div>
              {jitSource.error && <p className="status-text status-blocked" role="alert">{jitSource.error.message}</p>}
              {jitSource.data && (
                <div style={{ marginTop: 12 }}>
                  <div className="terminal-boundary-note">
                    <AlertCircle size={15} />
                    <p>
                      Restricted validator source only · SHA-256 {jitSource.data.artifactSha256} · factual and independent verification UNVERIFIED · production NOT AUTHORIZED.
                    </p>
                  </div>
                  <pre style={{ maxHeight: 300, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "var(--ink)", border: "1px solid var(--line)", borderRadius: 5, padding: 12, color: "var(--text)", font: "10px 'IBM Plex Mono'" }}>
                    {jitSource.data.source}
                  </pre>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
