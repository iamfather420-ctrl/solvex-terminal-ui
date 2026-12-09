import type { IncomingMessage, ServerResponse } from "node:http";
import { isLocalApiPath, isUpstreamApiPath, proxyToKinetic, resolveApiPath, type GatewayResponse } from "../server/enterpriseGateway.ts";

type GatewayRequest = IncomingMessage & { method: string; query: Record<string, string | string[] | undefined>; body?: unknown };

let localAppPromise: Promise<{ (req: unknown, res: unknown): unknown }> | undefined;

/** Same-origin gateway. Multi-segment auth and enterprise paths are handled by nested functions. */
export default async function apiPath(req: GatewayRequest, res: GatewayResponse & ServerResponse) {
  const path = resolveApiPath(req.url, req.query?.path, "/api/");
  if (!path) return res.status(404).json({ state: "API_ROUTE_NOT_FOUND" });

  if (!isUpstreamApiPath(path)) {
    if (!isLocalApiPath(path)) return res.status(404).json({ state: "API_ROUTE_NOT_FOUND" });
    const incoming = new URL(req.url ?? "/", "https://uarefake.space");
    const localUrl = new URL(incoming.toString());
    localUrl.pathname = path;
    if (incoming.pathname.includes("[...path]")) localUrl.searchParams.delete("path");
    req.url = localUrl.pathname + localUrl.search;
    try {
      // @ts-ignore dist/apiApp.js is emitted by the package build before Vercel functions are bundled.
      localAppPromise ??= import("../dist/apiApp.js").then(module => module.createApiApp());
      const localApp = await localAppPromise;
      return localApp(req, res);
    } catch (error) {
      console.error("[SOLVEX terminal API bootstrap]", error);
      return res.status(500).json({ state: "TERMINAL_API_BOOTSTRAP_FAILED", detail: error instanceof Error ? error.message : String(error) });
    }
  }

  try {
    await proxyToKinetic(req, res, path);
  } catch {
    if (!res.headersSent) res.status(502).setHeader("Cache-Control", "no-store").json({ state: "ENTERPRISE_UPSTREAM_UNAVAILABLE" });
  }
}
