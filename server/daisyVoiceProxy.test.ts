import { describe, expect, it, vi, afterEach } from "vitest";
import { isDaisyCanonicalPath, proxyDaisyCanonical } from "./daisyVoiceProxy";

function responseStub() {
  let status = 0;
  let body = "";
  const headers = new Map<string, string>();
  const res = {
    status(code: number) { status = code; return res; },
    json(value: unknown) { body = JSON.stringify(value); return res; },
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); return res; },
    end(value?: Buffer | string) { if (value) body = Buffer.isBuffer(value) ? value.toString("utf8") : String(value); return res; },
  };
  return { res: res as never, get status() { return status; }, get body() { return body; } };
}

describe("Daisy canonical voice proxy", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("recognizes the canonical voice and session paths", () => {
    expect(isDaisyCanonicalPath("/api/daisy/voice/profile")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/voice/speak")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/voice/client")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/voice/client.mjs")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/voice/weights/onnx/vocoder.onnx")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/voice/runtime/ort-wasm-simd-threaded.wasm")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/voice/weights/../../secrets")).toBe(false);
    expect(isDaisyCanonicalPath("/api/daisy/session")).toBe(true);
    expect(isDaisyCanonicalPath("/api/daisy/os/ask")).toBe(false);
  });

  it("fails closed with no fallback voice when the backend speak call fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    const stub = responseStub();
    await proxyDaisyCanonical({
      method: "POST",
      originalUrl: "/api/daisy/voice/speak",
      path: "/speak",
      headers: { host: "uarefake.space", "content-type": "application/json" },
      body: { text: "Hello" },
    } as never, stub.res);
    expect(stub.status).toBe(503);
    expect(stub.body).toContain("DAISY_CANONICAL_VOICE_UNAVAILABLE");
    expect(stub.body).toContain('"fallbackVoice":null');
  });
});
