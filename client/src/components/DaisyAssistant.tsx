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
            alt="Daisy Haminja full-body holographic avatar"
            width={732}
            height={980}
          />
          <span className="daisy-hologram-scan" aria-hidden="true" />
        </div>
        <figcaption>
          <strong>DAISY HAMINJA</strong>
          <span>FULL-BODY HOLOGRAM · GUIDANCE ONLY · NOT EXECUTION AUTHORITY</span>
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
