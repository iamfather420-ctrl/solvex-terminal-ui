import type { IncomingMessage, ServerResponse } from "node:http";
import { proxyToKinetic, resolveApiPath, type GatewayResponse } from "../../server/enterpriseGateway.ts";

type GatewayRequest = IncomingMessage & { method: string; query: Record<string, string | string[] | undefined>; body?: unknown };

/** Nested function for /api/enterprise/*. This is the route that reaches Kinetic for session, intake, and job reads. */
export default async function enterprisePath(req: GatewayRequest, res: GatewayResponse & ServerResponse) {
  const path = resolveApiPath(req.url, req.query?.path, "/api/enterprise/");
  if (!path || !path.startsWith("/api/enterprise/")) return res.status(404).json({ state: "API_ROUTE_NOT_FOUND" });
  try {
    await proxyToKinetic(req, res, path);
  } catch {
    if (!res.headersSent) res.status(502).setHeader("Cache-Control", "no-store").json({ state: "ENTERPRISE_UPSTREAM_UNAVAILABLE" });
  }
}
