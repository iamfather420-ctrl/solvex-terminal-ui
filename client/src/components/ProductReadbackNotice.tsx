import { PackageOpen } from "lucide-react";
import type { ProductReadback } from "@shared/productReadback";

/**
 * Stage 22 product readback display shared by the verification page and the
 * workspace job/evidence panels. Renders only what the readback actually
 * reported: a same-origin link to /products/:productId plus reported
 * availability/release/SHA when a product exists, an honest not-generated
 * or blocked notice when status indicates it, and nothing otherwise.
 * It never fetches product bytes; opening the product goes through the
 * authenticated product page and its tenant-checked gateway.
 */
export function ProductReadbackNotice({ readback }: { readback: ProductReadback }) {
  if (!readback.productId || !readback.productPath) {
    if (!readback.absentLabel) return null;
    return (
      <p className="status-text" role="status" style={{ margin: "8px 0 0", fontSize: 12 }}>
        {readback.absentLabel}
      </p>
    );
  }
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      <p style={{ margin: 0 }}>
        <a className="button button-small" href={readback.productPath}>
          <PackageOpen size={13} /> Open generated product
        </a>
      </p>
      <p className="mono muted" style={{ margin: 0, fontSize: 11 }}>Product {readback.productId}</p>
      {readback.availabilityLabel && (
        <p className="status-text" style={{ margin: 0, fontSize: 12 }}>{readback.availabilityLabel}</p>
      )}
      {readback.releaseLabel && (
        <p className="status-text" style={{ margin: 0, fontSize: 12 }}>{readback.releaseLabel}</p>
      )}
      {readback.artifactSha256 && (
        <p className="mono" style={{ margin: 0, fontSize: 11, overflowWrap: "anywhere" }}>
          Product artifact SHA-256: {readback.artifactSha256}
        </p>
      )}
    </div>
  );
}
