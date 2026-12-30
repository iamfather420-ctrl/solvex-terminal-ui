import { describe, expect, it, vi, afterEach } from "vitest";
import { PassThrough } from "node:stream";
import { isDaisyCanonicalPath, proxyDaisyCanonical } from "./daisyVoiceProxy";

function responseStub() {
  let status = 0;
  const headers = new Map<string, string>();
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
  const res = Object.assign(stream, {
    status(code: number) { status = code; return res; },
    json(value: unknown) { stream.end(JSON.stringify(value)); return res; },
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); return res; },
  });
  return {
    res: res as never,
    get status() { return status; },
    get body() { return Buffer.concat(chunks).toString("utf8"); },
    headers,
  };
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

  it("streams large immutable model assets and forwards cache/checksum headers", async () => {
    const payload = Buffer.from("large-model-chunk");
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(payload); controller.close(); },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(payload.length),
        "cache-control": "public, max-age=31536000, immutable",
        "x-checksum-sha256": "a".repeat(64),
      },
    })));
    const stub = responseStub();
    const finished = new Promise<void>((resolve) => stub.res.on("finish", () => resolve()));
    await proxyDaisyCanonical({
      method: "GET",
      originalUrl: "/api/daisy/voice/weights/onnx/vocoder.onnx",
      path: "/api/daisy/voice/weights/onnx/vocoder.onnx",
      headers: { host: "uarefake.space", origin: "https://uarefake.space" },
    } as never, stub.res);
    await finished;
    expect(stub.status).toBe(200);
    expect(stub.body).toBe("large-model-chunk");
    expect(stub.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(stub.headers.get("x-checksum-sha256")).toBe("a".repeat(64));
    expect(stub.headers.get("content-length")).toBe(String(payload.length));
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
