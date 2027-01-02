import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, FileCheck2, LockKeyhole, Maximize2 } from "lucide-react";
import { startLogin } from "@/const";
import {
  isProductId,
  normalizeArtifactVerification,
  normalizeProductManifest,
  type ArtifactVerification,
  type ProductManifest,
} from "@shared/productOpen";

/**
 * Authenticated Stage 22 product-open page: /products/:productId
 *
 * The manifest, the product itself (/open) and the artifact (/download) are
 * all fetched same-origin through the terminal product gateway, which
 * re-checks the tenant session and tenant binding server-side. This page
 * renders no iframe until the gateway has authorized the manifest, and it
 * labels availability/release exactly as the manifest states — a
 * GENERATED_VERIFIED_LOCAL, non-release-authorized product is never shown
 * as published. A BLOCKED/UNAVAILABLE/FAILED/WITHDRAWN/NOT_GENERATED
 * manifest renders an honest blocked notice with no iframe and no
 * open/download links (a blocked record still carries a productId;
 * presence is not openability). Artifact verification
 * (MATCH/MISMATCH/BLOCKED) is fetched through the same gateway and shown
 * exactly as reported, never upgraded.
 */
export default function ProductOpen({ productId }: { productId: string }) {
  const [manifest, setManifest] = useState<ProductManifest | null>(null);
  const [verification, setVerification] = useState<ArtifactVerification | null>(null);
  const [verificationError, setVerificationError] = useState("");
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const frameWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    if (!isProductId(productId)) {
      setError("This product link is not valid.");
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const response = await fetch(`/api/products/${encodeURIComponent(productId)}`, {
          credentials: "include",
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        if (response.status === 401) {
          if (active) setNeedsSignIn(true);
          return;
        }
        if (response.status === 403) throw new Error("This product does not belong to your tenant session.");
        if (response.status === 404) throw new Error("This product was not found for your tenant.");
        if (!response.ok) throw new Error(`Product could not be opened (HTTP ${response.status}).`);
        const parsed = normalizeProductManifest(await response.json(), productId);
        if (!parsed) throw new Error("The product manifest could not be verified.");
        if (active) setManifest(parsed);
        // Artifact verification through the same tenant-checked gateway.
        // Failure to verify is labelled as such; it never blocks or
        // upgrades the manifest's own availability/release labels.
        try {
          const verifyResponse = await fetch(parsed.verifyUrl, {
            credentials: "include",
            cache: "no-store",
            headers: { accept: "application/json" },
          });
          const verified = verifyResponse.ok
            ? normalizeArtifactVerification(await verifyResponse.json(), productId)
            : null;
          if (active) {
            if (verified) setVerification(verified);
            else setVerificationError("Artifact verification: BLOCKED — verification result unavailable.");
          }
        } catch {
          if (active) {
            setVerificationError("Artifact verification: BLOCKED — verification result unavailable.");
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Product could not be opened.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [productId]);

  const goFullScreen = () => {
    void frameWrapRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh", background: "#05070d", color: "#e8ecf4" }}>
      <header style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", padding: "10px 16px", borderBottom: "1px solid #1d2638" }}>
        <a href="/workspace" style={{ color: "inherit", textDecoration: "none", fontWeight: 700 }}>U/ SOLVEX</a>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {manifest?.title ?? "Generated product"}
          </div>
          {manifest && (
            <div style={{ fontSize: 12, opacity: 0.8 }}>
              {manifest.productType} · {manifest.availabilityLabel} · {manifest.releaseLabel}
            </div>
          )}
        </div>
        {manifest && manifest.openable && (
          <>
            <a href={manifest.problemUrl} style={{ color: "inherit", fontSize: 13 }}>
              Original problem{manifest.problemTitle ? `: ${manifest.problemTitle}` : ""}
            </a>
            <a href={manifest.downloadUrl} download style={{ color: "inherit", display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}>
              <Download size={14} /> Download artifact
            </a>
            <a href={manifest.openUrl} target="_blank" rel="noreferrer" style={{ color: "inherit", display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}>
              <ExternalLink size={14} /> Open in new tab
            </a>
            <button type="button" onClick={goFullScreen} style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, background: "none", border: "1px solid #2a364d", borderRadius: 6, color: "inherit", padding: "5px 10px", cursor: "pointer" }}>
              <Maximize2 size={14} /> Full screen
            </button>
          </>
        )}
      </header>

      {manifest && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 20px", padding: "8px 16px", fontSize: 12, borderBottom: "1px solid #141c2c", opacity: 0.9 }}>
          <span><FileCheck2 size={12} /> Availability: {manifest.availability}</span>
          <span>Release: {manifest.releaseAuthorized ? "AUTHORIZED" : "NOT AUTHORIZED"}</span>
          <span style={{ wordBreak: "break-all" }}>Artifact SHA-256: {manifest.artifactSha256 ?? "not provided"}</span>
          <span style={{ wordBreak: "break-all" }}>Evidence SHA-256: {manifest.evidenceSha256 ?? "not provided"}</span>
          {manifest.problemId && <span>Problem: {manifest.problemId}</span>}
          <span>Status: {manifest.status}</span>
        </div>
      )}

      {manifest && (verification || verificationError) && (
        <div role="status" style={{ padding: "8px 16px", fontSize: 12, borderBottom: "1px solid #141c2c" }}>
          {verification ? (
            <>
              <span>{verification.verificationLabel}</span>
              {verification.reason && <span> · Reason: {verification.reason}</span>}
            </>
          ) : (
            <span>{verificationError}</span>
          )}
        </div>
      )}

      <main style={{ flex: 1, minHeight: 0, display: "flex" }}>
        {loading && <p style={{ margin: "auto" }} aria-busy="true">Verifying tenant session and product…</p>}
        {!loading && needsSignIn && (
          <div style={{ margin: "auto", textAlign: "center" }}>
            <p>Sign in with the tenant that owns this product to open it. Guest preview cannot open tenant products.</p>
            <button type="button" onClick={() => startLogin()} style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "8px 14px", cursor: "pointer" }}>
              <LockKeyhole size={14} /> Sign in
            </button>
          </div>
        )}
        {!loading && error && <p role="alert" style={{ margin: "auto" }}>{error}</p>}
        {manifest && !manifest.openable && (
          <div role="status" style={{ margin: "auto", textAlign: "center", maxWidth: 560, padding: 16 }}>
            <p style={{ fontWeight: 600 }}>This product is {manifest.availabilityLabel.toLowerCase()} — there is no product to open.</p>
            <p style={{ fontSize: 13, opacity: 0.85 }}>
              Product record {manifest.productId} exists (status: {manifest.status},
              availability: {manifest.availability}), but no generated product is available
              to open or download for this job.
            </p>
            <p style={{ fontSize: 13 }}>
              <a href={manifest.problemUrl} style={{ color: "inherit" }}>Back to the original problem</a>
            </p>
          </div>
        )}
        {manifest && manifest.openable && (
          <div ref={frameWrapRef} style={{ flex: 1, display: "flex", background: "#fff" }}>
            <iframe
              title={manifest.title}
              src={manifest.openUrl}
              sandbox="allow-scripts allow-forms"
              style={{ flex: 1, width: "100%", height: "100%", border: 0 }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
