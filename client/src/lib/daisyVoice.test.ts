import { describe, expect, it, vi } from "vitest";
import {
  canonicalAudioFromPayload,
  chunkDaisySpeechText,
  resolveCanonicalUtterance,
} from "./daisyVoice";
import { vocalFeaturesFromTimeDomain } from "./daisyAudioLipSync";

function wavArrayBuffer(): ArrayBuffer {
  const bytes = new Uint8Array(48);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  write(0, "RIFF");
  view.setUint32(4, 40, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 88200, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, 4, true);
  return bytes.buffer;
}

function wavBytes(): string {
  return btoa(String.fromCharCode(...new Uint8Array(wavArrayBuffer())));
}

describe("canonical Daisy voice client", () => {
  it("accepts only F4 Supertonic payloads and rejects fallback voices", () => {
    expect(canonicalAudioFromPayload({
      ok: true,
      voiceId: "F4",
      provider: "supertonic-3",
      profileId: "daisy-haminja-canonical-v1",
      fallbackVoice: null,
      audioBase64: wavBytes(),
    })).not.toBeNull();
    expect(canonicalAudioFromPayload({
      ok: true,
      voiceId: "F1",
      audioBase64: wavBytes(),
    })).toBeNull();
    expect(canonicalAudioFromPayload({
      ok: true,
      voiceId: "F4",
      fallbackVoice: "browser",
      audioBase64: wavBytes(),
    })).toBeNull();
  });

  it("fails closed when speak is unavailable and never invents audio", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      ok: false,
      code: "DAISY_CANONICAL_VOICE_UNAVAILABLE",
      fallbackVoice: null,
    }), { status: 503, headers: { "content-type": "application/json" } }));
    const result = await resolveCanonicalUtterance("Hello from Daisy.", fetchImpl as typeof fetch);
    expect(result.kind).toBe("unavailable");
    if (result.kind === "unavailable") {
      expect(result.reason).toMatch(/speech synthesis is not used/i);
    }
  });

  it("synthesizes canonical F4 audio through the first-party client without a server speak call", async () => {
    const fetchImpl = vi.fn();
    const speak = vi.fn(async () => ({
      ok: true,
      profileId: "daisy-haminja-canonical-v1",
      provider: "supertonic-3",
      voiceId: "F4",
      sampleRateHz: 44100,
      wavBytes: wavArrayBuffer(),
      fallbackVoice: null,
    }));
    const loadClient = vi.fn(async () => ({ speak }));
    const result = await resolveCanonicalUtterance("Hello from Daisy.", fetchImpl as typeof fetch, loadClient);
    expect(result.kind).toBe("canonical-audio");
    expect(loadClient).toHaveBeenCalledOnce();
    expect(speak).toHaveBeenCalledWith("Hello from Daisy.");
    expect(fetchImpl).not.toHaveBeenCalled();
    if (result.kind === "canonical-audio") result.revoke();
  });

  it("rejects non-canonical or fallback client audio", async () => {
    const loadClient = vi.fn(async () => ({
      speak: async () => ({ ok: true, profileId: "other", provider: "supertonic-3", voiceId: "F1", wavBytes: wavArrayBuffer(), fallbackVoice: "browser" }),
    }));
    const result = await resolveCanonicalUtterance("Hello.", fetch, loadClient);
    expect(result.kind).toBe("unavailable");
  });

  it("chunks long replies without dropping text", () => {
    const chunks = chunkDaisySpeechText("One sentence. Two sentence. Three sentence.");
    expect(chunks.join(" ")).toContain("One sentence.");
  });

  it("drives lip features from the actual audio waveform", () => {
    const silent = vocalFeaturesFromTimeDomain(new Uint8Array(32).fill(128));
    expect(silent.vocalEnergy).toBe(0);
    const speaking = vocalFeaturesFromTimeDomain(Uint8Array.from({ length: 32 }, (_, i) => (i % 2 === 0 ? 200 : 40)));
    expect(speaking.jawOpen).toBeGreaterThan(0);
  });
});
