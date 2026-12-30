import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Loader2, MessageCircle, Mic, Send } from "lucide-react";
import { attachAudioAnalyser, IDLE_VOCAL_FEATURES, type DaisyVocalFeatures } from "@/lib/daisyAudioLipSync";
import {
  DAISY_SESSION_PATH,
  DAISY_VOICE_UNAVAILABLE_LABEL,
  readCanonicalVoiceProfile,
  resolveCanonicalUtterance,
} from "@/lib/daisyVoice";

type DaisyMessage = { role: "user" | "assistant"; content: string };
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

  useEffect(() => () => {
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    analyserRef.current?.disconnect();
    audioRef.current?.pause();
    revokeAudioRef.current?.();
  }, []);

  const stopCanonicalPlayback = () => {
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
    const resolved = await resolveCanonicalUtterance(text);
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

  async function sendMessage(value = input) {
    const prompt = value.trim();
    if (!prompt || sending || !authenticated) return;
    const userMessage: DaisyMessage = { role: "user", content: prompt };
    setMessages((current) => [...current, userMessage].slice(-40));
    setInput("");
    setSending(true);
    setError("");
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
      void speakCanonical(payload.text!);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Daisy could not complete the request.");
    } finally {
      setSending(false);
    }
  }

  function startVoice(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    if (!authenticated || listening || sending) return;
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
    <section id="daisy-assistant" aria-label="Daisy SOLVEX assistant" style={{ borderTop: "1px solid var(--line)", padding: "16px", minWidth: 0 }}>
      <div className="panel-title" style={{ marginBottom: 6 }}>
        <MessageCircle size={16} />
        <span>DAISY · SOLVEX OS</span>
        <span className="terminal-lifecycle-caption" style={{ marginLeft: "auto" }}>TENANT-SCOPED MEMORY · SOLVEX EXECUTION</span>
      </div>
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
            <strong style={{ display: "block", fontSize: 10, letterSpacing: ".08em", opacity: .7, marginBottom: 4 }}>{message.role === "user" ? "YOU" : "DAISY"}</strong>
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
          disabled={!authenticated || sending}
          maxLength={8000}
          rows={2}
          aria-label="Message Daisy"
          placeholder={authenticated ? "Ask Daisy a question…" : "Sign in to speak with Daisy."}
          style={{ flex: 1, minWidth: 0, resize: "vertical", padding: 10, border: "1px solid var(--line)", borderRadius: 9, background: "var(--input, rgba(0,0,0,.2))", color: "inherit", font: "inherit" }}
        />
        <div style={{ display: "grid", gap: 6, minWidth: 76 }}>
          <button type="button" onClick={() => void sendMessage()} disabled={!authenticated || sending || !input.trim()} aria-label="Send message to Daisy" className="uarefake-header-button uarefake-header-primary" style={{ justifyContent: "center" }}>
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            Send
          </button>
          <button
            type="button"
            onPointerDown={startVoice}
            onPointerUp={stopVoice}
            onPointerLeave={stopVoice}
            onPointerCancel={stopVoice}
            disabled={!authenticated || sending}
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
