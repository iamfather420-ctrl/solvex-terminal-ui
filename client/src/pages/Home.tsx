import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, Archive, ArrowUpRight, Bot, Check, ChevronDown, CircleStop, Command, Database, FileCode2, FolderGit2, GitBranch, Laptop2, LockKeyhole, Menu, Mic, MicOff, MonitorPlay, Pause, Play, Plus, Radio, ShieldCheck, SquareTerminal, StopCircle, Terminal, UserRound, Volume2, VolumeX, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { SolvexProblemIntake } from "@/components/SolvexProblemIntake";

type SpeechRecognitionResultLike = { 0: { transcript: string } };
type SpeechRecognitionEventLike = Event & { results: ArrayLike<SpeechRecognitionResultLike> };
type SpeechRecognitionLike = { continuous: boolean; interimResults: boolean; lang: string; start: () => void; stop: () => void; onresult: ((event: SpeechRecognitionEventLike) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type State = "live" | "configured" | "waiting" | "blocked";
const stateText: Record<State, string> = { live: "LIVE", configured: "READY", waiting: "WAITING", blocked: "BLOCKED" };

function StateDot({ state }: { state: State }) {
  return <span className={`signal-dot signal-${state}`} aria-label={state} />;
}

function Panel({ children, className = "", id }: { children: React.ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`panel ${className}`}>{children}</section>;
}

function Capability({ icon: Icon, label, state, detail }: { icon: typeof Radio; label: string; state: State; detail: string }) {
  return <div className="capability-row"><div className="capability-icon"><Icon size={15} /></div><div className="capability-copy"><div className="row-between"><span>{label}</span><span className={`status-text status-${state}`}>{stateText[state]}</span></div><p>{detail}</p></div><StateDot state={state} /></div>;
}

export default function Home() {
  const auth = useAuth();
  const statusQuery = trpc.workspace.publicStatus.useQuery();
  const snapshotQuery = trpc.workspace.snapshot.useQuery(undefined, { enabled: auth.isAuthenticated, refetchInterval: auth.isAuthenticated ? 3000 : false });
  const requestCommand = trpc.terminal.request.useMutation({ onSuccess: result => { toast.success(result.status === "awaiting_approval" ? "Approval request created" : "Command queued"); snapshotQuery.refetch(); setCommand(""); }, onError: error => toast.error(error.message) });
  const interrupt = trpc.terminal.interrupt.useMutation({ onSuccess: () => { toast.success("Interrupt sent"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const createProject = trpc.workspace.createProject.useMutation({ onSuccess: () => { toast.success("Project registered"); snapshotQuery.refetch(); setProjectName(""); }, onError: error => toast.error(error.message) });
  const approvalDecision = trpc.approvals.decide.useMutation({ onSuccess: result => { if (result.success) toast.success("Approval decision recorded"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const createSession = trpc.workspace.createSession.useMutation({ onSuccess: () => { toast.success("Shared session opened"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const pauseSession = trpc.workspace.pause.useMutation({ onSuccess: () => { toast.success("Session paused"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const resumeSession = trpc.workspace.resume.useMutation({ onSuccess: () => { toast.success("Session resumed"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const takeControlSession = trpc.workspace.takeControl.useMutation({ onSuccess: () => { toast.success("Human control active"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const handBackSession = trpc.workspace.handBack.useMutation({ onSuccess: () => { toast.success("Control handed back to agent"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const stopSession = trpc.workspace.stop.useMutation({ onSuccess: () => { toast.success("Session stopped"); snapshotQuery.refetch(); }, onError: error => toast.error(error.message) });
  const [command, setCommand] = useState("");
  const [projectName, setProjectName] = useState("");
  const [question, setQuestion] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [activeNav, setActiveNav] = useState("Workbench");
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [narrationPaused, setNarrationPaused] = useState(false);
  const [listening, setListening] = useState(false);
  const [liveOutput, setLiveOutput] = useState("");
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [narrationLog, setNarrationLog] = useState<string[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const narratedEventsRef = useRef(new Set<string>());
  const statuses = statusQuery.data?.statuses;
  const activeProject = snapshotQuery.data?.projects?.[0];
  const activeCommand = snapshotQuery.data?.commands?.[0];
  const activity = snapshotQuery.data?.activity ?? [];
  const approvals = snapshotQuery.data?.approvals?.filter(item => item.status === "pending") ?? [];
  const evidence = snapshotQuery.data?.evidence ?? [];
  const activeSession = snapshotQuery.data?.sessions?.[0];
  const commandHint = useMemo(() => command ? "Press Enter to request execution" : "Type a command to request execution", [command]);

  const announce = (text: string, key?: string) => {
    if (key && narratedEventsRef.current.has(key)) return;
    if (key) narratedEventsRef.current.add(key);
    setNarrationLog(previous => [text, ...previous].slice(0, 5));
    if (!narrationEnabled || narrationPaused || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  };

  useEffect(() => {
    if (!auth.isAuthenticated || !activeCommand?.id) return;
    setLiveOutput(activeCommand.output ?? "");
    setLiveStatus(activeCommand.status);
    const stream = new EventSource(`/api/terminal/stream/${activeCommand.id}`);
    const onSnapshot = (event: MessageEvent<string>) => {
      const data = JSON.parse(event.data) as { output?: string; status?: string };
      setLiveOutput(data.output ?? "");
      setLiveStatus(data.status ?? null);
    };
    const onOutput = (event: MessageEvent<string>) => {
      const data = JSON.parse(event.data) as { chunk?: string };
      setLiveOutput(previous => previous + (data.chunk ?? ""));
    };
    const onStatus = (event: MessageEvent<string>) => {
      const data = JSON.parse(event.data) as { status?: string; exitCode?: number | null };
      const status = data.status ?? "unknown";
      setLiveStatus(status);
      if (status === "running") announce(`I started the command: ${activeCommand.command}.`, `${activeCommand.id}:running`);
      if (status === "completed") announce(`The command completed successfully.`, `${activeCommand.id}:completed`);
      if (status === "failed") announce(`The command failed${data.exitCode === null || data.exitCode === undefined ? "." : ` with exit code ${data.exitCode}.`}`, `${activeCommand.id}:failed`);
      if (status === "stopped") announce("The command was interrupted. Human control is available.", `${activeCommand.id}:stopped`);
      if (status === "paused") announce("The session is paused. Agent actions are suspended.", `${activeCommand.id}:paused`);
      if (status === "resumed") announce("The session has resumed.", `${activeCommand.id}:resumed`);
      snapshotQuery.refetch();
    };
    stream.addEventListener("snapshot", onSnapshot as EventListener);
    stream.addEventListener("output", onOutput as EventListener);
    stream.addEventListener("status", onStatus as EventListener);
    stream.onerror = () => stream.close();
    return () => stream.close();
  }, [activeCommand?.id, auth.isAuthenticated]);

  const toggleListening = () => {
    if (listening) { recognitionRef.current?.stop(); setListening(false); return; }
    const Recognition = (window as Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor }).SpeechRecognition
      ?? (window as Window & { webkitSpeechRecognition?: SpeechRecognitionConstructor }).webkitSpeechRecognition;
    if (!Recognition) return toast.info("Voice input is not supported in this browser. Use the text field instead.");
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";
    recognition.onresult = event => setQuestion(event.results[0]?.[0]?.transcript ?? "");
    recognition.onend = () => setListening(false);
    recognition.onerror = () => { setListening(false); toast.error("Voice input was not available"); };
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const askAgent = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const instruction = question.trim();
    if (!instruction) return;
    if (!auth.isAuthenticated) return startLogin();
    setAgentBusy(true);
    try {
      const response = await fetch("/api/agent/run", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ instruction }) });
      const payload = await response.json() as { response?: { choices?: Array<{ message?: { content?: string } }> }; error?: string; detail?: string };
      if (!response.ok) throw new Error(payload.detail ?? payload.error ?? "Agent request failed");
      const answer = payload.response?.choices?.[0]?.message?.content?.trim() ?? "The agent returned no text response.";
      setQuestion("");
      announce(answer);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Agent request failed"); }
    finally { setAgentBusy(false); }
  };

  const navigateTo = (label: string, targetId: string) => {
    setActiveNav(label);
    document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setNavOpen(false);
  };

  const stopActiveCommand = () => {
    if (!auth.isAuthenticated) return startLogin();
    if (!activeCommand || activeCommand.status !== "running") return toast.info("No command is currently running");
    interrupt.mutate({ id: activeCommand.id });
  };

  const takeManualControl = () => {
    if (!auth.isAuthenticated) return startLogin();
    if (!activeSession) {
      if (activeProject) createSession.mutate({ projectId: activeProject.id });
      return;
    }
    if (activeSession.status === "manual") return handBackSession.mutate({ id: activeSession.id });
    takeControlSession.mutate({ id: activeSession.id });
  };

  const toggleSessionPause = () => {
    if (!auth.isAuthenticated) return startLogin();
    if (!activeSession) return toast.info("Open a shared session before pausing agent actions");
    if (activeSession.status === "paused") return resumeSession.mutate({ id: activeSession.id });
    if (activeSession.status === "manual" || activeSession.status === "stopped") return toast.info("Hand back control or open a new session first");
    pauseSession.mutate({ id: activeSession.id });
  };

  const stopSharedSession = () => {
    if (!auth.isAuthenticated) return startLogin();
    if (!activeSession) return toast.info("No shared session is active");
    stopSession.mutate({ id: activeSession.id });
  };

  const openSession = () => {
    if (!auth.isAuthenticated) return startLogin();
    if (!activeProject) return toast.info("Register a project before opening a shared session");
    if (activeSession) return toast.info("A shared session is already available");
    createSession.mutate({ projectId: activeProject.id });
  };

  const decideApproval = (id: string, decision: "approved" | "rejected") => {
    if (!auth.isAuthenticated) return startLogin();
    approvalDecision.mutate({ id, decision });
  };

  const runCommand = (event: React.FormEvent) => {
    event.preventDefault();
    if (!auth.isAuthenticated) return toast.info("Sign in to operate a workspace");
    if (!activeProject) return toast.info("Register a project before requesting a command");
    requestCommand.mutate({ projectId: activeProject.id, sessionId: activeSession?.id, command, cwd: "." });
  };

  return <div className="workspace-shell">
    <header className="topbar">
      <div className="brand-lockup"><button className="mobile-menu" onClick={() => setNavOpen(!navOpen)} aria-label="Toggle navigation"><Menu size={18} /></button><div className="brand-mark"><span />/</div><div><div className="brand-name">uarefake <span>/</span> solvex terminal</div><div className="brand-sub">operational human + agent control room</div></div></div>
      <div className="topbar-center"><span className="live-pip" /> <span>{statuses?.runner.state === "live" ? "RUNNER CONNECTED" : "CONTROL PLANE ONLINE"}</span><span className="topbar-divider" /><span className="mono muted">session / {auth.isAuthenticated ? "authenticated" : "observer"}</span></div>
      <div className="topbar-actions">{auth.user ? <div className="user-chip"><span className="avatar">{(auth.user.name || "U").slice(0, 1).toUpperCase()}</span><span className="hide-mobile">{auth.user.name || auth.user.email}</span></div> : <button className="button button-primary button-small" onClick={() => startLogin()}><LockKeyhole size={14} /> Sign in</button>}</div>
    </header>

      <div className={`workspace-body ${navOpen ? "nav-open" : ""}`}>
        <aside className="left-rail">
        <div className="rail-section-label">WORKSPACE</div>
        <div className="project-picker"><div className="project-glyph"><FolderGit2 size={15} /></div><div className="project-copy"><strong>{activeProject?.name ?? "No project attached"}</strong><span>{activeProject ? activeProject.branch : "Register a workspace"}</span></div><ChevronDown size={14} className="muted" /></div>
        <nav className="rail-nav"><button className={`rail-nav-item ${activeNav === "Workbench" ? "active" : ""}`} onClick={() => navigateTo("Workbench", "terminal-panel")} aria-pressed={activeNav === "Workbench"}><SquareTerminal size={16} /> Workbench <span>01</span></button><button className={`rail-nav-item ${activeNav === "Activity" ? "active" : ""}`} onClick={() => navigateTo("Activity", "activity-module")} aria-pressed={activeNav === "Activity"}><Activity size={16} /> Activity <span>{activity.length || "—"}</span></button><button className={`rail-nav-item ${activeNav === "Approvals" ? "active" : ""}`} onClick={() => navigateTo("Approvals", "approvals-module")} aria-pressed={activeNav === "Approvals"}><ShieldCheck size={16} /> Approvals <span className={approvals.length ? "count-hot" : ""}>{approvals.length || "—"}</span></button><button className={`rail-nav-item ${activeNav === "Evidence" ? "active" : ""}`} onClick={() => navigateTo("Evidence", "evidence-module")} aria-pressed={activeNav === "Evidence"}><Archive size={16} /> Evidence <span>{evidence.length || "—"}</span></button></nav>
        <div className="rail-divider" />
        <div className="rail-section-label">CAPABILITIES</div>
        <div className="capability-list"><Capability icon={Laptop2} label="Workspace runner" state={statuses?.runner.state as State ?? "waiting"} detail={statuses?.runner.detail ?? "Checking runner…"} /><Capability icon={Database} label="Persistent records" state="live" detail="Projects, approvals, and activity" /><Capability icon={MonitorPlay} label="Browser adapter" state="blocked" detail="Authorized runner required" /><Capability icon={GitBranch} label="GitHub access" state="waiting" detail="Credential not connected" /><Capability icon={Bot} label="Agent bridges" state={statuses?.mcp.state === "configured" || statuses?.openai.state === "configured" ? "configured" : "waiting"} detail="MCP and API kept separate" /></div>
        <div className="rail-footer"><div className="footer-rule" /><p>Nothing runs here unless the workspace can prove where it runs.</p><span className="mono tiny">v0.1 · CONTROL PLANE</span></div>
      </aside>

      <main className="main-workbench">
        <div className="page-heading"><div><div className="eyebrow"><Radio size={12} /> LIVE SOLVEX TERMINAL</div><h1>Operate SOLVEX.<br /><em>Keep the human in the loop.</em></h1><p className="lede">Run authorized problem workflows, approvals, verification, and evidence in one transparent room.</p></div><div className="heading-actions"><button className="button button-quiet hide-mobile" onClick={() => toast.info("File browser requires an attached authorized runner")}><FileCode2 size={14} /> Open files</button><button className="button button-quiet" onClick={() => setShowProjectForm(!showProjectForm)}><Plus size={14} /> Project</button></div></div>
        {showProjectForm && <div className="inline-form"><input value={projectName} onChange={e => setProjectName(e.target.value)} placeholder="Project name" autoFocus /><button className="button button-primary" disabled={!projectName || createProject.isPending} onClick={() => createProject.mutate({ name: projectName })}>Register</button><button className="icon-button" onClick={() => setShowProjectForm(false)}><X size={16} /></button></div>}

        <div className="signal-line"><div><span className="signal-line-label">CONTROL PLANE</span><StateDot state="live" /><span>database persisted</span></div><div><span className="signal-line-label">RUNNER</span><StateDot state={statuses?.runner.state as State ?? "waiting"} /><span>{statuses?.runner.state === "live" ? "ready for commands" : "awaiting attachment"}</span></div><div><span className="signal-line-label">HUMAN GATE</span><StateDot state="live" /><span>approval required</span></div></div>

        <SolvexProblemIntake isAdmin={auth.user?.role === "admin"} />

        <Panel id="terminal-panel" className="terminal-panel"><div className="panel-topline"><div className="panel-title"><span className="panel-index">01</span><Terminal size={16} /><span>TERMINAL / SOLVEX WORKBENCH</span></div><div className="panel-actions"><span className="mono tiny muted">cwd: {activeProject?.rootPath ?? "not configured"}</span>{(liveStatus ?? activeCommand?.status) === "running" && <button className="button button-danger button-small" onClick={stopActiveCommand}><StopCircle size={13} /> Stop</button>}</div></div><div className="terminal-body"><div className="terminal-empty"><div className="terminal-cursor"><span>›</span></div><div><strong>{statuses?.runner.state === "live" ? "Runner ready." : "Awaiting an authorized runner."}</strong><p>{statuses?.runner.state === "live" ? "Authorized commands will execute inside the configured root and stream here." : "No terminal output is simulated. Attach WORKSPACE_ROOT to enable real execution."}</p></div></div>{activeCommand && <div className="last-command"><div className="command-row"><span className="prompt">$</span><span>{activeCommand.command}</span><span className={`command-status status-${liveStatus ?? activeCommand.status}`}>{liveStatus ?? activeCommand.status}</span></div>{liveOutput && <pre>{liveOutput}</pre>}</div>}</div><form className="terminal-input-row" onSubmit={runCommand}><span className="prompt">$</span><input value={command} onChange={e => setCommand(e.target.value)} placeholder="request an authorized SOLVEX operation…" disabled={!auth.isAuthenticated || requestCommand.isPending} /><span className="command-hint hide-mobile">{commandHint}</span><button className="send-command" disabled={!command || !auth.isAuthenticated || requestCommand.isPending} aria-label="Request command"><ArrowUpRight size={16} /></button></form></Panel>

        <div className="lower-grid"><Panel id="browser-panel"><div className="panel-topline"><div className="panel-title"><span className="panel-index">02</span><MonitorPlay size={16} /><span>BROWSER PREVIEW</span></div><span className="status-text status-blocked">NOT ATTACHED</span></div><div className="browser-preview"><div className="browser-chrome"><span /><span /><span /><div className="browser-address mono">preview / waiting for browser adapter</div></div><div className="browser-empty"><MonitorPlay size={24} /><strong>Actual app preview will appear here.</strong><p>Browser interaction, screenshots, and network inspection unlock after an authorized runner connects.</p></div></div></Panel><Panel id="bridges-panel"><div className="panel-topline"><div className="panel-title"><span className="panel-index">03</span><Zap size={16} /><span>AGENT BRIDGES</span></div><span className="mono tiny muted">kept distinct</span></div><div className="bridge-list"><div className="bridge-row"><div className="bridge-icon"><Command size={15} /></div><div><strong>Remote MCP</strong><p>Compatible clients only · {statuses?.mcp.state === "configured" ? "configured" : "not configured"}</p></div><StateDot state={statuses?.mcp.state === "configured" ? "configured" : "waiting"} /></div><div className="bridge-row"><div className="bridge-icon"><Bot size={15} /></div><div><strong>OpenAI API agent</strong><p>Independent path · {statuses?.openai.state === "configured" ? "configured" : "not configured"}</p></div><StateDot state={statuses?.openai.state === "configured" ? "configured" : "waiting"} /></div><div className="bridge-note"><AlertTriangle size={14} /> Android ChatGPT does not auto-attach to MCP.</div></div></Panel></div>
      </main>

      <aside className="right-rail"><div className="right-heading"><div><div className="eyebrow">OBSERVABILITY</div><h2>Control room</h2></div><button className="icon-button" onClick={() => toast.info("Control room is live; use the navigation to jump between modules")} aria-label="Control room options"><MoreDots /></button></div><Panel className="session-card"><div className="session-card-top"><div className="session-orb"><Radio size={17} /></div><div><span className="eyebrow">SESSION</span><strong>{activeSession ? "Shared live session" : auth.isAuthenticated ? "Human observer" : "Read-only observer"}</strong></div></div><div className="session-meta"><span>STATE</span><strong>{activeSession ? activeSession.status.toUpperCase() : statuses?.runner.state === "live" ? "RUNNER READY" : "WAITING FOR RUNNER"}</strong></div><div className="session-meta"><span>CONTROL</span><strong>{activeSession?.status === "manual" ? "HUMAN CONTROL" : activeSession?.status === "paused" ? "AGENT PAUSED" : "Human approval required"}</strong></div><div className="session-card-actions"><button className="button button-outline full-width" onClick={activeSession ? toggleSessionPause : openSession}>{activeSession ? activeSession.status === "paused" ? <><Play size={14} /> Resume agent</> : <><Pause size={14} /> Pause agent</> : <><Play size={14} /> Start shared session</>}</button><button className="button button-outline full-width" onClick={takeManualControl}>{auth.isAuthenticated ? activeSession?.status === "manual" ? <><UserRound size={14} /> Hand back to agent</> : <><UserRound size={14} /> Take manual control</> : <><LockKeyhole size={14} /> Sign in to control</>}</button>{activeSession && <button className="button button-danger full-width" onClick={stopSharedSession}><StopCircle size={14} /> Stop session</button>}</div></Panel><Panel className="voice-card"><div className="panel-topline"><div className="panel-title"><Volume2 size={16} /><span>LIVE VOICE</span></div><span className={`status-text ${narrationEnabled ? "status-live" : "status-waiting"}`}>{narrationEnabled ? "ON" : "MUTED"}</span></div><div className="voice-controls"><button className="button button-small" onClick={() => setNarrationEnabled(value => !value)}>{narrationEnabled ? <><VolumeX size={13} /> Mute</> : <><Volume2 size={13} /> Narrate</>}</button><button className="button button-small" onClick={() => { setNarrationPaused(value => !value); if (!narrationPaused) window.speechSynthesis?.pause(); else window.speechSynthesis?.resume(); }}>{narrationPaused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}</button><button className={`button button-small ${listening ? "button-primary" : ""}`} onClick={toggleListening}>{listening ? <><MicOff size={13} /> Stop listening</> : <><Mic size={13} /> Ask by voice</>}</button></div><form className="voice-question" onSubmit={askAgent}><input value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask the AI about this session…" disabled={agentBusy} /><button className="send-command" disabled={!question.trim() || agentBusy} aria-label="Ask the AI"><ArrowUpRight size={15} /></button></form>{narrationLog.length > 0 && <div className="narration-log">{narrationLog.map((item, index) => <p key={`${item}-${index}`}>{item}</p>)}</div>}</Panel><div id="activity-module" className="rail-module"><div className="module-heading"><span>ACTIVITY STREAM</span><span className="live-label"><span className="live-pip" /> LIVE</span></div><div className="activity-list">{activity.length ? activity.slice(0, 6).map(item => <div className="activity-item" key={item.id}><div className={`activity-icon activity-${item.kind}`}><Check size={12} /></div><div><strong>{item.title}</strong><p>{item.detail || "No detail"}</p><span className="mono tiny muted">{new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span></div></div>) : <div className="empty-module"><Activity size={18} /><p>Activity will appear here after a real session action.</p></div>}</div></div><div id="approvals-module" className="rail-module"><div className="module-heading"><span>APPROVAL QUEUE</span><span className="queue-count">{approvals.length}</span></div>{approvals.length ? approvals.map(item => <div className="approval-item" key={item.id}><div className="approval-copy"><span className="status-text status-configured">HUMAN GATE</span><strong>{item.summary}</strong><p>Destructive command awaiting explicit approval.</p></div><div className="approval-actions"><button className="button button-primary button-small" onClick={() => decideApproval(item.id, "approved")} disabled={approvalDecision.isPending}><Check size={13} /> Approve</button><button className="button button-quiet button-small" onClick={() => decideApproval(item.id, "rejected")} disabled={approvalDecision.isPending}>Reject</button></div></div>) : <div className="empty-module"><ShieldCheck size={18} /><p>No pending approvals. Destructive actions stop here.</p></div>}</div><div id="evidence-module" className="rail-module evidence-module"><div className="module-heading"><span>EVIDENCE</span><span className="mono tiny muted">{evidence.length} RETAINED</span></div><div className="evidence-empty"><div className="evidence-grid"><span /><span /><span /><span /><span /><span /></div><p>{evidence.length ? `${evidence.length} evidence record${evidence.length === 1 ? "" : "s"} retained in the control plane.` : "Logs, screenshots, and test results will be retained from an attached runner."}</p></div></div></aside>
    </div>
    <footer className="mobile-actionbar"><button onClick={stopActiveCommand}><StopCircle size={15} /> Stop</button><button onClick={() => navigateTo("Approvals", "approvals-module")}><ShieldCheck size={15} /> Approvals</button><button onClick={takeManualControl}><UserRound size={15} /> Control</button></footer>
  </div>;
}

function MoreDots() { return <span className="more-dots"><i /><i /><i /></span>; }
