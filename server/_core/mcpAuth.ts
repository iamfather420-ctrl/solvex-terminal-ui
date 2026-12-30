import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Constant-time bearer comparison. Length differences do not short-circuit. */
export function mcpBearerMatches(supplied: string, expected: string | undefined): boolean {
  const configured = expected?.trim() ?? "";
  if (!configured) return false;
  return timingSafeEqual(digest(supplied), digest(configured));
}
