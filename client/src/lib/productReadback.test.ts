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
      productStatus: "GENERATED_VERIFIED_LOCAL",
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
        availability: "PUBLISHED",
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
      expect(parseProductReadback({ productId: PRODUCT, productUrl }).productPath)
        .toBe(`/products/${PRODUCT}`);
    }
    expect(validatedProductPath("https://evil.example/", null)).toBeNull();
    expect(validatedProductPath(`/products/${PRODUCT}`, "not a product id!")).toBeNull();
  });

  it("recovers the productId only from an exact same-origin product path", () => {
    expect(parseProductReadback({ productUrl: `/products/${PRODUCT}` }).productPath)
      .toBe(`/products/${PRODUCT}`);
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
    for (const state of ["BLOCKED", "UNAVAILABLE", "FAILED", "WITHDRAWN", "NOT_GENERATED"]) {
      for (const payload of [
        { productId: PRODUCT, productUrl: `/products/${PRODUCT}`, productStatus: state },
        // Blocked availability wins even when status looks passed/generated.
        { productId: PRODUCT, productStatus: "PASSED", productAvailability: state },
        { productId: PRODUCT, productStatus: state, productAvailability: "GENERATED" },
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

  it("still links PASSED/GENERATED products", () => {
    for (const payload of [
      { productId: PRODUCT, productStatus: "PASSED", productAvailability: "GENERATED" },
      { productId: PRODUCT, productStatus: "GENERATED_VERIFIED_LOCAL" },
      { productId: PRODUCT, productAvailability: "PUBLISHED" },
    ]) {
      const readback = parseProductReadback(payload);
      expect(readback.openable).toBe(true);
      expect(readback.productPath).toBe(`/products/${PRODUCT}`);
      expect(readback.absentLabel).toBeNull();
    }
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
      { productId: PRODUCT, productUrl: `/products/${PRODUCT}`, artifactSha256: SHA },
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
