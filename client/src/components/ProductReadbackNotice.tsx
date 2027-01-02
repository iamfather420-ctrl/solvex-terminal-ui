import { PackageOpen } from "lucide-react";
import type { ProductReadback } from "@shared/productReadback";

/**
 * Stage 22 product readback display shared by the verification page and the
 * workspace job/evidence panels. Renders only what the readback actually
 * reported. A product link is rendered ONLY for an openable product
 * (readback.openable, fail-closed: explicitly PASSED + available only):
 * a BLOCKED/NOT_AVAILABLE/FAILED record still carries a
 * productId/productUrl upstream, and an absent/UNKNOWN status or
 * availability confirms nothing — presence of an id is not an openable
 * product, so those states get an honest notice with the record id and
 * NO link. It never fetches product bytes;
 * opening the product goes through the authenticated product page and its
 * tenant-checked gateway.
 */
export function ProductReadbackNotice({ readback }: { readback: ProductReadback }) {
  if (!readback.openable || !readback.productId || !readback.productPath) {
    if (!readback.absentLabel && !readback.productId) return null;
    return (
      <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
        {readback.absentLabel && (
          <p className="status-text" role="status" style={{ margin: 0, fontSize: 12 }}>
            {readback.absentLabel}
          </p>
        )}
        {readback.productId && (
          <p className="mono muted" style={{ margin: 0, fontSize: 11 }}>
            Product record {readback.productId} — not openable
          </p>
        )}
        {readback.availabilityLabel && (
          <p className="status-text" style={{ margin: 0, fontSize: 12 }}>{readback.availabilityLabel}</p>
        )}
        {readback.releaseLabel && (
          <p className="status-text" style={{ margin: 0, fontSize: 12 }}>{readback.releaseLabel}</p>
        )}
      </div>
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
