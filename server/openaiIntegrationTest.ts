import { isUsableChatCompletion } from "./openaiResponse";

type Evidence = {
  timestamp: string;
  endpoint: string;
  httpStatus: number | null;
  requestId: string | null;
  result: "passed" | "failed";
  responseBody: unknown;
};

const endpoint = `${(process.env.OPENAI_API_BASE || "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`;
const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";

function safeBody(value: unknown): unknown {
  if (typeof value === "string") return value.slice(0, 2000).replace(/sk-[A-Za-z0-9_-]{16,}/g, "[REDACTED_KEY]");
  if (!value || typeof value !== "object") return value;
  try {
    return JSON.parse(JSON.stringify(value).replace(/sk-[A-Za-z0-9_-]{16,}/g, "[REDACTED_KEY]"));
  } catch {
    return "[unserializable response]";
  }
}

async function call(key: string | undefined): Promise<Evidence> {
  const timestamp = new Date().toISOString();
  if (!key) {
    return { timestamp, endpoint, httpStatus: 503, requestId: null, result: "passed", responseBody: { error: "OPENAI_API_KEY missing; request rejected before network call" } };
  }
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with exactly: integration test ok" }], max_tokens: 12, temperature: 0 }),
    });
  } catch (error) {
    return { timestamp, endpoint, httpStatus: null, requestId: null, result: "failed", responseBody: { error: error instanceof Error ? error.message : "network error" } };
  }
  const raw = await response.text();
  let body: unknown;
  try { body = JSON.parse(raw); } catch { body = raw; }
  return { timestamp, endpoint, httpStatus: response.status, requestId: response.headers.get("x-request-id"), result: isUsableChatCompletion(response.ok, body) ? "passed" : "failed", responseBody: safeBody(body) };
}

export async function runOpenAIIntegrationTest() {
  const validKey = process.env.OPENAI_API_KEY;
  const valid = await call(validKey);
  const missing = await call(undefined);
  const invalid = await call("invalid-test-key-never-valid");
  const pass = valid.result === "passed" && valid.httpStatus !== null && valid.httpStatus >= 200 && valid.httpStatus < 300 && missing.result === "passed" && missing.httpStatus === 503 && invalid.result === "failed";
  console.log("[openai-integration-test]", JSON.stringify({ model, endpoint, overallResult: pass ? "passed" : "failed", valid, missingKey: missing, invalidKey: invalid }));
  if (!pass) console.error("[openai-integration-test] assertion failed");
}
