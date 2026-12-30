import { describe, expect, it, vi } from "vitest";
import {
  canonicalAudioFromPayload,
  chunkDaisySpeechText,
  resolveCanonicalUtterance,
} from "./daisyVoice";
import { vocalFeaturesFromTimeDomain } from "./daisyAudioLipSync";

function wavBytes(): string {
  const bytes = new Uint8Array(48);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  write(0, "RIFF");
  write(8, "WAVE");
  write(12, "fmt ");
  write(36, "data");
  return btoa(String.fromCharCode(...bytes));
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
