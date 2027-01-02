import { describe, expect, it } from "vitest";
import {
  parseProductReadback,
  validatedProductPath,
  withProductReadbackFields,
} from "@shared/productReadback";

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const SHA = "a".repeat(64);

describe("Stage 22 product readback parsing", () => {
  it("links to /products/:productId and shows reported availability, release, and SHA", () => {
    const readback = parseProductReadback({
      productId: PRODUCT,
      productUrl: `/products/${PRODUCT}`,
      productStatus: "PASSED",
      productAvailability: "GENERATED_VERIFIED_LOCAL",
      releaseAuthorization: false,
      artifactSha256: SHA.toUpperCase(),
    });
    expect(readback.productId).toBe(PRODUCT);
    expect(readback.productPath).toBe(`/products/${PRODUCT}`);
    expect(readback.availabilityLabel).toContain("not published");
    expect(readback.releaseAuthorized).toBe(false);
    expect(readback.releaseLabel).toContain("Not release-authorized");
    expect(readback.artifactSha256).toBe(SHA);
    expect(readback.absentLabel).toBeNull();
  });

  it("accepts nested product fields and availability/release aliases", () => {
    const readback = parseProductReadback({
      job: { status: "COMPLETED" },
      product: {
        productId: PRODUCT,
        status: "PASSED",
        availability: "RELEASED",
        releaseAuthorization: "RELEASE_AUTHORIZED",
        artifactSha256: SHA,
      },
    });
    expect(readback.productPath).toBe(`/products/${PRODUCT}`);
    expect(readback.availabilityLabel).toBe("Published");
    expect(readback.releaseAuthorized).toBe(true);
    expect(readback.artifactSha256).toBe(SHA);
  });

  it("never honours an off-origin or mismatched productUrl (no open redirect)", () => {
    for (const productUrl of [
      "https://evil.example/products/" + PRODUCT,
      "//evil.example/products/" + PRODUCT,
      "javascript:alert(1)",
      `/products/${OTHER}`,
      `/products/${PRODUCT}?next=https://evil.example`,
      `/products\\${PRODUCT}`,
      "/workspace",
    ]) {
      expect(parseProductReadback({
        productId: PRODUCT,
        productUrl,
        productStatus: "PASSED",
        productAvailability: "GENERATED_VERIFIED_LOCAL",
      }).productPath).toBe(`/products/${PRODUCT}`);
      // Without an explicitly passed+available pair there is no link at all.
      expect(parseProductReadback({ productId: PRODUCT, productUrl }).productPath).toBeNull();
    }
    expect(validatedProductPath("https://evil.example/", null)).toBeNull();
    expect(validatedProductPath(`/products/${PRODUCT}`, "not a product id!")).toBeNull();
  });

  it("recovers the productId only from an exact same-origin product path", () => {
    const recovered = parseProductReadback({ productUrl: `/products/${PRODUCT}` });
    expect(recovered.productId).toBe(PRODUCT);
    // An id recovered from a URL alone is not confirmed openable.
    expect(recovered.openable).toBe(false);
    expect(recovered.productPath).toBeNull();
    expect(recovered.absentLabel).toContain("not confirmed openable");
    expect(parseProductReadback({ productUrl: "https://evil.example/products/" + PRODUCT }).productId)
      .toBeNull();
    expect(parseProductReadback({ productUrl: `/products/${PRODUCT}/open` }).productId).toBeNull();
  });

  it("treats absent/null/unknown fields as absent without inventing a state", () => {
    for (const payload of [
      {},
      { productId: null, productUrl: null, productStatus: null, artifactSha256: null },
      { productId: 42, productUrl: ["x"], productStatus: { state: "GENERATED" }, artifactSha256: "nope" },
      null,
      undefined,
      "GENERATED",
      [],
    ]) {
      const readback = parseProductReadback(payload, { jobStatus: "RUNNING" });
      expect(readback.productId).toBeNull();
      expect(readback.productPath).toBeNull();
      expect(readback.availabilityLabel).toBeNull();
      expect(readback.releaseAuthorized).toBeNull();
      expect(readback.releaseLabel).toBeNull();
      expect(readback.artifactSha256).toBeNull();
      // In-progress job: nothing misleading is shown.
      expect(readback.absentLabel).toBeNull();
    }
  });

  it("shows an honest not-generated/blocked state only when status indicates it", () => {
    expect(parseProductReadback({}, { jobStatus: "FAILED" }).absentLabel)
      .toContain("not generated");
    expect(parseProductReadback({ productId: null }, { jobStatus: "BLOCKED" }).absentLabel)
      .toContain("not generated");
    expect(parseProductReadback({ productStatus: "NOT_GENERATED" }).absentLabel)
      .toContain("not generated");
    expect(parseProductReadback({ productStatus: "BLOCKED" }).absentLabel)
      .toContain("blocked");
    expect(parseProductReadback({}, { jobStatus: "QUEUED" }).absentLabel).toBeNull();
    expect(parseProductReadback({}, { jobStatus: "REVIEW_REQUIRED" }).absentLabel).toBeNull();
    expect(parseProductReadback({}).absentLabel).toBeNull();
    // A BLOCKED record still carries a productId upstream, but presence
    // is not openability: no link, honest blocked notice.
    const blocked = parseProductReadback(
      { productId: PRODUCT, productUrl: `/products/${PRODUCT}`, productStatus: "BLOCKED" },
      { jobStatus: "FAILED" },
    );
    expect(blocked.productId).toBe(PRODUCT);
    expect(blocked.openable).toBe(false);
    expect(blocked.productPath).toBeNull();
    expect(blocked.absentLabel).toContain("blocked");
  });

  it("never links BLOCKED/UNAVAILABLE/FAILED/WITHDRAWN/NOT_GENERATED products", () => {
    for (const state of ["BLOCKED", "UNAVAILABLE", "NOT_AVAILABLE", "FAILED", "WITHDRAWN", "NOT_GENERATED"]) {
      for (const payload of [
        { productId: PRODUCT, productUrl: `/products/${PRODUCT}`, productStatus: state },
        // Blocked availability wins even when status looks passed/generated.
        { productId: PRODUCT, productStatus: "PASSED", productAvailability: state },
        { productId: PRODUCT, productStatus: state, productAvailability: "GENERATED_VERIFIED_LOCAL" },
      ]) {
        const readback = parseProductReadback(payload);
        expect(readback.openable).toBe(false);
        expect(readback.productPath).toBeNull();
        expect(readback.absentLabel).toBeTruthy();
        expect(readback.productId).toBe(PRODUCT);
      }
    }
    // Deterministic blocked-record id is not openable even without status.
    const blockedRecord = parseProductReadback({
      productId: "prod-blocked-0123456789abcdef0123",
      productUrl: "/products/prod-blocked-0123456789abcdef0123",
      productStatus: "BLOCKED",
      productAvailability: "BLOCKED",
    });
    expect(blockedRecord.openable).toBe(false);
    expect(blockedRecord.productPath).toBeNull();
    expect(blockedRecord.absentLabel).toContain("blocked");
    expect(parseProductReadback({ productId: "prod-blocked-0123456789abcdef0123" }).openable)
      .toBe(false);
  });

  it("links only explicitly PASSED + available products (Full-Build emitted values)", () => {
    for (const productAvailability of ["GENERATED_VERIFIED_LOCAL", "HOSTED", "RELEASED"]) {
      const readback = parseProductReadback({
        productId: PRODUCT,
        productStatus: "PASSED",
        productAvailability,
      });
      expect(readback.openable).toBe(true);
      expect(readback.productPath).toBe(`/products/${PRODUCT}`);
      expect(readback.absentLabel).toBeNull();
    }
  });

  it("fails closed when status/availability is absent, UNKNOWN, or unrecognized", () => {
    for (const payload of [
      // Product id present, neither field reported (the old fail-open).
      { productId: PRODUCT, productUrl: `/products/${PRODUCT}` },
      { productId: PRODUCT, productStatus: "UNKNOWN", productAvailability: "UNKNOWN" },
      { productId: PRODUCT, productStatus: "PASSED" },
      { productId: PRODUCT, productAvailability: "GENERATED_VERIFIED_LOCAL" },
      { productId: PRODUCT, productStatus: "PASSED", productAvailability: "UNKNOWN" },
      { productId: PRODUCT, productStatus: "UNKNOWN", productAvailability: "GENERATED_VERIFIED_LOCAL" },
      { productId: PRODUCT, productStatus: "PASSED", productAvailability: "NOT_AVAILABLE" },
      // Real BLOCKED/FAILED pair Full-Build emits.
      { productId: PRODUCT, productStatus: "BLOCKED", productAvailability: "NOT_AVAILABLE" },
      { productId: PRODUCT, productStatus: "FAILED", productAvailability: "NOT_AVAILABLE" },
      // Values Full-Build never emits are not an openable confirmation.
      { productId: PRODUCT, productStatus: "GENERATED", productAvailability: "GENERATED" },
      { productId: PRODUCT, productStatus: "GENERATED_VERIFIED_LOCAL" },
      { productId: PRODUCT, productAvailability: "PUBLISHED" },
      { productId: PRODUCT, productStatus: "PROBABLY_FINE", productAvailability: "GENERATED_VERIFIED_LOCAL" },
    ]) {
      const readback = parseProductReadback(payload);
      expect(readback.openable).toBe(false);
      expect(readback.productPath).toBeNull();
      expect(readback.productId).toBe(PRODUCT);
      expect(readback.absentLabel).toBeTruthy();
    }
    // Absent/UNKNOWN is labelled not-confirmed, not dressed up as blocked.
    expect(parseProductReadback({ productId: PRODUCT }).absentLabel)
      .toContain("not confirmed openable");
    expect(parseProductReadback({
      productId: PRODUCT, productStatus: "BLOCKED", productAvailability: "NOT_AVAILABLE",
    }).absentLabel).toContain("blocked");
    expect(parseProductReadback({
      productId: PRODUCT, productStatus: "PASSED", productAvailability: "NOT_AVAILABLE",
    }).absentLabel).toContain("not available");
  });

  it("does not mistake the job status for a product status", () => {
    const readback = parseProductReadback(
      { status: "COMPLETED", state: "GENERATED" },
      { jobStatus: "COMPLETED" },
    );
    expect(readback.availability).toBeNull();
    expect(readback.productId).toBeNull();
  });

  it("drops malformed productIds and checksums instead of linking or displaying them", () => {
    const readback = parseProductReadback({
      productId: "../../etc/passwd",
      artifactSha256: "z".repeat(64),
    });
    expect(readback.productId).toBeNull();
    expect(readback.productPath).toBeNull();
    expect(readback.artifactSha256).toBeNull();
  });

  it("merges readback fields reported alongside the job onto the job", () => {
    const job = withProductReadbackFields(
      { id: "job-1", status: "COMPLETED" },
      {
        productId: PRODUCT,
        productUrl: `/products/${PRODUCT}`,
        productStatus: "PASSED",
        productAvailability: "GENERATED_VERIFIED_LOCAL",
        artifactSha256: SHA,
      },
    );
    expect(parseProductReadback(job).productPath).toBe(`/products/${PRODUCT}`);
    // Fields already on the job are not overwritten by the envelope.
    const kept = withProductReadbackFields(
      { id: "job-1", status: "COMPLETED", productId: OTHER },
      { productId: PRODUCT },
    );
    expect(parseProductReadback(kept).productId).toBe(OTHER);
  });
});
