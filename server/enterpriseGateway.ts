export {
  isUpstreamApiPath,
  isLocalApiPath,
  resolveApiPath,
  browserFacingLocation,
  proxyToKinetic,
} from "../api/_lib/gateway.js";

export function kineticUpstreamPath(path: string): string {
  if (path === "/api/guest-preview" || path.startsWith("/api/guest-preview/")) {
    return path.replace(/^\/api\/guest-preview(?=\/|$)/, "/kinetic/guest-preview");
  }
  return path;
}

export type GatewayRequest = {
  method: string;
  url?: string;
  headers: NodeJS.Dict<string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type GatewayResponse = {
  headersSent?: boolean;
  status(code: number): GatewayResponse;
  json(body: unknown): GatewayResponse;
  setHeader(name: string, value: string | number | readonly string[]): GatewayResponse;
  end(body?: Buffer): GatewayResponse;
};
