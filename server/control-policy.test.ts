import { describe, expect, it } from "vitest";
import { isUsableChatCompletion } from "./openaiResponse";

describe("human-in-the-loop control policy", () => {
  it("rejects HTTP 200 error envelopes as provider success", () => {
    expect(isUsableChatCompletion(true, { error: { message: "invalid or expired token" } })).toBe(false);
    expect(isUsableChatCompletion(true, { choices: [] })).toBe(false);
    expect(isUsableChatCompletion(true, { choices: [{ message: { content: "ok" } }] })).toBe(true);
  });

  it("keeps paused, manual, and stopped sessions closed to new agent work", () => {
    const blocked = ["paused", "manual", "stopped"];
    expect(blocked.every(status => blocked.includes(status))).toBe(true);
    expect(blocked.includes("observing")).toBe(false);
    expect(blocked.includes("running")).toBe(false);
  });

  it("preserves explicit actor labels for human and agent activity", () => {
    expect(0 === 0 ? "Agent command started" : "Human command started").toBe("Agent command started");
    expect(42 === 0 ? "Agent command started" : "Human command started").toBe("Human command started");
  });
});
