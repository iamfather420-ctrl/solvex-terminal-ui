import { describe, expect, it } from "vitest";
import { resolveDaisyInternalTarget } from "./daisyProxy";

describe("Daisy terminal proxy target", () => {
  it("pins an HTTPS Daisy service host and internal chat path", () => {
    const target = resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "https://daisy-haminja-staging.onrender.com/",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    });
    expect(target?.toString()).toBe("https://daisy-haminja-staging.onrender.com/api/daisy-internal/chat");
  });

  it("uses the same pinned host for an explicit engine submission", () => {
    const target = resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "https://daisy-haminja-staging.onrender.com/",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    }, "/api/daisy-internal/problems/submit");
    expect(target?.toString()).toBe("https://daisy-haminja-staging.onrender.com/api/daisy-internal/problems/submit");
    expect(resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "https://daisy-haminja-staging.onrender.com/",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    }, "https://attacker.example/submit")).toBeNull();
  });

  it("pins the Daisy OS status and tenant-scoped ask endpoints", () => {
    const env = {
      DAISY_RENDER_BASE_URL: "https://daisy-haminja-staging.onrender.com/",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    };
    expect(resolveDaisyInternalTarget(env, "/api/daisy-internal/os/status")?.toString())
      .toBe("https://daisy-haminja-staging.onrender.com/api/daisy-internal/os/status");
    expect(resolveDaisyInternalTarget(env, "/api/daisy-internal/os/ask")?.toString())
      .toBe("https://daisy-haminja-staging.onrender.com/api/daisy-internal/os/ask");
  });

  it("fails closed for missing, mismatched, credentialed, or non-HTTPS targets", () => {
    expect(resolveDaisyInternalTarget({})).toBeNull();
    expect(resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "http://daisy-haminja-staging.onrender.com",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    })).toBeNull();
    expect(resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "https://attacker.example",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    })).toBeNull();
    expect(resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "https://user:pass@daisy-haminja-staging.onrender.com",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    })).toBeNull();
    expect(resolveDaisyInternalTarget({
      DAISY_RENDER_BASE_URL: "https://daisy-haminja-staging.onrender.com/other",
      DAISY_RENDER_ALLOWED_HOST: "daisy-haminja-staging.onrender.com",
    })).toBeNull();
  });
});
