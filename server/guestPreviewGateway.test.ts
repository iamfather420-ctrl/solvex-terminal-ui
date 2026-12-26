import { describe, expect, it } from "vitest";
import { isGuestPreviewGatewayHost, isGuestPreviewGatewayMethod, isGuestPreviewGatewayPath } from "./guestPreviewGateway";

describe("guest preview gateway route policy", () => {
  it("accepts the public .com site and terminal .space hostnames", () => {
    for (const host of ["uarefake.com", "www.uarefake.com", "uarefake.space", "www.uarefake.space"]) {
      expect(isGuestPreviewGatewayHost(host)).toBe(true);
    }
  });
  it("rejects untrusted hosts", () => {
    expect(isGuestPreviewGatewayHost("evil.example")).toBe(false);
  });
  it("allows anonymous workspace session creation and problem intake", () => {
    expect(isGuestPreviewGatewayPath("/workspace-sessions")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/catalog")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/problems")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/problems/223e4567-e89b-42d3-a456-426614174000")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/problems/223e4567-e89b-42d3-a456-426614174000/customer-trial")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/jobs/223e4567-e89b-42d3-a456-426614174000/guest-test-grants")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/jobs/223e4567-e89b-42d3-a456-426614174000/independent-assessment")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/jobs/223e4567-e89b-42d3-a456-426614174000/customer-evidence")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/jobs/223e4567-e89b-42d3-a456-426614174000/build-software-artifact")).toBe(true);
    expect(isGuestPreviewGatewayPath("/workspace-sessions/123e4567-e89b-42d3-a456-426614174000/jobs/223e4567-e89b-42d3-a456-426614174000/software-artifact")).toBe(true);
  });
  it("allows GET only for guest readback routes and POST for allowlisted writes", () => {
    const session = "/workspace-sessions/123e4567-e89b-42d3-a456-426614174000";
    const problem = "/problems/223e4567-e89b-42d3-a456-426614174000";
    expect(isGuestPreviewGatewayMethod("GET", session + "/catalog")).toBe(true);
    expect(isGuestPreviewGatewayMethod("GET", session + "/problems")).toBe(true);
    expect(isGuestPreviewGatewayMethod("GET", session + problem)).toBe(true);
    expect(isGuestPreviewGatewayMethod("GET", session + "/jobs/223e4567-e89b-42d3-a456-426614174000/customer-evidence")).toBe(true);
    expect(isGuestPreviewGatewayMethod("GET", session + "/problems/223e4567-e89b-42d3-a456-426614174000/customer-trial")).toBe(false);
    expect(isGuestPreviewGatewayMethod("POST", session + "/problems")).toBe(true);
    expect(isGuestPreviewGatewayMethod("POST", session + problem + "/customer-trial")).toBe(true);
    expect(isGuestPreviewGatewayMethod("POST", session + "/jobs/223e4567-e89b-42d3-a456-426614174000/build-software-artifact")).toBe(true);
    expect(isGuestPreviewGatewayMethod("GET", session + "/jobs/223e4567-e89b-42d3-a456-426614174000/software-artifact")).toBe(true);
    expect(isGuestPreviewGatewayMethod("POST", session + "/jobs/223e4567-e89b-42d3-a456-426614174000/software-artifact")).toBe(false);
    expect(isGuestPreviewGatewayMethod("PUT", session + "/problems")).toBe(false);
    expect(isGuestPreviewGatewayMethod("DELETE", session + "/problems")).toBe(false);
  });
  it("retains legacy marketplace guest-session routes", () => {
    expect(isGuestPreviewGatewayPath("/identity")).toBe(true);
  });
  it("allows session creation and guest runs", () => {
    expect(isGuestPreviewGatewayPath("/sessions")).toBe(true);
    expect(isGuestPreviewGatewayPath("/sessions/123e4567-e89b-42d3-a456-426614174000/runs")).toBe(true);
  });
  it("rejects unrelated or malformed routes", () => {
    expect(isGuestPreviewGatewayPath("/")).toBe(false);
    expect(isGuestPreviewGatewayPath("/identity/admin")).toBe(false);
    expect(isGuestPreviewGatewayPath("/sessions/not-a-uuid/runs")).toBe(false);
  });
});
