import type { Request, Response } from "express";
import {
  isProductId,
  normalizeArtifactVerification,
  normalizeProductManifest,
} from "../shared/productOpen.js";

/**
 * Authenticated Stage 22 product-open gateway (Render terminal server).
 *
 * Fixes the guest/auth inversion: previously only guest preview could
 * download/run a generated artifact; an authenticated tenant could not open
 * their own product. This gateway exposes, same-origin on uarefake.space:
 *   GET /api/enterprise/products/:productId           manifest (normalized, labelled)
 *   GET /api/enterprise/products/:productId/open      generated product, full-screen iframe
 *   GET /api/enterprise/products/:productId/download  artifact attachment
 *   GET /api/products/:productId/verify-artifact      MATCH/MISMATCH/BLOCKED
 * proxied to the pinned Kinetic host (Full-Build contract, see
 * shared/productOpen.ts). No Vercel route is added: Render is production.
 *
 * Fail-closed, server-side (not UI-only), in order:
 *   1. trusted public host (or localhost for development),
 *   2. GET/HEAD only, well-formed productId,
 *   3. verified tenant session via Kinetic /api/auth/tenant-session
 *      (cookie/Bearer forwarded; 401 when absent/invalid),
 *   4. manifest fetched from Kinetic with the same credentials; a manifest
 *      without tenantId, for a different product, or for a different tenant
 *      than the session is refused (403/502) before open/download is fetched,
 *   5. a manifest whose status/availability is BLOCKED/UNAVAILABLE/FAILED/
 *      WITHDRAWN/NOT_GENERATED is refused for open/download with
 *      409 PRODUCT_BLOCKED before any product bytes are fetched (a BLOCKED
 *      Stage 22 record still carries a productId — presence is not
 *      openability); the manifest and verify-artifact routes still return
 *      their honestly labelled results,
 *   6. only then is /open or /download proxied.
 * Full-Build must independently tenant-check all three upstream routes; this
 * gateway is defense in depth, not a substitute for that check.
 */

const KINETIC_HOST = "solvex-kinetic-120-clone.onrender.com";
const PUBLIC_HOSTS = new Set(["uarefake.space", "www.uarefake.space"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type ProductRoute = {
  productId: string;
  action: "manifest" | "open" | "download" | "verify-artifact";
};

export function parseProductRoute(pathname: string): ProductRoute | null {
  const match = /^\/api\/products\/([^/]+)(?:\/(open|download|verify-artifact))?\/?$/.exec(pathname);
  if (!match) return null;
  let productId: string;
  try {
    productId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!isProductId(productId)) return null;
  return {
    productId,
    action: (match[2] as "open" | "download" | "verify-artifact" | undefined) ?? "manifest",
  };
}

export function isProductGatewayHost(hostHeader: string | undefined): boolean {
  const host = (hostHeader ?? "").split(",")[0].trim().toLowerCase();
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  return PUBLIC_HOSTS.has(name) || LOCAL_HOSTS.has(name);
}

function pinnedUpstreamBase(): URL | null {
  let base: URL;
  try {
    base = new URL(process.env.SOLVEX_KINETIC_URL || `https://${KINETIC_HOST}`);
  } catch {
    return null;
  }
  if (
    base.protocol !== "https:" ||
    base.hostname.toLowerCase() !== KINETIC_HOST ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  ) {
    return null;
  }
  return base;
}

export type ProductGatewayOptions = {
  fetchImpl?: typeof fetch;
  /** Test-only injection (mocked Full-Build contract). Production uses the pinned Kinetic host. */
  upstreamBase?: string;
};

export function createProductGatewayHandler(options: ProductGatewayOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  return async function productGateway(req: Request, res: Response): Promise<void> {
    const fail = (status: number, state: string, extra: Record<string, unknown> = {}) => {
      res.status(status).set("Cache-Control", "no-store").json({ state, ...extra });
    };
    if (!isProductGatewayHost(req.headers.host)) return fail(400, "UNTRUSTED_PUBLIC_HOST");
    const method = req.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      return fail(405, "PRODUCT_METHOD_NOT_ALLOWED");
    }
    const route = parseProductRoute(req.originalUrl.split("?")[0]);
    if (!route) return fail(404, "PRODUCT_ROUTE_NOT_FOUND");

    const base = options.upstreamBase ? new URL(options.upstreamBase) : pinnedUpstreamBase();
    if (!base) return fail(503, "KINETIC_UPSTREAM_NOT_CONFIGURED");

    const headers = new Headers({ accept: "application/json" });
    for (const name of ["cookie", "authorization", "user-agent", "x-request-id", "x-correlation-id"]) {
      const value = req.headers[name];
      if (typeof value === "string" && value) headers.set(name, value);
    }
    headers.set("x-forwarded-host", (req.headers.host ?? "").split(",")[0].trim().toLowerCase());
    headers.set("x-forwarded-proto", "https");
    const upstream = (path: string, accept: string) =>
      fetchImpl(new URL(path, base), {
        method: "GET",
        headers: new Headers([...headers.entries(), ["accept", accept]]),
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(70_000),
      });

    try {
      // 1) Verified tenant session — unauthenticated requests never reach the product.
      const sessionRes = await upstream("/api/auth/tenant-session", "application/json");
      if (sessionRes.status === 401 || sessionRes.status === 403) {
        return fail(401, "AUTHENTICATION_REQUIRED");
      }
      if (!sessionRes.ok) return fail(502, "TENANT_SESSION_UNAVAILABLE");
      const session = (await sessionRes.json().catch(() => null)) as {
        tenant?: { tenant_id?: string; user_id?: string | number };
      } | null;
      const sessionTenant = session?.tenant?.tenant_id;
      if (!sessionTenant || session?.tenant?.user_id === undefined) {
        return fail(401, "AUTHENTICATION_REQUIRED");
      }

      // 2) Manifest + tenant binding — mismatch fails closed before open/download.
      const manifestRes = await upstream(
        `/api/enterprise/products/${encodeURIComponent(route.productId)}`,
        "application/json",
      );
      if (manifestRes.status === 401 || manifestRes.status === 403) {
        return fail(403, "PRODUCT_ACCESS_DENIED");
      }
      if (manifestRes.status === 404) return fail(404, "PRODUCT_NOT_FOUND");
      if (!manifestRes.ok) return fail(502, "PRODUCT_UPSTREAM_UNAVAILABLE");
      const manifest = normalizeProductManifest(
        await manifestRes.json().catch(() => null),
        route.productId,
      );
      if (!manifest) return fail(502, "PRODUCT_MANIFEST_INVALID");
      if (manifest.tenantId !== sessionTenant) return fail(403, "PRODUCT_TENANT_MISMATCH");

      if (route.action === "manifest") {
        res.status(200).set("Cache-Control", "no-store").set("x-solvex-gateway", "product-open");
        if (method === "HEAD") return void res.end();
        return void res.json(manifest);
      }

      if (route.action === "verify-artifact") {
        // Same session + manifest tenant-binding checks above already passed.
        // MATCH/MISMATCH/BLOCKED is passed through exactly as reported and
        // never upgraded; an unrecognized payload fails closed.
        const verifyRes = await upstream(
          `/api/enterprise/products/${encodeURIComponent(route.productId)}/verify-artifact`,
          "application/json",
        );
        if (verifyRes.status === 401 || verifyRes.status === 403) {
          return fail(403, "PRODUCT_ACCESS_DENIED");
        }
        if (verifyRes.status === 404) return fail(404, "PRODUCT_NOT_FOUND");
        const verification = normalizeArtifactVerification(
          await verifyRes.json().catch(() => null),
          route.productId,
        );
        if (!verification) return fail(502, "PRODUCT_VERIFICATION_UNAVAILABLE");
        res.status(200).set("Cache-Control", "no-store").set("x-solvex-gateway", "product-open");
        if (method === "HEAD") return void res.end();
        return void res.json({
          state: "STAGE22_ARTIFACT_VERIFICATION",
          ...verification,
          productStatus: manifest.status,
          productAvailability: manifest.availability,
        });
      }

      if (!manifest.openable) {
        // Blocked/unavailable/failed/withdrawn/not-generated: refuse before
        // fetching any product bytes upstream.
        return fail(409, "PRODUCT_BLOCKED", {
          productId: manifest.productId,
          productStatus: manifest.status,
          productAvailability: manifest.availability,
        });
      }

      // 3) Open / download bytes, only after the checks above pass.
      const productRes = await upstream(
        `/api/enterprise/products/${encodeURIComponent(route.productId)}/${route.action}`,
        route.action === "open" ? "text/html,application/json" : "*/*",
      );
      if (productRes.status === 401 || productRes.status === 403) {
        return fail(403, "PRODUCT_ACCESS_DENIED");
      }
      if (productRes.status === 404) return fail(404, "PRODUCT_NOT_FOUND");
      if (!productRes.ok) return fail(502, "PRODUCT_UPSTREAM_UNAVAILABLE");

      res.status(200).set("Cache-Control", "no-store").set("x-solvex-gateway", "product-open");
      const contentType = productRes.headers.get("content-type");
      if (contentType) res.setHeader("content-type", contentType);
      if (route.action === "open") {
        // Generated product runs sandboxed (opaque origin) and may only be
        // framed by this terminal origin — overrides the global DENY headers
        // for this route only, so the full-screen iframe can render it.
        res.setHeader("X-Frame-Options", "SAMEORIGIN");
        res.setHeader(
          "Content-Security-Policy",
          "sandbox allow-scripts allow-forms; frame-ancestors 'self'; base-uri 'none'",
        );
      } else {
        const disposition = productRes.headers.get("content-disposition");
        res.setHeader(
          "content-disposition",
          disposition && /^attachment\b/i.test(disposition)
            ? disposition
            : `attachment; filename="${route.productId}-artifact"`,
        );
        res.setHeader("X-Content-Type-Options", "nosniff");
      }
      if (method === "HEAD") return void res.end();
      return void res.end(Buffer.from(await productRes.arrayBuffer()));
    } catch (error) {
      console.error("[SOLVEX-PRODUCT-GATEWAY] upstream request failed", {
        productId: route.productId,
        action: route.action,
        error: error instanceof Error ? error.message : "unknown",
      });
      if (!res.headersSent) return fail(502, "PRODUCT_UPSTREAM_UNAVAILABLE");
    }
  };
}
