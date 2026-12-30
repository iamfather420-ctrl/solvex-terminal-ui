export const DAISY_CANONICAL_VOICE_ID = "daisy-haminja-canonical-v1";
export const DAISY_CANONICAL_VOICE_PROVIDER = "supertonic-3";
export const DAISY_CANONICAL_VOICE_F4 = "F4";
export const DAISY_VOICE_UNAVAILABLE_LABEL = "Voice unavailable";
export const DAISY_VOICE_PROFILE_PATH = "/api/daisy/voice/profile";
export const DAISY_VOICE_SPEAK_PATH = "/api/daisy/voice/speak";
export const DAISY_SESSION_PATH = "/api/daisy/session";

const SPEAK_CHUNK_CHARS = 420;
const MAX_SPEAK_CHARS = 2000;

export type DaisyVoiceResolution =
  | { kind: "canonical-audio"; audioUrl: string; revoke: () => void }
  | { kind: "unavailable"; text: string; reason: string };

type SpeakPayload = {
  ok?: unknown;
  voiceId?: unknown;
  profileId?: unknown;
  provider?: unknown;
  audioBase64?: unknown;
  fallbackVoice?: unknown;
  message?: unknown;
  code?: unknown;
};

type WavPcm = { sampleRate: number; channels: number; bitsPerSample: number; pcm: Uint8Array };

function unavailable(text: string, reason: string): DaisyVoiceResolution {
  return { kind: "unavailable", text, reason };
}

export function chunkDaisySpeechText(text: string, maxChars = SPEAK_CHUNK_CHARS): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];
  const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [cleaned];
  const chunks: string[] = [];
  let current = "";
  const pushCurrent = () => {
    const piece = current.trim();
    if (piece) chunks.push(piece);
    current = "";
  };
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (piece.length > maxChars) {
      pushCurrent();
      for (let i = 0; i < piece.length; i += maxChars) chunks.push(piece.slice(i, i + maxChars).trim());
      continue;
    }
    const next = current ? `${current} ${piece}` : piece;
    if (next.length > maxChars) {
      pushCurrent();
      current = piece;
    } else current = next;
  }
  pushCurrent();
  return chunks.filter(chunk => chunk.length > 0 && chunk.length <= MAX_SPEAK_CHARS);
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

export function parseWav(bytes: Uint8Array): WavPcm | null {
  if (bytes.length < 44) return null;
  if (readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let pcm: Uint8Array | null = null;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (chunkId === "fmt ") {
      channels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      bitsPerSample = view.getUint16(dataStart + 14, true);
    } else if (chunkId === "data") {
      pcm = bytes.subarray(dataStart, Math.min(bytes.length, dataStart + chunkSize));
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  if (!pcm || !sampleRate || !channels || !bitsPerSample) return null;
  return { sampleRate, channels, bitsPerSample, pcm };
}

function encodeWav(parts: WavPcm[]): Uint8Array | null {
  if (!parts.length) return null;
  const first = parts[0];
  if (parts.some(part => part.sampleRate !== first.sampleRate || part.channels !== first.channels || part.bitsPerSample !== first.bitsPerSample)) {
    return null;
  }
  const pcmLength = parts.reduce((sum, part) => sum + part.pcm.length, 0);
  const bytes = new Uint8Array(44 + pcmLength);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + pcmLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, first.channels, true);
  view.setUint32(24, first.sampleRate, true);
  view.setUint32(28, (first.sampleRate * first.channels * first.bitsPerSample) / 8, true);
  view.setUint16(32, (first.channels * first.bitsPerSample) / 8, true);
  view.setUint16(34, first.bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, pcmLength, true);
  let cursor = 44;
  for (const part of parts) {
    bytes.set(part.pcm, cursor);
    cursor += part.pcm.length;
  }
  return bytes;
}

export function canonicalAudioFromPayload(payload: SpeakPayload | null): Uint8Array | null {
  if (!payload || payload.ok !== true) return null;
  if (payload.fallbackVoice != null) return null;
  if (payload.voiceId !== DAISY_CANONICAL_VOICE_F4) return null;
  if (payload.provider && payload.provider !== DAISY_CANONICAL_VOICE_PROVIDER) return null;
  if (payload.profileId && payload.profileId !== DAISY_CANONICAL_VOICE_ID) return null;
  if (typeof payload.audioBase64 !== "string" || !payload.audioBase64) return null;
  try {
    const bytes = decodeBase64(payload.audioBase64);
    return bytes.length > 44 ? bytes : null;
  } catch {
    return null;
  }
}

export async function readCanonicalVoiceProfile(fetchImpl: typeof fetch = fetch): Promise<{ ok: true; voiceId: string } | { ok: false; reason: string }> {
  try {
    const response = await fetchImpl(DAISY_VOICE_PROFILE_PATH, { credentials: "include", cache: "no-store", headers: { Accept: "application/json" } });
    const payload = await response.json() as { ok?: boolean; voiceId?: string; provider?: string; canonical?: boolean };
    if (!response.ok || payload.ok !== true || payload.canonical !== true || payload.voiceId !== DAISY_CANONICAL_VOICE_F4 || payload.provider !== DAISY_CANONICAL_VOICE_PROVIDER) {
      return { ok: false, reason: "Canonical Daisy voice profile is unavailable." };
    }
    return { ok: true, voiceId: payload.voiceId };
  } catch {
    return { ok: false, reason: "Canonical Daisy voice profile could not be loaded." };
  }
}

async function speakChunk(text: string, fetchImpl: typeof fetch): Promise<Uint8Array | null> {
  const response = await fetchImpl(DAISY_VOICE_SPEAK_PATH, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) return null;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return null;
  try {
    return canonicalAudioFromPayload(await response.json() as SpeakPayload);
  } catch {
    return null;
  }
}

export const DAISY_VOICE_CLIENT_MODULE_PATH = "/api/daisy/voice/client.mjs";

type DaisyCanonicalClientResult = {
  ok?: unknown;
  profileId?: unknown;
  provider?: unknown;
  voiceId?: unknown;
  sampleRateHz?: unknown;
  wavBytes?: ArrayBuffer;
  fallbackVoice?: unknown;
};

type DaisyCanonicalClient = {
  speak(text: string): Promise<DaisyCanonicalClientResult>;
};

type DaisyCanonicalClientModule = {
  loadDaisyCanonicalVoiceClient(options: { apiBase: string; fetchImpl: typeof fetch }): Promise<DaisyCanonicalClient>;
};

export type DaisyCanonicalClientLoader = () => Promise<DaisyCanonicalClient>;

let canonicalClientPromise: Promise<DaisyCanonicalClient> | null = null;

async function loadCanonicalClient(fetchImpl: typeof fetch): Promise<DaisyCanonicalClient> {
  if (!canonicalClientPromise) {
    canonicalClientPromise = (async () => {
      const clientModule = await import(/* @vite-ignore */ DAISY_VOICE_CLIENT_MODULE_PATH) as DaisyCanonicalClientModule;
      return clientModule.loadDaisyCanonicalVoiceClient({ apiBase: "", fetchImpl });
    })().catch((error) => {
      canonicalClientPromise = null;
      throw error;
    });
  }
  return canonicalClientPromise;
}

export async function resolveCanonicalUtterance(
  text: string,
  fetchImpl: typeof fetch = fetch,
  loadClient?: DaisyCanonicalClientLoader,
): Promise<DaisyVoiceResolution> {
  const cleaned = text.trim();
  if (!cleaned) return unavailable(cleaned, "Empty utterance.");
  try {
    const client = await (loadClient ? loadClient() : loadCanonicalClient(fetchImpl));
    const synthesized = await client.speak(cleaned);
    if (synthesized.ok !== true || synthesized.fallbackVoice != null
      || synthesized.voiceId !== DAISY_CANONICAL_VOICE_F4
      || synthesized.provider !== DAISY_CANONICAL_VOICE_PROVIDER
      || synthesized.profileId !== DAISY_CANONICAL_VOICE_ID
      || !(synthesized.wavBytes instanceof ArrayBuffer)) {
      return unavailable(cleaned, "Canonical Daisy F4 client synthesis is unavailable. No fallback voice is used.");
    }
    const bytes = new Uint8Array(synthesized.wavBytes);
    const parsed = parseWav(bytes);
    if (!parsed || (synthesized.sampleRateHz && parsed.sampleRate !== synthesized.sampleRateHz)) {
      return unavailable(cleaned, "Canonical Daisy client returned invalid WAV audio.");
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const audioUrl = URL.createObjectURL(new Blob([copy], { type: "audio/wav" }));
    return { kind: "canonical-audio", audioUrl, revoke: () => URL.revokeObjectURL(audioUrl) };
  } catch {
    return unavailable(cleaned, "Canonical Daisy F4 client synthesis could not be loaded. Browser speech synthesis is not used.");
  }
}
