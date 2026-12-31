import type { TerminalVerificationRecord } from "./verificationClient";

/** Only published, independently verified products receive a public product link. */
export function publishedProductLink(
  record: Pick<TerminalVerificationRecord, "state" | "verdict" | "productPageUrl" | "publicationBlockedReasons">,
  evidenceMatched: boolean,
): string | null {
  if (!evidenceMatched || record.state !== "PUBLISHED" || record.verdict?.verdict !== "VERIFIED"
      || record.publicationBlockedReasons.length > 0 || !record.productPageUrl) return null;
  try {
    const raw = record.productPageUrl;
    const url = new URL(raw);
    if ((url.origin !== "https://uarefake.com" && url.origin !== "https://www.uarefake.com")
        || url.username || url.password || url.search || url.hash) return null;
    const prefix = "/marketplace/products/";
    if (!url.pathname.startsWith(prefix)) return null;
    const encoded = url.pathname.slice(prefix.length);
    const slug = decodeURIComponent(encoded);
    if (!slug || slug.length > 80 || slug === "." || slug === "..") return null;
    if (Array.from(slug).some(char => char === "/" || char === "\\" || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
    if (raw !== url.origin + prefix + encodeURIComponent(slug)) return null;
    // The explicit static file works without a Render rewrite.
    return "https://uarefake.com/product.html?slug=" + encodeURIComponent(slug);
  } catch {
    return null;
  }
}
