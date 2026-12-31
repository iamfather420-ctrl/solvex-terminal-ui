import { describe, expect, it } from "vitest";
import { publishedProductLink } from "./publishedProductLink";

const published = {
  state: "PUBLISHED",
  verdict: { verdict: "VERIFIED", evidenceSha256: null, reason: null },
  productPageUrl: "https://uarefake.com/marketplace/products/product-11111111",
  publicationBlockedReasons: [],
};

describe("published product links", () => {
  it("uses the static public product page for a published product with matching evidence", () => {
    expect(publishedProductLink(base(), true))
      .toBe("https://uarefake.com/product.html?slug=product-11111111");
  });

  it("does not link unpublished, unverified, blocked, or mismatched products", () => {
    const record = base();
    expect(publishedProductLink({ ...record, state: "WITHDRAWN" }, true)).toBeNull();
    expect(publishedProductLink({ ...record, state: "ELIGIBLE" }, true)).toBeNull();
    expect(publishedProductLink({ ...record, verdict: null }, true)).toBeNull();
    expect(publishedProductLink({ ...record, publicationBlockedReasons: ["blocked"] }, true)).toBeNull();
    expect(publishedProductLink(record, false)).toBeNull();
  });

  it("rejects links outside the official product route", () => {
    for (const productPageUrl of [
      "https://example.com/marketplace/products/product-1",
      "http://uarefake.com/marketplace/products/product-1",
      "https://uarefake.com.example.com/marketplace/products/product-1",
      "https://user@uarefake.com/marketplace/products/product-1",
      "https://uarefake.com/marketplace/products/a%2Fb",
      "https://uarefake.com/marketplace/products/%E0%A4%A4?x=1",
      "https://uarefake.com/marketplace/products/%E0%A4%A",
      "https://uarefake.com/marketplace/products/../privacy",
      "javascript:alert(1)",
    ]) {
      expect(publishedProductLink({ ...base(), productPageUrl }, true)).toBeNull();
    }
  });
});

function base() {
  return { ...published, verdict: { verdict: "VERIFIED" } } as Parameters<typeof publishedProductLink>[0];
}
