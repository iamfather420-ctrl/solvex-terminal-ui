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
    <section id="daisy-assistant" className="daisy-holo-stage" aria-label="Daisy SOLVEX assistant" style={{ borderTop: "1px solid var(--line)", padding: "16px", minWidth: 0 }}>
      <div className="panel-title" style={{ marginBottom: 6 }}>
        <MessageCircle size={16} />
        <span>DAISY · SOLVEX OS</span>
        <span className="terminal-lifecycle-caption" style={{ marginLeft: "auto" }}>TENANT-SCOPED MEMORY · SOLVEX EXECUTION</span>
      </div>
      <figure className="daisy-hologram" aria-label="Daisy Haminja hologram">
        <div className="daisy-hologram-frame">
          <img
            src="data:image/webp;base64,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"
            alt="Daisy Haminja holographic avatar"
            width={720}
            height={393}
          />
          <span className="daisy-hologram-scan" aria-hidden="true" />
        </div>
        <figcaption>
          <strong>DAISY HAMINJA</strong>
          <span>HOLOGRAPHIC PRESENCE · GUIDANCE ONLY · NOT EXECUTION AUTHORITY</span>
        </figcaption>
      </figure>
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
