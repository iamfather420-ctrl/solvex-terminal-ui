import { welcome as DAISY_WELCOME_IMAGE } from "@/lib/daisyPoseImages";
import { DaisyHologramGuide, type GuideView } from "@/components/DaisyHologramGuide";
import {
  WORKFLOW_TOUR,
  guideCommand,
  matchGuideTarget,
  readGuidePage,
  type GuideTarget,
} from "@/lib/daisyGuide";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Loader2, MessageCircle, Mic, Send } from "lucide-react";
import { attachAudioAnalyser, IDLE_VOCAL_FEATURES, type DaisyVocalFeatures } from "@/lib/daisyAudioLipSync";
import {
  DAISY_SESSION_PATH,
  DAISY_VOICE_UNAVAILABLE_LABEL,
  readCanonicalVoiceProfile,
  resolveCanonicalUtterance,
} from "@/lib/daisyVoice";

const DAISY_WELCOME = DAISY_WELCOME_IMAGE;

type DaisyMessage = { role: "user" | "assistant"; content: string; guide?: boolean };
type DaisyOsStatus = {
  osName: string;
  packageMode: string;
  activation: string;
  mmti: { mode: string; status: string; dockerAuthority: string; tracks: Array<{ track: string; queued: number; running: number }> };
  memory: { configured: boolean; status: string; durability: string };
  inference: { ready: boolean };
};
type SpeechResultLike = { 0?: { transcript?: string } };
type SpeechEventLike = { results: ArrayLike<SpeechResultLike> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function DaisyAssistant({ authenticated, onPrepareProblem }: { authenticated: boolean; onPrepareProblem?: (description: string) => void }) {
  const [messages, setMessages] = useState<DaisyMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [osStatus, setOsStatus] = useState<DaisyOsStatus | null>(null);
  const [osStatusError, setOsStatusError] = useState("");
  const [topologyStatus, setTopologyStatus] = useState("Daisy OS guidance is tenant-scoped and unverified; customer software execution remains in SOLVEX.");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const pendingTranscriptRef = useRef("");
  const releaseRequestedRef = useRef(false);
  const recognitionEndedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<ReturnType<typeof attachAudioAnalyser>>(null);
  const animationRef = useRef(0);
  const revokeAudioRef = useRef<(() => void) | null>(null);
  const [voiceState, setVoiceState] = useState("Checking canonical voice…");
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const [sessionState, setSessionState] = useState("Daisy session not connected");
  const [guideView, setGuideView] = useState<GuideView>({ target: null, caption: "", sequence: 0 });
  const [guideHidden, setGuideHidden] = useState(false);
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  const [guideOptions, setGuideOptions] = useState<{ id: string; title: string }[]>([]);
  const touringRef = useRef(false);
  const tourIndexRef = useRef<number | null>(null);
  const tourSteps = useRef<string[]>([]);
  const currentGuideRef = useRef<GuideTarget | null>(null);
  const guideSequence = useRef(0);
  const speechSequence = useRef(0);
  const [vocal, setVocal] = useState<DaisyVocalFeatures>(IDLE_VOCAL_FEATURES);

  useEffect(() => {
    if (!authenticated) {
      setOsStatus(null);
      setOsStatusError("");
      return;
    }
    let active = true;
    const loadStatus = async () => {
      try {
        const response = await fetch("/api/daisy/os/status", {
          credentials: "include", cache: "no-store", headers: { Accept: "application/json" },
        });
        const payload = await response.json() as { success?: boolean; status?: string; data?: DaisyOsStatus; message?: string; code?: string };
        if (!response.ok || payload.success !== true || payload.status !== "OK" || !payload.data) {
          throw new Error(payload.message || payload.code || ("Daisy OS status unavailable (HTTP " + response.status + ")."));
        }
        if (active) { setOsStatus(payload.data); setOsStatusError(""); }
      } catch (cause) {
        if (active) {
          setOsStatus(null);
          setOsStatusError(cause instanceof Error ? cause.message : "Daisy OS status could not be checked.");
        }
      }
    };
    void loadStatus();
    return () => { active = false; };
  }, [authenticated]);

  useEffect(() => {
    let active = true;
    void readCanonicalVoiceProfile().then(result => {
      if (!active) return;
      if (result.ok) {
        setVoiceState("Canonical profile F4. Speak is checked when Daisy replies.");
        setVoiceUnavailable(false);
      } else {
        setVoiceState(DAISY_VOICE_UNAVAILABLE_LABEL);
        setVoiceUnavailable(true);
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setSessionState("Sign in to open a Daisy session");
      return;
    }
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${protocol}://${window.location.host}${DAISY_SESSION_PATH}`);
    socket.addEventListener("open", () => setSessionState("Daisy session connecting…"));
    socket.addEventListener("message", (event) => {
      try {
        const payload = JSON.parse(String(event.data)) as { type?: string; sessionId?: string };
        if (payload.type === "session" && payload.sessionId) setSessionState("Daisy session connected");
      } catch {
        setSessionState("Daisy session returned an unreadable frame");
      }
    });
    socket.addEventListener("error", () => setSessionState("Daisy session unavailable"));
    socket.addEventListener("close", () => {
      setSessionState(current => current === "Daisy session connected" ? "Daisy session closed" : "Daisy session unavailable");
    });
    return () => { socket.close(); };
  }, [authenticated]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setGuideOptions(readGuidePage(authenticated).map(target => ({ id: target.id, title: target.title })));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authenticated]);

  const previousAuth = useRef(authenticated);
  useEffect(() => {
    if (previousAuth.current !== authenticated) {
      previousAuth.current = authenticated;
      clearGuide();
      stopCanonicalPlayback();
    }
    // Reset page-guide state when the session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated]);

  useEffect(() => () => {
    speechSequence.current += 1;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    analyserRef.current?.disconnect();
    audioRef.current?.pause();
    revokeAudioRef.current?.();
  }, []);

  const stopCanonicalPlayback = () => {
    speechSequence.current += 1;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    animationRef.current = 0;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    revokeAudioRef.current?.();
    revokeAudioRef.current = null;
    setVocal(IDLE_VOCAL_FEATURES);
  };

  const speakCanonical = async (text: string) => {
    stopCanonicalPlayback();
    const sequence = speechSequence.current;
    const resolved = await resolveCanonicalUtterance(text);
    if (sequence !== speechSequence.current) {
      if (resolved.kind === "canonical-audio") resolved.revoke();
      return;
    }
    if (resolved.kind !== "canonical-audio") {
      setVoiceUnavailable(true);
      setVoiceState(DAISY_VOICE_UNAVAILABLE_LABEL);
      return;
    }
    const audio = new Audio(resolved.audioUrl);
    audioRef.current = audio;
    revokeAudioRef.current = resolved.revoke;
    const analyser = attachAudioAnalyser(audio);
    analyserRef.current = analyser;
    const tick = () => {
      setVocal(analyser?.sample() ?? IDLE_VOCAL_FEATURES);
      if (!audio.paused && !audio.ended) animationRef.current = requestAnimationFrame(tick);
    };
    audio.addEventListener("ended", () => stopCanonicalPlayback());
    audio.addEventListener("error", () => {
      setVoiceUnavailable(true);
      setVoiceState(DAISY_VOICE_UNAVAILABLE_LABEL);
      stopCanonicalPlayback();
    });
    try {
      await analyser?.resume();
      await audio.play();
      setVoiceUnavailable(false);
      setVoiceState("Canonical Supertonic 3 F4");
      tick();
    } catch {
      setVoiceUnavailable(true);
      setVoiceState(DAISY_VOICE_UNAVAILABLE_LABEL);
      stopCanonicalPlayback();
    }
  };

  function appendGuide(text: string) {
    setMessages(current => [...current, { role: "assistant" as const, content: text, guide: true }].slice(-40));
  }

  function setTour(index: number | null) {
    touringRef.current = index !== null;
    tourIndexRef.current = index;
    setTourIndex(index);
  }

  function showTarget(target: GuideTarget, caption = target.explanation): string {
    currentGuideRef.current = target;
    guideSequence.current += 1;
    setGuideHidden(false);
    setGuideView({ target, caption, sequence: guideSequence.current });
    return caption;
  }

  function clearGuide() {
    currentGuideRef.current = null;
    guideSequence.current += 1;
    setTour(null);
    setGuideView({ target: null, caption: "", sequence: guideSequence.current });
  }

  function visitTourStep(index: number, targets: GuideTarget[]): string | null {
    if (index >= 0 && index < tourSteps.current.length) {
      const target = targets.find(item => item.id === tourSteps.current[index]);
      if (target) {
        setTour(index);
        const last = index === tourSteps.current.length - 1;
        const ending = last
          ? " This is the last step of the guide."
          : " Say “next step” when you are ready, or ask about any other section.";
        return showTarget(target, `Step ${index + 1} of ${tourSteps.current.length}: ${target.explanation}${ending}`);
      }
    }
    return null;
  }

  function applyGuide(prompt: string): { text: string; handled: boolean; localOnly: boolean } | null {
    const targets = readGuidePage(authenticated);
    const command = guideCommand(prompt, touringRef.current);
    const matched = matchGuideTarget(prompt, targets);

    if (command === "hide") {
      setGuideHidden(true);
      return { text: "The hologram is hidden. Use Show Daisy whenever you want me back.", handled: true, localOnly: true };
    }
    if (command === "show") {
      setGuideHidden(false);
      return { text: "I'm here. Ask me about any section of the terminal.", handled: true, localOnly: true };
    }
    if (command === "stop") {
      clearGuide();
      stopCanonicalPlayback();
      return { text: "The guided walkthrough has ended. Ask me whenever you need help.", handled: true, localOnly: true };
    }
    if (command === "repeat" && currentGuideRef.current) {
      const current = targets.find(target => target.id === currentGuideRef.current?.id);
      if (current) {
        const caption = guideView.caption || current.explanation;
        showTarget(current, caption);
        return { text: caption, handled: true, localOnly: true };
      }
    }
    if (command === "next" || command === "previous") {
      if (tourIndexRef.current !== null) {
        const next = tourIndexRef.current + (command === "next" ? 1 : -1);
        if (next < 0) return { text: "This is the first step of the guide.", handled: true, localOnly: true };
        if (next >= tourSteps.current.length) return { text: "This is the last step of the guide. Ask me about any section you want to revisit.", handled: true, localOnly: true };
        const text = visitTourStep(next, targets);
        if (text) return { text, handled: true, localOnly: true };
      } else if (command === "next") {
        const steps = WORKFLOW_TOUR.filter(id => targets.some(target => target.id === id));
        const currentIndex = steps.findIndex(id => id === currentGuideRef.current?.id);
        tourSteps.current = [...steps];
        const next = currentIndex >= 0 ? currentIndex + 1 : (authenticated ? 1 : 0);
        const text = visitTourStep(Math.min(next, steps.length - 1), targets);
        if (text) return { text, handled: true, localOnly: true };
      }
    }

    // A request about one named section takes precedence over a general tour.
    const genericTourMatch = matched && (matched.id === "intake" || matched.id === "overview" || matched.id === "progress")
      && !/\b(intake|progress|overview|problem|submit|constraints|documents)\b/i.test(prompt);
    if (command === "tour" && (!matched || genericTourMatch)) {
      tourSteps.current = WORKFLOW_TOUR.filter(id => targets.some(target => target.id === id) && !(authenticated && id === "signin"));
      const text = visitTourStep(0, targets);
      if (text) return { text, handled: true, localOnly: false };
    }

    if (matched) {
      setTour(null);
      return { text: showTarget(matched), handled: true, localOnly: false };
    }

    // Describe sections that exist only after sign-in or for a particular role.
    const unavailable: Array<[RegExp, string]> = [
      [/\b(constraints?|expected outcome|supporting documents?|upload|attachments?|problem title|problem description)\b/i, "That intake field is not currently available. The intake form appears after verified sign-in for a role that can submit problems."],
      [/\b(approv\w*|release controls|admin\w*|inquiry inbox)\b/i, "Approval and release controls are not available in your current session. Only authorized owners and administrators can see them."],
      [/\b(checksums?|provenance|verdict|price|pricing|acceptance criteria)\b/i, "That detail is not currently displayed. Sign in and select an available record to see its details."],
      [/\b(history|previous problems|my problems)\b/i, "Problem history is not currently displayed. It appears in problem intake after your tenant has recorded a problem."],
    ];
    const missing = unavailable.find(([pattern]) => pattern.test(prompt));
    if (missing) {
      clearGuide();
      const text = missing[1];
      if (!authenticated) {
        const signin = targets.find(target => target.id === "signin");
        if (signin) showTarget(signin, text);
      }
      setTour(null);
      return { text, handled: true, localOnly: false };
    }
    return null;
  }

  function runLocalGuide(prompt: string) {
    setMessages(current => [...current, { role: "user" as const, content: prompt }].slice(-40));
    const result = applyGuide(prompt);
    if (result) {
      appendGuide(result.text);
      if (authenticated && guideCommand(prompt, touringRef.current) !== "stop") void speakCanonical(result.text);
    }
  }

  async function sendMessage(value = input) {
    const prompt = value.trim();
    if (!prompt || sending) return;
    if (!authenticated) {
      const userMessage: DaisyMessage = { role: "user", content: prompt };
      setMessages(current => [...current, userMessage].slice(-40));
      setInput("");
      setError("");
      const result = applyGuide(prompt);
      appendGuide(result?.text ?? "I couldn't match that to a section of this terminal. Ask about sign-in, problem intake, testing, evidence, receipts, or verification, or say “walk me through the steps.” Sign in to use the Daisy AI conversation.");
      return;
    }
    const userMessage: DaisyMessage = { role: "user", content: prompt };
    setMessages((current) => [...current, userMessage].slice(-40));
    setInput("");
    setSending(true);
    setError("");
    const guide = applyGuide(prompt);
    if (guide?.localOnly) {
      appendGuide(guide.text);
      setSending(false);
      if (!/^(?:please\s+)?(?:hide|stop)/i.test(prompt)) void speakCanonical(guide.text);
      return;
    }
    if (guide) appendGuide(guide.text);
    const requestGuideSequence = guideSequence.current;
    try {
      const response = await fetch("/api/daisy/os/ask", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ prompt }),
      });
      const payload = await response.json() as {
        success?: boolean;
        status?: string;
        text?: string;
        code?: string;
        message?: string;
        memory?: { status?: string; count?: number };
      };
      if (!response.ok || payload.success !== true || payload.status !== "OK" || typeof payload.text !== "string" || !payload.text.trim()) {
        throw new Error(payload.message || payload.code || `Daisy request failed (HTTP ${response.status}).`);
      }
      const assistantMessage: DaisyMessage = { role: "assistant", content: payload.text! };
      setMessages((current) => [...current, assistantMessage].slice(-40));
      setTopologyStatus("Daisy OS replied using tenant-scoped memory (" + (payload.memory?.status ?? "UNKNOWN") + ", " + (payload.memory?.count ?? 0) + " recalled items). The answer is unverified guidance; it does not execute customer software or authorize release.");
      if (requestGuideSequence === guideSequence.current) {
        if (!guide) {
          const replyTarget = matchGuideTarget(payload.text!, readGuidePage(authenticated));
          if (replyTarget) {
            setTour(null);
            showTarget(replyTarget);
          }
        }
        void speakCanonical(payload.text!);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daisy could not complete the request.");
      if (guide && requestGuideSequence === guideSequence.current) {
        void speakCanonical(guide.text);
      }
    } finally {
      setSending(false);
    }
  }

  function startVoice(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    if (listening || sending) return;
    const speechWindow = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Voice input is not supported in this browser. You can still type to Daisy.");
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      pendingTranscriptRef.current = "";
      releaseRequestedRef.current = false;
      recognitionEndedRef.current = false;
      recognition.onresult = (resultEvent) => {
        const transcript = Array.from(resultEvent.results)
          .map((item) => item[0]?.transcript?.trim() ?? "")
          .filter(Boolean)
          .join(" ");
        if (transcript) pendingTranscriptRef.current = transcript;
      };
      recognition.onerror = () => {
        setError("Microphone input did not complete. Check browser microphone permission and try again.");
      };
      recognition.onend = () => {
        recognitionEndedRef.current = true;
        recognitionRef.current = null;
        setListening(false);
        if (releaseRequestedRef.current) {
          const transcript = pendingTranscriptRef.current.trim();
          pendingTranscriptRef.current = "";
          if (transcript) void sendMessage(transcript);
        }
      };
      recognitionRef.current = recognition;
      setError("");
      setListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError("The microphone could not be started. Check browser permission and try again.");
    }
  }

  function stopVoice() {
    releaseRequestedRef.current = true;
    const recognition = recognitionRef.current;
    if (recognition) {
      try { recognition.stop(); } catch { /* The browser may already have stopped recognition. */ }
    }
    if (recognitionEndedRef.current) {
      const transcript = pendingTranscriptRef.current.trim();
      pendingTranscriptRef.current = "";
      if (transcript) void sendMessage(transcript);
    }
    setListening(false);
  }

  function prepareProblemIntake() {
    const customerContext = messages
      .filter((message) => message.role === "user")
      .map((message) => message.content.trim())
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 20_000);
    if (customerContext) onPrepareProblem?.(customerContext);
  }

  return (
    <section id="daisy-assistant" className="daisy-holo-stage" aria-label="Daisy SOLVEX assistant" style={{ borderTop: "1px solid var(--line)", padding: "16px", minWidth: 0 }}>
      <div className="panel-title" style={{ marginBottom: 6 }}>
        <MessageCircle size={16} />
        <span>DAISY · SOLVEX OS</span>
        <span className="terminal-lifecycle-caption" style={{ marginLeft: "auto" }}>TENANT-SCOPED MEMORY · SOLVEX EXECUTION</span>
      </div>
      <div className="daisy-guide-controls">
        <div>
          <strong>DAISY HAMINJA</strong>
          <p className="terminal-lifecycle-caption">
            Ask me where something is, or say “walk me through the steps.” I can point to sections of this terminal.
            {!authenticated && " Sign in for the Daisy AI conversation and voice; local page guidance is available without signing in."}
          </p>
        </div>
        <div className="daisy-guide-control-buttons">
          {tourIndex === null ? (
            <button type="button" className="uarefake-header-button" onClick={() => runLocalGuide("Walk me through each step")}>
              Walk me through the steps
            </button>
          ) : (
            <>
              <span className="terminal-lifecycle-caption">Step {tourIndex + 1} of {tourSteps.current.length}</span>
              <button type="button" className="uarefake-header-button" disabled={tourIndex === 0} onClick={() => runLocalGuide("previous step")}>Previous</button>
              {tourIndex < tourSteps.current.length - 1 && (
                <button type="button" className="uarefake-header-button" disabled={sending} onClick={() => runLocalGuide("next step")}>Next step</button>
              )}
              <button type="button" className="uarefake-header-button" onClick={() => runLocalGuide("stop guiding")}>End guide</button>
            </>
          )}
          <button type="button" className="uarefake-header-button" onClick={() => setGuideHidden(value => !value)}>
            {guideHidden ? "Show hologram" : "Hide hologram"}
          </button>
        </div>
        <label className="daisy-guide-picker">
          <span>Show me a section</span>
          <select
            aria-label="Choose a terminal section for Daisy to show"
            value=""
            onFocus={() => setGuideOptions(readGuidePage(authenticated).map(target => ({ id: target.id, title: target.title })))}
            onPointerDown={() => setGuideOptions(readGuidePage(authenticated).map(target => ({ id: target.id, title: target.title })))}
            onChange={event => {
              const target = readGuidePage(authenticated).find(item => item.id === event.target.value);
              if (target) {
                setTourIndex(null);
                touringRef.current = false;
                const text = showTarget(target);
                appendGuide(text);
                if (authenticated) void speakCanonical(text);
              }
            }}
          >
            <option value="">Choose a section…</option>
            {guideOptions.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
          </select>
        </label>
      </div>
      <DaisyHologramGuide
        welcome={DAISY_WELCOME}
        view={guideView}
        listening={listening}
        hidden={guideHidden}
        onToggleHidden={() => setGuideHidden(value => !value)}
      />
      <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", margin: "10px 0 12px" }}>
        <div style={{ border: "1px solid var(--line)", borderRadius: 9, padding: "9px 10px" }}>
          <strong style={{ display: "block", fontSize: 10, letterSpacing: ".07em", opacity: .7 }}>DAISY OS</strong>
          <span style={{ fontSize: 12 }}>{osStatus ? "Connected" : authenticated ? "Checking / unavailable" : "Sign-in required"}</span>
        </div>
        <div style={{ border: "1px solid var(--line)", borderRadius: 9, padding: "9px 10px" }}>
          <strong style={{ display: "block", fontSize: 10, letterSpacing: ".07em", opacity: .7 }}>MMTI COORDINATOR</strong>
          <span style={{ fontSize: 12 }}>{osStatus?.mmti.status ?? "Not verified"}</span>
        </div>
        <div style={{ border: "1px solid var(--line)", borderRadius: 9, padding: "9px 10px" }}>
          <strong style={{ display: "block", fontSize: 10, letterSpacing: ".07em", opacity: .7 }}>TENANT MEMORY</strong>
          <span style={{ fontSize: 12 }}>{osStatus ? osStatus.memory.status + " / " + osStatus.memory.durability : "Not verified"}</span>
        </div>
      </div>
      <p className="terminal-lifecycle-caption" style={{ margin: "0 0 12px", lineHeight: 1.6 }}>
        Daisy’s local OS assistant recalls Learning Bubble context only from the authenticated tenant partition. New customer memory is captured only when persistent storage is explicitly attested. Retrieved memory is untrusted context, never proof. Customer software execution remains in SOLVEX’s separately authorized runtime.
      </p>
      {osStatusError && <p className="status-text status-blocked" role="status" style={{ margin: "0 0 10px" }}>{osStatusError}</p>}
      <p className={`verification-notice ${voiceUnavailable ? "status-blocked" : "status-configured"}`} role="status" style={{ margin: "0 0 8px" }}>
        {voiceUnavailable ? DAISY_VOICE_UNAVAILABLE_LABEL : voiceState}
      </p>
      <p className="terminal-lifecycle-caption" style={{ margin: "0 0 8px" }}>{sessionState}</p>
      <div aria-hidden="true" style={{ height: 8, borderRadius: 99, background: "rgba(255,255,255,.06)", margin: "0 0 12px", overflow: "hidden" }}>
        <div style={{ width: `${Math.round(vocal.jawOpen * 100)}%`, height: "100%", background: "var(--lime)" }} />
      </div>
      <p className="terminal-lifecycle-caption" style={{ margin: "0 0 12px", lineHeight: 1.6 }}>
        Ask Daisy about SOLVEX concepts or how to use the terminal. She cannot see live job receipts or account data. Hold the microphone while you speak. Replies use only the canonical Supertonic 3 F4 voice. Browser speech synthesis is never used.
      </p>
      <details className="terminal-lifecycle-caption" style={{ margin: "0 0 12px" }}>
        <summary>What this workspace can explain without running the engine</summary>
        <p style={{ margin: "8px 0 0", lineHeight: 1.6 }}>
          SOLVEX states a problem, proposes a solution, and keeps proof separate from the proposal. This chat does not submit a problem. Use the intake form, review the words, then either save it for human review or explicitly run the canonical engine. A sandbox result is not a release. Marketplace listing still needs a person to approve it after validation. Capability is not authority, authority is not authorization, and authorization is not execution. Information is not evidence, and evidence is not proof.
        </p>
      </details>

      <div style={{ display: "grid", gap: 8, maxHeight: 300, overflowY: "auto", padding: "10px", border: "1px solid var(--line)", borderRadius: 10, background: "rgba(0,0,0,.14)" }} aria-live="polite">
        {messages.length === 0 ? (
          <p className="terminal-lifecycle-caption" style={{ margin: 0 }}>Daisy can explain the workspace. A conversation does not submit or execute a business problem.</p>
        ) : messages.map((message, index) => (
          <div key={index} style={{ justifySelf: message.role === "user" ? "end" : "start", maxWidth: "92%", padding: "9px 11px", borderRadius: 10, border: "1px solid var(--line)", background: message.role === "user" ? "rgba(74,132,205,.18)" : "rgba(255,255,255,.045)", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 13, lineHeight: 1.55 }}>
            <strong style={{ display: "block", fontSize: 10, letterSpacing: ".08em", opacity: .7, marginBottom: 4 }}>{message.role === "user" ? "YOU" : message.guide ? "DAISY · LOCAL PAGE GUIDE" : "DAISY"}</strong>
            {message.content}
          </div>
        ))}
        {sending && <div className="terminal-lifecycle-caption">Daisy is preparing a response…</div>}
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "stretch" }}>
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void sendMessage();
            }
          }}
          disabled={sending}
          maxLength={8000}
          rows={2}
          aria-label="Message Daisy"
          placeholder={authenticated ? "Ask Daisy a question…" : "Ask where something is, or say “walk me through the steps”…"}
          style={{ flex: 1, minWidth: 0, resize: "vertical", padding: 10, border: "1px solid var(--line)", borderRadius: 9, background: "var(--input, rgba(0,0,0,.2))", color: "inherit", font: "inherit" }}
        />
        <div style={{ display: "grid", gap: 6, minWidth: 76 }}>
          <button type="button" onClick={() => void sendMessage()} disabled={sending || !input.trim()} aria-label="Send message to Daisy" className="uarefake-header-button uarefake-header-primary" style={{ justifyContent: "center" }}>
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            Send
          </button>
          <button
            type="button"
            onPointerDown={startVoice}
            onPointerUp={stopVoice}
            onPointerLeave={stopVoice}
            onPointerCancel={stopVoice}
            disabled={sending}
            aria-label="Hold to speak to Daisy"
            aria-pressed={listening}
            className="uarefake-header-button"
            style={{ justifyContent: "center", touchAction: "none", borderColor: listening ? "var(--accent, #64b5f6)" : undefined }}
          >
            <Mic size={15} />
            {listening ? "Listening" : "Hold"}
          </button>
        </div>
      </div>

      {onPrepareProblem && messages.some((message) => message.role === "user") && (
        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="uarefake-header-button" onClick={prepareProblemIntake} disabled={sending}>
            Prepare problem intake from my messages
          </button>
          <span className="terminal-lifecycle-caption">Only your messages are copied. Review the form; nothing is submitted automatically.</span>
        </div>
      )}
      <p className="terminal-lifecycle-caption" style={{ margin: "10px 0 0", lineHeight: 1.6 }}>{topologyStatus}</p>
      {error && <p className="status-text status-blocked" role="alert" style={{ marginTop: 8 }}>{error}</p>}
    </section>
  );
}
