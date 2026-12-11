import { describe, expect, it, vi } from "vitest";
import { shouldRestartOidc } from "./sessionRetention";

describe("SOLVEX OIDC session retention", () => {
  it("does not restart login when the tenant session survives navigation and refresh", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await expect(shouldRestartOidc(fetchImpl)).resolves.toBe(false);
    await expect(shouldRestartOidc(fetchImpl)).resolves.toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenNthCalledWith(1, "/api/auth/tenant-session", {
      credentials: "include",
      cache: "no-store",
    });
  });

  it("restarts login only when the authoritative session is unauthorized", async () => {
    await expect(
      shouldRestartOidc(vi.fn().mockResolvedValue(new Response(null, { status: 401 }))),
    ).resolves.toBe(true);
    await expect(
      shouldRestartOidc(vi.fn().mockResolvedValue(new Response(null, { status: 403 }))),
    ).resolves.toBe(true);
  });

  it("does not treat a network failure as proof that the session expired", async () => {
    await expect(shouldRestartOidc(vi.fn().mockRejectedValue(new Error("offline")))).resolves.toBe(false);
  });
});
