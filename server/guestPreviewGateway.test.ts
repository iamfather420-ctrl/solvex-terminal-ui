import { describe, expect, it } from "vitest";
import { isGuestPreviewGatewayPath } from "./guestPreviewGateway";

describe("guest preview gateway route policy", () => {
  it("allows anonymous identity registration", () => {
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
