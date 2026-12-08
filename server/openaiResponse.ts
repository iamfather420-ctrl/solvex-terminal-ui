export function isUsableChatCompletion(responseOk: boolean, payload: unknown): boolean {
  if (!responseOk || !payload || typeof payload !== "object") return false;
  const body = payload as { error?: unknown; choices?: unknown };
  return !body.error && Array.isArray(body.choices) && body.choices.length > 0;
}
