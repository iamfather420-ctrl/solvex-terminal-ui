import { describe, expect, it } from "vitest";
import { mcpBearerMatches } from "./_core/mcpAuth";

describe("MCP bearer comparison", () => {
  it("accepts an exact token match", () => {
    expect(mcpBearerMatches("terminal-mcp-token-value", "terminal-mcp-token-value")).toBe(true);
  });

  it("rejects a different token of the same length", () => {
    expect(mcpBearerMatches("terminal-mcp-token-value", "terminal-mcp-token-other")).toBe(false);
  });

  it("rejects different-length tokens without throwing", () => {
    expect(mcpBearerMatches("short", "a-much-longer-configured-token")).toBe(false);
    expect(mcpBearerMatches("a-much-longer-supplied-token", "short")).toBe(false);
  });

  it("rejects empty or missing configured tokens", () => {
    expect(mcpBearerMatches("anything", "")).toBe(false);
    expect(mcpBearerMatches("anything", undefined)).toBe(false);
    expect(mcpBearerMatches("", "configured-token")).toBe(false);
  });
});
